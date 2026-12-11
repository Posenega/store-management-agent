import { randomBytes } from "node:crypto";

/** A new identifier that cannot be guessed: a short prefix saying what it names, then random characters. */
export const newId = (prefix: string): string => `${prefix}_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;
