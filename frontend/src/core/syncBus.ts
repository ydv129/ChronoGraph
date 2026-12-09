"use client";

import { create } from "zustand";

export type RightPanel = "chat" | "blast";
export type NimModel = "Gemma 4" | "Kimi K3.1" | "Nemotron 3.5";
export type BlastZone = "direct" | "indirect" | "test";
export type GraphFilterMode =
  | "ALL"
  | "HOTSPOTS"
  | "DEAD_CODE"
  | "CYCLES"
  | "BOUNDARY";

interface SyncState {
  selectedNodeId: string | null;
  blastTargetId: string | null;
  selectedFilePath: string | null;
  selectedCitation: { filePath: string; startLine: number; endLine: number } | null;
  rightPanel: RightPanel;
  selectedModel: NimModel;
  blastZones: Record<string, BlastZone>;
  filterMode: GraphFilterMode;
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
  resetWorkspace: () =>
    set({
      selectedNodeId: null,
      blastTargetId: null,
      selectedFilePath: null,
      selectedCitation: null,
      blastZones: {},
      filterMode: "ALL",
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
