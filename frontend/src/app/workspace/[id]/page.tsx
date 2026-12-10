"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSyncBus, type NimModel } from "@/core/syncBus";
import { Button, MaterialIcon, ResizableThreePane, Tabs } from "@/core/ui";
import { CodeEditorPane } from "@/features/editor/CodeEditorPane";
import { CallGraphPane, GraphFilterNav } from "@/features/graph/CallGraphPane";
import { BlastSimTab } from "@/features/intelligence/BlastSimTab";
import { TemporalChatTab } from "@/features/intelligence/TemporalChatTab";
import { syncRepositoryDelta, toUserFacingError } from "@/core/api";

export default function WorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const repoId = params.id;
  const rightPanel = useSyncBus((state) => state.rightPanel);
  const setRightPanel = useSyncBus((state) => state.setRightPanel);
  const selectedModel = useSyncBus((state) => state.selectedModel);
  const setSelectedModel = useSyncBus((state) => state.setSelectedModel);
  const resetWorkspace = useSyncBus((state) => state.resetWorkspace);
  const [syncMessage, setSyncMessage] = useState("");

  useEffect(() => {
    resetWorkspace();
  }, [repoId, resetWorkspace]);

  async function syncRepository() {
    setSyncMessage("Checking repository delta…");
    try {
      await syncRepositoryDelta(repoId);
      setSyncMessage("Delta sync started.");
    } catch (caught) {
      setSyncMessage(
        toUserFacingError(
          caught,
          "Couldn't start repository sync. Please try again.",
        ),
      );
    }
  }

  return (
    <main style={{ height: "100vh", minHeight: 600, display: "flex", flexDirection: "column", padding: 12, gap: 10 }}>
      <header
        className="glass"
        style={{
          minHeight: 54,
          flexShrink: 0,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "6px 12px",
          borderRadius: 11,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: "0 1 250px", minWidth: 170 }}>
          <button type="button" className="btn btn-quiet" onClick={() => router.push("/")} aria-label="Back to home">
            <MaterialIcon name="arrow_back" />
          </button>
          <span style={{ display: "grid", placeItems: "center", width: 29, height: 29, background: "linear-gradient(140deg,#0891b2,#4f46e5)", borderRadius: 8 }}>
            <MaterialIcon name="hub" />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Repository workspace</div>
            <div className="mono muted" style={{ fontSize: 9 }}>{repoId}</div>
          </div>
        </div>
        <GraphFilterNav />
        <div style={{ display: "flex", alignItems: "center", gap: 9, flexShrink: 0 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11 }}>
            <span className="muted">Model</span>
            <select
              aria-label="NVIDIA NIM model"
              value={selectedModel}
              onChange={(event) => setSelectedModel(event.target.value as NimModel)}
              className="field"
              style={{ width: 138, padding: "6px 8px", fontSize: 11 }}
            >
              {(["Gemma 4", "Kimi K3.1", "Nemotron 3.5"] as const).map((model) => (
                <option key={model}>{model}</option>
              ))}
            </select>
          </label>
          <Button variant="primary" onClick={syncRepository}>
            <MaterialIcon name="sync" /> Delta sync
          </Button>
        </div>
      </header>
      {syncMessage && (
        <div aria-live="polite" className="muted" style={{ fontSize: 11, padding: "0 4px" }}>
          {syncMessage}
        </div>
      )}
      <section style={{ flex: 1, minHeight: 0 }}>
        <ResizableThreePane
          left={<CallGraphPane repositoryId={repoId} />}
          center={<CodeEditorPane repositoryId={repoId} />}
          right={
            <div className="panel" style={{ height: "100%", display: "flex", flexDirection: "column" }}>
              <div style={{ height: 48, display: "flex", alignItems: "center", padding: "0 10px", borderBottom: "1px solid rgba(51,65,85,.62)" }}>
                <Tabs
                  value={rightPanel}
                  onValueChange={(value) => setRightPanel(value as "chat" | "blast")}
                  items={[
                    { value: "chat", label: "Temporal chat", icon: "forum" },
                    { value: "blast", label: "Blast radius", icon: "crisis_alert" },
                  ]}
                />
              </div>
              <div style={{ flex: 1, minHeight: 0 }}>
                {rightPanel === "chat" ? (
                  <TemporalChatTab repositoryId={repoId} />
                ) : (
                  <BlastSimTab repositoryId={repoId} />
                )}
              </div>
            </div>
          }
        />
      </section>
      <footer className="muted" style={{ display: "flex", justifyContent: "space-between", padding: "0 3px", fontSize: 10 }}>
        <span>Graph · Source · Intelligence</span>
        <span><MaterialIcon name="lock" /> Read-only repository analysis</span>
      </footer>
    </main>
  );
}
