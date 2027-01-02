import {
  localList,
  reopen,
  type LocalItem,
} from "@/features/blueprint/recovery";
import { useState } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  listSheets,
  openSheet,
  type LibraryItem,
} from "@/features/blueprint/library";
import { useDrawing } from "@/features/blueprint/session";

export function SessionMenu() {
  const { sessions, document: active, cloud, busy, checking } = useDrawing();
  const [local, setLocal] = useState<LocalItem[]>([]);
  const [localError, setLocalError] = useState("");
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!sessions) return null;
  const { items, create, activate, close, persistent, open, device } = sessions;
  const blocked =
    busy ||
    !!checking.size ||
    active.snapshot().local === "failed" ||
    (active.snapshot().local !== "saved" &&
      !["saved", "empty"].includes(cloud.status));
  const onDevice = local.filter(
    (row) => !items.some((doc) => doc.id === row.id),
  );
  const archived = library.filter(
    (row) =>
      !onDevice.some((item) => item.cloud === row.id) &&
      !items.some((doc) => doc.snapshot().cloud.id === row.id),
  );
  return (
    <>
      <DropdownMenu
        onOpenChange={async (visible) => {
          if (!visible) return;
          if (device) {
            setLocalError("");
            void localList(device)
              .then(setLocal)
              .catch(() =>
                setLocalError("Couldn’t read sessions on this Mac."),
              );
          }
          if (!persistent) return;
          setLoading(true);
          setError("");
          try {
            setLibrary(await listSheets());
          } catch {
            setError("Couldn’t load saved sheets. Reopen to retry.");
          } finally {
            setLoading(false);
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label="Blueprint sessions">
            Sessions{" "}
            <span className="text-muted-foreground tabular-nums">
              {items.length}
            </span>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="no-drag w-72 max-w-[90vw] bg-popover!">
          <DropdownMenuItem onSelect={create}>
            <Plus />
            New session
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {items.map((item, index) => {
            const {
              drawing: { title, steps },
            } = item.snapshot();
            const name =
              title === "Untitled sheet"
                ? steps[0]?.label || "Untitled sheet"
                : title;
            return (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => activate(item)}
                aria-current={item === active || undefined}
              >
                <span className="font-mono text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="truncate" title={name}>
                  {name}
                </span>
                {item === active && <Check className="ml-auto text-primary" />}
              </DropdownMenuItem>
            );
          })}
          {device && (onDevice.length > 0 || localError) && (
            <>
              <DropdownMenuSeparator />
              <p className="px-2 py-1 text-xs text-muted-foreground">
                {localError || "On this Mac"}
              </p>
              {onDevice.map((row) => (
                <DropdownMenuItem
                  key={row.id}
                  onSelect={async (event) => {
                    event.preventDefault();
                    try {
                      open(await reopen(device, row.id));
                    } catch {
                      setLocalError(
                        "Couldn’t open this session. Other sessions are still available.",
                      );
                    }
                  }}
                >
                  <span className="truncate">{row.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {new Date(row.updated).toLocaleDateString()}
                  </span>
                </DropdownMenuItem>
              ))}
            </>
          )}
          {persistent && (
            <>
              <DropdownMenuSeparator />
              <p className="px-2 py-1 text-xs text-muted-foreground">
                {error ||
                  (loading
                    ? "Loading saved sheets…"
                    : archived.length
                      ? "Saved sheets"
                      : "No other saved sheets")}
              </p>
              {archived.map((row) => (
                <DropdownMenuItem
                  key={row.id}
                  disabled={loading}
                  onSelect={async (event) => {
                    event.preventDefault();
                    setLoading(true);
                    try {
                      open(await openSheet(row.id));
                    } catch {
                      setError("Couldn’t open this sheet. Try again.");
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  <span className="truncate">{row.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {new Date(row.updated).toLocaleDateString()}
                  </span>
                </DropdownMenuItem>
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={blocked}
            onSelect={() => setConfirm(true)}
          >
            <X />
            Close current session
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="no-drag">
          <DialogTitle>Close this session?</DialogTitle>
          <DialogDescription className="break-words">
            {device && active.snapshot().local === "saved" ? (
              "You can reopen this session on this Mac with your conversation and scroll position."
            ) : (
              <>
                {" "}
                {cloud.id
                  ? "Your saved sheet will remain in Sessions."
                  : "Your other sessions will stay open."}{" "}
                Unsent text and scroll position will be lost.
              </>
            )}
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button disabled={blocked} onClick={close}>
              Close session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
