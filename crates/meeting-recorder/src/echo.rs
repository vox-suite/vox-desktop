//! Estimate playback delay from the recorded signals before using playback as the AEC reference.
use crate::track::{TrackWriter, SAMPLE_RATE};
use aec3::{nodes::audio::AudioFormat, pipelines::linear};
use anyhow::{ensure, Result};
use hound::{SampleFormat, WavReader};
use std::{
    fs,
    io::{BufReader, Read},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

const RATE: usize = SAMPLE_RATE as usize;
const FRAME: usize = RATE / 100;
const PROBE: usize = RATE / 4;
const MAX_LAG: usize = RATE;
const STRIDE: usize = 8;
const MIN_CORRELATION: f64 = 0.60;
pub(crate) const CLEAN_MIC: &str = "mic-clean.wav";

fn open(path: &Path) -> Result<WavReader<BufReader<fs::File>>> {
    let reader = WavReader::open(path)?;
    let format = reader.spec();
    ensure!(
        format.channels == 1
            && format.sample_rate == SAMPLE_RATE
            && format.bits_per_sample == 16
            && format.sample_format == SampleFormat::Int,
        "unexpected PCM format for meeting echo removal"
    );
    Ok(reader)
}

fn correlation(mic: &[i16], playback: &[i16], stride: usize) -> f64 {
    let mut cross = 0.0;
    let mut mic_power = 0.0;
    let mut playback_power = 0.0;
    for (&mic, &render) in mic.iter().zip(playback).step_by(stride) {
        let mic = f64::from(mic);
        let render = f64::from(render);
        cross += mic * render;
        mic_power += mic * mic;
        playback_power += render * render;
    }
    // Do not estimate a delay from quantization noise or digital silence.
    let floor = (mic.len() / stride) as f64 * 32.0_f64.powi(2);
    if mic_power < floor || playback_power < floor {
        return 0.0;
    }
    cross.abs() / (mic_power * playback_power).sqrt()
}

fn estimate_delay(
    mic: &mut WavReader<impl Read + std::io::Seek>,
    playback: &mut WavReader<impl Read + std::io::Seek>,
    stop: &AtomicBool,
) -> Result<Option<isize>> {
    let common = mic.duration().min(playback.duration()) as usize;
    if common < PROBE {
        return Ok(None);
    }
    // Check the opening turns and sample the rest of the call to avoid relying on one utterance.
    let last_start = common - PROBE;
    let opening = (0..(4 * RATE).min(last_start + 1)).step_by(RATE / 2);
    let later = (4 * RATE..=last_start).step_by((common / 32).max(RATE / 2));
    let mut matches = Vec::<(isize, f64)>::new();
    for mic_start in opening.chain(later) {
        ensure!(!stop.load(Ordering::Relaxed), "Transcription cancelled");
        let ref_start = mic_start.saturating_sub(MAX_LAG);
        let ref_stop = (mic_start + MAX_LAG + PROBE).min(playback.duration() as usize);
        mic.seek(mic_start as u32)?;
        playback.seek(ref_start as u32)?;
        let capture = mic
            .samples::<i16>()
            .take(PROBE)
            .collect::<Result<Vec<_>, _>>()?;
        let reference = playback
            .samples::<i16>()
            .take(ref_stop - ref_start)
            .collect::<Result<Vec<_>, _>>()?;
        ensure!(
            capture.len() == PROBE && reference.len() >= PROBE,
            "incomplete capture"
        );
        let last = reference.len() - PROBE;
        let scores = (0..=last)
            .step_by(STRIDE)
            .map(|start| {
                (
                    start,
                    correlation(&capture, &reference[start..start + PROBE], STRIDE),
                )
            })
            .collect::<Vec<_>>();
        let Some(&(coarse, _)) = scores.iter().max_by(|a, b| a.1.total_cmp(&b.1)) else {
            continue;
        };
        // The nearest coarse sample can be four samples off the echo peak.
        // Decide whether to filter only after measuring the exact alignment.
        let (start, strength) = (coarse.saturating_sub(STRIDE)..=(coarse + STRIDE).min(last))
            .map(|start| {
                (
                    start,
                    correlation(&capture, &reference[start..start + PROBE], 1),
                )
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .expect("the coarse peak is inside the reference");
        if strength < MIN_CORRELATION
            || scores
                .iter()
                .any(|(index, score)| index.abs_diff(start) > FRAME && *score >= strength - 0.08)
        {
            continue;
        }
        matches.push((mic_start as isize - (ref_start + start) as isize, strength));
    }
    // Two independent windows must agree on the lag before modifying the audio.
    Ok(matches
        .iter()
        .filter(|&&(lag, _)| {
            matches
                .iter()
                .filter(|&&(other, _)| lag.abs_diff(other) <= FRAME)
                .count()
                >= 2
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|&(lag, _)| lag))
}

pub(crate) fn prepare_microphone(
    directory: &Path,
    stop: &AtomicBool,
) -> Result<Option<std::path::PathBuf>> {
    let clean = directory.join(CLEAN_MIC);
    if clean.is_file() {
        return Ok(Some(clean));
    }
    let mut mic = open(&directory.join("mic.wav"))?;
    let mut playback = open(&directory.join("system.wav"))?;
    let Some(lag) = estimate_delay(&mut mic, &mut playback, stop)? else {
        return Ok(None);
    };
    let pending = clean.with_extension("wav.tmp");
    match fs::remove_file(&pending) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    let result = write_clean_track(&mut mic, &mut playback, lag, &pending, stop)
        .and_then(|()| Ok(fs::rename(&pending, &clean)?));
    if result.is_err() {
        let _ = fs::remove_file(&pending);
    }
    result.map(|()| Some(clean))
}

fn write_clean_track(
    mic: &mut WavReader<impl Read + std::io::Seek>,
    playback: &mut WavReader<impl Read + std::io::Seek>,
    lag: isize,
    output: &Path,
    stop: &AtomicBool,
) -> Result<()> {
    let mut writer = TrackWriter::create(output)?;
    let format = AudioFormat::ten_ms(SAMPLE_RATE, 1);
    let mut canceller = linear::builder(format, format)
        .enable_high_pass_filter(false)
        .enable_noise_suppression(false)
        .enable_gain_controller2(false)
        .enable_post_filter(false)
        .build()?;
    let len = mic.duration() as usize;
    mic.seek(0)?;
    // Leave the reference two frames ahead of the echo for the adaptive filter.
    let lead = lag - (FRAME * 2) as isize;
    playback.seek(
        lead.saturating_neg()
            .max(0)
            .min(playback.duration() as isize) as u32,
    )?;
    let mut mic_samples = mic.samples::<i16>();
    let mut ref_samples = playback.samples::<i16>();
    let mut capture = [0.0; FRAME];
    let mut reference = [0.0; FRAME];
    let mut processed = [0.0; FRAME];
    for start in (0..len).step_by(FRAME) {
        ensure!(!stop.load(Ordering::Relaxed), "Transcription cancelled");
        let count = (len - start).min(FRAME);
        for (i, (sample, render)) in capture.iter_mut().zip(&mut reference).enumerate() {
            *sample = f32::from(mic_samples.next().transpose()?.unwrap_or(0)) / 32768.0;
            *render = if ((start + i) as isize) < lead {
                0.0
            } else {
                f32::from(ref_samples.next().transpose()?.unwrap_or(0)) / 32768.0
            };
        }
        canceller.handle_render_frame(&reference)?;
        canceller.process_capture_frame(&capture, &mut processed)?;
        // Keep AEC3's residual suppression. Restore quiet overlapping speech
        // by up to 1.2 dB, leaving loud peaks at their original level.
        for sample in &mut processed[..count] {
            *sample *= 1.0 + 0.15 * (1.0 - sample.abs()).max(0.0);
        }
        writer.append(start as u64 * 3, &processed[..count])?;
    }
    writer.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn voice(seed: u32, len: usize) -> Vec<f32> {
        let mut rng = seed;
        let mut lowpass = 0.0;
        (0..len)
            .map(|i| {
                rng = rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = ((rng >> 16) as f32 / 32768.0) - 1.0;
                lowpass = 0.87 * lowpass + 0.13 * noise;
                let envelope = (0.6 + 0.4 * (i as f32 / 250.0).sin()).powi(2);
                lowpass * envelope
            })
            .collect()
    }

    fn write(dir: &Path, name: &str, samples: &[f32]) {
        let mut wav = TrackWriter::create(&dir.join(name)).unwrap();
        wav.append(0, samples).unwrap();
        wav.finish().unwrap();
    }

    fn delayed(signal: &[f32], i: usize, lag: isize) -> f32 {
        let position = i as isize - lag;
        if position < 0 {
            return 0.0;
        }
        signal.get(position as usize).copied().unwrap_or(0.0)
    }

    fn power(samples: &[f32]) -> f32 {
        samples.iter().map(|&sample| sample * sample).sum::<f32>() / samples.len() as f32
    }

    #[test]
    fn removes_delayed_playback_while_preserving_near_end_speech() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let len = 6 * RATE + 37;
        let lag = -6_032;
        let mut far = voice(43, len);
        far[4 * RATE..].fill(0.0);
        let near = voice(118, len);
        let mic = far
            .iter()
            .enumerate()
            .map(|(i, _)| {
                let echo = 0.62 * delayed(&far, i, lag) + 0.14 * delayed(&far, i, lag + 32);
                if i >= 3 * RATE {
                    echo + near[i]
                } else {
                    echo
                }
            })
            .collect::<Vec<_>>();
        write(dir, "system.wav", &far);
        write(dir, "mic.wav", &mic);
        let before = fs::read(dir.join("mic.wav")).unwrap();
        let reference_before = fs::read(dir.join("system.wav")).unwrap();
        let clean = prepare_microphone(dir, &AtomicBool::new(false))
            .unwrap()
            .unwrap();
        assert_eq!(clean, dir.join(CLEAN_MIC));
        let samples = open(&clean)
            .unwrap()
            .samples::<i16>()
            .map(|sample| f32::from(sample.unwrap()) / 32768.0)
            .collect::<Vec<_>>();
        assert_eq!(samples.len(), len);
        let echo_reduction = power(&samples[RATE / 4..3 * RATE]) / power(&mic[RATE / 4..3 * RATE]);
        let near_only = 5 * RATE..6 * RATE;
        let near_retained = power(&samples[near_only.clone()]) / power(&mic[near_only]);
        let both = 3 * RATE..(7 * RATE / 2);
        let overlap_retained = power(&samples[both.clone()]) / power(&near[both.clone()]);
        let pcm = |samples: &[f32]| {
            samples
                .iter()
                .map(|sample| (sample * 32768.0) as i16)
                .collect::<Vec<_>>()
        };
        let local = pcm(&near[both.clone()]);
        let nearby = pcm(&samples[both.start - FRAME..both.end + FRAME]);
        let matching_speech = nearby
            .windows(local.len())
            .map(|output| correlation(&local, output, 4))
            .fold(0.0, f64::max);
        assert!(
            echo_reduction < 0.3,
            "echo energy remaining: {echo_reduction}"
        );
        assert!(
            near_retained > 0.65,
            "near-only retained energy: {near_retained}"
        );
        assert!(
            overlap_retained > 0.45,
            "overlap retained energy: {overlap_retained}"
        );
        assert!(
            matching_speech > 0.70,
            "near-end signal correlation: {matching_speech}"
        );
        assert_eq!(fs::read(dir.join("mic.wav")).unwrap(), before);
        assert_eq!(fs::read(dir.join("system.wav")).unwrap(), reference_before);
    }

    #[test]
    fn suppresses_playback_when_the_speaker_volume_changes() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let far = voice(41, 6 * RATE);
        let mic: Vec<_> = (0..far.len())
            .map(|i| {
                let gain = if i < 3 * RATE { 0.25 } else { 0.85 };
                gain * delayed(&far, i, 1088) + 0.10 * delayed(&far, i, 1152)
            })
            .collect();
        write(dir, "system.wav", &far);
        write(dir, "mic.wav", &mic);
        let clean = prepare_microphone(dir, &AtomicBool::new(false))
            .unwrap()
            .unwrap();
        let samples: Vec<_> = open(&clean)
            .unwrap()
            .samples::<i16>()
            .map(|value| value.unwrap() as f32 / 32768.0)
            .collect();
        let window = 3 * RATE..4 * RATE;
        let remaining = power(&samples[window.clone()]) / power(&mic[window]);
        assert!(remaining < 0.02, "residual echo energy: {remaining}");
    }

    #[test]
    fn finds_playback_between_coarse_delay_steps_in_both_directions() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let far = voice(41, 3 * RATE);
        write(dir, "system.wav", &far);
        for lag in [1092, -6036] {
            let mic: Vec<_> = (0..far.len())
                .map(|i| 0.7 * delayed(&far, i, lag) + 0.25 * delayed(&far, i, lag + 32))
                .collect();
            write(dir, "mic.wav", &mic);
            let found = estimate_delay(
                &mut open(&dir.join("mic.wav")).unwrap(),
                &mut open(&dir.join("system.wav")).unwrap(),
                &AtomicBool::new(false),
            )
            .unwrap();
            assert_eq!(found, Some(lag));
            fs::remove_file(dir.join("mic.wav")).unwrap();
        }
    }

    #[test]
    fn leaves_independent_playback_and_microphone_alone() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        write(dir, "system.wav", &voice(2, 2 * RATE));
        write(dir, "mic.wav", &voice(31, 2 * RATE));
        assert!(prepare_microphone(dir, &AtomicBool::new(false))
            .unwrap()
            .is_none());
        assert!(!dir.join(CLEAN_MIC).exists());
    }
}
