# Blueprint

**Product and engineering plan · Desktop first**

## Live tutor

During Talk to Vox, choose **Live tutor** in Blueprint. Ask by speech or type in the sheet. Each new exercise is generated for the request. The same short note is displayed and synthesized for each equation. The desktop selects the step and reports the new selection. The next step waits for both that receipt and playback completion. The next exercise can start generating during the last spoken step.

Interrupt or use **Pause** to keep the current line. Ask a question, then say **Continue** or press the button to move on. Changing the sheet, selecting a different step, leaving Blueprint or ending the call drops queued narration. A lesson generates at most 32 exercise batches before another explicit request. The sheet holds 2,048 entries. Tutor mode can explain a step but cannot access connector tools.

## First implementation

Open **Blueprint** in the workspace. The default is a continuous engineering sheet with printed labels, dimension lines and editable writing. Choose a length from 1 to 2,048 for **Worked integrals** or **Four-stroke engine**. Jump to a line by number or select it to edit, annotate or remove it. The equation editor accepts LaTeX. **Sketch on the sheet** captures pen or pointer strokes. Small connected plans also have a **Flow view**. The Connections agent panel shares the current session draft.

For a live desktop call, open Blueprint and turn on **Voice edits**. While enabled, finalized turns use the active sheet and a window of up to 32 surrounding entries within the voice frame budget. Leaving this view disables targeting. Blueprint mode has no connector tools. Context includes titles, text, math and local links within that window. It excludes raw ink and rendered geometry. Deployment requires compatible Core, Bridge and Desktop builds. A real call remains to be verified.

The implemented protocol uses a dedicated authenticated agent endpoint, a context token that rotates on selection or edit, and typed operations. A sheet request can expand locally into many rows in one operation. Arbitrary custom text and sketches are bounded by the model response budget. See the [performance report](../blueprint-benchmark.md). Session drafts are lost on exit or sign-out. Durable saving, full Timeline and Meetings integration, and explicit edit receipts remain planned. The following sections describe the target design.

Blueprint is a shared way to draw, inspect and revise an answer anywhere in Vox. Start with a spoken request, select something on screen, then keep talking about it. The drawing stays in place while Vox changes the parts you named. A simple question can still get a one-sentence answer.

The first release should prove two complete experiences in a live desktop call. You can build and revise a plan together, and you can explore your actual Timeline by voice or hand. The same framework also renders meeting recaps inline. Saving a canvas is optional.

## A conversation to build against

| What you do | What you see |
| --- | --- |
| From Home, say “Draw a blueprint for launching my podcast.” | A sheet opens beside the call. Research, record and publish appear as proposed stages. Vox speaks the main idea while the drawing takes shape. |
| Click Record and say “Split this into recording and editing.” | The selected stage splits in place. Existing connections follow the new sequence. Research and Publish stay where you put them. |
| Drag Editing below Recording, then say “Add a sound check before recording.” | Vox inserts one step, routes its connectors around your arrangement and keeps the zoom level. |
| Interrupt with “Wait, undo that.” | A pending insertion disappears. If already applied, the last insertion and its connections revert together. Your earlier drag stays. |
| Say “Show me Wednesday afternoon on my timeline.” | Timeline opens as a separate view in the same workbench. The draft stays available under **Back to plan**. |
| Select a meeting and ask “What did we decide here?” | A numbered recap opens alongside the selected event, with permitted references. Back restores the same range and scroll position. |
| Say “Add that decision to my plan as a note.” | Vox shows the destination and the linked note in the plan. The underlying meeting, calendar and tasks are unchanged. |

Use the first five steps to test the voice and Timeline milestones. The last two complete the first release once Meetings is connected. If “that” could refer to two things, Vox asks a short question before editing.

## One canvas across the app

Mount a session coordinator above the tabs in [App](../../src/App.tsx) and host it in [HomeShell](../../src/components/home-shell.tsx). Each feature supplies its permitted content and a way to open a source. The shared framework owns rendering, selection, history and voice targeting.

- **Inline** fits a reply in Ask Vox, a recap or a Home briefing. Expand keeps the same document and selection.
- **Side by side** uses the shared [CanvasWorkbench and inspector](../../src/components/ui/canvas-panel.tsx) alongside the current page. Reuse an existing inspector slot instead of nesting a second workbench.
- **Expanded** gives a plan or a dense timeline the working area. Keep microphone, mute, end-call and active recording controls reachable. Escape returns to the previous view and restores focus.

| Host | First useful interaction | Boundary |
| --- | --- | --- |
| Talk to Vox and typed chat | Create a drawing, select a part and refine it by either input | One visible canvas is the voice target. Show its name by the call controls. |
| Home | Ask for a briefing or start a blank plan | Preserve the map, widget preferences and current route. |
| Timeline | Explore a range, narrow to a source, inspect an event | Preserve the existing feed and matrix as alternate views. |
| Meetings | Expand decisions, questions and blockers into numbered callouts | Open only permitted recaps or transcript passages. |
| Tasks | Sketch a dependency plan from selected tasks | Edits stay in the draft. Changing real tasks uses the Tasks operation. |
| Connections | Explain how selected modules relate | Keep connection settings and access changes in Connections. |

A feature can embed a view without knowing anything about speech. Multiple views of one document share its revisions. Each host keeps its own viewport. An explicit selection or **Use with Vox** chooses the target. Switching pages never silently retargets an in-flight edit. If the target is hidden or closed, pause its voice edits and offer to return. Ending a call leaves the open draft usable by hand.

## What the user can do

### Draw and edit blueprints

Start from a blank sheet, a spoken or typed plan, or selected permitted material. Build the drawing from labeled shapes, groups, milestones, notes and directional connectors. Use the same editing commands for voice, pointer and keyboard.

| Intent | Canvas behavior |
| --- | --- |
| “Draw three stages and put launch at the end.” | Create a proposed plan with stable IDs and a readable arrangement. Label suggestions separately from facts. |
| “Move this below Design.” | Resolve the selected ID, move relative to the named anchor and pin the new position. |
| “Connect research to both prototypes.” | Add two edges with explicit direction. Use a dependency arrow only when the relationship is known or proposed as such. |
| “Split this phase into two.” | Replace one stage and reroute its incoming and outgoing edges in one undoable edit. Ask if the routing is ambiguous. |
| “Show only blockers” or “Zoom out.” | Change the view without changing the document or its undo history. |
| “Remove the last branch.” | Preview the affected nodes and edges if scope is ambiguous or broad. Removing a drawing element never deletes a source. |
| “Undo that” or “Redo.” | Revert or reapply one whole user action, including all affected connectors and positions. |

Provide direct controls to add, rename, drag, resize, group, connect and remove elements. Support pan, zoom, fit, keyboard movement and an accessible outline with equivalent actions. Keep hand-positioned nodes fixed during incremental layout. A deliberate **Rearrange** action can reset positions and is undoable. Never move a node under an active drag. The first drawing tools cover editable vector diagrams and annotated plans. Freehand ink, precision CAD and photorealistic image generation are outside the first release.

### Add math, symbols and emoji

Use the same **Insert** menu in every editable Canvas label, note and callout. Search by name, type or paste a character, or dictate it. Equations can sit inside a sentence or stand alone as movable blocks. On a read-only timeline or recap, attach an annotation without changing the source.

| What you say | What Canvas does |
| --- | --- |
| “Write area equals pi times radius squared.” | Typesets **A = πr²**. Select the equation to edit its source or copy it as LaTeX. |
| “Change the denominator to n minus one.” | Updates the selected fraction and leaves the surrounding explanation intact. If several fractions match, Vox asks which one. |
| “Label the opening 80 millimeters, plus or minus half a millimeter.” | Adds **80 ± 0.5 mm** as a dimension label using your supplied values. |
| “Put a rocket next to Launch.” | Adds 🚀 to the stage label. “Change it to a check mark” replaces only the marker and leaves task status unchanged. |
| “Flag this meeting with a light bulb.” | Anchors 💡 to the selected timeline event as a personal note. |

Include Greek letters, operators and relations (α, Δ, ∑, √, ∞, ≈, ≤), arrows (→, ⇌), engineering marks (Ø, °, ±), units (µm, Ω, m²), currency (₹, €, $), emoji and a curated set of Lucide icons. Support fractions, roots, subscripts, superscripts, integrals and matrices in the equation editor. An arrow in a label is text. Only a connector command creates a diagram edge.

For ambiguous dictation such as “one over x plus one,” preview both **1/(x + 1)** and **(1/x) + 1** and ask before applying. Read the grouping aloud when needed. Let the user select a symbol or expression, replace it by voice and undo the change in one step.

### Explore an interactive timeline

Use one time range and selection model for speech, the diagram, the existing feed and the inspector. “Show my week” opens a day overview. Select Wednesday to zoom to hours, drag a range to isolate the afternoon, then say “Only meetings.” Display the active timezone, filters and a route back to the previous range. “What happened just before this?” uses the selected event ID and the active filter scope.

- Reuse [TimelineView](../../src/components/timeline-view.tsx), [day summaries and paging](../../src/features/timeline/api.ts), the [day store](../../src/features/timeline/day-store.ts) and [event details](../../src/components/timeline-entry-panel.tsx). A shared controller updates selection in both directions. Do not keep a separate copy of event history.
- Generalize [filter resolution](../../src/features/timeline/filters.ts). It currently sets `spendingOnly: true`. Keep existing finance callers explicit and add an all-activity path for Canvas. Resolve relative dates in the workspace timezone with inclusive start and exclusive end. Test daylight-saving transitions and local midnight.
- Render actual timestamps and durations on a time axis. Stack concurrent items by source, cluster dense periods and expand on demand. Keep gaps visible. Do not equate missing activity with free time. Distinguish zero results, partial pages, unavailable sources and loading. Ignore responses for outdated filters.
- Use summaries for broad ranges and fetch the visible interval as the user zooms. Preserve selection by event ID on refresh. If the event disappears or is no longer permitted, clear its detail and tell the user. New events must not displace the area the user is reading.
- Keep records read-only in the visualization. **Add to plan** creates an annotation with a source link. Moving the annotation never reschedules an event. A proposed schedule uses a separate draft layer, visibly distinct from recorded history.

### Recaps and other answers

A recap starts with the takeaway and two or three numbered points. Selecting a point reveals its supporting passage. Reuse [MeetingDiscovery](../../src/components/meetings/meeting-discovery.tsx), [AgentPrompt](../../src/components/setup/agent-prompt.tsx) and their meeting opener. Preserve typed [recap categories](../../../vox-core/src/agent/recap-v3.schema.json) when available. Use neutral highlights for unclassified passages.

Use ordered steps for explanations, aligned values for comparisons with compatible units and a simple list for unrelated facts. Show a specific schematic, such as the exploded speaker from the design study, only when the parts correspond to the subject. Generic diagrams must work without bespoke artwork.

### Visual language

Keep the Vox shell neutral. Inside a Blueprint figure, use a cobalt drafting sheet, warm white linework, a fine grid, registration marks and numbered leaders. Use Space Grotesk for headings, Inter for reading and JetBrains Mono for references. Keep long text off the grid. Use the selected app accent for actions and focus, preserve provider colors and label statuses in words.

Draw new geometry in a short sequence while Vox speaks. Emphasize only the changed region. Skip motion during manipulation, in inactive windows and under reduced motion. Never replay the whole drawing on selection or resize. On narrow panes, use numbered pins with the outline below. A paper treatment, field notes or an atlas theme can reuse the same content and geometry later.

## Shared framework contract

The agent describes what to show or change. Core validates the request and resolves authorized facts. Desktop draws the result with trusted components and applies edits to the active draft. The following names are proposed contracts.

| Layer | Responsibility |
| --- | --- |
| **Canvas document** | Versioned content with a stable canvas ID, revision, title and typed elements. Start with blueprint, timeline and callouts. Each element has a stable ID and origin such as user, proposal or source reference. Display numbers may change. IDs stay stable. |
| **View state** | Per-host selection, viewport, visible time range, filters, source cursor and focus. Track a separate view revision. Zoom and hover never dirty a saved drawing. |
| **Controller** | Resolve targets, validate operations, apply an atomic edit, record its inverse, notify all open views and acknowledge the resulting revision. Use one command path for voice, text, mouse and keyboard. |
| **Renderer registry** | Map each supported kind to a layout, interactive view, accessible outline and allowed operations. UI components calculate geometry from relationships and user placements. |
| **Source adapter** | Map an existing module’s permitted projections into typed references. Recheck access when opening or refreshing a reference. Canvas gets no independent database access. |

Keep the shared schema and fixtures in `vox-shared`, Core validation and agent tools in `vox-core`, voice forwarding in `vox-bridge` and the proposed controller and views under `src/features/canvas` and `src/components/canvas` in Desktop. The protocol can support other clients later without sharing a React renderer.

### Editable notation

Keep plain labels valid. For mixed content, add an optional ordered list of runs with stable IDs and a plain-text fallback. Use Unicode text for ordinary symbols, preserve complete emoji sequences, store icons by allowed name and retain the original LaTeX source for math. Voice edits target a run within its parent element at the captured revision. A change within an equation replaces the validated expression atomically.

Render math locally from a bounded subset of LaTeX. Disable external resources, embedded HTML and custom macro execution. If parsing fails, keep the draft source editable and preserve the last valid rendering. Provide accessible math output, spoken names for meaningful icons and text alternatives for missing glyphs. Skip decorative emoji during narration. Measure the rendered label before routing connectors so a tall fraction cannot overlap another node.

### Example of one accepted change

“Add a sound check before recording” becomes one validated operation. The controller inserts the proposed step and reconnects the sequence atomically. The IDs below are fictional.

```json
{
  "version": 1,
  "type": "canvas.edit",
  "canvasId": "podcast",
  "turnId": "turn-12",
  "operationId": "edit-31",
  "baseRevision": 7,
  "operations": [
    {
      "kind": "insertBefore",
      "targetId": "record",
      "node": { "id": "sound-check", "label": "Sound check", "origin": "proposal" }
    }
  ]
}
```

Desktop applies this once at revision 7, returns revision 8 and stores one inverse. A replay returns the original receipt. A new edit based on revision 7 now fails as stale. Never overwrite an intervening drag, rename or undo. Refresh the context and resolve again if the intended target is still clear. Otherwise ask. Reject the entire batch on unknown kinds, invalid links or targets, invalid sizes or disallowed fields.

Use separate messages for opening a document, changing a view, previewing a change, applying an edit and reporting a result. An edit can change only the named document. A view change checks the captured view revision. Do not accept model-generated HTML, script, SVG markup, arbitrary URLs, database queries or platform commands. Bound node counts, text lengths and operation counts. Always retain a readable answer when the visual is missing or unsupported.

## Live voice and text

Today [agent chat](../../../vox-core/src/bin/connector-api.rs) returns `reply` and `references`. The [scoped voice agent](../../../vox-core/src/agent.rs) produces a string, and [Bridge](../../../vox-bridge/src/audio/pipeline.rs) passes text to speech synthesis. The desktop voice socket already handles audio, interruptions and playback marks. Canvas needs a new optional message path. Existing navigation commands and the Connections graph do not provide a drawing or editing protocol.

### One round trip

1. **Negotiate support.** Desktop advertises the Canvas version and supported kinds during the [desktop voice handshake](../../src-tauri/src/bridge_voice/mod.rs) or an [askAgent request](../../src/components/setup/core-connector-accounts.ts). Enable Canvas only when both ends support it. Keep audio-only sessions, ordinary text replies and unpaired phone calls working.
2. **Bind the target.** Desktop sends a compact context on meaningful selection, filter or document changes. Include the active canvas ID, document and view revisions, selected IDs, workspace timezone and a bounded outline of relevant editable elements. Keep a sequence number. The [Bridge transport](../../../vox-bridge/src/channels/twilio/media.rs) captures the latest context for the finalized utterance or typed submission and associates it with a turn ID and the authenticated desktop session. A fresh drawing gets a new ID. “This” resolves to the captured selection. “The second one” uses the visible order for that turn. Never substitute a later selection.
3. **Plan in Core.** Extend `VoiceTurn` and `/internal/voice/reply` alongside text chat. Verify the active session owner. Share a planner that chooses from allowed operations and available evidence, following the [Home planner](../../../vox-core/src/bin/connector-api/home.rs) pattern. A turn can combine an authorized read and a visual response. Preserve citations through [meeting discovery](../../../vox-core/src/agent/discovery.rs) and use the workspace timezone for relative dates. Return a short speakable `reply` plus an optional typed `canvas` result. Avoid an extra model round trip just for decoration.
4. **Deliver alongside speech.** Bridge keeps the visual result separate from spoken history. Queue speech promptly and send the matching Canvas message over the authenticated desktop socket as the answer begins. Forward only the reply to speech synthesis. The native client validates the message and emits a scoped event to the shared controller. Keep audio ahead of visual work. Respect the existing 8 KiB desktop input frame boundary including encoding overhead. Use scoped references and authenticated Core reads for larger material. Never stream raw event lists or transcripts into the call context.
5. **Apply and acknowledge.** Desktop checks session, turn, target, permissions and revisions before applying. Return applied, stale, canceled, unsupported or unavailable with the operation ID and current revision. Bridge carries the result into the next turn. Vox can describe a proposed change while drawing. It should claim success only after an applied receipt. Keep playback acknowledgments separate from edit receipts. The next turn uses actual document state even if the user interrupted the spoken answer.

The initial release sends a complete validated operation batch per turn. Desktop reveals it progressively while Vox speaks. Partial speech recognition can highlight a tentative target but cannot commit edits. Phrase-level timing and streamed drawing segments are later enhancements.

**Rollout order.** Core’s current `VoiceTurn` rejects unknown fields. Deploy support for the optional fields in Core first. Have Core signal support when redeeming a desktop session. Bridge advertises only capabilities shared by Core and Desktop and omits all new fields for older peers. Enable Desktop last. Test mixed versions in both directions before turning the feature on by default.

### Recovery rules

| Situation | Expected behavior |
| --- | --- |
| User interrupts Vox | Cancel the old turn’s pending preview and queued animation. Reject late messages for that turn. Keep applied edits visible and undoable. Audio clear alone is not an undo command. |
| User selects another canvas or starts dragging | Invalidate pending edits against the old target or conflicting placement. Keep the current interaction intact. |
| Socket drops or a receipt is lost | Keep the local draft. Rebind the current revision and selection after authentication. Reconcile operation IDs before retrying. Never replay an uncertain edit as a new operation. |
| Canvas cannot render or the peer is older | Continue speech and text with source links where available. Keep the last valid drawing and indicate that the requested edit did not apply. |
| User ends the call or signs out | Detach session targeting on hangup. Clear account-bound state, pending messages and private previews on sign-out or account switch. |

## Facts, drafts and saving

- **Facts.** Core maps evidence keys to [permitted passages](../../../vox-core/src/meetings/discovery.rs) and [Timeline reads](../../../vox-core/src/timeline.rs). Validate source IDs, dates, labels and values against authorized results. A visible event does not grant the agent access to its contents. Pass only permitted context. Keep `meetings_only` and separate meeting summary and transcript grants. Offer a timestamp jump only for a permitted transcript reference with real timing.
- **Drafts.** The user can edit proposed content and add commentary to sourced facts. A changed interpretation becomes a separate note. Do not silently rewrite evidence. A Canvas operation never creates a task, changes an account, edits an event or sends a message. Those requests go through the owning module and its permissions.
- **Lifetime.** Start with an account-scoped in-memory draft that survives navigation and hangup. Show that it is unsaved before the user closes it. Do not imply crash recovery. Keep the last valid draft if a save fails.
- **Save and reopen.** Add explicit Save, Rename and Open for reusable plans after the live flow works. Declare Canvas documents, operations, UI slots, agent access and storage grants through a Core `ModuleSpec`. Use the single Database module and its tenant-scoped storage. Persist user-authored and proposed content, layout and scoped references. Resolve private source content again on open. Use revision checks for writes and offer a separate copy on conflict. No separate Desktop database.
- **Privacy.** Remove revoked or deleted source details from the view, context and history. Store references in undo entries for source-backed elements. Log timing, counts and error codes without labels, transcript text, audio or drawing contents.

## Delivery and acceptance

| Milestone | Demonstration required |
| --- | --- |
| 1. Shared document and editor | Expand a fictional plan into the workbench. Drag, rename and connect nodes. Insert a formula, a symbol and an emoji. Undo and redo across two hosts and verify both show the same revision. |
| 2. Live voice blueprint | In a real desktop call, draw a plan, split a stage, move it manually and add a step by voice. Dictate a fraction, revise its denominator, replace an emoji, interrupt and undo. Verify no duplicate edits or lost placements. Keep speech working when Canvas is disabled. |
| 3. Interactive Timeline | During that call, inspect a week, narrow to Wednesday afternoon by voice, filter to meetings, select an event and return to the unchanged draft. Verify parity with the existing Timeline across sources, paging and timezones. |
| 4. Recaps and reuse | Open a cited recap from Timeline or Ask Vox, inspect a permitted source and attach a reference to the plan. Embed the shared renderer in Home, Tasks and Connections with each host’s allowed actions. |
| 5. Saved plans and polish | Reopen a plan after a restart. Test stale saves, revoked access and account isolation. Add further diagram types, themes and export options after these checks pass. |

### Verification before rollout

- **Contract tests** — Round-trip shared fixtures through Core, Bridge, native Desktop and the client. Cover invalid shapes, oversized frames, unknown versions, expired sessions, duplicate and reordered operations, stale revisions and inaccessible references.
- **Interaction tests** — Exercise pointer and keyboard parity, focus restoration, long labels, pinned positions, undo across input modes and selection during a pending voice edit. Test compact and full panes, reduced motion and blue, red and orange accents in both themes.
- **Notation tests** — Check copy, paste, undo and save/reopen with mixed text, fractions and multi-character emoji such as 👩🏽‍💻. Verify one Backspace removes the whole emoji. Test ambiguous dictation, unsupported notation, missing fonts, screen reader output and compact layout.
- **Timeline and source tests** — Cover partial ranges, concurrent events, daylight-saving changes, empty versus missing data, finance filters, all-activity queries and refresh while zoomed. Test summary-only, transcript-only, both, neither and revoked access.
- **Build and browser** — Run Core and Bridge tests, native voice tests, Desktop build and lint, desktop design checks, Timeline paging and finance suites, meeting suites, voice cancellation and a new Canvas browser suite. Update [Desktop design guidance](../../design.md) when the shared pattern ships.
- **Live call** — Verify microphone input, barge-in, reconnect, playback and rendering together on macOS. Compare first-audio latency with Canvas on and off. Record time to first visible change and interrupted edits applied in error. Require zero late edits in the interruption suite. Browser fixtures alone cannot verify the call path.
