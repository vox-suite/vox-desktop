import { useId } from "react";

// projectFlight already accounts for camera tilt. Rotate the whole airframe
// in screen space so the wings and tail keep the same profile on every track.
export function FlightModel({ angle }: { angle: number }) {
  const id = useId();
  const body = `url(#${id}-body)`;
  const wing = `url(#${id}-wing)`;
  return (
    <svg viewBox="-32 -32 64 64" aria-hidden>
      <defs>
        <linearGradient id={id + "-body"}>
          <stop stopColor="var(--aircraft-edge)" />
          <stop offset=".35" stopColor="var(--aircraft-light)" />
          <stop offset=".62" stopColor="currentColor" />
          <stop offset="1" stopColor="var(--aircraft-edge)" />
        </linearGradient>
        <linearGradient id={id + "-wing"} x2="0%" y2="100%">
          <stop stopColor="var(--aircraft-light)" />
          <stop offset=".55" stopColor="currentColor" />
          <stop offset="1" stopColor="var(--aircraft-edge)" />
        </linearGradient>
      </defs>
      <g transform={`rotate(${(angle * 180) / Math.PI})`}>
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <rect x="7.4" y="-6" width="4" height="9" rx="1.6" fill={body} />
            <path d="M2 -7 20 5 Q21 5.7 21 7 V9 L2 4Z" fill={wing} />
            <path d="M2 -7 20 5 2 -4Z" fill="var(--aircraft-light)" />
            <path d="M1 15 8 20 V22 L1 21Z" fill={wing} />
          </g>
        ))}
        <path
          d="M0 -27 Q3.5 -26 3.5 -18 V9 Q3.5 13 0 26 Q-3.5 13 -3.5 9 V-18 Q-3.5 -26 0 -27"
          fill={body}
        />
        <path
          d="M-2.45 -21 Q0 -23 2.45 -21 V-19 Q0 -20 -2.45 -19Z"
          fill="var(--aircraft-edge)"
        />
        <path d="M0 11 1.7 23 0 26 -1.7 23Z" fill="currentColor" />
        <path d="M0 11 V26 L-1.7 23Z" fill="var(--aircraft-light)" />
      </g>
    </svg>
  );
}
