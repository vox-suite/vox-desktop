import { Plus, Minus, LocateFixed } from "lucide-react";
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
  const { mapNode, mapReady, mapError, adjustView } = useMissionMap({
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
      {mapReady && (
        <div className="home-map-tools" role="group" aria-label="Map controls">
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
