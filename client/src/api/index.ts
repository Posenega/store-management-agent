// The one place that decides which API implementation the app uses.
//
// With VITE_API_URL set (for example "/api"), the app talks to the real server.
// Without it, everything is invented in the browser by the mock, which needs
// no server at all. No screen knows which one it has.

import { REDO_LIMIT } from "../config";
import { createHttpApi } from "./http/httpApi";
import { createMockApi } from "./mock/mockApi";
import type { StoreAgentApi } from "./types";

const serverUrl = import.meta.env.VITE_API_URL as string | undefined;

/** Sent on the window when the server says the sign-in has ended, so the app can return to the sign-in screen. */
export const SIGNED_OUT_EVENT = "store-agent:signed-out";

export const api: StoreAgentApi = serverUrl
  ? createHttpApi({ baseUrl: serverUrl, onSignedOut: () => window.dispatchEvent(new Event(SIGNED_OUT_EVENT)) })
  : createMockApi({ redoLimit: REDO_LIMIT });

export { ApiError } from "./types";
export type { ChangeTarget, KeyFields, NewJobInput, StoreAgentApi } from "./types";
