//! Keep speech in source-rate mono until the device needs it. A long fast
//! download is normal. Only a device that stops draining is stalled.
use crate::audio::AudioEngine;
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

#[derive(Default)]
pub(super) struct Output {
    pending: VecDeque<f32>,
    last_device_ms: f64,
    blocked: Option<Instant>,
}
impl Output {
    pub fn push(&mut self, pcm: &[f32], rate: u32) -> Result<(), String> {
        if self.pending.len() + pcm.len() > rate as usize * 120 {
            return Err("Voice reply exceeded the buffer limit".into());
        }
        self.pending.extend(pcm);
        Ok(())
    }
    pub fn queued(&self, device_ms: f64, rate: u32) -> u64 {
        (device_ms + self.pending.len() as f64 * 1000.0 / rate as f64).ceil() as u64
    }
    fn take(&mut self, device_ms: f64, rate: u32) -> Vec<f32> {
        let n = (((180.0 - device_ms).max(0.0) * rate as f64 / 1000.0) as usize)
            .min(self.pending.len());
        self.pending.drain(..n).collect()
    }
    pub fn pump(&mut self, engine: &AudioEngine, rate: u32) {
        let device = engine.queued_playback_ms();
        if !self.pending.is_empty() && device < 90.0 {
            let data = self.take(device, rate);
            engine.enqueue_pcm(&data, rate, engine.playback_epoch());
            self.last_device_ms = engine.queued_playback_ms();
        }
    }
    pub fn stalled(&mut self, device_ms: f64, held: bool, now: Instant) -> bool {
        if held || device_ms == 0.0 || device_ms < self.last_device_ms {
            self.blocked = None;
        }
        self.last_device_ms = device_ms;
        if held || device_ms == 0.0 {
            return false;
        }
        now.saturating_duration_since(*self.blocked.get_or_insert(now)) >= Duration::from_secs(5)
    }
    pub fn clear(&mut self) {
        *self = Self::default();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn long_bursts_preserve_every_sample_and_the_interrupted_clock() {
        for rate in [8000, 16000] {
            let samples: Vec<f32> = (0..rate * 48).map(|v| v as f32).collect();
            let mut out = Output::default();
            for batch in samples.chunks(4096) {
                out.push(batch, rate).unwrap();
            }
            let first = out.take(0., rate);
            assert_eq!(first.len(), rate as usize * 180 / 1000);
            assert_eq!(out.queued(300., rate), 48120);
            let mut played = first;
            while !out.pending.is_empty() {
                played.extend(out.take(0., rate));
            }
            assert_eq!(played, samples);
            assert_eq!(out.queued(0., rate), 0);
            out.push(&samples, rate).unwrap();
            out.clear();
            assert!(out.take(0., rate).is_empty());
        }
    }
    #[test]
    fn detect_only_stopped_output_and_exclude_deliberate_holds() {
        let mut q = Output::default();
        let start = Instant::now();
        for i in 0..9 {
            assert!(!q.stalled(500. - i as f64, false, start + Duration::from_secs(i)))
        }
        assert!(!q.stalled(492., true, start + Duration::from_secs(20)));
        assert!(!q.stalled(492., false, start + Duration::from_secs(21)));
        assert!(q.stalled(492., false, start + Duration::from_secs(26)));
        assert!(!q.stalled(0., false, start + Duration::from_secs(27)));
    }
}
