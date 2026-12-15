import type { Meeting, MeetingSummary as MeetingListItem } from "./types";
export function meetingProgress(
  meeting: Meeting,
  processing: MeetingListItem["processing"],
  hasTranscript: boolean,
) {
  const needsRecap = !meeting.analysis || meeting.analysis.stale;
  if (meeting.state === "recording") return null;
  if (processing === "retrying_transcription")
    return {
      label:
        "Audio saved on this Mac. Vox will retry transcription automatically.",
      active: false,
    };
  if (processing === "transcribing")
    return {
      label: hasTranscript ? "Updating transcript…" : "Transcribing recording…",
      active: true,
    };
  if (processing === "queued_transcription")
    return { label: "Transcript queued", active: false };
  if (needsRecap && meeting.auto_summary === "retrying") {
    return { label: "Recap delayed. Vox will retry.", active: false };
  }
  if (
    processing === "preparing_recap" ||
    (needsRecap && hasTranscript && meeting.auto_summary === "pending")
  ) {
    return { label: "Preparing recap…", active: true };
  }
  if (processing === "saving")
    return {
      label: hasTranscript
        ? "Transcript ready. Saving meeting…"
        : "Saving meeting…",
      active: true,
    };
  return null;
}
