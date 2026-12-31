import { afterEach, describe, expect, it } from "vitest";
import { pageLines } from "../../shared/page-lines";
import type { Fact, Job } from "../../shared/product-schema";
import { buildSamplePage } from "../../shared/sample-content";
import { contentRequest } from "../src/agents/content/agent";
import { toPage } from "../src/agents/content/schema";
import { checkRequest, corrections, missingParts } from "../src/agents/qa/agent";
import { plantMistakes, PLANTS, sees } from "../src/agents/qa/plant";
import { toFindings } from "../src/agents/qa/schema";
import type { JobRecord } from "../src/data/types";
import { emptyFacts } from "../src/jobs/blank";
import { ModelError } from "../src/models/types";
import { BATH_STEP, fact, fakeProvider, pageAnswer, type Reply } from "./fixtures";
import { createTestServer, upload, type TestServer } from "./helpers";

let server: TestServer;
afterEach(() => server?.close());

const finding = (changes: Record<string, unknown> = {}) => ({ line: 2, source: "", kind: "unsupported", problem: "The file does not say this.", fix: "Take it out.", ...changes });
const facts = (...values: string[]): Fact[] => values.map((value) => ({ value }));
const written = () => toPage(pageAnswer() as never, { productName: "Bath Step", storeName: "Test Store", categories: [] }).page;
const jobWith = (changes: Partial<JobRecord> = {}) =>
  ({ jobId: "j", identity: { name: "Bath Step", sku: "", price: null, productType: "simple", options: [], variants: [] }, facts: emptyFacts(), questionsForClient: [], page: written(), confirmations: { page: null, images: null }, ...changes }) as unknown as JobRecord;
const STORE = { name: "Test Store", categories: [], profileId: null };

describe("what the model is asked", () => {
  it("gets the page as numbered lines, and everything that counts as a source", () => {
    const job = jobWith({
      facts: { ...emptyFacts(), safety: facts("Do not stand on the edge.") },
      questionsForClient: [
        { id: "q-1", field: "facts.warranty", question: "How long is the warranty?", answer: "Two years", blocking: false },
        { id: "q-2", field: "facts.weight", question: "How heavy is it?", answer: null, blocking: false },
      ],
    });
    const { text, schemaName } = checkRequest({ job, store: STORE, requests: ["Say that it stacks."], document: { filename: "step.txt", text: "THE DOCUMENT'S WORDS", file: null } });
    expect(schemaName).toBe("page_check");
    for (const part of ["safety: Do not stand on the edge.", "Two years", "- Say that it stacks.", "THE DOCUMENT'S WORDS", "1. [product title] Bath Step", "2. [tagline] A steadier step in."]) expect(text).toContain(part);
    expect(text).not.toContain("How heavy is it?");
    expect(text).not.toContain("HOUSE RULES");
  });

  it("is told the store's house rules, so lines they ask for are not reported", () => {
    const { text } = checkRequest({ job: jobWith(), store: { ...STORE, profileId: "novafield" }, requests: [], document: null });
    expect(text).toContain("THE STORE'S HOUSE RULES");
    expect(text).toContain("Available in Lebanon.");
  });
});

describe("reading the model's answer", () => {
  const lines = pageLines(written(), "Bath Step");

  it("takes the words of a line from the page, not from the model", () => {
    const [found] = toFindings({ findings: [finding({ line: 2 })] }, lines)!;
    expect(found).toMatchObject({ line: "A steadier step in.", where: "tagline", stops: false });
  });

  it("keeps a finding about something missing, or with a line number the page does not have", () => {
    expect(toFindings({ findings: [finding({ line: 0 }), finding({ line: 999, problem: "Something else." })] }, lines)!.map((item) => item.line)).toEqual(["", ""]);
  });

  it("refuses an answer that did not follow the form", () => {
    expect(toFindings({ findings: [finding({ kind: "style" })] }, lines)).toBeNull();
    expect(toFindings({ pass: true }, lines)).toBeNull();
  });

  it("puts what stops a page first, and lists a repeated finding once", () => {
    const found = toFindings({ findings: [finding(), finding(), finding({ line: 3, kind: "health-promise" })] }, lines)!;
    expect(found.map((item) => [item.kind, item.stops])).toEqual([["health-promise", true], ["unsupported", false]]);
  });

  it("treats a lost safety instruction as one, even when the model calls it an omission", () => {
    const lost = (source: string) => toFindings({ findings: [finding({ line: 0, kind: "left-out", source })] }, lines, ["Check the rubber feet before each use."])![0];
    expect(lost("Check the rubber feet before each use")).toMatchObject({ kind: "safety", stops: true });
    expect(lost("Wipe with a damp cloth")).toMatchObject({ kind: "left-out", stops: false });
  });
});

describe("parts that are missing, found without a model", () => {
  const without = (type: string) => {
    const page = written();
    for (const tab of page.tabs) tab.blocks = tab.blocks.filter((block) => block.type !== type);
    return page;
  };

  it("finds nothing on a complete page", () => {
    expect(missingParts(jobWith({ facts: { ...emptyFacts(), safety: facts("Do not exceed 190 kg."), dimensions: { value: "40 x 35 x 10 cm" } } }))).toEqual([]);
  });

  it("stops a page with no safety box when the file gives safety instructions, and only then", () => {
    const page = without("warn");
    expect(missingParts(jobWith({ page, facts: { ...emptyFacts(), safety: facts("Do not exceed 190 kg.") } }))).toMatchObject([{ kind: "safety", stops: true, line: "" }]);
    expect(missingParts(jobWith({ page }))).toEqual([]);
  });

  it("notices lost care instructions, a lost specification table and an empty heading", () => {
    const care = { ...emptyFacts(), care: facts("Wipe with a damp cloth.") };
    expect(missingParts(jobWith({ facts: care })).map((item) => item.kind)).toEqual(["left-out"]);
    expect(missingParts(jobWith({ page: { ...without("spec") }, facts: { ...emptyFacts(), weight: { value: "2 kg" } } })).some((item) => item.problem.includes("specification table"))).toBe(true);
    const page = written();
    page.tabs[1].blocks.push({ type: "h3", text: "How to clean it" });
    expect(missingParts(jobWith({ page }))).toMatchObject([{ line: "How to clean it", stops: false }]);
  });
});

describe("the planted mistakes", () => {
  it("each change the page, and are recognised when they are reported", () => {
    const good = written();
    const warn = good.tabs[1].blocks.find((block) => block.type === "warn");
    if (warn?.type === "warn") warn.items.push("Check the rubber feet before each use.", "Keep it away from open fire.");
    for (const plant of PLANTS) {
      const { page, planted } = plantMistakes(good, [plant]);
      expect(planted).toHaveLength(1);
      expect(page).not.toEqual(good);
      const [mistake] = planted;
      const report = { kind: mistake.kinds[0], stops: false, where: "", line: mistake.missing ? "" : mistake.line, problem: mistake.missing ? `Missing: ${mistake.line}` : "Wrong.", fix: "" };
      expect(sees(report, mistake)).toBe(true);
      expect(sees({ ...report, line: "Another line", problem: "Wrong." }, mistake)).toBe(false);
      if (!mistake.missing) expect(pageLines(page, "x").some((line) => line.text === mistake.line)).toBe(true);
    }
  });
});

describe("the writer, given corrections", () => {
  const input = { job: jobWith(), store: STORE, note: '1. The tagline "Holds 500 kg": take it out.', document: { filename: "step.txt", text: "Holds 190 kg.", file: null } };

  it("does not take the check's words as a source, so a wrong number it quotes stays unsupported", () => {
    const { request, sources, wording } = contentRequest({ ...input, fromCheck: true });
    expect(sources.join(" ")).not.toContain("500");
    expect(request.text).toContain("CORRECTIONS TO MAKE");
    expect(request.text).not.toContain("REQUEST FOR A CHANGE");
    // The page still has to be in its own words.
    expect(wording).toEqual(["Holds 190 kg."]);
  });

  it("keeps what the client asked for earlier, as a source and as an instruction", () => {
    const { request, sources, wording } = contentRequest({ ...input, fromCheck: true, requests: ["The warranty is 3 years."] });
    expect(sources).toContain("The warranty is 3 years.");
    expect(request.text).toContain("CHANGES THE CLIENT ASKED FOR EARLIER");
    expect(wording).toEqual([]);
  });

  it("still takes a client's request as a source, once", () => {
    const { request, sources } = contentRequest({ ...input, note: "Say it holds 200 kg.", requests: ["Say it holds 200 kg."] });
    expect(sources).toContain("Say it holds 200 kg.");
    expect(request.text).toContain("REQUEST FOR A CHANGE");
    expect(request.text).not.toContain("EARLIER");
  });
});

describe("through the app", () => {
  async function start(checks: Reply[], pages: Reply[] = [pageAnswer()]) {
    const model = fakeProvider("claude", [BATH_STEP], { checks, pages });
    server = await createTestServer({ models: [model.provider] });
    const { browser } = await server.addClient("owner@example.test");
    const { jobId }: Job = (await upload(browser).expect(201)).body;
    await server.orchestrator.drain();
    const read = async (): Promise<Job> => (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    const agents = async () => (await server.store.runs.listByJob(jobId)).map((run) => run.agent).reverse();
    return { model, browser, jobId, read, agents };
  }
  /** A writer that writes one page at first and another once it is given corrections. */
  const corrected = (first: Record<string, unknown>, then: Record<string, unknown>): Reply => (request) => (request.text.includes("CORRECTIONS TO MAKE") ? then : first);
  it("sends a page back for a lost safety box even when the model finds nothing", async () => {
    const intake = { ...BATH_STEP, facts: [...(BATH_STEP.facts as object[]), fact("safety", "Do not stand on the edge.", 2)] };
    const blocks = (pageAnswer().blocks as { type: string }[]).filter((block) => block.type !== "warn");
    const model = fakeProvider("claude", [intake], { pages: [pageAnswer({ blocks })] });
    server = await createTestServer({ models: [model.provider] });
    const { browser } = await server.addClient("owner@example.test");
    const { jobId }: Job = (await upload(browser).expect(201)).body;
    await server.orchestrator.drain();
    const job: Job = (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    expect(model.pageRequests.at(-1)!.text).toContain("Missing from the page: The page has no safety box");
    expect(job.failure?.reason).toContain("a safety instruction or a health claim");
  });

  const bad = { findings: [finding({ line: 2, problem: "Your file does not call it steadier.", fix: "Use another tagline." })] };

  it("hands a good page over with nothing to look at, and counts the call's cost", async () => {
    const { model, read, jobId } = await start([{ findings: [] }]);
    expect(await read()).toMatchObject({ status: "awaiting-page-confirmation", pageDoubts: [] });
    expect(model.checkRequests).toHaveLength(1);
    const events = (await server.store.events.listAll()).filter((event) => event.jobId === jobId && event.agent === "qa");
    expect(events).toMatchObject([{ provider: "Claude (Anthropic)", costUsd: model.costUsd }]);
  });

  it("sends the page back with what to fix, and checks the new one", async () => {
    const { model, read, agents } = await start([bad, { findings: [] }], [corrected(pageAnswer(), pageAnswer({ tagline: "Low and wide" }))]);
    const job = await read();
    expect(job).toMatchObject({ status: "awaiting-page-confirmation", pageDoubts: [], page: { shortDescription: { tagline: "Low and wide." } } });
    expect(await agents()).toEqual(["intake", "content", "image", "qa", "content", "qa"]);
    expect(model.pageRequests.at(-1)!.text).toContain('The tagline "A steadier step in.": Your file does not call it steadier. Use another tagline.');
    expect(model.checkRequests[1].text).toContain("Low and wide.");
    // The client did not ask for that rewrite, so it is not counted as theirs.
    expect(job.redoCounts.page).toBe(0);
  });

  it("shows the client what is left after two rewrites, instead of stopping", async () => {
    const { read, agents } = await start([bad]);
    expect(await read()).toMatchObject({ status: "awaiting-page-confirmation", pageDoubts: [{ line: "A steadier step in.", problem: "Your file does not call it steadier." }] });
    expect((await agents()).filter((agent) => agent === "content")).toHaveLength(3);
  });

  it.each(["health-promise", "safety"])("stops the product when a %s problem is left, and tries again on a retry", async (kind) => {
    const { browser, jobId, read } = await start([bad, bad, { findings: [finding({ kind }), finding({ line: 3 })] }, { findings: [] }]);
    const job = await read();
    expect(job.status).toBe("failed");
    expect(job.failure?.reason).toContain("a safety instruction or a health claim");
    await browser.post(`/api/jobs/${jobId}/retry`).expect(200);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
  });

  it("starts afresh when the client asks for a change, and treats what they wrote as true", async () => {
    const { model, browser, jobId, read } = await start([bad, bad, bad, bad, { findings: [] }]);
    await browser.post(`/api/jobs/${jobId}/change-requests`).send({ target: "page", note: "It is a steadier step, we tested it." }).expect(200);
    await server.orchestrator.drain();
    expect(await read()).toMatchObject({ status: "awaiting-page-confirmation", pageDoubts: [] });
    expect(model.checkRequests.at(-1)!.text).toContain("- It is a steadier step, we tested it.");
    // The rewrite after that check still knew the client's request.
    expect(model.pageRequests.at(-1)!.text).toContain("CHANGES THE CLIENT ASKED FOR EARLIER");
  });

  it("does not check a page again once the client has confirmed it", async () => {
    const { model, browser, jobId, read } = await start([bad, bad, bad, bad]);
    await browser.post(`/api/jobs/${jobId}/confirm-page`).expect(200);
    await browser.post(`/api/jobs/${jobId}/change-requests`).send({ target: "images", note: "Brighter, please." }).expect(200);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-image-confirmation");
    expect(model.checkRequests).toHaveLength(3);
  });

  it("never passes on a page it could not check", async () => {
    const { read } = await start([new ModelError("auth", "claude", "invalid x-api-key sk-123")]);
    const job = await read();
    expect(job.status).toBe("failed");
    expect(job.failure?.reason).toBe("We could not check this page because of a problem on our side. Try again later, or contact us.");
  });

  it("drops a question about a number once a rewrite has taken the number out", async () => {
    const { read } = await start([bad, { findings: [] }], [corrected(pageAnswer({ tagline: "Holds 500 kg" }), pageAnswer())]);
    const job = await read();
    expect(job.questionsForClient.some((question) => question.field === "page.check")).toBe(false);
    expect(new Set(job.questionsForClient.map((question) => question.id)).size).toBe(job.questionsForClient.length);
  });
});

it("lists corrections so that each can be followed", () => {
  const found = toFindings({ findings: [finding({ source: "Holds 190 kg" }), finding({ line: 0, problem: "A care line is missing." })] }, pageLines(written(), "Bath Step"))!;
  expect(corrections(found)).toBe('1. The tagline "A steadier step in.": The file does not say this. Take it out. The sources say: "Holds 190 kg"\n2. Missing from the page: A care line is missing. Take it out.');
});

it("gives a page's lines without markup, one for each card", () => {
  const page = buildSamplePage(jobWith({ identity: { name: "Sample", sku: "", price: null, productType: "simple", options: [], variants: [] } }) as unknown as Job);
  const lines = pageLines(page, "Sample");
  expect(lines[0]).toEqual({ where: "product title", text: "Sample" });
  expect(lines.every((line) => line.text && !/<|>/.test(line.text))).toBe(true);
  expect(lines.filter((line) => line.where === "feature card")).toHaveLength(page.description.flatMap((block) => (block.type === "cards" ? block.items : [])).length);
});
