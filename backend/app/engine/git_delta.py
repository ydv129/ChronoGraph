import hashlib
from pathlib import Path
from git import Repo
from fastapi import HTTPException

from app.core.config import settings
from app.core.schemas import GitBlameCommitDTO
from app.core.telemetry import DELTA_SKIPPED_FILES_TOTAL

SUPPORTED_EXTENSIONS = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java"}
IGNORED_DIRS = {
    ".git", "node_modules", "venv", ".venv", "dist", "build", ".next", "__pycache__", "vendor",
}


def compute_delta_files(
    repo_dir: Path, cached_shas: dict[str, str]
) -> tuple[str, dict[str, str], list[str], list[str]]:
    """
    Uses `git rev-parse HEAD` (immune to GitPython packed-refs shallow clone bugs)
    and walks the cloned sandbox directory directly to compute deterministic SHA-1 hashes.
    """
    git_repo = Repo(str(repo_dir))
    try:
        head_commit_sha = git_repo.git.rev_parse("HEAD").strip()
    except Exception:
        head_commit_sha = "HEAD"

    current_sha_map: dict[str, str] = {}
    changed_files: list[str] = []
    skipped_files: list[str] = []

    for file_path in repo_dir.rglob("*"):
        if not file_path.is_file():
            continue
        rel_path = str(file_path.relative_to(repo_dir))
        if set(Path(rel_path).parts) & IGNORED_DIRS:
            continue
        if file_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
            continue
        size = file_path.stat().st_size
        if size == 0 or size > settings.MAX_FILE_SIZE_BYTES:
            continue

        raw_bytes = file_path.read_bytes()
        blob_sha = hashlib.sha1(raw_bytes, usedforsecurity=False).hexdigest()
        current_sha_map[rel_path] = blob_sha

        if cached_shas.get(rel_path) == blob_sha:
            skipped_files.append(rel_path)
        else:
            changed_files.append(rel_path)

    if not current_sha_map:
        raise HTTPException(
            status_code=400,
            detail="No supported source files (.py, .ts, .tsx, .js, .go, .rs, .java) found in repository.",
        )

    if skipped_files:
        DELTA_SKIPPED_FILES_TOTAL.inc(len(skipped_files))

    return head_commit_sha, current_sha_map, changed_files, skipped_files


def extract_function_temporal_blame(
    repo_dir: Path, rel_file_path: str, start_line: int, end_line: int
) -> tuple[list[GitBlameCommitDTO], str, str | None, bool]:
    commits: list[GitBlameCommitDTO] = []
    authors: set[str] = set()

    try:
        git_repo = Repo(str(repo_dir))
        raw_log = git_repo.git.log(
            f"-L{max(1, start_line)},{max(start_line, end_line)}:{rel_file_path}",
            "-n", "3", "--no-patch", "--pretty=format:%h|%an|%aI|%s",
        )
        for line in raw_log.splitlines():
            if "|" not in line:
                continue
            parts = line.split("|", 3)
            if len(parts) == 4:
                sha, author, date_iso, summary = parts
                authors.add(author.strip())
                commits.append(
                    GitBlameCommitDTO(
                        commit_sha=sha.strip(),
                        author=author.strip(),
                        date_iso=date_iso.strip(),
                        summary=summary.strip()[:160],
                    )
                )
    except Exception:
        try:
            git_repo = Repo(str(repo_dir))
            raw_file_log = git_repo.git.log(
                "-n", "3", "--pretty=format:%h|%an|%aI|%s", "--", rel_file_path
            )
            for line in raw_file_log.splitlines():
                if "|" not in line:
                    continue
                parts = line.split("|", 3)
                if len(parts) == 4:
                    sha, author, date_iso, summary = parts
                    authors.add(author.strip())
                    commits.append(
                        GitBlameCommitDTO(
                            commit_sha=sha.strip(),
                            author=author.strip(),
                            date_iso=date_iso.strip(),
                            summary=summary.strip()[:160],
                        )
                    )
        except Exception:
            pass

    blame_summary_str = " | ".join(
        f"[{c.commit_sha} by {c.author} on {c.date_iso[:10]}]: {c.summary}" for c in commits
    ) or "Git history unavailable"

    bus_factor_warning = None
    if len(authors) == 1 and commits:
        sole_author = next(iter(authors))
        bus_factor_warning = f"Bus-Factor 1: 100% authored by @{sole_author}"

    is_hotspot = len(commits) >= 3
    return commits, blame_summary_str[:2000], bus_factor_warning, is_hotspot
