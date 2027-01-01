//! Call-local playback clock. No microphone samples leave the usual voice path.
use super::codec;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::time::{Duration, Instant};

#[derive(Default)]
pub(super) struct TutorAudio {
    active: bool,
    synced: bool,
    bookmarks: VecDeque<(String, u64)>,
    skip_ms: u64,
    skipped: usize,
    line: Option<String>,
    duration: u64,
    buffered: bool,
    last: Option<(u64, bool, bool)>,
    activity: u8,
    held_since: Option<Instant>,
}

impl TutorAudio {
    pub fn begin(&mut self, frame: &mut Value) {
        let bookmarks = std::mem::take(&mut self.bookmarks);
        *self = Self {
            bookmarks,
            ..Default::default()
        };
        self.synced = frame["synced"] == true;
        self.active = frame["tutor"].is_string();
        if self.active {
            self.line = frame["blueprint"]["operations"][0]["id"]
                .as_str()
                .map(str::to_owned);
            if let Some(id) = frame["resume"].as_str() {
                self.line = Some(id.into());
                if let Some((_, ms)) = self.bookmarks.iter().find(|(row, _)| row == id) {
                    self.skip_ms = *ms;
                }
                if let Some(ms) = frame["saved_offset"].as_u64().filter(|&n| n <= 45000) {
                    self.skip_ms = self.skip_ms.max(ms);
                }
                frame["offset"] = json!(self.skip_ms);
            }
        }
    }

    // Require sustained energy in the echo-cancelled 20 ms microphone frames.
    // This is only a reversible hold. The recognizer owns the actual cancellation.
    pub fn observe(&mut self, bytes: &[u8], wide: bool, now: Instant) -> bool {
        if self.held_since.is_some() && !self.held(now) {
            self.held_since = None;
            self.activity = 0;
        }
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

    // A resumed clip is byte-identical. Drop only the prefix already consumed
    // by the player, even when the boundary falls inside a network packet.
    pub fn push(&mut self, samples: usize, rate: u32) -> usize {
        if self.active {
            self.duration += samples as u64 * 1_000_000 / rate as u64;
        }
        let skip = (self.skip_ms as usize * rate as usize / 1000)
            .saturating_sub(self.skipped)
            .min(samples);
        self.skipped += skip;
        skip
    }
    pub fn mark(&mut self) {
        self.buffered = true;
    }
    pub fn progress(&mut self, queued_ms: u64, now: Instant) -> Option<Value> {
        let id = self.line.as_deref()?;
        let total = self.duration / 1000;
        if total == 0 || total < self.skip_ms {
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
            self.bookmarks.retain(|(row, _)| row != id);
            self.line = None;
            self.active = false;
        }
        Some(event)
    }
    pub fn clear(&mut self, queued_ms: u64) -> Option<Value> {
        let old = std::mem::take(self);
        self.bookmarks = old.bookmarks;
        if old.synced {
            let id = old.line?;
            let elapsed = (old.duration / 1000)
                .saturating_sub(queued_ms)
                .max(old.skip_ms);
            // Core assigns a fresh row UUID per spoken equation. A different
            // sheet finishing must not clear another sheet's pause position.
            self.bookmarks.retain(|(row, _)| row != &id);
            self.bookmarks.push_back((id.clone(), elapsed));
            if self.bookmarks.len() > 17 {
                self.bookmarks.pop_front();
            }
            return Some(
                json!({"type":"ink","id":id,"held":true,"interrupted":true,"elapsed":elapsed,"done":false}),
            );
        }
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
        a.begin(&mut frame.clone());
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
        assert_eq!(a.clear(630).unwrap()["id"], "one");
        assert!(!a.held(t));
        a.begin(&mut json!({"tutor":null}));
        a.push(32000, 16000);
        for _ in 0..12 {
            assert!(!a.observe(&loud, false, t));
        }
    }

    #[test]
    fn new_process_skips_only_the_saved_prefix() {
        let mut player = TutorAudio::default();
        let mut frame =
            json!({"tutor":"running","synced":true,"resume":"integral","saved_offset":321});
        player.begin(&mut frame);
        assert_eq!(frame["offset"], 321);
        assert_eq!(player.push(2000, 8000), 2000);
        assert_eq!(player.push(6000, 8000), 568);
        player.clear(500);
        player.begin(&mut frame);
        assert_eq!(frame["offset"], 500);
    }

    #[test]
    fn independent_sheet_offsets_survive_playback_on_another_sheet() {
        let mut a = TutorAudio::default();
        for (id, queued) in [("math", 388), ("physics", 141)] {
            a.begin(&mut json!({"synced":true,"tutor":"running","blueprint":{"operations":[{"id":id}]}}));
            a.push(8000, 8000);
            a.clear(queued);
        }
        for (id, elapsed) in [("physics", 859), ("math", 612)] {
            let mut resume = json!({"synced":true,"tutor":"running","resume":id});
            a.begin(&mut resume);
            assert_eq!(resume["offset"], elapsed);
            assert_eq!(a.push(8000, 8000), elapsed * 8);
            a.mark();
            assert_eq!(a.progress(0, Instant::now()).unwrap()["done"], true);
        }
        assert!(a.bookmarks.is_empty());
    }

    #[test]
    fn interrupted_audio_keeps_its_position_across_answers_and_repeated_pauses() {
        let mut a = TutorAudio::default();
        a.begin(
            &mut json!({"synced":true,"tutor":"running","blueprint":{"operations":[{"id":"a"}]}}),
        );
        a.push(8000, 8000);
        a.mark();
        let paused = a.clear(377).unwrap();
        assert_eq!(paused["elapsed"], 623);
        assert_eq!(paused["done"], false);
        a.begin(&mut json!({"tutor":"paused","blueprint":{"operations":[]}}));
        a.push(8000, 8000);
        assert!(a.clear(0).is_none());
        let mut resume = json!({"tutor":"running","resume":"a","synced":true});
        a.begin(&mut resume);
        assert_eq!(resume["offset"], 623);
        assert_eq!(a.push(4096, 8000), 4096);
        assert_eq!(a.push(3904, 8000), 888);
        assert_eq!(a.clear(201).unwrap()["elapsed"], 799);
        a.begin(&mut resume);
        assert_eq!(a.push(8000, 8000), 6392);
        a.mark();
        assert_eq!(a.progress(0, Instant::now()).unwrap()["done"], true);
        assert!(a.bookmarks.is_empty());
    }
}
