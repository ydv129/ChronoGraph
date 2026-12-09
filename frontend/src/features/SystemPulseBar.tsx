"use client";

import { useEffect, useState } from "react";
import { Badge, MaterialIcon } from "@/core/ui";
import { useSyncBus, type NimModel } from "@/core/syncBus";

export function SystemPulseBar() {
  const model = useSyncBus((state) => state.selectedModel);
  const setModel = useSyncBus((state) => state.setSelectedModel);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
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
          aria-label="System operational"
          title="System operational"
          style={{
            width: 8,
            height: 8,
            borderRadius: 99,
            background: online ? "#34d399" : "#f87171",
            boxShadow: online ? "0 0 12px rgba(52,211,153,.65)" : "0 0 12px rgba(248,113,113,.65)",
          }}
        />
        <span style={{ fontSize: 12, fontWeight: 600 }}>{online ? "Network available" : "Network offline"}</span>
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
