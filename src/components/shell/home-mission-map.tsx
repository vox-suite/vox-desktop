import { Plus, Minus, LocateFixed, Plane } from "lucide-react";
import { HomeFlights } from "./home-flights";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useMissionMap } from "@/hooks/use-mission-map";

export default function HomeMissionMap({
  callActive,
  voxSpeaking,
  foreground,
}: {
  callActive: boolean;
  voxSpeaking: boolean;
  foreground: boolean;
}) {
  const {
    mapNode,
    mapReady,
    mapError,
    adjustView,
    flightMap,
    flightsEnabled,
    toggleFlights,
  } = useMissionMap({
    callActive,
    voxSpeaking,
    foreground,
  });

  return (
    <>
      <div
        data-motion={foreground}
        className="vox-map-frame pointer-events-auto absolute inset-0"
      >
        <div ref={mapNode} className="vox-map-host size-full" />
      </div>
      {flightMap && flightsEnabled && foreground && (
        <HomeFlights map={flightMap} />
      )}
      {mapReady && (
        <div className="home-map-tools" role="group" aria-label="Map controls">
          {flightMap && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Show flights"
              title={
                flightsEnabled
                  ? "Hide flights"
                  : "Show flights · Shares approximate area with adsb.lol"
              }
              aria-pressed={flightsEnabled}
              onClick={toggleFlights}
            >
              <Plane />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => adjustView(0.5)}
          >
            <Plus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => adjustView(-0.5)}
          >
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Reset map view"
            aria-label="Reset map view"
            onClick={() => adjustView(0)}
          >
            <LocateFixed />
          </Button>
        </div>
      )}
      {mapError ? (
        <Alert variant="destructive" className="home-map-message">
          <AlertDescription>{mapError}</AlertDescription>
        </Alert>
      ) : !mapReady ? (
        <p
          role="status"
          className="home-map-message text-xs text-muted-foreground"
        >
          Loading map…
        </p>
      ) : null}
    </>
  );
}
