import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { fade } from "@/lib/theme";

export function BrandMark({
  brand,
  className,
}: {
  brand: {
    icon: LucideIcon;
    color: string;
    logo?: string;
    bare?: boolean;
    monochrome?: boolean;
  };
  className?: string;
}) {
  if (brand.logo && brand.bare) {
    return (
      <img
        src={brand.logo}
        alt=""
        className={cn("size-12 shrink-0 object-contain rounded-lg", className)}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-lg",
        className,
      )}
      style={{
        background: fade(brand.color, 13),
        boxShadow: `inset 0 0 0 1px ${fade(brand.color, 27)}`,
      }}
    >
      {brand.logo ? (
        <img
          src={brand.logo}
          alt=""
          className={cn(
            "size-7 object-contain",
            brand.monochrome && "dark:invert",
          )}
        />
      ) : (
        <brand.icon className="size-6" style={{ color: brand.color }} />
      )}
    </div>
  );
}
