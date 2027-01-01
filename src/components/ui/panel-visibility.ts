import { createContext, useContext, useLayoutEffect } from "react";

export const PanelVisibility = createContext<((delta: number) => void) | null>(
  null,
);

export function useVisiblePanel(visible: boolean) {
  const register = useContext(PanelVisibility);
  useLayoutEffect(() => {
    if (!visible || !register) return;
    register(1);
    return () => register(-1);
  }, [visible, register]);
}
