import { z } from "zod";

const GITHUB_REPOSITORY_URL =
  /^https:\/\/github\.com\/([a-zA-Z0-9_.-]{1,100})\/([a-zA-Z0-9_.-]{1,100})\/?$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const BLOCKED_SCHEMES = /^(?:javascript|data|file):/i;
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
const NIM_MODEL_IDS: Record<string, string> = {
  "Gemma 4": "google/gemma-4-31b-it",
  "Kimi K3.1": "moonshotai/kimi-k3.1-pro",
  "Nemotron 3.5": "nvidia/nemotron-3.5-lightning-30b-a3b",
};

function modelId(label: string): string | undefined {
  return NIM_MODEL_IDS[label];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class UserInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserInputError";
  }
}

export function toUserFacingError(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof UserInputError) {
    return error.message;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return "That took longer than expected. Please try again.";
  }
  return fallback;
}

function requestFailureMessage(status: number): string {
  if (status === 400 || status === 422) {
    return "Some of the details need attention. Check the URL or input and try again.";
  }
  if (status === 401 || status === 403) {
    return "You don't have permission to complete that action.";
  }
  if (status === 404) {
    return "That repository data isn't available. Analyze the repository again and retry.";
  }
  if (status === 409) {
    return "This repository is already being processed. Wait a moment and retry.";
  }
  if (status === 413) {
    return "This repository exceeds the supported analysis size.";
  }
  if (status === 429) {
    return "You've reached the request limit. Wait a little and try again.";
  }
  return "ChronoGraph couldn't complete that request. Please try again shortly.";
}

export function sanitizeRepositoryUrl(value: string): string {
  if (CONTROL_CHARACTERS.test(value)) {
    throw new UserInputError("Repository URL cannot contain control characters.");
  }
  const url = value.trim();
  if (!url || BLOCKED_SCHEMES.test(url)) {
    throw new UserInputError("Enter a public GitHub repository URL.");
  }
  const match = GITHUB_REPOSITORY_URL.exec(url);
  if (!match) {
    throw new UserInputError("Use https://github.com/owner/repository.");
  }
  const hostPart = url.slice("https://".length).split("/")[0].toLowerCase();
  if (
    hostPart === "localhost" ||
    hostPart === "127.0.0.1" ||
    hostPart === "169.254.169.254" ||
    /^10\./.test(hostPart) ||
    /^192\.168\./.test(hostPart)
  ) {
    throw new UserInputError("Private and local repository hosts are not supported.");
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
  if (!result) throw new UserInputError("Enter a question before sending.");
  if (result.length > 1500) {
    throw new UserInputError("Questions must be 1,500 characters or fewer.");
  }
  return result;
}

export function sanitizeBlastInput(value: string): string {
  const result = stripMarkup(value);
  if (!result) throw new UserInputError("Describe the proposed change first.");
  if (result.length > 8000) {
    throw new UserInputError("Change descriptions must be 8,000 characters or fewer.");
  }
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
  .passthrough();

const GraphEdgeSchema = z
  .object({
    id: z.string(),
    source: z.string(),
    target: z.string(),
    edge_type: z.enum(["DIRECT_CALL", "CROSS_BOUNDARY"]),
  })
  .passthrough();

export const CallGraphSchema = z
  .object({
    nodes: z.array(GraphNodeSchema),
    edges: z.array(GraphEdgeSchema),
  })
  .passthrough();
export type GraphNode = z.infer<typeof GraphNodeSchema>;
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;
export type CallGraph = z.infer<typeof CallGraphSchema>;

const ProgressSchema = z
  .object({
    step: z.string(),
    percent: z.number().min(0).max(100).optional(),
    pct: z.number().min(0).max(100).optional(),
    detail: z.string(),
    job_id: z.string().optional(),
    repo_id: z.string().optional(),
  })
  .strict()
  .refine((event) => event.pct !== undefined || event.percent !== undefined, {
    message: "Progress event must include percent or pct.",
  })
  .transform((event) => ({ ...event, pct: event.pct ?? event.percent ?? 0 }));
export type ProgressEvent = z.infer<typeof ProgressSchema>;

const BlastRadiusSchema = z
  .object({
    target_node_id: z.string(),
    direct_1hop_callers: z.array(z.string()),
    indirect_2hop_routes: z.array(z.string()),
    covering_test_nodes: z.array(z.string()),
    has_test_coverage: z.boolean(),
    breaking_changes: z.array(
      z
        .object({
          caller_file: z.string(),
          caller_function: z.string(),
          line: z.number().int(),
          severity: z.enum(["CRITICAL", "WARNING"]),
          reason: z.string(),
          suggested_fix: z.string(),
        })
        .strict(),
    ),
    pr_markdown_report: z.string(),
    model_used: z.string(),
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
    if (
      error instanceof Error &&
      (error.name === "AbortError" || error.name === "TimeoutError")
    ) {
      throw error;
    }
    throw new ApiError("ChronoGraph API is unreachable.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ApiError(requestFailureMessage(response.status), response.status);
  }
  return response;
}

async function readSse(
  response: Response,
  onEvent: (event: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) {
    throw new ApiError("Could not track repository analysis. Please retry.");
  }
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
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          throw new ApiError("Repository analysis returned an unexpected response.");
        }
        const event = ProgressSchema.safeParse(parsed);
        if (!event.success) {
          throw new ApiError("Repository analysis returned an unexpected response.");
        }
        onEvent(event.data);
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
    throw new ApiError("Repository analysis didn't finish. Please retry.");
  }
  const result = (await response.json()) as Record<string, unknown>;
  const jobId = result.job_id ?? result.jobId;
  const repoId = result.repo_id ?? result.repository_id ?? result.repoId;
  if (typeof jobId !== "string" || typeof repoId !== "string") {
    throw new ApiError("Repository analysis couldn't start. Please retry.");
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
  git_blob_sha?: string;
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
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/file-content?file_path=${encodeURIComponent(filePath)}`,
    { signal },
  );
  return RepositoryFileSchema.parse(await response.json());
}

export async function fetchBlastRadius(
  repoId: string,
  nodeId: string,
  description: string,
  preferredModel: string,
  signal?: AbortSignal,
): Promise<BlastRadius> {
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/blast-radius`,
    {
      method: "POST",
      body: JSON.stringify({
        node_id: nodeId,
        modified_code: sanitizeBlastInput(description),
        preferred_model: modelId(preferredModel),
      }),
      signal,
    },
  );
  return BlastRadiusSchema.parse(await response.json());
}

export async function syncRepositoryDelta(repoId: string): Promise<void> {
  await request(`/repos/${encodeURIComponent(repoId)}/sync`, {
    method: "POST",
  });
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
  const timeoutSignal = AbortSignal.timeout(95_000);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const response = await request(
    `/repos/${encodeURIComponent(repoId)}/chat`,
    {
      method: "POST",
      body: JSON.stringify({
        query: sanitizeChatInput(
          options.selectedNodeId
            ? `Selected function: ${options.selectedNodeId}\n\n${message}`
            : message,
        ),
        preferred_model: modelId(options.model),
      }),
      headers: { Accept: "text/event-stream" },
      signal,
    },
  );
  if (!response.body) {
    throw new ApiError("Chat is temporarily unavailable. Please retry.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedToken = false;
  let receivedDone = false;
  const consumeEvent = (rawEvent: string) => {
    const lines = rawEvent.split(/\r?\n/);
    const eventType = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
    const data = lines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) return;
    if (data === "[DONE]") {
      receivedDone = true;
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new ApiError("Chat returned an unexpected response. Please try again.");
    }
    if (eventType === "error") {
      throw new ApiError(
        "ChronoGraph couldn't answer from the indexed repository. Please try again shortly.",
      );
    }
    const tokenEvent = z.object({ token: z.string() }).strict().safeParse(parsed);
    if (!tokenEvent.success) {
      throw new ApiError("Chat returned an unexpected response. Please try again.");
    }
    if (tokenEvent.data.token) {
      receivedToken = true;
      onToken(tokenEvent.data.token);
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) consumeEvent(buffer);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const event of events) consumeEvent(event);
    }
    if (!receivedDone) {
      throw new ApiError("The answer was interrupted. Please try again.");
    }
    if (!receivedToken) {
      throw new ApiError("No answer was received. Please try again.");
    }
  } finally {
    reader.releaseLock();
  }
}
