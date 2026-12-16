import { TasksPage } from "../src/components/tasks-page";
import {
  MeetingRecordingUpdates,
  RecordingControls,
} from "../src/components/meetings/recording-controls";
import { recordingFixture } from "../src/screenshots/meetings";
import { createRoot } from "react-dom/client";
import { MeetingsPage } from "../src/components/meetings/meetings-page";
import {
  meetingFixture,
  meetingFixturePort,
} from "../src/screenshots/meetings";
import {
  installPlatform,
  type LiveEvent,
  type HttpRequest,
} from "../src/platform";
import { desktopStore } from "../src/features/desktop-control/store";
import "../src/index.css";
if (!import.meta.env.DEV) throw Error("Development fixture only");
Object.assign(window, { meetingFixture, recordingFixture, meetingFixturePort });
document.documentElement.dataset.theme = "dark";
desktopStore.patch({ timezone: "America/Los_Angeles" });
const tasks = [
  {
    id: "one",
    subtasks: [
      { id: "first", title: "Estimate costs", done: false, manual: false },
    ],
    state: "suggested",
    title: "Send the launch proposal",
    created_at: "2029-01-11T11:00:00Z",
    description: "Include milestones and implementation costs.",
    due: "2030-02-01T09:00:00Z",
    estimated: true,
    origin: "meeting_unassigned",
    meeting_id: "meeting",
  },
];
installPlatform({
  meetings: meetingFixturePort,
  http: {
    request: async <T,>(request: HttpRequest) => {
      if (request.path === "/v1/connector-accounts/tasks") {
        if (request.method === "GET") {
          window.dispatchEvent(new Event("task-read"));
          return structuredClone(tasks) as T;
        }
        tasks.push({
          ...tasks[0],
          id: "two",
          subtasks: [],
          description: "",
          created_at: new Date().toISOString(),
          origin: "manual",
          meeting_id: "",
          estimated: false,
          state: "confirmed",
          ...(request.body as { title: string; due: string }),
        });
        return {} as T;
      }
      if (request.path.startsWith("/v1/connector-accounts/tasks/")) {
        const task = tasks.find((t) => request.path.endsWith("/" + t.id))!;
        if (sessionStorage.getItem("holdMove")) {
          await new Promise<void>((_resolve, reject) =>
            window.addEventListener(
              "release-move",
              () => reject(new Error("Save failed")),
              { once: true },
            ),
          );
        }
        const edit = request.body as {
          add_subtask?: string;
          subtask?: { id: string; done: boolean };
        };
        if (edit.add_subtask)
          task.subtasks.push({
            id: crypto.randomUUID(),
            title: edit.add_subtask,
            done: false,
            manual: true,
          });
        else if (edit.subtask)
          Object.assign(
            task.subtasks.find((step) => step.id === edit.subtask?.id)!,
            edit.subtask,
            { manual: true },
          );
        else Object.assign(task, request.body);
        return {} as T;
      }
      const body = request.body as {
        message?: string;
        meetings_only?: boolean;
      };
      if (
        request.path === "/v1/connector-accounts/agent/chat" &&
        body.meetings_only &&
        body.message === "Planning mein kya decide kiya?"
      ) {
        return {
          reply: "Pehle local recording pe focus karenge.",
          references: [
            {
              meeting_id: "00000000-0000-4000-8000-000000000001",
              title: "Product planning",
              created_ms: 1793203200000,
              start_ms: 12000,
              projection: "transcript",
            },
          ],
        } as T;
      }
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
  location.search === "?tasks" ? (
    <TasksPage
      onOpenMeeting={(id) => {
        location.hash = id;
      }}
    />
  ) : (
    <div className="flex h-dvh min-h-0 flex-col">
      {new URLSearchParams(location.search).has("background") ? (
        <MeetingRecordingUpdates
          accountId="fixture-user"
          showActiveCapture={false}
        />
      ) : (
        <RecordingControls accountId="fixture-user" />
      )}
      <MeetingsPage accountId="fixture-user" />
    </div>
  ),
);
