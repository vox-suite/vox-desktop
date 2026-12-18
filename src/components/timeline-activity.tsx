import { useEffect, useId, useState, type CSSProperties } from "react";
import { clock, type Scope } from "./timeline-matrix-model";

type Period = { start: number; end: number; label: string; name: string };

// Keep the current period in sync across sleep and midnight without polling Core.
function useLocalMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function update() {
      clearTimeout(timer);
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      timer = window.setTimeout(update, 60000 - (time % 60000));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}

export function TimelineActivity({
  buckets,
  counts,
  scope,
  active,
  partialBefore,
  loading,
  onOpenDay,
  onHour,
}: {
  buckets: Period[];
  counts: number[];
  scope: Scope;
  active?: number;
  partialBefore?: number;
  loading: boolean;
  onOpenDay: (date: Date) => void;
  onHour: (index: number) => void;
}) {
  const now = useLocalMinute();
  const gradient = useId();
  const peak = Math.max(1, ...counts);
  const points = counts.map((count, i) => ({
    x: i * 100 + 50,
    y: 100 - (count / peak) * 72,
  }));
  const width = 100 * counts.length;
  const curve =
    points
      .map(({ x, y }, i) =>
        i
          ? `C${x - 50} ${points[i - 1].y} ${x - 50} ${y} ${x} ${y}`
          : scope === "week"
            ? `M0 ${y} H${x}`
            : `M${x} ${y}`,
      )
      .join(" ") + (scope === "week" ? ` H${width}` : "");
  const hourly = scope === "day";
  return (
    <div className="timeline-matrix-axis">
      {!hourly && !loading && counts.some(Boolean) && (
        <svg
          className="timeline-curve"
          aria-hidden
          viewBox={`0 0 ${width} 100`}
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".22" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path
            d={`${curve} V100 H${scope === "week" ? 0 : 50} Z`}
            fill={`url(#${gradient})`}
          />
          <path
            d={curve}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <div className="timeline-matrix-columns">
        {buckets.map(({ start, end, label, name }, i) => {
          const current = start <= now && now < end;
          const count = counts[i];
          const partial = partialBefore !== undefined && start <= partialBefore;
          const caption = `${name} · ${count} ${count === 1 ? "event" : "events"}${partial ? " loaded" : ""}`;
          return (
            <button
              key={start}
              type="button"
              className="timeline-matrix-tick"
              data-active={active === i}
              data-current={current}
              aria-current={current ? (hourly ? "time" : "date") : undefined}
              title={
                current ? `${caption} · Now ${clock.format(now)}` : caption
              }
              aria-label={hourly ? caption : `Open ${caption}`}
              aria-pressed={hourly ? active === i : undefined}
              disabled={hourly && !count && !partial}
              onClick={() => (hourly ? onHour(i) : onOpenDay(new Date(start)))}
              style={{ "--level": `${100 - points[i].y}%` } as CSSProperties}
            >
              <span className="timeline-plot" aria-hidden>
                {hourly ? (
                  <span
                    className="timeline-bar"
                    data-unknown={partial && !count}
                  />
                ) : (
                  <span className="timeline-point" />
                )}
                {!loading && count > 0 && (
                  <span
                    className="timeline-value"
                    data-count={String(count) + (partial ? "+" : "")}
                  />
                )}
              </span>
              <span className="timeline-tick-label">
                {scope === "week"
                  ? new Date(start).toLocaleDateString(undefined, {
                      weekday: "short",
                    }) +
                    " " +
                    new Date(start).getDate()
                  : label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
