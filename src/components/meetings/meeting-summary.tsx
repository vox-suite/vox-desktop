import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  Meeting,
  CitedText,
  ActionCandidate,
} from "@/features/meetings/types";
import type { MeetingLibrary } from "@/features/meetings/controller";
function Evidence({
  meeting,
  ids,
  quote,
}: {
  meeting: Meeting;
  ids: string[];
  quote?: string;
}) {
  const passages = meeting.tracks.flatMap((track) =>
    track.segments
      .filter((s) => ids.includes(s.id))
      .map((s) => ({ source: track.source, text: s.text, start: s.start_ms })),
  );
  return (
    <details className="mt-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer">Evidence</summary>
      <div className="mt-2 space-y-2 border-l border-line pl-3">
        {passages.map((p, i) => (
          <p key={i} className="select-text whitespace-pre-wrap break-words">
            <span className="font-medium">
              {p.source === "mic" ? "Microphone" : "Computer audio"} ·{" "}
              {Math.floor(p.start / 60000)}:
              {String(Math.floor(p.start / 1000) % 60).padStart(2, "0")}
            </span>
            <br />
            {p.text}
          </p>
        ))}
        {!passages.length && (
          <p>{quote ?? "Evidence belongs to an earlier transcript version."}</p>
        )}
      </div>
    </details>
  );
}
function Section({
  title,
  items,
  meeting,
}: {
  title: string;
  items: CitedText[];
  meeting: Meeting;
}) {
  return items.length ? (
    <section>
      <h3 className="meeting-section-title">{title}</h3>
      <ul className="space-y-3">
        {items.map((item, i) => (
          <li key={i}>
            <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed">
              {item.text}
            </p>
            <Evidence meeting={meeting} ids={item.evidence_ids} />
          </li>
        ))}
      </ul>
    </section>
  ) : null;
}
export function MeetingSummary({
  meeting,
  library,
  busy,
  timezone,
  subjectName,
}: {
  meeting: Meeting;
  library: MeetingLibrary;
  busy: boolean;
  timezone: string;
  subjectName?: string | null;
}) {
  const saved = meeting.analysis;
  const [names, setNames] = useState(
    () => saved?.my_names.join(", ") || defaultAliases(subjectName),
  );
  const personalHeadings = [
    "How you contributed",
    "How people responded",
    "Try next time",
  ];
  const overview = contentItems(meeting, personalHeadings);
  const available = meeting.tracks.some((t) => t.segments.length);
  const content = saved?.response.analysis;
  const rows: { key: string; action: ActionCandidate }[] = content
    ? content.actions.map((action, index) => ({
        key: saved!.action_keys[index],
        action,
      }))
    : [];
  for (const review of meeting.action_reviews) {
    if (
      review.state !== "pending" ||
      !review.approved_task ||
      rows.some((row) => row.key === review.key)
    )
      continue;
    rows.push({
      key: review.key,
      action: {
        ...review.approved_task,
        owner: "unknown",
        evidence_ids: [],
        evidence_quote:
          "Previously approved from an earlier summary. Retry sends the saved approval unchanged.",
      },
    });
  }
  return (
    <div className="meeting-debrief">
      <section className="meeting-summary-tools">
        <div className="min-w-0">
          <h3 className="font-medium">Your meeting debrief</h3>
          {!saved && (
            <p className="mt-1 text-sm text-muted-foreground">
              Use the transcript to review what you contributed and what you own
              next.
            </p>
          )}
        </div>
        <details className="meeting-summary-settings">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Summary settings
          </summary>
          <div className="mt-3 space-y-2">
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">
                Names people use for you
              </span>
              <Input
                value={names}
                maxLength={800}
                onChange={(e) => setNames(e.target.value)}
                placeholder="Names or aliases, separated by commas"
              />
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Generate sends the transcript and these names to Vox’s cloud text
              model. Audio stays local.
            </p>
          </div>
        </details>
        <Button
          size="sm"
          disabled={busy || !available || meeting.state === "recording"}
          onClick={() =>
            void library.analyze(
              names
                .split(",")
                .map((n) => n.trim())
                .filter(Boolean),
              timezone,
              !!saved,
            )
          }
        >
          {busy
            ? "Working…"
            : saved
              ? "Regenerate with cloud text"
              : "Generate with cloud text"}
        </Button>
        {!available && (
          <p className="text-xs text-muted-foreground">
            A saved transcript is needed first.
          </p>
        )}
        {saved?.stale && (
          <p role="status" className="text-xs text-amber">
            The transcript changed. Generate a new summary before approving new
            suggestions.
          </p>
        )}
      </section>
      {content && (
        <>
          <div className="meeting-summary-lead">
            <Section
              title="The takeaway"
              items={overview.takeaway}
              meeting={meeting}
            />
          </div>
          {personalHeadings.map((title, index) => (
            <Section
              key={title}
              title={title}
              items={overview.personal[index]}
              meeting={meeting}
            />
          ))}
          <Section
            title="Decisions"
            items={content.decisions}
            meeting={meeting}
          />
          <Section
            title="Open questions"
            items={content.open_questions}
            meeting={meeting}
          />
          <section>
            <h3 className="meeting-section-title">Follow-ups</h3>

            {rows.length ? (
              <ul className="divide-y divide-line">
                {[...rows]
                  .sort(
                    (a, b) =>
                      Number(b.action.owner === "me") -
                      Number(a.action.owner === "me"),
                  )
                  .map(({ action, key }) => {
                    const review = meeting.action_reviews.find(
                        (r) => r.key === key,
                      ),
                      approved = review?.approved_task,
                      due = approved ? approved.due_at : action.due_at;
                    return (
                      <li key={key} className="py-4">
                        <h4 className="select-text break-words text-sm font-medium">
                          {approved?.title ?? action.title}
                        </h4>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {action.owner === "me"
                            ? "Your action"
                            : action.owner === "other"
                              ? "Someone else’s action"
                              : "Owner uncertain"}
                          {due
                            ? ` · Suggested deadline ${new Date(due).toLocaleString(undefined, { timeZone: timezone })}`
                            : " · No deadline"}
                        </p>
                        {(approved?.notes ?? action.notes) && (
                          <p className="mt-2 select-text whitespace-pre-wrap break-words text-sm">
                            <span className="font-medium">
                              {action.owner === "me"
                                ? "Why it’s yours. "
                                : "Context. "}
                            </span>
                            {approved?.notes ?? action.notes}
                          </p>
                        )}
                        <Evidence
                          meeting={meeting}
                          ids={action.evidence_ids}
                          quote={action.evidence_quote}
                        />
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {review?.state === "saved" ? (
                            <span className="text-xs text-mint">
                              Added previously to Timeline
                            </span>
                          ) : review?.state === "dismissed" ? (
                            <span className="text-xs text-muted-foreground">
                              Dismissed
                            </span>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={
                                  busy ||
                                  (!!saved?.stale &&
                                    review?.state !== "pending")
                                }
                                onClick={() => void library.promoteAction(key)}
                              >
                                {review?.state === "pending"
                                  ? "Retry saving approved task"
                                  : "Add to my tasks"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy || review?.state === "pending"}
                                onClick={() => void library.dismissAction(key)}
                              >
                                Dismiss
                              </Button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No concrete follow-ups were found.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function contentItems(meeting: Meeting, headings: string[]) {
  const takeaway: CitedText[] = [];
  const personal: CitedText[][] = headings.map(() => []);
  for (const item of meeting.analysis?.response.analysis.overview ?? []) {
    const end = item.text.indexOf("] ");
    const number = end < 0 ? -1 : headings.indexOf(item.text.slice(1, end));
    if (number !== -1 && item.text.startsWith("[")) {
      personal[number].push({ ...item, text: item.text.slice(end + 2) });
    } else {
      takeaway.push(item);
    }
  }
  return { takeaway, personal };
}

function defaultAliases(name: string | null | undefined) {
  if (!name) return "";
  const first = name.trim().split(/\s+/)[0];
  return first.length >= 2 && first !== name ? `${name}, ${first}` : name;
}
