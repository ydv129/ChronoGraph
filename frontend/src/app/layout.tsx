import type { Metadata } from "next";
import "@xyflow/react/dist/style.css";

export const metadata: Metadata = {
  title: "ChronoGraph — Understand every dependency",
  description:
    "Explore repository call graphs, trace blast radius, and ask questions grounded in code.",
  applicationName: "ChronoGraph",
  robots: { index: false, follow: false },
};

const globalStyles = `
  :root { color-scheme: dark; --bg:#020617; --panel:rgba(2,6,23,.9); --border:rgba(51,65,85,.72); --muted:#94a3b8; --cyan:#22d3ee; --text:#e2e8f0; }
  * { box-sizing:border-box; }
  html, body { min-height:100%; margin:0; background:var(--bg); color:var(--text); font-family:Inter,ui-sans-serif,system-ui,sans-serif; }
  body { background-image:radial-gradient(ellipse at 18% 0%,rgba(8,145,178,.12),transparent 38%),radial-gradient(ellipse at 88% 12%,rgba(79,70,229,.08),transparent 33%); }
  button, input, textarea { font:inherit; }
  button { color:inherit; cursor:pointer; }
  :focus-visible { outline:1px solid #06b6d4; outline-offset:2px; }
  a { color:inherit; text-decoration:none; }
  ::selection { background:rgba(34,211,238,.3); }
  .mono { font-family:"JetBrains Mono",ui-monospace,monospace; }
  .icon { font-family:"Material Symbols Rounded"; font-weight:normal; font-style:normal; font-size:20px; line-height:1; letter-spacing:normal; text-transform:none; display:inline-flex; white-space:nowrap; direction:ltr; -webkit-font-feature-settings:"liga"; -webkit-font-smoothing:antialiased; }
  .glass { background:var(--panel); border:1px solid var(--border); backdrop-filter:blur(14px); }
  .panel { min-width:0; min-height:0; border:1px solid var(--border); background:rgba(2,6,23,.86); border-radius:12px; overflow:hidden; }
  .btn { display:inline-flex; align-items:center; justify-content:center; gap:9px; border:1px solid var(--border); background:rgba(15,23,42,.78); border-radius:9px; padding:9px 13px; font-size:13px; font-weight:600; transition:background .16s,border-color .16s,transform .16s; }
  .btn:hover { background:rgba(30,41,59,.9); border-color:#475569; }
  .btn:active { transform:translateY(1px); }
  .btn-primary { background:#0891b2; border-color:#06b6d4; color:#ecfeff; }
  .btn-primary:hover { background:#0e7490; border-color:#22d3ee; }
  .btn-quiet { border-color:transparent; background:transparent; color:#94a3b8; }
  .field { width:100%; color:#e2e8f0; background:rgba(2,6,23,.84); border:1px solid #334155; border-radius:9px; padding:12px 14px; outline:none; transition:border-color .15s,box-shadow .15s; }
  .field:focus-visible { border-color:#06b6d4; box-shadow:0 0 0 1px #06b6d4; }
  .field::placeholder { color:#64748b; }
  .badge { display:inline-flex; align-items:center; gap:6px; border:1px solid #334155; border-radius:999px; padding:4px 9px; color:#cbd5e1; background:rgba(15,23,42,.6); font-size:11px; }
  .muted { color:var(--muted); }
  .divider { height:1px; background:rgba(51,65,85,.62); }
  .scroll-area { min-width:0; min-height:0; overflow:auto; overscroll-behavior:contain; scrollbar-gutter:stable; scrollbar-width:thin; scrollbar-color:#475569 rgba(15,23,42,.78); }
  .scroll-area::-webkit-scrollbar { width:12px; height:12px; }
  .scroll-area::-webkit-scrollbar-track { background:rgba(15,23,42,.78); border-radius:999px; }
  .scroll-area::-webkit-scrollbar-thumb { background:#475569; border:3px solid #0f172a; border-radius:999px; }
  .scroll-area::-webkit-scrollbar-thumb:hover { background:#22d3ee; }
  .focus-ring:focus-visible { outline:1px solid #06b6d4; outline-offset:2px; }
  .react-flow__attribution { display:none; }
  .react-flow__controls { border:1px solid #334155!important; box-shadow:none!important; }
  .react-flow__controls-button { background:#0f172a!important; border-color:#334155!important; fill:#cbd5e1!important; }
  .react-flow__minimap { background:#0f172a!important; border:1px solid #334155; }
  @media(max-width:900px) { .workspace-grid { grid-template-columns:1fr!important; height:auto!important; } .workspace-grid > * { min-height:440px; } .resize-handle { display:none!important; } }
`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0,0&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <style>{globalStyles}</style>
        {children}
      </body>
    </html>
  );
}
