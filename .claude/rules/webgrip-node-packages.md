---
paths:
  - "**/package.json"
  - "**/pnpm-workspace.yaml"
---

# Node packages and pnpm

- Run Node 24: mise pins it and CI passes `node-version: "24"`. Do not move a repository to Node 25 on your own, because Node 25 no longer bundles corepack.
- Keep the gate scripts named `format:check`, `lint`, `typecheck`, `test` and `build`, because the shared Node workflows call them by those names.

## Where pnpm-lock.yaml exists

- Use pnpm only: never add a `package-lock.json` or run `npm install`, because a second lockfile resolves a second dependency tree.
- Pin pnpm in the `packageManager` field and install it with `corepack enable`, which reads that field, so a laptop and CI run the same pnpm.
- Install with `pnpm install --frozen-lockfile` in CI and setup tasks, so an install never rewrites the lockfile.
- Run an installed CLI with `pnpm exec <tool>` or a `package.json` script, never `pnpm dlx`: dlx installs into a throwaway project that ignores `allowBuilds`, and the build-script prompt hangs CI.
- Keep `minimumReleaseAge: 1440` and `minimumReleaseAgeStrict: true` in `pnpm-workspace.yaml`, so a version published less than a day ago never installs.
- When a fix needs a newer version, add that exact `name@version` to `minimumReleaseAgeExclude`; never lower the age or exclude a whole package. Only `@webgrip/*`, the estate's own packages, is excluded as a pattern.
- List every dependency with a build script under `allowBuilds`: `true` only where its binary is needed (`esbuild` and `workerd` for wrangler), `false` otherwise. Never flip a `false` to `true` to silence a prompt; a denied build was a decision.
- Add an `overrides` entry only as a security floor for a transitive dependency that `pnpm audit --audit-level high` flags, capped inside the major its parent supports, and remove it once the parent requires the fixed version: an uncapped floor forces an untested major onto the parent.
