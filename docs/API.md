# REST API Reference

Base URL: `/api/v1` (proxied same-origin via Vite in dev and Vercel rewrites in production).

## Error Envelope

Every error response uses one consistent shape:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message",
    "details": null,
    "requestId": "uuid"
  }
}
```

## Pagination

List endpoints accept `?page=1&limit=20` (`limit` capped at `100`) and return:

```json
{
  "data": [],
  "pagination": { "page": 1, "limit": 20, "total": 58, "totalPages": 3 }
}
```

## Public Express Endpoints

| Area | Method & Path | Notes |
| :--- | :--- | :--- |
| Health | `GET /health`, `GET /ready` | `/ready` checks MongoDB and FastAPI reachability |
| Auth | `POST /auth/register`, `POST /auth/login` | Returns 15-min `accessToken` + sets `sg_refresh` (`httpOnly`) and `sg_csrf` cookies |
| Auth | `POST /auth/refresh`, `POST /auth/logout` | Requires `X-CSRF-Token` matching `sg_csrf` + `Origin` check; rotation & reuse detection |
| Auth | `GET /auth/me` | Requires Bearer token |
| Profile | `GET /profile`, `PUT /profile` | User-scoped education, experience, interests, weekly hours, target role, preferences |
| Account | `GET /account/export`, `DELETE /account` | JSON export; cascading delete across all user-owned collections |
| Catalog | `GET /skills`, `GET /roles`, `GET /roles/:id` | Guest-accessible; `/skills` supports `?q=` & `?category=` |
| Skills | `GET/POST /me/skills`, `PATCH/DELETE /me/skills/:id` | Ownership-scoped; logs append-only `progressEvents` |
| Resumes | `POST /resumes` | Multipart PDF (`<=4 MB`, requires `consent=true`, memory-only) |
| Resumes | `GET /resumes/:id`, `POST /resumes/:id/confirm`, `DELETE /resumes/:id` | Ownership-scoped; rejections saved to `feedback` without snippets |
| Analyses | `POST /analyses`, `GET /analyses`, `GET /analyses/:id` | Uses confirmed `userSkills` only; stores snapshot + 3 versions |
| Careers | `GET /recommendations/careers` | Refuses to rank with `<3` confirmed skills; excludes PII |
| Roadmap | `POST /roadmaps`, `GET /roadmaps/active`, `PATCH /roadmaps/:id/items/:itemId` | Preserves completed history; completion returns `reassessPrompt: true` |
| Recs | `GET /analyses/:id/resources`, `GET /analyses/:id/projects` | Excludes admin-disabled resources |
| Progress | `GET /progress/summary`, `GET /progress/history` | Flags `versionChanged` on dataset/scoring version changes |
| Admin | `GET /admin/dataset`, `GET /admin/feedback`, `PATCH /admin/resources/:id`, `PATCH /admin/users/:id` | `role === "admin"` only; zero access to resume content or snippets |

## Internal FastAPI Endpoints

Protected by `X-Internal-Service-Key` (except `/health` and `/ready`). Full OpenAPI schema: [`docs/ai-openapi.json`](ai-openapi.json).

- `GET /health`, `GET /ready`
- `POST /parse-extract`
- `POST /analyze`
- `POST /recommend/careers`
- `POST /recommend/resources`
- `POST /recommend/projects`
- `POST /roadmap`
