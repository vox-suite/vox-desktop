import { useState } from "react";
import { CalendarDays, Loader2, Pencil, Trash2 } from "lucide-react";
import { CanvasPanel } from "@/components/ui/canvas-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  timelineApi,
  type TimelineEntry,
  type TimelineEventType,
} from "@/features/timeline/api";
import { platform } from "@/platform";
import { BrandMark } from "@/components/connected-apps/brand-mark";
import { TransactionRows } from "./transaction-rows";
import {
  BRANDS,
  FALLBACK_BRAND,
  transactionBrand,
} from "@/components/connected-apps/brands";
import {
  attributeLabel,
  editableAttribute,
  fieldDefinitions,
  formatAttributeDate,
  readEditedAttributes,
} from "@/features/timeline/attribute-fields";
import {
  AttributeRow,
  AttributeValue,
} from "@/components/timeline-attribute-field";

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const fromLocalInput = (value: string) => new Date(value).toISOString();
export function TimelineEntryPanel({
  entry,
  types,
  onClose,
  onChanged,
  onOpenMeeting,
}: {
  entry: TimelineEntry;
  types: TimelineEventType[];
  onClose: () => void;
  onChanged: () => void;
  onOpenMeeting?: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState("");
  const e = entry.event;
  const manual = entry.evidence.every(
    ({ source_type }) => source_type === "manual",
  );
  const content = (e.content ?? {}) as Record<string, unknown>;
  const eventType = types.find((type) => type.id === e.event_type_id);
  const definitions = fieldDefinitions(eventType?.content_schema);
  const meetingId =
    entry.evidence.some((source) => source.source_type === "meetings") &&
    typeof content.meeting_id === "string"
      ? content.meeting_id
      : null;
  const editableFields = [...definitions].filter(([, field]) =>
    editableAttribute(field),
  );
  const visibleFields = [
    ...new Set([...definitions.keys(), ...Object.keys(content)]),
  ]
    .filter((key) => key !== "currency" && !(meetingId && key === "meeting_id"))
    .filter(
      (key) =>
        definitions.has(key) || (content[key] != null && content[key] !== ""),
    );
  const finance = entry.evidence.some((ev) => ev.source_type === "finance");
  const transaction = finance ? transactionBrand(e.title) : undefined;
  const brand = transaction ??
    BRANDS[entry.evidence[0]?.source_type ?? ""] ?? {
      ...FALLBACK_BRAND,
      icon: CalendarDays,
    };

  async function run(
    operation: "save" | "delete",
    action: () => Promise<unknown>,
  ) {
    if (busy) return;
    setBusy(operation);
    setError("");
    try {
      await action();
      setEditing(false);
      setDeleteOpen(false);
      onChanged();
    } catch {
      setError(
        operation === "delete"
          ? "Couldn’t delete this entry. Try again."
          : "Couldn’t save this entry. Check the details and try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <CanvasPanel
      id="timeline-entry-panel"
      title={transaction?.title ?? e.title}
      description={
        finance ? "Finance" : e.summary || eventType?.label || "Timeline entry"
      }
      icon={<BrandMark brand={brand} className="size-9 shrink-0" />}
      onClose={onClose}
      focusOnOpen
      footer={
        meetingId &&
        onOpenMeeting && (
          <Button
            type="button"
            className="w-full"
            onClick={() => onOpenMeeting(meetingId)}
          >
            Open meeting
          </Button>
        )
      }
    >
      {manual && editing ? (
        <form
          className="space-y-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            const form = new FormData(ev.currentTarget);
            const start = String(form.get("occurred_at"));
            const end = String(form.get("ended_at") ?? "");
            const fields = readEditedAttributes(form, editableFields, content);
            void run("save", () =>
              timelineApi.update(e.id, {
                title: String(form.get("title")),
                summary: String(form.get("summary")),
                occurred_at: fromLocalInput(start),
                ...(end ? { ended_at: fromLocalInput(end) } : {}),
                ...(Object.keys(fields).length
                  ? { content_fields: fields }
                  : {}),
              }),
            );
          }}
        >
          <Input
            name="title"
            aria-label="Title"
            defaultValue={e.title}
            required
            maxLength={500}
          />
          <Textarea
            name="summary"
            aria-label="Notes"
            placeholder="Notes"
            defaultValue={e.summary ?? ""}
          />
          <label className="block text-xs text-muted-foreground">
            Starts
            <Input
              name="occurred_at"
              type="datetime-local"
              required
              defaultValue={toLocalInput(e.occurred_at)}
            />
          </label>
          <label className="block text-xs text-muted-foreground">
            Ends
            <Input
              name="ended_at"
              type="datetime-local"
              defaultValue={e.ended_at ? toLocalInput(e.ended_at) : ""}
            />
          </label>
          {editableFields.length > 0 && (
            <dl className="grid grid-cols-[minmax(96px,38%)_1fr] items-start gap-x-4 gap-y-2.5">
              {editableFields.map(([key, definition]) => (
                <AttributeRow
                  key={key}
                  name={definition.label ?? attributeLabel(key)}
                >
                  <AttributeValue
                    name={key}
                    value={content[key]}
                    content={content}
                    definition={definition}
                    edit
                  />
                </AttributeRow>
              ))}
            </dl>
          )}
          <div className="mt-4 flex justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="ghost"
              disabled={Boolean(busy)}
              onClick={() => {
                setError("");
                setEditing(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={Boolean(busy)}>
              {busy === "save" && (
                <Loader2 aria-hidden className="motion-safe:animate-spin" />
              )}
              {busy === "save" ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <section aria-labelledby="entry-attributes" className="space-y-3">
            <h3
              id="entry-attributes"
              className="text-[15px] font-semibold tracking-tight"
            >
              {finance ? "Transaction details" : "Attributes"}
            </h3>
            <dl className="grid grid-cols-[minmax(96px,38%)_1fr] items-start gap-x-4 gap-y-2.5 text-[13px]">
              {finance && <TransactionRows eventId={e.id} />}
              <AttributeRow name="When">
                {formatAttributeDate(e.occurred_at, e.time_precision)}
                {e.ended_at && (
                  <span className="block text-muted-foreground">
                    until {formatAttributeDate(e.ended_at, e.time_precision)}
                  </span>
                )}
              </AttributeRow>
              {visibleFields.map((key) => {
                const definition = definitions.get(key);
                return (
                  <AttributeRow
                    key={`${e.id}:${key}`}
                    name={definition?.label ?? attributeLabel(key)}
                  >
                    <AttributeValue
                      name={key}
                      value={content[key]}
                      content={content}
                      definition={definition}
                    />
                  </AttributeRow>
                );
              })}
              {!finance && entry.evidence.length > 0 && (
                <AttributeRow name="Sources">
                  <div className="flex flex-col gap-1.5">
                    {entry.evidence.map((ev) => {
                      const ref = ev.raw_reference ?? "";
                      const id = ev.source_id ?? ref;
                      return (
                        <span
                          key={ev.id}
                          className="flex min-w-0 items-center gap-2"
                        >
                          <BrandMark
                            brand={BRANDS[ev.source_type] ?? brand}
                            className="size-5 rounded-md [&>img]:size-3.5 [&>svg]:size-3"
                          />
                          {attributeLabel(ev.source_type)}
                          {/^https?:\/\//.test(ref) ? (
                            <button
                              type="button"
                              className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                              onClick={() =>
                                void platform().browser?.openExternal(ref)
                              }
                            >
                              Open
                            </button>
                          ) : id ? (
                            <span className="truncate font-mono text-[11px] text-muted-foreground">
                              {id}
                            </span>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                </AttributeRow>
              )}
            </dl>
          </section>
          {manual && (
            <div className="mt-4 flex justify-end gap-2 border-t border-border pt-3">
              <Dialog
                open={deleteOpen}
                onOpenChange={(open) => {
                  if (busy) return;
                  setError("");
                  setDeleteOpen(open);
                }}
              >
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    disabled={Boolean(busy)}
                  >
                    <Trash2 aria-hidden /> Delete
                  </Button>
                </DialogTrigger>
                <DialogContent showCloseButton={false}>
                  <DialogHeader>
                    <DialogTitle>Delete this event?</DialogTitle>
                    <DialogDescription className="wrap-anywhere">
                      “{e.title}” will be removed from Timeline.
                    </DialogDescription>
                  </DialogHeader>
                  {error && (
                    <Alert variant="destructive">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                  <DialogFooter>
                    <Button
                      autoFocus
                      variant="outline"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        setError("");
                        setDeleteOpen(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        void run("delete", () => timelineApi.remove(e.id))
                      }
                    >
                      {busy === "delete" && (
                        <Loader2
                          aria-hidden
                          className="motion-safe:animate-spin"
                        />
                      )}
                      {busy === "delete" ? "Deleting…" : "Delete event"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <Button
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => setEditing(true)}
              >
                <Pencil /> Edit
              </Button>
            </div>
          )}
        </>
      )}
      {error && !deleteOpen && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
    </CanvasPanel>
  );
}
