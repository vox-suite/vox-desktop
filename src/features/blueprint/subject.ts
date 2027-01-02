// Library metadata only. Prefer exact titles, then whole words. Ties belong
// to the user. Never silently pick between two plausible saved documents.
function words(value: string) {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.map((word) =>
        word.length > 4 && word.endsWith("s") && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word,
      ) ?? []
  );
}
export function matchSubject<T extends { title: string }>(
  subject: string,
  rows: T[],
) {
  const wanted = words(subject);
  if (!wanted.length) return [];
  const matches = rows.map((item) => ({ item, parts: words(item.title) }));
  const exact = matches.filter((m) => m.parts.join(" ") === wanted.join(" "));
  if (exact.length) return exact.map((m) => m.item);
  return matches
    .filter(
      ({ parts }) =>
        wanted.every((word) => parts.includes(word)) ||
        (parts.length > 0 && parts.every((word) => wanted.includes(word))),
    )
    .map((m) => m.item);
}
