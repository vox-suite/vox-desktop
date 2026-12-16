import { useId } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { setThemePref, useThemePref } from "@/lib/theme";
import { VoxLogo } from "../vox-logo";

const modes = [
  ["auto", "Auto", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;

function WorkspacePreview({ theme }: { theme: "light" | "dark" }) {
  return (
    <span className="settings-mini" data-theme={theme}>
      <span className="settings-mini-rail">
        <span>
          <i />
          <i />
          <i />
        </span>
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="settings-mini-main">
        <span className="settings-mini-orbit" />
        <span className="settings-mini-dock">
          <i />
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}

export function ThemePicker() {
  const mode = useThemePref();
  const name = useId();
  return (
    <fieldset className="settings-modes">
      <legend className="sr-only">Theme</legend>
      {modes.map(([value, label, Icon]) => (
        <label key={value}>
          <input
            className="sr-only"
            type="radio"
            name={name}
            checked={mode === value}
            value={value}
            onChange={() => setThemePref(value)}
          />
          <span aria-hidden className="settings-preview">
            {value !== "dark" && <WorkspacePreview theme="light" />}
            {value !== "light" && <WorkspacePreview theme="dark" />}
            <VoxLogo size={44} className="settings-mini-logo" />
          </span>
          <span className="settings-mode-caption">
            <Icon aria-hidden /> {label}
            <span aria-hidden>
              {mode === value && <Check strokeWidth={3} />}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
