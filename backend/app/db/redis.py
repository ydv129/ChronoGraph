"""
Pure Cloud Upstash Redis Client.
Strictly enforces TLS (`rediss://` with two 's's) required by Upstash Cloud.
"""
import hashlib
import json
from typing import Any
from urllib.parse import urlparse
from redis.asyncio import Redis
from app.core.config import settings


def _normalize_upstash_tls_url(raw_url: str) -> str:
    url = raw_url.strip().strip('"').strip("'")
    # Upstash closes connections on non-TLS `redis://` — always upgrade to `rediss://`
    if url.startswith("redis://"):
        url = "rediss://" + url[len("redis://") :]
    elif url.startswith("https://"):
        url = "rediss://" + url[len("https://") :]
    elif url.startswith("http://"):
        url = "rediss://" + url[len("http://") :]

    parsed = urlparse(url)
    # If port (:6379) was omitted (e.g., copied from REST URL), append :6379
    if parsed.hostname and not parsed.port:
        url = url.replace(parsed.hostname, f"{parsed.hostname}:6379", 1)
    return url


class UpstashRedisManager:
    def __init__(self) -> None:
        self.redis: Redis | None = None

    def get_client(self) -> Redis:
        if not self.redis:
            tls_url = _normalize_upstash_tls_url(settings.UPSTASH_REDIS_URL)
            self.redis = Redis.from_url(
                tls_url,
                decode_responses=True,
                socket_timeout=5.0,
                health_check_interval=30,
            )
        return self.redis

    async def get_repo_file_shas(self, repo_id: str) -> dict[str, str]:
        return await self.get_client().hgetall(f"repo:{repo_id}:shas")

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
        raw = await self.get_client().get(f"job:{job_id}:progress")
        return json.loads(raw) if raw else None

    async def cache_graph(self, repo_id: str, graph_data: dict[str, Any]) -> None:
        await self.get_client().setex(f"cache:graph:{repo_id}", 86400, json.dumps(graph_data))

    async def get_cached_graph(self, repo_id: str) -> dict[str, Any] | None:
        raw = await self.get_client().get(f"cache:graph:{repo_id}")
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
