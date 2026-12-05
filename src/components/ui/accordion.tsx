import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { Accordion as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";

export const Accordion = Primitive.Root;
export const AccordionItem = Primitive.Item;

export function AccordionTrigger({
  children,
  className,
  ...props
}: ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Header>
      <Primitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
        />
      </Primitive.Trigger>
    </Primitive.Header>
  );
}

export function AccordionContent({
  className,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Content
      data-slot="accordion-content"
      className={cn("px-2 pt-1 pb-3 text-sm", className)}
      {...props}
    />
  );
}
