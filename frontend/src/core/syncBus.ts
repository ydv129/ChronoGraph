"use client";

import { create } from "zustand";

export type RightPanel = "chat" | "blast";
export type NimModel = "Gemma 4" | "Kimi K3.1" | "Nemotron 3.5";
export type BlastZone = "direct" | "indirect" | "test";

interface SyncState {
  selectedNodeId: string | null;
  selectedFilePath: string | null;
  selectedCitation: { filePath: string; startLine: number; endLine: number } | null;
  rightPanel: RightPanel;
  selectedModel: NimModel;
  blastZones: Record<string, BlastZone>;
  selectNode: (nodeId: string, filePath: string) => void;
  selectCitation: (citation: {
    filePath: string;
    startLine: number;
    endLine: number;
  }) => void;
  setRightPanel: (panel: RightPanel) => void;
  setSelectedModel: (model: NimModel) => void;
  setBlastZones: (zones: Record<string, BlastZone>) => void;
  resetWorkspace: () => void;
  clearSelection: () => void;
}

export const useSyncBus = create<SyncState>((set) => ({
  selectedNodeId: null,
  selectedFilePath: null,
  selectedCitation: null,
  rightPanel: "chat",
  selectedModel: "Nemotron 3.5",
  blastZones: {},
  selectNode: (nodeId, filePath) =>
    set((state) =>
      state.selectedNodeId === nodeId && state.selectedFilePath === filePath
        ? state
        : {
            selectedNodeId: nodeId,
            selectedFilePath: filePath,
            selectedCitation: null,
          },
    ),
  selectCitation: (citation) =>
    set({
      selectedCitation: citation,
      selectedFilePath: citation.filePath,
    }),
  setRightPanel: (rightPanel) => set({ rightPanel }),
  setSelectedModel: (selectedModel) => set({ selectedModel }),
  setBlastZones: (blastZones) => set({ blastZones }),
  resetWorkspace: () =>
    set({
      selectedNodeId: null,
      selectedFilePath: null,
      selectedCitation: null,
      blastZones: {},
    }),
  clearSelection: () =>
    set({
      selectedNodeId: null,
      selectedFilePath: null,
      selectedCitation: null,
    }),
}));
