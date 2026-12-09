"""
Versioned Enterprise REST & SSE Streaming Controllers (`/api/v1`).
"""
import asyncio
import json
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.pipeline import execute_ingestion_pipeline
from app.core.config import settings
from app.core.schemas import (
    BlastRadiusRequest,
    BlastRadiusResponse,
    CallGraphResponse,
    ChatQueryRequest,
    RepoIngestRequest,
    RepoIngestResponse,
)
from app.db.neon import CallGraph, FileRegistry, Repository, get_db_session
from app.db.redis import redis_manager
from app.engine.blast_bfs import simulate_static_blast_radius
from app.engine.hybrid_rag import stream_temporal_codebase_rag
from app.security.guards import enforce_ip_quota, sanitize_github_url, verify_repo_size_limit

router = APIRouter(prefix="/api/v1")


@router.post("/repos/ingest", response_model=RepoIngestResponse, status_code=202)
async def ingest_repository(
    payload: RepoIngestRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_db_session),
) -> RepoIngestResponse:
    await enforce_ip_quota(request, action="ingest", max_per_hour=5)
    clone_url, owner, repo_name = sanitize_github_url(payload.repo_url)
    clean_url = f"https://github.com/{owner}/{repo_name}"

    await verify_repo_size_limit(owner, repo_name)

    existing = (
        await session.execute(
            select(Repository.id, Repository.status).where(
                Repository.repo_url == clean_url
            )
        )
    ).one_or_none()

    if existing and existing.status == "READY":
        job_id = f"cached_{existing.id.hex[:8]}"
        await redis_manager.update_job_progress(
            job_id, "READY", 100, "Loaded from SHA-1 Delta Cache", str(existing.id)
        )
        return RepoIngestResponse(
            job_id=job_id,
            repo_id=str(existing.id),
            cached=True,
            message="Repository loaded instantly from cache.",
        )

    if not await redis_manager.acquire_repo_lock(clean_url):
        raise HTTPException(
            status_code=409,
            detail="Repository is currently being indexed by another worker. Please wait.",
        )

    if not existing:
        repo_id = (
            await session.execute(
                insert(Repository)
                .values(
                    repo_url=clean_url,
                    latest_commit_sha="pending",
                    status="INDEXING",
                )
                .returning(Repository.id)
            )
        ).scalar_one()
        await session.commit()
    else:
        repo_id = existing.id

    job_id = f"job_{uuid.uuid4().hex[:10]}"
    repo_id_str = str(repo_id)
    await redis_manager.update_job_progress(
        job_id, "QUEUED", 5, "Initializing sandbox...", repo_id_str
    )

    background_tasks.add_task(
        execute_ingestion_pipeline,
        job_id,
        repo_id_str,
        clone_url,
        clean_url,
        payload.branch,
    )

    return RepoIngestResponse(
        job_id=job_id,
        repo_id=repo_id_str,
        cached=False,
        message="Sandbox ingestion started.",
    )


@router.post("/repos/{repo_id}/sync-delta")
@router.post("/repos/{repo_id}/sync")
async def sync_repository_delta(
    repo_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    await enforce_ip_quota(request, action="delta_sync", max_per_hour=15)
    repo = (
        await session.execute(
            select(Repository.id, Repository.repo_url).where(
                Repository.id == repo_id
            )
        )
    ).one_or_none()
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found.")

    job_id = f"delta_{uuid.uuid4().hex[:8]}"
    result = await execute_ingestion_pipeline(
        job_id=job_id,
        repo_id_str=str(repo.id),
        clone_url=f"{repo.repo_url}.git",
        clean_repo_url=repo.repo_url,
    )
    return result


@router.get("/repos/status/{job_id}")
@router.get("/jobs/{job_id}/events")
async def stream_ingestion_status(job_id: str) -> StreamingResponse:
    async def _event_generator():
        for _ in range(90):
            state = await redis_manager.get_job_progress(job_id)
            if state:
                yield f"data: {json.dumps(state)}\n\n"
                if state.get("step") in ("READY", "FAILED"):
                    break
            await asyncio.sleep(0.5)

    return StreamingResponse(_event_generator(), media_type="text/event-stream")


@router.get("/repos/{repo_id}/graph", response_model=CallGraphResponse)
async def get_repository_call_graph(
    repo_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> CallGraphResponse:
    cached = await redis_manager.get_cached_graph(str(repo_id))
    if cached:
        return CallGraphResponse(**cached)

    repo = (
        await session.execute(
            select(
                Repository.id,
                Repository.repo_url,
                Repository.latest_commit_sha,
                Repository.dead_code_count,
                Repository.cycle_count,
            ).where(Repository.id == repo_id)
        )
    ).one_or_none()
    cg = await session.get(CallGraph, repo_id)
    if not repo or not cg:
        raise HTTPException(status_code=404, detail="Call-Graph not found.")

    payload = {
        "repo_id": str(repo.id),
        "repo_url": repo.repo_url,
        "latest_commit_sha": repo.latest_commit_sha,
        "dead_code_count": repo.dead_code_count,
        "cycle_count": repo.cycle_count,
        "nodes": cg.nodes,
        "edges": cg.edges,
    }
    await redis_manager.cache_graph(str(repo_id), payload)
    return CallGraphResponse(**payload)


@router.get("/repos/{repo_id}/file-content")
async def get_file_source_content(
    repo_id: uuid.UUID,
    file_path: str = Query(..., max_length=512),
    session: AsyncSession = Depends(get_db_session),
) -> dict:
    row = (
        await session.execute(
            select(FileRegistry).where(
                FileRegistry.repo_id == repo_id,
                FileRegistry.file_path == file_path,
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Source file not found in registry.")
    return {"file_path": row.file_path, "git_blob_sha": row.git_blob_sha, "content": row.raw_content}


@router.post("/repos/{repo_id}/chat")
async def temporal_codebase_chat(
    repo_id: uuid.UUID,
    payload: ChatQueryRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    await enforce_ip_quota(request, action="chat", max_per_hour=30)

    files_res = await session.execute(
        select(FileRegistry.file_path, FileRegistry.raw_content).where(
            FileRegistry.repo_id == repo_id
        )
    )
    rows = files_res.all()
    valid_files = {r[0] for r in rows}
    fallback_chunks = [
        {
            "file_path": r[0],
            "function_name": "module",
            "start_line": 1,
            "end_line": 60,
            "code_snippet": r[1][:1500],
            "git_blame_summary": "Indexed file",
        }
        for r in rows[:5]
    ]

    async def _sse_chat():
        async for token in stream_temporal_codebase_rag(
            repo_id=str(repo_id),
            query=payload.query,
            valid_files=valid_files,
            preferred_model=payload.preferred_model,
            fallback_chunks=fallback_chunks,
        ):
            yield f"data: {json.dumps({'token': token})}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(_sse_chat(), media_type="text/event-stream")


@router.post("/repos/{repo_id}/blast-radius", response_model=BlastRadiusResponse)
async def run_blast_radius_simulation(
    repo_id: uuid.UUID,
    payload: BlastRadiusRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> BlastRadiusResponse:
    await enforce_ip_quota(request, action="blast", max_per_hour=20)
    cg = await session.get(CallGraph, repo_id)
    if not cg:
        raise HTTPException(status_code=404, detail="Call-Graph not found.")

    node_map = {n["id"]: n for n in cg.nodes}
    if payload.node_id not in node_map:
        raise HTTPException(status_code=404, detail="Target function node not found in graph.")

    # Fetch source snippets for 1-hop callers from FileRegistry
    files_res = await session.execute(
        select(FileRegistry.file_path, FileRegistry.raw_content).where(
            FileRegistry.repo_id == repo_id
        )
    )
    file_map = {r[0]: r[1] for r in files_res.all()}

    caller_chunks: list[dict] = []
    for n in cg.nodes:
        raw_src = file_map.get(n["file_path"], "")
        if raw_src:
            lines = raw_src.splitlines()
            snippet = "\n".join(lines[max(0, n["start_line"] - 1) : n["end_line"]])
            caller_chunks.append(
                {
                    "file_path": n["file_path"],
                    "function_name": n["label"],
                    "start_line": n["start_line"],
                    "end_line": n["end_line"],
                    "code_snippet": snippet[:1500],
                    "git_blame_summary": n.get("bus_factor_warning") or "Active caller",
                }
            )

    return await simulate_static_blast_radius(
        target_node_id=payload.node_id,
        modified_code=payload.modified_code,
        nodes=cg.nodes,
        edges=cg.edges,
        caller_code_chunks=caller_chunks[:6],
        preferred_model=payload.preferred_model,
    )


@router.get("/system/pulse")
async def get_public_system_pulse() -> dict:
    """Read-only public SRE & NVIDIA NIM status widget for the Next.js landing page."""
    return {
        "status": "OPERATIONAL",
        "execution_policy": "ZERO_CODE_EXECUTION_STATIC_AST",
        "active_nim_models": [
            settings.NIM_MODEL_GOOGLE_OPEN,
            settings.NIM_MODEL_CODING_AGENT,
            settings.NIM_MODEL_DEEP_REASONING,
            settings.NIM_MODEL_EMBEDDING,
            settings.NIM_MODEL_RERANKER,
        ],
        "co_located_region": "aws-eu-central-1",
    }