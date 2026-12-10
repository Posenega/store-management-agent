// The one place that decides which API implementation the app uses.
// Phase 3 swaps createMockApi() for the real HTTP client here and nowhere else.

import { REDO_LIMIT } from "../config";
import { createMockApi } from "./mock/mockApi";
import type { StoreAgentApi } from "./types";

export const api: StoreAgentApi = createMockApi({ redoLimit: REDO_LIMIT });

export { ApiError } from "./types";
export type { ChangeTarget, KeyFields, NewJobInput, StoreAgentApi } from "./types";
