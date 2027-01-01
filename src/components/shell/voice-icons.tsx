import { useId } from "react";
import { Button } from "@/components/ui/button";
import "./voice-controls.css";

export function VoiceIcon({ kind }: { kind: "mic" | "chat" }) {
  const gloss = useId();
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={gloss} x2="30%" y2="100%">
          <stop stopColor="currentColor" stopOpacity=".68" />
          <stop offset=".5" stopColor="currentColor" stopOpacity=".12" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".42" />
        </linearGradient>
      </defs>
      {kind === "mic" ? (
        <>
          <rect
            x="8"
            y="2"
            width="8"
            height="13"
            rx="4"
            fill={`url(#${gloss})`}
          />
          <path d="M5 10.5v1a7 7 0 0 0 14 0v-1M12 18.5V22M9.5 22h5" />
          <path
            d="M10.4 6q0-1.5 1.6-1.5"
            strokeOpacity=".8"
            strokeWidth="1.2"
          />
        </>
      ) : (
        <>
          <path
            fill={`url(#${gloss})`}
            d="M2.5 10.8C2.5 5.9 6.2 3 12 3s9.5 2.9 9.5 7.8-3.7 8.1-9.5 8.1c-.9 0-1.8-.1-2.6-.3L4.2 21l.9-4.7a7.1 7.1 0 0 1-2.6-5.5Z"
          />
          <path d="M7.5 11h.01M12 11h.01M16.5 11h.01" strokeWidth="2.5" />
        </>
      )}
    </svg>
  );
}

export function EndVoiceButton({
  onClick,
  label = "End session",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="destructive"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="vox-glass-icon voice-hangup"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="currentColor"
        className="size-[18px]"
      >
        <path d="M1.5 13.7C1.5 10.6 6 8 12 8s10.5 2.6 10.5 5.7v1.5c0 1-.9 1.7-1.9 1.5l-3.5-1a1.6 1.6 0 0 1-1.2-1.5v-1.9a12.7 12.7 0 0 0-7.8 0v1.9c0 .7-.5 1.3-1.2 1.5l-3.5 1a1.5 1.5 0 0 1-1.9-1.5Z" />
      </svg>
    </Button>
  );
}
