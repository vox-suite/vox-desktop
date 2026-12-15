import { useId } from "react";
import { Check } from "lucide-react";
import { accents, setAccent, useAccent } from "@/lib/theme";

const names = { blue: "Blue", red: "Red", orange: "Orange" };

export function AccentPicker() {
  const accent = useAccent();
  const name = useId();
  return (
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">Accent color</legend>
      {accents.map((value) => (
        <label key={value} className="relative cursor-pointer">
          <input
            type="radio"
            className="peer sr-only"
            name={name}
            checked={accent === value}
            value={value}
            onChange={() => setAccent(value)}
          />
          <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted peer-checked:bg-selected peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
            <span
              className="grid size-4 place-items-center rounded-full"
              style={{ background: `var(--swatch-${value})` }}
            >
              {accent === value && (
                <Check
                  aria-hidden
                  className="size-3 text-shade"
                  strokeWidth={3}
                />
              )}
            </span>
            {names[value]}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
