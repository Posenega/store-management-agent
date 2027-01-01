// Which calls cost real money. A simulated agent's call carries an invented
// price so the cost screens have something to add up: nothing was paid for it.

import type { UsageEvent } from "../types/domain";

/** The names the server's simulated agents gave their calls before such calls were marked. */
const SIMULATED_NAMES = ["Simulated model", "Simulated image tool"];

/** True when nothing was paid for this call. */
export const isSimulated = (event: Pick<UsageEvent, "simulated" | "provider">): boolean => event.simulated ?? SIMULATED_NAMES.includes(event.provider);

/** The calls that were really paid for, and the simulated ones. Together they are all of `events`. */
export function splitPaid(events: UsageEvent[]): { paid: UsageEvent[]; simulated: UsageEvent[] } {
  return { paid: events.filter((event) => !isSimulated(event)), simulated: events.filter(isSimulated) };
}

/**
 * The calls of one run in a line, grouped by who was called: "Image tool, 4
 * calls, 4 images" reads better than the same call listed four times. A model
 * call gives its tokens, an image call its images, and a simulated one says
 * "not paid".
 */
export function describeCalls(events: UsageEvent[]): string {
  if (events.length === 0) return "None";
  const groups = new Map<string, { name: string; calls: number; tokensIn: number; tokensOut: number; counted: boolean; images: number; simulated: boolean }>();
  for (const event of events) {
    const simulated = isSimulated(event);
    // A real call names its model.
    const name = event.model ? `${event.provider} (${event.model})` : event.provider;
    // A paid and a simulated call to the same name are never added together.
    const key = `${simulated ? "simulated" : "paid"}:${name}`;
    const sum = groups.get(key) ?? { name, calls: 0, tokensIn: 0, tokensOut: 0, counted: false, images: 0, simulated };
    sum.calls++;
    if (event.inputTokens !== undefined && event.outputTokens !== undefined) {
      sum.tokensIn += event.inputTokens;
      sum.tokensOut += event.outputTokens;
      sum.counted = true;
    }
    sum.images += event.images ?? 0;
    groups.set(key, sum);
  }
  const number = (value: number) => value.toLocaleString("en-US");
  return [...groups.values()]
    .map((sum) =>
      [
        sum.name,
        `${sum.calls} ${sum.calls === 1 ? "call" : "calls"}`,
        ...(sum.counted ? [`${number(sum.tokensIn)} tokens in and ${number(sum.tokensOut)} out`] : []),
        ...(sum.images > 0 ? [`${number(sum.images)} ${sum.images === 1 ? "image" : "images"}`] : []),
        ...(sum.simulated ? ["not paid"] : []),
      ].join(", "),
    )
    .join("; ");
}
