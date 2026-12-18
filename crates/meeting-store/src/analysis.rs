use super::*;
use vox_shared::meetings::{
    self, AnalysisRequest, AnalysisResponse, AudioSource, TranscriptSegment,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct AttachedAnalysis {
    pub input_hash: String,
    pub transcript_hash: String,
    pub created_ms: i64,
    pub response: AnalysisResponse,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub debrief: Option<serde_json::Value>,
    pub stale: bool,
    pub action_keys: Vec<String>,
    pub my_names: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ActionReview {
    pub key: String,
    pub state: String,
    pub span_id: Option<Uuid>,
    pub approved_task: Option<serde_json::Value>,
}

fn request(meeting: &Meeting, names: Vec<String>, timezone: String) -> Result<AnalysisRequest> {
    ensure!(
        meeting.state != MeetingState::Recording,
        "stop recording first"
    );
    let segments: Vec<_> = meeting
        .tracks
        .iter()
        .flat_map(|track| {
            track.segments.iter().map(|segment| TranscriptSegment {
                source: match track.source {
                    Source::Mic => AudioSource::Mic,
                    Source::System => AudioSource::System,
                },
                id: segment.id.clone(),
                start_ms: segment.start_ms,
                end_ms: segment.end_ms,
                text: segment.text.clone(),
            })
        })
        .collect();
    let input = AnalysisRequest {
        schema_version: 1,
        meeting_id: meeting.id.to_string(),
        transcript_hash: meetings::transcript_hash(&segments),
        started_at: chrono::DateTime::from_timestamp_millis(meeting.created_ms)
            .context("invalid meeting date")?
            .to_rfc3339(),
        timezone,
        my_names: names,
        segments,
    };
    meetings::validate_request(&input).map_err(anyhow::Error::msg)?;
    Ok(input)
}

impl Store {
    pub fn next_auto_summary(&self, now: i64) -> Result<Option<Uuid>> {
        Ok(self.ids()?.into_iter().find(|id| {
            self.load(*id).is_ok_and(|job| {
                job.meeting.auto_summary.is_some()
                    && job.summary_retry_ms <= now
                    && !job.meeting.audio_available
                    && !job.meeting.audio_cleanup_pending
                    && job.meeting.analysis.is_none()
                    && job
                        .meeting
                        .tracks
                        .iter()
                        .any(|track| !track.segments.is_empty())
            })
        }))
    }

    pub fn defer_auto_summary(&self, id: Uuid, retry: i64) -> Result<()> {
        let now = now_ms()?;
        self.update(id, |job| {
            job.summary_retry_ms = retry;
            job.meeting.auto_summary = Some(
                if retry == i64::MAX {
                    "unavailable"
                } else {
                    "retrying"
                }
                .into(),
            );
            job.meeting.touch(now);
            Ok(())
        })?;
        Ok(())
    }

    pub fn display_names(&self, id: Uuid) -> Result<std::collections::HashMap<String, String>> {
        let job = self.load(id)?;
        if !job.named_recap {
            return Ok(Default::default());
        }
        Ok(job
            .meeting
            .tracks
            .into_iter()
            .filter(|t| t.source == Source::System)
            .flat_map(|t| t.segments)
            .filter_map(|s| Some((s.id, s.speaker?)))
            .collect())
    }

    pub fn analysis_request(
        &self,
        id: Uuid,
        names: Vec<String>,
        timezone: String,
    ) -> Result<AnalysisRequest> {
        request(&self.get(id)?, names, timezone)
    }

    pub fn save_analysis(
        &self,
        id: Uuid,
        input: &AnalysisRequest,
        mut response: AnalysisResponse,
        suggested_title: Option<&str>,
        mut debrief: Option<serde_json::Value>,
        now: i64,
    ) -> Result<Meeting> {
        ensure!(input.meeting_id == id.to_string(), "meeting ID mismatch");
        meetings::validate_analysis(input, &mut response.analysis).map_err(anyhow::Error::msg)?;
        ensure!(
            ((response.prompt_revision == 1 && debrief.is_none())
                || (matches!(response.prompt_revision, 2 | 3)
                    && debrief
                        .as_ref()
                        .and_then(|contents| contents["schema_version"].as_u64())
                        == Some(u64::from(response.prompt_revision))))
                && !response.model.is_empty()
                && response.model.len() <= 256,
            "unsupported analysis response"
        );
        crate::attribution::guard(input, &mut response, &mut debrief);
        meetings::validate_analysis(input, &mut response.analysis).map_err(anyhow::Error::msg)?;
        let keys = response
            .analysis
            .actions
            .iter()
            .map(|action| {
                if response.prompt_revision == 3 {
                    use sha2::{Digest, Sha256};
                    let turn = action
                        .evidence_ids
                        .first()
                        .context("Missing action evidence")
                        .map_err(|e| e.to_string())?;
                    Ok(format!(
                        "{:x}",
                        Sha256::digest(format!("{}:{turn}", input.meeting_id))
                    ))
                } else {
                    meetings::action_key(input, action)
                }
            })
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(anyhow::Error::msg)?;
        self.update(id, |job| {
            let current = request(&job.meeting, input.my_names.clone(), input.timezone.clone())?;
            ensure!(
                current.transcript_hash == input.transcript_hash,
                "transcript changed"
            );
            // An app placeholder or an optional blank title can be generated once.
            if (job.automatic || job.generate_title) && job.meeting.analysis.is_none() {
                if let Some(title) = suggested_title.map(str::trim).filter(|title| {
                    !title.is_empty()
                        && title.chars().count() <= 80
                        && !title.chars().any(char::is_control)
                }) {
                    let source = if job.automatic {
                        job.meeting
                            .title
                            .strip_suffix(" meeting")
                            .or_else(|| job.meeting.title.strip_suffix(" huddle"))
                            .unwrap_or("Meeting")
                    } else {
                        "Meeting"
                    };
                    job.meeting.title = format!("{source}: {title}");
                }
            }
            job.meeting.analysis = Some(AttachedAnalysis {
                input_hash: meetings::request_hash(input),
                transcript_hash: input.transcript_hash.clone(),
                created_ms: now,
                response,
                debrief,
                stale: false,
                action_keys: keys,
                my_names: input.my_names.clone(),
            });
            job.meeting.touch(now);
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_recap_names_automatic_or_untitled_captures_and_preserves_manual_titles() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(dir.path(), Uuid::new_v4()).unwrap();
        for (automatic, title, suggested, expected) in [
            (
                true,
                "Zoom meeting",
                Some("Rollout review"),
                "Zoom: Rollout review",
            ),
            (
                true,
                "Slack huddle",
                Some("Rollout review"),
                "Slack: Rollout review",
            ),
            (
                true,
                "Chrome meeting",
                Some("Rollout review"),
                "Chrome: Rollout review",
            ),
            (false, "", Some("Rollout review"), "Meeting: Rollout review"),
            (false, "My call", Some("Rollout review"), "My call"),
            (true, "Chrome meeting", None, "Chrome meeting"),
        ] {
            let id = Uuid::new_v4();
            store
                .create_with_capture_mode(id, title, 1_800_000_000_000, automatic, true)
                .unwrap();
            store
                .save_transcript(
                    id,
                    0,
                    Source::Mic,
                    &[Segment {
                        start_ms: 0,
                        end_ms: 1_000,
                        text: "Let's review the rollout.".into(),
                    }],
                    1_800_000_000_100,
                )
                .unwrap();
            let input = store.analysis_request(id, vec![], "UTC".into()).unwrap();
            let debrief = (title == "Slack huddle").then(|| serde_json::json!({
                "schema_version": 2,
                "brief_summary": {"text": "The topic was the rollout.", "evidence_ids": [&input.segments[0].id]},
                "reaction_coverage": "insufficient_evidence",
                "participant_reactions": [],
                "improvement_tips": []
            }));
            let response = serde_json::from_value(serde_json::json!({
                "model": "fixture",
                "prompt_revision": if debrief.is_some() { 2 } else { 1 },
                "analysis": {
                    "overview": [{"text": "The topic was the rollout.", "evidence_ids": [&input.segments[0].id]}],
                    "decisions": [], "open_questions": [], "actions": [],
                }
            })).unwrap();
            let meeting = store
                .save_analysis(
                    id,
                    &input,
                    response,
                    suggested,
                    debrief.clone(),
                    1_800_000_000_200,
                )
                .unwrap();
            assert_eq!(meeting.title, expected);
            assert_eq!(store.get(id).unwrap().title, expected);
            assert_eq!(store.get(id).unwrap().analysis.unwrap().debrief, debrief);
        }
    }
}
