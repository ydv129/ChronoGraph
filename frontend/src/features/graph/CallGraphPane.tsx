"use client";

import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchCallGraph,
  type GraphEdge,
  type GraphNode,
} from "@/core/api";
import {
  useSyncBus,
  type GraphFilterMode,
} from "@/core/syncBus";
import { MaterialIcon } from "@/core/ui";

type AstFlowNode = Node<GraphNode, "astFunction">;

interface WorkerLayoutResponse {
  requestId: number;
  positions?: Array<{ id: string; x: number; y: number }>;
  error?: string;
}

function AstFunctionNode({ data, selected }: NodeProps<AstFlowNode>) {
  const selectedNodeId = useSyncBus((state) => state.selectedNodeId);
  const blastTargetId = useSyncBus((state) => state.blastTargetId);
  const blastZone = useSyncBus((state) => state.blastZones[data.id]);
  const isTarget =
    selectedNodeId === data.id || blastTargetId === data.id;
  const borderColor = isTarget
    ? "#22d3ee"
    : blastZone === "direct"
      ? "#ef4444"
      : blastZone === "indirect"
        ? "#f97316"
        : blastZone === "test"
          ? "#22c55e"
          : data.is_hotspot
            ? "#ef4444"
            : data.is_dead_code
              ? "#f97316"
              : data.in_cycle
                ? "#eab308"
                : "#334155";

  return (
    <div
      style={{
        width: 200,
        minHeight: 75,
        padding: "10px 12px",
        border: `1px solid ${borderColor}`,
        borderRadius: 9,
        background: "rgba(2,6,23,.96)",
        color: "#e2e8f0",
        font: "12px 'JetBrains Mono', monospace",
        boxShadow:
          selected || isTarget
            ? "0 0 0 2px rgba(34,211,238,.18)"
            : undefined,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={{ background: "#64748b", width: 7, height: 7 }}
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 5,
        }}
      >
        <span
          title={data.file_path}
          style={{
            color: "#94a3b8",
            fontSize: 10,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: 140,
          }}
        >
          {data.file_path}
        </span>
        <span style={{ display: "flex", gap: 3 }}>
          {data.is_hotspot && <span title="High-churn hotspot">🔥</span>}
          {data.is_dead_code && <span title="Dead code (in-degree=0)">💀</span>}
          {data.in_cycle && <span title="Circular dependency">🔄</span>}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          color: "#f1f5f9",
          fontWeight: 600,
        }}
      >
        <MaterialIcon name="code" className="muted" />
        <span
          title={data.label}
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {data.label}
        </span>
      </div>
      {data.boundary_route && (
        <div
          style={{
            marginTop: 6,
            paddingTop: 4,
            borderTop: "1px solid rgba(51,65,85,.8)",
            color: "#67e8f9",
            fontSize: 10,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {data.boundary_route}
        </div>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        style={{ background: "#06b6d4", width: 7, height: 7 }}
      />
    </div>
  );
}

const nodeTypes = { astFunction: AstFunctionNode };
const FILTERS: Array<{ value: GraphFilterMode; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "HOTSPOTS", label: "🔥 Hotspots" },
  { value: "DEAD_CODE", label: "💀 Dead" },
  { value: "CYCLES", label: "🔄 Cycles" },
  { value: "BOUNDARY", label: "🔗 Routes" },
];

export function CallGraphPane({
  repositoryId,
  rawNodes: initialNodes,
  rawEdges: initialEdges,
}: {
  repositoryId: string;
  rawNodes?: GraphNode[];
  rawEdges?: GraphEdge[];
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<AstFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>(
    initialNodes ?? [],
  );
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>(
    initialEdges ?? [],
  );
  const [loading, setLoading] = useState(!initialNodes);
  const [layouting, setLayouting] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const selectGraphNode = useSyncBus((state) => state.selectGraphNode);
  const filterMode = useSyncBus((state) => state.filterMode);
  const setFilterMode = useSyncBus((state) => state.setFilterMode);

  useEffect(() => {
    if (initialNodes) {
      setGraphNodes(initialNodes);
      setGraphEdges(initialEdges ?? []);
      setLoading(false);
      setError("");
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");
    setGraphNodes([]);
    setGraphEdges([]);
    fetchCallGraph(repositoryId, controller.signal)
      .then((graph) => {
        setGraphNodes(graph.nodes);
        setGraphEdges(graph.edges);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Call graph request failed.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [initialEdges, initialNodes, repositoryId]);

  const filteredNodes = useMemo(() => {
    if (filterMode === "HOTSPOTS") {
      return graphNodes.filter((node) => node.is_hotspot);
    }
    if (filterMode === "DEAD_CODE") {
      return graphNodes.filter((node) => node.is_dead_code);
    }
    if (filterMode === "CYCLES") {
      return graphNodes.filter((node) => node.in_cycle);
    }
    if (filterMode === "BOUNDARY") {
      return graphNodes.filter((node) => Boolean(node.boundary_route));
    }
    return graphNodes;
  }, [filterMode, graphNodes]);

  const filteredEdges = useMemo(() => {
    const nodeIds = new Set(filteredNodes.map((node) => node.id));
    return graphEdges.filter(
      (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
    );
  }, [filteredNodes, graphEdges]);

  useEffect(() => {
    if (!filteredNodes.length) {
      setNodes([]);
      setEdges([]);
      setLayouting(false);
      return;
    }

    const currentRequestId = ++requestId.current;
    const worker = new Worker(new URL("./elk.worker.ts", import.meta.url), {
      type: "module",
    });
    setLayouting(true);
    setError("");

    worker.onmessage = ({ data }: MessageEvent<WorkerLayoutResponse>) => {
      if (data.requestId !== requestId.current) return;
      if (data.error || !data.positions) {
        setError(data.error ?? "Graph layout returned no positions.");
        setLayouting(false);
        worker.terminate();
        return;
      }

      const positions = new Map(
        data.positions.map((position) => [position.id, position]),
      );
      const positionedNodes = filteredNodes.flatMap((node) => {
        const position = positions.get(node.id);
        return position ? [{ node, position }] : [];
      });
      if (positionedNodes.length !== filteredNodes.length) {
        setError(
          `Graph layout omitted ${filteredNodes.length - positionedNodes.length} node position(s).`,
        );
        setLayouting(false);
        worker.terminate();
        return;
      }
      const invalidPosition = positionedNodes.find(
        ({ position }) =>
          !Number.isFinite(position.x) || !Number.isFinite(position.y),
      );
      if (invalidPosition) {
        setError("Graph layout returned an invalid node position.");
        setLayouting(false);
        worker.terminate();
        return;
      }
      setNodes(
        positionedNodes.map(({ node, position }) => ({
          id: node.id,
          type: "astFunction",
          position,
          data: node,
        })),
      );
      setEdges(
        filteredEdges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          animated: edge.edge_type === "CROSS_BOUNDARY",
          style: {
            stroke: edge.edge_type === "CROSS_BOUNDARY" ? "#06B6D4" : "#475569",
            strokeWidth: edge.edge_type === "CROSS_BOUNDARY" ? 2 : 1.5,
            strokeDasharray:
              edge.edge_type === "CROSS_BOUNDARY" ? "5 5" : undefined,
          },
        })),
      );
      setLayouting(false);
      worker.terminate();
    };
    worker.onerror = (event) => {
      if (currentRequestId !== requestId.current) return;
      setError(`Graph layout worker failed: ${event.message}`);
      setLayouting(false);
      worker.terminate();
    };
    worker.postMessage({
      requestId: currentRequestId,
      nodes: filteredNodes.map((node) => ({
        id: node.id,
        label: node.label,
        width: 200,
        height: 75,
      })),
      edges: filteredEdges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
    });

    return () => worker.terminate();
  }, [filteredEdges, filteredNodes, setEdges, setNodes]);

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        background: "#020617",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 12,
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: 5,
          background: "rgba(15,23,42,.92)",
          backdropFilter: "blur(10px)",
          border: "1px solid #1e293b",
          borderRadius: 9,
        }}
      >
        {FILTERS.map((filter) => (
          <button
            key={filter.value}
            type="button"
            onClick={() => setFilterMode(filter.value)}
            style={filterButtonStyle(filterMode === filter.value)}
          >
            {filter.label}
            {filter.value === "ALL" && (
              <span style={{ opacity: 0.7 }}>({graphNodes.length})</span>
            )}
          </button>
        ))}
      </div>

      {(layouting || loading) && (
        <div
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            zIndex: 10,
            padding: "6px 10px",
            fontSize: 11,
            background: "rgba(15,23,42,.92)",
            border: "1px solid #334155",
            color: "#67e8f9",
            borderRadius: 7,
          }}
        >
          {loading ? "Loading graph…" : "Computing layout…"}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 5,
            display: "grid",
            placeItems: "center",
            background: "rgba(2,6,23,.94)",
            padding: 24,
            textAlign: "center",
            fontSize: 13,
            color: "#fda4af",
          }}
        >
          {error}
        </div>
      )}
      {!loading && !error && graphNodes.length === 0 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            color: "#64748b",
            fontSize: 13,
          }}
        >
          No call graph is available yet.
        </div>
      )}
      {!error && nodes.length > 0 && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) =>
            selectGraphNode(node.data as GraphNode)
          }
          fitView
          minZoom={0.2}
          maxZoom={2}
        >
          <Background color="#1e293b" gap={16} size={1} />
          <Controls />
          <MiniMap
            nodeColor={(node) => {
              const data = node.data as GraphNode;
              if (data.is_hotspot) return "#f59e0b";
              if (data.is_dead_code) return "#64748b";
              if (data.in_cycle) return "#a855f7";
              return "#06b6d4";
            }}
          />
        </ReactFlow>
      )}
    </div>
  );
}

function filterButtonStyle(active: boolean): React.CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    border: 0,
    borderRadius: 6,
    padding: "6px 8px",
    color: active ? "#020617" : "#cbd5e1",
    background: active ? "#22d3ee" : "transparent",
    font: "11px 'JetBrains Mono', monospace",
    whiteSpace: "nowrap",
  };
}
