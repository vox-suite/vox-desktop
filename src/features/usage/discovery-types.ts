import type { components } from "@/features/api.gen";
type S = components["schemas"];
export type UsageDefinition = Omit<
  Required<S["PulseDefinition"]>,
  "version" | "offset_days" | "top_n" | "compare_with"
> & {
  version: 2;
  offset_days?: number;
  top_n?: number | null;
  compare_with?: string[];
};
export type SourceProfile = Required<S["SourceProfile"]>;
export type Measurement = Omit<Required<S["Measurement"]>, "profile"> & {
  profile: SourceProfile;
};
export type UsageSeries = {
  measurement_id: string;
  title: string;
  source: string;
  unit: string;
  quality: string;
  total: number | null;
  record_count: number;
  points: { label: string; value?: number | null }[];
};
export type UsageResult = Required<Omit<S["PulseResult"], "series">> & {
  series?: UsageSeries[];
};
