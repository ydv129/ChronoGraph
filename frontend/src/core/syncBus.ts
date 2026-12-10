"use client";

import { create } from "zustand";

export type RightPanel = "chat" | "blast";
export type NimModel = "Gemma 4" | "Kimi K3.1" | "Nemotron 3.5";
export type BlastZone = "direct" | "indirect" | "test";
export const GRAPH_FILTER_MODES = [
  "ALL",
  "HOTSPOTS",
  "DEAD_CODE",
  "CYCLES",
  "BOUNDARY",
] as const;
export type GraphFilterMode = (typeof GRAPH_FILTER_MODES)[number];
export type GraphFilterCounts = Record<GraphFilterMode, number>;

interface SyncState {
  selectedNodeId: string | null;
  blastTargetId: string | null;
  selectedFilePath: string | null;
  selectedCitation: { filePath: string; startLine: number; endLine: number } | null;
  rightPanel: RightPanel;
  selectedModel: NimModel;
  blastZones: Record<string, BlastZone>;
  filterMode: GraphFilterMode;
  graphFilterCounts: GraphFilterCounts;
  selectNode: (nodeId: string, filePath: string) => void;
  selectCitation: (citation: {
    filePath: string;
    startLine: number;
    endLine: number;
  }) => void;
  setRightPanel: (panel: RightPanel) => void;
  setSelectedModel: (model: NimModel) => void;
  setBlastZones: (targetNodeId: string | null, zones: Record<string, BlastZone>) => void;
  setFilterMode: (mode: GraphFilterMode) => void;
  setGraphFilterCounts: (counts: GraphFilterCounts) => void;
  selectGraphNode: (node: { id: string; file_path: string }) => void;
  resetWorkspace: () => void;
  clearSelection: () => void;
}

export const useSyncBus = create<SyncState>((set) => ({
  selectedNodeId: null,
  blastTargetId: null,
  selectedFilePath: null,
  selectedCitation: null,
  rightPanel: "chat",
  selectedModel: "Nemotron 3.5",
  blastZones: {},
  filterMode: "ALL",
  graphFilterCounts: {
    ALL: 0,
    HOTSPOTS: 0,
    DEAD_CODE: 0,
    CYCLES: 0,
    BOUNDARY: 0,
  },
  selectNode: (nodeId, filePath) =>
    set((state) =>
      state.selectedNodeId === nodeId && state.selectedFilePath === filePath
        ? state
        : {
            selectedNodeId: nodeId,
            blastTargetId: null,
            selectedFilePath: filePath,
            selectedCitation: null,
            blastZones: {},
          },
    ),
  selectGraphNode: (node) =>
    set({
      selectedNodeId: node.id,
      selectedFilePath: node.file_path,
      selectedCitation: null,
      blastTargetId: null,
      blastZones: {},
    }),
  selectCitation: (citation) =>
    set({
      selectedCitation: citation,
      selectedFilePath: citation.filePath,
    }),
  setRightPanel: (rightPanel) => set({ rightPanel }),
  setSelectedModel: (selectedModel) => set({ selectedModel }),
  setBlastZones: (blastTargetId, blastZones) =>
    set({ blastTargetId, blastZones }),
  setFilterMode: (filterMode) => set({ filterMode }),
  setGraphFilterCounts: (graphFilterCounts) =>
    set((state) => {
      const current = state.graphFilterCounts;
      if (
        current.ALL === graphFilterCounts.ALL &&
        current.HOTSPOTS === graphFilterCounts.HOTSPOTS &&
        current.DEAD_CODE === graphFilterCounts.DEAD_CODE &&
        current.CYCLES === graphFilterCounts.CYCLES &&
        current.BOUNDARY === graphFilterCounts.BOUNDARY
      ) {
        return state;
      }
      return { graphFilterCounts };
    }),
  resetWorkspace: () =>
    set({
      selectedNodeId: null,
      blastTargetId: null,
      selectedFilePath: null,
      selectedCitation: null,
      blastZones: {},
      filterMode: "ALL",
      graphFilterCounts: {
        ALL: 0,
        HOTSPOTS: 0,
        DEAD_CODE: 0,
        CYCLES: 0,
        BOUNDARY: 0,
      },
    }),
  clearSelection: () =>
    set({
      selectedNodeId: null,
      blastTargetId: null,
      selectedFilePath: null,
      selectedCitation: null,
      blastZones: {},
    }),
}));
