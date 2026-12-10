import { useLayoutEffect, useRef } from "react";
import { cx } from "../../lib/format";
import { STAGES, TONE_LABEL, type GraphNodeId, type LiveState, type Stage, type StageLive } from "../../lib/live";
import { ProductChip, STAGE_META, Tip, TONE_CLASS, ToneMark } from "./parts";

/** The agent whose details a step opens. The two confirmations and "Live" belong to no agent. */
const STAGE_NODE: Partial<Record<Stage, GraphNodeId>> = { read: "intake", write: "content", images: "image", check: "qa", publish: "publisher" };

const YOUR_TURN = new Set<Stage>(["confirm-page", "confirm-images"]);
const SHOWN = 4;

interface SimpleFlowProps {
  state: LiveState;
  now: Date;
  /** Opens the details of the agent behind a step. */
  onOpen: (node: GraphNodeId) => void;
  /** Whether cards may slide. Off under reduced motion and when paused. */
  animate: boolean;
  /** Drawn faded and switched off, behind the empty state. */
  muted?: boolean;
}

/**
 * The client's default view: the steps a product goes through, left to right,
 * with each product sitting on the step it has reached.
 */
export function SimpleFlow({ state, now, onOpen, animate, muted = false }: SimpleFlowProps) {
  const root = useRef<HTMLOListElement>(null);
  const places = useRef(new Map<string, { left: number; top: number }>());

  // When a product has moved since the last drawing, slide it from where it was.
  useLayoutEffect(() => {
    const list = root.current;
    if (!list) return;
    const origin = list.getBoundingClientRect();
    const next = new Map<string, { left: number; top: number }>();
    list.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((chip) => {
      const rect = chip.getBoundingClientRect();
      const place = { left: rect.left - origin.left, top: rect.top - origin.top };
      const id = chip.dataset.flipId ?? "";
      next.set(id, place);
      const before = places.current.get(id);
      if (!before || !animate || typeof chip.animate !== "function") return;
      const dx = before.left - place.left;
      const dy = before.top - place.top;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      chip.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 500, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    });
    places.current = next;
  });

  return (
    // The steps run left to right when their box is wide enough, and become a list when it is not.
    <div className="@container">
      <ol ref={root} aria-label="Steps" inert={muted} className={cx("flex flex-col gap-4 @xl:grid @xl:grid-cols-8 @xl:gap-0", muted && "opacity-40")}>
        {STAGES.map((stage, index) => (
          <StageColumn key={stage} live={state.stages[stage]} now={now} onOpen={onOpen} last={index === STAGES.length - 1} />
        ))}
      </ol>
    </div>
  );
}

function StageColumn({ live, now, onOpen, last }: { live: StageLive; now: Date; onOpen: (node: GraphNodeId) => void; last: boolean }) {
  const { stage, tone, products } = live;
  const meta = STAGE_META[stage];
  const yourTurn = YOUR_TURN.has(stage);
  const node = STAGE_NODE[stage];
  const ordered = [...products].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = ordered.slice(0, SHOWN);
  const more = ordered.length - shown.length;

  const count = `${products.length} ${products.length === 1 ? "product" : "products"}`;
  const name = `${meta.label}. ${TONE_LABEL[tone]}. ${count}.`;
  // The two confirmations are always amber: they are the client's steps, not an agent's.
  const colours = yourTurn ? TONE_CLASS["needs-you"] : TONE_CLASS[tone];
  const ring = cx(
    "relative flex size-11 shrink-0 items-center justify-center border-2 @xl:size-14",
    yourTurn ? "rounded-2xl" : "rounded-full",
    yourTurn && tone === "idle" && "border-dashed",
    colours.ring,
    colours.soft,
    colours.text,
    tone === "working" && "live-pulse",
  );
  const inside = (
    <>
      <meta.icon aria-hidden="true" className="size-5 @xl:size-6" />
      <ToneMark tone={tone} className="absolute -bottom-1 -right-1 ring-2 ring-surface" />
    </>
  );

  return (
    <li data-testid={`stage-${stage}`} data-tone={tone} className="relative flex items-center gap-3 @xl:flex-col @xl:items-center @xl:gap-2">
      {/* The line to the next step. It runs while this step is working. */}
      {!last && (
        <span
          aria-hidden="true"
          className={cx("absolute left-[calc(50%+2.25rem)] right-[calc(-50%+2.25rem)] top-7 hidden h-0.5 @xl:block", tone === "working" ? "live-line-flow" : "bg-line-strong")}
        />
      )}

      <Tip text={meta.tip} side="bottom">
        {node ? (
          <button type="button" aria-label={name} onClick={() => onOpen(node)} className={cx(ring, "hover:brightness-95")}>
            {inside}
          </button>
        ) : (
          <span role="img" aria-label={name} className={ring}>
            {inside}
          </span>
        )}
      </Tip>

      <span className={cx("w-28 shrink-0 text-[13px] font-semibold leading-tight @xl:flex @xl:min-h-8 @xl:w-auto @xl:max-w-20 @xl:items-start @xl:justify-center @xl:text-center", yourTurn ? "text-wait-700" : tone === "idle" ? "text-muted" : "text-ink")}>{meta.label}</span>

      <ul aria-label={`${meta.label}: ${count}`} className="flex min-h-9 flex-1 flex-wrap items-center gap-1.5 @xl:max-w-[5.5rem] @xl:flex-none @xl:justify-center">
        {shown.map((product) => (
          <li key={product.jobId} className="flex">
            <ProductChip product={product} now={now} />
          </li>
        ))}
        {more > 0 && (
          <li className="flex size-9 items-center justify-center rounded-lg border border-line bg-canvas text-[12px] font-semibold tabular-nums text-muted">
            <span aria-hidden="true">+{more}</span>
            <span className="sr-only">{more} more</span>
          </li>
        )}
      </ul>
    </li>
  );
}
