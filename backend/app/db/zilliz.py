import hashlib
import re
from collections import Counter
from typing import Any
from pymilvus import AnnSearchRequest, DataType, MilvusClient, RRFRanker
from app.core.config import settings

COLLECTION_NAME = "chronograph_code_chunks_v1"
DENSE_DIM = 1024

class ZillizHybridStore:
    def __init__(self) -> None:
        self.client: MilvusClient | None = None

    def connect(self) -> None:
        if not self.client and settings.ZILLIZ_URI and settings.ZILLIZ_TOKEN:
            self.client = MilvusClient(
                uri=settings.ZILLIZ_URI,
                token=settings.ZILLIZ_TOKEN,
                timeout=8.0,
            )
            self.ensure_collection()

    def ensure_collection(self) -> None:
        if not self.client or self.client.has_collection(COLLECTION_NAME):
            return
        schema = MilvusClient.create_schema(auto_id=False, enable_dynamic_field=False)
        schema.add_field("chunk_id", DataType.VARCHAR, max_length=64, is_primary=True)
        schema.add_field("repo_id", DataType.VARCHAR, max_length=36, is_partition_key=True)
        schema.add_field("file_path", DataType.VARCHAR, max_length=512)
        schema.add_field("function_name", DataType.VARCHAR, max_length=256)
        schema.add_field("start_line", DataType.INT32)
        schema.add_field("end_line", DataType.INT32)
        schema.add_field("code_snippet", DataType.VARCHAR, max_length=8192)
        schema.add_field("git_blame_summary", DataType.VARCHAR, max_length=2048)
        schema.add_field("dense_vector", DataType.FLOAT_VECTOR, dim=DENSE_DIM)
        schema.add_field("sparse_vector", DataType.SPARSE_FLOAT_VECTOR)
        idx = self.client.prepare_index_params()
        idx.add_index(field_name="dense_vector", index_type="AUTOINDEX", metric_type="COSINE")
        idx.add_index(field_name="sparse_vector", index_type="SPARSE_INVERTED_INDEX", metric_type="IP")
        self.client.create_collection(collection_name=COLLECTION_NAME, schema=schema, index_params=idx)

    @staticmethod
    def compute_sparse_bm25_vector(text: str) -> dict[int, float]:
        tokens = re.findall(r"[a-zA-Z_][a-zA-Z0-9_]{1,60}", text.lower())
        if not tokens:
            return {1: 0.1}
        counts = Counter(tokens)
        return {
            int(hashlib.md5(t.encode("utf-8"), usedforsecurity=False).hexdigest()[:7], 16) % 2_000_000: round(1.0 + (f * 0.5), 4)
            for t, f in counts.items()
        }

    def upsert_chunks(self, chunks: list[dict[str, Any]]) -> None:
        self.connect()
        if self.client and chunks:
            for i in range(0, len(chunks), 100):
                self.client.upsert(collection_name=COLLECTION_NAME, data=chunks[i : i + 100])

    def delete_modified_file_chunks(self, repo_id: str, file_paths: list[str]) -> None:
        self.connect()
        if self.client and file_paths:
            escaped = ", ".join(f'"{p}"' for p in file_paths)
            self.client.delete(collection_name=COLLECTION_NAME, filter=f'repo_id == "{repo_id}" and file_path in [{escaped}]')

    def hybrid_rrf_search(self, repo_id: str, dense_query_vec: list[float], query_text: str, top_k: int = 12) -> list[dict[str, Any]]:
        self.connect()
        if not self.client:
            return []
        sparse_vec = self.compute_sparse_bm25_vector(query_text)
        expr = f'repo_id == "{repo_id}"'
        d_req = AnnSearchRequest(data=[dense_query_vec], anns_field="dense_vector", param={"metric_type": "COSINE"}, limit=top_k, expr=expr)
        s_req = AnnSearchRequest(data=[sparse_vec], anns_field="sparse_vector", param={"metric_type": "IP"}, limit=top_k, expr=expr)
        res = self.client.hybrid_search(
            collection_name=COLLECTION_NAME, reqs=[d_req, s_req], ranker=RRFRanker(k=60), limit=top_k,
            output_fields=["file_path", "function_name", "start_line", "end_line", "code_snippet", "git_blame_summary"],
            timeout=8.0,
        )
        return [hit["entity"] for hit in res[0]] if res else []

zilliz_store = ZillizHybridStore()
