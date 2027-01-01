import { isTauri } from "@tauri-apps/api/core";
import {
  deviceIO,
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
