"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorTypes } from "monaco-editor";
import {
  fetchRepositoryFile,
  toUserFacingError,
  type RepositoryFile,
} from "@/core/api";
import { useSyncBus } from "@/core/syncBus";
import { Badge, Button, Card, Collapsible, MaterialIcon } from "@/core/ui";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <div className="muted" style={{ padding: 18, fontSize: 12 }}>Loading editor…</div>,
});

function editorLanguage(filePath: string): string {
  const extension = filePath.split(".").pop()?.toLowerCase();
  if (extension === "tsx" || extension === "ts") return "typescript";
  if (extension === "jsx" || extension === "js" || extension === "mjs") return "javascript";
  if (extension === "py") return "python";
  if (extension === "go") return "go";
  if (extension === "rs") return "rust";
  if (extension === "json") return "json";
  return "plaintext";
}

export function CodeEditorPane({ repositoryId }: { repositoryId: string }) {
  const filePath = useSyncBus((state) => state.selectedFilePath);
  const citation = useSyncBus((state) => state.selectedCitation);
  const [file, setFile] = useState<RepositoryFile | null>(null);
  const [error, setError] = useState("");
  const [blameOpen, setBlameOpen] = useState(false);
  const [editable, setEditable] = useState(false);
  const [draft, setDraft] = useState("");
  const [editorReady, setEditorReady] = useState(false);
  const editorRef = useRef<MonacoEditorTypes.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationIds = useRef<string[]>([]);

  useEffect(() => {
    if (!filePath) {
      setFile(null);
      return;
    }
    const controller = new AbortController();
    setError("");
    fetchRepositoryFile(repositoryId, filePath, controller.signal)
      .then((loadedFile) => {
        setFile(loadedFile);
        setDraft(loadedFile.content);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            toUserFacingError(
              caught,
              "The source file couldn't be loaded. Select another graph node or retry.",
            ),
          );
        }
      });
    return () => controller.abort();
  }, [filePath, repositoryId]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !file) return;
    const decorations =
      citation && citation.filePath === file.file_path
        ? [
            {
              range: new monaco.Range(
                citation.startLine,
                1,
                citation.endLine,
                1,
              ),
              options: {
                isWholeLine: true,
                className: "citation-line",
                linesDecorationsClassName: "citation-gutter",
              },
            },
          ]
        : [];
    decorationIds.current = editor.deltaDecorations(
      decorationIds.current,
      decorations,
    );
    if (citation && citation.filePath === file.file_path) {
      editor.revealLineInCenter(citation.startLine);
    }
  }, [citation, editorReady, file]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    setEditorReady(true);
  };

  return (
    <Card className="panel" style={{ height: "100%" }}>
      <header style={{ height: 48, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "0 12px", borderBottom: "1px solid rgba(51,65,85,.62)" }}>
        <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
          <MaterialIcon name="code" />
          <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {filePath ?? "Select a graph node"}
          </span>
          {file && <Badge>{editable ? "local draft · not saved" : "read only"}</Badge>}
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          <Button variant="quiet" aria-label="Toggle edit mode" title="Toggle edit mode" onClick={() => setEditable((value) => !value)}>
            <MaterialIcon name={editable ? "edit_off" : "edit"} />
          </Button>
          <Button variant="quiet" aria-label="Toggle Git blame" title="Toggle Git blame" onClick={() => setBlameOpen((value) => !value)}>
            <MaterialIcon name="history" />
          </Button>
        </div>
      </header>
      {error && <div role="alert" style={{ padding: 12, color: "#fda4af", fontSize: 12 }}>{error}</div>}
      {!filePath && !error && (
        <div style={{ display: "grid", placeItems: "center", height: "calc(100% - 48px)", color: "#64748b", fontSize: 13 }}>
          Select a function in the graph to inspect source.
        </div>
      )}
      {file && (
        <div style={{ height: "calc(100% - 48px)", minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            <MonacoEditor
              height="100%"
              theme="vs-dark"
              path={file.file_path}
              value={draft}
              language={editorLanguage(file.file_path)}
              options={{
                readOnly: !editable,
                minimap: { enabled: false },
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: 12,
                lineNumbers: "on",
                scrollBeyondLastLine: false,
                scrollbar: {
                  vertical: "visible",
                  verticalScrollbarSize: 14,
                  horizontalScrollbarSize: 12,
                  alwaysConsumeMouseWheel: false,
                },
                automaticLayout: true,
                renderLineHighlight: "line",
              }}
              onChange={(value) => setDraft(value ?? "")}
              onMount={handleEditorMount}
            />
          </div>
          <Collapsible open={blameOpen}>
            <div className="scroll-area" style={{ maxHeight: 190, borderTop: "1px solid #1e293b", padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 9 }}>
                <strong>Git blame · recent history</strong>
                {file.bus_factor_warning && <Badge className="muted">Bus factor warning</Badge>}
              </div>
              {file.bus_factor_warning && <p style={{ color: "#fbbf24", fontSize: 11 }}>{file.bus_factor_warning}</p>}
              {(file.blame ?? []).slice(0, 3).map((commit) => (
                <div key={commit.commit_sha} style={{ padding: "8px 0", borderTop: "1px solid rgba(51,65,85,.4)", fontSize: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>{commit.author}</span>
                    <span className="mono muted">{commit.commit_sha.slice(0, 8)}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 4 }}>{commit.summary}</div>
                </div>
              ))}
              {!file.blame?.length && <span className="muted" style={{ fontSize: 11 }}>No blame metadata is available.</span>}
            </div>
          </Collapsible>
          <style jsx global>{`
            .citation-line { background:rgba(234,179,8,.17)!important; }
            .citation-gutter { border-left:2px solid #facc15; }
          `}</style>
        </div>
      )}
    </Card>
  );
}
