export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type HttpRequest = {
  method: HttpMethod;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  rawBodyBase64?: string;
  timeoutMs?: number;
};

export interface HttpPort {
  request<T>(req: HttpRequest): Promise<T>;
}

export type LiveEvent = { type: string; [key: string]: unknown };

export interface LivePort {
  subscribe(handler: (event: LiveEvent) => void): () => void;
  canvasConnected?(): Promise<boolean>;
}

export interface BrowserPort {
  openExternal(url: string): Promise<void>;
}

export interface CachePort {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  clear(): Promise<void>;
}

export interface Platform {
  kram?: {
    refresh?(): Promise<void>;
    onOpen(handler: (name: string) => void): () => void;
    save(
      owner: string,
      body: Record<string, unknown>,
    ): Promise<"Recorded" | "Queued">;
  };
  permissions?: import("./permissions").PermissionPort;
  window?: {
    subscribeFocus(handler: (focused: boolean) => void): Promise<() => void>;
  };
  notifications?: {
    connectorSyncFailed(instanceId: string, provider: string): Promise<void>;
  };
  meetings?: import("@/features/meetings/types").MeetingsPort;
  cache?: CachePort;
  browser?: BrowserPort;
  http: HttpPort;
  live: LivePort;
}
