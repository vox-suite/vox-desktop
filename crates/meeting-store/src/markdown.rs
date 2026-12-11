use super::*;

pub fn export_markdown(meeting: &Meeting) -> String {
    render_markdown(meeting, true, None)
}

pub fn export_markdown_for_account(meeting: &Meeting, name: Option<&str>) -> String {
    render_markdown(meeting, true, name)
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
