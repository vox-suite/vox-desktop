import { useId } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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

export function AccentMenu() {
  const accent = useAccent();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Accent color, ${names[accent]}`}
          title="Change accent color"
        >
          <span
            aria-hidden
            className="size-3.5 rounded-full ring-1 ring-border ring-offset-2 ring-offset-sidebar"
            style={{ background: `var(--swatch-${accent})` }}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Choose accent color"
        side="top"
        align="start"
        className="w-fit max-w-[calc(100vw-2rem)] p-3"
      >
        <h2 className="px-1 text-sm font-semibold">Accent color</h2>
        <AccentPicker />
      </PopoverContent>
    </Popover>
  );
}
