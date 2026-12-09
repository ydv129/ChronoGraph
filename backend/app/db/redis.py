import hashlib
import json
from typing import Any
from redis.asyncio import Redis
from app.core.config import settings


class UpstashRedisManager:
    def __init__(self) -> None:
        self.redis: Redis | None = None

    def get_client(self) -> Redis:
        if not self.redis:
            self.redis = Redis.from_url(
                settings.UPSTASH_REDIS_URL,
                decode_responses=True,
                socket_timeout=3.0,
            )
        return self.redis

    async def get_repo_file_shas(self, repo_id: str) -> dict[str, str]:
        r = self.get_client()
        return await r.hgetall(f"repo:{repo_id}:shas")

    async def set_repo_file_shas(self, repo_id: str, sha_map: dict[str, str]) -> None:
        if not sha_map:
            return
        r = self.get_client()
        key = f"repo:{repo_id}:shas"
        await r.hset(key, mapping=sha_map)
        await r.expire(key, 604800)

    async def acquire_repo_lock(self, repo_url: str, ttl_seconds: int = 120) -> bool:
        r = self.get_client()
        url_hash = hashlib.sha256(repo_url.encode()).hexdigest()[:16]
        locked = await r.set(f"lock:ingest:{url_hash}", "1", nx=True, ex=ttl_seconds)
        return bool(locked)

    async def release_repo_lock(self, repo_url: str) -> None:
        r = self.get_client()
        url_hash = hashlib.sha256(repo_url.encode()).hexdigest()[:16]
        await r.delete(f"lock:ingest:{url_hash}")

    async def update_job_progress(
        self, job_id: str, step: str, percent: int, detail: str = "", repo_id: str = ""
    ) -> None:
        r = self.get_client()
        payload = json.dumps(
            {"job_id": job_id, "step": step, "percent": percent, "detail": detail, "repo_id": repo_id}
        )
        await r.setex(f"job:{job_id}:progress", 3600, payload)

    async def get_job_progress(self, job_id: str) -> dict[str, Any] | None:
        r = self.get_client()
        raw = await r.get(f"job:{job_id}:progress")
        return json.loads(raw) if raw else None

    async def cache_graph(self, repo_id: str, graph_data: dict[str, Any]) -> None:
        r = self.get_client()
        await r.setex(f"cache:graph:{repo_id}", 86400, json.dumps(graph_data))

    async def get_cached_graph(self, repo_id: str) -> dict[str, Any] | None:
        r = self.get_client()
        raw = await r.get(f"cache:graph:{repo_id}")
        return json.loads(raw) if raw else None

    async def check_rate_quota(
        self, client_ip: str, action: str, max_requests: int, window_seconds: int = 3600
    ) -> bool:
        r = self.get_client()
        ip_hash = hashlib.sha256(client_ip.encode()).hexdigest()[:16]
        key = f"quota:{action}:{ip_hash}"
        current = await r.incr(key)
        if current == 1:
            await r.expire(key, window_seconds)
        return current <= max_requests


redis_manager = UpstashRedisManager()
