// The HTTP API. Each route does three things: works out who is asking, hands
// the request to a service that knows the rules, and returns what the web app
// expects. The shapes returned are the shared types, so the web app's screens
// read them exactly as they read the mock's.

import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from "express";
import helmet from "helmet";
import multer from "multer";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { pinoHttp } from "pino-http";
import type { ApiInfo, JobSummary } from "../../../shared/domain";
import { UPLOAD_LIMITS } from "../../../shared/limits";
import { acceptInvite, checkPlan, createStoreWithInvite, getInvite, renewInvite, signIn, toSession } from "../accounts/service";
import { issueSession, readSession, SESSION_COOKIE, SESSION_DAYS } from "../auth/sessions";
import type { Actor, ClientActor, Context } from "../context";
import { AppError, invalid, notAllowed, notFound, signedOut } from "../errors";
import * as jobs from "../jobs/service";
import { liveAgents } from "../pipeline/createAgents";
import * as stores from "../stores/service";
import type { Upload } from "../storage/uploads";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Who is signed in, or null. Set for every request. */
      actor: Actor | null;
    }
  }
}

const MB = 1024 * 1024;

function requireClient(req: Request): ClientActor {
  if (!req.actor) throw signedOut();
  if (req.actor.role !== "client" || !req.actor.tenantId) throw notAllowed("This account does not belong to a store.");
  return req.actor as ClientActor;
}

function requireOperator(req: Request): Actor {
  if (!req.actor) throw signedOut();
  if (req.actor.role !== "operator") throw notAllowed("This area is for the operator.");
  return req.actor;
}

const toUpload = (file: Express.Multer.File): Upload => ({ filename: file.originalname, mimetype: file.mimetype, size: file.size, path: file.path });

export function createApp(ctx: Context): express.Express {
  const { config } = ctx;
  const app = express();
  app.disable("x-powered-by");
  // In production the server sits behind one proxy that ends HTTPS; its address is not the visitor's.
  if (config.env === "production") app.set("trust proxy", 1);

  app.use(helmet());
  if (config.env !== "test") {
    app.use(pinoHttp({ logger: ctx.logger, autoLogging: { ignore: (req) => req.method === "GET" } }));
  }
  app.use(cookieParser());
  app.use(express.json({ limit: "200kb" }));

  // A request that changes something must come from our own web app. Browsers
  // say where a request comes from; one sent by another site is refused. (The
  // sign-in cookie is also SameSite=Lax, which stops it being sent at all.)
  app.use((req, _res, next) => {
    const origin = req.get("origin");
    if (origin && origin !== config.appOrigin && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      return next(notAllowed("This request did not come from the app."));
    }
    next();
  });

  // Work out who is asking. The account is read again on each request, so a removed account stops working at once.
  app.use(async (req, _res, next) => {
    req.actor = null;
    const userId = await readSession(req.cookies?.[SESSION_COOKIE], config.jwtSecret);
    const user = userId ? await ctx.store.users.get(userId) : null;
    if (user) req.actor = { userId: user.id, email: user.email, role: user.role, tenantId: user.tenantId };
    next();
  });

  const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: config.env === "production", path: "/" };
  const startSession = async (res: Response, userId: string) => {
    res.cookie(SESSION_COOKIE, await issueSession(userId, config.jwtSecret), { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
  };

  // Slows down guessing: after too many wrong tries for one email from one address, wait.
  const failures = new Map<string, number[]>();
  const WINDOW_MS = 15 * 60_000;
  const MAX_FAILURES = 10;
  const recentFailures = (key: string) => (failures.get(key) ?? []).filter((at) => at > ctx.now().getTime() - WINDOW_MS);

  // Uploads are written to a temporary folder while the request is handled, then removed.
  const upload = multer({
    dest: join(tmpdir(), "store-agent-uploads"),
    limits: { fileSize: Math.max(UPLOAD_LIMITS.productFileMaxMb, UPLOAD_LIMITS.photoMaxMb) * MB, files: UPLOAD_LIMITS.maxPhotos + 1, fields: 20, fieldSize: 20_000 },
    // File names arrive as UTF-8, so names in Arabic or with accents are kept as typed.
    ...({ defParamCharset: "utf8" } as object),
  });
  const withFiles = (fields: multer.Field[]): RequestHandler => {
    const parse = upload.fields(fields);
    return (req, res, next) => {
      res.on("close", () => {
        const all = Object.values((req.files as Record<string, Express.Multer.File[]> | undefined) ?? {}).flat();
        for (const file of all) void rm(file.path, { force: true });
      });
      parse(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
          if (error.code === "LIMIT_FILE_SIZE") return next(invalid(`A file is too large. The product file can be up to ${UPLOAD_LIMITS.productFileMaxMb} MB and each photo up to ${UPLOAD_LIMITS.photoMaxMb} MB.`));
          if (error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE") return next(invalid(`Add one product file and at most ${UPLOAD_LIMITS.maxPhotos} photos.`));
          return next(invalid("The upload could not be read. Try again."));
        }
        next(error);
      });
    };
  };
  // Nothing is read from an upload until we know a client is signed in.
  const clientsOnly: RequestHandler = (req, _res, next) => {
    requireClient(req);
    next();
  };
  const filesOf = (req: Request, field: string): Upload[] => ((req.files as Record<string, Express.Multer.File[]> | undefined)?.[field] ?? []).map(toUpload);

  const api = express.Router();

  // What this server is, so the web app can say plainly what is simulated. Needs no sign-in.
  api.get("/info", (_req, res) => {
    // Reading the file is real once a model provider has a key. The other agents are still simulated.
    const live: ApiInfo["liveAgents"] = liveAgents({ modelsEnabled: ctx.models.enabled, odooWrites: ctx.config.odooWrites, websiteWrites: ctx.config.websiteWrites });
    const info: ApiInfo = { data: "server", agents: live.length ? "partly" : "simulated", liveAgents: live, sampleAccounts: ctx.demo?.accounts ?? [], sampleInviteToken: ctx.demo?.inviteToken ?? null };
    res.json(info);
  });

  // ----- Account -----

  api.get("/session", (req, res) => {
    res.json(req.actor ? { email: req.actor.email, role: req.actor.role, tenantId: req.actor.tenantId } : null);
  });

  api.post("/session", async (req, res) => {
    const { email, password } = req.body ?? {};
    const key = `${req.ip}|${typeof email === "string" ? email.trim().toLowerCase() : ""}`;
    if (recentFailures(key).length >= MAX_FAILURES) throw new AppError("not-allowed", "Too many attempts. Wait a few minutes, then try again.", 429);
    try {
      const user = await signIn(ctx, email, password);
      failures.delete(key);
      await startSession(res, user.id);
      res.json(toSession(user));
    } catch (error) {
      failures.set(key, [...recentFailures(key), ctx.now().getTime()]);
      // Forget entries that are too old to count, so the list cannot grow without end.
      if (failures.size > 5000) for (const stale of failures.keys()) if (recentFailures(stale).length === 0) failures.delete(stale);
      throw error;
    }
  });

  api.delete("/session", (_req, res) => {
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  api.get("/invites/:token", async (req, res) => {
    res.json(await getInvite(ctx, req.params.token));
  });

  api.post("/invites/:token/accept", async (req, res) => {
    const user = await acceptInvite(ctx, req.params.token, req.body?.password);
    await startSession(res, user.id);
    res.json(toSession(user));
  });

  // ----- Operator only -----

  api.get("/operator/stores", async (req, res) => {
    requireOperator(req);
    res.json(await stores.listStoreSummaries(ctx));
  });

  api.post("/operator/stores", async (req, res) => {
    requireOperator(req);
    res.status(201).json(await createStoreWithInvite(ctx, req.body ?? {}));
  });

  // A new invitation link for a client who has not joined yet. The earlier ones stop working.
  api.post("/operator/stores/:tenantId/invites", async (req, res) => {
    requireOperator(req);
    res.status(201).json(await renewInvite(ctx, req.params.tenantId));
  });

  api.patch("/operator/stores/:tenantId/plan", async (req, res) => {
    requireOperator(req);
    res.json(await stores.updatePlan(ctx, req.params.tenantId, checkPlan(req.body?.planName, req.body?.productsPerMonth)));
  });

  // The operator sets a store's AI model, for a client who asked for it to be chosen for them.
  api.patch("/operator/stores/:tenantId/ai", async (req, res) => {
    requireOperator(req);
    await stores.setAiProvider(ctx, req.params.tenantId, req.body?.provider ?? null);
    res.json((await stores.listStoreSummaries(ctx)).find((store) => store.tenantId === req.params.tenantId));
  });

  // The operator sets whose house rules a store's products follow.
  api.patch("/operator/stores/:tenantId/profile", async (req, res) => {
    requireOperator(req);
    res.json(await stores.setProfile(ctx, req.params.tenantId, req.body?.profileId ?? null));
  });

  api.get("/operator/jobs", async (req, res) => {
    requireOperator(req);
    const [all, tenants, events] = await Promise.all([ctx.store.jobs.listAll(), ctx.store.tenants.list(), ctx.store.events.listAll()]);
    const names = new Map(tenants.map((tenant) => [tenant.id, tenant.name || "Unnamed store"]));
    // A job's cost is only ever the sum of its usage events.
    const cost = new Map<string, number>();
    for (const event of events) cost.set(event.jobId, (cost.get(event.jobId) ?? 0) + event.costUsd);
    res.json(
      all.map(
        (job): JobSummary => ({
          jobId: job.jobId,
          tenantId: job.tenantId,
          storeName: names.get(job.tenantId) ?? "Unnamed store",
          productName: job.identity.name || "Unnamed product",
          status: job.status,
          costUsd: Math.round((cost.get(job.jobId) ?? 0) * 100) / 100,
          updatedAt: job.updatedAt,
        }),
      ),
    );
  });

  api.get("/operator/runs", async (req, res) => {
    requireOperator(req);
    res.json(await ctx.store.runs.listAll());
  });

  api.get("/operator/usage-events", async (req, res) => {
    requireOperator(req);
    res.json(await ctx.store.events.listAll());
  });

  // ----- Store and setup -----

  api.get("/store", async (req, res) => {
    const actor = requireClient(req);
    res.json(stores.toStore(ctx, await stores.requireTenant(ctx, actor.tenantId)));
  });

  // The client picks which AI model their agents use, or hands the choice back with null.
  api.patch("/store/ai", async (req, res) => {
    const actor = requireClient(req);
    res.json(stores.toStore(ctx, await stores.setAiProvider(ctx, actor.tenantId, req.body?.provider ?? null)));
  });

  api.patch("/store/profile", clientsOnly, withFiles([{ name: "logo", maxCount: 1 }]), async (req, res) => {
    const actor = requireClient(req);
    const [logo] = filesOf(req, "logo");
    // A new logo replaces the old one; removeLogo takes it away; neither leaves it as it is.
    let logoAssetId: string | null | undefined;
    if (logo) logoAssetId = (await jobs.keepPhoto(ctx, actor.tenantId, null, "logo", logo)).id;
    else if (req.body?.removeLogo === "true") logoAssetId = null;
    res.json(await stores.updateProfile(ctx, actor.tenantId, { name: req.body?.name, logoAssetId, skuPrefix: req.body?.skuPrefix }));
  });

  api.post("/store/connections", async (req, res) => {
    const actor = requireClient(req);
    res.json(await stores.connect(ctx, actor.tenantId, req.body));
  });

  api.post("/store/setup-help", async (req, res) => {
    const actor = requireClient(req);
    res.json(await stores.requestSetupHelp(ctx, actor.tenantId, req.body?.note));
  });

  api.post("/store/complete-setup", async (req, res) => {
    const actor = requireClient(req);
    res.json(await stores.completeSetup(ctx, actor.tenantId));
  });

  api.get("/plan-usage", async (req, res) => {
    const actor = requireClient(req);
    res.json(await stores.planUsage(ctx, await stores.requireTenant(ctx, actor.tenantId)));
  });

  // ----- Products -----

  api.get("/jobs", async (req, res) => {
    res.json(await jobs.listJobs(ctx, requireClient(req)));
  });

  api.post(
    "/jobs",
    clientsOnly,
    withFiles([
      { name: "productFile", maxCount: 1 },
      { name: "photos", maxCount: UPLOAD_LIMITS.maxPhotos },
    ]),
    async (req, res) => {
      const actor = requireClient(req);
      const job = await jobs.createJob(ctx, actor, { productFile: filesOf(req, "productFile")[0], photos: filesOf(req, "photos"), imageMode: req.body?.imageMode });
      res.status(201).json(job);
    },
  );

  api.get("/activity", async (req, res) => {
    const jobId = typeof req.query.jobId === "string" ? req.query.jobId : undefined;
    res.json(await jobs.listActivity(ctx, requireClient(req), jobId));
  });

  api.get("/jobs/:jobId", async (req, res) => {
    res.json(await jobs.getJob(ctx, requireClient(req), req.params.jobId));
  });

  api.post("/jobs/:jobId/answers", async (req, res) => {
    res.json(await jobs.answerQuestion(ctx, requireClient(req), req.params.jobId, req.body?.questionId, req.body?.answer));
  });

  api.post("/jobs/:jobId/retry", async (req, res) => {
    res.json(await jobs.retryJob(ctx, requireClient(req), req.params.jobId));
  });

  api.patch("/jobs/:jobId/key-fields", async (req, res) => {
    res.json(await jobs.updateKeyFields(ctx, requireClient(req), req.params.jobId, req.body ?? {}));
  });

  api.post("/jobs/:jobId/confirm-page", async (req, res) => {
    res.json(await jobs.confirmPage(ctx, requireClient(req), req.params.jobId));
  });

  api.put("/jobs/:jobId/images/order", async (req, res) => {
    res.json(await jobs.reorderImages(ctx, requireClient(req), req.params.jobId, req.body?.files));
  });

  api.post("/jobs/:jobId/images/remove", async (req, res) => {
    res.json(await jobs.removeImage(ctx, requireClient(req), req.params.jobId, req.body?.file));
  });

  api.post("/jobs/:jobId/images/replace", clientsOnly, withFiles([{ name: "upload", maxCount: 1 }]), async (req, res) => {
    res.json(await jobs.replaceImage(ctx, requireClient(req), req.params.jobId, req.body?.file, filesOf(req, "upload")[0]));
  });

  api.post("/jobs/:jobId/confirm-images", async (req, res) => {
    res.json(await jobs.confirmImages(ctx, requireClient(req), req.params.jobId));
  });

  api.post("/jobs/:jobId/change-requests", async (req, res) => {
    res.json(await jobs.requestChanges(ctx, requireClient(req), req.params.jobId, req.body?.target, req.body?.note, req.body?.imageFile));
  });

  // ----- Files -----

  // A stored file, only for the store it belongs to (or the operator).
  api.get("/files/:assetId", async (req, res) => {
    if (!req.actor) throw signedOut();
    const asset = await ctx.store.assets.get(req.params.assetId);
    if (!asset || (req.actor.role !== "operator" && asset.tenantId !== req.actor.tenantId)) throw notFound("This file could not be found.");
    const picture = asset.contentType.startsWith("image/");
    // The browser may keep a copy, but must ask each time whether it may still show it.
    // So a file stops being shown as soon as the person signs out, yet is not sent twice.
    const etag = `"${asset.sha256}"`;
    res.set({ ETag: etag, "Cache-Control": "private, no-cache" });
    if (req.get("if-none-match") === etag) {
      res.status(304).end();
      return;
    }
    res.set({
      "Content-Type": asset.contentType,
      "Content-Length": String(asset.size),
      // Shown as a picture or downloaded, never run: a file is data, whatever is inside it.
      "Content-Disposition": `${picture ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(asset.filename)}`,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
    });
    // If the file breaks off half-way, the response ends there; the server carries on.
    await pipeline(await ctx.files.read(asset.storageKey), res).catch((error: NodeJS.ErrnoException) => {
      // A browser that stops loading a picture (the person moved on) is not a problem worth a log line.
      if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") ctx.logger.warn({ err: error, assetId: asset.id }, "A file could not be sent in full.");
    });
  });

  api.use((_req, _res, next) => next(notFound("There is nothing at this address.")));
  app.use("/api", api);

  const onError: ErrorRequestHandler = (error, req, res, _next) => {
    if (error instanceof AppError) {
      res.status(error.status).json({ error: { code: error.code, message: error.message } });
      return;
    }
    // A body that is not valid JSON, or is too large, is the caller's mistake.
    const status = typeof error?.status === "number" && error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) ctx.logger.error({ err: error, path: req.path }, "A request failed unexpectedly.");
    res.status(status).json({
      error: status === 500 ? { code: "unavailable", message: "Something went wrong on our side. Try again in a moment." } : { code: "not-allowed", message: "This request could not be read." },
    });
  };
  app.use(onError);

  return app;
}
