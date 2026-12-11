# Vox Meetings files and agent access

## Recommendation

Build on the native Meetings feature already in Vox Desktop. Start with bot-free Apple Silicon macOS capture, a visible recording indicator, on-device transcription of separate microphone and system tracks, and one durable Markdown file per meeting. Put the permissions in a **Meetings** node on the Connections canvas. Use the existing Adam identity in Desktop chat when the user explicitly includes a meeting and the contract permits the requested data.

## References and current baseline

- [Anarlog, formerly Hyprnote](https://github.com/fastrepl/anarlog) is the open-source Granola-style reference for local-first meeting notes and a Markdown-file workflow. [Humla](https://github.com/michaelwilhelmsen/humla) is a reference for separate audio tracks and cited answers in a Tauri/Rust application. Use these projects as design references.
- Vox already has native recording, checkpointed WAV files, crash recovery, local whisper.cpp transcription, an account-scoped SQLite library, and manual text export. It has summary and evidence validation in the legacy Core path. The Desktop summary caller still sends a legacy Vox token to `/v1/meetings/analyze`, a route absent from the Supabase-auth Oracle Core. Use the current Desktop and Oracle Core as the release baseline. [Recorder](../../crates/meeting-recorder/README.md) · [Store](../../crates/meeting-store/README.md) · [Summary behavior](../meeting-analysis.md)
- Core's ModuleSpec and saved contract already model scoped data access and check agent permission at discovery and invocation. Model those same boundaries for Meetings with a native source adapter. [Vox module architecture](/Users/rahul/.codex/worktrees/phone-conversation/vox-core/docs/module-architecture.md)

## User flow and file format

From **Meetings → Record**, the user starts capture manually and can write notes while recording. On stop, Vox saves the meeting file and shows transcription progress. The file is updated after each durable transition. After transcription, the user can generate a summary, export the file, or ask Adam about that meeting when permitted. Keep the active recording visible across screens and retain the existing audio lease shared with Talk to Vox.

Use an app-managed, per-account file such as `meetings/<meeting-id>.md`. Use a stable ID rather than a title in the path. Store a versioned header with title, creation time, timezone, capture state, and revision. Keep user notes, a generated summary, and time-stamped transcript sections distinct. Cite segment IDs in summaries. Preserve capture source labels until speaker identification and cross-track clock alignment are validated.

Keep SQLite as the fast index, revision store, and recovery journal. Use atomic file replacement and durable export-pending state so a crash after a SQLite commit can regenerate the file. Create the file even if capture or transcription fails. Reconcile existing meetings lazily or in a resumable backfill. Expose a deliberate export action for a portable copy. Raw audio remains a temporary per-source working file until transcription and the Markdown write succeed. Offer a separate explicit retention option later if the user wants recordings as well as notes.

## Meetings node

| Contract | Default | Data Adam can receive |
| --- | --- | --- |
| Read meeting summaries | Off | The selected meeting's saved summary and citations. A stale summary is unavailable until regenerated. |
| Read meeting transcript | Off | Bounded, timestamped excerpts from the selected meeting. |

Keep handwritten notes, raw audio, capture, deletion, and task approval outside these grants. Summary generation is a separate user-initiated action. When using cloud summarization, show that this sends transcript text to the configured model.

Core exposes the contract and effective grants in the Connections catalog. The native adapter resolves local meetings by authenticated account and meeting ID. For the first release, the user selects a meeting in Desktop and native code builds only the permitted projection. Core checks the saved grant before accepting meeting context and again before supplying it to Adam. Requests carry a bounded projection, scope, and revision; Core has no mechanism to browse Desktop directories. Turn off a grant to stop future access, drop cached projections and exclude the data from subsequent prompts. Prior chat replies remain in their existing conversation history. Data returned before revocation cannot be recalled from a completed model request.

## Implementation sequence

1. **Qualify capture on the current build.** Exercise the existing recorder on packaged Apple Silicon macOS with microphone and system audio, app switching, the shared audio lease, and intentional stop. Make denied permission, an absent system track, disk-full errors, and interrupted capture visible. Manual Start and Stop ship first.
2. **Persist and export meeting files.** Add a versioned renderer, atomic writer, pending-write recovery, and per-account backfill using current revisions and deletion tombstones. Add Open and Export to the Meetings page. A delayed render must never overwrite a newer file or recreate a deleted meeting.
3. **Restore summary generation on Oracle Core.** Adapt the existing bounded, citation-validated text analysis to Supabase auth, preserving evidence validation and keeping summaries local. Keep explicit generation and separate task approval. Run the deployed and packaged client together before release.
4. **Add capability-scoped Adam access.** Register the Meetings node and two read capabilities. Wire an explicit meeting selection into Desktop chat. Enforce the selected account, requested grant, current revision, and projection limits before any model call. Treat transcript text as data. Ship Desktop chat access first. Desktop voice and phone can use the same policy in a later release after a trusted handoff for local or synced files is designed.
5. **Verify permissions and recovery.** Test every combination of grants, revocation between selection and dispatch, wrong account, arbitrary file path rejection, stale summaries, and failed or interrupted writes. Test a packaged build in a real call app with two audio tracks, then ask Adam about a permitted meeting and verify a timestamped citation.

## First-release acceptance

A user can record one test meeting, restart Vox, reopen the meeting and its Markdown file, generate a summary, and explicitly grant Adam summary or transcript access. With both grants off, no meeting content reaches Adam. With summary-only access, transcript excerpts stay out of the model request. Failed processing preserves recoverable data. Existing meetings and user notes remain readable.

The proposed first release is Desktop-local. Cross-device sync, phone access to notes, automatic capture, speaker diarization, permanent audio retention, and fully offline summaries are later decisions.
