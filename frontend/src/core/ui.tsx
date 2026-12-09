"use client";

import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import clsx, { type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function MaterialIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("icon", className)}>
      {name}
    </span>
  );
}

export function Button({
  variant = "default",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "quiet";
}) {
  return (
    <button
      className={cn(
        "btn",
        variant === "primary" && "btn-primary",
        variant === "quiet" && "btn-quiet",
        "focus-visible:ring-1 focus-visible:ring-cyan-500",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "field focus-visible:ring-1 focus-visible:ring-cyan-500",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={cn("badge", className)}>{children}</span>;
}

export function Card({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <section className={cn("panel", className)} style={style}>
      {children}
    </section>
  );
}

export function Tabs({
  value,
  onValueChange,
  items,
}: {
  value: string;
  onValueChange: (value: string) => void;
  items: Array<{ value: string; label: string; icon?: string }>;
}) {
  return (
    <div role="tablist" aria-label="Workspace tools" style={{ display: "flex", gap: 5 }}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={value === item.value}
          onClick={() => onValueChange(item.value)}
          className="btn btn-quiet focus-ring"
          style={{ position: "relative", fontSize: 12, padding: "8px 10px" }}
        >
          {item.icon && <MaterialIcon name={item.icon} />}
          {item.label}
          {value === item.value && (
            <motion.span
              layoutId="right-panel-tab-underline"
              style={{
                position: "absolute",
                height: 2,
                bottom: -1,
                left: 10,
                right: 10,
                background: "#22d3ee",
                borderRadius: 2,
              }}
            />
          )}
        </button>
      ))}
    </div>
  );
}

export function ResizableThreePane({
  left,
  center,
  right,
}: {
  left: ReactNode;
  center: ReactNode;
  right: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [leftPercent, setLeftPercent] = useState(25);
  const [centerPercent, setCenterPercent] = useState(44);
  const rightPercent = 100 - leftPercent - centerPercent;

  function startResize(event: React.PointerEvent<HTMLDivElement>, divider: 0 | 1) {
    event.preventDefault();
    const parent = containerRef.current;
    if (!parent) return;
    const startX = event.clientX;
    const bounds = parent.getBoundingClientRect();
    const initialLeft = leftPercent;
    const initialCenter = centerPercent;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (pointerEvent: PointerEvent) => {
      const shift = ((pointerEvent.clientX - startX) / bounds.width) * 100;
      if (divider === 0) {
        const minShift = Math.max(18 - initialLeft, initialCenter - 60);
        const maxShift = Math.min(42 - initialLeft, initialCenter - 30);
        const nextShift = Math.min(maxShift, Math.max(minShift, shift));
        setLeftPercent(initialLeft + nextShift);
        setCenterPercent(initialCenter - nextShift);
      } else {
        setCenterPercent(
          Math.min(
            100 - leftPercent - 20,
            Math.min(60, Math.max(30, initialCenter + shift)),
          ),
        );
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  return (
    <div
      ref={containerRef}
      className="workspace-grid"
      style={{
        display: "grid",
        gridTemplateColumns: `minmax(0, ${leftPercent}fr) 6px minmax(0, ${centerPercent}fr) 6px minmax(0, ${rightPercent}fr)`,
        gap: 8,
        minHeight: 0,
        height: "100%",
      }}
    >
      <div style={{ minWidth: 0, minHeight: 0 }}>{left}</div>
      <div
        aria-label="Resize graph and editor"
        role="separator"
        aria-orientation="vertical"
        onPointerDown={(event) => startResize(event, 0)}
        className="resize-handle"
        style={{ cursor: "col-resize", touchAction: "none", borderRadius: 5 }}
      />
      <div style={{ minWidth: 0, minHeight: 0 }}>{center}</div>
      <div
        aria-label="Resize editor and assistant"
        role="separator"
        aria-orientation="vertical"
        onPointerDown={(event) => startResize(event, 1)}
        className="resize-handle"
        style={{ cursor: "col-resize", touchAction: "none", borderRadius: 5 }}
      />
      <div style={{ minWidth: 0, minHeight: 0 }}>{right}</div>
    </div>
  );
}

export function Collapsible({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="collapsible-content"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2 }}
          style={{ overflow: "hidden" }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
