import { TriangleAlert } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useLive, useLiveView, useMediaQuery, usePrefersReducedMotion, type LiveSnapshot, type LiveView } from "../../hooks/useLive";
import { simulationNote, useApiInfo } from "../../hooks/useApiInfo";
import { usePageTitle } from "../../hooks/usePageTitle";
import { cx } from "../../lib/format";
import { buildGraph, deriveLive, type GraphNodeId } from "../../lib/live";
import { Button, ButtonLink } from "../ui/Button";
import { AdvancedGraph, AdvancedList } from "./AdvancedGraph";
import { KpiSkeleton, KpiStrip } from "./KpiStrip";
import { NodeDrawer } from "./NodeDrawer";
import { LiveDot, SampleChip, Tip } from "./parts";
import { Feed, NeedsYou, RailSkeleton } from "./Rail";
import { SimpleFlow } from "./SimpleFlow";

interface LiveDashboardProps {
  /** Reads everything the screen shows, in one go. */
  load: () => Promise<LiveSnapshot>;
  /** How often to read again. */
  pollMs?: number;
  /** Clients see their own store and no cost. The operator sees every store, with cost. */
  audience: "client" | "operator";
  /** Whose Simple/Advanced choice to remember. */
  userKey: string;
  /** Where the empty state sends the viewer. */
  emptyAction: { to: string; label: string };
}

const VIEWS: { id: LiveView; label: string; tip: string }[] = [
  { id: "simple", label: "Simple", tip: "The steps each product goes through" },
  { id: "advanced", label: "Advanced", tip: "Every agent, and what it reads and writes" },
];

/**
 * The agents at work, live. One snapshot is read, one picture is derived from
 * it, and both views, the numbers, the queue and the feed are drawn from that
 * same picture.
 */
export function LiveDashboard({ load, pollMs, audience, userKey, emptyAction }: LiveDashboardProps) {
  usePageTitle("Live");
  const simulated = simulationNote(useApiInfo());
  const live = useLive(load, pollMs);
  const [view, setView] = useLiveView(userKey);
  const [paused, setPaused] = useState(false);
  const [store, setStore] = useState("");
  const [filter, setFilter] = useState("");
  const [openNode, setOpenNode] = useState<GraphNodeId | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // The graph needs room to be readable. Narrower than this, its nodes are listed instead.
  const desktop = useMediaQuery("(min-width: 1024px)");
  const reducedMotion = usePrefersReducedMotion();

  const snapshot = live.status === "ready" ? live.data : null;
  // Durations and "how long ago" are measured from the moment the data was read.
  const now = useMemo(() => new Date(), [snapshot]);

  const jobs = useMemo(() => (snapshot ? (store ? snapshot.jobs.filter((job) => job.tenantId === store) : snapshot.jobs) : []), [snapshot, store]);
  const state = useMemo(() => deriveLive({ jobs, runs: snapshot?.runs ?? [], events: snapshot?.events ?? null }, now), [jobs, snapshot, now]);
  // The product filter narrows the graph only. With no filter, both views draw the very same picture.
  const filtered = filter && jobs.some((job) => job.jobId === filter) ? filter : "";
  const graphState = useMemo(
    () => (filtered ? deriveLive({ jobs: jobs.filter((job) => job.jobId === filtered), runs: snapshot?.runs ?? [], events: snapshot?.events ?? null }, now) : state),
    [filtered, jobs, snapshot, now, state],
  );

  const open = useCallback((id: GraphNodeId) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpenNode(id);
  }, []);
  const close = useCallback(() => {
    setOpenNode(null);
    if (opener.current?.isConnected) opener.current.focus();
  }, []);

  const storeName = snapshot?.stores?.find((item) => item.tenantId === store)?.name;
  const title = storeName ?? snapshot?.title ?? "Live";
  const drawerState = view === "advanced" ? graphState : state;
  const drawerNode = openNode ? buildGraph(drawerState).nodes.find((node) => node.id === openNode) : undefined;
  const empty = snapshot !== null && jobs.length === 0;
  const working = state.kpis.inProgress;

  return (
    <div data-wide data-live-paused={paused} className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
          <LiveDot />
          {simulated && <SampleChip label={simulated.label} detail={simulated.detail} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {snapshot?.stores && (
            <label className="flex items-center gap-2 text-[13px] font-medium text-muted">
              Store
              <select value={store} onChange={(event) => setStore(event.target.value)} className="h-9 rounded-control border border-line-strong bg-surface px-2 text-sm font-medium text-ink">
                <option value="">All stores</option>
                {snapshot.stores.map((item) => (
                  <option key={item.tenantId} value={item.tenantId}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div role="group" aria-label="View" className="flex rounded-control border border-line-strong bg-surface p-0.5">
            {VIEWS.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.tip}
                aria-pressed={view === item.id}
                onClick={() => setView(item.id)}
                className={cx("h-8 rounded-[0.375rem] px-3 text-sm font-medium", view === item.id ? "bg-brand-600 text-white" : "text-ink hover:bg-canvas")}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Tells a screen reader when the amount of work changes, since it cannot see the motion. */}
      <p role="status" className="sr-only">
        {snapshot ? `${working} in progress. ${state.kpis.awaiting} waiting.` : "Loading."}
      </p>

      {live.status === "error" && (
        <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12">
          <Tip text={live.message}>
            <span className="flex size-11 items-center justify-center rounded-full bg-bad-50 text-bad-700">
              <TriangleAlert aria-hidden="true" className="size-5" />
            </span>
          </Tip>
          <h2 role="alert" className="font-semibold">
            Not loaded
          </h2>
          <Button variant="secondary" size="sm" onClick={live.reload}>
            Try again
          </Button>
        </div>
      )}

      {live.status === "loading" && (
        <>
          <KpiSkeleton />
          <div aria-hidden="true" className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="flex h-72 items-center justify-around rounded-card border border-line bg-surface px-6">
              {Array.from({ length: 7 }, (_, step) => (
                <span key={step} className="size-12 animate-pulse rounded-full bg-canvas" />
              ))}
            </div>
            <RailSkeleton />
          </div>
        </>
      )}

      {snapshot && (
        <>
          <KpiStrip state={state} usage={store ? null : snapshot.usage} audience={audience} />

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <section aria-label="Agents" data-testid={`view-${view}`} className="min-w-0 rounded-card border border-line bg-surface p-4 sm:p-5">
              {empty ? (
                <div className="flex flex-col items-center gap-6 py-4 md:py-8">
                  <div className="w-full">
                    <SimpleFlow state={state} now={now} onOpen={open} animate={false} muted />
                  </div>
                  <div className="flex flex-col items-center gap-3">
                    <h2 className="font-semibold">No products</h2>
                    <ButtonLink to={emptyAction.to}>{emptyAction.label}</ButtonLink>
                  </div>
                </div>
              ) : view === "simple" ? (
                <div className="py-2 md:py-6">
                  <SimpleFlow state={state} now={now} onOpen={open} animate={!paused && !reducedMotion} />
                </div>
              ) : desktop ? (
                <AdvancedGraph state={graphState} now={now} products={state.products} filter={filtered} onFilter={setFilter} paused={paused} onPause={setPaused} onOpen={open} />
              ) : (
                <AdvancedList state={state} onOpen={open} />
              )}
            </section>

            <div className="flex flex-col gap-4">
              <NeedsYou state={state} now={now} audience={audience} allTo={audience === "client" ? "/waiting" : "/operator/runs"} />
              <Feed runs={state.feed} products={state.products} now={now} />
            </div>
          </div>
        </>
      )}

      {drawerNode && snapshot && <NodeDrawer node={drawerNode} state={drawerState} events={snapshot.events} audience={audience} now={now} onClose={close} />}
    </div>
  );
}
