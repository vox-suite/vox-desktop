use super::*;
use serde::{Deserialize, Serialize};

// Only the native Keychain adapter serializes profiles. The UI gets names and IDs.
#[derive(Serialize, Deserialize)]
pub struct Profile {
    name: String,
    vector: Vector,
}

impl Profile {
    pub fn name(&self) -> &str {
        &self.name
    }
    pub fn conflicts(&self, other: &Self) -> bool {
        self.name.to_lowercase() == other.name.to_lowercase()
            || (self.vector.len() == other.vector.len() && dot(&self.vector, &other.vector) >= 0.75)
    }
}

pub fn enroll(model: &Path, name: &str, sample: &[i16]) -> Result<Profile> {
    let name = name.trim();
    ensure!(
        !name.is_empty()
            && name.len() <= 192
            && name.chars().count() <= 96
            && !name.contains(['[', ']'])
            && !name.chars().any(char::is_control)
            && !name.to_lowercase().starts_with("speaker "),
        "Choose a distinct speaker name"
    );
    ensure!(
        (8 * RATE as usize..=30 * RATE as usize).contains(&sample.len()),
        "Use an 8–30 second clip"
    );
    let model = extractor(model)?;
    let mut windows = vec![];
    for part in sample.chunks_exact(WINDOW as usize) {
        let samples: Vec<_> = part.iter().map(|s| *s as f32 / 32768.).collect();
        if let Some(v) = embedding(&model, &samples)? {
            windows.push(v)
        }
    }
    ensure!(
        windows.len() >= 4,
        "Include at least six seconds of clear speech"
    );
    let vector = center(windows.iter()).context("No consistent voice found")?;
    ensure!(
        windows.iter().all(|v| dot(&vector, v) >= 0.65),
        "Use a clean recording of just one speaker"
    );
    Ok(Profile {
        name: name.into(),
        vector,
    })
}

// Only fill gaps and local numbered labels. Never replace a platform name or a
// meeting-local correction. Require repeated evidence or one long clear turn.
pub(super) fn apply(lines: &[Line], known: &[Profile], labels: &mut Labels, source: Source) {
    if known.is_empty() {
        return;
    }
    let vectors: Vec<_> = known.iter().map(|p| p.vector.clone()).collect();
    let mut hits = vec![Vec::new(); known.len()];
    for l in lines {
        if l.segment.speaker.is_some()
            || (source == Source::System && labels.contains_key(&l.segment.id))
            || vectors.iter().any(|v| v.len() != l.voice.len())
        {
            continue;
        }
        if let Some(i) = confident(&l.voice, &vectors, 0.76) {
            hits[i].push(l);
        }
    }
    for (p, segments) in known.iter().zip(hits) {
        if segments.iter().filter(|s| s.clean_ms >= ANCHOR_MS).count() < 2
            && !segments.iter().any(|s| s.clean_ms >= 4000)
        {
            continue;
        }
        for s in segments {
            labels.insert(s.segment.id.clone(), p.name.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn abstains_for_ambiguous_unknown_short_and_already_named_turns() {
        let mut t = crate::tests::fixture(Source::Mic);
        t.segments[1].speaker = Some("Meet name".into());
        t.segments[4].end_ms -= 2500;
        let lines: Vec<_> = t
            .segments
            .iter()
            .enumerate()
            .map(|(i, s)| Line {
                segment: s,
                clean_ms: duration(s),
                voice: match i {
                    2 => vec![0., 0., 1.],
                    3 => vec![0.74, 0.67, 0.],
                    4 => vec![0., 1., 0.],
                    _ => vec![1., 0., 0.],
                },
            })
            .collect();
        let known = [
            Profile {
                name: "A".into(),
                vector: vec![1., 0., 0.],
            },
            Profile {
                name: "B".into(),
                vector: vec![0., 1., 0.],
            },
        ];
        let mut labels = Labels::from([("5".into(), "Meeting correction".into())]);
        apply(&lines, &known, &mut labels, Source::System);
        assert_eq!(labels.len(), 2);
        assert_eq!(labels["0"], "A");
        assert_eq!(labels["5"], "Meeting correction");
        assert!(known[0].conflicts(&known[0]));
    }
}
