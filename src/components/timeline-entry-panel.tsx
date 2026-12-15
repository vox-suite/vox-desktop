import { useId, useState, type ReactNode } from "react";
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
import { BRANDS, FALLBACK_BRAND } from "@/components/connected-apps/brands";
import { token } from "@/lib/theme";

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const fromLocalInput = (value: string) => new Date(value).toISOString();
const label = (key: string) =>
  key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

function formatAttributeDate(value: string, precision = "minute"): string {
  // Calendar dates must not shift to the previous day in western time zones.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  const calendarOnly = dateOnly || ["year", "month", "day"].includes(precision);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    ...(precision !== "year" ? { month: "short" as const } : {}),
    ...(!["year", "month"].includes(precision)
      ? { day: "numeric" as const }
      : {}),
    ...(!calendarOnly
      ? { hour: "numeric" as const, minute: "2-digit" as const }
      : {}),
  }).format(date);
}

function ExpandableAttributeText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const long = text.length > 180;
  return (
    <div className="min-w-0">
      <span id={id} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {long && !expanded ? `${text.slice(0, 180).trimEnd()}…` : text}
      </span>
      {long && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          className="mt-1 block rounded-sm text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function formatValue(
  key: string,
  value: unknown,
  content: Record<string, unknown>,
): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (
      /amount|price|total|cost/.test(key) &&
      typeof content.currency === "string"
    )
      try {
        return new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: content.currency,
        }).format(value);
      } catch {
        return value.toLocaleString();
      }
    if (key === "duration_seconds") {
      const h = Math.floor(value / 3600);
      const m = Math.round((value % 3600) / 60);
      return h ? `${h}h ${m}m` : `${m}m`;
    }
    if (key === "distance_meters")
      return value >= 1000
        ? `${(value / 1000).toFixed(1)} km`
        : `${Math.round(value)} m`;
    return value.toLocaleString();
  }
  if (typeof value === "string")
    return /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)
      ? formatAttributeDate(value)
      : value;
  if (Array.isArray(value))
    return value.map((v) => formatValue(key, v, content)).join(", ");
  if (value && typeof value === "object")
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${label(k)}: ${formatValue(k, v, content)}`)
      .join(" · ");
  return String(value);
}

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
  const meetingId =
    entry.evidence.some((source) => source.source_type === "meetings") &&
    typeof content.meeting_id === "string"
      ? content.meeting_id
      : null;
  const brand = BRANDS[entry.evidence[0]?.source_type ?? ""] ?? {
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
      title={e.title}
      description={
        e.summary ||
        types.find((t) => t.id === e.event_type_id)?.label ||
        "Timeline entry"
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
            void run("save", () =>
              timelineApi.update(e.id, {
                title: String(form.get("title")),
                summary: String(form.get("summary")),
                occurred_at: fromLocalInput(start),
                ...(end ? { ended_at: fromLocalInput(end) } : {}),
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
              Attributes
            </h3>
            <dl className="grid grid-cols-[minmax(96px,38%)_1fr] items-start gap-x-4 gap-y-3.5 text-[13px]">
              <AttributeRow name="When">
                {formatAttributeDate(e.occurred_at, e.time_precision)}
                {e.ended_at && (
                  <span className="block text-muted-foreground">
                    until {formatAttributeDate(e.ended_at, e.time_precision)}
                  </span>
                )}
              </AttributeRow>
              {Object.entries(content)
                .filter(
                  ([key, v]) =>
                    v != null &&
                    v !== "" &&
                    key !== "currency" &&
                    !(meetingId && key === "meeting_id"),
                )
                .map(([key, value]) => (
                  <AttributeRow key={`${e.id}:${key}`} name={label(key)}>
                    <AttributeValue
                      name={key}
                      value={value}
                      content={content}
                    />
                  </AttributeRow>
                ))}
              {entry.evidence.length > 0 && (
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
                          {label(ev.source_type)}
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

function AttributeRow({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <div className="contents">
      <dt className="min-h-6 py-0.5 leading-5 text-muted-foreground">{name}</dt>
      <dd className="flex min-h-6 min-w-0 flex-col justify-center break-words leading-5">
        {children}
      </dd>
    </div>
  );
}

const TAG_COLORS = [
  "coral",
  "sky",
  "mint",
  "gold",
  "violet",
  "pink",
  "teal",
  "orange",
] as const;
const tagColor = (text: string) =>
  token(
    TAG_COLORS[
      [...text].reduce((h, c) => h + c.charCodeAt(0), 0) % TAG_COLORS.length
    ],
  );

function AttributeValue({
  name,
  value,
  content,
}: {
  name: string;
  value: unknown;
  content: Record<string, unknown>;
}) {
  if (typeof value === "boolean")
    return (
      <span
        role="img"
        aria-label={value ? "Yes" : "No"}
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-muted ring-1 ring-border"}`}
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full bg-background shadow-sm ${value ? "left-[18px]" : "left-0.5"}`}
        />
      </span>
    );
  if (Array.isArray(value) && value.every((v) => typeof v !== "object"))
    return (
      <span className="flex flex-wrap gap-1.5">
        {value.map((v) => (
          <span
            key={String(v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs"
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full"
              style={{ background: tagColor(String(v)) }}
            />
            {formatValue(name, v, content)}
          </span>
        ))}
      </span>
    );
  const text = formatValue(name, value, content);
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$|^(?=.*\d)[A-Z0-9_-]{8,}$/i.test(text))
    return (
      <span
        className="truncate font-mono text-xs text-muted-foreground"
        title={text}
      >
        {text}
      </span>
    );
  return <ExpandableAttributeText key={text} text={text} />;
}
