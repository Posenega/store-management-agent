import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { AGENTS } from "../../lib/agents";
import { cx, formatUsd } from "../../lib/format";
import { ago, NODE_AGENTS, NODE_IO, runDuration, TONE_LABEL, verbOf, type GraphNodeModel, type LiveState } from "../../lib/live";
import type { AgentName, UsageEvent } from "../../types/domain";
import { NODE_ICON, STAGE_META, TONE_CLASS, ToneMark } from "./parts";

type TabId = "now" | "runs" | "io" | "cost";
const TAB_LABEL: Record<TabId, string> = { now: "Now", runs: "Recent runs", io: "Inputs/Outputs", cost: "Cost" };

const isAgent = (id: string): id is AgentName => id in AGENTS;
const sum = (events: UsageEvent[]) => Math.round(events.reduce((total, event) => total + event.costUsd, 0) * 100) / 100;

interface NodeDrawerProps {
  node: GraphNodeModel;
  state: LiveState;
  /** Paid calls. Null for clients: they get no Cost tab. */
  events: UsageEvent[] | null;
  audience: "client" | "operator";
  now: Date;
  onClose: () => void;
}

/** Everything about one node of the graph: what it is doing, what it did, what it reads and writes, and what it cost. */
export function NodeDrawer({ node, state, events, audience, now, onClose }: NodeDrawerProps) {
  const tabs: TabId[] = events ? ["now", "runs", "io", "cost"] : ["now", "runs", "io"];
  const [tab, setTab] = useState<TabId>("now");
  const baseId = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const Icon = NODE_ICON[node.id];

  // Opening the drawer, or pointing it at another node, starts on "Now" with focus inside.
  useEffect(() => {
    setTab("now");
    closeButton.current?.focus();
  }, [node.id]);

  const onTabKey = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
    setTab(next);
    document.getElementById(`${baseId}-tab-${next}`)?.focus();
  };

  const agents = NODE_AGENTS[node.id];
  const running = agents.flatMap((agent) => state.agents[agent].running);
  const recent = agents
    .flatMap((agent) => state.agents[agent].recent)
    .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""))
    .slice(0, 8);
  const runCount = agents.reduce((count, agent) => count + state.agents[agent].succeeded + state.agents[agent].failed + state.agents[agent].running.length, 0);
  const product = (jobId: string) => state.products.find((item) => item.jobId === jobId);

  const nodeEvents = events ? (isAgent(node.id) ? events.filter((event) => event.agent === node.id) : node.id === "image-tool" ? events.filter((event) => event.kind === "image") : []) : [];
  const costOfRun = (runId: string) => (events ? sum(events.filter((event) => event.runId === runId)) : null);

  return (
    <div
      role="dialog"
      aria-label={`${node.label} details`}
      data-testid="node-drawer"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85vh] flex-col rounded-t-card border border-line bg-surface shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[23rem] md:rounded-none md:border-y-0 md:border-r-0"
    >
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span aria-hidden="true" className={cx("flex size-10 shrink-0 items-center justify-center rounded-control border", TONE_CLASS[node.tone].ring, TONE_CLASS[node.tone].soft, TONE_CLASS[node.tone].text)}>
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-[17px] font-semibold leading-tight">{node.label}</h2>
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <ToneMark tone={node.tone} className="size-3.5" />
            {TONE_LABEL[node.tone]}
            {node.active > 0 && <span className="tabular-nums">· {node.active} active</span>}
          </span>
        </div>
        <button ref={closeButton} type="button" onClick={onClose} className="flex size-9 items-center justify-center rounded-control text-muted hover:bg-canvas hover:text-ink">
          <X aria-hidden="true" className="size-5" />
          <span className="sr-only">Close</span>
        </button>
      </header>

      <div role="tablist" aria-label={`${node.label} details`} onKeyDown={onTabKey} className="flex gap-1 border-b border-line px-3 pt-2">
        {tabs.map((id) => (
          <button
            key={id}
            id={`${baseId}-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`${baseId}-panel`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            className={cx("-mb-px whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] font-semibold", tab === id ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink")}
          >
            {TAB_LABEL[id]}
          </button>
        ))}
      </div>

      <div id={`${baseId}-panel`} role="tabpanel" aria-labelledby={`${baseId}-tab-${tab}`} tabIndex={0} className="flex-1 overflow-y-auto px-4 py-4">
        {tab === "now" &&
          (node.id === "orchestrator" || node.id === "job-record" ? (
            <Rows empty="Idle">
              {state.products
                .filter((item) => item.tone === "working")
                .map((item) => (
                  <Row key={item.jobId} title={<ProductLink to={item.to} name={item.name} />} detail={STAGE_META[item.stage].label} value={ago(item.since, now)} cost={item.costUsd} />
                ))}
            </Rows>
          ) : (
            <Rows empty="Idle">
              {running.map((run) => {
                const item = product(run.jobId);
                return (
                  <Row
                    key={run.runId}
                    title={item ? <ProductLink to={item.to} name={item.name} /> : "Product"}
                    detail={verbOf(run)}
                    value={runDuration(run, now)}
                    cost={item?.costUsd ?? null}
                  />
                );
              })}
            </Rows>
          ))}

        {tab === "runs" && (
          <Rows empty="No runs">
            {recent.map((run) => {
              const item = product(run.jobId);
              return (
                <Row
                  key={run.runId}
                  mark={<ToneMark tone={run.status === "failed" ? "failed" : "done"} />}
                  title={item ? <ProductLink to={item.to} name={item.name} /> : "Product"}
                  detail={`${agents.length > 1 ? `${AGENTS[run.agent].title} · ` : ""}${run.status === "failed" ? "Failed" : runDuration(run, now)}${run.attempt > 1 ? ` · Try ${run.attempt}` : ""}`}
                  value={ago(run.finishedAt ?? run.startedAt, now)}
                  cost={costOfRun(run.runId)}
                />
              );
            })}
          </Rows>
        )}

        {tab === "io" &&
          (isAgent(node.id) ? (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted">{audience === "operator" ? AGENTS[node.id].purpose : AGENTS[node.id].about}</p>
              <Chips title="Reads" items={AGENTS[node.id].reads} />
              <Chips title="Writes" items={AGENTS[node.id].writes} />
              {audience === "operator" && <Chips title="Tools" items={AGENTS[node.id].tools} />}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted">{NODE_IO[node.id].about}</p>
              <Chips title="Inputs" items={NODE_IO[node.id].inputs} />
              <Chips title="Outputs" items={NODE_IO[node.id].outputs} />
            </div>
          ))}

        {tab === "cost" && events && <Cost events={nodeEvents} runs={runCount} />}
      </div>
    </div>
  );
}

function ProductLink({ to, name }: { to: string; name: string }) {
  return (
    <Link to={to} className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
      {name}
    </Link>
  );
}

function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  if (children.length === 0) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return <ul className="flex flex-col divide-y divide-line">{children}</ul>;
}

function Row({ mark, title, detail, value, cost }: { mark?: ReactNode; title: ReactNode; detail: string; value: string; cost: number | null }) {
  return (
    <li className="flex items-center gap-3 py-2.5 text-sm">
      {mark}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{title}</span>
        <span className="text-[12px] text-muted">{detail}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end tabular-nums">
        <span className="font-medium">{value}</span>
        {cost !== null && <span className="text-[12px] text-muted">{formatUsd(cost)}</span>}
      </span>
    </li>
  );
}

function Chips({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[12px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li key={item} className="rounded-full border border-line bg-canvas px-2.5 py-0.5 text-[13px]">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Cost({ events, runs }: { events: UsageEvent[]; runs: number }) {
  const total = sum(events);
  const providers = [...new Set(events.map((event) => event.provider))];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Total", value: formatUsd(total) },
          { label: "Calls", value: String(events.length) },
          { label: "Per run", value: runs > 0 ? formatUsd(Math.round((total / runs) * 100) / 100) : "–" },
        ].map((figure) => (
          <div key={figure.label} className="flex flex-col-reverse rounded-control border border-line px-3 py-2">
            <span className="text-[12px] text-muted">{figure.label}</span>
            <span className="text-lg font-semibold tabular-nums">{figure.value}</span>
          </div>
        ))}
      </div>
      {providers.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted">No paid calls</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {providers.map((provider) => {
            const calls = events.filter((event) => event.provider === provider);
            return (
              <li key={provider} className="flex items-center justify-between py-2 text-sm">
                <span>{provider}</span>
                <span className="tabular-nums text-muted">
                  {calls.length} · <span className="font-medium text-ink">{formatUsd(sum(calls))}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
