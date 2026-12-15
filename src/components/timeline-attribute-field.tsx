import { useId, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { token } from "@/lib/theme";

import {
  attributeLabel,
  editableAttribute,
  formatAttributeDate,
  type AttributeDefinition,
} from "@/features/timeline/attribute-fields";

function ExpandableAttributeText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const long = text.length > 180;
  return (
    <div className="min-w-0">
      <span id={id} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {long && !expanded ? `${text.slice(0, 180).trimEnd()}…` : text}
      </span>
      {long && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          className="mt-1 block rounded-sm text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function formatValue(
  key: string,
  value: unknown,
  content: Record<string, unknown>,
): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (
      /amount|price|total|cost/.test(key) &&
      typeof content.currency === "string"
    )
      try {
        return new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: content.currency,
        }).format(value);
      } catch {
        return value.toLocaleString();
      }
    if (key === "duration_seconds") {
      const h = Math.floor(value / 3600);
      const m = Math.round((value % 3600) / 60);
      return h ? `${h}h ${m}m` : `${m}m`;
    }
    if (key === "distance_meters")
      return value >= 1000
        ? `${(value / 1000).toFixed(1)} km`
        : `${Math.round(value)} m`;
    return value.toLocaleString();
  }
  if (typeof value === "string")
    return /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)
      ? formatAttributeDate(value)
      : value;
  if (Array.isArray(value))
    return value.map((v) => formatValue(key, v, content)).join(", ");
  if (value && typeof value === "object")
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${attributeLabel(k)}: ${formatValue(k, v, content)}`)
      .join(" · ");
  return String(value);
}

export function AttributeRow({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <div className="contents">
      <dt className="min-h-6 py-0.5 leading-5 text-muted-foreground">{name}</dt>
      <dd className="flex min-h-6 min-w-0 flex-col justify-center break-words leading-5">
        {children}
      </dd>
    </div>
  );
}

const TAG_COLORS = [
  "coral",
  "sky",
  "mint",
  "gold",
  "violet",
  "pink",
  "teal",
  "orange",
] as const;
const tagColor = (text: string) =>
  token(
    TAG_COLORS[
      [...text].reduce((h, c) => h + c.charCodeAt(0), 0) % TAG_COLORS.length
    ],
  );

export function AttributeValue({
  name,
  value,
  content,
  definition,
  edit = false,
}: {
  name: string;
  value: unknown;
  content: Record<string, unknown>;
  definition?: AttributeDefinition;
  edit?: boolean;
}) {
  if (edit && definition && editableAttribute(definition)) {
    const inputName = `attribute:${name}`;
    const inputLabel = definition.label ?? attributeLabel(name);
    const choices = definition.choices;
    if (choices || definition.type === "boolean") {
      return (
        <select
          aria-label={inputLabel}
          name={inputName}
          defaultValue={String(value ?? "")}
          className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
        >
          <option value="">Select {inputLabel.toLowerCase()}</option>
          {choices ? (
            choices.map((choice) => (
              <option value={choice} key={choice}>
                {choice}
              </option>
            ))
          ) : (
            <>
              <option value="true">Yes</option>
              <option value="false">No</option>
            </>
          )}
          {choices &&
            typeof value === "string" &&
            value &&
            !choices.includes(value) && <option value={value}>{value}</option>}
        </select>
      );
    }
    return (
      <Input
        aria-label={inputLabel}
        name={inputName}
        defaultValue={String(value ?? "")}
        type={
          definition.type === "number" || definition.type === "integer"
            ? "number"
            : "text"
        }
        step={definition.type === "number" ? "any" : undefined}
      />
    );
  }
  if (value == null || value === "")
    return <span className="text-muted-foreground">—</span>;
  if (definition?.choices?.length && typeof value === "string") {
    return (
      <span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs wrap-anywhere">
        <span
          aria-hidden
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: tagColor(value) }}
        />
        {value}
      </span>
    );
  }
  if (typeof value === "boolean")
    return (
      <span
        role="img"
        aria-label={value ? "Yes" : "No"}
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-muted ring-1 ring-border"}`}
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full bg-background shadow-sm ${value ? "left-[18px]" : "left-0.5"}`}
        />
      </span>
    );
  if (Array.isArray(value) && value.every((v) => typeof v !== "object"))
    return (
      <span className="flex flex-wrap gap-1.5">
        {value.map((v) => (
          <span
            key={String(v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs"
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full"
              style={{ background: tagColor(String(v)) }}
            />
            {formatValue(name, v, content)}
          </span>
        ))}
      </span>
    );
  const text = formatValue(name, value, content);
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$|^(?=.*\d)[A-Z0-9_-]{8,}$/i.test(text))
    return (
      <span
        className="truncate font-mono text-xs text-muted-foreground"
        title={text}
      >
        {text}
      </span>
    );
  return <ExpandableAttributeText key={text} text={text} />;
}
