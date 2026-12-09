"""
Strict Pydantic v2 Data Transfer Objects (DTOs).
Enforces extra='forbid', input length caps, and exact types for all 7 innovations.
"""
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RepoIngestRequest(StrictModel):
    repo_url: str = Field(..., min_length=19, max_length=255)
    branch: str = Field(default="main", min_length=1, max_length=64)


class RepoIngestResponse(StrictModel):
    job_id: str
    repo_id: str
    cached: bool
    message: str


class GitBlameCommitDTO(StrictModel):
    commit_sha: str
    author: str
    date_iso: str
    summary: str


class GraphNodeDTO(StrictModel):
    id: str  # Format: "file_path::function_name"
    label: str
    file_path: str
    start_line: int
    end_line: int
    in_degree: int = 0
    is_dead_code: bool = False  # Innovation #5: In-Degree == 0
    in_cycle: bool = False      # Innovation #5: Tarjan DFS Cycle
    is_hotspot: bool = False    # Innovation #6: High Churn + High Fan-in
    bus_factor_warning: Optional[str] = None  # Innovation #6: Single-Author Silo
    boundary_route: Optional[str] = None      # Innovation #1: FE fetch() or BE @route
    git_blame: list[GitBlameCommitDTO] = Field(default_factory=list)


class GraphEdgeDTO(StrictModel):
    id: str
    source: str
    target: str
    edge_type: Literal["DIRECT_CALL", "CROSS_BOUNDARY"] = "DIRECT_CALL"


class CallGraphResponse(StrictModel):
    repo_id: str
    repo_url: str
    latest_commit_sha: str
    dead_code_count: int
    cycle_count: int
    nodes: list[GraphNodeDTO]
    edges: list[GraphEdgeDTO]


class ChatQueryRequest(StrictModel):
    query: str = Field(..., min_length=2, max_length=1500)
    preferred_model: Optional[str] = Field(default=None, max_length=100)


class BreakingChangeItem(StrictModel):
    caller_file: str
    caller_function: str
    line: int
    severity: Literal["CRITICAL", "WARNING"]
    reason: str
    suggested_fix: str


class BlastRadiusRequest(StrictModel):
    node_id: str = Field(..., min_length=3, max_length=512)
    modified_code: str = Field(..., min_length=5, max_length=8000)
    preferred_model: Optional[str] = Field(default=None, max_length=100)


class BlastRadiusResponse(StrictModel):
    target_node_id: str
    direct_1hop_callers: list[str]
    indirect_2hop_routes: list[str]
    covering_test_nodes: list[str]
    has_test_coverage: bool
    breaking_changes: list[BreakingChangeItem]
    pr_markdown_report: str  # Innovation #7: 1-Click GitHub PR Markdown Table
    model_used: str