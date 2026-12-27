---
paths:
  - ".forgejo/workflows/**"
---

# Node in Forgejo workflows

- Call the shared `node-application-static-analysis.yml` and `node-application-tests.yml` from `webgrip/workflows` with `node-version: "24"` and `package-manager: pnpm` instead of writing setup steps; pass both, because their defaults are Node 22 and lockfile detection.
- In a job you write yourself, set up Node 24, run `corepack enable`, then `pnpm install --frozen-lockfile`, the order the shared workflows use, so pnpm comes from `packageManager`.
