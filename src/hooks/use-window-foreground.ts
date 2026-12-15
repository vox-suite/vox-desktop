import { createContext, useEffect, useState } from "react";
import { platform } from "@/platform";

export const WindowForegroundContext = createContext(true);

export function useWindowForeground() {
  const [foreground, setForeground] = useState(
    () => !document.hidden && document.hasFocus(),
  );

  useEffect(() => {
    let active = true;
    let nativeFocus: boolean | undefined;
    let unsubscribe: (() => void) | undefined;

    const update = () => {
      if (active)
        setForeground(!document.hidden && (nativeFocus ?? document.hasFocus()));
    };

    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    void platform()
      .window?.subscribeFocus((focused) => {
        nativeFocus = focused;
        update();
      })
      .then((unlisten) => {
        if (active) unsubscribe = unlisten;
        else unlisten();
      })
      .catch(() => {
        nativeFocus = undefined;
        update();
      });

    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return foreground;
}
