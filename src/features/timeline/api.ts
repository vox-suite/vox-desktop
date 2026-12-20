import type { Amount } from "./amounts";
import { platform } from "@/platform";
import type { components } from "@/features/api.gen";
type S = components["schemas"];
export type TimelineGroup = S["TimelineGroup"];
export type TimelineEventType = S["TimelineEventType"];
export type TimelineEntry = S["TimelineEventWithEvidence"];
export type TimelineDaySummary = {
  day: string;
  count: number;
  rev: string;
  categories: { category: string; count: number }[];
};
export type TimelineDays = { revision: number; days: TimelineDaySummary[] };
export const TIMELINE_PAGE_SIZE = 30;

function requireList<T>(value: T[] | null | undefined, name: string): T[] {
  if (!Array.isArray(value)) throw new Error(`Timeline ${name} unavailable.`);
  return value;
}

export type TransactionDetails = Amount & {
  merchant: string;
  source: string;
};

export const timelineApi = {
  amounts: (ids: string[]) =>
    platform().http.request<Record<string, Amount>>({
      method: "POST",
      path: "/v1/timeline/events/amounts",
      body: ids,
    }),
  transaction: (id: string) =>
    platform().http.request<TransactionDetails>({
      method: "GET",
      path: `/v1/timeline/events/${encodeURIComponent(id)}/transaction`,
    }),
  groups: async () =>
    requireList(
      await platform().http.request<TimelineGroup[]>({
        method: "GET",
        path: "/v1/timeline/groups",
      }),
      "categories",
    ),
  types: async () =>
    requireList(
      await platform().http.request<TimelineEventType[]>({
        method: "GET",
        path: "/v1/timeline/event-types",
      }),
      "event types",
    ),
  query: async (
    body: S["TimelineQuery"] & {
      source?: string;
      spending_only?: boolean;
      merchant?: string | null;
      category?: string | null;
    },
  ) => {
    const page = await platform().http.request<S["TimelinePage"]>({
      method: "POST",
      path: "/v1/timeline/events/query",
      body,
    });
    requireList(page?.events, "events");
    return page;
  },
  days: async (body: {
    start_at: string;
    end_at: string;
    timezone: string;
    group_value?: string | null;
  }) => {
    const page = await platform().http.request<TimelineDays>({
      method: "POST",
      path: "/v1/timeline/events/days",
      body,
      timeoutMs: 15000,
    });
    requireList(page?.days, "day summaries");
    return page;
  },
  update: (
    id: string,
    body: {
      title?: string;
      summary?: string | null;
      occurred_at?: string;
      ended_at?: string | null;
      content_fields?: Record<string, string | number | boolean | null>;
    },
  ) =>
    platform().http.request<void>({
      method: "PATCH",
      path: `/v1/timeline/events/${id}`,
      body,
    }),
  remove: (id: string) =>
    platform().http.request<void>({
      method: "DELETE",
      path: `/v1/timeline/events/${id}`,
    }),
  counts: (body: S["TimelineCountsQuery"]) =>
    platform().http.request<S["TimelineDayCount"][]>({
      method: "POST",
      path: "/v1/timeline/events/counts",
      body,
    }),
};
