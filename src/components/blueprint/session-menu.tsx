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
  const { sessions, document: active } = useDrawing();
  const [confirm, setConfirm] = useState(false);
  if (!sessions) return null;
  const { items, create, activate, close } = sessions;
  return (
    <>
      <DropdownMenu>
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
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setConfirm(true)}>
            <X />
            Close current session
          </DropdownMenuItem>
          <p className="px-2.5 py-1.5 text-xs text-muted-foreground">
            Drafts last until you sign out or quit Vox.
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="no-drag">
          <DialogTitle>Close this session?</DialogTitle>
          <DialogDescription className="break-words">
            This will discard “{active.snapshot().drawing.title}” and its undo
            history. Your other sessions will stay open.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={close}>
              Discard session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
