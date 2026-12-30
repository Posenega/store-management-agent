import pino from "pino";

/**
 * The server's log. Anything that could carry a secret is removed before a
 * line is written: sign-in cookies, passwords, and the clients' API keys.
 */
export function createLogger(env: "development" | "test" | "production") {
  return pino({
    level: env === "test" ? "silent" : "info",
    // One readable line per event on a developer's machine; JSON for whatever collects logs in production.
    ...(env === "development" ? { transport: { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" } } } : {}),
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        'res.headers["set-cookie"]',
        "*.password",
        "*.apiKey",
        "*.consumerKey",
        "*.consumerSecret",
        "*.wpPassword",
        "*.secret",
        "*.passwordHash",
      ],
      censor: "[removed]",
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
