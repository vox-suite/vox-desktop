import type { TimelineEntry } from "@/features/timeline/api";
export const stamp = "2026-10-12T12:00:00-07:00";
export const groups = [
  "expense",
  "meeting",
  "music",
  "gaming",
  "visit",
  "meal",
  "video",
].map((value, i) => ({
  id: value,
  value,
  label: (
    {
      expense: "Spending",
      meeting: "Meetings",
      music: "Music",
      gaming: "Gaming",
      visit: "Places",
      meal: "Food",
      video: "Video",
    } as Record<string, string>
  )[value],
  sort_order: i,
  ui_hint: {},
}));
const activity = [
  [
    "07:45",
    "Blue Bottle Coffee",
    "expense",
    "gmail",
    null,
    6.75,
    "Morning cappuccino and a pastry in Palo Alto.",
  ],
  [
    "08:15",
    "Morning focus · Spotify",
    "music",
    "spotify",
    "09:00",
    null,
    "Daily Mix 2 · 45 minutes of listening.",
  ],
  [
    "09:30",
    "Product design review",
    "meeting",
    "google_calendar",
    "10:15",
    null,
    "Review the onboarding flow with Maya and Jordan.",
  ],
  [
    "11:00",
    "Computer History Museum",
    "visit",
    "google_maps",
    "12:00",
    null,
    "A visit to the Revolution exhibition in Mountain View.",
  ],
  [
    "12:15",
    "Sweetgreen · lunch order",
    "meal",
    "gmail",
    null,
    18.42,
    "Harvest Bowl and sparkling water, ordered for pickup.",
  ],
  [
    "13:00",
    "Weekly engineering sync",
    "meeting",
    "google_calendar",
    "13:45",
    null,
    "Discuss the release plan and API integration.",
  ],
  [
    "14:30",
    "Sony WH-1000XM5 headphones",
    "expense",
    "gmail",
    null,
    299.99,
    "Order confirmed by Best Buy. Wireless noise-canceling headphones, paid with Visa ending in 4242.",
  ],
  [
    "16:15",
    "Lo-fi afternoon · Spotify",
    "music",
    "spotify",
    "17:00",
    null,
    "Instrumental beats while wrapping up the day.",
  ],
  [
    "18:00",
    "Trader Joe’s · groceries",
    "expense",
    "gmail",
    null,
    54.28,
    "Weekly groceries at the Mountain View store.",
  ],
  [
    "19:00",
    "Ramen Nagi · dinner order",
    "meal",
    "gmail",
    null,
    26.8,
    "Original King ramen and gyoza for pickup in Palo Alto.",
  ],
  [
    "20:15",
    "Marvel’s Spider-Man 2",
    "gaming",
    "playstation",
    "21:45",
    null,
    "PlayStation 5 · evening session · 1 hour 30 minutes.",
  ],
  [
    "22:00",
    "How Silicon Valley began",
    "video",
    "youtube",
    "22:25",
    null,
    "A 25-minute documentary from the Computer History Museum.",
  ],
] as const;
export function entries(day = "2026-10-12"): TimelineEntry[] {
  return activity.map(
    ([time, title, group, source, end, amount, summary], i) => ({
      event: {
        id: `${day}-${i}`,
        user_id: "demo-alex",
        title,
        summary,
        group_id: group,
        event_type_id: group,
        occurred_at: `${day}T${time}:00-07:00`,
        ended_at: end ? `${day}T${end}:00-07:00` : null,
        time_precision: "minute",
        source_timezone: "America/Los_Angeles",
        record_state: "confirmed",
        confidence: 0.99,
        revision: 1,
        created_at: stamp,
        updated_at: stamp,
        content: amount
          ? {
              amount,
              currency: "USD",
              merchant: i === 6 ? "Best Buy" : title.split(" · ")[0],
              direction: "outflow",
            }
          : {},
      },
      evidence: [
        {
          id: `e-${day}-${i}`,
          timeline_event_id: `${day}-${i}`,
          user_id: "demo-alex",
          source_type: source,
          source_id:
            source === "gmail"
              ? i === 6
                ? "Best Buy order confirmation · BBY-10482761"
                : "Email receipt · " + title
              : summary,
          raw_reference: null,
          created_at: stamp,
          observation_metadata: {},
        },
      ],
    }),
  );
}
export const spending = [
  entries()[0],
  entries()[4],
  entries()[6],
  entries()[8],
  entries()[9],
  {
    ...entries("2026-10-11")[0],
    event: {
      ...entries("2026-10-11")[0].event,
      title: "Caltrain · day pass",
      content: {
        amount: 12.8,
        currency: "USD",
        merchant: "Caltrain",
        direction: "outflow",
      },
    },
  },
  {
    ...entries("2026-10-10")[0],
    event: {
      ...entries("2026-10-10")[0].event,
      title: "Netflix · monthly subscription",
      content: {
        amount: 17.99,
        currency: "USD",
        merchant: "Netflix",
        direction: "outflow",
      },
    },
  },
];
const purchase = entries()[6];
// Both sources belong to the same email-derived purchase, never real account evidence.
export const purchaseEvidence = {
  ...purchase.evidence[0],
  id: "demo-order-pdf",
  source_type: "email attachment",
  source_id: "Best Buy receipt.pdf · Order BBY-10482761",
};

export const purchaseSpan: import("@/features/spans/types").Span = {
  id: purchase.event.id,
  user_id: purchase.event.user_id,
  title: purchase.event.title,
  notes: purchase.event.summary ?? "",
  category: "expense",
  start_at: purchase.event.occurred_at,
  end_at: null,
  due_at: null,
  completed_at: null,
  status: "done",
  priority: 0,
  data: {
    ...(purchase.event.content as Record<string, unknown>),
    time_precision: purchase.event.time_precision,
  },
  schema_id: purchase.event.event_type_id,
  schema_color_token: null,
  schema_icon_token: null,
  parent_id: null,
  source: "gmail",
  source_event_id: null,
  source_ref: purchase.evidence[0].source_id ?? null,
  execution_type: null,
  execution_result: null,
  collection_ids: [],
  version: 1,
  created_at: purchase.event.created_at,
  updated_at: purchase.event.updated_at,
};
