// The one place that decides which API implementation the app uses.
// Phase 3 swaps createMockApi() for the real HTTP client here and nowhere else.

import { createMockApi } from "./mock/mockApi";
import type { StoreAgentApi } from "./types";

export const api: StoreAgentApi = createMockApi();

export { ApiError } from "./types";
export type { ChangeTarget, NewJobInput, StoreAgentApi } from "./types";
