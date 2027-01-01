import { useAccent } from "@/lib/theme";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { platform } from "@/platform";
import { ActionGlyph } from "./action-glyph";
import { paths } from "./action-paths";
import { ActionWheel } from "./action-wheel";
import { types, type Mode } from "./action-modes";
import "./kram.css";

type Action = {
  id: string;
  icon: string;
  name: string;
  mode: Mode;
  why: string;
  options: string[];
  unit: string;
  last_at?: string | null;
};
const icons = Object.keys(paths);

const base = "/v1/connector-accounts/kram/";
function latest(iso?: string | null) {
  if (!iso) return "Not yet";
  const now = new Date(),
    day = new Date(iso);
  if (day.toDateString() === now.toDateString()) return "Today";
  now.setDate(now.getDate() - 1);
  return day.toDateString() === now.toDateString()
    ? "Yesterday"
    : day.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: day.getFullYear() === now.getFullYear() ? undefined : "numeric",
      });
}
function Dial({
  index,
  onChange,
}: {
  index: number;
  onChange: (index: number) => void;
}) {
  const keys = icons;
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const moved = useRef(false);
  const turn = (step: number) =>
    onChange((index + (step % keys.length) + keys.length) % keys.length);
  useEffect(() => {
    const node = ref.current!;
    let distance = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      distance += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(distance) >= 40) {
        turn(Math.sign(distance));
        distance = 0;
      }
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  });
  return (
    <div
      ref={ref}
      className="action-dial"
      role="group"
      aria-label="Action icon"
      onKeyDown={(e) => {
        if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
          e.preventDefault();
          turn(e.key === "ArrowRight" ? 1 : -1);
          requestAnimationFrame(() =>
            ref.current
              ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
              ?.focus(),
          );
        }
      }}
      onPointerDown={(e) => {
        drag.current = e.clientX;
        moved.current = false;
      }}
      onPointerMove={(e) => {
        if (drag.current === null || !e.buttons) return;
        const delta = drag.current - e.clientX;
        if (Math.abs(delta) > 38) {
          e.currentTarget.setPointerCapture(e.pointerId);
          moved.current = true;
          drag.current = e.clientX;
          turn(Math.sign(delta));
        }
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {[-3, -2, -1, 0, 1, 2, 3].map((step) => {
        const key = keys[(index + step + keys.length) % keys.length];
        const label = key;
        return (
          <button
            key={key}
            type="button"
            title={label}
            aria-label={label}
            className={!step ? "vox-glass-icon" : undefined}
            aria-pressed={!step}
            onClick={(e) => {
              if (!moved.current || e.detail === 0) turn(step);
            }}
            style={{
              left: 50 + step * 14 + "%",
              top: 42,
              opacity: 1 - Math.abs(step) * 0.19,
            }}
          >
            <ActionGlyph name={key} size={step ? 21 : 28} />
          </button>
        );
      })}
    </div>
  );
}

function Creator({
  save,
  cancel,
  busy,
}: {
  save: (a: Action) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [index, setIndex] = useState(0),
    [type, setType] = useState(0);
  const [name, setName] = useState(""),
    [why, setWhy] = useState(""),
    [unit, setUnit] = useState(""),
    [labels, setLabels] = useState("");
  const mode = types[type];
  const options =
    mode === "pick"
      ? labels
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const valid =
    !!name.trim() &&
    (mode !== "measure" || !!unit.trim()) &&
    (mode !== "pick" ||
      (options.length >= 2 &&
        options.length <= 24 &&
        new Set(options).size === options.length &&
        options.every((s) => s.length <= 64)));
  return (
    <form
      className="action-studio"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy)
          save({
            id,
            icon: icons[index],
            mode,
            name: name.trim(),
            why: why.trim(),
            unit: mode === "measure" ? unit.trim() : "",
            options,
          });
      }}
    >
      <div className="action-toolbar">
        <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
        <h2 className="vox-section-title">New action</h2>
        <Button disabled={!valid || busy} type="submit">
          Add action
        </Button>
      </div>
      <Dial index={index} onChange={setIndex} />
      <Input
        className="action-name"
        aria-label="Action name"
        placeholder="Name your action"
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Input
        className="action-why"
        aria-label="Why it matters"
        placeholder="Why it matters · optional"
        maxLength={512}
        value={why}
        onChange={(e) => setWhy(e.target.value)}
      />
      {mode === "measure" && (
        <Input
          aria-label="Unit"
          placeholder="Unit of measure"
          maxLength={24}
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        />
      )}
      {mode === "pick" && (
        <Input
          aria-label="Labels"
          placeholder="2–24 unique labels, separated by commas"
          value={labels}
          onChange={(e) => setLabels(e.target.value)}
        />
      )}
      <ActionWheel onChange={setType} />
    </form>
  );
}

export function KramButton() {
  return (
    <Button
      type="button"
      variant="glass"
      size="sm"
      onClick={() => window.dispatchEvent(new Event("vox-kram"))}
    >
      <ActionGlyph name="spark" />
      Actions
    </Button>
  );
}
export function KramCapture({ account }: { account: string }) {
  const [open, setOpen] = useState(false);
  const accent = useAccent();
  useEffect(() => {
    void platform().kram?.refresh?.();
  }, [accent, account]);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("vox-kram", show);
    const off = platform().kram?.onOpen(show);
    return () => {
      off?.();
      window.removeEventListener("vox-kram", show);
    };
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="kram-sheet">
        <DialogTitle>Actions</DialogTitle>
        <DialogDescription className="sr-only">
          Record one action
        </DialogDescription>
        <Actions account={account} />
      </DialogContent>
    </Dialog>
  );
}

export function Actions({
  account,
  settings = false,
}: {
  account: string;
  settings?: boolean;
}) {
  const [items, setItems] = useState<Action[] | null>(null),
    [create, setCreate] = useState(false),
    [busy, setBusy] = useState(true),
    [message, setMessage] = useState("");
  const [selected, select] = useState<Action | null>(null);
  const [hide, setHide] = useState<string | null>(null);
  function load(change?: object) {
    setBusy(true);
    setMessage("");
    return fetchActions(change);
  }
  async function fetchActions(change?: object, signal?: AbortSignal) {
    try {
      const { actions } = await platform().http.request<{ actions: Action[] }>({
        method: change ? "POST" : "GET",
        path: base + "actions",
        body: change,
      });
      if (signal?.aborted) return;
      if (!Array.isArray(actions)) throw Error();
      setItems(actions);
      setCreate(false);
      setHide(null);
      if (change) void platform().kram?.refresh?.();
    } catch {
      if (signal?.aborted) return;
      setMessage(
        change ? "Couldn’t save changes. Try again." : "Couldn’t load actions.",
      );
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void fetchActions(undefined, controller.signal);
    return () => controller.abort();
  }, [account]);
  if (selected)
    return (
      <RecordAction
        item={selected}
        account={account}
        back={() => select(null)}
        done={(result) => {
          select(null);
          setMessage(result);
          if (result === "Recorded")
            setItems(
              items?.map((a) =>
                a.id === selected.id
                  ? { ...a, last_at: new Date().toISOString() }
                  : a,
              ) ?? null,
            );
        }}
      />
    );
  return (
    <section className="actions-panel">
      {settings && !create && (
        <div className="flex items-center justify-between gap-3">
          <h2 className="vox-section-title">Actions</h2>
          {items && (
            <Button variant="glass" size="sm" onClick={() => setCreate(true)}>
              <Plus />
              New action
            </Button>
          )}
        </div>
      )}
      {create ? (
        <Creator
          busy={busy}
          save={(add) => load({ add })}
          cancel={() => {
            setMessage("");
            setCreate(false);
          }}
        />
      ) : !items ? (
        busy ? (
          <p>Loading…</p>
        ) : (
          <Button onClick={() => load()}>Retry</Button>
        )
      ) : items.length === 0 ? (
        <div className="action-empty">
          <ActionGlyph name="spark" size={34} />
          <strong>No actions yet</strong>
          <p>
            {settings
              ? "Create one to put it on your widget."
              : "Add one in Settings → Actions."}
          </p>
        </div>
      ) : (
        <div className="action-list">
          {items.map((a) => (
            <div className="action-row" key={a.id}>
              <button
                type="button"
                onClick={() => {
                  setMessage("");
                  select(a);
                }}
              >
                <span className="vox-glass-icon">
                  <ActionGlyph name={a.icon} size={23} />
                </span>
                <b>{a.name}</b>
                <small>{latest(a.last_at)}</small>
                <ChevronRight size={15} />
              </button>
              {settings &&
                (hide === a.id ? (
                  <>
                    <Button
                      disabled={busy}
                      onClick={() => load({ hide: a.id })}
                      variant="glass"
                      size="sm"
                    >
                      Hide
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setHide(null)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    aria-label={"Hide " + a.name}
                    size="icon"
                    onClick={() => setHide(a.id)}
                  >
                    <X />
                  </Button>
                ))}
            </div>
          ))}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

function RecordAction({
  item: a,
  account,
  back,
  done,
}: {
  item: Action;
  account: string;
  back: () => void;
  done: (v: string) => void;
}) {
  const [value, set] = useState(a.mode === "pick" ? "0" : "1"),
    [busy, setBusy] = useState(false),
    [failed, fail] = useState(false);
  const n = Number(value),
    pick = a.mode === "pick",
    mark = a.mode === "mark";
  const pending = useRef<Record<string, unknown> | null>(null);
  const valid =
    pick ||
    mark ||
    (/^[0-9]+(\.[0-9]{1,3})?$/.test(value) &&
      n > 0 &&
      n <= 999999999 &&
      (a.mode === "measure" || Number.isInteger(n)));
  async function record() {
    if (busy || !valid) return;
    setBusy(true);
    pending.current ??= {
      action_id: a.id,
      operation_id: crypto.randomUUID(),
      occurred_at: new Date().toISOString(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      source: "mac",
      value: mark ? null : n,
    };
    try {
      const { kram, http } = platform();
      if (kram) done(await kram.save(account, pending.current));
      else if (
        (
          await http.request<{ ok: boolean }>({
            method: "POST",
            path: base + "finish",
            body: pending.current,
          })
        ).ok
      )
        done("Recorded");
      else throw Error();
    } catch {
      fail(true);
      setBusy(false);
    }
  }
  return (
    <div className="action-studio">
      <ActionGlyph name={a.icon} size={36} />
      <strong>{a.name}</strong>
      <p>{a.why}</p>
      {!mark && (
        <div className="action-buttons">
          <Button
            variant="glass"
            disabled={busy || failed}
            aria-label="Decrease"
            onClick={() =>
              set(
                String(
                  pick
                    ? (n + a.options.length - 1) % a.options.length
                    : Math.max(0, n - 1),
                ),
              )
            }
          >
            <Minus />
          </Button>
          {pick ? (
            <b>{a.options[n]}</b>
          ) : (
            <Input
              aria-label="Amount"
              inputMode="decimal"
              disabled={busy || failed}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          )}
          <Button
            variant="glass"
            disabled={busy || failed}
            aria-label="Increase"
            onClick={() =>
              set(String(pick ? (n + 1) % a.options.length : n + 1))
            }
          >
            <Plus />
          </Button>
        </div>
      )}
      <p>{a.mode === "time" ? "minutes" : a.unit}</p>
      <div className="action-buttons">
        <Button disabled={busy} variant="ghost" onClick={back}>
          <ChevronLeft />
          Back
        </Button>
        <Button disabled={busy || !valid} onClick={record}>
          {failed ? "Retry" : "Record"}
        </Button>
      </div>
    </div>
  );
}
