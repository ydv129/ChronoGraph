"""
Innovations #2, #3 & #6:
1. Merkle / Git-Blob SHA-1 Delta Diffing (<500ms incremental commit updates).
2. Temporal Line-Bounded Git Blame (`git log -L start,end:file -n 3`).
3. Zero-Cost Bus-Factor (`Unique Authors == 1`) & Churn Hotspot (`Commits >= 3`) Detector.
"""
from pathlib import Path
from git import Repo

from app.core.config import settings
from app.core.schemas import GitBlameCommitDTO
from app.core.telemetry import DELTA_SKIPPED_FILES_TOTAL

SUPPORTED_EXTENSIONS = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java"}
IGNORED_DIRS = {
    ".git",
    "node_modules",
    "venv",
    ".venv",
    "dist",
    "build",
    ".next",
    "__pycache__",
    "vendor",
}


def compute_delta_files(
    repo_dir: Path, cached_shas: dict[str, str]
) -> tuple[str, dict[str, str], list[str], list[str]]:
    """
    Walks the Git HEAD commit tree to extract deterministic Git blob SHA-1 hashes.
    Compares against Upstash Redis `cached_shas` to identify ONLY modified/added files.
    Returns: (head_commit_sha, current_sha_map, changed_files, skipped_files).
    """
    git_repo = Repo(str(repo_dir))
    head_commit_sha = git_repo.head.commit.hexsha

    current_sha_map: dict[str, str] = {}
    changed_files: list[str] = []
    skipped_files: list[str] = []

    for blob in git_repo.head.commit.tree.traverse():
        if blob.type != "blob":
            continue
        rel_path = str(blob.path)
        parts = set(Path(rel_path).parts)
        if parts & IGNORED_DIRS:
            continue
        ext = Path(rel_path).suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            continue
        if blob.size > settings.MAX_FILE_SIZE_BYTES:
            continue

        blob_sha = blob.hexsha
        current_sha_map[rel_path] = blob_sha

        if cached_shas.get(rel_path) == blob_sha:
            skipped_files.append(rel_path)
        else:
            changed_files.append(rel_path)

    if skipped_files:
        DELTA_SKIPPED_FILES_TOTAL.inc(len(skipped_files))

    return head_commit_sha, current_sha_map, changed_files, skipped_files


def extract_function_temporal_blame(
    repo_dir: Path, rel_file_path: str, start_line: int, end_line: int
) -> tuple[list[GitBlameCommitDTO], str, str | None, bool]:
    """
    Runs line-bounded Git history (`git log -L start,end:file -n 3 --no-patch`)
    to extract the exact 3 commits that modified this function.
    Also computes:
    - `bus_factor_warning`: Warn if 100% of commits on this function belong to 1 author.
    - `is_hotspot`: True if function has >= 3 recent commits in the shallow window.
    """
    commits: list[GitBlameCommitDTO] = []
    authors: set[str] = set()

    try:
        git_repo = Repo(str(repo_dir))
        raw_log = git_repo.git.log(
            f"-L{max(1, start_line)},{max(start_line, end_line)}:{rel_file_path}",
            "-n",
            "3",
            "--no-patch",
            "--pretty=format:%h|%an|%aI|%s",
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
        # Fallback to file-level log if -L line range is brand new
        try:
            git_repo = Repo(str(repo_dir))
            for c in list(git_repo.iter_commits(paths=rel_file_path, max_count=3)):
                author_name = c.author.name or "unknown"
                authors.add(author_name)
                commits.append(
                    GitBlameCommitDTO(
                        commit_sha=c.hexsha[:7],
                        author=author_name,
                        date_iso=c.committed_datetime.isoformat(),
                        summary=(c.summary or "")[:160],
                    )
                )
        except Exception:
            pass

    blame_summary_str = " | ".join(
        f"[{c.commit_sha} by {c.author} on {c.date_iso[:10]}]: {c.summary}" for c in commits
    ) or "Initial commit"

    bus_factor_warning = None
    if len(authors) == 1 and commits:
        sole_author = next(iter(authors))
        bus_factor_warning = f"Bus-Factor 1: 100% authored by @{sole_author}"

    is_hotspot = len(commits) >= 3
    return commits, blame_summary_str[:2000], bus_factor_warning, is_hotspot