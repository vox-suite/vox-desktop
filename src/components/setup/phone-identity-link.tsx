import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getPhoneLink,
  updatePhoneLink,
  type PhoneLink,
} from "./core-connector-accounts";

export function PhoneIdentityLink() {
  const [link, setLink] = useState<PhoneLink>();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getPhoneLink()
      .then((result) => {
        if (active) setLink(result);
      })
      .catch(() => {
        if (active) setError("Couldn’t load your phone settings.");
      });
    return () => {
      active = false;
    };
  }, [retry]);
  const confirm = Boolean(link?.pending && !replace);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await updatePhoneLink(
        confirm ? { code: value.trim() } : { number: value.trim() },
      );
      setLink(await getPhoneLink());
      setValue("");
      setReplace(false);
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
  return (
    <details className="mt-5 border-t pt-3 text-sm">
      <summary className="cursor-pointer">Phone calls</summary>
      <p className="my-2">
        {link?.verified
          ? `Calls from the number ending in ${link.verified} use this identity.`
          : "Verify your calling number to use this identity on the phone."}
      </p>
      {link && (
        <form onSubmit={submit} className="grid gap-2">
          <fieldset className="grid gap-2" disabled={busy}>
            <label>
              {confirm
                ? `Code sent to •••• ${link.pending}`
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
    </details>
  );
}
