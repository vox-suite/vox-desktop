# Vox Desktop modules

The Core ModuleSpec is the contract for every connector and module. Desktop renders declared capabilities and slots using the Vox design system. A UI slot does not grant data access.

Vox has one Database module, shown as **Database** in Connections. Its Core host owns the Supabase connection and supplies tenant-scoped storage. Desktop and its modules must not connect directly to product databases, open independent SQL stores, or use Supabase data clients that bypass Core. Sign-in and local device preferences are separate concerns.

Meetings contributes its recorder, workspace renderer, storage operations, and separate agent read capabilities through its ModuleSpec. Temporary capture and recovery files are stored on-device. When cloud transcription is enabled, Desktop streams captured tracks through Core’s Meetings transcription operation. Durable meeting data belongs to Database. The recorder may persist only pending capture jobs on disk. Delete each job after Core acknowledges the final record.

Use semantic shared theme tokens, typography roles, and primitives from `src/components/ui` for UI work. Feature styles should handle layout and responsive behavior.
