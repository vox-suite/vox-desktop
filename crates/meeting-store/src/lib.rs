mod backup;
mod cleanup;
pub use backup::MeetingBackup;
mod document;
mod markdown;
pub use document::{export_text, parse_transcript_import, MAX_IMPORT_BYTES};
pub use markdown::{agent_summary, agent_transcript, export_markdown, export_markdown_for_account};
mod recordings;
mod recovery;
mod types;
use anyhow::{ensure, Context, Result};
pub use recovery::repair_checkpointed_wav;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::{
    collections::HashMap,
    fs::File,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
pub use types::*;
use uuid::Uuid;

pub fn now_ms() -> Result<i64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)?
        .as_millis()
        .try_into()?)
}

pub fn private_dir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path)?;
    ensure!(
        !std::fs::symlink_metadata(path)?.file_type().is_symlink(),
        "library directory cannot be a symlink"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

pub struct RecordingFilesLock {
    _file: File,
    account_dir: PathBuf,
    id: Uuid,
}

pub struct Store {
    conn: Connection,
    account_dir: PathBuf,
    recording_locks: HashMap<Uuid, File>,
}
impl Store {
    pub fn open(root: &Path, account: Uuid) -> Result<Self> {
        let account_dir = root.join(account.to_string());
        private_dir(&account_dir)?;
        private_dir(&account_dir.join("recordings"))?;
        let db = account_dir.join("meetings.sqlite3");
        ensure!(!db.is_symlink(), "library database cannot be a symlink");
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options.open(&db)?;
        let mut conn = Connection::open(db)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        ensure!(version <= 6, "meeting library requires a newer Vox version");
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS meetings(id TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', created_ms INTEGER NOT NULL,
            updated_ms INTEGER NOT NULL, lease_token TEXT, lease_until INTEGER, mic_frames INTEGER NOT NULL DEFAULT 0,
            system_frames INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS transcripts(meeting_id TEXT NOT NULL REFERENCES meetings(id), source TEXT NOT NULL,
            input_json TEXT NOT NULL, saved_json TEXT NOT NULL, PRIMARY KEY(meeting_id,source));
            CREATE TABLE IF NOT EXISTS meeting_auto_summaries(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id),
            next_attempt_ms INTEGER NOT NULL DEFAULT 0);
")?;
        if version < 6 {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let version: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
            ensure!(version <= 6, "meeting library requires a newer Vox version");
            if version < 2 {
                tx.execute_batch("ALTER TABLE meetings ADD COLUMN audio_cleanup_pending INTEGER NOT NULL DEFAULT 0;
                  ALTER TABLE meetings ADD COLUMN audio_deleted INTEGER NOT NULL DEFAULT 0;
                  PRAGMA user_version=2;")?;
            }
            if version < 3 {
                tx.execute_batch("CREATE TABLE IF NOT EXISTS meeting_analyses(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id),input_hash TEXT NOT NULL,transcript_hash TEXT NOT NULL,response_json TEXT NOT NULL,created_ms INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS meeting_action_reviews(meeting_id TEXT NOT NULL REFERENCES meetings(id),action_key TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','saved','dismissed')),request_json TEXT,span_id TEXT,PRIMARY KEY(meeting_id,action_key)); PRAGMA user_version=3;")?;
            }
            if version < 4 {
                tx.execute_batch(
                    "
                    CREATE TABLE IF NOT EXISTS meeting_file_updates(id TEXT PRIMARY KEY);
                    INSERT OR IGNORE INTO meeting_file_updates SELECT id FROM meetings WHERE deleted=0;
                    CREATE TRIGGER IF NOT EXISTS meeting_file_created AFTER INSERT ON meetings BEGIN
                        INSERT OR IGNORE INTO meeting_file_updates VALUES (new.id);
                    END;
                    CREATE TRIGGER IF NOT EXISTS meeting_file_changed AFTER UPDATE OF revision ON meetings
                    WHEN old.revision != new.revision BEGIN
                        INSERT OR IGNORE INTO meeting_file_updates VALUES (new.id);
                    END;
                    PRAGMA user_version=4;",
                )?;
            }
            if version < 5 {
                tx.execute_batch("ALTER TABLE meetings ADD COLUMN auto_transcribe INTEGER NOT NULL DEFAULT 0;
                    CREATE INDEX meetings_auto_transcribe ON meetings(created_ms,id)
                    WHERE auto_transcribe=1 AND deleted=0 AND audio_deleted=0 AND state IN ('captured','partial');
                    PRAGMA user_version=5;")?;
            }
            if version < 6 {
                // NULL exempts existing meetings from automatic cloud backup.
                tx.execute_batch(
                    "ALTER TABLE meetings ADD COLUMN backup_revision INTEGER;
                    PRAGMA user_version=6;",
                )?;
            }
            tx.commit()?;
        }
        let store = Self {
            conn,
            account_dir,
            recording_locks: HashMap::new(),
        };
        store.flush_meeting_files()?;
        Ok(store)
    }

    pub fn recording_path(&self, id: Uuid) -> PathBuf {
        self.account_dir.join("recordings").join(id.to_string())
    }
    pub fn create(&mut self, id: Uuid, title: &str, now: i64) -> Result<Meeting> {
        self.create_with_transcription(id, title, now, false)
    }
    pub fn create_with_transcription(
        &mut self,
        id: Uuid,
        title: &str,
        now: i64,
        automatic: bool,
    ) -> Result<Meeting> {
        let title = title.trim();
        ensure!(
            !title.is_empty() && title.chars().count() <= 200,
            "meeting title must be 1–200 characters"
        );
        let tx = self.conn.transaction()?;
        tx.execute("INSERT INTO meetings(id,title,state,created_ms,updated_ms,auto_transcribe,backup_revision) VALUES(?1,?2,'prepared',?3,?3,?4,-1)", params![id.to_string(),title,now,automatic]).context("meeting already exists or was deleted")?;
        if automatic {
            tx.execute(
                "INSERT INTO meeting_auto_summaries(meeting_id) VALUES(?1)",
                [id.to_string()],
            )?;
        }
        tx.commit()?;
        self.flush_meeting_file(id)?;
        self.get(id)
    }
    pub fn pending_auto_transcriptions(&self) -> Result<Vec<Uuid>> {
        let mut stmt = self.conn.prepare(
            "SELECT id FROM meetings WHERE auto_transcribe=1 AND deleted=0 AND audio_deleted=0
             AND state IN ('captured','partial') AND (mic_frames > 0 OR system_frames > 0) ORDER BY created_ms,id",
        )?;
        let ids = stmt.query_map([], |row| row.get::<_, String>(0))?;
        ids.map(|id| Ok(Uuid::parse_str(&id?)?)).collect()
    }
    pub fn get(&self, id: Uuid) -> Result<Meeting> {
        let tx = self.conn.unchecked_transaction()?;
        let meeting = self.read_meeting(&tx, id)?;
        tx.commit()?;
        Ok(meeting)
    }
    fn read_meeting(&self, tx: &Connection, id: Uuid) -> Result<Meeting> {
        let mut meeting = tx.query_row(
            "SELECT id,title,state,revision,notes,created_ms,updated_ms,mic_frames,system_frames,
                audio_cleanup_pending,audio_deleted,
                (SELECT next_attempt_ms FROM meeting_auto_summaries WHERE meeting_id=meetings.id)
             FROM meetings WHERE id=?1 AND deleted=0",
            [id.to_string()],
            |row| Ok((
                row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?, row.get::<_, String>(4)?, row.get::<_, i64>(5)?,
                row.get::<_, i64>(6)?, row.get::<_, u64>(7)?, row.get::<_, u64>(8)?,
                row.get::<_, bool>(9)?, row.get::<_, bool>(10)?, row.get::<_, Option<i64>>(11)?,
            )),
        ).optional()?.map(|row| -> Result<Meeting> {
            let auto_summary = row.11.map(|retry| match retry {
                0 => "pending",
                i64::MAX => "unavailable",
                _ => "retrying",
            }.to_owned());
            Ok(Meeting {
                id: Uuid::parse_str(&row.0)?,
                title: row.1,
                state: serde_json::from_value(serde_json::Value::String(row.2))?,
                revision: row.3,
                notes: row.4,
                created_ms: row.5,
                updated_ms: row.6,
                mic_frames: row.7,
                system_frames: row.8,
                audio_cleanup_pending: row.9,
                audio_available: !row.10 && self.recording_path(id).is_dir(),
                auto_summary,
                analysis: None,
                action_reviews: vec![],
                tracks: vec![],
                cross_source_alignment_verified: false,
            })
        }).transpose()?.context("meeting not found")?;
        let mut stmt = tx.prepare(
            "SELECT source,saved_json FROM transcripts WHERE meeting_id=?1 ORDER BY source",
        )?;
        for row in stmt.query_map([id.to_string()], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })? {
            let (source, segments) = row?;
            meeting.tracks.push(Track {
                source: serde_json::from_value(serde_json::Value::String(source))?,
                segments: serde_json::from_str(&segments)?,
            });
        }
        drop(stmt);
        analysis::attach(tx, &mut meeting)?;
        Ok(meeting)
    }
    pub fn list(&self, offset: u32, limit: u32) -> Result<Vec<MeetingSummary>> {
        ensure!(
            (1..=100).contains(&limit) && offset <= 1_000_000,
            "invalid page"
        );
        let mut stmt=self.conn.prepare("SELECT id,title,state,revision,created_ms,updated_ms,EXISTS(SELECT 1 FROM transcripts t WHERE t.meeting_id=m.id) FROM meetings m WHERE deleted=0 ORDER BY created_ms DESC,id DESC LIMIT ?1 OFFSET ?2")?;
        let rows = stmt
            .query_map(params![limit, offset], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, bool>(6)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows.into_iter()
            .map(|r| {
                Ok(MeetingSummary {
                    id: Uuid::parse_str(&r.0)?,
                    title: r.1,
                    state: serde_json::from_value(serde_json::Value::String(r.2))?,
                    revision: r.3,
                    created_ms: r.4,
                    updated_ms: r.5,
                    has_transcript: r.6,
                })
            })
            .collect()
    }
    pub fn save_notes(
        &mut self,
        id: Uuid,
        expected: i64,
        notes: &str,
        now: i64,
    ) -> Result<Meeting> {
        ensure!(notes.len() <= 256_000, "notes too large");
        ensure!(self.conn.execute("UPDATE meetings SET notes=?1,revision=revision+1,updated_ms=?2 WHERE id=?3 AND revision=?4 AND deleted=0",params![notes,now,id.to_string(),expected])? == 1,"meeting changed; reload before editing");
        self.flush_meeting_file(id)?;
        self.get(id)
    }
    pub fn save_processed_transcript(
        &mut self,
        id: Uuid,
        expected: i64,
        source: Source,
        input: &[Segment],
        now: i64,
    ) -> Result<i64> {
        self.save_transcript_inner(id, expected, source, input, now, true)
    }
    pub fn save_transcript(
        &mut self,
        id: Uuid,
        expected: i64,
        source: Source,
        input: &[Segment],
        now: i64,
    ) -> Result<Meeting> {
        self.save_transcript_inner(id, expected, source, input, now, false)?;
        self.get(id)
    }
    fn save_transcript_inner(
        &mut self,
        id: Uuid,
        expected: i64,
        source: Source,
        input: &[Segment],
        now: i64,
        strict: bool,
    ) -> Result<i64> {
        let input = validate_segments(input)?;
        let json = serde_json::to_string(&input)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if strict {
            let revision: Option<i64> = tx
                .query_row(
                    "SELECT revision FROM meetings WHERE id=?1 AND deleted=0",
                    [id.to_string()],
                    |r| r.get(0),
                )
                .optional()?;
            ensure!(
                revision == Some(expected),
                "Meeting changed; audio retained for retry"
            );
        }
        let old: Option<String> = tx.query_row("SELECT input_json FROM transcripts t JOIN meetings m ON m.id=t.meeting_id WHERE t.meeting_id=?1 AND source=?2 AND m.deleted=0",params![id.to_string(),source.as_str()],|r| r.get(0)).optional()?;
        if old.as_deref() == Some(&json) {
            tx.commit()?;
            return Ok(expected);
        }
        ensure!(tx.execute("UPDATE meetings SET revision=revision+1,updated_ms=?1,state=CASE WHEN state='prepared' THEN 'transcript_ready' ELSE state END WHERE id=?2 AND revision=?3 AND deleted=0 AND state!='recording'",params![now,id.to_string(),expected])? == 1, "meeting changed or recording is active");
        let segments: Vec<SavedSegment> = input
            .into_iter()
            .enumerate()
            .map(|(i, s)| SavedSegment {
                id: format!("{id}:{}:{}:{i}", source.as_str(), expected + 1),
                start_ms: s.start_ms,
                end_ms: s.end_ms,
                text: s.text,
            })
            .collect();
        tx.execute("INSERT INTO transcripts(meeting_id,source,input_json,saved_json) VALUES(?1,?2,?3,?4) ON CONFLICT(meeting_id,source) DO UPDATE SET input_json=excluded.input_json,saved_json=excluded.saved_json",params![id.to_string(),source.as_str(),json,serde_json::to_string(&segments)?])?;
        tx.commit()?;
        self.flush_meeting_file(id)?;
        Ok(expected + 1)
    }
    pub fn delete(&mut self, id: Uuid, expected: i64, now: i64) -> Result<()> {
        let path = self.recording_path(id);
        let lock = self.capture_lock(id)?;
        lock.try_lock().context("recording or recovery is active")?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        ensure!(tx.execute("UPDATE meetings SET deleted=1,title='',notes='',updated_ms=?1,revision=revision+1 WHERE id=?2 AND revision=?3 AND state!='recording' AND deleted=0",params![now,id.to_string(),expected])? == 1,"meeting changed or recording is active");
        if path.exists() {
            std::fs::remove_dir_all(path)?;
        }
        tx.execute(
            "DELETE FROM meeting_analyses WHERE meeting_id=?1",
            [id.to_string()],
        )?;
        tx.execute(
            "DELETE FROM meeting_action_reviews WHERE meeting_id=?1",
            [id.to_string()],
        )?;
        tx.execute(
            "DELETE FROM transcripts WHERE meeting_id=?1",
            [id.to_string()],
        )?;
        tx.commit()?;
        self.flush_meeting_file(id)?;
        Ok(())
    }
    /// Hold while reading local audio so deletion/recovery cannot mutate it.
    pub fn lock_recording_files(&self, id: Uuid) -> Result<RecordingFilesLock> {
        let lock = self.capture_lock(id)?;
        lock.try_lock().context("recording or recovery is active")?;
        Ok(RecordingFilesLock {
            _file: lock,
            account_dir: self.account_dir.clone(),
            id,
        })
    }
    fn capture_lock(&self, id: Uuid) -> Result<File> {
        open_lock(&self.account_dir, id)
    }
}

fn open_lock(account: &Path, id: Uuid) -> Result<File> {
    let path = account.join("recordings").join(format!("{id}.lock"));
    ensure!(!path.is_symlink(), "capture lock cannot be a symlink");
    let mut options = std::fs::OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    Ok(options.open(path)?)
}

mod analysis;
#[cfg(test)]
mod cleanup_tests;
#[cfg(test)]
mod tests;

pub use analysis::{ActionReview, AttachedAnalysis};
