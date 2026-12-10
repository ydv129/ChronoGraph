"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  fetchBlastRadius,
  toUserFacingError,
  type BlastRadius,
} from "@/core/api";
import { useSyncBus, type BlastZone } from "@/core/syncBus";
import { Button, MaterialIcon } from "@/core/ui";

export function BlastSimTab({ repositoryId }: { repositoryId: string }) {
  const selectedNodeId = useSyncBus((state) => state.selectedNodeId);
  const selectedModel = useSyncBus((state) => state.selectedModel);
  const setBlastZones = useSyncBus((state) => state.setBlastZones);
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<BlastRadius | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function simulate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedNodeId) {
      setError("Select a function in the call graph first.");
      return;
    }
    setError("");
    setLoading(true);
    setBlastZones(null, {});
    try {
      const impact = await fetchBlastRadius(
        repositoryId,
        selectedNodeId,
        description,
        selectedModel,
      );
      setResult(impact);
      const zones: Record<string, BlastZone> = {};
      impact.direct_1hop_callers.forEach((nodeId) => {
        zones[nodeId] = "direct";
      });
      impact.indirect_2hop_routes.forEach((nodeId) => {
        zones[nodeId] = "indirect";
      });
      impact.covering_test_nodes.forEach((nodeId) => {
        zones[nodeId] = "test";
      });
      setBlastZones(selectedNodeId, zones);
    } catch (caught) {
      setError(
        toUserFacingError(
          caught,
          "The impact analysis couldn't be completed. Please retry.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function copyReport() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.pr_markdown_report);
    } catch {
      setError("Could not copy the report. Check clipboard permissions.");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <form onSubmit={simulate} style={{ padding: 14, borderBottom: "1px solid rgba(51,65,85,.62)" }}>
        <div className="badge" style={{ color: "#fca5a5" }}><MaterialIcon name="crisis_alert" /> Reverse dependency simulation</div>
        <p className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
          Trace impacted callers and likely test coverage from the selected graph node.
        </p>
        <textarea
          className="field"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Paste the proposed modified function…"
          aria-label="Proposed modified function code"
          rows={3}
          maxLength={2000}
          style={{ resize: "vertical", fontSize: 12 }}
        />
        {error && <p role="alert" style={{ color: "#fda4af", fontSize: 12 }}>{error}</p>}
        <Button type="submit" variant="primary" disabled={loading || !description.trim()} style={{ width: "100%", marginTop: 9 }}>
          <MaterialIcon name={loading ? "progress_activity" : "travel_explore"} />
          {loading ? "Tracing impact…" : "Simulate blast radius"}
        </Button>
      </form>
      <div className="scroll-area" style={{ flex: 1, padding: 14 }}>
        {!result && (
          <div className="muted" style={{ textAlign: "center", padding: "28px 8px", fontSize: 12, lineHeight: 1.6 }}>
            Select a graph node, describe a change, and run a simulation.
          </div>
        )}
        {result && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 7, marginBottom: 16 }}>
              {[
                { label: "1-hop", count: result.direct_1hop_callers.length, color: "#f87171" },
                { label: "2-hop", count: result.indirect_2hop_routes.length, color: "#fb923c" },
                { label: "Tests", count: result.covering_test_nodes.length, color: "#34d399" },
              ].map((zone) => (
                <div key={zone.label} className="panel" style={{ padding: 10, textAlign: "center" }}>
                  <div className="mono" style={{ fontSize: 19, color: zone.color }}>{zone.count}</div>
                  <div className="muted" style={{ fontSize: 10 }}>{zone.label}</div>
                </div>
              ))}
            </div>
            <h3 style={{ fontSize: 12, margin: "0 0 8px" }}>Breaking changes</h3>
            <AnimatePresence initial={false}>
              {result.breaking_changes.map((change, index) => (
                <motion.article
                  key={`${change.caller_file}:${change.line}:${index}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.06 }}
                  className="panel"
                  style={{ padding: 11, marginBottom: 7, borderLeft: "2px solid #f87171" }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <MaterialIcon name="warning" />
                    <span style={{ fontSize: 12, lineHeight: 1.55 }}>
                      <strong>{change.caller_function}</strong>
                      <span className="mono muted"> · {change.caller_file}:{change.line} · {change.severity}</span>
                      <span style={{ display: "block", marginTop: 5 }}>{change.reason}</span>
                      <span className="muted" style={{ display: "block", marginTop: 4 }}>Suggested fix: {change.suggested_fix}</span>
                    </span>
                  </div>
                </motion.article>
              ))}
            </AnimatePresence>
            {result.breaking_changes.length === 0 && (
              <p className="muted" style={{ fontSize: 12 }}>No breaking changes detected.</p>
            )}
            <Button onClick={copyReport} style={{ width: "100%", marginTop: 10 }}>
              <MaterialIcon name="content_copy" /> Copy PR Markdown
            </Button>
            <details style={{ marginTop: 12 }}>
              <summary className="muted" style={{ cursor: "pointer", fontSize: 11 }}>Affected nodes</summary>
              {[...result.direct_1hop_callers, ...result.indirect_2hop_routes, ...result.covering_test_nodes].map((nodeId) => (
                <div key={nodeId} className="mono muted" style={{ padding: "6px 0", borderBottom: "1px solid #1e293b", fontSize: 10 }}>
                  {nodeId}
                </div>
              ))}
            </details>
          </>
        )}
      </div>
    </div>
  );
}
