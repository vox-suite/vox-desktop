import { memo, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Plane, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import type { Aircraft } from "@/features/home/flights";

type Airport = {
  iata_code?: string;
  icao_code?: string;
  municipality?: string;
  name?: string;
};
type Route = {
  airline?: { name?: string };
  origin: Airport;
  destination: Airport;
  midpoint?: Airport;
};
type Result = Route | "missing" | "loading" | "failed";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function airportCode(airport: Airport) {
  return airport.iata_code || airport.icao_code;
}

function Endpoint({ airport }: { airport: Airport }) {
  return (
    <div className="min-w-0" title={airport.name}>
      <strong className="block text-xl font-semibold tracking-tight">
        {airportCode(airport)}
      </strong>
      <span className="block truncate text-xs text-muted-foreground">
        {airport.municipality || airport.name}
      </span>
    </div>
  );
}

function RouteInfo({ callsign }: { callsign: string | null }) {
  const [route, setRoute] = useState<Result>(callsign ? "loading" : "missing");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!callsign) return;
    let active = true;
    void invoke<Route | null>("home_flight_route", { callsign })
      .then((data) => {
        if (!active) return;
        setRoute(
          data?.origin &&
            data.destination &&
            airportCode(data.origin) &&
            airportCode(data.destination)
            ? data
            : "missing",
        );
      })
      .catch(() => {
        if (active) setRoute("failed");
      });
    return () => {
      active = false;
    };
  }, [callsign, attempt]);

  if (typeof route === "string")
    return (
      <div
        role="status"
        className="flex items-center justify-between text-xs text-muted-foreground"
      >
        {route === "missing"
          ? "No route listed for this aircraft"
          : route === "loading"
            ? "Looking up route…"
            : "Route unavailable"}
        {route === "failed" && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setRoute("loading");
              retry((n) => n + 1);
            }}
          >
            Retry
          </Button>
        )}
      </div>
    );
  return (
    <div>
      {route.airline?.name && (
        <p className="mb-2 truncate text-sm" title={route.airline.name}>
          {route.airline.name}
        </p>
      )}
      <div className="flight-route">
        <Endpoint airport={route.origin} />
        <div className="flight-direction" aria-hidden>
          <Plane />
        </div>
        <Endpoint airport={route.destination} />
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {route.midpoint && airportCode(route.midpoint) && (
          <>Via {airportCode(route.midpoint)} · </>
        )}
        Callsign match · ADSBdb
      </p>
    </div>
  );
}

export type FlightSelection = {
  plane: Aircraft;
  trigger: HTMLButtonElement;
  left: number;
  top: number;
};

// Keep the card where the user clicked, even as the plane leaves the viewport.
// Readings keep the timestamp of the latest matching report.
export const FlightDetails = memo(function FlightDetails({
  selection,
  boundary,
  close,
}: {
  selection: FlightSelection;
  boundary: HTMLElement;
  close: () => void;
}) {
  const { plane, left, top, trigger } = selection;
  const observed = new Date(plane.time);
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <PopoverAnchor
        className="absolute pointer-events-none"
        style={{ left: left + "%", top: top + "%" }}
      />
      <PopoverContent
        aria-label={`Flight details for ${plane.name}`}
        className="home-flight-details gap-3 rounded-xl p-3.5"
        collisionBoundary={boundary}
        collisionPadding={10}
        side={top > 50 ? "top" : "bottom"}
        sideOffset={32}
        onInteractOutside={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest(".home-aircraft")
          )
            event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (document.activeElement === document.body)
            trigger.focus({ preventScroll: true });
        }}
      >
        <div className="flex items-center gap-2">
          <span className="vox-glass-icon grid size-7 place-items-center rounded-full text-action">
            <Plane size={15} />
          </span>
          <h2 className="truncate font-semibold">{plane.name}</h2>
          {plane.aircraftType && (
            <span className="text-xs text-muted-foreground">
              {plane.aircraftType}
            </span>
          )}
          <Button
            className="ml-auto"
            variant="ghost"
            size="icon-xs"
            aria-label="Close flight details"
            onClick={close}
          >
            <X />
          </Button>
        </div>
        <RouteInfo callsign={plane.callsign} />
        <dl className="grid grid-cols-2 gap-2 border-t pt-3 tabular-nums">
          <div>
            <dt className="text-xs text-muted-foreground">Altitude</dt>
            <dd className="font-medium">{number.format(plane.altitude)} ft</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Ground speed</dt>
            <dd className="font-medium">
              {plane.groundSpeed === null
                ? "—"
                : number.format(plane.groundSpeed * 1.852) + " km/h"}
            </dd>
          </div>
        </dl>
        <p className="text-[11px] text-muted-foreground">
          Reported at{" "}
          <time dateTime={observed.toISOString()}>
            {observed.toLocaleTimeString()}
          </time>
        </p>
      </PopoverContent>
    </Popover>
  );
});
