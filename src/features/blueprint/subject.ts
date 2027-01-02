// Rank titles on the device. The agent can rephrase a subject without being
// given the library. No document, transcript, or drawing is read for ranking.
const framing = new Set(
  "a an the of for to in on by with about my our me can we please how do does teach explain revisit resume continue lesson lessons introduction intro basics blueprint".split(
    " ",
  ),
);

function titleKey(value: string) {
  const words =
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+(?:\+\+|#)?/gu) ?? [];
  const normalized = words.map((word) => {
    // Conservative English word families. Keep short roots and numbers
    // intact, and prefer the original title before applying any reductions.
    return word.length > 4 && !/(ss|is|us)$/.test(word)
      ? word.replace(/s$/, "")
      : word;
  });
  const terms = normalized
    .filter((word) => !framing.has(word))
    .map((word) =>
      word.replace(/^([a-z]{5,}?)(?:ation|ating|ated|ate|al)$/, "$1"),
    );
  return {
    literal: words.join(" "),
    singular: normalized.join(" "),
    terms: new Set(terms),
  };
}

function containsAll(full: Set<string>, part: Set<string>) {
  return part.size > 0 && [...part].every((word) => full.has(word));
}

export function matchSubject<T extends { title: string }>(
  subject: string,
  rows: T[],
  aliases: readonly string[] = [],
) {
  const direct = titleKey(subject);
  if (!direct.literal) return [];
  const forms = aliases.map(titleKey);
  const matches: T[] = [];
  let best = 0;
  for (const item of rows) {
    const title = titleKey(item.title);
    // A proposed synonym must cover the entire title. Partial matches
    // only apply to the original subject, never to speculative alternatives.
    let rank = 0;
    if (title.literal === direct.literal) rank = 5;
    else if (title.singular === direct.singular) rank = 4;
    else if (direct.terms.size && title.terms.size) {
      const same = (form: typeof direct) =>
        form.terms.size === title.terms.size &&
        containsAll(title.terms, form.terms);
      if (same(direct)) rank = 3;
      else if (forms.some(same)) rank = 2;
      else if (
        containsAll(title.terms, direct.terms) ||
        containsAll(direct.terms, title.terms)
      )
        rank = 1;
    }
    if (!rank || rank < best) continue;
    if (rank > best) matches.length = 0;
    matches.push(item);
    best = rank;
  }
  return matches;
}
