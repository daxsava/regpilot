# RegPilot

AI compliance copilot for GIFT IFSC: answers questions about IFSCA regulations and circulars with
citations to the exact clause, and says "I'm not sure" rather than guessing.

> Work in progress. The full README (architecture, setup, evaluation results) lands in Phase 4.

## Quick start

```bash
pnpm install
cp .env.example .env.local   # fill in keys
pnpm dev
```

Checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
