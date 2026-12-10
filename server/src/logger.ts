import pino from "pino";

/**
 * The server's log. Anything that could carry a secret is removed before a
 * line is written: sign-in cookies, passwords, and the clients' API keys.
 */
export function createLogger(env: "development" | "test" | "production") {
  return pino({
    level: env === "test" ? "silent" : "info",
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        'res.headers["set-cookie"]',
        "*.password",
        "*.apiKey",
        "*.consumerKey",
        "*.consumerSecret",
        "*.secret",
        "*.passwordHash",
      ],
      censor: "[removed]",
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
