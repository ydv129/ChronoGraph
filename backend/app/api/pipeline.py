"""
Transactional Ingestion & Delta-Sync Pipeline Orchestrator.
Coordinates:
1. Distributed Redis Repo Mutex Lock (`SETNX`).
2. Hardened Ephemeral `/tmp` Sandbox Clone (`hooksPath=/dev/null`, `symlinks=false`).
3. Merkle SHA-1 Delta comparison against Upstash Redis.
4. Tree-Sitter AST Call-Graph, Cross-Boundary Linker, Dead-Code & Tarjan Cycle Detection.
5. NVIDIA NIM Batch Vectorization (`nemotron-3.5-embed-1b`) + Zilliz Hybrid Upsert.
6. Neon Postgres JSONB Call-Graph persistence & guaranteed `/tmp` sandbox wipe.
"""
import time
import uuid
from sqlalchemy import delete, update

from app.core.config import logger
from app.db.neon import AsyncSessionLocal, CallGraph, FileRegistry, Repository
from app.db.redis import redis_manager
from app.db.zilliz import zilliz_store
from app.engine.ast_graph import build_repository_ast_and_callgraph
from app.engine.git_delta import compute_delta_files
from app.engine.nim_router import nim_router
from app.security.sandbox import ephemeral_git_sandbox


async def execute_ingestion_pipeline(
    job_id: str,
    repo_id_str: str,
    clone_url: str,
    clean_repo_url: str,
    branch: str = "main",
) -> dict:
    t_start = time.perf_counter()
    repo_uuid = uuid.UUID(repo_id_str)

    try:
        await redis_manager.update_job_progress(
            job_id, "SANDBOX_CLONE", 15, "Cloning into isolated zero-execution sandbox...", repo_id_str
        )

        cached_shas = await redis_manager.get_repo_file_shas(repo_id_str)

        async with ephemeral_git_sandbox(clone_url, branch) as sandbox_dir:
            await redis_manager.update_job_progress(
                job_id, "DELTA_SHA_DIFF", 35, "Computing Merkle SHA-1 file deltas...", repo_id_str
            )
            head_sha, current_sha_map, changed_files, skipped_files = compute_delta_files(
                sandbox_dir, cached_shas
            )

            # Read source files into memory before sandbox is wiped
            all_file_contents: dict[str, str] = {}
            for rel_path in current_sha_map:
                full_p = sandbox_dir / rel_path
                if full_p.is_file():
                    all_file_contents[rel_path] = full_p.read_text(encoding="utf-8", errors="ignore")

            await redis_manager.update_job_progress(
                job_id,
                "AST_CALLGRAPH",
                60,
                f"Parsing AST Call-Graph ({len(changed_files)} modified, {len(skipped_files)} cached)...",
                repo_id_str,
            )

            nodes, edges, vector_chunks, dead_count, cycle_count = build_repository_ast_and_callgraph(
                repo_id=repo_id_str,
                repo_dir=sandbox_dir,
                file_contents=all_file_contents,
            )

        # Sandbox `/tmp` directory is now 100% wiped from disk!
        # Filter vector_chunks to embed ONLY modified/added files during Delta Sync
        changed_set = set(changed_files)
        delta_chunks = [c for c in vector_chunks if c["file_path"] in changed_set]

        if delta_chunks:
            await redis_manager.update_job_progress(
                job_id,
                "NIM_EMBEDDING",
                80,
                f"Embedding {len(delta_chunks)} function chunks via NVIDIA NIM & Zilliz...",
                repo_id_str,
            )
            if cached_shas:
                zilliz_store.delete_modified_file_chunks(repo_id_str, changed_files)

            texts_to_embed = [
                f"File: {c['file_path']} | Function: {c['function_name']}\nBlame: {c['git_blame_summary']}\n{c['code_snippet']}"
                for c in delta_chunks
            ]
            dense_vecs = await nim_router.embed_texts(texts_to_embed, input_type="passage")
            for chunk, d_vec in zip(delta_chunks, dense_vecs):
                chunk["dense_vector"] = d_vec

            zilliz_store.upsert_chunks(delta_chunks)

        elapsed_ms = int((time.perf_counter() - t_start) * 1000)

        # Persist Call-Graph JSONB & File Registry to Neon Postgres
        nodes_json = [n.model_dump() for n in nodes]
        edges_json = [e.model_dump() for e in edges]

        async with AsyncSessionLocal() as session:
            await session.execute(
                update(Repository)
                .where(Repository.id == repo_uuid)
                .values(
                    latest_commit_sha=head_sha,
                    status="READY",
                    parse_duration_ms=elapsed_ms,
                    dead_code_count=dead_count,
                    cycle_count=cycle_count,
                )
            )

            cg_row = await session.get(CallGraph, repo_uuid)
            if cg_row:
                cg_row.nodes = nodes_json
                cg_row.edges = edges_json
            else:
                session.add(CallGraph(repo_id=repo_uuid, nodes=nodes_json, edges=edges_json))

            if changed_files:
                await session.execute(
                    delete(FileRegistry).where(
                        FileRegistry.repo_id == repo_uuid,
                        FileRegistry.file_path.in_(changed_files),
                    )
                )
                for fpath in changed_files:
                    if fpath in all_file_contents:
                        session.add(
                            FileRegistry(
                                repo_id=repo_uuid,
                                file_path=fpath,
                                git_blob_sha=current_sha_map[fpath],
                                raw_content=all_file_contents[fpath],
                            )
                        )
            await session.commit()

        # Update Upstash Redis SHA-1 map & 24h Graph Hot Cache
        await redis_manager.set_repo_file_shas(repo_id_str, current_sha_map)
        await redis_manager.cache_graph(
            repo_id_str,
            {
                "repo_id": repo_id_str,
                "repo_url": clean_repo_url,
                "latest_commit_sha": head_sha,
                "dead_code_count": dead_count,
                "cycle_count": cycle_count,
                "nodes": nodes_json,
                "edges": edges_json,
            },
        )

        await redis_manager.update_job_progress(
            job_id, "READY", 100, f"Indexed {len(nodes)} functions in {elapsed_ms}ms", repo_id_str
        )
        return {
            "modified_files": len(changed_files),
            "skipped_files": len(skipped_files),
            "sync_ms": elapsed_ms,
        }

    except Exception as exc:
        logger.error(f"Pipeline failure for {clean_repo_url}: {exc}")
        await redis_manager.update_job_progress(job_id, "FAILED", 100, str(exc), repo_id_str)
        raise
    finally:
        await redis_manager.release_repo_lock(clean_repo_url)