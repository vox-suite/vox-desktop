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
  const { mapNode, mapReady, mapError } = useMissionMap({
    callActive,
    voxSpeaking,
    foreground,
  });

  return (
    <>
      <div className="vox-map-frame pointer-events-auto absolute inset-0">
        <div ref={mapNode} className="vox-map-host size-full" />
      </div>
      {mapError ? (
        <Alert
          variant="destructive"
          className="absolute bottom-20 left-1/2 z-40 w-auto max-w-md -translate-x-1/2"
        >
          <AlertDescription>{mapError}</AlertDescription>
        </Alert>
      ) : !mapReady ? (
        <p className="pointer-events-none absolute bottom-20 left-1/2 z-40 -translate-x-1/2 text-xs text-muted-foreground">
          Loading map…
        </p>
      ) : null}
    </>
  );
}
