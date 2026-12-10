/** Product name shown in the app. Kept in one place so it is never hard-coded in screens. */
export const APP_NAME = "Store Agent";

/**
 * True while the app runs on the mock API. Screens show a "Sample data" label
 * when this is on, so simulated behaviour is never mistaken for the real thing.
 */
export const USING_MOCK_API = true;

export { UPLOAD_LIMITS } from "../../shared/limits";

/**
 * How many times a client may ask for a redo of the page, and of the images,
 * for one product. Null means no limit, which is the current decision.
 */
export const REDO_LIMIT: number | null = null;
