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
import { useDrawing } from "@/features/blueprint/session";

export function SessionMenu() {
  const { sessions, document: active, busy } = useDrawing();
  const [local, setLocal] = useState<LocalItem[]>([]);
  const [localError, setLocalError] = useState("");
  const [confirm, setConfirm] = useState(false);
  if (!sessions) return null;
  const { items, create, activate, close, open, device } = sessions;
  const blocked = busy || active.snapshot().local === "failed";
  const onDevice = local.filter(
    (row) => !items.some((doc) => doc.id === row.id),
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
            {device && active.snapshot().local === "saved"
              ? "You can reopen this session on this Mac with your conversation and scroll position."
              : "This closes the current draft. Your other sessions stay open."}
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button disabled={blocked} onClick={close}>
              {device ? "Close session" : "Discard session"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
