import { z } from "zod";
import { Blueprint } from "./document";
import { listSheets, openSheet } from "./library";
import { localList, reopen, type DeviceIO } from "./recovery";
import { boardTitle } from "./title";
import { matchSubject } from "./subject";

export const workspaceCommand = z.object({
  type: z.literal("workspace"),
  id: z.string().uuid(),
  page: z.enum([
    "agent",
    "timeline",
    "tasks",
    "settings",
    "connections",
    "meetings",
    "blueprint",
  ]),
  task: z.string().uuid().nullish(),
  subject: z.string().max(120).default(""),
  aliases: z.array(z.string().trim().min(1).max(120)).max(2).optional(),
  mode: z.enum(["auto", "existing", "new", "library"]).default("auto"),
});
export type WorkspaceCommand = z.infer<typeof workspaceCommand>;
type Entry = { title: string; local?: string; cloud?: string; doc?: Blueprint };
export async function openByVoice(
  command: WorkspaceCommand,
  items: Blueprint[],
  device?: DeviceIO,
) {
  const subject = command.subject.trim();
  if (command.mode !== "new" && (subject || command.mode === "existing")) {
    // A failed lookup is not evidence that a sheet doesn't exist.
    const [cloud, local] = await Promise.all([
      listSheets(),
      device ? localList(device) : [],
    ]);
    const entries = new Map<string, Entry>(
      cloud.map((row) => [row.id, { title: row.title, cloud: row.id }]),
    );
    for (const row of local) {
      if (row.synced && row.cloud && !entries.has(row.cloud)) continue;
      entries.set(row.cloud ?? row.id, {
        title:
          row.synced && row.cloud
            ? (entries.get(row.cloud)?.title ?? row.title)
            : row.title,
        local: row.id,
        cloud: row.cloud ?? undefined,
      });
    }
    for (const doc of items) {
      const s = doc.snapshot();
      if (!s.drawing.steps.length && !s.messages.length && !doc.view.draft)
        continue;
      const id = s.cloud.id ?? doc.id;
      if (s.cloud.status === "saved" && !entries.has(id)) continue;
      entries.set(id, {
        doc,
        cloud: s.cloud.id ?? undefined,
        title:
          s.cloud.status === "saved"
            ? (entries.get(id)?.title ?? s.drawing.title)
            : boardTitle(s.drawing, s.messages),
      });
    }
    const matches = matchSubject(
      subject,
      [...entries.values()],
      command.aliases,
    );
    if (matches.length > 1)
      throw Error("Choose the blueprint you meant, then ask Vox to continue.");
    if (matches.length === 1) {
      const match = matches[0];
      const doc =
        match.doc ??
        (match.local && device ? await reopen(device, match.local) : undefined);
      if (doc && (doc.snapshot().busy || doc.snapshot().writing))
        throw Error("Finish the current edit before resuming this blueprint.");
      if (doc && doc.snapshot().cloud.status !== "saved") return doc;
      if (match.cloud) return openSheet(match.cloud, doc);
      if (doc) return doc;
      throw Error("Couldn’t open this blueprint.");
    }
    if (command.mode === "existing")
      throw Error("Choose a saved blueprint to continue.");
  }
  const sheet = new Blueprint();
  if (subject) sheet.apply([{ kind: "title", label: subject }], null);
  return sheet;
}
