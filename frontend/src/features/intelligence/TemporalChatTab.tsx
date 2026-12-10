"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  sanitizeChatInput,
  streamChat,
  toUserFacingError,
} from "@/core/api";
import { useSyncBus } from "@/core/syncBus";
import { Button, MaterialIcon } from "@/core/ui";

type CitationToken = {
  type: "text" | "citation";
  value: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
};

export function tokenizeCitations(text: string): CitationToken[] {
  const tokens: CitationToken[] = [];
  const pattern = /\[([^\]\r\n:]+):(\d+)(?:-(\d+))?\]/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      tokens.push({ type: "text", value: text.slice(cursor, index) });
    }
    const startLine = Number(match[2]);
    tokens.push({
      type: "citation",
      value: match[0],
      filePath: match[1],
      startLine,
      endLine: Number(match[3] ?? match[2]),
    });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) tokens.push({ type: "text", value: text.slice(cursor) });
  return tokens;
}

function CitationPill({
  token,
}: {
  token: CitationToken & {
    filePath: string;
    startLine: number;
    endLine: number;
  };
}) {
  const selectCitation = useSyncBus((state) => state.selectCitation);
  return (
    <button
      type="button"
      className="badge focus-ring"
      onClick={() =>
        selectCitation({
          filePath: token.filePath,
          startLine: token.startLine,
          endLine: token.endLine,
        })
      }
      style={{ color: "#67e8f9", borderColor: "rgba(8,145,178,.5)", cursor: "pointer", margin: "0 3px" }}
      title={`Open ${token.filePath} at line ${token.startLine}`}
    >
      <MaterialIcon name="open_in_new" />
      {token.filePath}:{token.startLine}{token.endLine !== token.startLine ? `-${token.endLine}` : ""}
    </button>
  );
}

function SafeAnswer({ text }: { text: string }) {
  return (
    <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 13, lineHeight: 1.7 }}>
      {tokenizeCitations(text).map((token, index) =>
        token.type === "citation" &&
        token.filePath !== undefined &&
        token.startLine !== undefined &&
        token.endLine !== undefined ? (
          <CitationPill
            key={`${token.value}-${index}`}
            token={{
              ...token,
              filePath: token.filePath,
              startLine: token.startLine,
              endLine: token.endLine,
            }}
          />
        ) : (
          <span key={index}>{token.value}</span>
        ),
      )}
    </p>
  );
}

export function TemporalChatTab({ repositoryId }: { repositoryId: string }) {
  const [input, setInput] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const selectedNodeId = useSyncBus((state) => state.selectedNodeId);
  const selectedModel = useSyncBus((state) => state.selectedModel);
  const bottomRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const scrollToBottom = useCallback(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), []);

  useEffect(() => {
    scrollToBottom();
  }, [answer, error, loading, question, scrollToBottom]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setInterval(
      () => setElapsedSeconds((seconds) => seconds + 1),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [loading]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setAnswer("");
    let cleanMessage: string;
    try {
      cleanMessage = sanitizeChatInput(input);
    } catch (caught) {
      setError(
        toUserFacingError(caught, "Check your question and try again."),
      );
      return;
    }
    setQuestion(cleanMessage);
    setElapsedSeconds(0);
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    try {
      await streamChat(
        repositoryId,
        cleanMessage,
        (token) => setAnswer((current) => current + token),
        {
          signal: controller.signal,
          model: selectedModel,
          selectedNodeId,
        },
      );
      setInput("");
    } catch (caught) {
      if (!controller.signal.aborted) {
        if (caught instanceof Error && caught.name === "TimeoutError") {
          setError("The answer is taking longer than expected. Please try again.");
        } else {
          setError(
            toUserFacingError(
              caught,
              "ChronoGraph couldn't complete the answer. Please try again.",
            ),
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="scroll-area" style={{ flex: 1, padding: 15 }}>
        {!answer && !loading && (
          <div style={{ marginTop: 16 }}>
            <div style={{ color: "#67e8f9", marginBottom: 9 }}><MaterialIcon name="auto_awesome" /></div>
            <h3 style={{ margin: "0 0 7px", fontSize: 14 }}>Ask the codebase</h3>
            <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.6 }}>
              Answers are streamed with source citations. Repository text is treated as untrusted input.
            </p>
          </div>
        )}
        {selectedNodeId && (
          <div className="badge" style={{ marginTop: 15 }}>
            <MaterialIcon name="account_tree" /> Focus: {selectedNodeId}
          </div>
        )}
        {question && (
          <div
            style={{
              margin: "16px 0 12px auto",
              maxWidth: "92%",
              padding: "10px 12px",
              border: "1px solid rgba(51,65,85,.8)",
              borderRadius: 10,
              background: "rgba(15,23,42,.72)",
              color: "#e2e8f0",
              fontSize: 12,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
          >
            {question}
          </div>
        )}
        {answer && <SafeAnswer text={answer} />}
        {loading && (
          <div role="status" className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
            <MaterialIcon name="progress_activity" />{" "}
            {answer
              ? "Receiving repository-grounded response…"
              : "Searching indexed code and waiting for the selected model…"}
            {elapsedSeconds >= 15 && (
              <span>
                {" "}Still working ({elapsedSeconds}s). The answer will appear here when ready.
              </span>
            )}
          </div>
        )}
        {error && <p role="alert" style={{ color: "#fda4af", fontSize: 12 }}>{error}</p>}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={submit} style={{ padding: 12, borderTop: "1px solid rgba(51,65,85,.62)" }}>
        <textarea
          className="field"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask about dependencies, ownership, or a code path…"
          aria-label="Ask ChronoGraph"
          rows={3}
          maxLength={1500}
          style={{ resize: "vertical", fontSize: 12, lineHeight: 1.5 }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
          <span className="muted" style={{ fontSize: 10 }}>Citations open the referenced source</span>
          <Button type="submit" variant="primary" disabled={loading || !input.trim()}>
            <MaterialIcon name="arrow_upward" /> Send
          </Button>
        </div>
      </form>
    </div>
  );
}
