import type { Drawing } from "./document";
// Prefer the agent's title, then the first meaningful step or request.
// This is derived for old sessions too, without another model call.
export function boardTitle(
  drawing: Drawing,
  messages: { from: string; text: string }[],
) {
  const title = drawing.title.trim();
  if (title && title !== "Untitled sheet" && title !== "Whiteboard")
    return title;
  const label = drawing.steps.find((s) => s.label !== "Whiteboard")?.label;
  const request = messages.find((m) => m.from === "user")?.text.trim();
  const subject = label || request;
  if (subject) return subject.replace(/\s+/g, " ").slice(0, 80);
  return drawing.steps.length ? "Sketch" : "New blueprint";
}
