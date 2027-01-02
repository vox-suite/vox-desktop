import { isTauri } from "@tauri-apps/api/core";
import {
  deviceIO,
  trackLocal,
  type DeviceIO,
} from "@/features/blueprint/recovery";
import { useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import { autosave } from "@/features/blueprint/library";
import { Blueprint } from "@/features/blueprint/document";
import { BlueprintContext } from "@/features/blueprint/session";

function SheetSaver({
  sheet,
  device,
  cloud,
}: {
  sheet: Blueprint;
  device?: DeviceIO;
  cloud: boolean;
}) {
  useEffect(() => device && trackLocal(sheet, device), [sheet, device]);
  useEffect(() => (cloud ? autosave(sheet) : undefined), [sheet, cloud]);
  return null;
}

export function BlueprintWorkspace({
  persistent = false,
  account,
  storage,
  expand,
  children,
  activeCall,
}: {
  expand: () => void;
  children: ReactNode;
  activeCall: boolean;
  persistent?: boolean;
  account?: string;
  storage?: DeviceIO;
}) {
  const [items, setItems] = useState(() => [new Blueprint()]);
  const [document, activate] = useState(items[0]);
  const device = useMemo(
    () => storage ?? (account && isTauri() ? deviceIO(account) : undefined),
    [account, storage],
  );
  // Serialize detach/attach across different page instances on the same socket.
  const queue = useRef(Promise.resolve());
  const [call, setCall] = useState({ activeCall });
  if (call.activeCall !== activeCall) setCall({ activeCall });
  function create() {
    const next = new Blueprint();
    next.setTool("pen");
    open(next);
  }
  function open(next: Blueprint) {
    const existing = items.find((doc) => doc.id === next.id);
    if (!existing) setItems((current) => [...current, next]);
    else if (existing !== next)
      setItems((current) =>
        current.map((item) => (item === existing ? next : item)),
      );
    activate(next);
  }
  function close() {
    remove(document.id);
  }
  function remove(id: string) {
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return;
    const rest = items.filter((item) => item.id !== id);
    if (!rest.length) rest.push(new Blueprint());
    setItems(rest);
    if (document.id === id) activate(rest[Math.max(0, index - 1)]);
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
          remove,
          queue,
          call,
          persistent,
          device,
          open,
        },
      }}
    >
      {(persistent || device) &&
        items.map((sheet) => (
          <SheetSaver
            key={sheet.id}
            sheet={sheet}
            device={device}
            cloud={persistent}
          />
        ))}
      {children}
    </BlueprintContext.Provider>
  );
}
