// The shape the QA agent asks a model to answer in, and how that answer
// becomes a list of problems. The page is given to the model as numbered
// lines, so a finding points at a line by its number and the exact words are
// taken from the page, not from the model.

import { z } from "zod";
import type { PageLine } from "../../../../shared/page-lines";
import type { JsonSchema } from "../../models/types";
import type { QaProblem } from "../../pipeline/agents";
import { plain } from "../content/schema";

/** What can be wrong, and whether a page with it is stopped rather than shown to the client. */
export const KINDS = {
  "health-promise": { stops: true },
  safety: { stops: true },
  unsupported: { stops: false },
  wrong: { stops: false },
  "left-out": { stops: false },
} as const;
export type FindingKind = keyof typeof KINDS;

export interface Finding extends QaProblem {
  kind: FindingKind;
  /** Where on the page the line is. Empty when something is missing from the page. */
  where: string;
  /** What the writer has to do about it. */
  fix: string;
}

const text = (description: string): JsonSchema => ({ type: "string", description });

export const QA_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      description: "One entry for each problem. Empty when the page has none.",
      items: {
        type: "object",
        properties: {
          line: { type: "integer", description: "The number of the line that is wrong. 0 when the problem is something missing from the page." },
          source: text("The words of the document, a fact or an answer that the line goes against or that is missing from the page, quoted exactly. Empty when the sources say nothing about it."),
          kind: { type: "string", enum: Object.keys(KINDS), description: "What is wrong, as the instructions define it." },
          problem: text("One short, plain sentence for the shop's owner saying what is wrong. No line numbers and no technical words."),
          fix: text("One sentence telling the writer exactly what to change. If a claim has to go, say so. If a value has to change, give the right one from the sources."),
        },
        required: ["line", "source", "kind", "problem", "fix"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings"],
  additionalProperties: false,
};

const answerShape = z.object({
  findings: z.array(z.object({ line: z.number(), source: z.string(), kind: z.string(), problem: z.string(), fix: z.string() })),
});

const MAX_FINDINGS = 25;

const words = (value: string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** Whether a quotation from the sources is one of the product's safety instructions, going by its words. */
function isSafety(source: string, safety: string[]): boolean {
  const said = words(source);
  return safety.some((instruction) => {
    const wanted = [...words(instruction)];
    return wanted.length > 0 && wanted.filter((word) => said.has(word)).length >= wanted.length * 0.6;
  });
}

/**
 * The model's findings, tied to the page's own lines. Null when the form was
 * not followed. `safety` is the product's safety instructions: one that is
 * left out counts as a safety problem whatever the model called it.
 */
export function toFindings(json: unknown, lines: PageLine[], safety: string[] = []): Finding[] | null {
  const parsed = answerShape.safeParse(json);
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const item of parsed.data.findings) {
    if (!(item.kind in KINDS)) return null;
    const kind: FindingKind = item.kind === "left-out" && isSafety(item.source, safety) ? "safety" : (item.kind as FindingKind);
    const problem = plain(item.problem, 400);
    const fix = plain(item.fix, 500);
    if (!problem && !fix) continue;
    const line = lines[item.line - 1];
    const key = `${kind}|${line ? line.text : problem}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const source = plain(item.source, 300);
    findings.push({ kind, stops: KINDS[kind].stops, where: line?.where ?? "", line: line?.text ?? "", problem: problem || fix, fix: [fix || problem, source ? `The sources say: "${source}"` : ""].filter(Boolean).join(" ") });
  }
  // What stops a page comes first, so a long list never loses it.
  return findings.sort((a, b) => Number(b.stops) - Number(a.stops)).slice(0, MAX_FINDINGS);
}
