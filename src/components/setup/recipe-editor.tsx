import { useId, useState, type FormEvent } from "react";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModuleIcon } from "./setup-node";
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
  const [editing, setEditing] = useState<Recipe | "new" | null>(null);

  if (!available.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Add an app connector to map its data.
      </p>
    );
  }

  const form = editing && (
    <RecipeForm
      key={editing === "new" ? "new" : editing.id}
      initial={editing === "new" ? undefined : editing}
      destination={destination}
      available={available}
      onSave={(recipe) => {
        onSave(recipe);
        setEditing(null);
      }}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <div className="grid gap-3">
      {recipes.map((recipe) =>
        editing && editing !== "new" && editing.id === recipe.id ? (
          form
        ) : (
          <div key={recipe.id} className="recipe-saved">
            <div className="recipe-saved-copy">
              <span className="text-sm font-medium">{recipe.name}</span>
              <span className="recipe-saved-route">
                <ModuleIcon kind={recipe.provider} />
                {moduleInfo[recipe.provider].title}
                <ArrowRight aria-hidden />
                {moduleInfo[destination].title}
              </span>
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Edit ${recipe.name}`}
              onClick={() => setEditing(recipe)}
            >
              <Pencil />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Remove recipe ${recipe.name}`}
              onClick={() => onRemove(recipe.id)}
            >
              <Trash2 />
            </Button>
          </div>
        ),
      )}
      {editing === "new" && form}
      {!editing && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => setEditing("new")}
        >
          <Plus aria-hidden />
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
  const [selectedProvider, setProvider] = useState(
    initial?.provider ?? available[0],
  );
  const [selectedTimestamp, setTimestamp] = useState(initial?.timestamp);
  const [selectedValue, setValue] = useState(initial?.value);
  const [name, setName] = useState(initial?.name ?? "");
  const provider = available.includes(selectedProvider)
    ? selectedProvider
    : available[0];
  const fields = sourceFields[provider];
  const values = ["count", ...fields.numbers];
  const timestamp =
    selectedTimestamp && fields.dates.includes(selectedTimestamp)
      ? selectedTimestamp
      : fields.dates[0];
  const value =
    selectedValue && values.includes(selectedValue) ? selectedValue : "count";
  const isTimeline = destination === "timeline";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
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
    <form
      onSubmit={submit}
      className="recipe-form"
      aria-labelledby={`${id}-heading`}
    >
      <h4 id={`${id}-heading`} className="text-sm font-semibold">
        {initial ? "Edit recipe" : "New recipe"}
      </h4>
      <label className="grid gap-1.5 text-xs font-medium">
        Recipe name
        <Input
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={64}
          pattern={".*\\S.*"}
          required
        />
      </label>

      {available.length > 1 && (
        <fieldset className="recipe-choices">
          <legend>Source</legend>
          {available.map((kind) => (
            <label key={kind}>
              <input
                type="radio"
                name={`${id}-source`}
                value={kind}
                checked={kind === provider}
                onChange={() => {
                  setProvider(kind);
                  setTimestamp(undefined);
                  setValue(undefined);
                }}
              />
              <ModuleIcon kind={kind} />
              <span>{moduleInfo[kind].title}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="recipe-diagram">
        <div className="recipe-mapping-row recipe-endpoints">
          <div className="recipe-endpoint" data-endpoint="source">
            <ModuleIcon kind={provider} />
            <span className="recipe-endpoint-name">
              {moduleInfo[provider].title}
            </span>
            <span className="recipe-resource">{fields.resource}</span>
          </div>
          <RecipeWire />
          <div className="recipe-endpoint" data-endpoint="destination">
            <ModuleIcon kind={destination} />
            <span className="recipe-endpoint-name">
              {moduleInfo[destination].title}
            </span>
            <span className="recipe-resource">
              {isTimeline ? "Entries" : "Metrics"}
            </span>
          </div>
        </div>
        {isTimeline && (
          <FieldMapping
            id={`${id}-title`}
            target="Entry title"
            value="title"
            options={["title"]}
          />
        )}
        <FieldMapping
          id={`${id}-date`}
          target={isTimeline ? "Entry time" : "Metric time"}
          value={timestamp}
          options={fields.dates}
          onChange={setTimestamp}
        />
        {!isTimeline && (
          <FieldMapping
            id={`${id}-value`}
            target="Metric value"
            value={value}
            options={values}
            onChange={setValue}
          />
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Save recipe
        </Button>
      </div>
    </form>
  );
}

function RecipeWire() {
  return (
    <span className="recipe-wire" aria-hidden>
      <ArrowRight />
    </span>
  );
}

function FieldMapping({
  id,
  target,
  value,
  options,
  onChange,
}: {
  id: string;
  target: string;
  value: string;
  options: string[];
  onChange?: (value: string) => void;
}) {
  return (
    <div className="recipe-mapping-row">
      {options.length > 1 && onChange ? (
        <fieldset className="recipe-choices">
          <legend className="sr-only">Source field for {target}</legend>
          {options.map((field) => (
            <label key={field}>
              <input
                type="radio"
                name={id}
                value={field}
                checked={field === value}
                onChange={() => onChange(field)}
              />
              <span>{fieldNames[field]}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <span className="recipe-field">{fieldNames[value]}</span>
      )}
      <RecipeWire />
      <span className="recipe-field" data-target>
        {target}
      </span>
    </div>
  );
}
