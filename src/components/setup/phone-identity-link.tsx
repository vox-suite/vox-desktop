import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getPhoneLink,
  updatePhoneLink,
  type PhoneLink,
} from "./core-connector-accounts";

export function PhoneIdentityLink({
  onVerified,
  inline = false,
}: { onVerified?: () => void; inline?: boolean } = {}) {
  const [link, setLink] = useState<PhoneLink>();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getPhoneLink()
      .then((result) => {
        if (active) {
          setLink(result);
          if (result.verified) onVerified?.();
        }
      })
      .catch(() => {
        if (active) setError("Couldn’t load your phone settings.");
      });
    return () => {
      active = false;
    };
  }, [onVerified, retry]);
  const confirm = Boolean(link?.pending && !replace);
  const showForm =
    !!link && (!inline || !link.verified || !!link.pending || editing);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await updatePhoneLink(
        confirm ? { code: value.trim() } : { number: value.trim() },
      );
      const result = await getPhoneLink();
      setLink(result);
      if (result.verified) onVerified?.();
      setValue("");
      setReplace(false);
      if (confirm) setEditing(false);
    } catch {
      setError(
        confirm
          ? "Couldn’t confirm the code. Check it or request another."
          : "Couldn’t send a code. Check the number and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const content = (
    <>
      {inline && link?.verified ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium tabular-nums">
              •••• {link.verified}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Verified for Vox calls
            </p>
          </div>
          {!showForm && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditing(true)}
            >
              Change number
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {!link && !error
            ? "Checking your number…"
            : link?.verified
              ? `Calls from the number ending in ${link.verified} use this account.`
              : "Verify your calling number by SMS to use Vox on the phone."}
        </p>
      )}
      {showForm && (
        <form onSubmit={submit} className="mt-4 grid gap-2">
          <fieldset className="grid gap-2" disabled={busy}>
            <label>
              {confirm
                ? `Code sent to •••• ${link.pending}`
                : link.verified
                  ? "New phone number"
                  : "Account phone number"}
              <Input
                key={String(confirm)}
                required
                type={confirm ? "text" : "tel"}
                inputMode={confirm ? "numeric" : "tel"}
                autoComplete={confirm ? "one-time-code" : "tel"}
                pattern={confirm ? "[0-9]{4,10}" : "\\+[1-9][0-9]{1,14}"}
                placeholder={confirm ? "" : "+14155550123"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <Button variant="outline" disabled={busy}>
              {confirm ? "Verify code" : "Send verification code"}
            </Button>
            {inline && link?.verified && editing && !confirm && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setValue("");
                  setError("");
                }}
              >
                Cancel
              </Button>
            )}
            {confirm && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setReplace(true);
                  setValue("");
                  setError("");
                }}
              >
                Request another code
              </Button>
            )}
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!link && error && (
        <Button
          variant="outline"
          onClick={() => {
            setError("");
            setRetry((n) => n + 1);
          }}
        >
          Retry
        </Button>
      )}
    </>
  );
  return onVerified || inline ? (
    <div className="text-sm">{content}</div>
  ) : (
    <details className="mt-5 border-t pt-3 text-sm">
      <summary className="cursor-pointer">Phone calls</summary>
      {content}
    </details>
  );
}
