import { useRef, useState, type ReactNode } from "react";
import { Blueprint } from "@/features/blueprint/document";
import { BlueprintContext } from "@/features/blueprint/session";

export function BlueprintWorkspace({
  expand,
  children,
  activeCall,
}: {
  expand: () => void;
  children: ReactNode;
  activeCall: boolean;
}) {
  const [items, setItems] = useState(() => [new Blueprint()]);
  const [document, activate] = useState(items[0]);
  // Serialize detach/attach across different page instances on the same socket.
  const queue = useRef(Promise.resolve());
  const [call, setCall] = useState({ activeCall });
  if (call.activeCall !== activeCall) setCall({ activeCall });
  function create() {
    const next = new Blueprint();
    setItems([...items, next]);
    activate(next);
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
        sessions: { items, activate, create, close, queue, call },
      }}
    >
      {children}
    </BlueprintContext.Provider>
  );
}
