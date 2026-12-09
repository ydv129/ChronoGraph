"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSyncBus } from "@/core/syncBus";
import { Button, MaterialIcon, ResizableThreePane, Tabs } from "@/core/ui";
import { CodeEditorPane } from "@/features/editor/CodeEditorPane";
import { CallGraphPane } from "@/features/graph/CallGraphPane";
import { BlastSimTab } from "@/features/intelligence/BlastSimTab";
import { TemporalChatTab } from "@/features/intelligence/TemporalChatTab";
import { SystemPulseBar } from "@/features/SystemPulseBar";

export default function WorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const repoId = params.id;
  const rightPanel = useSyncBus((state) => state.rightPanel);
  const setRightPanel = useSyncBus((state) => state.setRightPanel);
  const resetWorkspace = useSyncBus((state) => state.resetWorkspace);
  const [syncMessage, setSyncMessage] = useState("");

  useEffect(() => {
    resetWorkspace();
  }, [repoId, resetWorkspace]);

  async function syncRepository() {
    setSyncMessage("Checking repository delta…");
    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_BASE_URL ?? ""}/api/v1/repos/${encodeURIComponent(repoId)}/sync`,
        { method: "POST", headers: { Accept: "application/json" } },
      );
      if (!response.ok) throw new Error(`Delta sync failed (${response.status}).`);
      setSyncMessage("Delta sync started.");
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Delta sync failed.");
    }
  }

  return (
    <main style={{ height: "100vh", minHeight: 600, display: "flex", flexDirection: "column", padding: 12, gap: 10 }}>
      <header className="glass" style={{ height: 54, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "0 14px", borderRadius: 11 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <SystemPulseBar />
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
