import { useId } from "react";
import { paths } from "./action-paths";

export function ActionGlyph({
  name,
  size = 20,
}: {
  name: string;
  size?: number;
}) {
  const lens = useId();
  const [plane, ink] =
    paths[Object.hasOwn(paths, name) ? (name as keyof typeof paths) : "spark"];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <radialGradient id={lens} cx="35%" cy="22%" r="80%">
          <stop stopColor="currentColor" stopOpacity=".64" />
          <stop offset=".52" stopColor="currentColor" stopOpacity=".12" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".48" />
        </radialGradient>
      </defs>
      <path d={plane} fill={`url(#${lens})`} />
      <path
        d={plane + " " + ink}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
