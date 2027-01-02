//! Only allowlisted stage names and numbers enter the diagnostics file.
//! Capture and provider clocks have different origins. Never subtract them.
use serde_json::{json, Value};

#[derive(Default)]
pub(super) struct Turns {
    last_loud_ms: Option<u64>,
    final_ms: Option<u64>,
    end_ms: Option<u64>,
    pub turn: u64,
}
impl Turns {
    // A rough, local energy estimate for debugging only. Does not control
    // turn boundaries, interrupt playback or retain any microphone samples.
    pub fn observe(&mut self, samples: &[f32], now: u64) {
        if samples.is_empty() {
            return;
        }
        let power: f32 = samples.iter().map(|v| v * v).sum();
        if power > 0.0004 * samples.len() as f32 {
            self.last_loud_ms = Some(now);
        }
    }
    pub fn event(&mut self, frame: &Value, now: u64) -> Option<Value> {
        let stage = frame["stage"].as_str()?;
        let turn = frame["turn"].as_u64()?;
        if !matches!(
            stage,
            "providers_ready"
                | "stt_final"
                | "first_model_text"
                | "tts_started"
                | "first_cue_audio"
                | "core_reply_ready"
                | "first_answer_audio"
                | "barge_in_clear"
        ) {
            return None;
        }
        if stage == "stt_final" {
            self.turn = turn;
            self.final_ms = Some(now);
            self.end_ms = self
                .last_loud_ms
                .take()
                .filter(|at| now.saturating_sub(*at) < 10_000);
        } else if turn > self.turn {
            self.turn = turn;
            self.final_ms = None;
            self.end_ms = None;
        }
        Some(
            json!({"turn":turn,"stage":stage,"server_ms":frame["elapsed_ms"].as_u64(),
            "provider_speech_ms":frame["speech_ms"].as_u64(),"provider_endpoint_ms":frame["endpoint_ms"].as_u64(),
            "since_estimated_end_ms":self.since_end(now),"since_final_ms":self.since_final(now)}),
        )
    }
    pub fn since_end(&self, now: u64) -> Option<u64> {
        self.end_ms.map(|at| now.saturating_sub(at))
    }
    pub fn since_final(&self, now: u64) -> Option<u64> {
        self.final_ms.map(|at| now.saturating_sub(at))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_clock_freezes_at_final_and_never_logs_content() {
        let mut t = Turns::default();
        t.observe(&[0.2, -0.2], 105);
        t.observe(&[0., 0.], 405);
        let out=t.event(&json!({"turn":1,"stage":"stt_final","endpoint_ms":242,"transcript":"private","speech_ms":"private"}),450).unwrap();
        assert!(!out.to_string().contains("private"));
        assert_eq!(out["provider_endpoint_ms"], 242);
        t.observe(&[0.3], 650);
        assert_eq!(t.since_end(755), Some(650));
        assert_eq!(t.since_final(755), Some(305));
        assert!(t.event(&json!({"turn":2,"stage":"private"}), 800).is_none());
        t.event(&json!({"turn":2,"stage":"core_reply_ready"}), 800)
            .unwrap();
        assert_eq!(t.since_end(850), None);
    }
}
