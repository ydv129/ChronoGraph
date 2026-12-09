"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
  Handle,
  Position,
  useReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { fetchCallGraph, type CallGraph, type GraphNode } from "@/core/api";
import { useSyncBus, type BlastZone } from "@/core/syncBus";
import { Badge, Button, Card, MaterialIcon } from "@/core/ui";

type AstFlowNode = Node<GraphNode & { blastZone?: BlastZone }, "ast">;

function AstNode({ data, selected }: NodeProps<AstFlowNode>) {
  const borderColor = data.blastZone
    ? {
        direct: "#ef4444",
        indirect: "#f97316",
        test: "#22c55e",
      }[data.blastZone]
    : data.is_dead_code
      ? "#f97316"
    : data.is_hotspot
      ? "#ef4444"
      : data.in_cycle
        ? "#eab308"
        : selected
          ? "#22d3ee"
          : "#334155";
  return (
    <div
      style={{
        width: 190,
        minHeight: 66,
        padding: "10px 12px",
        borderRadius: 10,
        border: `1px solid ${borderColor}`,
        background: "rgba(15,23,42,.96)",
        boxShadow: selected ? "0 0 0 2px rgba(34,211,238,.14)" : "0 8px 28px rgba(0,0,0,.22)",
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: "#64748b" }} />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <strong style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {data.label}
        </strong>
        <span style={{ display: "flex", gap: 4 }}>
          {data.is_hotspot && <span title="Hotspot">🔥</span>}
          {data.is_dead_code && <span title="Dead code">💀</span>}
          {data.in_cycle && <span title="Cycle">🔄</span>}
        </span>
      </div>
      <div className="mono muted" style={{ marginTop: 6, fontSize: 9, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {data.file_path}:{data.start_line}
      </div>
      <Handle type="source" position={Position.Right} style={{ background: "#64748b" }} />
    </div>
  );
}

const nodeTypes = { ast: AstNode };

function GraphCanvas({ repositoryId }: { repositoryId: string }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<AstFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [graph, setGraph] = useState<CallGraph | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const selectNode = useSyncBus((state) => state.selectNode);
  const blastZones = useSyncBus((state) => state.blastZones);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchCallGraph(repositoryId, controller.signal)
      .then(setGraph)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : "Could not load graph.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [repositoryId]);

  useEffect(() => {
    if (!graph) return;
    const worker = new Worker(new URL("./elk.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    const currentRequest = ++requestId.current;
    worker.onmessage = (
      event: MessageEvent<{
        requestId: number;
        positions: Array<{ id: string; x: number; y: number }>;
      }>,
    ) => {
      if (event.data.requestId !== requestId.current) return;
      const positionMap = new Map(
        event.data.positions.map((position) => [position.id, position]),
      );
      setNodes(
        graph.nodes.map((node) => ({
          id: node.id,
          type: "ast",
          position: positionMap.get(node.id) ?? { x: 0, y: 0 },
          data: node,
        })),
      );
      setEdges(
        graph.edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          label: edge.edge_type === "CROSS_BOUNDARY" ? "boundary" : undefined,
          animated: edge.edge_type === "CROSS_BOUNDARY",
          style: {
            stroke: edge.edge_type === "CROSS_BOUNDARY" ? "#a78bfa" : "#475569",
            strokeWidth: 1.4,
          },
        })),
      );
    };
    worker.onerror = (event) => {
      setError(`Graph layout worker failed: ${event.message}`);
    };
    worker.postMessage({
      requestId: currentRequest,
      nodes: graph.nodes.map((node) => ({ id: node.id, label: node.label })),
      edges: graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
    });
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [graph, setEdges, setNodes]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        data: { ...node.data, blastZone: blastZones[node.id] },
      })),
    );
  }, [blastZones, setNodes]);

  const onNodeClick = useCallback(
    (_: MouseEvent, node: AstFlowNode) => {
      selectNode(node.id, node.data.file_path);
    },
    [selectNode],
  );
  const memoizedNodeTypes = useMemo(() => nodeTypes, []);

  return (
    <Card className="panel" style={{ height: "100%" }}>
      <header style={{ height: 48, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 12px", borderBottom: "1px solid rgba(51,65,85,.62)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600 }}>
          <MaterialIcon name="account_tree" />
          Call graph
          {graph && <Badge>{graph.nodes.length} nodes</Badge>}
        </div>
        <Button
          variant="quiet"
          title="Fit graph to view"
          onClick={() => window.dispatchEvent(new Event("chronograph-fit-view"))}
        >
          <MaterialIcon name="fit_screen" />
        </Button>
      </header>
      <div style={{ height: "calc(100% - 48px)", minHeight: 300, position: "relative" }}>
        {loading && <div className="muted" style={{ padding: 18, fontSize: 12 }}>Loading call graph…</div>}
        {error && <div role="alert" style={{ padding: 16, color: "#fda4af", fontSize: 12 }}>{error}</div>}
        {!loading && !error && nodes.length === 0 && (
          <div className="muted" style={{ padding: 18, fontSize: 12 }}>No graph nodes found for this repository.</div>
        )}
        {nodes.length > 0 && (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={memoizedNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={onNodeClick}
            fitView
            minZoom={0.08}
            maxZoom={1.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#334155" />
            <Controls />
            <MiniMap nodeColor={(node) => (node.data as GraphNode).is_hotspot ? "#ef4444" : "#0891b2"} />
            <FitViewListener />
          </ReactFlow>
        )}
      </div>
    </Card>
  );
}

function FitViewListener() {
  const { fitView } = useReactFlow();
  const fit = useCallback(() => {
    void fitView({ padding: 0.15, duration: 250 });
  }, [fitView]);
  useEffect(() => {
    window.addEventListener("chronograph-fit-view", fit);
    return () => window.removeEventListener("chronograph-fit-view", fit);
  }, [fit]);
  return null;
}

export function CallGraphPane({ repositoryId }: { repositoryId: string }) {
  return (
    <ReactFlowProvider>
      <GraphCanvas repositoryId={repositoryId} />
    </ReactFlowProvider>
  );
}
