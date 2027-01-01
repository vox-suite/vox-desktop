import type {
  Meeting,
  MeetingDebrief,
  MeetingSummary,
  MeetingsPort,
  RecapReady,
} from "@/features/meetings/types";
const stamp = Date.parse("2026-10-28T16:00:00Z");
const base = (id: string, title: string, index: number): Meeting => ({
  id,
  title,
  state: "transcript_ready",
  revision: 1,
  analysis: null,
  action_reviews: [],
  notes:
    index === 0
      ? "Keep the first release focused on reliable local recording."
      : "",
  created_ms: stamp - index * 86400000,
  updated_ms: stamp,
  mic_frames: 240000,
  system_frames: 240000,
  audio_available: true,
  audio_cleanup_pending: false,
  cross_source_alignment_verified: false,
  tracks: [
    {
      source: "mic",
      segments: [
        {
          id: `${id}:mic:0`,
          start_ms: 0,
          end_ms: 5000,
          text: "Let’s keep the first release focused. We need local recording and notes that survive restarting the app.",
        },
        {
          id: `${id}:mic:1`,
          start_ms: 12000,
          end_ms: 17000,
          text: "I’ll bring a short proposal to our next planning session.",
        },
      ],
    },
    {
      source: "system",
      segments: [
        {
          id: `${id}:system:0`,
          start_ms: 3000,
          end_ms: 9000,
          speaker: "Priya",
          text: "Agreed. We should test a quiet room, headphones, and switching the output device during a call.",
        },
      ],
    },
  ],
});
const records = new Map(
  Array.from({ length: 22 }, (_, index) => {
    const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    const m = base(
      id,
      index === 0
        ? "Product planning"
        : index === 1
          ? "Design review"
          : `Planning notes ${index + 1}`,
      index,
    );
    if (index === 1) m.state = "interrupted";
    return [id, m];
  }),
);
const summaryListeners = new Set<(id: string) => void>();
const readyListeners = new Set<(recap: RecapReady) => void>();
const pendingCaptures = new Map<string, Meeting>();

export const meetingFixture = {
  draft: (id: string, text: string) => {
    const meeting = get(id);
    meeting.tracks = [
      {
        source: "system",
        segments: [
          { id: id + ":system:draft:0", start_ms: 0, end_ms: 1200, text },
        ],
      },
    ];
    for (const listener of summaryListeners) listener(id);
  },
  captureEnded: () => {
    const id = crypto.randomUUID();
    const m = base(id, "Slack huddle", -1);
    m.state = "captured";
    m.tracks = [];
    pendingCaptures.set(id, m);
    for (const listener of summaryListeners) listener(id);
    return id;
  },
  finishCapture: async (id: string) => {
    const pending = pendingCaptures.get(id)!;
    const m = base(id, pending.title, -1);
    m.revision = pending.revision + 1;
    records.set(id, m);
    pendingCaptures.delete(id);
    await fixtureAnalysis(id, ["Alex Morgan"]);
    for (const listener of summaryListeners) listener(id);
    for (const listener of readyListeners)
      listener({ accountId: "fixture-user", id, title: m.title });
  },
  finishSummary: async (id: string, debrief?: MeetingDebrief) => {
    await fixtureAnalysis(id, ["Alex Morgan"]);
    const analysis = records.get(id)?.analysis;
    if (analysis && debrief) {
      analysis.debrief = debrief;
      analysis.response.prompt_revision = debrief.schema_version;
    }
    for (const listener of summaryListeners) listener(id);
  },
  records,
  failSave: false,
  failAnalysis: false,
  omitActions: false,
  suggestedDeadline: false,
  failPromotion: false,
  analysisCalls: 0,
  promotionCalls: 0,
  failGetId: "",
  conflictNextSave: false,
  failList: false,
  failImport: false,
  saveCount: 0,
  exports: [] as string[],
};
const summary = (m: Meeting): MeetingSummary => ({
  id: m.id,
  title: m.title,
  state: m.state,
  revision: m.revision,
  created_ms: m.created_ms,
  updated_ms: m.updated_ms,
  duration_ms: Math.ceil(Math.max(m.mic_frames, m.system_frames) / 16),
  has_transcript: m.tracks.length > 0,
  has_recap: !!m.analysis && !m.analysis.stale,
});
const get = (id: string) => {
  const m = pendingCaptures.get(id) ?? records.get(id);
  if (!m) throw Error("Meeting not found");
  return m;
};
const fixtureAnalysis = async (id: string, names: string[]) => {
  meetingFixture.analysisCalls++;
  if (meetingFixture.failAnalysis)
    throw Error("Cloud text analysis unavailable; transcript kept");
  const m = records.get(id)!;
  const first = m.tracks.flatMap((t) => t.segments)[0],
    action = m.tracks.flatMap((t) => t.segments)[1] ?? first;
  m.analysis = {
    input_hash: "fixture",
    transcript_hash: "fixture",
    created_ms: stamp,
    stale: false,
    action_keys: ["a".repeat(64)],
    my_names: names,
    response: {
      model: "fixture",
      prompt_revision: 1,
      analysis: {
        overview: [
          {
            text: "The team agreed to focus on reliable local recording and durable notes.",
            evidence_ids: [first.id],
          },
          {
            text: "[How you contributed] You offered a short proposal to move the discussion forward.",
            evidence_ids: [action.id],
          },
          {
            text: "[How people responded] A participant agreed and suggested testing the capture.",
            evidence_ids: [
              first.id,
              m.tracks.find((track) => track.source === "system")?.segments[0]
                ?.id ?? action.id,
            ],
          },
          {
            text: "[What you own] Bring a short proposal because you volunteered to bring it to the next planning session.",
            evidence_ids: [action.id],
          },
          {
            text: "[Try next time] Offer a concrete date when you propose a follow-up.",
            evidence_ids: [action.id],
          },
        ],
        decisions: [],
        open_questions: [
          {
            text: "Who will run the recording tests?",
            evidence_ids: [first.id],
          },
          {
            text: "When will the group review the proposal?",
            evidence_ids: [action.id],
          },
        ],
        actions: [
          {
            title: "Bring a short proposal",
            notes: "Prepare for the next planning session.",
            owner: "unknown",
            due_at: meetingFixture.suggestedDeadline
              ? "2026-11-01T12:00:00Z"
              : null,
            evidence_ids: [action.id],
            evidence_quote: action.text,
          },
        ],
      },
    },
  };
  if (meetingFixture.omitActions) {
    m.analysis.response.analysis.actions = [];
    m.analysis.action_keys = [];
  }
  m.revision++;
  return structuredClone(m);
};
const createFixtureMeeting = async (title: string) => {
  const m = base(crypto.randomUUID(), title, -1);
  m.state = "prepared";
  m.revision = 0;
  m.notes = "";
  m.tracks = [];
  m.mic_frames = 0;
  m.system_frames = 0;
  records.set(m.id, m);
  return structuredClone(m);
};

const voiceFixtures = new Map<
  string,
  import("@/features/meetings/types").VoiceProfile[]
>();
export const meetingFixturePort: MeetingsPort = {
  speechTools: {
    async profiles(accountId, action) {
      let voices = voiceFixtures.get(accountId) ?? [];
      if (action.kind === "forget")
        voices = voices.filter((v) => v.id !== action.id);
      if (action.kind === "enroll" && action.consent)
        voices = [
          ...voices,
          {
            name: action.name,
            id: crypto.randomUUID(),
            consent_ms: Date.now(),
          },
        ];
      voiceFixtures.set(accountId, voices);
      return voices;
    },
    cancel: async () => {},
    async compare(_accountId, _audio, consent) {
      if (!consent) throw Error("Missing permission");
      return {
        seconds: 10,
        whisper: { text: "The next step is to review.", elapsed_ms: 1640 },
        gemini: { text: "The next step is review.", elapsed_ms: 480 },
      };
    },
  },
  onRecapReady: async (listener) => {
    readyListeners.add(listener);
    return () => {
      readyListeners.delete(listener);
    };
  },
  onChanged: async (onChange) => {
    summaryListeners.add(onChange);
    return () => {
      summaryListeners.delete(onChange);
    };
  },
  pending: async () =>
    [...pendingCaptures.values()].map((meeting) => ({
      ...summary(meeting),
      processing: "transcribing" as const,
    })),
  list: async (offset, limit, search) => {
    if (meetingFixture.failList)
      throw Error("Could not open local meeting notes");
    return [...records.values()]
      .filter(
        (meeting) =>
          !search ||
          meeting.title
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase()),
      )
      .sort((a, b) => b.created_ms - a.created_ms)
      .slice(offset, offset + limit)
      .map(summary);
  },
  get: async (id) => {
    if (meetingFixture.failGetId === id)
      throw Error("Could not open this meeting");
    return structuredClone(get(id));
  },
  renameSpeaker: async (_accountId, id, edit) => {
    const meeting = get(id);
    if (meeting.revision !== edit.revision) throw Error("Meeting changed");
    for (const track of meeting.tracks) {
      if (track.source !== edit.source) continue;
      for (const turn of track.segments) {
        if (turn.speaker === edit.previous) turn.speaker = edit.name;
      }
    }
    meeting.revision++;
    for (const listener of summaryListeners) listener(id);
  },
  rename: async (_accountId, id, title) => {
    get(id).title = title;
    for (const listener of summaryListeners) listener(id);
  },
  exportText: async (id) => {
    meetingFixture.exports.push(id);
    return true;
  },
};

let recordingStatus: import("@/features/meetings/types").RecordingStatus = {
  id: null,
  phase: "",
  started_ms: 0,
  error: null,
  mic_frames: 0,
  system_frames: 0,
};
export const recordingFixture = {
  ready: false,
  failStart: false,
  failStop: false,
  modelPhase:
    "missing" as import("@/features/meetings/types").SpeechModelStatus["phase"],
  modelBytes: 0,
  modelError: null as string | null,
  failInstall: false,
  installCalls: 0,
};
meetingFixturePort.recording = {
  status: async () => ({ ...recordingStatus }),
  modelReady: async () => recordingFixture.ready,
  modelStatus: async () => ({
    phase: recordingFixture.ready ? "ready" : recordingFixture.modelPhase,
    ready: recordingFixture.ready,
    downloaded_bytes: recordingFixture.modelBytes,
    total_bytes: 147951465,
    error: recordingFixture.modelError,
    engine: recordingFixture.ready ? "bundled" : null,
  }),
  installModel: async () => {
    recordingFixture.installCalls++;
    if (recordingFixture.failInstall) throw Error("Download connection failed");
    recordingFixture.modelPhase = "downloading";
    recordingFixture.modelBytes = 25000000;
  },
  cancelModel: async () => {
    recordingFixture.modelPhase = "cancelled";
    recordingFixture.modelBytes = 0;
  },
  chooseModel: async () => {
    recordingFixture.ready = true;
    return true;
  },
  start: async (title, cloudTranscription) => {
    if (recordingFixture.failStart) throw Error("Microphone permission denied");
    const m = await createFixtureMeeting(title || "Untitled meeting");
    const saved = records.get(m.id)!;
    saved.state = "recording";
    saved.auto_summary = cloudTranscription ? "pending" : null;
    saved.audio_available = true;
    saved.mic_frames = saved.system_frames = 16000;
    recordingStatus = {
      id: m.id,
      phase: "recording",
      cloud_transcription: cloudTranscription ?? false,
      mic_signal: true,
      system_signal: false,
      started_ms: Date.now(),
      error: null,
      mic_frames: 16000,
      system_frames: 16000,
    };
    for (const listener of summaryListeners) listener(m.id);
    return m;
  },
  stop: async () => {
    if (recordingFixture.failStop)
      throw Error("Stop could not complete; retry");
    if (recordingStatus.id) records.get(recordingStatus.id)!.state = "captured";
    recordingStatus = { ...recordingStatus, phase: "captured" };
  },
  transcribe: async (id) => {
    recordingStatus = { ...recordingStatus, id, phase: "transcribing" };
    setTimeout(() => {
      const m = records.get(id)!;
      m.tracks = [
        {
          source: "mic",
          segments: [
            {
              id: "generated",
              start_ms: 0,
              end_ms: 1000,
              text: "Local speech recognition completed.",
            },
          ],
        },
      ];
      m.revision++;
      m.audio_available = false;
      m.audio_cleanup_pending = false;
      recordingStatus = { ...recordingStatus, phase: "ready" };
    }, 100);
  },
};

if (new URLSearchParams(location.search).has("transcriptionRetry")) {
  const meeting = [...records.values()][0];
  meeting.state = "captured";
  meeting.audio_available = true;
  meeting.auto_summary = "pending";
  recordingStatus = {
    ...recordingStatus,
    id: meeting.id,
    phase: "failed",
    error: "Transcription failed (502 Bad Gateway)",
  };
  const retryAt = Date.now() + 180_000;
  meetingFixturePort.pending = async () =>
    recordingStatus.phase === "failed"
      ? [
          {
            ...summary(meeting),
            processing: "retrying_transcription",
            transcription_retry_ms: retryAt,
            cloud_transcription: true,
          },
        ]
      : [];
}
