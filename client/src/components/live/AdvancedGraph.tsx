import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  MiniMap,
  NodeToolbar,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize, Monitor, Pause, Play } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { cx, formatUsd } from "../../lib/format";
import { ago, buildGraph, NODE_AGENTS, runDuration, TONE_LABEL, verbOf, type GraphNodeId, type GraphNodeModel, type LiveProduct, type LiveState, type Side, type Tone } from "../../lib/live";
import { NODE_ICON, STAGE_META, Tip, TONE_CLASS, ToneMark } from "./parts";

// ---------- What a node shows on hover ----------

interface NodeNow {
  /** The product in hand, if any. */
  product: string | null;
  /** How many more products are in hand besides that one. */
  more: number;
  step: string;
  duration: string;
  costUsd: number | null;
}

/** The current product, step, duration and cost for a node. */
function nodeNow(id: GraphNodeId, state: LiveState, now: Date): NodeNow | null {
  if (id === "orchestrator" || id === "job-record") {
    const working = state.products.filter((product) => product.tone === "working");
    const first = working[0];
    if (!first) return null;
    return { product: first.name, more: working.length - 1, step: STAGE_META[first.stage].label, duration: ago(first.since, now), costUsd: first.costUsd };
  }
  const running = NODE_AGENTS[id].flatMap((agent) => state.agents[agent].running);
  const first = running[0];
  if (!first) return null;
  const product = state.products.find((item) => item.jobId === first.jobId);
  return { product: product?.name ?? "Product", more: running.length - 1, step: verbOf(first), duration: runDuration(first, now), costUsd: product?.costUsd ?? null };
}

// ---------- Nodes ----------

type FlowNode = Node<{ model: GraphNodeModel; current: NodeNow | null }, "live">;
type FlowEdge = Edge<{ count: number; redo: boolean }, "live">;

const SIDES: Side[] = ["top", "right", "bottom", "left"];
const POSITION: Record<Side, Position> = { top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left };

const KIND_CLASS: Record<GraphNodeModel["kind"], string> = {
  orchestrator: "rounded-xl border-2 border-ink bg-ink text-white",
  agent: "rounded-xl border-2 bg-surface text-ink",
  // Code, not a model: a dashed border.
  code: "rounded-xl border-2 border-dashed bg-surface text-ink",
  connector: "rounded-md border bg-canvas text-ink",
  data: "rounded-full border bg-canvas text-ink",
};

const KIND_TIP: Record<GraphNodeModel["kind"], string> = { orchestrator: "Code", agent: "Agent", code: "Code", connector: "Connector", data: "Data" };

function nodeBorder(model: GraphNodeModel): string {
  if (model.kind === "orchestrator") return "";
  return model.tone === "idle" || model.tone === "done" ? "border-line-strong" : TONE_CLASS[model.tone].ring;
}

function LiveNode({ data }: NodeProps<FlowNode>) {
  const { model, current } = data;
  const [hover, setHover] = useState(false);
  const Icon = NODE_ICON[model.id];

  return (
    <>
      {SIDES.map((side) => (
        <Fragment key={side}>
          <Handle type="source" id={`s-${side}`} position={POSITION[side]} isConnectable={false} />
          <Handle type="target" id={`t-${side}`} position={POSITION[side]} isConnectable={false} />
        </Fragment>
      ))}

      <NodeToolbar isVisible={hover} position={Position.Top} offset={8}>
        <div aria-hidden="true" className="pointer-events-none w-max max-w-56 rounded-control bg-ink px-3 py-2 text-[12px] leading-snug text-white shadow-lg">
          <div className="flex items-center gap-1.5 font-semibold">
            {KIND_TIP[model.kind]} · {TONE_LABEL[model.tone]}
          </div>
          {current && (
            <>
              <div className="mt-1 truncate font-medium">
                {current.product}
                {current.more > 0 && <span className="opacity-70"> +{current.more}</span>}
              </div>
              <div className="tabular-nums opacity-80">
                {current.step} · {current.duration}
                {current.costUsd !== null && ` · ${formatUsd(current.costUsd)}`}
              </div>
            </>
          )}
        </div>
      </NodeToolbar>

      {/* A click, or Enter, reaches the graph's own node handler, which opens the details. */}
      <button
        type="button"
        data-testid={`node-${model.id}`}
        data-tone={model.tone}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className={cx(
          "nodrag nopan relative flex h-12 w-[168px] cursor-pointer items-center gap-2 px-2.5 text-left text-[13px] font-semibold shadow-sm",
          KIND_CLASS[model.kind],
          nodeBorder(model),
          model.tone === "working" && "live-pulse",
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 opacity-80" />
        <span className="min-w-0 flex-1 truncate">{model.label}</span>
        <span className="sr-only">. {TONE_LABEL[model.tone]}.</span>
        {model.active > 0 && (
          <span data-testid={`count-${model.id}`} className="absolute -right-2 -top-2 min-w-5 rounded-full bg-brand-600 px-1.5 text-center text-[11px] leading-5 tabular-nums text-white ring-2 ring-surface">
            {model.active}
            <span className="sr-only"> active.</span>
          </span>
        )}
        {current?.product && (
          <span className="sr-only">
            {" "}
            {current.step} {current.product}.
          </span>
        )}
        <ToneMark tone={model.tone} />
      </button>
    </>
  );
}

// ---------- Edges ----------

const EDGE_COLOUR = { idle: "var(--color-line-strong)", flow: "var(--color-brand-600)", redo: "var(--color-wait-700)" };

function LiveEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data }: EdgeProps<FlowEdge>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const count = data?.count ?? 0;
  const redo = data?.redo ?? false;
  const colour = redo ? EDGE_COLOUR.redo : count > 0 ? EDGE_COLOUR.flow : EDGE_COLOUR.idle;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={count > 0 ? "live-edge-flow" : undefined}
        style={{ stroke: colour, strokeWidth: count > 0 ? 2 : 1.5, strokeDasharray: redo && count === 0 ? "2 5" : undefined }}
      />
      {count > 0 && (
        <EdgeLabelRenderer>
          <span
            data-testid={`edge-count-${id}`}
            aria-hidden="true"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, background: colour }}
            className="absolute rounded-full px-1.5 text-[10px] font-semibold leading-4 tabular-nums text-white ring-2 ring-surface"
          >
            {count}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/** How the graph is fitted into its box: a little air around it, and never blown up past readable size. */
// Padding is in pixels in this version of React Flow.
const FIT = { padding: 24, maxZoom: 1.15 };

const NODE_TYPES = { live: LiveNode };
const EDGE_TYPES = { live: LiveEdge };

const MINIMAP_COLOUR: Record<Tone, string> = {
  idle: "var(--color-line-strong)",
  working: "var(--color-brand-600)",
  done: "var(--color-line-strong)",
  "needs-you": "var(--color-wait-700)",
  failed: "var(--color-bad-700)",
};

// ---------- The graph ----------

interface AdvancedGraphProps {
  /** The picture to draw: already narrowed to one product when the filter is set. */
  state: LiveState;
  now: Date;
  /** Every product, for the filter. */
  products: LiveProduct[];
  filter: string;
  onFilter: (jobId: string) => void;
  paused: boolean;
  onPause: (paused: boolean) => void;
  onOpen: (id: GraphNodeId) => void;
}

/** The whole system as a graph: the orchestrator, the agents it dispatches to, and what they read and write. */
export function AdvancedGraph(props: AdvancedGraphProps) {
  return (
    <ReactFlowProvider>
      <Graph {...props} />
    </ReactFlowProvider>
  );
}

function Graph({ state, now, products, filter, onFilter, paused, onPause, onOpen }: AdvancedGraphProps) {
  const flow = useReactFlow();
  const graph = useMemo(() => buildGraph(state), [state]);

  // React Flow measures each node once and keeps the size on the node object, so
  // the nodes live in state and only their data is refreshed when the picture changes.
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  useEffect(() => {
    setNodes((previous) =>
      graph.nodes.map((model) => {
        const data = { model, current: nodeNow(model.id, state, now) };
        const existing = previous.find((node) => node.id === model.id);
        return existing ? { ...existing, data } : { id: model.id, type: "live" as const, position: { x: model.x, y: model.y }, data, draggable: false, selectable: false, focusable: false };
      }),
    );
  }, [graph, state, now, setNodes]);

  // Fit the whole graph in view once it has been measured, and again whenever its box changes size.
  const box = useRef<HTMLDivElement>(null);
  const measured = useNodesInitialized();
  useEffect(() => {
    if (!measured) return;
    const fit = () => void flow.fitView(FIT);
    fit();
    if (typeof ResizeObserver === "undefined" || !box.current) return;
    const observer = new ResizeObserver(fit);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [measured, flow]);

  const edges = useMemo<FlowEdge[]>(
    () =>
      graph.edges.map((edge) => ({
        id: edge.id,
        type: "live",
        source: edge.source,
        target: edge.target,
        sourceHandle: `s-${edge.sourceSide}`,
        targetHandle: `t-${edge.targetSide}`,
        data: { count: edge.count, redo: edge.redo ?? false },
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: edge.redo ? EDGE_COLOUR.redo : edge.count > 0 ? EDGE_COLOUR.flow : EDGE_COLOUR.idle },
        focusable: false,
        selectable: false,
      })),
    [graph],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[13px] font-medium text-muted">
          Product
          <select
            value={filter}
            onChange={(event) => onFilter(event.target.value)}
            className="h-8 max-w-48 rounded-control border border-line-strong bg-surface px-2 text-[13px] font-medium text-ink"
          >
            <option value="">All</option>
            {products.map((product) => (
              <option key={product.jobId} value={product.jobId}>
                {product.name}
              </option>
            ))}
          </select>
        </label>
        <span className="flex-1" />
        <Tip text={paused ? "Resume animation" : "Pause animation"} side="bottom-end">
          <button
            type="button"
            aria-pressed={paused}
            onClick={() => onPause(!paused)}
            className="flex h-8 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-canvas"
          >
            {paused ? <Play aria-hidden="true" className="size-3.5" /> : <Pause aria-hidden="true" className="size-3.5" />}
            Pause
          </button>
        </Tip>
        <Tip text="Fit to screen" side="bottom-end">
          <button
            type="button"
            onClick={() => void flow.fitView({ ...FIT, duration: paused ? 0 : 300 })}
            className="flex h-8 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-canvas"
          >
            <Maximize aria-hidden="true" className="size-3.5" />
            Fit
          </button>
        </Tip>
      </div>

      <div ref={box} className="h-[31rem] overflow-hidden rounded-control border border-line bg-canvas/60">
        <ReactFlow
          className="live-graph"
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onNodeClick={(_, node) => onOpen(node.id as GraphNodeId)}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          fitView
          fitViewOptions={FIT}
          minZoom={0.4}
          maxZoom={1.75}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          disableKeyboardA11y
          zoomOnScroll={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          aria-label="Agents graph"
        >
          <MiniMap position="bottom-center" pannable zoomable ariaLabel="Mini map" nodeBorderRadius={6} nodeStrokeWidth={0} nodeColor={(node) => MINIMAP_COLOUR[(node as FlowNode).data.model.tone]} style={{ width: 120, height: 68 }} />
        </ReactFlow>
      </div>
    </div>
  );
}

// ---------- The same data as a list, for small screens ----------

const LIST_ORDER: GraphNodeId[] = ["orchestrator", "intake", "content", "image", "qa", "catalog", "publisher", "uploads", "job-record", "image-tool", "odoo", "woocommerce"];

/** On a phone the graph is too small to read, so its nodes are listed instead. Each row opens the same details. */
export function AdvancedList({ state, onOpen }: { state: LiveState; onOpen: (id: GraphNodeId) => void }) {
  // The orchestrator first, then the agents in the order a product meets them, then what they connect to.
  const nodes = useMemo(() => {
    const all = buildGraph(state).nodes;
    return LIST_ORDER.map((id) => all.find((node) => node.id === id)).filter((node) => node !== undefined);
  }, [state]);
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 rounded-control bg-canvas px-3 py-2 text-[13px] font-medium text-muted">
        <Monitor aria-hidden="true" className="size-4" />
        Best on desktop
      </p>
      <ul className="flex flex-col divide-y divide-line">
        {nodes.map((model) => {
          const Icon = NODE_ICON[model.id];
          return (
            <li key={model.id}>
              <button type="button" data-testid={`node-${model.id}`} data-tone={model.tone} onClick={() => onOpen(model.id)} className="flex w-full items-center gap-3 py-2.5 text-left text-sm font-medium">
                <span aria-hidden="true" className={cx("flex size-8 shrink-0 items-center justify-center rounded-control border", TONE_CLASS[model.tone].ring, TONE_CLASS[model.tone].soft, TONE_CLASS[model.tone].text)}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate">{model.label}</span>
                <span className="sr-only">. {TONE_LABEL[model.tone]}.</span>
                {model.active > 0 && (
                  <span data-testid={`count-${model.id}`} className="rounded-full bg-brand-50 px-2 text-[12px] tabular-nums text-brand-700">
                    {model.active}
                    <span className="sr-only"> active.</span>
                  </span>
                )}
                <ToneMark tone={model.tone} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
