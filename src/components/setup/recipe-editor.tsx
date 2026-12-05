import { useId, useState, type FormEvent } from "react";
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fieldNames,
  moduleInfo,
  sourceFields,
  type ProviderKind,
  type Recipe,
  type ViewKind,
} from "./setup-model";

export function RecipeEditor({
  destination,
  available,
  recipes,
  onSave,
  onRemove,
}: {
  destination: ViewKind;
  available: ProviderKind[];
  recipes: Recipe[];
  onSave: (recipe: Recipe) => void;
  onRemove: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Recipe>();
  const [showForm, setShowForm] = useState(false);

  if (!available.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Add Spotify or PlayStation from the library to map its data.
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      {recipes.map((recipe) => (
        <div
          key={recipe.id}
          className="grid grid-cols-[1fr_auto_auto] items-center gap-1 rounded-lg border px-2 py-1.5"
        >
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{recipe.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {moduleInfo[recipe.provider].title} ·{" "}
              {fieldNames[recipe.timestamp]}
            </div>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Edit ${recipe.name}`}
            onClick={() => {
              setEditing(recipe);
              setShowForm(true);
            }}
          >
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Remove recipe ${recipe.name}`}
            onClick={() => {
              onRemove(recipe.id);
              if (editing?.id === recipe.id) {
                setEditing(undefined);
                setShowForm(false);
              }
            }}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      {showForm ? (
        <RecipeForm
          key={editing?.id ?? "new"}
          initial={editing}
          destination={destination}
          available={available}
          onSave={(recipe) => {
            onSave(recipe);
            setEditing(undefined);
            setShowForm(false);
          }}
          onCancel={() => {
            setEditing(undefined);
            setShowForm(false);
          }}
        />
      ) : (
        <Button variant="outline" onClick={() => setShowForm(true)}>
          New recipe
        </Button>
      )}
    </div>
  );
}

function RecipeForm({
  initial,
  available,
  destination,
  onSave,
  onCancel,
}: {
  initial?: Recipe;
  available: ProviderKind[];
  destination: ViewKind;
  onSave: (recipe: Recipe) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [provider, setProvider] = useState(initial?.provider ?? available[0]);
  const [timestamp, setTimestamp] = useState(
    initial?.timestamp ?? sourceFields[provider].dates[0],
  );
  const [value, setValue] = useState(initial?.value ?? "count");
  const [name, setName] = useState(initial?.name ?? "");
  const fields = sourceFields[provider];
  const values = ["count", ...fields.numbers];
  const valid =
    name.trim() && fields.dates.includes(timestamp) && values.includes(value);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    onSave({
      id: initial?.id ?? crypto.randomUUID(),
      name: name.trim(),
      provider,
      destination,
      timestamp,
      value,
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <label
        className="grid gap-1.5 text-xs font-medium"
        htmlFor={`${id}-name`}
      >
        Recipe name
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={64}
          required
        />
      </label>
      <div className="grid gap-1.5 text-xs font-medium">
        <label htmlFor={`${id}-source`}>Source resource</label>
        <Select
          value={provider}
          onValueChange={(next: ProviderKind) => {
            setProvider(next);
            setTimestamp(sourceFields[next].dates[0]);
            setValue("count");
          }}
        >
          <SelectTrigger id={`${id}-source`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {available.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {moduleInfo[kind].title} / {sourceFields[kind].resource}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <FieldSelect
        key={`${provider}-date`}
        id={`${id}-date`}
        label="Timestamp"
        value={timestamp}
        options={fields.dates}
        onChange={(next) => {
          if (fields.dates.includes(next)) setTimestamp(next);
        }}
      />
      {destination === "timeline" ? (
        <div className="flex items-center justify-between gap-2 rounded-md border px-2 py-2 text-xs">
          <span>Source title</span>
          <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
          <span>Entry title</span>
        </div>
      ) : (
        <FieldSelect
          key={`${provider}-value`}
          id={`${id}-value`}
          label="Value"
          value={value}
          options={values}
          onChange={(next) => {
            if (values.includes(next)) setValue(next);
          }}
        />
      )}
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!valid}>
          Save recipe
        </Button>
      </div>
    </form>
  );
}

function FieldSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5 text-xs font-medium">
      <label htmlFor={id}>{label}</label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((field) => (
            <SelectItem key={field} value={field}>
              {fieldNames[field]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
