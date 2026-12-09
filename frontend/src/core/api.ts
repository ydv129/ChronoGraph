import { z } from "zod";

const GITHUB_REPOSITORY_URL =
  /^https:\/\/github\.com\/([a-zA-Z0-9_.-]{1,100})\/([a-zA-Z0-9_.-]{1,100})\/?$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const BLOCKED_SCHEMES = /^(?:javascript|data|file):/i;
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function sanitizeRepositoryUrl(value: string): string {
  if (CONTROL_CHARACTERS.test(value)) {
    throw new Error("Repository URL cannot contain control characters.");
  }
  const url = value.trim();
  if (!url || BLOCKED_SCHEMES.test(url)) {
    throw new Error("Enter a public GitHub repository URL.");
  }
  const match = GITHUB_REPOSITORY_URL.exec(url);
  if (!match) {
    throw new Error("Use https://github.com/owner/repository.");
  }
  const hostPart = url.slice("https://".length).split("/")[0].toLowerCase();
  if (
    hostPart === "localhost" ||
    hostPart === "127.0.0.1" ||
    hostPart === "169.254.169.254" ||
    /^10\./.test(hostPart) ||
    /^192\.168\./.test(hostPart)
  ) {
    throw new Error("Private and local repository hosts are not supported.");
  }
  return `https://github.com/${match[1]}/${match[2]}`;
}

function stripMarkup(value: string): string {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, " ")
    .replace(/<\/?script\b[^>]*>?/gi, " ")
    .replace(/<\/untrusted_repo_context\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeChatInput(value: string): string {
  const result = stripMarkup(value);
  if (!result) throw new Error("Enter a question before sending.");
  return result;
}

export function sanitizeBlastInput(value: string): string {
  const result = stripMarkup(value);
  if (!result) throw new Error("Describe the proposed change first.");
  return result;
}

const GraphNodeSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    file_path: z.string(),
    start_line: z.number().int(),
    end_line: z.number().int(),
    in_degree: z.number().int(),
    is_dead_code: z.boolean(),
    in_cycle: z.boolean(),
    is_hotspot: z.boolean(),
    bus_factor_warning: z.string().nullable().optional(),
    boundary_route: z.string().nullable().optional(),
  })
  .strict();

const GraphEdgeSchema = z
  .object({
    id: z.string(),
    source: z.string(),
    target: z.string(),
    edge_type: z.enum(["DIRECT_CALL", "CROSS_BOUNDARY"]),
  })
  .strict();

export const CallGraphSchema = z
  .object({
    nodes: z.array(GraphNodeSchema),
    edges: z.array(GraphEdgeSchema),
  })
  .strict();
export type GraphNode = z.infer<typeof GraphNodeSchema>;
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;
export type CallGraph = z.infer<typeof CallGraphSchema>;

const ProgressSchema = z
  .object({
    step: z.string(),
    pct: z.number().min(0).max(100),
    detail: z.string(),
    job_id: z.string().optional(),
    repo_id: z.string().optional(),
    status: z.string().optional(),
  })
  .passthrough();
export type ProgressEvent = z.infer<typeof ProgressSchema>;

const BlastRadiusSchema = z
  .object({
    direct_1hop: z.array(GraphNodeSchema),
    indirect_2hop: z.array(GraphNodeSchema),
    test_nodes: z.array(GraphNodeSchema),
    breaking_changes: z.array(z.string()),
    pr_markdown_report: z.string(),
  })
  .strict();
export type BlastRadius = z.infer<typeof BlastRadiusSchema>;

export interface IngestResult {
  jobId: string;
  repoId: string;
}

async function request(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new ApiError("ChronoGraph API is unreachable.");
  }
  if (!response.ok) {
    const body = await response.text();
    throw new ApiError(
      body.slice(0, 400) || `Request failed (${response.status}).`,
      response.status,
    );
  }
  return response;
}

async function readSse(
  response: Response,
  onEvent: (event: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) throw new ApiError("The progress stream is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const rawEvent of events) {
        const data = rawEvent
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (!data || data === "[DONE]") continue;
        const parsed: unknown = JSON.parse(data);
        const event = ProgressSchema.safeParse(parsed);
        if (event.success) onEvent(event.data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function ingestRepository(
  rawUrl: string,
  onProgress: (event: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<IngestResult> {
  const repoUrl = sanitizeRepositoryUrl(rawUrl);
  const response = await request("/repos/ingest", {
    method: "POST",
    body: JSON.stringify({ repo_url: repoUrl }),
    signal,
  });
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    await readSse(response, onProgress, signal);
    throw new ApiError("Ingestion stream ended without a repository result.");
  }
  const result = (await response.json()) as Record<string, unknown>;
  const jobId = result.job_id ?? result.jobId;
  const repoId = result.repo_id ?? result.repository_id ?? result.repoId;
  if (typeof jobId !== "string" || typeof repoId !== "string") {
    throw new ApiError("Ingestion response did not include job and repository IDs.");
  }
  const eventsResponse = await request(
    `/jobs/${encodeURIComponent(jobId)}/events`,
    { headers: { Accept: "text/event-stream" }, signal },
  );
  await readSse(eventsResponse, onProgress, signal);
  return { jobId, repoId };
}

export async function fetchCallGraph(
  repoId: string,
  signal?: AbortSignal,
): Promise<CallGraph> {
  const response = await request(`/repos/${encodeURIComponent(repoId)}/graph`, {
    signal,
  });
  const payload: unknown = await response.json();
  const graph =
    typeof payload === "object" && payload !== null && "data" in payload
      ? payload.data
      : payload;
  return CallGraphSchema.parse(graph);
}

export interface RepositoryFile {
  file_path: string;
  content: string;
  blame?: Array<{
    commit_sha: string;
    author: string;
    timestamp: string;
    summary: string;
  }>;
  bus_factor_warning?: string | null;
}

const RepositoryFileSchema = z
  .object({
    file_path: z.string(),
    content: z.string(),
    blame: z
      .array(
        z.object({
          commit_sha: z.string(),
          author: z.string(),
          timestamp: z.string(),
          summary: z.string(),
        }),
      )
      .optional(),
    bus_factor_warning: z.string().nullable().optional(),
  })
  .passthrough();

export async function fetchRepositoryFile(
  repoId: string,
  filePath: string,
  signal?: AbortSignal,
): Promise<RepositoryFile> {
  const query = new URLSearchParams({ path: filePath });
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/files?${query.toString()}`,
    { signal },
  );
  return RepositoryFileSchema.parse(await response.json());
}

export async function fetchBlastRadius(
  repoId: string,
  nodeId: string,
  description: string,
  signal?: AbortSignal,
): Promise<BlastRadius> {
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/blast-radius`,
    {
      method: "POST",
      body: JSON.stringify({
        node_id: nodeId,
        change_description: sanitizeBlastInput(description),
      }),
      signal,
    },
  );
  return BlastRadiusSchema.parse(await response.json());
}

export async function streamChat(
  repoId: string,
  message: string,
  onToken: (token: string) => void,
  options: {
    signal?: AbortSignal;
    model: string;
    selectedNodeId: string | null;
  },
): Promise<void> {
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/chat/stream`,
    {
      method: "POST",
      body: JSON.stringify({
        message: sanitizeChatInput(message),
        model: options.model,
        selected_node_id: options.selectedNodeId,
      }),
      headers: { Accept: "text/event-stream" },
      signal: options.signal,
    },
  );
  if (!response.body) throw new ApiError("The chat stream is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (data && data !== "[DONE]") onToken(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
