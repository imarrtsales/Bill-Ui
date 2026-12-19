# iMarrt Billing — Frontend

Next.js 15 (App Router) + React 19 + Tailwind CSS frontend for iMarrt Billing. It talks to the billing backend API over HTTPS with cookie-based sessions.

## Requirements

- [Bun](https://bun.sh) 1.x (package manager, test runner, and script runner)
- The billing backend running locally or reachable over the network
- Optional: [Node.js](https://nodejs.org) LTS, needed only for `bun run dev:turbo` (Turbopack runs PostCSS in a separate Node process)

## Setup

```bash
bun install
cp .env.example .env   # then set NEXT_PUBLIC_API_URL
bun run dev            # http://localhost:3000
```

## Scripts

| Script                 | What it does                                                         |
| ---------------------- | -------------------------------------------------------------------- |
| `bun run dev`          | Start the dev server (webpack)                                       |
| `bun run dev:turbo`    | Start the dev server with Turbopack (faster rebuilds; needs Node.js) |
| `bun run build`        | Production build                                                     |
| `bun run start`        | Serve the production build                                           |
| `bun run typecheck`    | TypeScript check, no output files                                    |
| `bun run lint`         | ESLint, fails on any warning                                         |
| `bun run test`         | Unit tests in `tests/`                                               |
| `bun run check`        | Typecheck + lint + tests (run before every commit)                   |
| `bun run format`       | Format all files with Prettier                                       |
| `bun run format:check` | Check formatting without changing files                              |

## Project layout

```
src/
  app/          Routes (App Router). Each folder is a screen.
  components/   Shared and feature components (invoices, purchases, accounting, ...)
  lib/          API client, business logic, formatting, PDF/print helpers
  types/        Shared TypeScript types
tests/          Unit tests for src/lib (bun test)
scripts/        Browser verification scripts (Playwright)
docs/           Audits, checklists and verification reports
```

## How data loading works

All API calls go through `src/lib/api.ts`:

- The active company and branch are sent as `X-Business-Id` / `X-Branch-Id` headers automatically.
- `getAllPages()` follows offset pagination and caches list responses for 60 seconds. Identical requests made at the same time share one network call.
- Any create, update or delete made through `api` clears the cache immediately. Refresh buttons also clear it.
- On a 401 the session is refreshed once and the request retried; on failure the user is sent to `/login`.

## Notes

- `.work/` holds local scratch builds and backend copies. It is git-ignored and safe to clean.
- Building with a custom `NEXT_DIST_DIR` makes Next.js add that folder's `types` path to `tsconfig.json`. Remove the added line afterwards.
