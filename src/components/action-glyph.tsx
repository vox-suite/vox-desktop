import { paths } from "./action-paths";

export function ActionGlyph({
  name,
  size = 20,
}: {
  name: string;
  size?: number;
}) {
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
      <path d={plane} fill="currentColor" opacity=".24" />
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
