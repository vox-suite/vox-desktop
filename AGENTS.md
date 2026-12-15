# Vox Desktop modules

The Core ModuleSpec is the contract for every connector and module. Desktop renders declared capabilities and slots using the Vox design system. A UI slot does not grant data access.

Vox has one Database module, shown as **Database** in Connections. Its Core host owns the Supabase connection and supplies tenant-scoped storage. Desktop and its modules must not connect directly to product databases, open independent SQL stores, or use Supabase data clients that bypass Core. Sign-in and local device preferences are separate concerns.

Meetings contributes its recorder, workspace renderer, storage operations, and separate agent read capabilities through its ModuleSpec. Temporary capture and recovery files are stored on-device. When cloud transcription is enabled, Desktop streams captured tracks through Core’s Meetings transcription operation. Durable meeting data belongs to Database. The recorder may persist only pending capture jobs on disk. Delete each job after Core acknowledges the final record.

Use semantic shared theme tokens, typography roles, and primitives from `src/components/ui` for UI work. Feature styles should handle layout and responsive behavior.

## Desktop UI changes

- Read [design.md](design.md) before editing UI. Follow the live primitives and theme. Update the guide and regression checks with any new shared pattern.
- Put Desktop colors and type roles in `src/styles/theme.css`. Never edit generated token files by hand. Use the selected accent for actions, selection and Vox orbs. Keep backgrounds, panels, borders and body text neutral across accents. Preserve provider and status colors. Check blue, red and orange in light and dark modes.
- Use the shared page frame, title roles and UI primitives. Keep one clear main action. Prefer grouping and whitespace over nested cards. Adapt to the available pane width, including an open inspector and a resized sidebar.
- Preserve recording visibility, keyboard focus, accessible names, reduced motion, loading and error recovery. Keep the map and graph responsive during resize. Keep expensive effects off scrolling and draggable content.
- Verify changes with the build, lint, `tests/desktop-design.browser.cjs` and affected feature tests. Review light and dark layouts at compact and full window sizes. Report what was verified in a browser separately from native app verification.
