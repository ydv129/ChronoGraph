# ChronoGraph

**Understand how a codebase fits together before you change it.** ChronoGraph analyzes public GitHub repositories and brings their call graph, source, and change impact into one workspace.

Paste a repository URL to explore function dependencies, follow frontend-to-backend routes, ask questions grounded in indexed source, and estimate the blast radius of a proposed change.

> **Current scope:** public GitHub repositories only; analysis is read-only and limited to repositories up to 50 MB. A working backend requires PostgreSQL, Redis, Zilliz Cloud, and an NVIDIA NIM API key. Docker Compose is not configured yet.

## What it does

- Builds an interactive function call graph, including detected frontend-to-backend route links.
- Highlights apparent dead code, dependency cycles, churn hotspots, and ownership warnings.
- Shows indexed source alongside the graph and streams codebase Q&A with source citations.
- Estimates direct and indirect callers, related tests, and possible contract breaks for a proposed change.
- Uses Git SHA deltas to avoid re-embedding unchanged source during syncs.

The parser recognizes Python, JavaScript, TypeScript, Go, Rust, and Java. Results are static-analysis aids, not a substitute for tests or review.

## Quick start

### Prerequisites

- Python 3.11
- Node.js 20.9 or later and npm
- PostgreSQL
- Redis
- Zilliz Cloud credentials and an NVIDIA NIM API key for repository ingestion and AI features

Neon PostgreSQL, Upstash Redis, and NVIDIA NIM are the example cloud providers in `.env.example`. The backend creates its PostgreSQL tables at startup.

### Configure the backend

From the repository root:

```bash
cp .env.example .env
```

Edit `.env` and set valid values for `DATABASE_URL`, `UPSTASH_REDIS_URL`, `ZILLIZ_URI`, `ZILLIZ_TOKEN`, and `NVIDIA_API_KEY`. The example values are placeholders. Keep this file private and never commit real credentials.

For local PostgreSQL and Redis, use connection URLs such as:

```dotenv
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/chronograph
UPSTASH_REDIS_URL=redis://localhost:6379/0
```

The Zilliz and NVIDIA credentials are still needed for the full indexing and AI workflows.

### Start the backend

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

API documentation is available at [http://localhost:8000/api/docs](http://localhost:8000/api/docs).

### Start the frontend

In another terminal:

```bash
cd frontend
npm ci
```

Set the frontend API URL in `frontend/.env.local`:

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

Then run:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), enter a public GitHub repository URL, and start an analysis. The frontend appends `/api/v1` to `NEXT_PUBLIC_API_BASE_URL`.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection used for repository metadata, graphs, and indexed source |
| `UPSTASH_REDIS_URL` | Redis connection for ingestion locks, progress events, quotas, and graph caching |
| `ZILLIZ_URI`, `ZILLIZ_TOKEN` | Zilliz Cloud vector search and chunk storage |
| `NVIDIA_API_KEY`, `NVIDIA_BASE_URL` | NVIDIA NIM model and embedding requests |
| `NIM_MODEL_*` | Optional model IDs for chat, embeddings, and reranking; defaults are in `.env.example` |
| `MAX_REPO_SIZE_KB` | Maximum repository size; defaults to 50 MB |
| `MAX_FILE_SIZE_BYTES` | Maximum source-file size included in parsing; defaults to 250 KB |
| `AST_TIMEOUT_MICROS` | Defined in configuration (500,000 µs by default); not currently enforced by the parser |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend-visible base URL for the backend API |

`OPS_SECRET_PATH`, `OPS_ADMIN_USER`, and `OPS_ADMIN_PASSWORD` are also present in `.env.example` for the Nginx/Grafana operations setup. Rotate the example credentials before using that setup. Do not expose service credentials through `NEXT_PUBLIC_*` variables.

## API overview

The versioned API is under `/api/v1`. Interactive OpenAPI docs are served at `/api/docs`.

| Endpoint | Purpose |
| --- | --- |
| `POST /repos/ingest` | Queue analysis of a public GitHub repository |
| `GET /jobs/{job_id}/events` | Stream ingestion progress |
| `GET /repos/{repo_id}/graph` | Fetch the call graph |
| `GET /repos/{repo_id}/file-content?file_path=...` | Fetch indexed source |
| `POST /repos/{repo_id}/chat` | Stream a question answered from indexed code |
| `POST /repos/{repo_id}/blast-radius` | Analyze the impact of a proposed change |
| `POST /repos/{repo_id}/sync` | Sync repository changes |

For request and response schemas, use the interactive docs rather than relying on this summary.

## Development checks

Backend tests:

```bash
cd backend
python -m pytest -v
```

Frontend checks:

```bash
cd frontend
npm run typecheck
npm run build
```

## Data handling and security

- The analyzer accepts canonical HTTPS URLs for public `github.com` repositories; private repositories and GitHub credentials are not supported.
- Repository analysis does not write to GitHub. Source files are cloned into a temporary sandbox for analysis, subject to repository and file size limits.
- Indexed source and graph data are stored in the configured PostgreSQL database; code chunks are sent to the configured Zilliz service, and prompts/embeddings are sent to NVIDIA NIM for AI features. Use repositories and provider accounts appropriate for that data flow.
- Do not commit `.env` files or put backend credentials in frontend configuration.

## Project layout

```text
backend/   FastAPI API, ingestion pipeline, graph/RAG engines, and tests
frontend/  Next.js repository intake and analysis workspace
infra/     Nginx and Prometheus/Grafana configuration
```

`docker-compose.yml` is currently a placeholder, not a supported one-command deployment.
