"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ApiError,
  ingestRepository,
  toUserFacingError,
  type ProgressEvent,
} from "@/core/api";
import { Button, MaterialIcon } from "@/core/ui";

const STEPS = [
  { key: "sandbox", label: "Secure sandbox", icon: "shield_lock" },
  { key: "delta", label: "SHA-1 delta scan", icon: "difference" },
  { key: "ast", label: "AST call graph", icon: "account_tree" },
  { key: "embed", label: "NIM embeddings", icon: "hub" },
];

function stepIndex(step: string): number {
  const normalized = step.toLowerCase();
  if (normalized.includes("sandbox") || normalized.includes("clone")) return 0;
  if (normalized.includes("sha") || normalized.includes("delta")) return 1;
  if (normalized.includes("ast") || normalized.includes("graph")) return 2;
  if (normalized.includes("embed") || normalized.includes("nim")) return 3;
  return 0;
}

export function IngestionModal({
  open,
  repositoryUrl,
  onClose,
  onComplete,
}: {
  open: boolean;
  repositoryUrl: string;
  onClose: () => void;
  onComplete: (repoId: string) => void;
}) {
  const [current, setCurrent] = useState(-1);
  const [pct, setPct] = useState(0);
  const [detail, setDetail] = useState("Waiting to start");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  async function begin() {
    setRunning(true);
    setError("");
    setCurrent(-1);
    setPct(0);
    setDetail("Starting isolated repository analysis");
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const result = await ingestRepository(
        repositoryUrl,
        (event: ProgressEvent) => {
          if (event.step === "FAILED") {
            throw new ApiError(
              "Repository analysis couldn't finish. Please retry; if it continues, ask your administrator for help.",
            );
          }
          const activeStep = stepIndex(event.step);
          setCurrent(activeStep);
          setPct(event.pct);
          setDetail(
            event.step === "READY"
              ? "Repository analysis is ready."
              : `Running ${STEPS[activeStep].label.toLowerCase()}…`,
          );
        },
        controller.signal,
      );
      onComplete(result.repoId);
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(
          toUserFacingError(
            caught,
            "Repository analysis couldn't finish. Please try again.",
          ),
        );
      }
    } finally {
      controllerRef.current = null;
      setRunning(false);
    }
  }

  function cancel() {
    controllerRef.current?.abort();
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              if (running) cancel();
              else onClose();
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 50,
            display: "grid",
            placeItems: "center",
            padding: 20,
            background: "rgba(2,6,23,.76)",
            backdropFilter: "blur(8px)",
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ingestion-title"
            initial={{ y: 12, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 8, opacity: 0 }}
            className="panel"
            style={{ width: "min(520px,100%)", padding: 24 }}
          >
            <header style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <div>
                <span className="badge" style={{ color: "#67e8f9" }}>
                  <MaterialIcon name="verified_user" /> Isolated ingestion
                </span>
                <h2 id="ingestion-title" style={{ margin: "15px 0 7px", fontSize: 20 }}>
                  Mapping your repository
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  {repositoryUrl}
                </p>
              </div>
              <Button aria-label="Close dialog" variant="quiet" onClick={cancel}>
                <MaterialIcon name="close" />
              </Button>
            </header>
            <div style={{ margin: "26px 0 20px" }}>
              {STEPS.map((step, index) => {
                const active = index === current;
                const complete = index < current || pct === 100;
                return (
                  <motion.div
                    key={step.key}
                    layout
                    animate={{ opacity: active || complete || current < 0 ? 1 : 0.42 }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "12px 0",
                      borderBottom: "1px solid rgba(51,65,85,.45)",
                    }}
                  >
                    <span
                      style={{
                        display: "grid",
                        placeItems: "center",
                        width: 34,
                        height: 34,
                        border: `1px solid ${active || complete ? "#0891b2" : "#334155"}`,
                        borderRadius: 9,
                        color: active || complete ? "#67e8f9" : "#94a3b8",
                      }}
                    >
                      <MaterialIcon name={complete ? "check" : step.icon} />
                    </span>
                    <span style={{ flex: 1, fontSize: 13 }}>{step.label}</span>
                    {active && <span className="mono muted" style={{ fontSize: 11 }}>{pct}%</span>}
                    {complete && <span style={{ color: "#34d399", fontSize: 12 }}>Done</span>}
                  </motion.div>
                );
              })}
            </div>
            <div style={{ height: 4, background: "#1e293b", borderRadius: 8 }}>
              <motion.div
                animate={{ width: `${pct}%` }}
                transition={{ ease: "easeOut", duration: 0.25 }}
                style={{ height: "100%", background: "#22d3ee", borderRadius: 8 }}
              />
            </div>
            <p className="muted" aria-live="polite" style={{ fontSize: 12, minHeight: 18 }}>
              {detail}
            </p>
            {error && (
              <p role="alert" style={{ color: "#fda4af", fontSize: 13 }}>{error}</p>
            )}
            <footer style={{ display: "flex", justifyContent: "flex-end", gap: 9, marginTop: 20 }}>
              <Button variant="quiet" onClick={cancel}>Cancel</Button>
              <Button variant="primary" onClick={begin} disabled={running}>
                <MaterialIcon name={running ? "progress_activity" : "play_arrow"} />
                {running ? "Analyzing…" : error ? "Retry analysis" : "Start analysis"}
              </Button>
            </footer>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
