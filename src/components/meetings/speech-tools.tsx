import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  blendedRate,
  clipAudio,
  estimatedCost,
  wordErrorRate,
  words,
} from "@/features/meetings/benchmark";
import type {
  Comparison,
  SpeechToolsPort,
  VoiceProfile,
} from "@/features/meetings/types";

type Props = { port: SpeechToolsPort; accountId: string };
const note = "text-xs leading-relaxed text-muted-foreground";

export function SpeechTools(props: Props) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="glass">
          Speech tools
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] [--vox-glass-panel:var(--vox-modal)] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Speech tools</DialogTitle>
          <DialogDescription>
            Manage familiar voices or compare transcripts from a short clip.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="voices" className="min-w-0 gap-4">
          <TabsList className="w-full" aria-label="Speech tools">
            <TabsTrigger value="voices">Saved voices</TabsTrigger>
            <TabsTrigger value="compare">Benchmark</TabsTrigger>
          </TabsList>
          <TabsContent value="voices">
            <Voices {...props} />
          </TabsContent>
          <TabsContent value="compare">
            <Benchmark {...props} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function ClipInput({
  label,
  onChange,
}: {
  label: string;
  onChange: (f?: File) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5">
      {label}
      <Input
        type="file"
        accept="audio/*"
        onChange={(e) => onChange(e.target.files?.[0])}
      />
    </label>
  );
}

function Voices({ port, accountId }: Props) {
  const [voices, setVoices] = useState<VoiceProfile[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [clip, setClip] = useState<File>();
  const [consent, setConsent] = useState(false);
  const [forget, setForget] = useState("");
  const [revision, reset] = useState(0);
  useEffect(() => {
    let live = true;
    port.profiles(accountId, { kind: "list" }).then(
      (list) => {
        if (live) setVoices(list);
      },
      (e) => {
        if (live) setError(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [port, accountId]);

  async function change(id?: string) {
    if (busy || !voices || (!id && (!consent || !clip || !name.trim()))) return;
    setBusy(
      id
        ? "Removing voice…"
        : "Checking the local model and learning this voice…",
    );
    setError("");
    try {
      if (id) {
        setVoices(await port.profiles(accountId, { kind: "forget", id }));
        setForget("");
      } else if (clip) {
        const audio = await clipAudio(clip, 8, 30);
        setVoices(
          await port.profiles(accountId, {
            kind: "enroll",
            name: name.trim(),
            audio,
            consent,
          }),
        );
        setClip(undefined);
        setName("");
        setConsent(false);
        reset((x) => x + 1);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4">
      <p className={note}>
        Vox saves a voiceprint and name in this Mac’s Keychain for your account.
        Only matched names sync with future transcripts. Forgetting a voice
        stops future matching and leaves past transcripts unchanged.
      </p>
      <div aria-live="polite">
        {!voices && !error && "Checking saved voices…"}
        {voices?.length === 0 && <p>No voices saved</p>}
        {voices?.map((v) => (
          <div
            key={v.id}
            className="flex flex-wrap items-center gap-2 border-b border-line py-1.5"
          >
            <span className="min-w-0 flex-1 wrap-anywhere">{v.name}</span>
            {forget === v.id && (
              <Button variant="ghost" size="sm" onClick={() => setForget("")}>
                Cancel
              </Button>
            )}
            <Button
              size="sm"
              variant={forget === v.id ? "destructive" : "outline"}
              disabled={!!busy}
              aria-label={
                (forget === v.id ? "Confirm forget " : "Forget ") + v.name
              }
              onClick={() =>
                forget === v.id ? void change(v.id) : setForget(v.id)
              }
            >
              {forget === v.id ? "Confirm forget" : "Forget"}
            </Button>
          </div>
        ))}
      </div>
      <fieldset disabled={!!busy || !voices} className="min-w-0 space-y-3">
        <label className="grid gap-1.5">
          Speaker name
          <Input
            value={name}
            maxLength={96}
            placeholder="Display name"
            onChange={(e) => {
              setName(e.target.value);
              setConsent(false);
            }}
          />
        </label>
        <ClipInput
          key={revision}
          label="One speaker only · 8–30 seconds"
          onChange={(f) => {
            setClip(f);
            setConsent(false);
          }}
        />
        <p className={note}>
          Choose clear speech without music or other voices. The sample stays on
          this device. Vox downloads TitaNet (101 MB) if needed.
        </p>
        <label className="flex items-start gap-2">
          <input
            className="mt-1"
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          I have this speaker’s explicit consent to save their voiceprint and
          identify them in future meetings.
        </label>
        <Button
          disabled={!clip || !name.trim() || !consent}
          onClick={() => void change()}
        >
          Save voice
        </Button>
      </fieldset>
      {busy && (
        <p role="status" className={note}>
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Benchmark({ port, accountId }: Props) {
  const [clip, setClip] = useState<File>();
  const [reference, setReference] = useState("");
  const [rate, setRate] = useState(String(blendedRate));
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<Comparison>();
  const run = useRef<string | null>(null);
  const [showForm, setShowForm] = useState(true);
  useEffect(
    () => () => {
      const id = run.current;
      run.current = null;
      if (id) void port.cancel(id).catch(() => {});
    },
    [port],
  );
  const results = useRef<HTMLElement>(null);
  useEffect(() => {
    if (result) results.current?.focus();
  }, [result]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const validRate =
    rate.trim() !== "" && Number.isFinite(Number(rate)) && Number(rate) >= 0;
  const valid = !!clip && consent && words(reference).length > 0 && validRate;
  async function compare() {
    if (!valid || !clip || busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    const id = crypto.randomUUID();
    run.current = id;
    try {
      const audio = await clipAudio(clip, 1, 60);
      if (run.current !== id) return;
      const comparison = await port.compare(accountId, audio, consent, id);
      if (run.current !== id) return;
      setShowForm(false);
      setResult(comparison);
    } catch (e) {
      setError(String(e));
    } finally {
      run.current = null;
      setBusy(false);
      setConsent(false);
    }
  }
  return (
    <div className="space-y-4">
      {result && (
        <Button
          size="sm"
          variant="outline"
          aria-expanded={showForm}
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? "Hide inputs" : "Review inputs or run again"}
        </Button>
      )}
      <fieldset
        hidden={!showForm}
        disabled={busy}
        className="min-w-0 space-y-3"
      >
        <ClipInput
          label="Test audio · 1–60 seconds"
          onChange={(f) => {
            setClip(f);
            setConsent(false);
            setResult(undefined);
            setReference("");
          }}
        />
        <label className="grid gap-1.5">
          Reference transcript
          <Textarea
            className="max-h-36"
            value={reference}
            maxLength={6000}
            onChange={(e) => setReference(e.target.value)}
            placeholder="Type exactly what was said, without speaker labels."
          />
        </label>
        <label className="flex flex-wrap items-center justify-between gap-2">
          Gemini estimate (USD per minute)
          <Input
            className="w-28 tabular-nums"
            type="number"
            min="0"
            step="any"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        <p className={note}>
          Use English speech for a fair comparison. Gemini may translate other
          languages. The reference stays here. Vox may download Whisper Base
          (148 MB). No meeting is created.
        </p>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          I have permission to send this clip through Vox Core to Gemini for
          this test. Usage charges may apply.
        </label>
        <Button disabled={!valid || busy} onClick={() => void compare()}>
          Compare transcripts
        </Button>
      </fieldset>
      {busy && (
        <p role="status" className={note}>
          Preparing Whisper and comparing both engines. This may take a few
          minutes. Closing this tab stops pending work. Audio already sent
          cannot be recalled.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {result && (
        <section
          ref={results}
          tabIndex={-1}
          aria-live="polite"
          aria-label="Benchmark results"
          className="space-y-3 border-t border-line pt-3 outline-none"
        >
          <h3 className="font-medium">
            {result.seconds.toFixed(1)} seconds of audio ·{" "}
            {words(reference).length} reference words
          </h3>
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr>
                {["Engine", "Word error", "Time", "Est. fee"].map((t) => (
                  <th className="pb-2" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["whisper", "gemini"] as const).map((engine) => {
                const row = result[engine];
                const wer = row && wordErrorRate(reference, row.text);
                return (
                  <tr key={engine} className="border-t border-line">
                    <th className="py-2 font-medium">
                      {engine === "whisper" ? "Whisper" : "Gemini"}
                    </th>
                    <td>{wer == null ? "—" : (wer * 100).toFixed(1) + "%"}</td>
                    <td>
                      {row ? (row.elapsed_ms / 1000).toFixed(2) + " s" : "—"}
                    </td>
                    <td>
                      {!row
                        ? "—"
                        : engine === "whisper"
                          ? "$0"
                          : validRate
                            ? "$" +
                              estimatedCost(
                                result.seconds,
                                Number(rate),
                              ).toFixed(5)
                            : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className={note}>
            Lower word error is better. Time includes local startup or the
            network round trip, excluding downloads. Fees estimate API usage
            only, excluding translation and device costs.
          </p>
          {!result.gemini && (
            <p role="alert" className="text-warning">
              Gemini did not return a result. Check your connection and account
              before retrying.
            </p>
          )}
          {(
            [
              ["Whisper Base", result.whisper],
              ["Gemini", result.gemini],
            ] as const
          ).map(
            ([title, row]) =>
              row && (
                <details key={title}>
                  <summary className="cursor-pointer">
                    {title} transcript
                  </summary>
                  <p className="mt-2 select-text wrap-anywhere text-reading">
                    {row.text || "No speech detected"}
                  </p>
                </details>
              ),
          )}
        </section>
      )}
    </div>
  );
}
