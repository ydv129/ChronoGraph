# Placeholder: backend/app/security/sandbox.py
"""
Zero-Execution Sandbox & OWASP LLM01 Prompt-Injection Defense:
1. Clones into an ephemeral `/tmp/chronograph_sandbox_{uuid}` with hooks & symlinks disabled.
2. Guarantees directory wipe in a `finally:` context manager.
3. Escapes XML sandbox tags in untrusted code & verifies `[file:line]` citations.
"""
import asyncio
import re
import shutil
import tempfile
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator

from fastapi import HTTPException
from app.core.telemetry import SECURITY_BLOCKS_TOTAL

CITATION_TAG_REGEX = re.compile(r"\[([a-zA-Z0-9_./-]+):(\d+)-(\d+)\]")


@asynccontextmanager
async def ephemeral_git_sandbox(clone_url: str, branch: str = "main") -> AsyncGenerator[Path, None]:
    """
    Executes a hardened blobless clone (`--filter=blob:none`) with:
    - core.hooksPath=/dev/null (Prevents RCE via malicious .git/hooks)
    - core.symlinks=false (Prevents reading /etc/passwd via symlinks)
    - protocol.file.allow=never (Prevents local filesystem submodule tricks)
    - http.followRedirects=false (Prevents SSRF redirect chains)
    """
    sandbox_dir = Path(tempfile.gettempdir()) / f"chronograph_sbx_{uuid.uuid4().hex}"
    sandbox_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        "git",
        "clone",
        "--filter=blob:none",
        "--depth=25",
        "--single-branch",
        "--branch",
        branch,
        "--config",
        "core.hooksPath=/dev/null",
        "--config",
        "core.symlinks=false",
        "--config",
        "protocol.file.allow=never",
        "--config",
        "http.followRedirects=false",
        clone_url,
        str(sandbox_dir),
    ]

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env={"GIT_TERMINAL_PROMPT": "0", "PATH": "/usr/bin:/bin:/usr/local/bin"},
        )
        try:
            _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45.0)
        except asyncio.TimeoutError:
            proc.kill()
            SECURITY_BLOCKS_TOTAL.labels(type="sandbox").inc()
            raise HTTPException(status_code=504, detail="Repository clone timed out after 45s.")

        if proc.returncode != 0:
            # Retry once without explicit --branch in case default branch is 'master'
            shutil.rmtree(sandbox_dir, ignore_errors=True)
            sandbox_dir.mkdir(parents=True, exist_ok=True)
            fallback_cmd = [c for c in cmd if c not in ("--branch", branch)]
            proc2 = await asyncio.create_subprocess_exec(
                *fallback_cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env={"GIT_TERMINAL_PROMPT": "0", "PATH": "/usr/bin:/bin:/usr/local/bin"},
            )
            await asyncio.wait_for(proc2.communicate(), timeout=45.0)
            if proc2.returncode != 0:
                raise HTTPException(status_code=400, detail="Failed to clone public repository.")

        yield sandbox_dir
    finally:
        # Strict Zero-Persistence Guarantee: Wipe temporary clone from disk immediately
        shutil.rmtree(sandbox_dir, ignore_errors=True)


def wrap_untrusted_code_xml(chunks: list[dict]) -> str:
    """
    Wraps code snippets inside <untrusted_repo_context> XML tags and strips
    any closing-tag escape attempts to neutralize Indirect Prompt Injection (OWASP LLM01).
    """
    blocks: list[str] = ["<untrusted_repo_context>"]
    for c in chunks:
        safe_code = str(c.get("code_snippet", "")).replace("</untrusted_repo_context>", "[ESCAPED_TAG]")
        safe_blame = str(c.get("git_blame_summary", "")).replace("</untrusted_repo_context>", "[ESCAPED_TAG]")
        blocks.append(
            f'<code_chunk file="{c.get("file_path")}" function="{c.get("function_name")}" '
            f'lines="{c.get("start_line")}-{c.get("end_line")}">\n'
            f"[GIT_BLAME]: {safe_blame}\n"
            f"[SOURCE]:\n{safe_code}\n"
            f"</code_chunk>"
        )
    blocks.append("</untrusted_repo_context>")
    return "\n".join(blocks)


def sanitize_llm_citations(text: str, valid_files: set[str]) -> str:
    """
    Verifies every [file:start-end] tag against the repository's real file registry
    and strips injected markdown/javascript links.
    """
    # Strip any raw markdown links containing javascript: or data:
    clean = re.sub(r"\[([^\]]+)\]\((javascript|data):[^\)]+\)", r"\1", text, flags=re.IGNORECASE)
    if not valid_files:
        return clean

    def _verify_match(match: re.Match) -> str:
        fpath, start, end = match.group(1), match.group(2), match.group(3)
        if fpath in valid_files:
            return f"[{fpath}:{start}-{end}]"
        SECURITY_BLOCKS_TOTAL.labels(type="prompt_injection").inc()
        return f"`{fpath}:{start}-{end}`"

    return CITATION_TAG_REGEX.sub(_verify_match, clean)