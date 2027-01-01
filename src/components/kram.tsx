import { useEffect, useRef, useState } from "react";
import {
  Book,
  BookOpen,
  Dumbbell,
  Leaf,
  Minus,
  Plus,
  Stamp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { platform } from "@/platform";
import "./kram.css";

const modes = {
  push: ["Push-ups", "pushups", "rep", 10],
  pages: ["Pages", "reading.pages", "page", 12],
  finished: ["Finished", "reading.finished", null, 0],
  day: ["Just read", "reading.day", null, 0],
  once: ["Once", "custom.once", null, 0],
  amount: ["Amount", "custom.amount", "", 1],
  time: ["Time", "custom.duration", "minute", 15],
} as const;
type Mode = keyof typeof modes;
type Draft = { mode: Mode; widget: boolean };
type Result = "Recorded" | "Queued";

export function KramButton({ home = false }: { home?: boolean }) {
  return (
    <Button
      type="button"
      variant="glass"
      size="sm"
      className={home ? "home-kram" : ""}
      onClick={() => window.dispatchEvent(new Event("vox-kram"))}
    >
      <Stamp aria-hidden />
      Kram
    </Button>
  );
}

export function KramCapture({ account }: { account: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    const open = () =>
      setDraft((previous) => previous ?? { mode: "pages", widget: false });
    window.addEventListener("vox-kram", open);
    const unsubscribe = platform().kram?.onOpen((name) => {
      const mode = name === "ten" ? "push" : name;
      if (Object.hasOwn(modes, mode))
        setDraft(
          (previous) => previous ?? { mode: mode as Mode, widget: true },
        );
    });
    return () => {
      window.removeEventListener("vox-kram", open);
      unsubscribe?.();
    };
  }, []);
  return draft ? (
    <Editor initial={draft} account={account} close={() => setDraft(null)} />
  ) : null;
}

function Editor({
  initial,
  account,
  close,
}: {
  initial: Draft;
  account: string;
  close: () => void;
}) {
  const [mode, setMode] = useState(initial.mode);
  const [counts, setCounts] = useState<Partial<Record<Mode, string>>>({});
  const [book, setBook] = useState("");
  const [activity, setActivity] = useState("");
  const [unit, setUnit] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "failed" | "saving" | Result>(
    "idle",
  );
  const [, kind, fixed, defaultCount] = modes[mode];
  const reading = kind.startsWith("reading.");
  const custom = kind.startsWith("custom.");
  const count = counts[mode] ?? String(defaultCount);
  const amount = Number(count.replace(",", "."));
  const setCount = (v: string) => setCounts((prev) => ({ ...prev, [mode]: v }));
  const decimal = mode === "amount";
  const validCount =
    (decimal ? /^\d{1,9}([.,]\d{1,3})?$/ : /^\d{1,9}$/).test(count) &&
    amount > 0 &&
    amount <= 999999999;
  const valid =
    (fixed === null || validCount) &&
    (!custom || activity.trim()) &&
    (!decimal || unit.trim()) &&
    (mode !== "finished" || book.trim());
  const saving = status === "saving";
  const done = status === "Recorded" || status === "Queued";
  const pending = useRef<{
    signature: string;
    body: Record<string, unknown>;
  } | null>(null);
  useEffect(() => {
    if (!done) return;
    const timeout = setTimeout(close, 1050);
    return () => clearTimeout(timeout);
  }, [done, close]);

  async function submit() {
    if (!valid || saving || done) return;
    setStatus("saving");
    const fields = {
      kind,
      source: initial.widget ? "mac_widget" : "mac",
      ...(reading && book.trim() ? { book: book.trim() } : {}),
      ...(custom ? { activity: activity.trim() } : {}),
      ...(fixed === null ? {} : { amount, unit: fixed || unit.trim() }),
      ...(why?.trim() ? { why: why.trim() } : {}),
    };
    const signature = JSON.stringify(fields);
    if (pending.current?.signature !== signature)
      pending.current = {
        signature,
        body: {
          ...fields,
          operation_id: crypto.randomUUID(),
          occurred_at: new Date().toISOString(),
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      };
    try {
      const { body } = pending.current;
      const { kram, http } = platform();
      if (kram) setStatus(await kram.save(account, body));
      else {
        const reply = await http.request<{ ok: boolean }>({
          method: "POST",
          path: "/v1/connector-accounts/kram",
          body,
        });
        if (!reply?.ok) throw new Error();
        setStatus("Recorded");
      }
    } catch {
      setStatus("failed");
    }
  }
  function choice(
    value: Mode,
    label: string,
    active: boolean,
    icon?: React.ReactNode,
  ) {
    return (
      <Button
        type="button"
        key={value}
        variant="ghost"
        aria-pressed={active}
        onClick={() => setMode(value)}
      >
        {icon}
        {label}
      </Button>
    );
  }
  const options: Mode[] = reading
    ? ["pages", "finished", "day"]
    : custom
      ? ["once", "amount", "time"]
      : [];
  const Art = mode === "finished" ? Book : reading ? BookOpen : Leaf;
  const limit =
    mode === "time" ? 120 : mode === "push" ? 50 : mode === "pages" ? 60 : 100;
  const change = (n: number) =>
    setCount(
      String(
        Math.min(
          999999999,
          Math.max(
            decimal ? 0.001 : 1,
            Math.round(((Number.isFinite(amount) ? amount : 0) + n) * 1000) /
              1000,
          ),
        ),
      ),
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <DialogContent className="kram-sheet" showCloseButton={!saving}>
        <DialogTitle className="flex items-center gap-2">
          <Stamp className="size-5 text-action" />
          Kram
          <svg
            viewBox="0 0 84 44"
            className="ml-auto mr-7 h-9 w-20"
            aria-hidden
          >
            <circle cx="48" cy="17" r="14" fill="var(--vox-coral)" />
            <path
              d="M2 33 32 20 56 27 81 15V38H2Z"
              fill="var(--vox-text-muted)"
              opacity=".38"
            />
            <path
              d="M2 27 31 33 58 24 81 28V39H2Z"
              fill="var(--vox-action)"
              opacity=".64"
            />
            <path
              d="M2 29 26 35 60 37 81 31V41H2ZM8 14q6-1 8 3 2-5 7-5-6 3-7 8-2-4-8-6"
              fill="currentColor"
            />
          </svg>
        </DialogTitle>
        <DialogDescription className="sr-only">
          Record one action privately.
        </DialogDescription>
        {done ? (
          <div role="status" className="kram-stamp">
            {status}
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={saving} className="grid min-w-0 gap-3">
              <div className="kram-choices">
                {choice("push", "Push-ups", mode === "push", <Dumbbell />)}
                {choice("pages", "Reading", reading, <BookOpen />)}
                {choice("once", "Other", custom, <Plus />)}
              </div>
              {options.length > 0 && (
                <div className="kram-choices">
                  {options.map((k) => choice(k, modes[k][0], mode === k))}
                </div>
              )}
              {reading && (
                <Input
                  className="kram-title"
                  value={book}
                  aria-label="Book title"
                  placeholder={
                    mode === "finished" ? "Book title" : "Book title (optional)"
                  }
                  onChange={(e) => setBook(e.target.value)}
                  maxLength={256}
                  required={mode === "finished"}
                />
              )}
              {custom && (
                <Input
                  value={activity}
                  aria-label="What did you do?"
                  placeholder="What did you do?"
                  onChange={(e) => setActivity(e.target.value)}
                  maxLength={180}
                  required
                />
              )}
              {fixed !== null ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-lg"
                      aria-label="Decrease"
                      onClick={() => change(-1)}
                    >
                      <Minus />
                    </Button>
                    <div className="min-w-0 text-center">
                      <Input
                        aria-label="Amount"
                        className="kram-number"
                        data-long={count.length > 6}
                        inputMode={decimal ? "decimal" : "numeric"}
                        value={count}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setCount(e.target.value)}
                        maxLength={decimal ? 13 : 9}
                        aria-invalid={!validCount}
                      />
                      {decimal ? (
                        <Input
                          aria-label="Unit"
                          className="text-center"
                          value={unit}
                          placeholder="Unit"
                          maxLength={32}
                          onChange={(e) => setUnit(e.target.value)}
                        />
                      ) : (
                        <span className="text-muted-foreground">
                          {fixed}
                          {amount === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-lg"
                      aria-label="Increase"
                      onClick={() => change(1)}
                    >
                      <Plus />
                    </Button>
                  </div>
                  <input
                    type="range"
                    aria-label="Adjust amount"
                    className="kram-ruler"
                    min={decimal ? 0.001 : 1}
                    max={validCount ? Math.max(limit, amount) : limit}
                    value={validCount ? amount : 1}
                    step={decimal ? 0.001 : 1}
                    onChange={(e) =>
                      setCount(
                        decimal
                          ? String(
                              Math.max(
                                0.1,
                                Math.round(Number(e.target.value) * 10) / 10,
                              ),
                            )
                          : e.target.value,
                      )
                    }
                  />
                  {mode === "push" && (
                    <div className="kram-choices">
                      {[5, 10, 15, 20, 25].map((n) => (
                        <Button
                          key={n}
                          type="button"
                          variant="ghost"
                          aria-pressed={amount === n}
                          onClick={() => setCount(String(n))}
                        >
                          {n}
                        </Button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <Art
                  aria-hidden
                  className="mx-auto my-3 size-16 text-action"
                  strokeWidth={1.2}
                />
              )}
              {fixed !== null && !validCount && (
                <p role="alert" className="text-destructive text-xs">
                  {decimal
                    ? "Use a positive amount with up to three decimal places."
                    : "Enter a positive whole number."}
                </p>
              )}
              {why === null ? (
                <Button
                  className="justify-self-start text-muted-foreground"
                  type="button"
                  variant="ghost"
                  onClick={() => setWhy("")}
                >
                  <Plus />
                  Add a why
                </Button>
              ) : (
                <Input
                  autoFocus
                  aria-label="Why it matters"
                  placeholder="Why it matters (optional)"
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  maxLength={512}
                />
              )}
              {status === "failed" && (
                <p role="alert" className="text-destructive">
                  Couldn’t save. Check your account and try again.
                </p>
              )}
              <div className="border-t border-dashed pt-4">
                <Button
                  type="submit"
                  disabled={!valid || saving}
                  className="w-full"
                  size="lg"
                >
                  <Stamp />
                  {saving ? "Saving…" : "Record"}
                </Button>
              </div>
            </fieldset>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
