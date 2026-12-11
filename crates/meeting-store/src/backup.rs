use super::*;

pub struct MeetingBackup {
    pub id: Uuid,
    pub revision: i64,
    /// An empty value removes the cloud copy for a deleted meeting.
    pub markdown: Option<String>,
}

impl Store {
    pub fn next_meeting_backup(&self) -> Result<Option<MeetingBackup>> {
        let snapshot = self.conn.unchecked_transaction()?;
        let candidate: Option<(String, i64, bool)> = snapshot
            .query_row(
                "SELECT id,revision,deleted FROM meetings m WHERE backup_revision < revision
                 AND (deleted=1 OR (state!='recording' AND EXISTS (
                     SELECT 1 FROM transcripts t WHERE t.meeting_id=m.id)))
                 ORDER BY updated_ms,id LIMIT 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let Some((id, revision, deleted)) = candidate else {
            return Ok(None);
        };
        let id = Uuid::parse_str(&id)?;
        let markdown = if deleted {
            None
        } else {
            Some(markdown::backup_markdown(
                &self.read_meeting(&snapshot, id)?,
            ))
        };
        snapshot.commit()?;
        Ok(Some(MeetingBackup {
            id,
            revision,
            markdown,
        }))
    }

    pub fn finish_meeting_backup(&self, id: Uuid, revision: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE meetings SET backup_revision=?2
             WHERE id=?1 AND backup_revision < ?2 AND revision>=?2",
            params![id.to_string(), revision],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backups_skip_existing_meetings_and_preserve_later_edits_and_deletes() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let old = Uuid::new_v4();
        let new = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        let segment = Segment {
            start_ms: 0,
            end_ms: 100,
            text: "Test transcript".into(),
        };
        let prior = store.create(old, "Old meeting", 1).unwrap();
        store
            .save_transcript(
                old,
                prior.revision,
                Source::Mic,
                std::slice::from_ref(&segment),
                2,
            )
            .unwrap();
        // An existing pre-migration meeting has a NULL backup revision.
        store
            .conn
            .execute(
                "UPDATE meetings SET backup_revision=NULL WHERE id=?1",
                [old.to_string()],
            )
            .unwrap();
        assert!(store.next_meeting_backup().unwrap().is_none());
        let current = store.create(new, "New meeting", 3).unwrap();
        assert!(store.next_meeting_backup().unwrap().is_none());
        let transcribed = store
            .save_transcript(new, current.revision, Source::Mic, &[segment], 4)
            .unwrap();
        let first = store.next_meeting_backup().unwrap().unwrap();
        assert_eq!(first.id, new);
        assert!(first.markdown.unwrap().contains("Test transcript"));
        let changed = store
            .save_notes(new, transcribed.revision, "Added later", 5)
            .unwrap();
        store.finish_meeting_backup(new, first.revision).unwrap();
        let second = store.next_meeting_backup().unwrap().unwrap();
        assert!(second.revision > first.revision);
        let updated = second.markdown.unwrap();
        assert!(updated.contains("Test transcript"));
        assert!(!updated.contains("Added later"));
        store.delete(new, changed.revision, 6).unwrap();
        store.finish_meeting_backup(new, second.revision).unwrap();
        let deletion = store.next_meeting_backup().unwrap().unwrap();
        assert_eq!(deletion.id, new);
        assert!(deletion.markdown.is_none());
        store.finish_meeting_backup(new, deletion.revision).unwrap();
        assert!(store.next_meeting_backup().unwrap().is_none());
    }
}
