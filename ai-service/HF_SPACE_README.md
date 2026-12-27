---
title: SkillGraph AI Service
emoji: "📊"
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 8000
pinned: false
---

# SkillGraph AI Service

Copy the contents of `ai-service/` + `data/` (with `ai-service/Dockerfile` placed at the Space repo root as `Dockerfile`) to a Hugging Face Docker Space (CPU Basic: 16 GB RAM, 2 vCPUs).

Set Space Secrets:
- `AI_ENV=production`
- `INTERNAL_SERVICE_KEY=<same secret configured on Express/Render>`
- `DATASET_PATH=/app/data`
- `LOG_LEVEL=INFO`
