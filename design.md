# Vox Desktop design system

Vox is a personal assistant. People switch between calls, long meeting transcripts, small tasks and connected activity in one window. Keep navigation stable, give the working area the most space and keep the current recording visible.

## Where each decision lives

| Change | Source |
| --- | --- |
| Cross-product brand and status values | `vox-shared/theme/tokens.json`, then regenerate the shared outputs |
| Desktop palette, type roles, elevation, focus and spacing | [theme.css](src/styles/theme.css) |
| Controls, fields, tabs, panels and page structure | [UI primitives](src/components/ui) |
| Window, drag regions and navigation | [HomeShell](src/components/home-shell.tsx), [AppSidebar](src/components/shell/app-sidebar.tsx) and [index.css](src/index.css) |
| Feature geometry | The feature's own styles, scoped to its container |

The generated files `vox-theme.css` and `vox-tokens.ts` are inputs. Desktop applies its overrides after the generated CSS. Use semantic utilities or variables in components. For canvas code read resolved colors with `useVoxColors` or `readToken` so Auto, Light and Dark stay in sync.

## Workspace controls

Use [WorkspacePage](src/components/workspace-page.tsx) for Timeline, Meetings and Tasks. It owns the glass header, title, body background and inset date row. Supply `useDateFilter` through the dates prop. Keep task hover and focus fills square between dividers. Day and Week use the same hourly meeting grid. Agenda and custom ranges use a list. Add node uses the same glass reflection as the view tabs. Keep Today, navigation arrows, the date picker and Day, Week and Month in the same order. Use the compact date controls when the workspace shares its date row with other filters. Today and the period tabs move into the calendar popover, and navigation arrows appear only for a selected range. Use the text-only `Button` with `variant="glass"` and `size="sm"` for New task and Ask Vox beside search. Show Retry when refreshing fails.

Use [SearchField](src/components/ui/search-field.tsx) for local search and filtering. Provide a descriptive label. Use the `shortcut` prop only on the main workspace search. Pressing `/` outside an editor focuses that field. Escape clears a focused query, and the clear button returns focus to the input. Keep dialog and inspector filters local.

## Palette and hierarchy

Dark uses cool charcoal with a darker navigation rail. Light uses neutral gray chrome and white working surfaces. Blue is the default. All accents share the same neutral backgrounds, panels, borders and body text. Apply color to the orb, controls, focus, selected rows and map details. The accent is independent of Auto, Light and Dark. Keep the accent picker in Settings → General → Appearance. Theme previews use the same preference as the sidebar and reflect the selected accent without extra video playback. Keep recording consent and cloud audio processing visible beside the automatic recording switch. The sidebar theme control only changes the display mode. The initial preference is read in `public/theme-init.js` before first paint and subsequent changes go through `src/lib/theme.ts`.

Use `--vox-action` for interactive color. Keep destructive actions, meeting annotations and provider identities independent of the accent. Use VoxLogo for the transparent header mark. Talk to Vox uses one glass microphone that stays visible in the collapsed sidebar. During a call it toggles mute. Sliders select the input, a speech bubble opens chat and a red handset ends the session. Respect window focus, visibility and reduced motion. Validate each accent in both modes, including preference restoration.

| Role | Usage |
| --- | --- |
| `bg-sidebar`, `bg-background` | Outer shell and recessed work areas |
| `bg-surface`, `bg-surface-raised` | Reading surface and grouped toolbars |
| `bg-panel`, `bg-modal` | Popovers and dialogs |
| `text-foreground`, `text-reading`, `text-muted-foreground` | Titles, long-form text and secondary metadata |
| `vox-glass-action` | Primary Button and compact glass actions including Add node, New task and Ask Vox |
| `text-action`, `bg-selected`, `ring-ring` | Links, persistent selections and keyboard focus |
| `text-success`, `text-info`, `text-warning`, `text-destructive` | Positive outcome, information, unresolved obstacle and destructive or error state |

Use the provider's identity for its mark. Use semantic colors for connection status. Keep macOS window controls recognizable. Avoid nested cards, border stacks and blurred layers on scrolling or pannable surfaces. Use the neutral glass tokens in theme.css and the shared rules in glass.css for controls and headers. Use reflective gradients and a thin rim on meeting cards and Home widget options. Use the shared `vox-glass-icon` lens on Home shortcuts and selected or saved action icons. Apply meeting glass by default and disable it with a positive reduced-transparency query. WebKit can skip both the positive and negated queries. Reserve backdrop blur for floating surfaces and respect reduced transparency. Keep text, task cards and graph nodes on opaque surfaces.

## Layout

- Compose PageContainer, PageHeader and PageBody. Keep a single page heading and put its main action on the trailing side. Standard headers use a 64 px minimum height and 16–24 px responsive insets. A document or canvas may integrate its heading into its own toolbar.
- The sidebar starts at 224 px and respects saved widths. Maintain the resize handle, collapsed tooltips, keyboard toggle, accessible labels and window drag regions. The version belongs in the account menu.
- Use a 4 px spacing scale. Default inputs and buttons are 32 px high. Use compact controls for dense toolbars. Use dividers or space between related rows. Reserve cards for independent items, such as a task with its own actions.
- Use Space Grotesk for headings, Inter for controls and reading, JetBrains Mono for code and identifiers. Use `vox-page-title` (20 px), `vox-section-title` (15 px), 14 px controls and 12 px metadata. Keep long recaps near 68 characters per line. Use tabular figures for dates and durations.
- Use CanvasWorkbench for docked right panels. Below 980 px, an active panel temporarily collapses navigation. Closing the last panel restores the previous preference. Mark hidden workbenches inactive.
- Size layouts against the space left after the sidebar and inspectors. Allow controls to wrap. Give inner grid and flex children a zero minimum size where needed. Long names may wrap or truncate with an accessible full label. Preserve the destination layout during loading.

## Workspace behavior

- **Blueprint** opens on the saved library. The only creation action is New blueprint. Keep handwriting, teaching, conversation and animation on one board. Derive titles from the work. Keep examples in test fixtures.

- **Home** keeps the map full bleed. Preserve its canvas while resizing. Keep chat and voice reachable. Keep map controls in a quiet glass strip at the upper right, with clear hover and keyboard focus. Keep Activity and Actions off Home. Voice errors clear after six seconds or on retry. For enabled workspaces show Spent today and Meeting time today side by side, even in narrow windows. Hide unselected widgets and collapse the dock when both are off. Settings → Home controls visibility per account on this device. Keep unavailable, disconnected and zero states distinct. Use the workspace timezone and refresh on changes, foreground entry, hourly and at midnight. Pause updates in the background and respect reduced motion when moving the map or animating the location pin.
- **Connections** keeps a pannable Map and a searchable List with shared account states and selection. Preserve zoom when changing views. Fit the graph between the header and activity bar. Keep zoom, fit and add actions reachable. Show activity only for known routes or capabilities. Pause decorative motion in the background and respect reduced motion. Use CanvasPanel for account details and CanvasWorkbench for resizable inspection.
- **Timeline** opens with daily activity totals or hourly bars above a date-grouped feed. Use the current accent for the time marker, preserve provider colors, and show partial counts while paging. Keep all categories together on one source row aligned to the chart. Selecting a period shows every source in it. Opening details keeps the current filter. Preserve alignment, horizontal scrolling, event selection and the detail inspector. Respect source-specific edit permissions.
- **Meetings** uses a library, reading column and contextual details. On narrow screens, stack details and switch between library and document. Use saved transcript timing for the interactive speech strip. Keep microphone and computer audio distinct, with source labels and keyboard navigation. Show active recording, processing and interruption states in the meeting library. Hide completion indicators and keep Export icon-only with an accessible name. Use a green recording dot and a red dot for failures or scheduled retries. Keep transcription errors and retry actions in the affected meeting, with partial speech readable during recovery. Render sentence kinds from Core. Decisions are green, open questions blue and blockers amber. Keep accessible labels and transcript evidence. Omit visible icons, timestamp links and legends from the narrative. Never infer decisions from keywords in the UI.
- **Tasks** shows one centered list at a time. Keep the To do, Suggested and Done buttons visible as drop targets beside the compact date filter and grouping controls. Keep the header text-only with completion totals across all dates, excluding suggestions. Group active rows by deadline or remaining effort, newest first within each group. Show user-entered minutes separately from estimated deadlines. Group unestimated tasks by open step count without converting steps to hours. Keep group totals scoped to visible results. Omit the group duration when the group covers the entire To do list and the header already shows that total. Support dragging to the same next stage as the card action. Highlight valid destinations and retain keyboard-accessible buttons. Move cards optimistically and restore failed changes. Show provenance, ownership uncertainty and estimated deadlines. Label confirmed tasks “To do”. Show creation dates for suggestions and deadlines for To do. Open task details in the shared resizable split inspector with both dates, source and editable description. Use local calendar dates for the week filter. Show overdue status on the deadline group or on individual rows when grouped by effort. Stack row metadata when the available pane narrows.
- **Settings and sign-in** keep related controls together, with readable explanations and explicit consent for recording or account access.

## Verification

Run `npm run build` and `npm run lint`. Start `npm run dev -- --host 127.0.0.1 --port 1432 --strictPort` and run `node tests/desktop-design.browser.cjs`. Run affected browser suites as well. Home uses `VOX_LAYOUT_TEST_URL=http://127.0.0.1:1432 node tests/home-map-layout.browser.cjs`.

Check both themes, theme switching, narrow and wide windows, keyboard focus, reduced motion, inactive/loading/error states and long content. Check 4.5 to 1 contrast for normal text. Keep status meaning available to assistive technology. Use fictional records in previews. Browser fixtures cannot verify native window behavior, device permissions or actual calls.

For earlier architecture and prototype notes see the [previous specification](https://github.com/vox-suite/vox-desktop/blob/2763d600814be9a62042437a08b6301326c1e2b7/design.md). Current module boundaries are in [AGENTS.md](AGENTS.md).

Keep the sidebar sheen inside its own width so it fades before the divider in either theme. Task cards show completed and total steps alongside the source. In the split detail panel, keep issue IDs with the source below the task title. Pair the deadline and remaining effort above the description. Show a progress segment for each step. Keep the interactive checklist in the panel, with labeled native checkboxes, visible completion text and a keyboard-accessible add field. Completing a step leaves the parent stage unchanged.

Distinguish Vox time estimates from manual estimates with a text label and expose the contributing sources in task details. Keep the time selector available in both the board and inspector. Choosing a duration sets a manual override, including when it matches the Vox estimate. “Let Vox estimate” restores automatic estimates.

The shared glass reflection places a soft highlight at the upper left and an accent reflection at the lower right. Use the transparent Vox orb in Chrome. Package the original reflective tile in the macOS icon catalog. Run `scripts/build-mac-icon.sh` after editing `src-tauri/icons/Vox.icon` and commit the generated catalog. Keep the ICNS fallback for older Macs.

Show the glass download icon beside Settings only after Vox has downloaded and verified an update. Match the Settings button height. Clicking it installs and restarts after the recorder checks. Keep recording preferences out of Settings. Show recording status and Stop in Meetings only during active capture.

### Actions

Settings → Actions starts empty. The horizontal icon strip snaps into a central ring. Rotate the segmented type wheel beneath a fixed pointer with drag, wheel, arrow keys or a tap. Keep labels and glyphs aligned to their sector, with the active sector in the selected Vox accent. At narrow widths, Settings uses the navigation drawer so the radial control keeps its space. The widget shows only the selected icon, name and latest confirmed day. Keep editing and recording inside the widget. Do not add suggested actions, historical values, streaks, scores or progress indicators.

The shared vector source is `vox-shared/theme/actions.mjs`. Run it with Node from a workspace containing all three repositories to regenerate the React, SwiftUI and Android paths. Test all five controls, six theme and accent combinations, drag, wheel and compact layout with `node tests/kram.browser.cjs` against the screenshot fixtures.

Blueprint Scroll view uses native vertical scrolling. Keep the drawing fixed in the available pane. Move forward or back by scrolling, with keyboard navigation and reduced motion. Vox sets the scroll distance per step. Hide time, pace and playback controls. Use a compact rail of marks at the right edge, with a step label on hover or keyboard focus. Test it with `node tests/blueprint-rail.browser.cjs`. Test cold starts with `node tests/blueprint-recovery.browser.cjs`.

Blueprint diagrams use validated scene tuples for vector primitives, transforms and mechanical constraints. Draw from source coordinates and absolute clip time or the tutor playback clock. Keep geometry in the sheet, send only the selected scene back to Vox, and never generate frames through an agent. Honor reduced motion. Test with `node --test tests/blueprint-scene.test.ts` and `node tests/blueprint-scene.browser.cjs`. Roll out scene-aware Core before a desktop build that sends `scene_v1`.

Allow inline answers only when Vox poses a question. Lock submissions and show corrections next to the original answer. Save sheets, submitted answers, feedback and recent messages to the server. Surface failed saves and offer a separate copy after a conflict.

Blueprint chat starts closed. Match the rounded Timeline inspector with one 6 px resize handle and a multiline composer. Keep generation status visible on the board even when chat closes. Focus a returned sketch or scene, keeping its heading, equation and caption together in the center of the available pane. Keep each board’s conversation and draft when switching.

Ink belongs to the selected step. Pen strokes and Vox annotations stay separate from animation. During an active call the Sharing ink control indicates whether a cropped pen image goes to Vox after a pause. Private ink stops checks. Avoid checking existing work merely because a board reopened. Keep recognition feedback clear of the writing surface. Ignore stale checks. Spoken hints yield to conversation and lesson audio.

For cutaways and moving streams, roll out Core support for `motion_v1` before releasing Desktop. Share the drawing plane with pen strokes. Pan narrow cutaways toward the subject on entry and let the user pan freely after that. Use the absolute tutor or scroll position for every moving part, including particles and valves. Material colors communicate physical state independently of the app accent.

For procedural illustrations use the compact assembly contract in Core. Keep labels, shafts, material paths and the pen in the same SVG coordinate space. Cue names from the recorded word clock on overviews and keep explicit part focus on subsequent steps. Never infer time from frame count. Keep reduced-motion diagrams static. Verify with `tests/blueprint-rig.test.ts` and `tests/blueprint-rig.browser.cjs` before rolling out a client that sends `rig_v1`. Update Core first.
