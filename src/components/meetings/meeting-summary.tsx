import { ArrowUpRight, FileText } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { WorkspaceState } from "@/components/ui/workspace-state";
import type {
  Meeting,
  MeetingDebrief,
  ReactionType,
} from "@/features/meetings/types";
import { formatTranscriptTime } from "@/features/meetings/transcript-time";

import type { EvidenceTurn } from "@/features/meetings/recap";
type EvidenceProps = {
  evidence: ReadonlyMap<string, EvidenceTurn>;
  onEvidence: (turn: EvidenceTurn, opener: HTMLButtonElement) => void;
};

const reactionLabels: Record<ReactionType, string> = {
  agreed: "Agreed",
  agreed_with_conditions: "Agreed with conditions",
  disagreed: "Disagreed",
  raised_concern: "Raised a concern",
  asked_for_clarification: "Asked for clarification",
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

export function MeetingSummary({
  meeting,
  evidence,
  onEvidence,
}: {
  meeting: Meeting;
} & EvidenceProps) {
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
  const debrief =
    analysis.debrief?.schema_version === 2 ? analysis.debrief : null;
  const evidenceProps = { evidence, onEvidence };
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
  const blocks = [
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
      {debrief && <StructuredDebrief debrief={debrief} {...evidenceProps} />}
      {blocks.map(({ key, title, items }) => (
        <section key={key} className="meeting-recap-section" data-section={key}>
          <h3 className="meeting-recap-heading">{title}</h3>
          <ul className="meeting-recap-items">
            {items.map((item, index) => (
              <li key={index}>
                <p className="meeting-recap-text select-text whitespace-pre-wrap wrap-anywhere">
                  {item.text}
                </p>
                <MeetingEvidence
                  evidence={evidence}
                  ids={item.evidence_ids}
                  onEvidence={onEvidence}
                />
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

function StructuredDebrief({
  debrief,
  ...evidenceProps
}: { debrief: MeetingDebrief } & EvidenceProps) {
  const summary = debrief.brief_summary;
  return (
    <>
      <section className="meeting-recap-section" data-section="takeaway">
        <h3 className="meeting-recap-heading">Brief summary</h3>
        {summary ? (
          <div className="meeting-recap-items">
            <p className="meeting-recap-text select-text wrap-anywhere">
              {summary.text}
            </p>
            <MeetingEvidence ids={summary.evidence_ids} {...evidenceProps} />
          </div>
        ) : (
          <p className="meeting-recap-note">
            The transcript has too little detail for a summary.
          </p>
        )}
      </section>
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
                  <MeetingEvidence
                    ids={[reaction.your_turn_id]}
                    {...evidenceProps}
                  />
                </dd>
                <dt>Reply</dt>
                <dd>
                  <p className="meeting-recap-text select-text wrap-anywhere">
                    {reaction.participant_response}
                  </p>
                  <MeetingEvidence
                    ids={reaction.response_turn_ids}
                    {...evidenceProps}
                  />
                </dd>
                {reaction.observed_outcome && (
                  <>
                    <dt>Outcome</dt>
                    <dd>
                      <p className="meeting-recap-text select-text wrap-anywhere">
                        {reaction.observed_outcome.text}
                      </p>
                      <MeetingEvidence
                        ids={reaction.observed_outcome.evidence_ids}
                        {...evidenceProps}
                      />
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
              <MeetingEvidence
                ids={[tip.your_turn_id, ...tip.related_turn_ids]}
                {...evidenceProps}
              />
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
