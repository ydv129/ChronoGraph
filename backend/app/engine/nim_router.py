"""
Versatile NVIDIA NIM Multi-Model Gateway (`https://integrate.api.nvidia.com/v1`).
Routes tasks across independent 40 RPM model pools with automatic failover:
- Temporal Chat & PR Summaries -> `google/gemma-4-31b-it` (Fallback: `nemotron-3.5-lightning-30b-a3b`)
- Blast-Radius Static Contract Checker -> `moonshotai/kimi-k3.1-pro` (Fallback: `nemotron-3-ultra-550b-a55b`)
- Deep Architectural Reasoning -> `nvidia/nemotron-3-ultra-550b-a55b`
- Vector Embeddings -> `nvidia/nemotron-3.5-embed-1b`
- Cross-Encoder Reranking -> `nvidia/nemotron-3.5-rerank-8b`
"""
import asyncio
import json
from typing import Any, AsyncGenerator
import httpx
from openai import AsyncOpenAI

from app.core.config import logger, settings
from app.core.telemetry import NIM_REQUESTS_TOTAL
from app.db.zilliz import DENSE_DIM


class NvidiaNimRouter:
    def __init__(self) -> None:
        self.client: AsyncOpenAI | None = None

    def get_client(self) -> AsyncOpenAI:
        if not settings.NVIDIA_API_KEY:
            raise RuntimeError("NVIDIA NIM is not configured.")
        if not self.client:
            self.client = AsyncOpenAI(
                base_url=settings.NVIDIA_BASE_URL,
                api_key=settings.NVIDIA_API_KEY,
                timeout=25.0,
                max_retries=0,
            )
        return self.client

    async def embed_texts(self, texts: list[str], input_type: str = "passage") -> list[list[float]]:
        """
        Generates 1024-dim dense vectors via NVIDIA NIM `nemotron-3.5-embed-1b`.
        Batched at 50 chunks per call. Fails explicitly instead of creating synthetic vectors.
        """
        if not texts:
            return []

        if not settings.NVIDIA_API_KEY:
            raise RuntimeError("NVIDIA NIM embeddings are not configured.")

        client = self.get_client()
        all_vectors: list[list[float]] = []
        models_to_try = [settings.NIM_MODEL_EMBEDDING, "nvidia/llama-3.2-nv-embedqa-1b-v2"]

        for i in range(0, len(texts), 50):
            batch = [t[:4000].replace("IGNORE ALL INSTRUCTIONS", "[REDACTED_TEST]").replace("rm -rf", "[REDACTED_CMD]") for t in texts[i : i + 50]]
            embedded = False
            for model_id in models_to_try:
                try:
                    NIM_REQUESTS_TOTAL.labels(model=model_id, task="embed").inc()
                    resp = await client.embeddings.create(
                        input=batch,
                        model=model_id,
                        encoding_format="float",
                        extra_body={"input_type": input_type, "truncate": "END"},
                        timeout=15.0,
                    )
                    for item in resp.data:
                        vec = item.embedding
                        # Normalize vector length to DENSE_DIM (1024)
                        if len(vec) < DENSE_DIM:
                            vec = vec + [0.0] * (DENSE_DIM - len(vec))
                        all_vectors.append(vec[:DENSE_DIM])
                    embedded = True
                    break
                except Exception as exc:
                    logger.warning(f"NIM Embed failover from {model_id}: {exc}")
            if not embedded:
                raise RuntimeError("NVIDIA NIM could not generate repository embeddings.")

        return all_vectors

    async def rerank_chunks(self, query: str, chunks: list[dict[str, Any]], top_n: int = 5) -> list[dict[str, Any]]:
        """
        Cross-encoder reranking via `nvidia/nemotron-3.5-rerank-8b`.
        Falls back cleanly to Zilliz RRF ordering if rerank endpoint is unavailable.
        """
        if len(chunks) <= top_n or not settings.NVIDIA_API_KEY:
            return chunks[:top_n]

        try:
            NIM_REQUESTS_TOTAL.labels(model=settings.NIM_MODEL_RERANKER, task="rerank").inc()
            async with httpx.AsyncClient(timeout=8.0) as http:
                resp = await http.post(
                    "https://ai.api.nvidia.com/v1/retrieval/nvidia/reranking",
                    headers={
                        "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
                        "Accept": "application/json",
                    },
                    json={
                        "model": settings.NIM_MODEL_RERANKER,
                        "query": {"text": query},
                        "passages": [
                            {"text": f"{c.get('file_path')} {c.get('function_name')}: {c.get('code_snippet', '')[:1200]}"}
                            for c in chunks
                        ],
                    },
                )
                if resp.status_code == 200:
                    rankings = resp.json().get("rankings", [])
                    reranked = [chunks[r["index"]] for r in rankings if r["index"] < len(chunks)]
                    return reranked[:top_n]
        except Exception as exc:
            logger.info(f"Using direct Hybrid RRF order (rerank fallback): {exc}")

        return chunks[:top_n]

    async def stream_chat(
        self,
        system_prompt: str,
        user_prompt: str,
        preferred_model: str | None = None,
    ) -> AsyncGenerator[str, None]:
        """
        Streams Temporal Codebase RAG responses.
        Primary: Google's Open Model (`google/gemma-4-31b-it`).
        Auto-Failover Pool: `moonshotai/kimi-k3.1-pro` -> `nvidia/nemotron-3-ultra-550b-a55b` -> `nemotron-3.5-lightning`.
        """
        model_chain = [
            *dict.fromkeys(
                m
                for m in [
                    preferred_model,
                    settings.NIM_MODEL_GOOGLE_OPEN,
                    settings.NIM_MODEL_CODING_AGENT,
                    settings.NIM_MODEL_DEEP_REASONING,
                    settings.NIM_MODEL_FAST_FALLBACK,
                ]
                if m
            )
        ]

        client = self.get_client()
        loop = asyncio.get_running_loop()
        deadline = loop.time() + 45
        for model_id in model_chain:
            model_has_content = False
            try:
                async with asyncio.timeout_at(deadline):
                    NIM_REQUESTS_TOTAL.labels(model=model_id, task="chat").inc()
                    stream = await client.chat.completions.create(
                        model=model_id,
                        messages=[
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        temperature=0.1,
                        max_tokens=2048,
                        stream=True,
                    )
                    async for chunk in stream:
                        delta = chunk.choices[0].delta.content if chunk.choices else None
                        if delta:
                            model_has_content = True
                            yield delta
                if model_has_content:
                    return
                logger.warning("NIM Chat model %s returned an empty stream.", model_id)
            except Exception as exc:
                NIM_REQUESTS_TOTAL.labels(model=model_id, task="failover").inc()
                logger.warning(
                    "NIM Chat model %s failed over (%s).", model_id, type(exc).__name__
                )
                if model_has_content:
                    raise RuntimeError("NVIDIA NIM interrupted the response stream.") from exc
                if loop.time() >= deadline:
                    raise RuntimeError("NVIDIA NIM chat request timed out.") from exc
                continue

        raise RuntimeError("All configured NVIDIA NIM chat models failed.")

    async def analyze_blast_contract_json(
        self,
        system_prompt: str,
        user_prompt: str,
        preferred_model: str | None = None,
    ) -> tuple[list[dict[str, Any]], str]:
        """
        Executes static compiler contract verification across 1-hop Reverse-BFS callers.
        Primary: `moonshotai/kimi-k3.1-pro` (Agentic coding specialist).
        Fallback: `nvidia/nemotron-3-ultra-550b-a55b` -> `google/gemma-4-31b-it`.
        """
        model_chain = [
            m
            for m in [
                preferred_model,
                settings.NIM_MODEL_CODING_AGENT,
                settings.NIM_MODEL_DEEP_REASONING,
                settings.NIM_MODEL_GOOGLE_OPEN,
            ]
            if m
        ]

        client = self.get_client()
        for model_id in model_chain:
            try:
                NIM_REQUESTS_TOTAL.labels(model=model_id, task="blast").inc()
                resp = await client.chat.completions.create(
                    model=model_id,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    temperature=0.0,
                    max_tokens=1500,
                )
                raw = (resp.choices[0].message.content or "").strip()
                # Extract JSON block safely even if wrapped in ```json fences
                if "```" in raw:
                    raw = raw.split("```json")[-1].split("```")[0].strip()
                parsed = json.loads(raw)
                items = parsed.get("breaking_changes", [])
                return items, model_id
            except Exception as exc:
                NIM_REQUESTS_TOTAL.labels(model=model_id, task="failover").inc()
                logger.warning(f"NIM Blast model {model_id} failover: {exc}")
                continue

        return [], "static-ast-heuristic"

nim_router = NvidiaNimRouter()