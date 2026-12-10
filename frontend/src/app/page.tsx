"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { sanitizeRepositoryUrl, toUserFacingError } from "@/core/api";
import { Button, Input, MaterialIcon } from "@/core/ui";
import { IngestionModal } from "@/features/IngestionModal";

const DEMOS = [
  { name: "vercel / next.js", url: "https://github.com/vercel/next.js", detail: "React framework · TypeScript" },
  { name: "fastapi / fastapi", url: "https://github.com/fastapi/fastapi", detail: "Python API framework" },
  { name: "facebook / react", url: "https://github.com/facebook/react", detail: "UI library · JavaScript" },
];

export default function HomePage() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [safeUrl, setSafeUrl] = useState("");

  function startIngestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      setSafeUrl(sanitizeRepositoryUrl(url));
      setModalOpen(true);
    } catch (caught) {
      setError(
        toUserFacingError(caught, "Enter a valid public GitHub repository URL."),
      );
    }
  }

  return (
    <main style={{ minHeight: "100vh", padding: "22px clamp(18px,5vw,76px) 50px", maxWidth: 1440, margin: "0 auto" }}>
      <nav style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 44 }}>
        <Link href="/" aria-label="ChronoGraph home" style={{ display: "flex", alignItems: "center", gap: 9, fontWeight: 700, letterSpacing: "-.03em" }}>
          <span style={{ display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: 9, background: "linear-gradient(140deg,#0891b2,#4f46e5)" }}>
            <MaterialIcon name="hub" />
          </span>
          ChronoGraph
        </Link>
        <span className="badge"><MaterialIcon name="verified_user" /> Public GitHub analysis</span>
      </nav>
      <section style={{ maxWidth: 850, margin: "clamp(72px,13vh,144px) auto 0", textAlign: "center" }}>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55 }}>
          <div className="badge" style={{ marginBottom: 22, color: "#67e8f9" }}>
            <MaterialIcon name="account_tree" /> Call graph × temporal code intelligence
          </div>
          <h1 style={{ margin: 0, fontSize: "clamp(38px,7vw,72px)", lineHeight: 1.04, letterSpacing: "-.065em", fontWeight: 700 }}>
            Understand the shape
            <br />
            <span style={{ background: "linear-gradient(90deg,#67e8f9,#818cf8)", color: "transparent", backgroundClip: "text" }}>
              of your codebase.
            </span>
          </h1>
          <p className="muted" style={{ maxWidth: 590, margin: "22px auto 30px", fontSize: 15, lineHeight: 1.75 }}>
            Explore dependencies, find hidden risk, and trace the blast radius of a change — grounded in your repository.
          </p>
        </motion.div>
        <motion.form
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12, duration: 0.5 }}
          onSubmit={startIngestion}
          className="glass"
          style={{ display: "flex", gap: 9, maxWidth: 690, margin: "0 auto", padding: 8, borderRadius: 12, textAlign: "left" }}
        >
          <MaterialIcon name="link" className="muted" />
          <Input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://github.com/owner/repository"
            aria-label="GitHub repository URL"
            autoComplete="url"
            style={{ flex: 1, border: 0, background: "transparent", padding: "10px 3px", boxShadow: "none" }}
          />
          <Button type="submit" variant="primary">
            Analyze repo <MaterialIcon name="arrow_forward" />
          </Button>
        </motion.form>
        {error && <p role="alert" style={{ color: "#fda4af", fontSize: 12 }}>{error}</p>}
        <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
          GitHub HTTPS repositories only · isolated analysis · no write access
        </p>
      </section>
      <section style={{ maxWidth: 870, margin: "72px auto 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <span className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".12em" }}>Explore a public repository</span>
          <span className="divider" style={{ flex: 1 }} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 10 }}>
          {DEMOS.map((demo, index) => (
            <motion.button
              key={demo.url}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18 + index * 0.07 }}
              type="button"
              onClick={() => setUrl(demo.url)}
              className="panel focus-ring"
              style={{ textAlign: "left", padding: 16, cursor: "pointer" }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong style={{ fontSize: 13 }}>{demo.name}</strong>
                <MaterialIcon name="north_east" className="muted" />
              </div>
              <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>{demo.detail}</div>
            </motion.button>
          ))}
        </div>
      </section>
      <footer className="muted" style={{ position: "fixed", bottom: 14, left: 0, right: 0, textAlign: "center", fontSize: 10 }}>
        ChronoGraph · Structural insight for teams building in motion
      </footer>
      <IngestionModal
        open={modalOpen}
        repositoryUrl={safeUrl}
        onClose={() => setModalOpen(false)}
        onComplete={(repoId) => router.push(`/workspace/${encodeURIComponent(repoId)}`)}
      />
    </main>
  );
}
