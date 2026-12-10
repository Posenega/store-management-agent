import { AGENTS, PIPELINE } from "../../lib/agents";
import { cx } from "../../lib/format";
import type { AgentName } from "../../types/domain";

export type NodeState = "idle" | "working" | "done" | "failed";

export interface AgentNode {
  state: NodeState;
  /** A few words under the agent: "Working now", "Done · 38 s", "2 products". */
  note: string;
}

/** The client's own checkpoint, drawn between the checking and the publishing agents. */
export interface YouNode {
  state: "idle" | "waiting" | "done";
  note: string;
}

interface AgentGraphProps {
  nodes: Record<AgentName, AgentNode>;
  you: YouNode;
  /** One sentence saying what is happening right now. Announced to screen readers when it changes. */
  headline: string;
  selected: AgentName | null;
  onSelect: (agent: AgentName) => void;
}

// The client's checkpoint comes after the fourth agent (QA).
const YOU_AFTER = 4;

function StateDot({ state, label }: { state: NodeState; label: string }) {
  return (
    <span
      className={cx(
        "relative flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
        state === "idle" && "border-2 border-line-strong bg-surface text-muted",
        state === "working" && "agent-working border-2 border-brand-100 bg-brand-50 text-brand-700",
        state === "done" && "bg-ok-700 text-white",
        state === "failed" && "bg-bad-700 text-white",
      )}
    >
      {state === "working" && <span aria-hidden="true" className="absolute inset-[-2px] animate-spin rounded-full border-2 border-transparent border-t-brand-600" />}
      <span aria-hidden="true">{state === "done" ? "✓" : state === "failed" ? "!" : label}</span>
    </span>
  );
}

const noteTone: Record<NodeState, string> = {
  idle: "text-muted",
  working: "font-medium text-brand-700",
  done: "text-ok-700",
  failed: "font-medium text-bad-700",
};

/** The line that drops from the rail to a node on wide screens. It runs while the node works. */
const Drop = ({ live }: { live: boolean }) => (
  <span aria-hidden="true" className={cx("absolute -top-5 left-1/2 hidden h-5 w-0.5 -translate-x-1/2 md:block", live ? "agent-link-live" : "bg-line-strong")} />
);

/**
 * A live picture of the agents: the orchestrator on top, the agents a product
 * passes through below it, and the client's own checkpoint among them. An
 * agent that is working pulses, and its line from the orchestrator runs.
 * Selecting an agent tells the screen which one to describe.
 */
export function AgentGraph({ nodes, you, headline, selected, onSelect }: AgentGraphProps) {
  const orchestrator = nodes.orchestrator;
  const anyWorking = PIPELINE.some((agent) => nodes[agent].state === "working");

  const agentButton = (agent: AgentName, index: number) => {
    const node = nodes[agent];
    const info = AGENTS[agent];
    return (
      <li key={agent} className="relative">
        <Drop live={node.state === "working"} />
        <button
          type="button"
          aria-pressed={selected === agent}
          onClick={() => onSelect(agent)}
          className={cx(
            "flex h-full w-full items-center gap-3 rounded-control border p-3 text-left transition-colors md:flex-col md:items-center md:gap-2 md:px-2 md:text-center",
            selected === agent ? "border-brand-600 bg-brand-50" : "border-line bg-surface hover:border-line-strong hover:bg-canvas",
          )}
        >
          <StateDot state={node.state} label={String(index + 1)} />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium leading-tight">
              {info.title}
              <span className="sr-only"> agent.</span>
            </span>
            <span className="text-[13px] leading-snug text-muted">
              {info.role}
              <span className="sr-only">.</span>
            </span>
            <span className={cx("pt-0.5 text-[13px] leading-snug", noteTone[node.state])}>{node.note}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-pressed={selected === "orchestrator"}
        onClick={() => onSelect("orchestrator")}
        className={cx(
          "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border p-3 text-left transition-colors",
          selected === "orchestrator" ? "border-brand-600 bg-brand-50" : "border-line bg-surface hover:border-line-strong hover:bg-canvas",
        )}
      >
        <StateDot state={orchestrator.state} label="O" />
        <span className="flex min-w-0 flex-col">
          <span className="font-medium leading-tight">Orchestrator</span>
          <span className="text-[13px] text-muted">{AGENTS.orchestrator.role}</span>
        </span>
        <span role="status" className={cx("min-w-0 flex-1 basis-60 text-[15px] md:text-right", anyWorking ? "font-medium text-brand-700" : "text-muted")}>
          {headline}
        </span>
      </button>

      {/* On wide screens: a stub down from the orchestrator and a rail across the agents. */}
      <div aria-hidden="true" className={cx("mx-auto hidden h-4 w-0.5 md:block", anyWorking ? "agent-link-live" : "bg-line-strong")} />
      <div className="relative">
        <div
          aria-hidden="true"
          className={cx("absolute left-[7.14%] right-[7.14%] top-0 hidden h-0.5 md:block", anyWorking ? "agent-link-live-across" : "bg-line-strong")}
        />
        <ol className="grid grid-cols-1 gap-2 pt-2 md:grid-cols-7 md:gap-2 md:pt-5">
          {PIPELINE.slice(0, YOU_AFTER).map(agentButton)}

          <li className="relative">
            <Drop live={false} />
            <div
              className={cx(
                "flex h-full items-center gap-3 rounded-control border border-dashed p-3 md:flex-col md:gap-2 md:px-2 md:text-center",
                you.state === "waiting" ? "border-wait-700 bg-wait-50" : "border-line-strong bg-canvas",
              )}
            >
              <span
                aria-hidden="true"
                className={cx(
                  "flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                  you.state === "waiting" && "bg-wait-700 text-white",
                  you.state === "done" && "bg-ok-700 text-white",
                  you.state === "idle" && "border-2 border-line-strong bg-surface text-muted",
                )}
              >
                {you.state === "done" ? "✓" : "You"}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-medium leading-tight">You</span>
                <span className="text-[13px] leading-snug text-muted">Confirm the page and the images</span>
                <span className={cx("pt-0.5 text-[13px] leading-snug", you.state === "waiting" ? "font-medium text-wait-700" : you.state === "done" ? "text-ok-700" : "text-muted")}>
                  {you.note}
                </span>
              </span>
            </div>
          </li>

          {PIPELINE.slice(YOU_AFTER).map((agent, offset) => agentButton(agent, YOU_AFTER + offset))}
        </ol>
      </div>
    </div>
  );
}
