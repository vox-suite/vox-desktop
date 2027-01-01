//! Complete the durable two-source transcript before removing temporary audio.
use anyhow::{ensure, Result};
use std::{
    collections::HashMap,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use uuid::Uuid;
use vox_meeting_store::{now_ms, MeetingState, Segment, Source, Store, Track};
pub fn transcribe_meeting(
    root: &Path,
    account: Uuid,
    id: Uuid,
    stopped: &AtomicBool,
    infer: impl FnMut(Source, &Path, &Path) -> Result<Vec<Segment>>,
) -> Result<()> {
    transcribe_meeting_with_translation(root, account, id, stopped, infer, || None)
}

pub fn transcribe_meeting_with_translation(
    root: &Path,
    account: Uuid,
    id: Uuid,
    stopped: &AtomicBool,
    infer: impl FnMut(Source, &Path, &Path) -> Result<Vec<Segment>>,
    translate: impl FnOnce() -> Option<Vec<(Source, Vec<Segment>)>>,
) -> Result<()> {
    finalize(
        root,
        account,
        id,
        stopped,
        infer,
        translate,
        |_, _, _, _| Ok(HashMap::new()),
    )
}

pub fn finalize(
    root: &Path,
    account: Uuid,
    id: Uuid,
    stopped: &AtomicBool,
    mut infer: impl FnMut(Source, &Path, &Path) -> Result<Vec<Segment>>,
    translate: impl FnOnce() -> Option<Vec<(Source, Vec<Segment>)>>,
    voices: impl FnOnce(&Path, &[Track], bool, i64) -> Result<HashMap<String, String>>,
) -> Result<()> {
    let mut store = Store::open(root, account)?;
    let audio_lock = store.lock_recording_files(id)?;
    let meeting = store.get(id)?;
    ensure!(
        matches!(
            meeting.state,
            MeetingState::Captured
                | MeetingState::Partial
                | MeetingState::Interrupted
                | MeetingState::TranscriptReady
        ),
        "Stop and recover the recording first"
    );
    ensure!(
        meeting.audio_available && !meeting.audio_cleanup_pending,
        "Audio has already been removed or cleanup is pending"
    );
    ensure!(
        meeting.mic_frames > 0 || meeting.system_frames > 0,
        "No recoverable audio; check interrupted recordings first"
    );
    let output = store.recording_path(id);
    let mut expected = meeting.revision;
    // The cloud chunk worker uses the same echo filter on each checkpointed pair.
    let clean_mic = if meeting.mic_frames > 0
        && meeting.system_frames > 0
        && !store.uses_cloud_transcription(id)?
    {
        match crate::echo::prepare_microphone(&output, stopped) {
            Ok(path) => path,
            Err(_) if stopped.load(Ordering::Relaxed) => {
                anyhow::bail!("Transcription cancelled; audio retained");
            }
            Err(_) => {
                eprintln!(
                    "Could not prepare echo-suppressed microphone audio; using original capture"
                );
                None
            }
        }
    } else {
        None
    };
    for (source, frames) in [
        (Source::Mic, meeting.mic_frames),
        (Source::System, meeting.system_frames),
    ] {
        if frames == 0 {
            continue;
        }
        ensure!(
            !stopped.load(Ordering::SeqCst),
            "Local transcription cancelled; audio retained"
        );
        let prefix = output.join(format!("asr-{}", Uuid::new_v4()));
        let captured = output.join(format!("{}.wav", source.as_str()));
        let audio = match source {
            Source::Mic => clean_mic.as_deref().unwrap_or(&captured),
            Source::System => &captured,
        };
        let segments = infer(source, audio, &prefix)?;
        let _ = std::fs::remove_file(prefix.with_extension("json"));
        ensure!(
            !stopped.load(Ordering::SeqCst),
            "Local transcription cancelled; audio retained"
        );
        expected = store.save_processed_transcript(id, expected, source, &segments, now_ms()?)?;
    }
    ensure!(
        !stopped.load(Ordering::SeqCst),
        "Local transcription cancelled; audio retained"
    );
    let translated = translate();
    ensure!(
        !stopped.load(Ordering::SeqCst),
        "Transcription cancelled; audio retained"
    );
    if let Some(tracks) = translated {
        match store.save_translated_tracks(id, expected, &tracks, now_ms()?) {
            Ok(revision) => expected = revision,
            Err(_) => eprintln!("Meeting translation did not match the captured transcript"),
        }
    }
    let (tracks, call) = store.voice_inputs(id)?;
    let labels = voices(&output, &tracks, call, meeting.created_ms).unwrap_or_else(|_| {
        eprintln!("Local speaker processing unavailable; keeping original transcript labels");
        HashMap::new()
    });
    ensure!(
        !stopped.load(Ordering::SeqCst),
        "Transcription cancelled; audio retained"
    );
    store.queue_audio_cleanup(id, expected, &audio_lock, now_ms()?, &labels)?;
    drop(audio_lock);
    if !store.uses_cloud_transcription(id)? {
        store.cleanup_audio(id, now_ms()?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use vox_meeting_store::{now_ms, MeetingState, Store};
    fn setup() -> (tempfile::TempDir, uuid::Uuid, uuid::Uuid) {
        let temp = tempfile::tempdir().unwrap();
        let owner = uuid::Uuid::new_v4();
        let id = uuid::Uuid::new_v4();
        let token = uuid::Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        store
            .create(id, "Public fixture", now_ms().unwrap())
            .unwrap();
        store.begin_recording(id, token, now_ms().unwrap()).unwrap();
        std::fs::create_dir(store.recording_path(id)).unwrap();
        for name in ["mic", "system"] {
            let mut writer = crate::track::TrackWriter::create(
                &store.recording_path(id).join(format!("{name}.wav")),
            )
            .unwrap();
            writer.append(0, &vec![0.1; 160]).unwrap();
            writer.finish().unwrap();
        }
        store
            .checkpoint(id, token, 160, 160, now_ms().unwrap())
            .unwrap();
        store
            .finish_recording(id, token, MeetingState::Captured, now_ms().unwrap())
            .unwrap();
        (temp, owner, id)
    }
    #[test]
    fn voice_labels_survive_cleanup_without_changing_evidence() {
        let (temp, owner, id) = setup();
        let mut original = String::new();
        finalize(
            temp.path(),
            owner,
            id,
            &AtomicBool::new(false),
            |source, _, _| {
                Ok(if source == Source::Mic {
                    vec![Segment {
                        start_ms: 0,
                        end_ms: 10,
                        text: "hello".into(),
                    }]
                } else {
                    vec![]
                })
            },
            || None,
            |dir, tracks, call, _| {
                assert!(!call);
                assert!(dir.join("mic.wav").exists());
                assert_eq!(tracks.len(), 2);
                original = tracks[0].segments[0].id.clone();
                Ok(HashMap::from([(original.clone(), "Speaker 1".into())]))
            },
        )
        .unwrap();
        let store = Store::open(temp.path(), owner).unwrap();
        let meeting = store.get(id).unwrap();
        assert!(!store.recording_path(id).exists());
        let saved = &meeting.tracks[0].segments[0];
        assert_eq!(saved.id, original);
        assert_eq!(saved.text, "hello");
        assert_eq!(saved.speaker.as_deref(), Some("Speaker 1"));
        assert!(vox_meeting_store::agent_transcript(&meeting)
            .unwrap()
            .contains("[Speaker 1 0 ms] hello"));
        assert!(store.display_names(id).unwrap().is_empty());
    }

    #[test]
    fn voice_failure_is_optional_but_cancellation_retains_audio() {
        for cancel in [true, false] {
            let (temp, owner, id) = setup();
            let stop = AtomicBool::new(false);
            let result = finalize(
                temp.path(),
                owner,
                id,
                &stop,
                |_, _, _| Ok(vec![]),
                || None,
                |_, _, _, _| {
                    stop.store(cancel, Ordering::SeqCst);
                    anyhow::bail!("No model")
                },
            );
            let store = Store::open(temp.path(), owner).unwrap();
            assert_eq!(result.is_err(), cancel);
            assert_eq!(store.recording_path(id).join("mic.wav").exists(), cancel);
            assert_eq!(store.get(id).unwrap().tracks.len(), 2);
        }
    }

    #[test]
    fn second_source_failure_keeps_both_audio_files_and_first_transcript() {
        let (temp, owner, id) = setup();
        let mut calls = 0;
        assert!(transcribe_meeting(
            temp.path(),
            owner,
            id,
            &std::sync::atomic::AtomicBool::new(false),
            |_, _, _| {
                calls += 1;
                if calls == 2 {
                    anyhow::bail!("Inference failed");
                }
                Ok(vec![])
            }
        )
        .is_err());
        let store = Store::open(temp.path(), owner).unwrap();
        assert!(store.recording_path(id).join("mic.wav").exists());
        assert!(store.recording_path(id).join("system.wav").exists());
        assert_eq!(store.get(id).unwrap().tracks.len(), 1);
        assert!(!store.get(id).unwrap().audio_cleanup_pending);
    }
    #[test]
    fn final_transcript_and_recap_share_deduplicated_evidence() {
        let (temp, owner, id) = setup();
        transcribe_meeting(
            temp.path(),
            owner,
            id,
            &AtomicBool::new(false),
            |source, _, _| {
                let mut turns = vec![Segment {
                    start_ms: 0,
                    end_ms: 6,
                    text: "Let's review the launch plan.".into(),
                }];
                if source == Source::Mic {
                    turns.push(Segment {
                        start_ms: 6,
                        end_ms: 10,
                        text: "I'll send the notes.".into(),
                    });
                }
                Ok(turns)
            },
        )
        .unwrap();
        let store = Store::open(temp.path(), owner).unwrap();
        let input = store
            .analysis_request(id, vec!["Taylor".into()], "UTC".into())
            .unwrap();
        assert_eq!(input.segments.len(), 2);
        let meeting = store.get(id).unwrap();
        let export = vox_meeting_store::export_markdown(&meeting);
        assert_eq!(export.matches("launch plan").count(), 1);
        assert!(export.contains("### Microphone") && export.contains("### Computer audio"));
        let saved = vox_meeting_store::agent_transcript(&meeting).unwrap();
        assert_eq!(saved.matches("launch plan").count(), 1);
        assert!(saved.contains("[system 0 ms]") && saved.contains("[mic 6 ms]"));
    }

    #[test]
    fn successful_two_source_processing_deletes_audio_and_keeps_transcripts() {
        let (temp, owner, id) = setup();
        transcribe_meeting(
            temp.path(),
            owner,
            id,
            &std::sync::atomic::AtomicBool::new(false),
            |_, _, _| Ok(vec![]),
        )
        .unwrap();
        let store = Store::open(temp.path(), owner).unwrap();
        assert!(!store.recording_path(id).exists());
        assert_eq!(store.get(id).unwrap().tracks.len(), 2);
    }
}

#[cfg(test)]
mod cancellation_tests {
    use super::*;
    #[test]
    fn cancellation_before_inference_never_discards_a_recording() {
        let temp = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4();
        let id = Uuid::new_v4();
        let token = Uuid::new_v4();
        let mut store = Store::open(temp.path(), owner).unwrap();
        store.create(id, "Cancelled", now_ms().unwrap()).unwrap();
        store.begin_recording(id, token, now_ms().unwrap()).unwrap();
        std::fs::create_dir(store.recording_path(id)).unwrap();
        let mut writer =
            crate::track::TrackWriter::create(&store.recording_path(id).join("mic.wav")).unwrap();
        writer.append(0, &[0.1; 160]).unwrap();
        writer.finish().unwrap();
        store
            .checkpoint(id, token, 160, 0, now_ms().unwrap())
            .unwrap();
        store
            .finish_recording(id, token, MeetingState::Captured, now_ms().unwrap())
            .unwrap();
        let stop = AtomicBool::new(true);
        assert!(
            transcribe_meeting(temp.path(), owner, id, &stop, |_, _, _| panic!(
                "Cancelled work must not infer"
            ))
            .is_err()
        );
        assert!(store.recording_path(id).join("mic.wav").exists());
        assert!(!store.get(id).unwrap().audio_cleanup_pending);
    }
}

#[cfg(test)]
mod power_loss_tests {
    use super::*;
    use crate::track::{TrackWriter, SAMPLE_RATE};
    use std::{fs, io::Write};
    use vox_meeting_store::MeetingState;

    #[test]
    fn recovers_audio_after_power_loss_and_queues_a_recap_for_the_saved_speech() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let owner = Uuid::new_v4();
        let id = Uuid::new_v4();
        let token = Uuid::new_v4();
        let mut store = Store::open(root, owner).unwrap();
        store
            .create_with_capture_mode(id, "Project review", 1, false, true)
            .unwrap();
        let lock = store.lock_recording_files(id).unwrap();
        store.begin_recording(id, token, 2).unwrap();
        let directory = store.recording_path(id);
        fs::create_dir(&directory).unwrap();
        let mic = directory.join("mic.wav");
        let mut wav = TrackWriter::create(&mic).unwrap();
        wav.append(0, &vec![0.1; SAMPLE_RATE as usize]).unwrap();
        wav.checkpoint().unwrap();
        wav.finish().unwrap();
        store
            .checkpoint(id, token, u64::from(SAMPLE_RATE), 0, 3)
            .unwrap();
        // Power loss left usable PCM past the header's last declared length and a torn last sample.
        let mut file = fs::OpenOptions::new().append(true).open(&mic).unwrap();
        file.write_all(&vec![0; SAMPLE_RATE as usize + 1]).unwrap();
        file.sync_all().unwrap();
        // The second source lost power before its WAV header reached disk.
        fs::write(directory.join("system.wav"), b"RIFF").unwrap();
        assert!(store.recover_interrupted(4).unwrap().is_empty());
        drop(lock);
        drop(store);

        let store = Store::open(root, owner).unwrap();
        let recovered = store.recover_interrupted(5).unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(store.pending_auto_transcriptions().unwrap(), vec![id]);
        assert!(store.recover_interrupted(6).unwrap().is_empty());
        let meeting = store.get(id).unwrap();
        assert_eq!(meeting.state, MeetingState::Interrupted);
        assert_eq!(meeting.mic_frames, u64::from(SAMPLE_RATE) * 3 / 2);
        assert_eq!(meeting.system_frames, 0);
        assert!(store.uses_cloud_transcription(id).unwrap());

        transcribe_meeting_with_translation(
            root,
            owner,
            id,
            &AtomicBool::new(false),
            |source, wav, _| {
                assert_eq!(source, Source::Mic);
                assert_eq!(
                    hound::WavReader::open(wav).unwrap().duration(),
                    SAMPLE_RATE * 3 / 2
                );
                Ok(vec![Segment {
                    start_ms: 0,
                    end_ms: 1500,
                    text: "Nous avons accepté de publier la version preview.".into(),
                }])
            },
            || {
                Some(vec![(
                    Source::Mic,
                    vec![Segment {
                        start_ms: 0,
                        end_ms: 1500,
                        text: "We agreed to ship the preview.".into(),
                    }],
                )])
            },
        )
        .unwrap();
        let now = now_ms().unwrap();
        let mut store = store;
        let saved = store.next_publish().unwrap().unwrap();
        assert!(saved.audio_cleanup_pending);
        assert!(store.cleanup_pending_audio(now).unwrap().is_empty());
        assert!(store.recording_path(id).exists());
        store.finish_publish(id, saved.revision).unwrap();
        assert_eq!(store.cleanup_pending_audio(now).unwrap(), vec![id]);
        assert!(!store.recording_path(id).exists());
        assert_eq!(store.next_auto_summary(now).unwrap(), Some(id));
        let input = store.analysis_request(id, vec![], "UTC".into()).unwrap();
        assert_eq!(input.segments.len(), 1);
        assert_eq!(input.segments[0].text, "We agreed to ship the preview.");
        let response = serde_json::from_value(serde_json::json!({
            "model": "fixture",
            "prompt_revision": 1,
            "analysis": {
                "overview": [{"text": "The team agreed to ship the preview.", "evidence_ids": [&input.segments[0].id]}],
                "decisions": [], "open_questions": [], "actions": [],
            }
        })).unwrap();
        store
            .save_analysis(id, &input, response, None, None, now)
            .unwrap();
        let publication = store.next_publish().unwrap().unwrap();
        assert_eq!(publication.state, MeetingState::Interrupted);
        assert!(publication.analysis.is_some());
        assert!(!publication.audio_available);
        assert_eq!(publication.tracks[0].segments[0].end_ms, 1500);
        assert!(store.next_auto_summary(now).unwrap().is_none());
    }
}

/// Run the same acoustic echo cancellation for live and recovered chunks.
/// Scratch files share the private capture directory and its cleanup lifetime.
pub fn clean_chunk(
    directory: &Path,
    mic: &[u8],
    system: &[u8],
    stop: &AtomicBool,
) -> Result<Option<Vec<u8>>> {
    let dir = tempfile::tempdir_in(directory)?;
    std::fs::write(dir.path().join("mic.wav"), mic)?;
    std::fs::write(dir.path().join("system.wav"), system)?;
    crate::echo::prepare_microphone(dir.path(), stop)?
        .map(std::fs::read)
        .transpose()
        .map_err(Into::into)
}
