# Deployment Guide

> **Status:** Templates are ready in-repo; no public live deployment URL exists yet.

## Hosting Sizing Based on Measured Memory

In Phase 9 we measured **`661.7 MB` Peak RSS** for FastAPI + `spacy` (`en_core_web_sm`) + CPU-only PyTorch + `all-MiniLM-L6-v2` + the 156-skill dataset.

| Service | Host Recommendation | Checked Free-Tier Limits | Fit |
| :--- | :--- | :--- | :--- |
| React Client (`client/`) | **Vercel** | Static SPA + `/api` rewrite (`client/vercel.json`) | Ideal; keeps `sg_refresh` cookie first-party |
| Express API (`server/`) | **Render Web Service** (`render.yaml`) | **512 MB RAM**, ~0.1 CPU, sleeps after 15 min idle (~30–60s cold start) | Good fit (lightweight Node.js API) |
| Database | **MongoDB Atlas** | Shared free cluster with least-privilege DB user | Good fit; restrict network access & user role |
| AI Service (`ai-service/`) | **Hugging Face Spaces (Docker, CPU Basic)** or paid 1–2 GB container | HF CPU Basic: **16 GB RAM, 2 vCPUs** (sleeps after inactivity) | Required headroom (**Render 512 MB free tier will OOM at 661.7 MB**) |

## Step-by-Step Deployment

### 1. MongoDB Atlas
1. Create a cluster and a dedicated least-privilege user (`readWrite` on the `skillgraph` database only).
2. Save the connection URI for Express (`MONGODB_URI`).
3. Run the idempotent catalog seed once from your workstation:
   ```powershell
   $env:MONGODB_URI="<atlas-uri>"
   cd server
   npm run seed
   ```
4. Optionally seed a synthetic demo account (zero hardcoded secrets):
   ```powershell
   $env:DEMO_USER_EMAIL="demo@example.com"
   $env:DEMO_USER_PASSWORD="<strong-random-password>"
   npx tsx src/scripts/seedDemo.ts
   ```

### 2. FastAPI AI Service (Docker, >=1–2 GB RAM)
- Build with [`ai-service/Dockerfile`](../ai-service/Dockerfile) (CPU-only PyTorch + build-time model pre-download of `en_core_web_sm` and `all-MiniLM-L6-v2` into `/opt/huggingface`; the cache remains readable by non-root `appuser`).
- The root [`.dockerignore`](../.dockerignore) excludes local virtual environments, `node_modules`, and evaluation assets from the AI build context while retaining the complete `data/` inference dataset. `server/.dockerignore` keeps the API image context limited to runtime inputs.
- Set environment variables: `AI_ENV=production`, `INTERNAL_SERVICE_KEY=<long-random-secret>`, `DATASET_PATH=/app/data`, `LOG_LEVEL=INFO`.
- Verify `GET /health` and `GET /ready`.

### 3. Express API (`render.yaml`)
- Deploy `server/` using [`render.yaml`](../render.yaml).
- Set `CORS_ORIGIN` (your Vercel URL), `MONGODB_URI`, `AI_SERVICE_URL` (your deployed FastAPI URL), and the **exact same** `INTERNAL_SERVICE_KEY`.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are generated automatically by Render Blueprint (`generateValue: true`).
- Health check path: `/api/v1/health`.

### 4. React Client (`client/vercel.json`)
- Update the destination URL inside [`client/vercel.json`](../client/vercel.json) from `YOUR-EXPRESS-SERVICE.onrender.com` to your live Render URL.
- Deploy `client/` on Vercel (`Build: npm run build`, `Output: dist`).
- Rewriting `/api/:path*` keeps cookies first-party so `httpOnly`, `SameSite=Lax`, `Secure` refresh cookies and CSRF tokens work seamlessly across browsers.
