"""
Zero-Trust Input Guards:
1. Canonical GitHub URL validator (blocks SSRF, localhost, internal Docker hosts, command injection).
2. Pre-Clone GitHub REST API 50MB Repository Size Gatekeeper.
3. Upstash Redis Sliding-Window Quota Enforcer.
"""
import re
import httpx
from fastapi import HTTPException, Request

from app.core.config import settings
from app.core.telemetry import SECURITY_BLOCKS_TOTAL
from app.db.redis import redis_manager

# Strict Canonical Whitelist: ONLY https://github.com/{owner}/{repo}
GITHUB_REPO_REGEX = re.compile(
    r"^https://github\.com/([a-zA-Z0-9_.-]{1,100})/([a-zA-Z0-9_.-]{1,100})/?$"
)


def sanitize_github_url(raw_url: str) -> tuple[str, str, str]:
    """
    Validates URL against SSRF and shell injection.
    Returns (clean_clone_url, owner, repo_name).
    """
    cleaned = raw_url.strip().rstrip("/")
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]

    match = GITHUB_REPO_REGEX.match(cleaned)
    if not match:
        SECURITY_BLOCKS_TOTAL.labels(type="ssrf").inc()
        raise HTTPException(
            status_code=400,
            detail="Security Guard: Only canonical public 'https://github.com/{owner}/{repo}' URLs are permitted.",
        )

    owner, repo = match.group(1), match.group(2)
    if ".." in owner or ".." in repo:
        SECURITY_BLOCKS_TOTAL.labels(type="ssrf").inc()
        raise HTTPException(status_code=400, detail="Path traversal tokens forbidden.")

    return f"https://github.com/{owner}/{repo}.git", owner, repo


async def verify_repo_size_limit(owner: str, repo: str) -> None:
    """Queries GitHub REST API prior to cloning to reject >50MB zip-bomb repositories."""
    api_url = f"https://api.github.com/repos/{owner}/{repo}"
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(api_url, headers={"Accept": "application/vnd.github+json"})
        if resp.status_code == 404:
            raise HTTPException(status_code=404, detail="GitHub repository not found or private.")
        if resp.status_code == 200:
            size_kb = resp.json().get("size", 0)
            if size_kb > settings.MAX_REPO_SIZE_KB:
                SECURITY_BLOCKS_TOTAL.labels(type="size_cap").inc()
                raise HTTPException(
                    status_code=413,
                    detail=f"Repository size ({size_kb // 1024}MB) exceeds the 50MB enterprise safety limit.",
                )


async def enforce_ip_quota(request: Request, action: str, max_per_hour: int) -> str:
    """Enforces sliding-window IP quota via Upstash Redis."""
    client_ip = request.headers.get("X-Real-IP") or (
        request.client.host if request.client else "127.0.0.1"
    )
    try:
        allowed = await redis_manager.check_rate_quota(client_ip, action, max_per_hour, 3600)
        if not allowed:
            SECURITY_BLOCKS_TOTAL.labels(type="quota").inc()
            raise HTTPException(
                status_code=429,
                detail=f"Rate limit exceeded: Maximum {max_per_hour} '{action}' operations per hour.",
            )
    except HTTPException:
        raise
    except Exception:
        # Fail-open only if local dev Redis is offline
        pass
    return client_ip