import { useSyncExternalStore } from "react";

export type Widgets = { spending: boolean; meetings: boolean; kram: boolean };
export type Totals = {
  as_of: string;
  spending_minor: number | null;
  currency: string;
  meeting_seconds: number | null;
  spending_error: boolean;
  meetings_error: boolean;
};
export type Surface = Widgets & {
  spendingTotals: Totals | null | undefined;
  meetingTotals: Totals | null | undefined;
};

const changed = "vox-home-widgets";
function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useWidgets(account: string) {
  const key = "vox.home.widgets.v1." + account;
  const saved = useSyncExternalStore(subscribe, () =>
    localStorage.getItem(key),
  );
  const spending = saved?.[0] !== "0";
  const meetings = saved?.[1] !== "0";
  const kram = saved?.[2] !== "0";
  function save(next: Widgets) {
    localStorage.setItem(
      key,
      [next.spending, next.meetings, next.kram].map(Number).join(""),
    );
    window.dispatchEvent(new Event(changed));
  }
  return { spending, meetings, kram, save };
}
