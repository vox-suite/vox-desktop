import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { WorkspaceState } from "@/components/ui/workspace-state";
import { Input } from "@/components/ui/input";
import type {
  CoreAccount,
  GithubRepositories as Repositories,
  useCoreConnectorAccounts,
} from "./core-connector-accounts";

export function GithubRepositories({
  account,
  service,
}: {
  account: CoreAccount;
  service: ReturnType<typeof useCoreConnectorAccounts>;
}) {
  const [data, setData] = useState<Repositories | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const disabled = account.sync_state === "running" || service.busy;

  async function open() {
    setError("");
    setLoading(true);
    try {
      const response = await service.githubRepositories(account.instance_id);
      const available = new Set(
        response.repositories.map((repo) => repo.full_name),
      );
      setData({
        ...response,
        selected: response.selected.filter((name) => available.has(name)),
      });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not load repositories.",
      );
    } finally {
      setLoading(false);
    }
  }

  if (!data) {
    return (
      <div className="grid gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || loading}
          onClick={() => void open()}
        >
          {loading && (
            <Loader2 aria-hidden className="motion-safe:animate-spin" />
          )}
          {loading ? "Loading repositories…" : "Choose repositories"}
        </Button>
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
      </div>
    );
  }

  const repositories = data.repositories.filter((repo) =>
    repo.full_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <fieldset
      className="grid min-w-0 gap-2 rounded-md border p-2"
      disabled={disabled}
    >
      <legend className="px-1 text-xs font-medium">Repositories</legend>
      <label className="grid gap-1 text-xs">
        Filter repositories
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="max-h-56 overflow-auto">
        {repositories.map((repo) => (
          <label
            key={repo.id}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 text-xs hover:bg-muted"
          >
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={data.selected.includes(repo.full_name)}
              onChange={(event) => {
                const checked = event.target.checked;
                setData({
                  ...data,
                  selected: checked
                    ? [...data.selected, repo.full_name]
                    : data.selected.filter((name) => name !== repo.full_name),
                });
              }}
            />
            <span className="min-w-0 flex-1 break-all">{repo.full_name}</span>
            {repo.private && (
              <Lock
                className="size-3 text-muted-foreground"
                aria-label="Private repository"
              />
            )}
          </label>
        ))}
        {!repositories.length && (
          <WorkspaceState
            className="py-4"
            title={
              search.trim()
                ? "No matching repositories"
                : "No repositories available"
            }
            description={
              search.trim()
                ? "Try a different repository name."
                : "Check which repositories this GitHub token can access."
            }
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          {data.selected.length} selected
        </span>
        <Button variant="ghost" size="sm" onClick={() => setData(null)}>
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={() =>
            void service
              .saveGithubRepositories(account.instance_id, data.selected)
              .then((saved) => {
                if (saved) setData(null);
              })
          }
        >
          {data.selected.length ? "Save and sync" : "Save selection"}
        </Button>
      </div>
    </fieldset>
  );
}
