// The worker timestamps changes on the system track's own sample clock.
// Never carry names between jobs, across gaps or onto a microphone track.
use crate::{Source, Track};
use std::{
    collections::{BTreeSet, HashMap},
    io::{BufRead, BufReader},
    ops::Range,
    path::Path,
};

impl Track {
    /// Untangled intervals on this track's own sample clock. A nested
    /// interruption can leave usable speech on both sides of the interruption.
    pub fn solo_spans(&self) -> Vec<Vec<Range<u64>>> {
        let mut events = Vec::with_capacity(2 * self.segments.len());
        for (i, s) in self.segments.iter().enumerate() {
            if s.end_ms > s.start_ms {
                events.push((s.start_ms, true, i));
                events.push((s.end_ms, false, i));
            }
        }
        events.sort_unstable();
        let mut spans = vec![Vec::new(); self.segments.len()];
        let mut active = BTreeSet::<usize>::new();
        let mut previous = 0;
        for (time, start, i) in events {
            if time > previous && active.len() == 1 {
                spans[*active.first().unwrap()].push(previous..time);
            }
            if start {
                active.insert(i);
            } else {
                active.remove(&i);
            }
            previous = time;
        }
        spans
    }
}

#[derive(Default)]
pub(crate) struct Timeline(Vec<(u64, Option<String>)>);
impl Timeline {
    pub fn read(dir: &Path, source: Source) -> Self {
        if source != Source::System {
            return Self::default();
        }
        let Ok(file) = std::fs::File::open(dir.join("speakers.jsonl")) else {
            return Self::default();
        };
        let mut rows = Vec::new();
        for line in BufReader::new(file).lines() {
            let Some((ms, name)) = line
                .ok()
                .and_then(|l| serde_json::from_str::<(u64, Option<String>)>(&l).ok())
            else {
                return Self::default();
            };
            if rows.last().is_some_and(|(t, _)| *t > ms) {
                return Self::default();
            }
            rows.push((ms, name));
        }
        Self(rows)
    }
    // Mic and system may overlap freely. Only turns competing for the same
    // samples are ambiguous. An active tile alone cannot identify an interruption.
    pub fn apply(&self, track: &mut Track, voices: &HashMap<String, String>) {
        if track.source == Source::Mic {
            for s in &mut track.segments {
                s.speaker = voices.get(&s.id).cloned();
            }
            return;
        }
        let spans = track.solo_spans();
        let mut latest = HashMap::<String, (usize, u64)>::new();
        let mut ambiguous = vec![false; track.segments.len()];
        for (i, (s, solo)) in track.segments.iter_mut().zip(spans).enumerate() {
            let clean: u64 = solo.iter().map(|r| r.end - r.start).sum();
            let duration = s.end_ms - s.start_ms;
            s.speaker = None;
            if clean == 0 || (clean < duration && (clean < 750 || clean * 2 < duration)) {
                continue;
            }
            let Ok(name) = self.resolve(&solo, clean) else {
                continue;
            };
            s.speaker = voices.get(&s.id).cloned().or(name);
            if let Some(name) = &s.speaker {
                let last = latest.entry(name.clone()).or_insert((i, 0));
                if last.1 > s.start_ms {
                    ambiguous[last.0] = true;
                    ambiguous[i] = true;
                }
                if s.end_ms > last.1 {
                    *last = (i, s.end_ms);
                }
            }
        }
        for (s, conflict) in track.segments.iter_mut().zip(ambiguous) {
            if conflict {
                s.speaker = None;
            }
        }
    }

    fn resolve(&self, spans: &[Range<u64>], clean: u64) -> Result<Option<String>, ()> {
        let mut candidate = None;
        let mut covered = 0;
        for span in spans {
            let (start, end) = (span.start, span.end);
            let first = self
                .0
                .partition_point(|(t, _)| *t <= start)
                .saturating_sub(1);
            for (i, (t, name)) in self.0.iter().enumerate().skip(first) {
                if *t >= end {
                    break;
                }
                let until = self.0.get(i + 1).map_or(end, |v| v.0.min(end));
                let Some(name) = name else { continue };
                let duration = until.saturating_sub(start.max(*t));
                if duration == 0 {
                    continue;
                }
                if candidate.is_some_and(|n| n != name) {
                    return Err(());
                }
                candidate = Some(name);
                covered += duration;
            }
        }
        if covered * 4 >= clean * 3 {
            Ok(candidate.cloned())
        } else {
            Ok(None)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conflicting_names_and_gaps_are_not_guessed() {
        let t = Timeline(vec![
            (100, Some("Priya".into())),
            (800, None),
            (1000, Some("Sunil".into())),
        ]);
        let name = |a, b| t.resolve(std::slice::from_ref(&(a..b)), b - a);
        assert_eq!(name(0, 800).unwrap().as_deref(), Some("Priya"));
        assert!(name(500, 1200).is_err());
        assert_eq!(name(800, 1000), Ok(None));
        assert_eq!(name(750, 1000), Ok(None));
        assert_eq!(name(1000, 1300).unwrap().as_deref(), Some("Sunil"));
    }

    fn turn(id: &str, start_ms: u64, end_ms: u64) -> crate::SavedSegment {
        crate::SavedSegment {
            id: id.into(),
            start_ms,
            end_ms,
            text: "Yes".into(),
            speaker: None,
        }
    }

    #[test]
    fn nested_and_crossing_speech_use_only_exclusive_samples() {
        let mut track = Track {
            source: Source::System,
            segments: vec![
                turn("a", 0, 5000),
                turn("b", 1000, 2000),
                turn("c", 1500, 1800),
                turn("d", 4000, 7000),
            ],
        };
        let spans = track.solo_spans();
        assert_eq!(spans[0], [0..1000, 2000..4000]);
        assert!(spans[1].is_empty() && spans[2].is_empty());
        assert_eq!(spans[3], vec![5000..7000]);
        let t = Timeline(vec![
            (0, Some("A".into())),
            (1000, Some("B".into())),
            (2000, Some("A".into())),
            (4200, Some("D".into())),
        ]);
        t.apply(&mut track, &HashMap::from([("b".into(), "A".into())]));
        assert_eq!(
            track
                .segments
                .iter()
                .map(|s| s.speaker.as_deref())
                .collect::<Vec<_>>(),
            [Some("A"), None, None, Some("D")]
        );
        let stale = Timeline(vec![(0, Some("A".into()))]);
        stale.apply(&mut track, &HashMap::new());
        assert!(track.segments.iter().all(|s| s.speaker.is_none()));
    }
}
