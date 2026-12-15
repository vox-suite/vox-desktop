import {
  ArrowUpRight,
  FileText,
  CircleCheck,
  CircleHelp,
  CircleAlert,
} from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { WorkspaceState } from "@/components/ui/workspace-state";
import type {
  Meeting,
  MeetingDebrief,
  DetailedRecap,
  SummarySentence,
  ReactionType,
} from "@/features/meetings/types";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

import type { EvidenceTurn } from "@/features/meetings/recap";

const reactionLabels: Record<ReactionType, string> = {
  agreed: "Agreed",
  agreed_with_conditions: "Agreed with conditions",
  disagreed: "Disagreed",
  raised_concern: "Raised a concern",
  asked_for_clarification: "Asked for clarification",
  defended_own_position: "Defended their position",
  defended: "Defended your point",
  built_on: "Built on your point",
  acknowledged: "Acknowledged",
  deferred: "Deferred",
  redirected: "Redirected the discussion",
};

function summaryState(meeting: Meeting) {
  if (meeting.state === "recording")
    return [
      "Recording in progress",
      meeting.auto_summary
        ? "Vox prepares your recap after transcription."
        : "Open the transcript after transcribing the recording.",
    ];
  if (meeting.auto_summary === "unavailable")
    return [
      "Recap couldn’t be generated",
      "Any saved speech is in the Transcript tab.",
    ];
  if (!meeting.auto_summary || meeting.analysis?.stale)
    return ["No recap available", "Any saved speech is in the Transcript tab."];
  if (meeting.auto_summary === "retrying")
    return ["Recap delayed", "Vox will try again automatically."];
  if (meeting.tracks.some((track) => track.segments.length))
    return ["Preparing your recap", "The transcript is ready to read."];
  if (meeting.audio_available)
    return [
      "Waiting for the transcript",
      "Vox prepares your recap after transcription.",
    ];
  return [
    "No recap available",
    "Vox needs transcribed speech to prepare a recap.",
  ];
}

export function MeetingSummary({ meeting }: { meeting: Meeting }) {
  const analysis = meeting.analysis?.stale ? null : meeting.analysis;
  if (!analysis) {
    const [title, description] = summaryState(meeting);
    return (
      <div role="status">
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
  const content = analysis.response.analysis;
  const debrief = analysis.debrief ?? null;
  const legacySection = (prefix: string) =>
    content.overview
      .filter((item) => item.text.startsWith(prefix))
      .map((item) => ({ ...item, text: item.text.slice(prefix.length) }));
  const takeaways = content.overview.filter(
    (item) =>
      !/^\[(What you own|How you contributed|How people responded|Try next time)\] /.test(
        item.text,
      ),
  );
  const blocks =
    debrief?.schema_version === 3
      ? []
      : [
          ...(debrief
            ? []
            : [
                { key: "takeaway", title: "What changed", items: takeaways },
                {
                  key: "reactions",
                  title: "How people responded",
                  items: legacySection("[How people responded] "),
                },
                {
                  key: "tips",
                  title: "Tips for next time",
                  items: legacySection("[Try next time] "),
                },
              ]),
          {
            key: "decisions",
            title: "Decisions",
            items: content.decisions,
          },
          {
            key: "questions",
            title: "Open questions",
            items: content.open_questions,
          },
        ].filter(({ items }) => items.length > 0);
  return (
    <div className="meeting-recap">
      {debrief && <StructuredDebrief debrief={debrief} />}
      {blocks.map(({ key, title, items }) => (
        <section key={key} className="meeting-recap-section" data-section={key}>
          <h3 className="meeting-recap-heading">{title}</h3>
          <ul
            className={
              key === "questions"
                ? "meeting-recap-items meeting-recap-questions"
                : "meeting-recap-items"
            }
          >
            {items.map((item, index) => (
              <li key={index}>
                <p className="meeting-recap-text select-text whitespace-pre-wrap wrap-anywhere">
                  {item.text}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!debrief && !blocks.length && (
        <WorkspaceState
          title="No takeaways found"
          description="Open the transcript to review the discussion."
        />
      )}
    </div>
  );
}

const annotations = {
  decision: { label: "Decision", color: "text-success", Icon: CircleCheck },
  question: { label: "Open question", color: "text-info", Icon: CircleHelp },
  blocker: { label: "Blocker", color: "text-warning", Icon: CircleAlert },
};

function Narrative({ recap }: { recap: DetailedRecap }) {
  const paragraphs: SummarySentence[][] = [];
  for (const sentence of recap.summary) {
    if (sentence.paragraph || !paragraphs.length) paragraphs.push([]);
    paragraphs[paragraphs.length - 1].push(sentence);
  }
  return (
    <>
      <section className="meeting-recap-section" data-section="narrative">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="meeting-recap-heading">Summary</h3>
          <div className="flex flex-wrap gap-3 text-xs">
            {Object.entries(annotations)
              .filter(([kind]) => recap.summary.some((s) => s.kind === kind))
              .map(([key, a]) => (
                <span key={key} className={a.color}>
                  <a.Icon
                    className="inline-block size-3 align-[-0.1em]"
                    aria-hidden
                  />{" "}
                  {a.label}
                </span>
              ))}
          </div>
        </div>
        <div className="space-y-3 select-text">
          {paragraphs.map((paragraph, i) => (
            <p key={i} className="meeting-recap-text wrap-anywhere">
              {paragraph.map((item, j) => {
                const a =
                  item.kind === "context" ? null : annotations[item.kind];
                return (
                  <span key={j} data-kind={item.kind} className={a?.color}>
                    {j > 0 ? " " : null}
                    {a && (
                      <>
                        <span className="sr-only">{a.label}. </span>
                        <a.Icon
                          className="mr-1 inline-block size-3.5 align-[-0.12em]"
                          aria-hidden
                        />
                      </>
                    )}
                    {item.text}
                  </span>
                );
              })}
            </p>
          ))}
        </div>
      </section>
      <section className="meeting-recap-section" data-section="performance">
        <h3 className="meeting-recap-heading">How did I perform?</h3>
        {!recap.performance.length && (
          <p className="meeting-recap-note">
            There wasn’t enough clearly attributed speech to assess your
            contribution.
          </p>
        )}
        <ul className="meeting-recap-items">
          {recap.performance.map((item, i) => (
            <li key={i} className="meeting-debrief-item">
              <h4>
                {item.kind === "strength"
                  ? "What worked"
                  : "Missed opportunity"}
              </h4>
              <p className="meeting-recap-text select-text wrap-anywhere">
                {item.text}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function StructuredDebrief({ debrief }: { debrief: MeetingDebrief }) {
  const summary = debrief.schema_version === 2 ? debrief.brief_summary : null;
  return (
    <>
      {debrief.schema_version === 3 ? (
        <Narrative recap={debrief} />
      ) : (
        <section className="meeting-recap-section" data-section="takeaway">
          <h3 className="meeting-recap-heading">Brief summary</h3>
          {summary ? (
            <p className="meeting-recap-items meeting-recap-text select-text wrap-anywhere">
              {summary.text}
            </p>
          ) : (
            <p className="meeting-recap-note">
              The transcript has too little detail for a summary.
            </p>
          )}
        </section>
      )}
      <section className="meeting-recap-section" data-section="reactions">
        <h3 className="meeting-recap-heading">How people responded</h3>
        {debrief.reaction_coverage !== "supported" && (
          <p className="meeting-recap-note">
            {debrief.reaction_coverage === "partial"
              ? "Some replies could be linked to your comments."
              : "The transcript doesn’t provide enough evidence to link replies to your comments."}
          </p>
        )}
        <ul className="meeting-recap-items">
          {debrief.participant_reactions.map((reaction, index) => (
            <li key={index} className="meeting-debrief-item">
              <h4>{reactionLabels[reaction.reaction_type]}</h4>
              <dl className="meeting-reaction-turns">
                <dt>You</dt>
                <dd>
                  <p className="meeting-recap-text select-text wrap-anywhere">
                    {reaction.your_contribution}
                  </p>
                </dd>
                <dt>Reply</dt>
                <dd>
                  <p className="meeting-recap-text select-text wrap-anywhere">
                    {reaction.participant_response}
                  </p>
                </dd>
                {reaction.observed_outcome && (
                  <>
                    <dt>Outcome</dt>
                    <dd>
                      <p className="meeting-recap-text select-text wrap-anywhere">
                        {reaction.observed_outcome.text}
                      </p>
                    </dd>
                  </>
                )}
              </dl>
            </li>
          ))}
        </ul>
      </section>
      <section className="meeting-recap-section" data-section="tips">
        <h3 className="meeting-recap-heading">Tips for next time</h3>
        {!debrief.improvement_tips.length && (
          <p className="meeting-recap-note">
            No specific tips were supported by the transcript.
          </p>
        )}
        <ul className="meeting-recap-items">
          {debrief.improvement_tips.map((tip, index) => (
            <li key={index} className="meeting-debrief-item">
              <h4 className="select-text wrap-anywhere">{tip.suggestion}</h4>
              <p className="meeting-recap-text select-text wrap-anywhere">
                {tip.why_it_may_help}
              </p>
              {tip.example_wording && (
                <p className="meeting-tip-example meeting-recap-text select-text wrap-anywhere">
                  <span>Try saying </span>
                  <q>{tip.example_wording}</q>
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function MeetingEvidence({
  evidence,
  ids,
  onEvidence,
}: {
  evidence: ReadonlyMap<string, EvidenceTurn>;
  ids: string[];
  onEvidence: (turn: EvidenceTurn, opener: HTMLButtonElement) => void;
}) {
  return (
    <span className="inline-flex shrink-0 flex-wrap gap-x-2">
      {[...new Set(ids)].map((id) => {
        const turn = evidence.get(id);
        if (!turn) return null;
        const time = formatTranscriptTime(turn.start_ms);
        return (
          <button
            type="button"
            key={id}
            onClick={(event) => onEvidence(turn, event.currentTarget)}
            aria-label={`Transcript evidence at ${time}`}
            className="meeting-citation"
          >
            {time}
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        );
      })}
    </span>
  );
}
