import uuid
from datetime import datetime
from typing import AsyncGenerator
from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.pool import NullPool
from app.core.config import settings


def _normalize_asyncpg_url(raw_url: str) -> str:
    url = make_url(raw_url.strip())
    query = dict(url.query)
    if query.pop("sslmode", None) == "require" and "ssl" not in query:
        query["ssl"] = "require"
    query.pop("channel_binding", None)
    query["prepared_statement_cache_size"] = "0"
    return url.set(
        drivername="postgresql+asyncpg", query=query
    ).render_as_string(hide_password=False)


def _new_prepared_statement_name() -> str:
    return f"__chronograph_{uuid.uuid4().hex}__"


# Neon's transaction pooler can reuse server connections across client
# connections, so prepared statement names must not collide across clients.
engine = create_async_engine(
    _normalize_asyncpg_url(settings.DATABASE_URL),
    poolclass=NullPool,
    connect_args={
        "statement_cache_size": 0,
        "prepared_statement_name_func": _new_prepared_statement_name,
    },
    echo=False,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


class Repository(Base):
    __tablename__ = "repositories"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_url: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    latest_commit_sha: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="INDEXING")
    parse_duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    dead_code_count: Mapped[int] = mapped_column(Integer, default=0)
    cycle_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CallGraph(Base):
    __tablename__ = "call_graphs"
    repo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="CASCADE"), primary_key=True)
    nodes: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    edges: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class FileRegistry(Base):
    __tablename__ = "file_registry"
    __table_args__ = (
        UniqueConstraint("repo_id", "file_path", name="uq_repo_filepath"),
        Index("ix_file_repo_path", "repo_id", "file_path"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    repo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False)
    file_path: Mapped[str] = mapped_column(Text, nullable=False)
    git_blob_sha: Mapped[str] = mapped_column(String(64), nullable=False)
    raw_content: Mapped[str] = mapped_column(Text, nullable=False)


class SecurityAuditLog(Base):
    __tablename__ = "security_audit_logs"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    client_ip_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


async def init_neon_db() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
