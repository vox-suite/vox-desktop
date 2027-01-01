//! Remove transcript echoes only after both tracks are final. Keep the original
//! playback turn, with its source, timestamps and stable evidence ID.
use crate::{SavedSegment, Source, Track};

fn words(text: &str) -> Vec<String> {
    text.replace(['\'', '’'], "")
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| match w.to_lowercase().as_str() {
            "toh" => "to".into(),
            "haan" => "han".into(),
            "woh" => "wo".into(),
            "nahi" => "nahin".into(),
            "theek" => "thik".into(),
            word => word.to_owned(),
        })
        .collect()
}

fn protected(word: &str) -> bool {
    word.chars().any(char::is_numeric)
        || matches!(
            word,
            "no" | "not"
                | "never"
                | "without"
                | "nahin"
                | "mat"
                | "yes"
                | "han"
                | "only"
                | "must"
                | "may"
                | "should"
                | "can"
                | "will"
                | "before"
                | "after"
                | "increase"
                | "decrease"
                | "approve"
                | "reject"
                | "enable"
                | "disable"
        )
        || matches!(
            word,
            "wont"
                | "dont"
                | "cant"
                | "didnt"
                | "isnt"
                | "wasnt"
                | "cannot"
                | "monday"
                | "tuesday"
                | "wednesday"
                | "thursday"
                | "friday"
                | "saturday"
                | "sunday"
                | "today"
                | "tomorrow"
                | "yesterday"
        )
}

// Minimum word edits to match the whole microphone turn inside a nearby
// playback span. The provider often splits the same sentence differently.
fn matches_playback(mic: &[String], playback: &[(u64, String, usize)]) -> bool {
    let budget = (mic.len() / 4).min(12);
    if playback.len() + budget < mic.len() || mic.len() < 3 {
        return false;
    }
    if playback
        .windows(mic.len())
        .any(|w| w.iter().map(|(_, v, _)| v).eq(mic))
    {
        return true;
    }
    if mic.len() < 6 || mic.len() > 160 {
        return false;
    }
    let cost = |w: &str| if protected(w) { budget + 1 } else { 1 };
    let mut prev = vec![0usize; playback.len() + 1];
    let mut row = prev.clone();
    for word in mic {
        row[0] = prev[0] + cost(word);
        for (j, (_, other, _)) in playback.iter().enumerate() {
            let change = if word == other {
                0
            } else {
                cost(word).max(cost(other))
            };
            row[j + 1] = (prev[j] + change)
                .min(prev[j + 1] + cost(word))
                .min(row[j] + cost(other));
        }
        std::mem::swap(&mut prev, &mut row);
    }
    prev.into_iter().any(|n| n <= budget)
}

fn timed_words(turn: &SavedSegment) -> impl Iterator<Item = (u64, String)> {
    let tokens = words(&turn.text);
    let len = tokens.len() as u64;
    let start = turn.start_ms;
    let duration = turn.end_ms.saturating_sub(start);
    tokens
        .into_iter()
        .enumerate()
        .map(move |(i, w)| (start + duration * (2 * i as u64 + 1) / (2 * len), w))
}

pub(crate) fn clean(tracks: &mut [Track]) {
    // Distinct remote participants may say the same thing simultaneously.
    // Never collapse their evidence into one turn based on text alone.
    for track in tracks.iter_mut().filter(|t| t.source == Source::Mic) {
        track.segments.dedup_by(|next, last| {
            if next.start_ms >= last.end_ms || next.speaker != last.speaker {
                return false;
            }
            let tokens = words(&next.text);
            if tokens.len() < 3 || tokens != words(&last.text) {
                return false;
            }
            last.end_ms = last.end_ms.max(next.end_ms);
            true
        });
    }
    let Some(system) = tracks.iter().find(|t| t.source == Source::System) else {
        return;
    };
    // A text match must be explainable by one playback speaker. Combining
    // interleaved words from different voices can erase an independent reply.
    let mut playback = Vec::new();
    let mut block = 0;
    let mut previous: Option<&SavedSegment> = None;
    let mut active_until = 0;
    for turn in &system.segments {
        if previous.is_some_and(|p| p.speaker != turn.speaker) || turn.start_ms < active_until {
            block += 1;
        }
        playback.extend(timed_words(turn).map(|(ms, word)| (ms, word, block)));
        active_until = active_until.max(turn.end_ms);
        previous = Some(turn);
    }
    playback.sort_by_key(|item| item.0);
    let Some(mic) = tracks.iter_mut().find(|t| t.source == Source::Mic) else {
        return;
    };
    mic.segments.retain_mut(|t| {
        let tokens = words(&t.text);
        if tokens.len() < 3 {
            return true;
        }
        let margin = if tokens.len() == 3 { 1000 } else { 3000 };
        let first = playback.partition_point(|(ms, _, _)| *ms < t.start_ms.saturating_sub(margin));
        let end = playback.partition_point(|(ms, _, _)| *ms <= t.end_ms + margin);
        if end - first > 512 {
            return true;
        }
        let near = &playback[first..end];
        if near.is_empty() {
            return true;
        }
        let is_echo = |phrase: &[String]| {
            near.chunk_by(|a, b| a.2 == b.2 && b.0 - a.0 <= 2000)
                .any(|chunk| matches_playback(phrase, chunk))
        };
        // Keep independent sentences in a mixed turn, including short replies.
        // Never cut in the middle of a sentence or rebuild the speaker's words.
        let sentences: Vec<_> = t.text.split_inclusive(['.', '?', '!', '।']).collect();
        if sentences.len() > 1 && sentences.iter().all(|s| !s.trim().is_empty()) {
            let mut kept = Vec::new();
            for sentence in &sentences {
                if !is_echo(&words(sentence)) {
                    kept.push(*sentence);
                }
            }
            if kept.is_empty() {
                return false;
            }
            if kept.len() != sentences.len() {
                t.text = kept.join("").trim().to_owned();
            }
            return true;
        }
        !is_echo(&tokens)
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    fn turn(id: &str, start_ms: u64, text: &str) -> SavedSegment {
        SavedSegment {
            speaker: None,
            id: id.into(),
            start_ms,
            end_ms: start_ms + 1000,
            text: text.into(),
        }
    }
    fn reference(text: &str) -> Vec<(u64, String, usize)> {
        words(text).into_iter().map(|s| (0, s, 0)).collect()
    }
    #[test]
    fn preserves_different_claims_and_short_replies() {
        for (a, b) in [
            ("we will ship it in 12 days", "we will ship it in 13 days"),
            (
                "we should not deploy this build today",
                "we should deploy this build today",
            ),
            (
                "we should deploy this build today",
                "we should not deploy this build today",
            ),
            ("ok yes", "ok yes"),
            ("we can ship now but wait for testing", "we can ship now"),
        ] {
            assert!(!matches_playback(&words(a), &reference(b)));
        }
        assert!(matches_playback(
            &words("I think we could ship the draft today"),
            &reference("I think we could ship this draft today.")
        ));
    }
    #[test]
    fn interleaved_remote_words_cannot_manufacture_a_mic_echo() {
        let mut a = turn("a", 0, "alpha gamma");
        a.speaker = Some("A".into());
        let mut b = turn("b", 100, "beta delta");
        b.speaker = Some("B".into());
        let mut tracks = [
            Track {
                source: Source::System,
                segments: vec![
                    a,
                    b,
                    turn("c", 2000, "I agree too"),
                    turn("d", 2200, "I agree too"),
                ],
            },
            Track {
                source: Source::Mic,
                segments: vec![turn("mic", 0, "alpha beta gamma delta")],
            },
        ];
        clean(&mut tracks);
        assert_eq!(tracks[0].segments.len(), 4);
        assert_eq!(tracks[1].segments[0].id, "mic");
    }

    #[test]
    fn removes_only_nearby_echoes_even_across_turn_boundaries() {
        let mut tracks = [
            Track {
                source: Source::System,
                segments: vec![
                    turn("s1", 2000, "Let's review"),
                    turn("s2", 3000, "the final draft."),
                ],
            },
            Track {
                source: Source::Mic,
                segments: vec![
                    turn("echo", 1400, "Let’s REVIEW the final draft!"),
                    turn(
                        "mixed",
                        1500,
                        "Let’s review the final draft. I have a question.",
                    ),
                    turn("speech", 1700, "I have a different plan"),
                    turn("repeat", 1800, "I have a different plan."),
                    turn("later", 20000, "Let's review the final draft"),
                ],
            },
        ];
        clean(&mut tracks);
        assert_eq!(tracks[0].segments.len(), 2);
        assert_eq!(
            tracks[1]
                .segments
                .iter()
                .map(|s| s.id.as_str())
                .collect::<Vec<_>>(),
            ["mixed", "speech", "later"]
        );
        assert_eq!(tracks[1].segments[0].text, "I have a question.");
        assert_eq!(tracks[1].segments[1].end_ms, 2800);
    }
}
