import { platform } from "@/platform";
import type {
  Measurement,
  UsageDefinition,
  UsageResult,
} from "./discovery-types";

export function usageTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export const usageApi = {
  listMeasurements: () =>
    platform().http.request<Measurement[]>({
      method: "GET",
      path: "/v1/me/pulse/measurements",
      query: { timezone: usageTimezone() },
    }),
  preview: (definition: UsageDefinition) =>
    platform().http.request<UsageResult>({
      method: "POST",
      path: "/v1/me/pulse/preview",
      body: definition,
    }),
};
