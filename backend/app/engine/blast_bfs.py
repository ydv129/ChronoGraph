"""
Innovations #4 & #7:
1. Reverse Breadth-First Search (Reverse BFS) walking BACKWARD up incoming Call-Graph edges
   with cycle immunity (`visited` set) to classify:
   - 🔴 1-Hop Direct Callers
   - 🟠 2-Hop Indirect Upstream API/UI Routes
   - 🟢 Unit Test Coverage Nodes
2. Static Compiler Contract Verification via `moonshotai/kimi-k3.1-pro` (Zero Code Execution).
3. 1-Click GitHub Pull Request Review Markdown Table Generator.
"""
from collections import defaultdict, deque
from typing import Any

from app.core.schemas import BlastRadiusResponse, BreakingChangeItem
from app.engine.nim_router import nim_router
from app.security.sandbox import wrap_untrusted_code_xml

BLAST_CONTRACT_SYSTEM_PROMPT = """You are a Static Compiler Contract Verifier.
Compare the developer's modified target function inside <target_function_diff> against its direct 1-hop upstream callers inside <upstream_callers>.
Detect breaking contract changes (missing required arguments, altered parameter order, incompatible return types, or removed dictionary keys).
Return strictly valid JSON matching this schema:
{"breaking_changes": [{"caller_file": "str", "caller_function": "str", "line": 10, "severity": "CRITICAL", "reason": "str", "suggested_fix": "str"}]}"""


def run_reverse_bfs_traversal(
    target_node_id: str,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> tuple[list[str], list[str], list[str]]:
    """
    Reverses all directed call edges (`Caller -> Callee` becomes `Callee -> Incoming Callers`)
    and runs a cycle-safe Breadth-First Search up to 3 hops.
    Returns: (direct_1hop_callers, indirect_2hop_routes, covering_test_nodes).
    """
    reverse_adj: dict[str, list[str]] = defaultdict(list)
    for edge in edges:
        src = edge.get("source", "")
        tgt = edge.get("target", "")
        if src and tgt and src != tgt:
            reverse_adj[tgt].append(src)

    node_map = {n["id"]: n for n in nodes}
    visited: set[str] = {target_node_id}
    queue: deque[tuple[str, int]] = deque([(target_node_id, 0)])

    direct_1hop: list[str] = []
    indirect_2hop: list[str] = []
    test_nodes: list[str] = []

    while queue:
        curr_id, hop = queue.popleft()
        if hop >= 3:
            continue

        for upstream_caller_id in reverse_adj.get(curr_id, []):
            if upstream_caller_id in visited:
                continue
            visited.add(upstream_caller_id)
            next_hop = hop + 1

            caller_meta = node_map.get(upstream_caller_id, {})
            fpath = caller_meta.get("file_path", "").lower()
            label = caller_meta.get("label", "").lower()

            is_test = "test" in fpath or label.startswith("test_")
            if is_test:
                test_nodes.append(upstream_caller_id)
            elif next_hop == 1:
                direct_1hop.append(upstream_caller_id)
            else:
                indirect_2hop.append(upstream_caller_id)

            queue.append((upstream_caller_id, next_hop))

    return direct_1hop, indirect_2hop, test_nodes


def format_github_pr_markdown(
    target_node_id: str,
    direct_1hop: list[str],
    indirect_2hop: list[str],
    test_nodes: list[str],
    breaking_changes: list[BreakingChangeItem],
) -> str:
    """Formats a ready-to-paste GitHub Pull Request Impact Review Markdown report."""
    status_badge = "🚨 **BREAKING CHANGES DETECTED**" if breaking_changes else "✅ **SAFE TO MERGE**"
    test_badge = (
        f"🟢 Covered by {len(test_nodes)} test(s)"
        if test_nodes
        else "⚠️ **ZERO UNIT TEST COVERAGE**"
    )

    lines = [
        f"### ⏱️🕸️ ChronoGraph Pre-Merge Blast-Radius Report",
        f"**Target Function:** `{target_node_id}` | **Status:** {status_badge} | **Test Coverage:** {test_badge}",
        "",
        "| Impact Zone | Count | Affected Functions / Routes |",
        "| :--- | :---: | :--- |",
        f"| 🔴 **1-Hop Direct Callers** | `{len(direct_1hop)}` | {', '.join(f'`{n}`' for n in direct_1hop) or 'None'} |",
        f"| 🟠 **2-Hop Upstream Routes/UI** | `{len(indirect_2hop)}` | {', '.join(f'`{n}`' for n in indirect_2hop) or 'None'} |",
        f"| 🟢 **Verifying Unit Tests** | `{len(test_nodes)}` | {', '.join(f'`{n}`' for n in test_nodes) or '⚠️ Untested Path'} |",
    ]

    if breaking_changes:
        lines.extend(
            [
                "",
                "#### 🚨 Static Contract Violations Found:",
                "| Caller File | Function | Line | Severity | Breaking Reason & Suggested Fix |",
                "| :--- | :--- | :---: | :---: | :--- |",
            ]
        )
        for bc in breaking_changes:
            lines.append(
                f"| `{bc.caller_file}` | `{bc.caller_function}` | `L{bc.line}` | **{bc.severity}** | {bc.reason} *(Fix: `{bc.suggested_fix}`)* |"
            )

    return "\n".join(lines)


async def simulate_static_blast_radius(
    target_node_id: str,
    modified_code: str,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    caller_code_chunks: list[dict[str, Any]],
    preferred_model: str | None = None,
) -> BlastRadiusResponse:
    direct_1hop, indirect_2hop, test_nodes = run_reverse_bfs_traversal(
        target_node_id, nodes, edges
    )

    breaking_items: list[BreakingChangeItem] = []
    model_used = "reverse-bfs-deterministic"

    if direct_1hop and caller_code_chunks:
        xml_callers = wrap_untrusted_code_xml(caller_code_chunks)
        safe_diff = modified_code.replace("</target_function_diff>", "")
        user_prompt = (
            f"<target_function_diff node=\"{target_node_id}\">\n{safe_diff}\n</target_function_diff>\n\n"
            f"<upstream_callers>\n{xml_callers}\n</upstream_callers>"
        )
        raw_items, model_used = await nim_router.analyze_blast_contract_json(
            system_prompt=BLAST_CONTRACT_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            preferred_model=preferred_model,
        )
        for item in raw_items:
            try:
                breaking_items.append(
                    BreakingChangeItem(
                        caller_file=str(item.get("caller_file", "unknown")),
                        caller_function=str(item.get("caller_function", "unknown")),
                        line=int(item.get("line", 1)),
                        severity="CRITICAL" if item.get("severity") == "CRITICAL" else "WARNING",
                        reason=str(item.get("reason", "Signature mismatch")),
                        suggested_fix=str(item.get("suggested_fix", "Update caller arguments")),
                    )
                )
            except Exception:
                continue

    pr_md = format_github_pr_markdown(
        target_node_id=target_node_id,
        direct_1hop=direct_1hop,
        indirect_2hop=indirect_2hop,
        test_nodes=test_nodes,
        breaking_changes=breaking_items,
    )

    return BlastRadiusResponse(
        target_node_id=target_node_id,
        direct_1hop_callers=direct_1hop,
        indirect_2hop_routes=indirect_2hop,
        covering_test_nodes=test_nodes,
        has_test_coverage=len(test_nodes) > 0,
        breaking_changes=breaking_items,
        pr_markdown_report=pr_md,
        model_used=model_used,
    )