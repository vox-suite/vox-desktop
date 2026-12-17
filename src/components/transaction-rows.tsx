import { useEffect, useState } from "react";
import { timelineApi, type TransactionDetails } from "@/features/timeline/api";
import { AttributeRow } from "./timeline-attribute-field";
import { Button } from "./ui/button";

export function TransactionRows({ eventId }: { eventId: string }) {
  const [details, setDetails] = useState<TransactionDetails | "error" | null>(
    null,
  );
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    void timelineApi.transaction(eventId).then(
      (value) => {
        if (live) setDetails(value);
      },
      () => {
        if (live) setDetails("error");
      },
    );
    return () => {
      live = false;
    };
  }, [eventId, attempt]);

  if (!details)
    return (
      <AttributeRow name="Amount">
        <span role="status">Loading transaction…</span>
      </AttributeRow>
    );
  if (details === "error")
    return (
      <div
        className="col-span-2 flex items-center justify-between gap-2"
        role="alert"
      >
        Couldn’t load transaction details.
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            setDetails(null);
            retry((n) => n + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );

  const incoming = details.direction === "credit";
  const amount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: details.currency,
    signDisplay: "always",
  }).format(((incoming ? 1 : -1) * Number(details.amount_minor)) / 100);
  return (
    <>
      <AttributeRow name="Amount">
        <span className="text-lg font-semibold tabular-nums">{amount}</span>
      </AttributeRow>
      <AttributeRow name={incoming ? "From" : "To"}>
        <span className="[overflow-wrap:anywhere]">
          {details.merchant.trim() || "Not provided"}
        </span>
      </AttributeRow>
      <AttributeRow name="Source">
        {details.source === "fold" ? "Fold" : details.source}
      </AttributeRow>
    </>
  );
}
