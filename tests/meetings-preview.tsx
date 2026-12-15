import {
  MeetingRecordingUpdates,
  RecordingControls,
} from "../src/components/meetings/recording-controls";
import { recordingFixture } from "../src/screenshots/meetings";
import { createRoot } from "react-dom/client";
import { meetingLibrary } from "../src/features/meetings/api";
import { MeetingsPage } from "../src/components/meetings/meetings-page";
import {
  meetingFixture,
  meetingFixturePort,
} from "../src/screenshots/meetings";
import { installPlatform, type LiveEvent } from "../src/platform";
import { desktopStore } from "../src/features/desktop-control/store";
import "../src/index.css";
if (!import.meta.env.DEV) throw Error("Development fixture only");
Object.assign(window, { meetingFixture, recordingFixture, meetingFixturePort });
document.documentElement.dataset.theme = "dark";
desktopStore.patch({ timezone: "America/Los_Angeles" });
installPlatform({
  meetings: meetingFixturePort,
  http: {
    request: async () => {
      throw Error("Meeting verification must not call an HTTP API");
    },
  },
  live: {
    subscribe: (handler) => {
      const receive = (event: Event) =>
        handler((event as CustomEvent<LiveEvent>).detail);
      window.addEventListener("meeting-fixture-live", receive);
      return () => window.removeEventListener("meeting-fixture-live", receive);
    },
  },
});
createRoot(document.getElementById("root")!).render(
  <div className="flex h-dvh min-h-0 flex-col">
    {new URLSearchParams(location.search).has("background") ? (
      <MeetingRecordingUpdates
        accountId="fixture-user"
        showActiveCapture={false}
        onOpenMeeting={(id) => void meetingLibrary("fixture-user").select(id)}
      />
    ) : (
      <RecordingControls accountId="fixture-user" />
    )}
    <MeetingsPage accountId="fixture-user" />
  </div>,
);
