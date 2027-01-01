//! Call-local playback clock. No microphone samples leave the usual voice path.
use super::codec;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

#[derive(Default)]
pub(super) struct TutorAudio {
    active: bool,
    line: Option<String>,
    duration: u64,
    buffered: bool,
    last: Option<(u64, bool, bool)>,
    activity: u8,
    held_since: Option<Instant>,
}

impl TutorAudio {
    pub fn begin(&mut self, frame: &Value) {
        *self = Self::default();
        self.active = frame["tutor"].is_string();
        if self.active {
            self.line = frame["blueprint"]["operations"][0]["id"]
                .as_str()
                .map(str::to_owned);
        }
    }

    // Require sustained energy in the echo-cancelled 20 ms microphone frames.
    // This is only a reversible hold. The recognizer owns the actual cancellation.
    pub fn observe(&mut self, bytes: &[u8], wide: bool, now: Instant) -> bool {
        if !self.active || self.held_since.is_some() || self.duration == 0 {
            return false;
        }
        let power = if wide {
            bytes
                .chunks_exact(2)
                .map(|p| (i16::from_le_bytes([p[0], p[1]]) as f32 / 32768.0).powi(2))
                .sum::<f32>()
                / 320.
        } else {
            bytes.iter().map(|&b| codec::decode(b).powi(2)).sum::<f32>() / 160.
        };
        self.activity = (self.activity << 1) | u8::from(power > 0.015_f32.powi(2));
        if (self.activity & 0x1f).count_ones() >= 4 {
            self.held_since = Some(now);
            return true;
        }
        false
    }

    pub fn held(&self, now: Instant) -> bool {
        self.held_since
            .is_some_and(|at| now.saturating_duration_since(at) < Duration::from_millis(1250))
    }

    pub fn push(&mut self, samples: usize, rate: u32) {
        if self.active {
            self.duration += samples as u64 * 1_000_000 / rate as u64;
        }
    }
    pub fn mark(&mut self) {
        self.buffered = true;
    }
    pub fn progress(&mut self, queued_ms: u64, now: Instant) -> Option<Value> {
        let id = self.line.as_deref()?;
        let total = self.duration / 1000;
        if total == 0 {
            return None;
        }
        let elapsed = total.saturating_sub(queued_ms);
        let held = self.held(now);
        let done = self.buffered && queued_ms == 0;
        if !done
            && self
                .last
                .is_some_and(|(prev, h, b)| h == held && b == self.buffered && elapsed < prev + 70)
        {
            return None;
        }
        self.last = Some((elapsed, held, self.buffered));
        let event = json!({"type":"ink","id":id,"elapsed":elapsed,"duration":self.buffered.then_some(total),"held":held,"done":done});
        if done {
            self.line = None;
        }
        Some(event)
    }
    pub fn clear(&mut self) -> Option<Value> {
        let old = std::mem::take(self);
        old.line
            .map(|id| json!({"type":"ink","id":id,"done":true,"interrupted":true}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hold_ignores_a_click_releases_without_confirmation_and_resets() {
        let mut a = TutorAudio::default();
        let t = Instant::now();
        let loud = [codec::encode(0.07); 160];
        let quiet = [255; 160];
        let frame = json!({"tutor":"running","blueprint":{"operations":[{"id":"one"}]}});
        a.begin(&frame);
        a.push(8000, 8000);
        assert!(!a.observe(&loud, false, t));
        for _ in 0..8 {
            assert!(!a.observe(&quiet, false, t));
        }
        for _ in 0..3 {
            assert!(!a.observe(&loud, false, t));
        }
        assert!(a.observe(&loud, false, t));
        assert!(a.held(t));
        assert!(!a.held(t + Duration::from_millis(1300)));
        assert_eq!(a.progress(630, t).unwrap()["elapsed"], 370);
        a.mark();
        assert_eq!(a.progress(630, t).unwrap()["duration"], 1000);
        assert_eq!(a.clear().unwrap()["id"], "one");
        assert!(!a.held(t));
        a.begin(&json!({"tutor":null}));
        a.push(32000, 16000);
        for _ in 0..12 {
            assert!(!a.observe(&loud, false, t));
        }
    }
}
