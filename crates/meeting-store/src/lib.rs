//! Private capture-job spool. Completed meetings are saved by Core's Database module.
mod analysis;
mod attribution;
mod dedup;
mod document;
mod markdown;
mod recovery;
mod speakers;
mod types;

pub use analysis::{ActionReview, AttachedAnalysis};
pub use document::{export_text, parse_transcript_import, MAX_IMPORT_BYTES};
pub use markdown::{agent_summary, agent_transcript, export_markdown};
pub use recovery::repair_checkpointed_wav;
pub use types::*;

use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub fn now_ms() -> Result<i64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)?
        .as_millis()
        .try_into()?)
}

pub fn private_dir(path: &Path) -> Result<()> {
    fs::create_dir_all(path)?;
    ensure!(
        !fs::symlink_metadata(path)?.file_type().is_symlink(),
        "invalid meeting directory"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

pub struct RecordingFilesLock {
    _file: File,
    id: Uuid,
    account_dir: PathBuf,
}

#[derive(Serialize, Deserialize)]
struct Pending {
    #[serde(default)]
    named_recap: bool,
    meeting: Meeting,
    automatic: bool,
    #[serde(default)]
    cloud_transcription: bool,
    #[serde(default)]
    generate_title: bool,
    lease: Option<Uuid>,
    #[serde(default)]
    recovery_checked: bool,
    #[serde(default)]
    transcription_attempts: u32,
    #[serde(default)]
    transcription_retry_ms: i64,
    #[serde(default)]
    preview: Vec<Track>,
    summary_retry_ms: i64,
    published_revision: Option<i64>,
    #[serde(default)]
    publish_retry_ms: i64,
}

pub struct Store {
    account_dir: PathBuf,
}

impl Store {
    pub fn open(root: &Path, account: Uuid) -> Result<Self> {
        private_dir(root)?;
        let account_dir = root.join(account.to_string());
        private_dir(&account_dir)?;
        private_dir(&account_dir.join("jobs"))?;
        private_dir(&account_dir.join("recordings"))?;
        Ok(Self { account_dir })
    }

    fn lock(&self, path: &Path) -> Result<File> {
        ensure!(!path.is_symlink(), "invalid meeting lock");
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        Ok(options.open(path)?)
    }

    fn state_lock(&self) -> Result<File> {
        let file = self.lock(&self.account_dir.join("jobs.lock"))?;
        file.lock()?;
        Ok(file)
    }

    fn job_path(&self, id: Uuid) -> PathBuf {
        self.account_dir.join("jobs").join(format!("{id}.json"))
    }

    pub fn recording_path(&self, id: Uuid) -> PathBuf {
        self.account_dir.join("recordings").join(id.to_string())
    }

    fn load(&self, id: Uuid) -> Result<Pending> {
        let path = self.job_path(id);
        ensure!(!path.is_symlink(), "invalid capture job");
        Ok(serde_json::from_reader(File::open(path)?)?)
    }

    fn write(&self, job: &Pending) -> Result<()> {
        let path = self.job_path(job.meeting.id);
        let directory = self.account_dir.join("jobs");
        let mut temp = tempfile::NamedTempFile::new_in(&directory)?;
        serde_json::to_writer(&mut temp, job)?;
        temp.as_file().sync_all()?;
        temp.persist(path)?;
        #[cfg(unix)]
        File::open(directory)?.sync_all()?;
        Ok(())
    }

    fn update(&self, id: Uuid, change: impl FnOnce(&mut Pending) -> Result<()>) -> Result<Meeting> {
        let _guard = self.state_lock()?;
        let mut job = self.load(id)?;
        change(&mut job)?;
        self.write(&job)?;
        Ok(job.meeting)
    }

    fn ids(&self) -> Result<Vec<Uuid>> {
        Ok(fs::read_dir(self.account_dir.join("jobs"))?
            .filter_map(|entry| {
                let entry = entry.ok()?;
                let path = entry.path();
                if path.extension()?.to_str()? != "json" || !entry.file_type().ok()?.is_file() {
                    return None;
                }
                Uuid::parse_str(path.file_stem()?.to_str()?).ok()
            })
            .collect())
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
        self.create_with_capture_mode(id, title, now, automatic, automatic)
    }

    pub fn create_with_capture_mode(
        &mut self,
        id: Uuid,
        title: &str,
        now: i64,
        automatic: bool,
        cloud_transcription: bool,
    ) -> Result<Meeting> {
        let title = title.trim();
        let generate_title = cloud_transcription && title.is_empty();
        let title = if generate_title {
            "Untitled meeting"
        } else {
            title
        };
        ensure!(
            !title.is_empty() && title.chars().count() <= 200,
            "invalid meeting title"
        );
        let _guard = self.state_lock()?;
        ensure!(!self.job_path(id).exists(), "capture job exists");
        let job = Pending {
            named_recap: false,
            meeting: Meeting {
                id,
                title: title.into(),
                state: MeetingState::Prepared,
                revision: 0,
                notes: String::new(),
                created_ms: now,
                updated_ms: now,
                mic_frames: 0,
                system_frames: 0,
                tracks: vec![],
                analysis: None,
                auto_summary: cloud_transcription.then(|| "pending".into()),
                action_reviews: vec![],
                audio_available: false,
                audio_cleanup_pending: false,
                cross_source_alignment_verified: false,
            },
            automatic,
            cloud_transcription,
            generate_title,
            lease: None,
            recovery_checked: false,
            transcription_attempts: 0,
            transcription_retry_ms: 0,
            preview: vec![],
            summary_retry_ms: 0,
            published_revision: None,
            publish_retry_ms: 0,
        };
        self.write(&job)?;
        Ok(job.meeting)
    }

    pub fn get(&self, id: Uuid) -> Result<Meeting> {
        Ok(self.load(id)?.meeting)
    }

    pub fn list(&self, offset: u32, limit: u32) -> Result<Vec<MeetingSummary>> {
        let mut meetings: Vec<_> = self
            .ids()?
            .into_iter()
            .filter_map(|id| self.get(id).ok())
            .collect();
        meetings.sort_by_key(|meeting| std::cmp::Reverse((meeting.created_ms, meeting.id)));
        Ok(meetings
            .into_iter()
            .skip(offset as usize)
            .take(limit as usize)
            .map(|meeting| meeting.listing())
            .collect())
    }

    pub fn pending_meetings(&self) -> Result<Vec<(Meeting, bool, i64)>> {
        Ok(self
            .ids()?
            .into_iter()
            .filter_map(|id| self.load(id).ok())
            .filter(|job| {
                (job.meeting.state == MeetingState::Recording
                    || job.meeting.audio_available
                    || (!job.meeting.tracks.is_empty()
                        && job.published_revision != Some(job.meeting.revision)))
                    && job.meeting.state != MeetingState::Prepared
            })
            .map(|job| {
                (
                    job.meeting,
                    job.cloud_transcription,
                    job.transcription_retry_ms,
                )
            })
            .collect())
    }

    pub fn uses_cloud_transcription(&self, id: Uuid) -> Result<bool> {
        Ok(self.load(id)?.cloud_transcription)
    }

    // Drafts never advance the recording lease/revision or enter recap generation.
    pub fn with_preview(&self, id: Uuid) -> Result<Meeting> {
        let mut job = self.load(id)?;
        if !job.meeting.audio_cleanup_pending {
            for track in job.preview {
                if !job.meeting.tracks.iter().any(|t| t.source == track.source) {
                    job.meeting.tracks.push(track);
                }
            }
        }
        Ok(job.meeting)
    }

    pub fn preview_track(&self, id: Uuid, source: Source, segments: &[Segment]) -> Result<()> {
        let segments = validate_segments(segments)?;
        let timeline = speakers::Timeline::read(&self.recording_path(id), source);
        self.update(id, |job| {
            ensure!(
                job.cloud_transcription && job.meeting.state == MeetingState::Recording,
                "recording ended"
            );
            job.preview.retain(|t| t.source != source);
            let mut track = Track {
                source,
                segments: segments
                    .into_iter()
                    .enumerate()
                    .map(|(i, s)| SavedSegment {
                        speaker: None,
                        id: format!("{id}:{}:draft:{i}", source.as_str()),
                        start_ms: s.start_ms,
                        end_ms: s.end_ms,
                        text: s.text,
                    })
                    .collect(),
            };
            timeline.apply(&mut track, &Default::default());
            job.preview.push(track);
            Ok(())
        })?;
        Ok(())
    }

    pub fn defer_transcription(&self, id: Uuid, now: i64) -> Result<()> {
        self.update(id, |job| {
            job.transcription_retry_ms =
                now + (30_000i64 << job.transcription_attempts.min(5)).min(900_000);
            job.transcription_attempts = job.transcription_attempts.saturating_add(1);
            Ok(())
        })?;
        Ok(())
    }

    pub fn pending_auto_transcriptions(&self) -> Result<Vec<Uuid>> {
        let now = now_ms()?;
        Ok(self
            .ids()?
            .into_iter()
            .filter(|id| {
                self.load(*id).is_ok_and(|job| {
                    (job.automatic
                        || job.cloud_transcription
                        || job.meeting.state == MeetingState::Interrupted)
                        && job.transcription_retry_ms <= now
                        && job.meeting.audio_available
                        && !job.meeting.audio_cleanup_pending
                        && matches!(
                            job.meeting.state,
                            MeetingState::Captured
                                | MeetingState::Partial
                                | MeetingState::Interrupted
                        )
                })
            })
            .collect())
    }

    pub fn lock_recording_files(&self, id: Uuid) -> Result<RecordingFilesLock> {
        let file = self.lock(
            &self
                .account_dir
                .join("recordings")
                .join(format!("{id}.lock")),
        )?;
        file.try_lock().context("recording or recovery is active")?;
        Ok(RecordingFilesLock {
            _file: file,
            id,
            account_dir: self.account_dir.clone(),
        })
    }

    pub fn begin_recording(&mut self, id: Uuid, token: Uuid, now: i64) -> Result<()> {
        self.update(id, |job| {
            ensure!(
                job.meeting.state == MeetingState::Prepared,
                "capture job already started"
            );
            job.lease = Some(token);
            job.meeting.state = MeetingState::Recording;
            job.meeting.touch(now);
            Ok(())
        })?;
        Ok(())
    }

    pub fn checkpoint(
        &mut self,
        id: Uuid,
        token: Uuid,
        mic: u64,
        system: u64,
        now: i64,
    ) -> Result<()> {
        self.update(id, |job| {
            ensure!(job.lease == Some(token), "recording lease changed");
            job.meeting.mic_frames = job.meeting.mic_frames.max(mic);
            job.meeting.system_frames = job.meeting.system_frames.max(system);
            job.meeting.audio_available |= mic > 0 || system > 0;
            job.meeting.updated_ms = now;
            Ok(())
        })?;
        Ok(())
    }

    pub fn finish_recording(
        &mut self,
        id: Uuid,
        token: Uuid,
        state: MeetingState,
        now: i64,
    ) -> Result<Meeting> {
        self.update(id, |job| {
            ensure!(job.lease == Some(token), "recording lease changed");
            job.lease = None;
            job.meeting.state = state;
            job.meeting.touch(now);
            Ok(())
        })
    }

    pub fn recover_interrupted(&self, now: i64) -> Result<Vec<RecoveryReport>> {
        let mut reports = vec![];
        for id in self.ids()? {
            let Ok(_lock) = self.lock_recording_files(id) else {
                continue;
            };
            let Ok(job) = self.load(id) else {
                continue;
            };
            if job.recovery_checked
                || job.meeting.audio_cleanup_pending
                || !matches!(
                    job.meeting.state,
                    MeetingState::Recording | MeetingState::Interrupted
                )
            {
                continue;
            }
            let path = self.recording_path(id);
            // A previously transcribed interrupted meeting can still be awaiting publication.
            if job.meeting.state == MeetingState::Interrupted && !path.is_dir() {
                continue;
            }
            let tracks: Vec<_> = [Source::Mic, Source::System]
                .into_iter()
                .map(|source| {
                    let path = path.join(format!("{}.wav", source.as_str()));
                    let result = match fs::symlink_metadata(&path) {
                        Ok(_) => repair_checkpointed_wav(&path),
                        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(0),
                        Err(error) => Err(error.into()),
                    };
                    match result {
                        Ok(frames) => RecoveredTrack {
                            source,
                            recovered_frames: Some(frames),
                            error: None,
                        },
                        Err(error) => RecoveredTrack {
                            source,
                            recovered_frames: None,
                            error: Some(error.to_string()),
                        },
                    }
                })
                .collect();
            self.update(id, |job| {
                for track in &tracks {
                    if let Some(frames) = track.recovered_frames {
                        match track.source {
                            Source::Mic => job.meeting.mic_frames = frames,
                            Source::System => job.meeting.system_frames = frames,
                        }
                    }
                }
                job.lease = None;
                job.recovery_checked = true;
                job.meeting.state = MeetingState::Interrupted;
                job.meeting.audio_available =
                    job.meeting.mic_frames > 0 || job.meeting.system_frames > 0;
                job.meeting.touch(now);
                Ok(())
            })?;
            reports.push(RecoveryReport {
                id,
                tracks,
                recording_resumed: false,
            });
        }
        Ok(reports)
    }

    pub fn save_processed_transcript(
        &mut self,
        id: Uuid,
        expected: i64,
        source: Source,
        input: &[Segment],
        now: i64,
    ) -> Result<i64> {
        Ok(self
            .save_transcript(id, expected, source, input, now)?
            .revision)
    }

    pub fn save_transcript(
        &mut self,
        id: Uuid,
        expected: i64,
        source: Source,
        input: &[Segment],
        now: i64,
    ) -> Result<Meeting> {
        let input = validate_segments(input)?;
        let timeline = speakers::Timeline::read(&self.recording_path(id), source);
        self.update(id, |job| {
            let meeting = &mut job.meeting;
            ensure!(
                meeting.revision == expected && meeting.state != MeetingState::Recording,
                "capture job changed"
            );
            let segments = input
                .into_iter()
                .enumerate()
                .map(|(i, segment)| SavedSegment {
                    speaker: None,
                    id: format!("{id}:{}:{}:{i}", source.as_str(), expected + 1),
                    start_ms: segment.start_ms,
                    end_ms: segment.end_ms,
                    text: segment.text,
                })
                .collect();
            meeting.tracks.retain(|track| track.source != source);
            let mut track = Track { source, segments };
            timeline.apply(&mut track, &Default::default());
            meeting.tracks.push(track);
            if let Some(analysis) = meeting.analysis.as_mut() {
                analysis.stale = true;
            }
            if meeting.state == MeetingState::Prepared {
                meeting.state = MeetingState::TranscriptReady;
            }
            meeting.touch(now);
            Ok(())
        })
    }

    pub fn save_translated_tracks(
        &self,
        id: Uuid,
        expected: i64,
        translated: &[(Source, Vec<Segment>)],
        now: i64,
    ) -> Result<i64> {
        let meeting = self.update(id, |job| {
            let meeting = &mut job.meeting;
            ensure!(
                meeting.revision == expected
                    && meeting.audio_available
                    && !meeting.audio_cleanup_pending,
                "capture job changed"
            );
            ensure!(
                translated.len() == meeting.tracks.len(),
                "translation track count changed"
            );
            let mut changed = false;
            for track in &mut meeting.tracks {
                let (_, segments) = translated
                    .iter()
                    .find(|(source, _)| *source == track.source)
                    .context("translation is missing a source track")?;
                let segments = validate_segments(segments)?;
                ensure!(
                    segments.len() == track.segments.len(),
                    "translation turn count changed"
                );
                for (original, translated) in track.segments.iter_mut().zip(segments) {
                    ensure!(
                        (original.start_ms, original.end_ms)
                            == (translated.start_ms, translated.end_ms),
                        "translation turn timing changed"
                    );
                    if original.text != translated.text {
                        original.text = translated.text;
                        changed = true;
                    }
                }
            }
            if changed {
                if let Some(analysis) = meeting.analysis.as_mut() {
                    analysis.stale = true;
                }
                meeting.touch(now);
            }
            Ok(())
        })?;
        Ok(meeting.revision)
    }

    pub fn voice_inputs(&self, id: Uuid) -> Result<(Vec<Track>, bool)> {
        let job = self.load(id)?;
        let call = job.automatic || self.recording_path(id).join("speakers.jsonl").exists();
        Ok((job.meeting.tracks, call))
    }

    pub fn queue_audio_cleanup(
        &mut self,
        id: Uuid,
        expected: i64,
        lock: &RecordingFilesLock,
        now: i64,
        labels: &std::collections::HashMap<String, String>,
    ) -> Result<()> {
        ensure!(
            lock.id == id && lock.account_dir == self.account_dir,
            "capture lock mismatch"
        );
        self.update(id, |job| {
            let meeting = &mut job.meeting;
            ensure!(
                meeting.revision == expected && meeting.state != MeetingState::Recording,
                "capture job changed"
            );
            let path = self.recording_path(id);
            ensure!(!path.is_symlink(), "invalid recording directory");
            for (source, frames) in [
                (Source::Mic, meeting.mic_frames),
                (Source::System, meeting.system_frames),
            ] {
                let path = path.join(format!("{}.wav", source.as_str()));
                let actual = match fs::symlink_metadata(&path) {
                    Ok(_) => verified_frames(&path)?,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound && frames == 0 => 0,
                    Err(error) => return Err(error.into()),
                };
                ensure!(
                    actual == frames,
                    "recover uncheckpointed audio before cleanup"
                );
                ensure!(
                    frames == 0 || meeting.tracks.iter().any(|track| track.source == source),
                    "save both captured tracks before cleanup"
                );
            }
            // Only updated Core versions accept the optional name in the analysis contract.
            job.named_recap = path.join("system.long-windows").exists();
            // Commit labels and cleanup intent in the same revision. Never persist
            // model features, a voice index or any cross-meeting identifiers.
            if !labels.is_empty() {
                let timeline = speakers::Timeline::read(&path, Source::System);
                for track in &mut meeting.tracks {
                    timeline.apply(track, labels);
                }
            }
            dedup::clean(&mut meeting.tracks);
            job.preview.clear();
            job.transcription_retry_ms = 0;
            meeting.audio_cleanup_pending = true;
            meeting.touch(now);
            Ok(())
        })?;
        Ok(())
    }

    pub fn cleanup_audio(&mut self, id: Uuid, now: i64) -> Result<Meeting> {
        let _lock = self.lock_recording_files(id)?;
        let job = self.load(id)?;
        if !job.meeting.audio_cleanup_pending {
            return Ok(job.meeting);
        }
        ensure!(
            !job.cloud_transcription || job.published_revision == Some(job.meeting.revision),
            "Waiting for Core to acknowledge the transcript"
        );
        match fs::remove_dir_all(self.recording_path(id)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        self.update(id, |job| {
            job.meeting.audio_available = false;
            job.meeting.audio_cleanup_pending = false;
            job.meeting.touch(now);
            Ok(())
        })
    }

    pub fn cleanup_pending_audio(&mut self, now: i64) -> Result<Vec<Uuid>> {
        Ok(self
            .ids()?
            .into_iter()
            .filter(|id| {
                self.get(*id)
                    .is_ok_and(|meeting| meeting.audio_cleanup_pending)
                    && self.cleanup_audio(*id, now).is_ok()
            })
            .collect())
    }

    pub fn next_publish(&self) -> Result<Option<Meeting>> {
        let now = now_ms()?;
        Ok(self
            .ids()?
            .into_iter()
            .filter_map(|id| {
                let job = self.load(id).ok()?;
                let meeting = job.meeting;
                (matches!(
                    meeting.state,
                    MeetingState::Captured
                        | MeetingState::Partial
                        | MeetingState::Interrupted
                        | MeetingState::TranscriptReady
                ) && (meeting.mic_frames > 0
                    || meeting.system_frames > 0
                    || !meeting.tracks.is_empty())
                    && job.publish_retry_ms <= now
                    && job.published_revision != Some(meeting.revision))
                .then_some(meeting)
            })
            .min_by_key(|meeting| (meeting.created_ms, meeting.id)))
    }

    pub fn defer_publish(&self, id: Uuid, revision: i64, until: i64) -> Result<()> {
        self.update(id, |job| {
            if job.meeting.revision == revision {
                job.publish_retry_ms = until;
            }
            Ok(())
        })?;
        Ok(())
    }

    /// Release only the acknowledged snapshot. Keep pending summaries and newer revisions.
    pub fn finish_publish(&self, id: Uuid, revision: i64) -> Result<()> {
        let _guard = self.state_lock()?;
        let mut job = self.load(id)?;
        if job.meeting.revision == revision
            && !job.meeting.audio_available
            && !job.meeting.audio_cleanup_pending
            && (job.meeting.auto_summary.is_none()
                || job.meeting.analysis.is_some()
                || job.meeting.auto_summary.as_deref() == Some("unavailable")
                || !job
                    .meeting
                    .tracks
                    .iter()
                    .any(|track| !track.segments.is_empty()))
        {
            fs::remove_file(self.job_path(id))?;
        } else {
            job.published_revision = Some(revision);
            self.write(&job)?;
        }
        Ok(())
    }
}

fn verified_frames(path: &Path) -> Result<u64> {
    let meta = std::fs::symlink_metadata(path)?;
    ensure!(
        meta.is_file() && !meta.file_type().is_symlink(),
        "Audio must be a regular file"
    );
    if meta.len() < 44 {
        return Ok(0);
    }
    let mut file = File::open(path)?;
    let mut header = [0u8; 44];
    file.read_exact(&mut header)?;
    let bytes = u32::from_le_bytes(header[40..44].try_into()?) as u64;
    ensure!(
        &header[..4] == b"RIFF"
            && &header[8..16] == b"WAVEfmt "
            && u32::from_le_bytes(header[16..20].try_into()?) == 16
            && u16::from_le_bytes(header[20..22].try_into()?) == 1
            && u16::from_le_bytes(header[22..24].try_into()?) == 1
            && u32::from_le_bytes(header[24..28].try_into()?) == 16000
            && u16::from_le_bytes(header[34..36].try_into()?) == 16
            && &header[36..40] == b"data"
            && bytes.is_multiple_of(2)
            && meta.len() == 44 + bytes
            && u32::from_le_bytes(header[4..8].try_into()?) as u64 == 36 + bytes
            && bytes <= 230_400_000,
        "Recover interrupted audio before cleanup; audio has uncheckpointed or unsupported data"
    );
    Ok(bytes / 2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_pending_captures_keep_local_transcription() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::open(directory.path(), Uuid::new_v4()).unwrap();
        let id = Uuid::new_v4();
        store
            .create_with_transcription(id, "Slack huddle", now_ms().unwrap(), true)
            .unwrap();
        assert!(store.uses_cloud_transcription(id).unwrap());
        let path = store.job_path(id);
        let mut existing: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        existing
            .as_object_mut()
            .unwrap()
            .remove("cloud_transcription");
        fs::write(path, serde_json::to_vec(&existing).unwrap()).unwrap();
        assert!(!store.uses_cloud_transcription(id).unwrap());
    }

    #[test]
    fn platform_names_survive_preview_finalization_export_and_reopen() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        let id = Uuid::new_v4();
        let lease = Uuid::new_v4();
        store
            .create_with_capture_mode(id, "Meet", 1, true, true)
            .unwrap();
        store.begin_recording(id, lease, 2).unwrap();
        let dir = store.recording_path(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("speakers.jsonl"), "[0,\"Priya\"]\n[1000,null]\n").unwrap();
        let speech = [Segment {
            start_ms: 100,
            end_ms: 800,
            text: "hello".into(),
        }];
        store.preview_track(id, Source::System, &speech).unwrap();
        assert_eq!(
            store.with_preview(id).unwrap().tracks[0].segments[0]
                .speaker
                .as_deref(),
            Some("Priya")
        );
        store.checkpoint(id, lease, 16000, 16000, 3).unwrap();
        let m = store
            .finish_recording(id, lease, MeetingState::Captured, 4)
            .unwrap();
        let m = store
            .save_transcript(id, m.revision, Source::Mic, &speech, 5)
            .unwrap();
        store
            .save_transcript(id, m.revision, Source::System, &speech, 6)
            .unwrap();
        fs::remove_dir_all(dir).unwrap();
        let m = Store::open(temp.path(), owner).unwrap().get(id).unwrap();
        assert_eq!(m.tracks[0].segments[0].speaker, None);
        assert_eq!(m.tracks[1].segments[0].speaker.as_deref(), Some("Priya"));
        assert!(export_text(&m).contains("Priya: hello"));
        assert!(export_markdown(&m).contains("Priya: hello"));
        assert!(agent_transcript(&m).unwrap().contains("[Priya 100 ms]"));
    }

    #[test]
    fn simultaneous_previews_keep_both_sources_and_remote_names_separate() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        let id = Uuid::new_v4();
        let lease = Uuid::new_v4();
        store
            .create_with_capture_mode(id, "Overlap", 1, true, true)
            .unwrap();
        store.begin_recording(id, lease, 2).unwrap();
        fs::create_dir_all(store.recording_path(id)).unwrap();
        fs::write(
            store.recording_path(id).join("speakers.jsonl"),
            r#"[0,"Remote"]"#,
        )
        .unwrap();
        let barrier = std::sync::Barrier::new(2);
        let root = temp.path();
        std::thread::scope(|scope| {
            for source in [Source::Mic, Source::System] {
                let ready = &barrier;
                scope.spawn(move || {
                    let journal = Store::open(root, owner).unwrap();
                    ready.wait();
                    journal
                        .preview_track(
                            id,
                            source,
                            &[Segment {
                                start_ms: 0,
                                end_ms: 3000,
                                text: source.as_str().into(),
                            }],
                        )
                        .unwrap();
                });
            }
        });
        let draft = store.with_preview(id).unwrap();
        assert_eq!(draft.tracks.len(), 2);
        for track in draft.tracks {
            let s = &track.segments[0];
            assert_eq!(s.text, track.source.as_str());
            assert_eq!(
                s.speaker.as_deref(),
                (track.source == Source::System).then_some("Remote")
            );
        }
        assert!(store.get(id).unwrap().tracks.is_empty());
    }

    #[test]
    fn drafts_and_backoff_survive_restart_without_becoming_final() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        let id = Uuid::new_v4();
        let lease = Uuid::new_v4();
        store
            .create_with_capture_mode(id, "Planning", 1, true, true)
            .unwrap();
        store.begin_recording(id, lease, 2).unwrap();
        store.checkpoint(id, lease, 480000, 480000, 3).unwrap();
        let before = store.get(id).unwrap();
        store
            .preview_track(
                id,
                Source::System,
                &[Segment {
                    start_ms: 100,
                    end_ms: 500,
                    text: "kal deploy".into(),
                }],
            )
            .unwrap();
        assert_eq!(before.revision, store.get(id).unwrap().revision);
        assert!(store.next_publish().unwrap().is_none());
        store
            .finish_recording(id, lease, MeetingState::Captured, 4)
            .unwrap();
        store.defer_transcription(id, now_ms().unwrap()).unwrap();
        drop(store);
        let reopened = Store::open(temp.path(), owner).unwrap();
        assert!(reopened.pending_auto_transcriptions().unwrap().is_empty());
        assert!(reopened.get(id).unwrap().tracks.is_empty());
        assert_eq!(
            reopened.with_preview(id).unwrap().tracks[0].segments[0].text,
            "kal deploy"
        );
        reopened.defer_transcription(id, 1).unwrap();
        assert_eq!(reopened.pending_meetings().unwrap()[0].2, 60001);
        assert_eq!(reopened.pending_auto_transcriptions().unwrap(), vec![id]);
    }

    #[test]
    fn manual_capture_mode_only_queues_cloud_audio_after_explicit_opt_in() {
        let directory = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let mut store = Store::open(directory.path(), owner).unwrap();
        let local = Uuid::new_v4();
        let cloud = Uuid::new_v4();
        for (id, opted_in) in [(local, false), (cloud, true)] {
            let token = Uuid::new_v4();
            let meeting = store
                .create_with_capture_mode(id, "Planning", 1, false, opted_in)
                .unwrap();
            assert_eq!(meeting.auto_summary.is_some(), opted_in);
            store.begin_recording(id, token, 2).unwrap();
            store.checkpoint(id, token, 160, 0, 3).unwrap();
            store
                .finish_recording(id, token, MeetingState::Captured, 4)
                .unwrap();
        }
        let reopened = Store::open(directory.path(), owner).unwrap();
        assert_eq!(reopened.pending_auto_transcriptions().unwrap(), vec![cloud]);
        assert_eq!(reopened.pending_meetings().unwrap().len(), 2);
    }

    #[test]
    fn interrupted_manual_recording_queues_local_transcription_without_enabling_cloud() {
        let directory = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let mut store = Store::open(directory.path(), owner).unwrap();
        let id = Uuid::new_v4();
        let token = Uuid::new_v4();
        store.create(id, "Local meeting", 1).unwrap();
        store.begin_recording(id, token, 2).unwrap();
        store.checkpoint(id, token, 160, 0, 3).unwrap();
        store
            .finish_recording(id, token, MeetingState::Interrupted, 4)
            .unwrap();
        let reopened = Store::open(directory.path(), owner).unwrap();
        assert_eq!(reopened.pending_auto_transcriptions().unwrap(), vec![id]);
        assert!(!reopened.uses_cloud_transcription(id).unwrap());
        assert!(reopened.get(id).unwrap().auto_summary.is_none());
    }

    #[test]
    fn translated_tracks_preserve_segment_ids_sources_and_timing() {
        let temp = tempfile::tempdir().unwrap();
        let mut store = Store::open(temp.path(), Uuid::new_v4()).unwrap();
        let id = Uuid::new_v4();
        let token = Uuid::new_v4();
        store.create(id, "Mixed-language call", 1).unwrap();
        store.begin_recording(id, token, 2).unwrap();
        store.checkpoint(id, token, 160, 160, 3).unwrap();
        let mut rev = store
            .finish_recording(id, token, MeetingState::Captured, 4)
            .unwrap()
            .revision;
        for (source, text) in [
            (Source::Mic, "कल तक ready"),
            (Source::System, "Merci, Alex!"),
        ] {
            rev = store
                .save_processed_transcript(
                    id,
                    rev,
                    source,
                    &[Segment {
                        start_ms: 20,
                        end_ms: 100,
                        text: text.into(),
                    }],
                    5,
                )
                .unwrap();
        }
        let original = store.get(id).unwrap();
        let mut tracks = vec![
            (
                Source::Mic,
                vec![Segment {
                    start_ms: 20,
                    end_ms: 100,
                    text: "kal tak ready".into(),
                }],
            ),
            (
                Source::System,
                vec![Segment {
                    start_ms: 20,
                    end_ms: 101,
                    text: "Thank you, Alex!".into(),
                }],
            ),
        ];
        assert!(store.save_translated_tracks(id, rev, &tracks, 6).is_err());
        assert_eq!(
            store.get(id).unwrap().tracks[0].segments[0].text,
            "कल तक ready"
        );
        tracks[1].1[0].end_ms = 100;
        let next = store.save_translated_tracks(id, rev, &tracks, 7).unwrap();
        assert_eq!(next, rev + 1);
        let translated = store.get(id).unwrap();
        for (track, original) in translated.tracks.iter().zip(&original.tracks) {
            assert_eq!(track.source, original.source);
            let segment = &track.segments[0];
            assert_eq!(segment.id, original.segments[0].id);
            assert_eq!((segment.start_ms, segment.end_ms), (20, 100));
        }
        assert_eq!(translated.tracks[0].segments[0].text, "kal tak ready");
        assert_eq!(translated.tracks[1].segments[0].text, "Thank you, Alex!");
    }

    #[test]
    fn a_completed_capture_can_publish_before_transcription_without_releasing_audio() {
        let temp = tempfile::tempdir().unwrap();
        let id = Uuid::new_v4();
        let token = Uuid::new_v4();
        let mut store = Store::open(temp.path(), Uuid::new_v4()).unwrap();
        store.create(id, "Sample", 1).unwrap();
        store.begin_recording(id, token, 2).unwrap();
        store.checkpoint(id, token, 160, 0, 3).unwrap();
        assert!(store.next_publish().unwrap().is_none());
        store
            .finish_recording(id, token, MeetingState::Captured, 4)
            .unwrap();
        let captured = store.next_publish().unwrap().unwrap();
        assert!(captured.tracks.is_empty());
        store.finish_publish(id, captured.revision).unwrap();
        assert!(store.get(id).unwrap().audio_available);
        assert!(store.next_publish().unwrap().is_none());
    }

    #[test]
    fn acknowledged_capture_is_removed_without_erasing_a_newer_revision() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let id = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        store.create(id, "Sample", 1).unwrap();
        let first = store
            .save_transcript(
                id,
                0,
                Source::Mic,
                &[Segment {
                    start_ms: 0,
                    end_ms: 1,
                    text: "First".into(),
                }],
                2,
            )
            .unwrap();
        let second = store
            .save_transcript(
                id,
                first.revision,
                Source::Mic,
                &[Segment {
                    start_ms: 0,
                    end_ms: 1,
                    text: "Second".into(),
                }],
                3,
            )
            .unwrap();
        store.finish_publish(id, first.revision).unwrap();
        drop(store);
        let store = Store::open(temp.path(), owner).unwrap();
        assert_eq!(
            store.next_publish().unwrap().unwrap().revision,
            second.revision
        );
        store.finish_publish(id, second.revision).unwrap();
        assert!(store.get(id).is_err());
        assert!(store.next_publish().unwrap().is_none());
    }
}
