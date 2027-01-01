import { useEffect, useRef, type RefObject } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./input";
import "./search-field.css";

type SearchFieldProps = {
  label: string;
  placeholder?: string;
  clearLabel?: string;
  className?: string;
  value: string;
  onValueChange: (value: string) => void;
  maxLength?: number;
  inputRef?: RefObject<HTMLInputElement | null>;
  shortcut?: boolean;
};

export function SearchField({
  label,
  placeholder = label,
  clearLabel = "Clear search",
  className,
  value,
  onValueChange,
  maxLength,
  inputRef,
  shortcut = false,
}: SearchFieldProps) {
  const local = useRef<HTMLInputElement>(null);
  const input = inputRef ?? local;
  useEffect(() => {
    if (!shortcut) return;
    function focusSearch(event: KeyboardEvent) {
      const field = input.current;
      const target = event.target;
      if (
        event.key !== "/" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest(
              'input, textarea, select, [role="textbox"], [role="dialog"], [role="listbox"]',
            ))) ||
        !field?.getClientRects().length ||
        field.closest('[inert], [aria-hidden="true"]')
      )
        return;
      event.preventDefault();
      field.focus();
      field.select();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [input, shortcut]);

  return (
    <div className={cn("vox-search no-drag", className)}>
      <Input
        ref={input}
        type="search"
        aria-label={label}
        aria-keyshortcuts={shortcut ? "/" : undefined}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || !value)
            return;
          event.preventDefault();
          event.stopPropagation();
          onValueChange("");
        }}
      />
      <Search className="vox-search-icon" aria-hidden />
      {value ? (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={clearLabel}
          onClick={() => {
            onValueChange("");
            input.current?.focus();
          }}
        >
          <X aria-hidden />
        </Button>
      ) : (
        shortcut && <kbd aria-hidden>/</kbd>
      )}
    </div>
  );
}
