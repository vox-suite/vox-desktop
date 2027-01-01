// A heartbeat is valid only while the adapter can still observe this call.
use anyhow::Result;
use flexaudio::AudioChunk;
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

#[derive(Clone, Default, Deserialize, Serialize, PartialEq, Debug)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    pub joined: bool,
    pub muted: Option<bool>,
    pub speaker: Option<String>,
}
impl Frame {
    pub fn write(&self, path: &Path) -> Result<()> {
        let mut clean = self.clone();
        clean.speaker = self
            .speaker
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 192 && !s.chars().any(char::is_control))
            .map(String::from);
        let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
        serde_json::to_writer(&mut tmp, &clean)?;
        tmp.persist(path)?;
        Ok(())
    }
    // A fresh extension frame is authoritative even when a control is unknown
    // or multiple calls mean it cannot safely report a single active speaker.
    pub fn read_adapter(path: &Path) -> Option<Self> {
        Self::read(path).or_else(|| {
            if path.file_name()?.to_str()? != "meet" {
                return None;
            }
            Self::read(&path.with_file_name("meet-ax"))
        })
    }
    pub fn read(path: &Path) -> Option<Self> {
        let f = fs::File::open(path).ok()?;
        let meta = f.metadata().ok()?;
        if meta.len() > 2048 || meta.modified().ok()?.elapsed().ok()? > Duration::from_millis(1350)
        {
            return None;
        }
        serde_json::from_reader(f).ok()
    }
}

pub(crate) struct Gate {
    path: PathBuf,
    timeline: fs::File,
    next: Instant,
    last: Option<Frame>,
    pending: VecDeque<AudioChunk>,
}
impl Gate {
    pub fn new(output: &Path) -> Result<Option<Self>> {
        let Some(path) = std::env::var_os("VOX_CAPTURE_STATE") else {
            return Ok(None);
        };
        Ok(Some(Self {
            path: path.into(),
            timeline: super::capture::create_private_file(&output.join("speakers.jsonl"))?,
            next: Instant::now(),
            last: None,
            pending: VecDeque::new(),
        }))
    }
    fn silence(c: &mut AudioChunk) {
        c.data.fill(0.);
        c.peak = 0.;
        c.rms = 0.;
    }
    pub fn poll(&mut self, system_frames: u64, force: bool) -> Result<()> {
        let now = Instant::now();
        if !force && now < self.next {
            return Ok(());
        }
        self.next = now + Duration::from_millis(40);
        let frame = Frame::read_adapter(&self.path)
            .filter(|s| s.joined)
            .unwrap_or_default();
        if self.last.as_ref() != Some(&frame) {
            if frame.muted != Some(false) {
                let count = if frame.muted == Some(true) {
                    30
                } else {
                    self.pending.len()
                };
                self.pending
                    .iter_mut()
                    .rev()
                    .take(count)
                    .for_each(Self::silence);
            }
            writeln!(
                self.timeline,
                "{}",
                serde_json::to_string(&(system_frames / 16, &frame.speaker))?
            )?;
            self.last = Some(frame);
        }
        Ok(())
    }
    // Outlast the heartbeat expiry. A lost observer cannot release unconfirmed samples.
    pub fn push(&mut self, mut chunk: AudioChunk) -> Option<AudioChunk> {
        if self.last.as_ref().and_then(|s| s.muted) != Some(false) {
            Self::silence(&mut chunk)
        }
        self.pending.push_back(chunk);
        if self.pending.len() > 70 {
            self.pop()
        } else {
            None
        }
    }
    pub fn pop(&mut self) -> Option<AudioChunk> {
        self.pending.pop_front()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn meet_extension_wins_even_if_muted_or_ambiguous() {
        let temp = tempfile::tempdir().unwrap();
        let meet = temp.path().join("meet");
        let native = temp.path().join("meet-ax");
        let frame = Frame {
            joined: true,
            muted: Some(false),
            speaker: Some("Priya".into()),
        };
        frame.write(&native).unwrap();
        assert_eq!(Frame::read_adapter(&meet), Some(frame));
        assert!(Frame::read_adapter(&temp.path().join("slack")).is_none());
        for muted in [Some(true), None] {
            let extension = Frame {
                joined: true,
                muted,
                speaker: None,
            };
            extension.write(&meet).unwrap();
            assert_eq!(Frame::read_adapter(&meet), Some(extension));
        }
        fs::remove_file(meet).unwrap();
        fs::remove_file(native).unwrap();
        assert!(Frame::read_adapter(&temp.path().join("meet")).is_none());
    }
    fn audio(seq: u64) -> AudioChunk {
        AudioChunk {
            data: vec![0.5; 320],
            frames: 320,
            frame_index: seq * 960,
            pts_ns: 0,
            seq: seq as _,
            flags: flexaudio::ChunkFlags::empty(),
            dropped_before: 0,
            peak: 0.5,
            rms: 0.5,
        }
    }
    #[test]
    fn delayed_mute_redacts_buffer_and_missing_controls_fail_closed() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("state");
        let mut g = Gate {
            path: path.clone(),
            timeline: fs::File::create(tmp.path().join("speakers.jsonl")).unwrap(),
            next: Instant::now(),
            last: None,
            pending: VecDeque::new(),
        };
        let change = |muted| {
            Frame {
                joined: true,
                muted: Some(muted),
                speaker: Some("Priya".into()),
            }
            .write(&path)
            .unwrap()
        };
        change(false);
        g.poll(0, true).unwrap();
        for i in 0..70 {
            assert!(g.push(audio(i)).is_none());
        }
        assert_eq!(g.push(audio(70)).unwrap().peak, 0.5);
        change(true);
        g.poll(9600, true).unwrap();
        assert_eq!(g.push(audio(71)).unwrap().frame_index, 960);
        change(false);
        g.poll(10000, true).unwrap();
        for i in 72..111 {
            assert_eq!(g.push(audio(i)).unwrap().peak, 0.5);
        }
        for i in 111..142 {
            assert!(g.push(audio(i)).unwrap().data.iter().all(|v| *v == 0.));
        }
        assert_eq!(g.push(audio(142)).unwrap().peak, 0.5);
        fs::remove_file(path).unwrap();
        g.poll(15000, true).unwrap();
        assert!(g.push(audio(143)).unwrap().data.iter().all(|v| *v == 0.));
    }
}
