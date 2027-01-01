export type MeetingState =
  | "prepared"
  | "recording"
  | "interrupted"
  | "captured"
  | "partial"
  | "failed"
  | "transcript_ready";
export type MeetingSource = "mic" | "system";
export type AutoRecordingSource = "zoom" | "slack" | "browser";
export type MeetingSummary = {
  id: string;
  title: string;
  state: MeetingState;
  revision: number;
  created_ms: number;
  updated_ms: number;
  duration_ms?: number;
  has_transcript: boolean;
  has_recap?: boolean;
  processing?:
    | "transcribing"
    | "retrying_transcription"
    | "queued_transcription"
    | "saving"
    | "failed"
    | "awaiting_transcription"
    | "preparing_recap";
  cloud_transcription?: boolean;
  transcription_retry_ms?: number | null;
};
export type TranscriptSegment = {
  speaker?: string | null;
  id: string;
  start_ms: number;
  end_ms: number;
  text: string;
};
export type Meeting = Omit<MeetingSummary, "has_transcript"> & {
  notes: string;
  analysis: AttachedAnalysis | null;
  auto_summary?: "pending" | "retrying" | "unavailable" | null;
  action_reviews: ActionReview[];
  mic_frames: number;
  system_frames: number;
  audio_available: boolean;
  audio_cleanup_pending: boolean;
  cross_source_alignment_verified: boolean;
  tracks: { source: MeetingSource; segments: TranscriptSegment[] }[];
};
export type MeetingView = "summary" | "transcript";

export type RecapReady = { accountId: string; id: string; title: string };

export type SpeakerRename = {
  source: MeetingSource;
  previous: string;
  name: string;
  revision: number;
};

export interface MeetingsPort {
  renameSpeaker?(
    accountId: string,
    id: string,
    speaker: SpeakerRename,
  ): Promise<void>;
  onRecapReady?(onReady: (recap: RecapReady) => void): Promise<() => void>;
  onChanged?(onChange: (id: string) => void): Promise<() => void>;
  ask?(id: string, view: MeetingView, question: string): Promise<string>;
  recording?: MeetingRecordingPort;
  speechTools?: SpeechToolsPort;
  autoRecording?: {
    get(): Promise<{
      supported: boolean;
      enabled: boolean;
      sources: AutoRecordingSource[];
      skip_next: boolean;
    }>;
    set(enabled: boolean, sources?: AutoRecordingSource[]): Promise<void>;
    setupAdapter?(adapter: "meet" | "slack"): Promise<void>;
    skipNext?(skipNext: boolean): Promise<void>;
    onSkipConsumed?(onConsumed: () => void): Promise<() => void>;
  };
  list(
    offset: number,
    limit: number,
    search?: string,
  ): Promise<MeetingSummary[]>;
  rename?(accountId: string, id: string, title: string): Promise<void>;
  pending?(): Promise<MeetingSummary[]>;
  get(id: string): Promise<Meeting>;
  exportText(id: string): Promise<boolean>;
}

export type RecordingStatus = {
  id: string | null;
  phase:
    | ""
    | "recording"
    | "stopping"
    | "captured"
    | "transcribing"
    | "ready"
    | "failed";
  started_ms: number;
  error: string | null;
  mic_frames: number;
  system_frames: number;
  mic_gate?: "open" | "muted" | "unknown" | null;
  mic_signal?: boolean | null;
  system_signal?: boolean | null;
  cloud_transcription?: boolean;
};
export interface MeetingRecordingPort {
  modelStatus(): Promise<SpeechModelStatus>;
  installModel(): Promise<void>;
  cancelModel(): Promise<void>;
  start(title: string, cloudTranscription?: boolean): Promise<Meeting>;
  stop(): Promise<void>;
  status(): Promise<RecordingStatus>;
  modelReady(): Promise<boolean>;
  chooseModel(): Promise<boolean>;
  transcribe(id: string): Promise<void>;
}

export type SpeechModelStatus = {
  phase:
    | "uninitialized"
    | "checking"
    | "missing"
    | "downloading"
    | "verifying"
    | "cancelling"
    | "cancelled"
    | "failed"
    | "ready";
  downloaded_bytes: number;
  total_bytes: number;
  ready: boolean;
  voice_ready?: boolean;
  engine: "bundled" | "custom" | null;
  error: string | null;
};

export type CitedText = { text: string; evidence_ids: string[] };
export type ReactionType =
  | "agreed"
  | "agreed_with_conditions"
  | "disagreed"
  | "raised_concern"
  | "asked_for_clarification"
  | "defended_own_position"
  | "defended"
  | "built_on"
  | "acknowledged"
  | "deferred"
  | "redirected";
export type SummarySentence = CitedText & {
  kind: "context" | "decision" | "question" | "blocker";
  paragraph: boolean;
};
export type DetailedRecap = {
  schema_version: 3;
  summary: SummarySentence[];
  performance: (CitedText & { kind: "strength" | "missed_opportunity" })[];
  personal_turn_ids: string[];
};
export type MeetingDebrief = (
  { schema_version: 2; brief_summary: CitedText | null } | DetailedRecap
) & {
  reaction_coverage: "supported" | "partial" | "insufficient_evidence";
  participant_reactions: {
    your_contribution: string;
    your_turn_id: string;
    participant_response: string;
    response_turn_ids: string[];
    reaction_type: ReactionType;
    observed_outcome: CitedText | null;
  }[];
  improvement_tips: {
    focus:
      | "clarity"
      | "conciseness"
      | "framing"
      | "evidence"
      | "listening"
      | "handling_pushback"
      | "decision_alignment"
      | "follow_through";
    your_turn_id: string;
    related_turn_ids: string[];
    suggestion: string;
    example_wording: string | null;
    why_it_may_help: string;
  }[];
};
export type ActionCandidate = {
  title: string;
  notes: string;
  owner: "me" | "other" | "unknown";
  due_at: string | null;
  evidence_ids: string[];
  evidence_quote: string;
};
export type AttachedAnalysis = {
  input_hash: string;
  transcript_hash: string;
  created_ms: number;
  stale: boolean;
  action_keys: string[];
  my_names: string[];
  debrief?: MeetingDebrief;
  response: {
    model: string;
    prompt_revision: number;
    analysis: {
      overview: CitedText[];
      decisions: CitedText[];
      open_questions: CitedText[];
      actions: ActionCandidate[];
    };
  };
};
export type ActionReview = {
  key: string;
  state: "pending" | "saved" | "dismissed";
  span_id: string | null;
  approved_task: { title: string; notes: string; due_at: string | null } | null;
};

export type VoiceProfile = { id: string; name: string; consent_ms: number };
export type VoiceAction =
  | { kind: "list" }
  | { kind: "forget"; id: string }
  | { kind: "enroll"; name: string; audio: string; consent: boolean };
export type Measurement = { text: string; elapsed_ms: number };
export type Comparison = {
  seconds: number;
  whisper: Measurement;
  gemini: Measurement | null;
};
export interface SpeechToolsPort {
  profiles(accountId: string, operation: VoiceAction): Promise<VoiceProfile[]>;
  compare(
    accountId: string,
    audio: string,
    consent: boolean,
    runId: string,
  ): Promise<Comparison>;
  cancel(runId: string): Promise<void>;
}
