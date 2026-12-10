import { useEffect } from "react";
import { APP_NAME } from "../config";

/** Names the browser tab after the screen, so tabs and screen readers say where you are. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
