"""
Custom Prometheus SRE & Security Metrics.
Mounted strictly at `/internal/metrics` (isolated inside `telemetry_internal_net`).
"""
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from fastapi import Response

AST_PARSE_DURATION_MS = Histogram(
    "chronograph_ast_parse_ms",
    "Tree-Sitter C-binding AST & Call-Graph extraction latency in milliseconds",
    buckets=(10, 25, 50, 100, 250, 500, 1000, 2500),
)

DELTA_SKIPPED_FILES_TOTAL = Counter(
    "chronograph_delta_skipped_files_total",
    "Total unchanged files skipped via SHA-1 Merkle delta comparisons",
)

SECURITY_BLOCKS_TOTAL = Counter(
    "chronograph_security_blocks_total",
    "Total zero-trust security threat blocks by category",
    ["type"],  # ssrf | quota | sandbox | prompt_injection | size_cap
)

NIM_REQUESTS_TOTAL = Counter(
    "chronograph_nim_requests_total",
    "Total NVIDIA NIM Multi-Model API requests by model and task",
    ["model", "task"],  # task: chat | blast | embed | rerank | failover
)


def metrics_endpoint() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)