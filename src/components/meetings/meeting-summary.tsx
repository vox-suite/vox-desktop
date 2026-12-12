import { FileText } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { WorkspaceState } from "@/components/ui/workspace-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CitedText, Meeting } from "@/features/meetings/types";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

const sections = [
  "What you own",
  "How you contributed",
  "How people responded",
  "Try next time",
] as const;

function SummaryList({
  items,
  evidence,
  lead = false,
}: {
  items: CitedText[];
  evidence: Map<string, string>;
  lead?: boolean;
}) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item, index) => {
        const references = [
          ...new Set(
            item.evidence_ids.map((id) => evidence.get(id)).filter(Boolean),
          ),
        ];
        return (
          <li key={index} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
            <p
              className={
                lead
                  ? "select-text wrap-break-word whitespace-pre-wrap text-base leading-relaxed"
                  : "select-text wrap-break-word whitespace-pre-wrap text-sm leading-relaxed"
              }
            >
              {item.text}
            </p>
            {references.length > 0 && (
              <p className="font-mono text-xs leading-relaxed text-muted-foreground">
                {references.join(" · ")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function summaryState(meeting: Meeting) {
  if (meeting.state === "recording")
    return [
      "Recording in progress",
      "Vox prepares your summary after the call.",
    ];
  if (
    !meeting.auto_summary ||
    meeting.analysis?.stale ||
    meeting.auto_summary === "unavailable"
  ) {
    return [
      "No summary available",
      "Any saved speech is in the Transcript tab.",
    ];
  }
  if (meeting.auto_summary === "retrying")
    return ["Summary delayed", "Vox will try again automatically."];
  if (meeting.tracks.some((track) => track.segments.length)) {
    return ["Preparing your summary", "The transcript is ready to read."];
  }
  if (meeting.audio_available)
    return [
      "Waiting for the transcript",
      "Vox generates your summary when transcription is complete.",
    ];
  return [
    "No summary available",
    "Vox needs transcribed speech to prepare a summary.",
  ];
}

export function MeetingSummary({
  meeting,
  timezone,
  myName,
}: {
  meeting: Meeting;
  timezone: string;
  myName: string;
}) {
  const content =
    !meeting.analysis?.stale && meeting.analysis?.response.analysis;
  if (!content) {
    const [title, description] = summaryState(meeting);
    return (
      <div role="status" className="rounded-lg border border-border bg-surface">
        <WorkspaceState
          artwork={
            <IconTile>
              <FileText />
            </IconTile>
          }
          title={title}
          description={description}
        />
      </div>
    );
  }

  const evidence = new Map(
    meeting.tracks.flatMap((track) =>
      track.segments.map(
        (segment) =>
          [
            segment.id,
            `${track.source === "mic" ? myName : "Other participants"} · ${formatTranscriptTime(segment.start_ms)}`,
          ] as const,
      ),
    ),
  );
  const takeaway: CitedText[] = [];
  const personal = new Map<string, CitedText[]>(
    sections.map((section) => [section, []]),
  );
  for (const item of content.overview) {
    const heading = sections.find((section) =>
      item.text.startsWith(`[${section}] `),
    );
    if (heading) {
      personal
        .get(heading)!
        .push({ ...item, text: item.text.slice(heading.length + 3) });
    } else {
      takeaway.push(item);
    }
  }
  for (const action of content.actions) {
    if (action.owner !== "me") continue;
    const due = action.due_at
      ? `Due ${new Date(action.due_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: timezone })}`
      : "";
    personal.get("What you own")!.push({
      text: [action.title, action.notes, due].filter(Boolean).join("\n"),
      evidence_ids: action.evidence_ids,
    });
  }

  const followUps = personal.get("What you own")!;
  const blocks = [
    ...sections
      .slice(1)
      .map((section) => [section, personal.get(section)!] as const),
    ["Decisions that affect you", content.decisions] as const,
    ["What’s still open", content.open_questions] as const,
  ];
  return (
    <div className="space-y-5">
      {takeaway.length > 0 && (
        <Card className="bg-surface px-1 py-5">
          <CardHeader>
            <CardTitle>The takeaway</CardTitle>
          </CardHeader>
          <CardContent>
            <SummaryList items={takeaway} evidence={evidence} lead />
          </CardContent>
        </Card>
      )}
      {followUps.length > 0 && (
        <Card className="px-1">
          <CardHeader>
            <CardTitle>What you own</CardTitle>
          </CardHeader>
          <CardContent>
            <SummaryList items={followUps} evidence={evidence} />
          </CardContent>
        </Card>
      )}
      {blocks.map(
        ([title, items]) =>
          items.length > 0 && (
            <section
              key={title}
              className="space-y-2.5 border-t border-border px-1 pt-4"
            >
              <h3 className="text-sm font-semibold">{title}</h3>
              <SummaryList items={items} evidence={evidence} />
            </section>
          ),
      )}
      {!takeaway.length &&
        !followUps.length &&
        blocks.every(([, items]) => !items.length) && (
          <WorkspaceState
            title="No personal takeaways found"
            description="Open the transcript to review the discussion."
          />
        )}
    </div>
  );
}
