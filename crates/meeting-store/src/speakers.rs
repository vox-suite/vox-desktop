// The worker timestamps changes on the system track's own sample clock.
// Never carry names between jobs, across gaps or onto a microphone track.
use crate::Source;
use std::{
    io::{BufRead, BufReader},
    path::Path,
};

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
    pub fn name(&self, start: u64, end: u64) -> Option<String> {
        if end <= start {
            return None;
        }
        let first = self
            .0
            .partition_point(|(t, _)| *t <= start)
            .saturating_sub(1);
        let mut candidate = None;
        let mut covered = 0;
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
                return None;
            }
            candidate = Some(name);
            covered += duration;
        }
        if covered * 4 >= (end - start) * 3 {
            candidate.cloned()
        } else {
            None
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
        assert_eq!(t.name(0, 800).as_deref(), Some("Priya"));
        assert_eq!(t.name(500, 1200), None);
        assert_eq!(t.name(750, 1000), None);
        assert_eq!(t.name(1000, 1300).as_deref(), Some("Sunil"));
        assert_eq!(t.name(10, 10), None);
    }
}
