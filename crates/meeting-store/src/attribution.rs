//! A capture lane identifies a device. Neither lane authenticates a person.
//! Apply this before action keys, exports and the Core task projection are built.
use regex::{Captures, Regex, RegexBuilder};
use serde_json::{json, Value};
use std::sync::LazyLock;
use vox_shared::meetings::{ActionOwner, AnalysisRequest, AnalysisResponse};

fn aliases(names: &[String]) -> Option<Regex> {
    let mut names: Vec<_> = names
        .iter()
        .map(|s| regex::escape(s.trim()))
        .filter(|s| !s.is_empty())
        .collect();
    names.sort_by_key(|s| std::cmp::Reverse(s.len()));
    if names.is_empty() {
        return None;
    }
    RegexBuilder::new(&format!(r"\b(?:{})\b", names.join("|")))
        .case_insensitive(true)
        .build()
        .ok()
}

// Requiring a name somewhere in a quote still accepts "I'll send this to Rahul".
// Accept only an explicit named assignment or direct request in the cited text.
fn assigned(quote: &str, names: &Regex) -> bool {
    static DUTY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^\s+(?:will|must|needs to|is assigned to|is responsible for)\s+\w")
            .unwrap()
    });
    static REQUEST: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^\s*,\s*(?:please|can you|could you)\s+\w").unwrap());
    quote
        .split_inclusive(['.', '!', '?', '।', '\n'])
        .any(|sentence| {
            let sentence = sentence.trim();
            let Some(name) = names.find(sentence).filter(|m| m.start() == 0) else {
                return false;
            };
            let rest = &sentence[name.end()..];
            let lower = rest.to_lowercase();
            !lower
                .split_whitespace()
                .any(|w| matches!(w, "not" | "never" | "if" | "unless" | "maybe"))
                && (REQUEST.is_match(rest) || (!sentence.ends_with('?') && DUTY.is_match(rest)))
        })
}

// Older recap providers write in the first person even without a speaker ID.
// Keep the evidence untouched and make the generated narrative impersonal.
fn neutral(text: &str, names: Option<&Regex>) -> String {
    static PRONOUN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)\b(?:i am|i have|i['’]m|i['’]ve|i['’]ll|i['’]d|i|myself|my|me|mine|you(?:['’](?:re|ll|ve|d))?|yourself|your|yours|we(?:['’](?:re|ll|ve|d))?|us|our|ours)\b").unwrap()
    });
    let anonymized = names
        .map(|n| n.replace_all(text, "a participant"))
        .unwrap_or_else(|| text.into());
    let mut line = PRONOUN
        .replace_all(&anonymized, |c: &Captures| {
            if &c[0] == "US" {
                return "US";
            }
            match c[0].to_lowercase().replace('’', "'").as_str() {
                "i am" | "i'm" => "a participant is",
                "i have" | "i've" => "a participant has",
                "i'll" => "a participant will",
                "i'd" => "a participant would",
                "i" | "me" | "myself" => "a participant",
                "my" | "mine" | "your" | "yours" | "our" | "ours" => "the team's",
                "you're" | "we're" => "participants are",
                "you'll" | "we'll" => "participants will",
                "you've" | "we've" => "participants have",
                "you'd" | "we'd" => "participants would",
                _ => "participants",
            }
        })
        .into_owned();
    if let Some(first) = line.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    line
}

pub(super) fn guard(
    input: &AnalysisRequest,
    response: &mut AnalysisResponse,
    debrief: &mut Option<Value>,
) {
    let names = aliases(&input.my_names);
    let a = &mut response.analysis;
    a.actions.retain(|task| {
        task.owner == ActionOwner::Me
            && names.as_ref().is_some_and(|names| {
                input.segments.iter().any(|s| {
                    task.evidence_ids.first() == Some(&s.id)
                        && assigned(&s.text, names)
                        && assigned(&task.evidence_quote, names)
                })
            })
    });
    for task in &mut a.actions {
        task.notes = neutral(&task.notes, names.as_ref());
    }
    a.overview.retain(|line| {
        ![
            "[What you own]",
            "[How you contributed]",
            "[How people responded]",
            "[Try next time]",
        ]
        .iter()
        .any(|p| line.text.starts_with(p))
    });
    for line in a
        .overview
        .iter_mut()
        .chain(&mut a.decisions)
        .chain(&mut a.open_questions)
    {
        line.text = neutral(&line.text, names.as_ref());
    }
    if let Some(d) = debrief {
        for field in [
            "performance",
            "participant_reactions",
            "improvement_tips",
            "personal_turn_ids",
        ] {
            if d.get(field).is_some() {
                d[field] = json!([]);
            }
        }
        d["reaction_coverage"] = json!("insufficient_evidence");
        let lines = d.get_mut("summary").and_then(Value::as_array_mut);
        for line in lines.into_iter().flatten() {
            if let Some(text) = line["text"].as_str() {
                line["text"] = neutral(text, names.as_ref()).into();
            }
        }
        if let Some(text) = d["brief_summary"]["text"].as_str() {
            d["brief_summary"]["text"] = neutral(text, names.as_ref()).into();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn name_as_recipient_or_anonymous_promise_is_not_ownership() {
        let names = aliases(&["Rahul".into(), "Rahul B".into()]).unwrap();
        for quote in [
            "I'll send the release notes.",
            "I'll send this to Rahul tomorrow.",
            "Rahul will not ship today.",
            "Rahul will ship?",
            "Rahul to me: I'll handle it.",
            "Rahulish will do this.",
        ] {
            assert!(!assigned(quote, &names), "{quote}");
        }
        assert!(assigned("Rahul B will review the draft.", &names));
        assert!(assigned("Rahul, please send the notes.", &names));
    }
    #[test]
    fn removes_personal_voice_from_model_prose() {
        assert_eq!(
            neutral("I will investigate the problem.", None),
            "A participant will investigate the problem."
        );
        assert_eq!(
            neutral("You reviewed the US launch.", None),
            "Participants reviewed the US launch."
        );
        assert_eq!(
            neutral(
                "Rahul raised an issue.",
                aliases(&["Rahul".into()]).as_ref()
            ),
            "A participant raised an issue."
        );
    }
}
