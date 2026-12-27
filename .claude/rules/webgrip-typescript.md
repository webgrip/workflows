---
paths:
  - "**/*.ts"
  - "**/*.mts"
  - "**/*.cts"
  - "**/*.tsx"
  - "**/tsconfig*.json"
---

# TypeScript

- Where the tsconfig sets `erasableSyntaxOnly` (the shared `@webgrip/tsconfig` base does), write only erasable syntax (no `enum`, runtime `namespace` or constructor parameter properties) and import local files with their `.ts` extension: scripts and tests run through Node's type stripping without a build step.
- Keep `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride` on, and fix the code instead of loosening a flag for one file or one consumer.
- Import a type as a type (`import { type X }` or `import type`): `verbatimModuleSyntax` keeps every other import at runtime, and the shared ESLint config requires inline type imports.
- Where the `test` script runs `node --test`, write tests with `node:test` and `node:assert/strict`, and do not add Jest or Vitest beside it: one runner keeps one way to run and read the suite.
