import ELK from "elkjs/lib/elk-api.js";

interface LayoutNode {
  id: string;
  label?: string;
  width?: number;
  height?: number;
}

interface LayoutEdge {
  id: string;
  source: string;
  target: string;
}

interface LayoutRequest {
  requestId: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

interface LayoutPosition {
  id: string;
  x: number;
  y: number;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<LayoutRequest>) => void) | null;
  postMessage(message: {
    requestId: number;
    positions?: LayoutPosition[];
    error?: string;
  }): void;
}

const workerScope = self as unknown as WorkerScope;
const elk = new ELK({
  workerFactory: () =>
    new Worker(
      new URL(
        "../../../node_modules/elkjs/lib/elk-worker.min.js",
        import.meta.url,
      ),
    ),
});

workerScope.onmessage = async ({ data }) => {
  const graph = {
    id: "chronograph",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "36",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.crossingMinimization.semiInteractive": "true",
    },
    children: data.nodes.map((node) => ({
      id: node.id,
      width: node.width ?? 190,
      height: node.height ?? 66,
    })),
    edges: data.edges.map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    })),
  };
  try {
    const layout = await elk.layout(graph);
    workerScope.postMessage({
      requestId: data.requestId,
      positions: (layout.children ?? []).map((node) => ({
        id: node.id,
        x: node.x ?? 0,
        y: node.y ?? 0,
      })),
    });
  } catch (error) {
    console.error("Graph layout failed", error);
    workerScope.postMessage({
      requestId: data.requestId,
      error: error instanceof Error ? error.message : "ELK layout failed.",
    });
  }
};
