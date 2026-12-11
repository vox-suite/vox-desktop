use super::*;
use std::io::Write;

pub fn export_markdown(meeting: &Meeting) -> String {
    render_markdown(meeting, true, None)
}

pub fn export_markdown_for_account(meeting: &Meeting, name: Option<&str>) -> String {
    render_markdown(meeting, true, name)
}

pub(crate) fn backup_markdown(meeting: &Meeting) -> String {
    render_markdown(meeting, false, None)
}

fn render_markdown(meeting: &Meeting, include_notes: bool, name: Option<&str>) -> String {
    let title = meeting.title.replace(['\r', '\n'], " ");
    let created = chrono::DateTime::from_timestamp_millis(meeting.created_ms)
        .map(|time| time.to_rfc3339())
        .unwrap_or_else(|| meeting.created_ms.to_string());
    let mut output = format!(
        "# {title}\n\nMeeting ID: {}  \nCreated: {created}  \nState: {}  \nRevision: {}\n",
        meeting.id,
        meeting.state.as_str(),
        meeting.revision
    );
    if include_notes && !meeting.notes.trim().is_empty() {
        output.push_str(&format!("\n## Notes\n\n{}\n", meeting.notes));
    }
    output.push_str("\n## Summary\n\n");
    match meeting.analysis.as_ref().filter(|analysis| !analysis.stale) {
        Some(analysis) => output.push_str(&summary_markdown(&analysis.response.analysis)),
        None => output.push_str("No current summary.\n"),
    }
    output.push_str("\n## Transcript\n\nTimestamps are relative to each audio source.\n");
    let my_name = name
        .or_else(|| {
            meeting
                .analysis
                .as_ref()?
                .my_names
                .first()
                .map(String::as_str)
        })
        .filter(|name| !name.trim().is_empty())
        .unwrap_or("Your microphone")
        .replace(['\r', '\n'], " ");
    for track in &meeting.tracks {
        let label = match track.source {
            Source::Mic => &my_name,
            Source::System => "Other participants",
        };
        output.push_str(&format!("\n### {label}\n\n"));
        for segment in &track.segments {
            output.push_str(&format!(
                "- `{} ms–{} ms` {}\n",
                segment.start_ms, segment.end_ms, segment.text
            ));
        }
    }
    output
}

pub(crate) fn summary_markdown(analysis: &vox_shared::meetings::MeetingAnalysis) -> String {
    let mut output = String::new();
    const PERSONAL: [&str; 4] = [
        "What you own",
        "How you contributed",
        "How people responded",
        "Try next time",
    ];
    let write_section = |output: &mut String, heading: &str, entries: Vec<&str>| {
        if entries.is_empty() {
            return;
        }
        output.push_str(&format!("### {heading}\n\n"));
        for entry in entries {
            output.push_str(&format!("- {entry}\n"));
        }
        output.push('\n');
    };
    write_section(
        &mut output,
        "The takeaway",
        analysis
            .overview
            .iter()
            .map(|item| item.text.as_str())
            .filter(|text| {
                !PERSONAL
                    .iter()
                    .any(|heading| text.starts_with(&format!("[{heading}] ")))
            })
            .collect(),
    );
    let follow_ups: Vec<String> = analysis
        .actions
        .iter()
        .filter(|action| action.owner == vox_shared::meetings::ActionOwner::Me)
        .map(|action| {
            let mut entry = action.title.clone();
            if !action.notes.is_empty() {
                entry.push_str(&format!("\n  {}", action.notes.replace('\n', "\n  ")));
            }
            if let Some(due) = &action.due_at {
                entry.push_str(&format!("\n  Due {due}"));
            }
            entry
        })
        .collect();
    for heading in PERSONAL {
        let prefix = format!("[{heading}] ");
        let mut items: Vec<_> = analysis
            .overview
            .iter()
            .filter_map(|item| item.text.strip_prefix(&prefix))
            .collect();
        if heading == "What you own" {
            items.extend(follow_ups.iter().map(String::as_str));
        }
        write_section(&mut output, heading, items);
    }
    for (heading, entries) in [
        ("Decisions that affect you", &analysis.decisions),
        ("What’s still open", &analysis.open_questions),
    ] {
        write_section(
            &mut output,
            heading,
            entries.iter().map(|item| item.text.as_str()).collect(),
        );
    }
    output
}

impl Store {
    pub fn flush_meeting_files(&self) -> Result<()> {
        let ids = self
            .conn
            .prepare("SELECT id FROM meeting_file_updates")?
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for id in ids {
            self.flush_meeting_file(Uuid::parse_str(&id)?)?;
        }
        Ok(())
    }

    pub(crate) fn flush_meeting_file(&self, id: Uuid) -> Result<()> {
        let id_value = id.to_string();
        // Serialize the snapshot and atomic replacement with writers in other processes.
        let tx = rusqlite::Transaction::new_unchecked(&self.conn, TransactionBehavior::Immediate)?;
        let deleted: Option<bool> = tx
            .query_row(
                "SELECT deleted FROM meetings JOIN meeting_file_updates USING (id) WHERE id=?1",
                [&id_value],
                |row| row.get(0),
            )
            .optional()?;
        let Some(deleted) = deleted else {
            return Ok(());
        };
        let directory = self.account_dir.join("documents");
        private_dir(&directory)?;
        let path = directory.join(format!("{id}.md"));
        let temp_name = format!(".{id}.tmp");
        remove_if_present(&directory.join(&temp_name))?;
        if deleted {
            remove_if_present(&path)?;
        } else {
            let meeting = self.read_meeting(&tx, id)?;
            let mut temp = tempfile::Builder::new()
                .prefix(&temp_name)
                .rand_bytes(0)
                .tempfile_in(&directory)?;
            temp.write_all(export_markdown(&meeting).as_bytes())?;
            temp.as_file().sync_all()?;
            temp.persist(path)?;
        }
        #[cfg(unix)]
        File::open(directory)?.sync_all()?;
        tx.execute("DELETE FROM meeting_file_updates WHERE id=?1", [&id_value])?;
        tx.commit()?;
        Ok(())
    }
}

fn remove_if_present(path: &Path) -> Result<()> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

pub fn agent_summary(meeting: &Meeting) -> Result<String> {
    let analysis = meeting
        .analysis
        .as_ref()
        .filter(|analysis| !analysis.stale)
        .context("Generate a current summary first")?;
    let text = summary_markdown(&analysis.response.analysis);
    ensure!(!text.trim().is_empty(), "The meeting summary is empty");
    ensure!(
        text.len() <= 96_000,
        "This summary is too long for an agent question"
    );
    Ok(text)
}

pub fn agent_transcript(meeting: &Meeting) -> Result<String> {
    let mut text = String::new();
    const OMITTED: &str = "\n[Remaining transcript omitted]\n";
    for track in &meeting.tracks {
        for segment in &track.segments {
            let line = format!(
                "[{} {} ms] {}\n",
                track.source.as_str(),
                segment.start_ms,
                segment.text,
            );
            if text.len() + line.len() + OMITTED.len() > 96_000 {
                text.push_str(OMITTED);
                return Ok(text);
            }
            text.push_str(&line);
        }
    }
    ensure!(!text.is_empty(), "Transcribe the meeting first");
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_is_account_scoped_and_queued_writes_recover_on_open() {
        let root = tempfile::tempdir().unwrap();
        let account = Uuid::new_v4();
        let id = Uuid::new_v4();
        let directory = root.path().join(account.to_string()).join("documents");
        let markdown = directory.join(format!("{id}.md"));
        let mut store = Store::open(root.path(), account).unwrap();
        let created = store.create(id, "Test meeting", 0).unwrap();
        assert!(std::fs::read_to_string(&markdown)
            .unwrap()
            .starts_with("# Test meeting"));
        let other_account = Store::open(root.path(), Uuid::new_v4()).unwrap();
        assert!(other_account.get(id).is_err());

        // Block atomic replacement while leaving the database writable.
        std::fs::remove_file(&markdown).unwrap();
        std::fs::create_dir(&markdown).unwrap();
        assert!(store
            .save_notes(id, created.revision, "Private notes", 1)
            .is_err());
        assert_eq!(store.get(id).unwrap().notes, "Private notes");
        drop(store);
        std::fs::remove_dir(&markdown).unwrap();
        let orphan = directory.join(format!(".{id}.tmp"));
        std::fs::write(&orphan, "interrupted write").unwrap();

        let mut store = Store::open(root.path(), account).unwrap();
        assert!(!orphan.exists());
        let meeting = store.get(id).unwrap();
        let updated = store
            .save_transcript(
                id,
                meeting.revision,
                Source::System,
                &[Segment {
                    start_ms: 50,
                    end_ms: 1000,
                    text: "Speaker transcript".into(),
                }],
                2,
            )
            .unwrap();
        let document = std::fs::read_to_string(&markdown).unwrap();
        assert!(document.contains("Private notes"));
        assert!(document.contains("50 ms–1000 ms"));
        assert!(agent_summary(&updated).is_err());
        let excerpt = agent_transcript(&updated).unwrap();
        assert!(excerpt.contains("Speaker transcript"));
        assert!(!excerpt.contains("Private notes"));
        store.delete(id, updated.revision, 3).unwrap();
        assert!(!markdown.exists());
    }
}
