export type AttributeDefinition = {
  label?: string;
  type?: string;
  choices?: string[];
  readOnly: boolean;
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function fieldDefinitions(schema: unknown) {
  const fields = new Map<string, AttributeDefinition>();
  for (const [key, value] of Object.entries(
    object(object(schema)?.properties) ?? {},
  )) {
    const field = object(value);
    if (!field) continue;
    const choices =
      Array.isArray(field.enum) &&
      field.enum.length > 0 &&
      field.enum.every(
        (option): option is string =>
          typeof option === "string" && option !== "",
      )
        ? [...new Set(field.enum)]
        : undefined;
    fields.set(key, {
      label: typeof field.title === "string" ? field.title : undefined,
      type: typeof field.type === "string" ? field.type : undefined,
      choices,
      readOnly: field.readOnly === true,
    });
  }
  return fields;
}

export function editableAttribute(field: AttributeDefinition) {
  return (
    !field.readOnly &&
    (field.choices ||
      ["boolean", "string", "number", "integer"].includes(field.type ?? ""))
  );
}

export function readEditedAttributes(
  form: FormData,
  fields: [string, AttributeDefinition][],
  original: Record<string, unknown>,
) {
  const changes: [string, string | number | boolean | null][] = [];
  for (const [name, field] of fields) {
    const raw = form.get(`attribute:${name}`);
    if (typeof raw !== "string") continue;
    let value: string | number | boolean | null = raw || null;
    if (raw && field.choices && !field.choices.includes(raw)) continue;
    if (raw && field.type === "boolean") value = raw === "true";
    if (
      raw &&
      !field.choices &&
      (field.type === "number" || field.type === "integer")
    ) {
      value = Number(raw);
      if (
        !Number.isFinite(value) ||
        (field.type === "integer" && !Number.isSafeInteger(value))
      )
        continue;
    }
    if (value !== (original[name] ?? null)) changes.push([name, value]);
  }
  return Object.fromEntries(changes);
}

export const attributeLabel = (key: string) =>
  key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

export function formatAttributeDate(
  value: string,
  precision = "minute",
): string {
  // Calendar dates must not shift to the previous day in western time zones.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  const calendarOnly = dateOnly || ["year", "month", "day"].includes(precision);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    ...(precision !== "year" ? { month: "short" as const } : {}),
    ...(!["year", "month"].includes(precision)
      ? { day: "numeric" as const }
      : {}),
    ...(!calendarOnly
      ? { hour: "numeric" as const, minute: "2-digit" as const }
      : {}),
  }).format(date);
}
