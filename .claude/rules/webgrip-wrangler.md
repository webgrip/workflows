---
paths:
  - "**/wrangler.toml"
  - "**/wrangler.jsonc"
---

# Wrangler

- Keep `routes` above the first `[table]` header: TOML assigns a later bare key to the table above it, and the route silently disappears.
- Never set `workers_dev = false` without an effective route or custom domain: the deploy goes green and every path answers 522.
- Use `custom_domain = true` when the hostname has no DNS record, so Cloudflare creates and owns it; use a plain route when a proxied record already exists, because a custom domain refuses to take one over.
- Keep DNS records out of the Cloudflare dashboard and out of this file: they live in DNSControl in [webgrip/cloudflare](https://forgejo.webgrip.dev/webgrip/cloudflare), and only the Worker routes stay here.
- Deploy from CI through the shared `cloudflare-deploy.yml` workflow with the organisation's Cloudflare secrets, never with `wrangler login` from a laptop, which puts a Cloudflare token on it and the deployed configuration nowhere.
