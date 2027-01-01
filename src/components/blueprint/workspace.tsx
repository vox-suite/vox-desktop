import { isTauri } from "@tauri-apps/api/core";
import {
  deviceIO,
  localList,
  reopen,
  trackLocal,
  type DeviceIO,
} from "@/features/blueprint/recovery";
import { useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import { Blueprint } from "@/features/blueprint/document";
import { BlueprintContext } from "@/features/blueprint/session";

function SheetSaver({
  sheet,
  device,
}: {
  sheet: Blueprint;
  device?: DeviceIO;
}) {
  useEffect(() => device && trackLocal(sheet, device), [sheet, device]);
  return null;
}

export function BlueprintWorkspace({
  account,
  storage,
  expand,
  children,
  activeCall,
}: {
  expand: () => void;
  children: ReactNode;
  activeCall: boolean;
  account?: string;
  storage?: DeviceIO;
}) {
  const [items, setItems] = useState(() => [new Blueprint()]);
  const [document, activate] = useState(items[0]);
  const device = useMemo(
    () => storage ?? (account && isTauri() ? deviceIO(account) : undefined),
    [account, storage],
  );
  const [initial] = useState(document);
  useEffect(() => {
    if (!device || initial !== document || items.length !== 1) return;
    let canceled = false;
    const token = initial.snapshot().token;
    const untouched = () =>
      !canceled &&
      initial.snapshot().token === token &&
      !initial.snapshot().busy &&
      !initial.view.draft &&
      initial.snapshot().local === "idle" &&
      !initial.snapshot().messages.length;
    void (async () => {
      const [last] = await localList(device);
      if (!last || !untouched()) return;
      const saved = await reopen(device, last.id);
      if (untouched()) {
        setItems([saved]);
        activate(saved);
      }
    })().catch(() => {
      if (untouched())
        initial.notice(
          "Couldn’t reopen your last session. Choose another in Sessions.",
        );
    });
    return () => {
      canceled = true;
    };
  }, [initial, document, device, items]);
  // Serialize detach/attach across different page instances on the same socket.
  const queue = useRef(Promise.resolve());
  const [call, setCall] = useState({ activeCall });
  if (call.activeCall !== activeCall) setCall({ activeCall });
  function create() {
    open(new Blueprint());
  }
  function open(next: Blueprint) {
    const existing = items.find((doc) => doc.id === next.id);
    if (!existing) setItems((current) => [...current, next]);
    activate(existing ?? next);
  }
  function close() {
    const index = items.indexOf(document);
    const rest = items.filter((item) => item !== document);
    if (!rest.length) rest.push(new Blueprint());
    setItems(rest);
    activate(rest[Math.max(0, index - 1)]);
  }
  return (
    <BlueprintContext.Provider
      value={{
        document,
        expand,
        sessions: {
          items,
          activate,
          create,
          close,
          queue,
          call,
          device,
          open,
        },
      }}
    >
      {device &&
        items.map((sheet) => (
          <SheetSaver key={sheet.id} sheet={sheet} device={device} />
        ))}
      {children}
    </BlueprintContext.Provider>
  );
}
