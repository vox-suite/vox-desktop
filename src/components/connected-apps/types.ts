import type { LucideIcon } from "lucide-react";
import type { components } from "@/features/api.gen";

export type Connection = components["schemas"]["ConnectionItem"];

export type BrandConfig = {
  icon: LucideIcon;
  color: string;
  tagline: string;
  logo?: string;
  monochrome?: boolean;
  bare?: boolean;
};
