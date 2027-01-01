use super::*;

pub(super) fn fixture(source: Source) -> Track {
    Track {
        source,
        segments: (0..6)
            .map(|i| SavedSegment {
                id: i.to_string(),
                start_ms: i * 4000,
                end_ms: (i + 1) * 4000,
                text: "Example".into(),
                speaker: if source == Source::Mic || i == 4 {
                    None
                } else if i == 1 || i == 3 {
                    Some("B".into())
                } else {
                    Some("A".into())
                },
            })
            .collect(),
    }
}

#[test]
fn require_evidence_and_never_number_calls() {
    let mut tracks = vec![fixture(Source::Mic)];
    assert!(select(&tracks, false).is_some());
    assert!(select(&tracks, true).is_none());
    tracks.push(fixture(Source::System));
    assert_eq!(select(&tracks, true).unwrap().source, Source::System);
    tracks[1].segments[1].speaker = None;
    assert!(select(&tracks, false).is_none());
    tracks[1].segments.clear();
    assert!(select(&tracks, true).is_none());
}

#[test]
fn named_profiles_repair_only_clear_matches() {
    let mut track = fixture(Source::System);
    track.segments[5].end_ms -= 2500;
    let mut lines: Vec<_> = track
        .segments
        .iter()
        .enumerate()
        .map(|(i, segment)| Line {
            segment,
            clean_ms: duration(segment),
            voice: if i % 2 == 0 {
                vec![1., 0., 0.]
            } else {
                vec![0., 1., 0.]
            },
        })
        .collect();
    let labels = verify(&lines);
    assert_eq!(labels["4"], "A");
    assert_eq!(labels["5"], "B");
    assert_eq!(labels.len(), 2);
    lines[4].voice = vec![0., 0., 1.];
    lines[5].voice = vec![0.71, 0.7, 0.];
    assert!(verify(&lines).is_empty());
    lines[4].voice = vec![0., 1., 0.];
    assert!(verify(&lines[2..]).is_empty());
}

#[test]
fn single_voice_and_outliers_do_not_create_people() {
    let track = fixture(Source::Mic);
    let mut lines: Vec<_> = track
        .segments
        .iter()
        .map(|segment| Line {
            segment,
            clean_ms: duration(segment),
            voice: vec![1., 0., 0.],
        })
        .collect();
    let stop = AtomicBool::new(false);
    assert!(room(&lines, &stop).unwrap().is_empty());
    lines[1].voice = vec![0., 1., 0.];
    lines[3].voice = vec![0., 1., 0.];
    lines[5].voice = vec![0.71, 0.7, 0.];
    let labels = room(&lines, &stop).unwrap();
    assert_eq!(labels["0"], "Speaker 1");
    assert_eq!(labels["1"], "Speaker 2");
    assert_eq!(labels["3"], "Speaker 2");
    assert!(!labels.contains_key("5"));
    assert!(room(&lines, &AtomicBool::new(true)).is_err());
}

// Supply two different 12-second voices (16 kHz mono PCM), alternating every
// four seconds, plus the pinned model. No downloads during normal cargo tests.
#[test]
#[ignore = "requires VOX_VOICE_FIXTURE with model.onnx, mic.wav and system.wav"]
fn native_two_voice_recording() {
    let dir = std::path::PathBuf::from(std::env::var_os("VOX_VOICE_FIXTURE").unwrap());
    let model = dir.join("model.onnx");
    let stop = AtomicBool::new(false);
    let labels = identify(&model, &dir, &fixture(Source::Mic), &stop).unwrap();
    for i in 0..6 {
        assert_eq!(
            labels.get(&i.to_string()),
            Some(&format!("Speaker {}", i % 2 + 1)),
            "{labels:?}"
        );
    }
    let labels = identify(&model, &dir, &fixture(Source::System), &stop).unwrap();
    assert_eq!(labels.get("4").map(String::as_str), Some("A"), "{labels:?}");
    assert_eq!(labels.get("5").map(String::as_str), Some("B"), "{labels:?}");
}

#[test]
#[ignore = "requires VOX_VOICE_FIXTURE"]
fn persistent_voice_in_new_recording() {
    let dir = std::path::PathBuf::from(std::env::var_os("VOX_VOICE_FIXTURE").unwrap());
    let model = dir.join("model.onnx");
    let stop = AtomicBool::new(false);
    let mut sample: Vec<i16> = hound::WavReader::open(dir.join("mic.wav"))
        .unwrap()
        .into_samples()
        .map(Result::unwrap)
        .collect();
    assert!(enroll(&model, "Mixed", &sample).is_err());
    // Different sentence and recording of the first speaker, never a slice of mic.wav.
    sample = hound::WavReader::open(dir.join("enrollment.wav"))
        .unwrap()
        .into_samples()
        .map(Result::unwrap)
        .collect();
    let profile = enroll(&model, "Alex", &sample).unwrap();
    let labels =
        identify_with_profiles(&model, &dir, &fixture(Source::Mic), &stop, &[profile]).unwrap();
    for i in 0..6 {
        assert_eq!(labels[&i.to_string()] == "Alex", i % 2 == 0, "{labels:?}");
    }
}

#[test]
fn partial_turns_keep_only_clear_audio_and_cannot_inflate_anchors() {
    let t = fixture(Source::System);
    let s = &t.segments[0];
    assert_eq!(
        usable_spans(s, vec![0..1600, 2200..4000]),
        [2280..4000, 0..1520]
    );
    assert!(usable_spans(s, vec![0..500, 2700..4000]).is_empty());
    let lines: Vec<_> = t
        .segments
        .iter()
        .enumerate()
        .map(|(i, segment)| Line {
            segment,
            clean_ms: if i == 1 { 1900 } else { 4000 },
            voice: if i % 2 == 0 {
                vec![1., 0.]
            } else {
                vec![0., 1.]
            },
        })
        .collect();
    assert!(verify(&lines).is_empty());
}

#[test]
#[ignore = "requires VOX_VOICE_FIXTURE with two alternating speakers"]
fn native_overlapping_turns() {
    let dir = std::path::PathBuf::from(std::env::var_os("VOX_VOICE_FIXTURE").unwrap());
    let mut track = fixture(Source::System);
    track.segments[4].end_ms += 600;
    track.segments[5].start_ms -= 600;
    let labels = identify(
        &dir.join("model.onnx"),
        &dir,
        &track,
        &AtomicBool::new(false),
    )
    .unwrap();
    assert_eq!(labels.get("4").map(String::as_str), Some("A"), "{labels:?}");
    assert_eq!(labels.get("5").map(String::as_str), Some("B"), "{labels:?}");
}

#[test]
#[ignore = "requires VOX_VOICE_FIXTURE with two alternating speakers"]
fn native_change_of_voice_across_interruption_abstains() {
    let dir = std::path::PathBuf::from(std::env::var_os("VOX_VOICE_FIXTURE").unwrap());
    let mut track = fixture(Source::System);
    // Combine the last A and B into one ASR turn, with an inner interruption.
    track.segments[4].end_ms = 24000;
    track.segments[5].start_ms = 19400;
    track.segments[5].end_ms = 20600;
    track.segments[5].speaker = None;
    let labels = identify(
        &dir.join("model.onnx"),
        &dir,
        &track,
        &AtomicBool::new(false),
    )
    .unwrap();
    assert!(
        !labels.contains_key("4") && !labels.contains_key("5"),
        "{labels:?}"
    );
}
