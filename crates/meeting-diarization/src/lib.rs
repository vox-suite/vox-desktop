//! Meeting-local diarization and optional matching to explicitly enrolled voices.
mod familiar;
use anyhow::{ensure, Context, Result};
pub use familiar::{enroll, Profile};
use sherpa_onnx::{SpeakerEmbeddingExtractor, SpeakerEmbeddingExtractorConfig};
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use vox_meeting_store::{SavedSegment, Source, Track};

type Vector = Vec<f32>;
type Labels = HashMap<String, String>;
const RATE: u32 = 16_000;
const WINDOW: u32 = RATE * 3 / 2;
const HOP: u32 = WINDOW / 2;
const MIN_MS: u64 = 750;
const ANCHOR_MS: u64 = 2_000;

fn duration(s: &SavedSegment) -> u64 {
    s.end_ms.saturating_sub(s.start_ms)
}

// Never use microphone speech to learn a remote name, even if the call is silent.
pub fn select(tracks: &[Track], call: bool) -> Option<&Track> {
    select_for(tracks, call, false)
}

pub fn select_for(tracks: &[Track], call: bool, familiar: bool) -> Option<&Track> {
    let remote = tracks
        .iter()
        .find(|t| t.source == Source::System && !t.segments.is_empty());
    if let Some(t) = remote {
        if call
            && familiar
            && t.segments
                .iter()
                .any(|s| s.speaker.is_none() && duration(s) >= ANCHOR_MS)
        {
            return Some(t);
        }
        let mut evidence = BTreeMap::new();
        for s in &t.segments {
            if let Some(name) = &s.speaker {
                if duration(s) >= ANCHOR_MS {
                    let (count, ms) = evidence.entry(name).or_insert((0, 0));
                    *count += 1;
                    *ms += duration(s);
                }
            }
        }
        return (evidence
            .values()
            .filter(|(n, ms)| *n >= 2 && *ms >= 6000)
            .count()
            >= 2)
            .then_some(t);
    }
    tracks.iter().find(|t| {
        !call
            && t.source == Source::Mic
            && t.segments
                .iter()
                .filter(|s| duration(s) >= ANCHOR_MS)
                .count()
                >= if familiar { 1 } else { 2 }
    })
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
fn unit(mut v: Vector) -> Option<Vector> {
    let length = dot(&v, &v).sqrt();
    if !length.is_finite() || length < 1e-6 {
        return None;
    }
    for x in &mut v {
        *x /= length;
    }
    Some(v)
}
fn center<'a>(mut vectors: impl Iterator<Item = &'a Vector>) -> Option<Vector> {
    let mut sum = vectors.next()?.clone();
    for v in vectors {
        for (x, y) in sum.iter_mut().zip(v) {
            *x += y;
        }
    }
    unit(sum)
}

struct Line<'a> {
    segment: &'a SavedSegment,
    clean_ms: u64,
    voice: Vector,
}

fn check(stop: &AtomicBool) -> Result<()> {
    ensure!(!stop.load(Ordering::Relaxed), "Voice processing cancelled");
    Ok(())
}

fn extractor(model: &Path) -> Result<SpeakerEmbeddingExtractor> {
    SpeakerEmbeddingExtractor::create(&SpeakerEmbeddingExtractorConfig {
        model: Some(model.to_str().context("Invalid model path")?.into()),
        num_threads: 2,
        ..Default::default()
    })
    .context("Voice model unavailable")
}

fn embedding(extractor: &SpeakerEmbeddingExtractor, samples: &[f32]) -> Result<Option<Vector>> {
    if dot(samples, samples) < samples.len() as f32 * 1e-6 {
        return Ok(None);
    }
    let stream = extractor
        .create_stream()
        .context("Voice stream unavailable")?;
    stream.accept_waveform(RATE as i32, samples);
    stream.input_finished();
    Ok(if extractor.is_ready(&stream) {
        extractor.compute(&stream).and_then(unit)
    } else {
        None
    })
}

// Leave a guard around uncertain word boundaries. Never stitch disjoint
// PCM together or feed a competing voice to the embedding extractor.
fn usable_spans(
    s: &SavedSegment,
    mut spans: Vec<std::ops::Range<u64>>,
) -> Vec<std::ops::Range<u64>> {
    for r in &mut spans {
        if r.start > s.start_ms {
            r.start += 80;
        }
        if r.end < s.end_ms {
            r.end = r.end.saturating_sub(80);
        }
    }
    spans.retain(|r| r.end.saturating_sub(r.start) >= MIN_MS);
    // Bound model work even for a monologue with many interruptions.
    spans.sort_by_key(|r| std::cmp::Reverse(r.end - r.start));
    spans.truncate(2);
    if spans.iter().map(|r| r.end - r.start).sum::<u64>() * 2 < duration(s) {
        spans.clear();
    }
    spans
}

pub fn identify(model: &Path, folder: &Path, track: &Track, stop: &AtomicBool) -> Result<Labels> {
    identify_with_profiles(model, folder, track, stop, &[])
}

pub fn identify_with_profiles(
    model: &Path,
    folder: &Path,
    track: &Track,
    stop: &AtomicBool,
    known: &[Profile],
) -> Result<Labels> {
    check(stop)?;
    let mut wav = hound::WavReader::open(folder.join(format!("{}.wav", track.source.as_str())))?;
    let spec = wav.spec();
    ensure!(
        spec.channels == 1
            && spec.sample_rate == RATE
            && spec.bits_per_sample == 16
            && spec.sample_format == hound::SampleFormat::Int,
        "Unexpected capture format"
    );
    let extractor = extractor(model)?;
    let mut lines = Vec::new();
    for (s, solo) in track.segments.iter().zip(track.solo_spans()) {
        check(stop)?;
        if s.end_ms > u64::from(wav.duration()) / 16 {
            continue;
        }
        let spans = usable_spans(s, solo);
        let mut windows = Vec::new();
        let mut clean_ms = 0;
        let mut sides = Vec::new();
        for span in spans {
            let start = span.start as u32 * 16;
            let len = (span.end - span.start) as u32 * 16;
            let distance = len.saturating_sub(WINDOW);
            let steps = distance.div_ceil(HOP).min(5);
            let before = windows.len();
            for j in 0..=steps {
                check(stop)?;
                wav.seek(start + j * distance / steps.max(1))?;
                let samples = wav
                    .samples::<i16>()
                    .take(len.min(WINDOW) as usize)
                    .map(|x| x.map(|v| v as f32 / 32768.))
                    .collect::<Result<Vec<_>, _>>()?;
                if let Some(v) = embedding(&extractor, &samples)? {
                    windows.push(v);
                }
            }
            if let Some(side) = center(windows[before..].iter()) {
                sides.push(side);
                clean_ms += span.end - span.start;
            }
        }
        // Two different voices can each be close to their joint average.
        // Compare the sides directly before accepting a voice across a gap.
        if let [a, b] = sides.as_slice() {
            if dot(a, b) < 0.6 {
                continue;
            }
        }
        if let Some(voice) = center(windows.iter()) {
            if clean_ms * 2 >= duration(s) && windows.iter().all(|v| dot(v, &voice) >= 0.6) {
                lines.push(Line {
                    segment: s,
                    clean_ms,
                    voice,
                });
            }
        }
    }
    let mut labels = match track.source {
        Source::System => verify(&lines),
        Source::Mic => room(&lines, stop)?,
    };
    familiar::apply(&lines, known, &mut labels, track.source);
    Ok(labels)
}

// Both an absolute match and separation from the runner-up are necessary.
// A third, previously unheard person should not inherit the nearest name.
fn confident(v: &Vector, profiles: &[Vector], floor: f32) -> Option<usize> {
    let (mut best, mut second, mut index) = (-1., -1., 0);
    for (i, p) in profiles.iter().enumerate() {
        let score = dot(v, p);
        if score > best {
            (best, second, index) = (score, best, i);
        } else if score > second {
            second = score;
        }
    }
    (best >= floor && best - second >= 0.15).then_some(index)
}

fn verify(lines: &[Line]) -> Labels {
    let mut examples = BTreeMap::<&str, Vec<&Line>>::new();
    for line in lines {
        if let Some(name) = line.segment.speaker.as_deref() {
            if line.clean_ms >= ANCHOR_MS {
                examples.entry(name).or_default().push(line);
            }
        }
    }
    let mut names = Vec::new();
    let mut profiles = Vec::new();
    for (name, group) in examples {
        let Some(mean) = center(group.iter().map(|l| &l.voice)) else {
            continue;
        };
        let clean: Vec<_> = group
            .iter()
            .filter(|l| dot(&mean, &l.voice) >= 0.7)
            .collect();
        if clean.len() >= 2 && clean.iter().map(|l| l.clean_ms).sum::<u64>() >= 6000 {
            if let Some(profile) = center(clean.iter().map(|l| &l.voice)) {
                names.push(name);
                profiles.push(profile);
            }
        }
    }
    if names.len() < 2 {
        return Labels::new();
    }
    lines
        .iter()
        .filter_map(|l| {
            let old = l.segment.speaker.as_deref();
            if old.is_some_and(|name| !names.contains(&name)) {
                return None;
            }
            let i = confident(&l.voice, &profiles, if old.is_some() { 0.75 } else { 0.65 })?;
            (old != Some(names[i])).then(|| (l.segment.id.clone(), names[i].to_owned()))
        })
        .collect()
}

// Bound work for a two-hour recording. Start with clear, longer turns, then
// merge similar groups and re-evaluate all turns against the final profiles.
fn room(lines: &[Line], stop: &AtomicBool) -> Result<Labels> {
    let mut groups: Vec<Vec<&Line>> = Vec::new();
    let mut profiles: Vec<Vector> = Vec::new();
    for l in lines.iter().filter(|l| l.clean_ms >= ANCHOR_MS) {
        check(stop)?;
        let nearest = profiles
            .iter()
            .enumerate()
            .map(|(i, p)| (i, dot(&l.voice, p)))
            .max_by(|a, b| a.1.total_cmp(&b.1));
        if let Some((i, _)) = nearest.filter(|(_, score)| *score >= 0.55) {
            groups[i].push(l);
            if groups[i].len().is_power_of_two() {
                profiles[i] =
                    center(groups[i].iter().map(|x| &x.voice)).context("Invalid voice")?;
            }
        } else if profiles.len() < 64 {
            profiles.push(l.voice.clone());
            groups.push(vec![l]);
        }
    }
    profiles = groups
        .iter()
        .filter_map(|g| center(g.iter().map(|l| &l.voice)))
        .collect();
    ensure!(profiles.len() == groups.len(), "Invalid profile");
    for i in (0..groups.len()).rev() {
        check(stop)?;
        if let Some(j) = (0..i).find(|&j| dot(&profiles[i], &profiles[j]) >= 0.7) {
            let moved = groups.remove(i);
            profiles.remove(i);
            groups[j].extend(moved);
            profiles[j] = center(groups[j].iter().map(|l| &l.voice)).context("Invalid voice")?;
        }
    }
    let profiles: Vec<_> = profiles
        .into_iter()
        .zip(groups)
        .filter(|(_, g)| g.len() >= 2 || g[0].clean_ms >= 4000)
        .map(|(v, _)| v)
        .collect();
    let mut labels = Labels::new();
    if !(2..=12).contains(&profiles.len()) {
        return Ok(labels);
    }
    let mut numbers = HashMap::new();
    for l in lines {
        check(stop)?;
        if let Some(i) = confident(&l.voice, &profiles, 0.55) {
            let next = numbers.len() + 1;
            let n = numbers.entry(i).or_insert(next);
            labels.insert(l.segment.id.clone(), format!("Speaker {n}"));
        }
    }
    if numbers.len() < 2 {
        labels.clear();
    }
    Ok(labels)
}

#[cfg(test)]
mod tests;
