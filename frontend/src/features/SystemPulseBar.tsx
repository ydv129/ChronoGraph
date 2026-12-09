"use client";

import { useEffect, useState } from "react";
import { Badge, MaterialIcon } from "@/core/ui";
import { useSyncBus, type NimModel } from "@/core/syncBus";
import { fetchSystemPulse } from "@/core/api";

export function SystemPulseBar() {
  const model = useSyncBus((state) => state.selectedModel);
  const setModel = useSyncBus((state) => state.setSelectedModel);
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState("Checking service status…");
  const [serviceAvailable, setServiceAvailable] = useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    let activeController: AbortController | null = null;
    const refreshPulse = () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      fetchSystemPulse(controller.signal)
        .then((pulse) => {
          if (controller.signal.aborted) return;
          setServiceAvailable(pulse.status === "OPERATIONAL");
          setStatus(
            pulse.status === "OPERATIONAL"
              ? `Backend operational · ${pulse.co_located_region}`
              : `Backend ${pulse.status.toLowerCase()}`,
          );
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setServiceAvailable(false);
            setStatus("Backend status unavailable");
          }
        });
    };
    refreshPulse();
    const pulseInterval = window.setInterval(refreshPulse, 30_000);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.clearInterval(pulseInterval);
      activeController?.abort();
    };
  }, []);
  const operational = online && serviceAvailable;
  const displayStatus = online ? status : "Browser offline";
  return (
    <div
      className="glass"
      style={{
        height: 48,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "0 15px",
        borderRadius: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span
          aria-label={displayStatus}
          title={displayStatus}
          style={{
            width: 8,
            height: 8,
            borderRadius: 99,
            background: operational ? "#34d399" : "#fbbf24",
            boxShadow: operational ? "0 0 12px rgba(52,211,153,.65)" : "0 0 12px rgba(251,191,36,.45)",
          }}
        />
        <span style={{ fontSize: 12, fontWeight: 600 }}>{operational ? "Backend operational" : displayStatus}</span>
        <Badge><MaterialIcon name="bolt" /> Live</Badge>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
        <span className="muted">NIM model</span>
        <select
          aria-label="NVIDIA NIM model"
          value={model}
          onChange={(event) =>
            setModel(event.target.value as NimModel)
          }
          className="field"
          style={{ width: 150, padding: "6px 9px", fontSize: 12 }}
        >
          {(["Gemma 4", "Kimi K3.1", "Nemotron 3.5"] as const).map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
    </div>
  );
}
