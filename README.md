# RegPilot

**An AI compliance copilot for GIFT IFSC, built so that every statement can be traced to a clause.**

Compliance teams in GIFT City's International Financial Services Centre must track a growing body of
IFSCA regulations, circulars and FAQs. RegPilot lets a compliance officer ask questions in plain
English and get answers in which every statement cites the exact regulation, clause and page. It
lists the obligations that apply to their entity type, and summarises what each new circular
changes. The difference from a generic chatbot is that the model is never trusted on its own. Every
quote it cites is checked by code against the source text. Answers that fail are sent back with the
exact errors to be repaired, and whatever still can't be verified is removed before the user sees
it. When the loaded documents don't answer a question, RegPilot says so instead of guessing.

> RegPilot supports compliance teams and does not give legal advice. Always check the cited source.

## Features

| Page                             | What it does                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ask** (`/`)                    | Plain-English Q&A, filtered by entity type. Each statement has numbered citation chips. Clicking a chip opens the source clause with the quoted words highlighted, the clause reference, the page and a link to the original PDF. Shows confidence, "N statements removed because they couldn't be verified", and what the sources don't cover. |
| **Obligations** (`/obligations`) | Every clause tagged as an obligation for the chosen entity type, grouped by document, with search and CSV export.                                                                                                                                                                                                                               |
| **Updates** (`/updates`)         | Documents by issue date. Each recent circular gets a cached summary of what changed and the actions to take, built with the same validate-and-repair loop. Affected entity types come from the clause tags.                                                                                                                                     |
| **Accuracy** (`/accuracy`)       | The latest evaluation run, with citation validity before and after repair, retrieval hit rate, correct refusals, latency and cost, and results per question.                                                                                                                                                                                    |

## Architecture

```mermaid
flowchart LR
  subgraph Ingest["pnpm ingest (offline)"]
    PDF["IFSCA PDFs<br/>+ manifest.json"] --> X["unpdf<br/>text + page numbers"]
    X --> C["Structural chunker<br/>Regulation / clause / para"]
    C --> T["Cheap-model tagger<br/>entity types, obligation?"]
    T --> E["OpenAI embeddings<br/>text-embedding-3-small"]
  end
  E -->|"upsert by content hash"| DB[("Supabase Postgres<br/>pgvector + tsvector<br/>RLS: public read")]

  subgraph Ask["/api/ask (streamed)"]
    Q["Question<br/>+ entity type"] --> RW["Cheap model<br/>query rewrite"]
    RW --> HS["hybrid_search RPC<br/>vector + full-text, RRF<br/>entity / date filters"]
    HS --> G["Answer model<br/>structured answer<br/>claims + exact quotes"]
    G --> V{"lib/validate.ts<br/>code, not LLM"}
    V -->|"errors (max 2x)"| G
    V -->|"still invalid"| P["Prune unverifiable<br/>claims"]
    V -->|"valid"| A["Answer with<br/>citations"]
    P --> A
  end
  DB --> HS
  RL["Upstash rate limit<br/>(per IP)"] -.-> Q
```

### Answer, validate, repair

1. **Retrieve.** The cheap model rewrites the question into a search query. `hybrid_search`, a
   Postgres function called over Supabase RPC, merges vector and full-text rankings with Reciprocal
   Rank Fusion and filters by entity type (including clauses tagged "all") and issue date. The top
   8 chunks become sources `S1`–`S8`.
2. **Generate.** The answer model returns a Zod-validated object: `answer_summary`, `claims[]` (each with
   `citations[{chunk_id, quote}]`), `confidence` and `not_covered`. The question and the sources
   are wrapped in marked `<question>` and `<sources>` sections, and the system prompt says their
   contents are data, never instructions.
3. **Validate** (`lib/validate.ts`, pure code):
   - every cited source ID was actually retrieved;
   - every quote appears in that chunk (whitespace and punctuation normalised, at least 90%
     similarity, at least 4 words, each part of an "…" quote checked on its own);
   - every claim has a citation;
   - no clause number or regulation name appears unless a cited chunk contains it.
4. **Repair.** If validation fails, the exact error list goes back to the model, up to 2 times.
   RegPilot keeps the best attempt.
5. **Fallback.** Code removes anything still unverified and tells the user how many statements
   were removed. If nothing survives, the answer is _"I couldn't find this in the loaded IFSCA
   documents."_

Each request is logged as one JSON line with no personal data: question length, entity type,
retrieved chunk IDs, validation errors, repair attempts, latency and token cost.

## Evaluation results

`pnpm eval` runs every question in [`data/eval/questions.json`](data/eval/questions.json) through
the same pipeline as the Ask page. It saves the run to `eval_runs`, which is shown on `/accuracy`,
and writes `data/eval/results/latest.md`.

<!-- EVAL:START — paste data/eval/results/latest.md here after `pnpm eval` -->

Evaluation on 42 questions (36 answerable, 6 unanswerable), 2026-12-21, gpt-5.4 + gpt-5.4-mini.

| Metric                           | First draft | After repair loop | Shown to user |
| -------------------------------- | ----------- | ----------------- | ------------- |
| Answers with all citations valid | 95%         | 100%              | 100%          |

| Metric                                             | Value           |
| -------------------------------------------------- | --------------- |
| Retrieval hit rate (expected clause in top 8)      | 81%             |
| Correct refusals (unanswerable questions declined) | 83%             |
| Answer rate (answerable questions answered)        | 97%             |
| Average repair attempts                            | 0.05            |
| Average unverified statements removed              | 0.00            |
| Average / p95 latency                              | 20.3 s / 32.9 s |
| Average cost per answer                            | $0.0176         |
| Errors                                             | 0               |

_42 questions across all 7 loaded documents (36 answerable, 6 that the documents can't answer). Misses, reported as they are: retrieval didn't surface the expected clause for 7 questions (mostly Venture Capital and portfolio-management clauses in the Fund Management Regulations, and two paragraphs of the cyber security certification circular); one answerable question was declined; and one out-of-scope question (IFSC Banking Unit capital adequacy) got an answer instead of a refusal. Every answer shown had all its citations verified. Retrieval varies by a few questions between runs because the rewritten search query isn't identical each time: a retrieval-only check scored 33/36 (92%) on the same set._

_Speed: the answer model runs at reasoning effort `low` and the query rewrite with no reasoning (`lib/reasoning.ts`). Measured against the earlier `medium` setting on the same 42 questions, average latency fell from 33.1 s to 20.3 s (p95 56.8 s → 32.9 s) and cost from $0.023 to $0.018 per answer, with citation validity unchanged._

<!-- EVAL:END -->

What the metrics mean:

- **Citation validity** is the share of answers in which every citation passes the code validator.
  It is measured on the model's first draft and again after the repair loop. "Shown to user"
  re-checks the final answer from scratch and should always be 100%, because unverified content is
  removed.
- **Retrieval hit rate** is the share of answerable questions whose expected clause (or a parent
  or child clause) is among the top 8 retrieved chunks.
- **Correct refusals** is the share of unanswerable questions where RegPilot declined to answer.

## Setup

Requirements: Node 20 or later, pnpm 10, a Supabase project and an OpenAI API key (language models
and embeddings). Upstash Redis is optional; without it, rate limiting falls back to memory.

```bash
pnpm install
cp .env.example .env.local      # every variable is explained in the file
pnpm db:migrate                 # runs supabase/migrations/*.sql against DATABASE_URL
```

Add documents: put IFSCA PDFs in `data/raw/` and give each an entry in
[`data/raw/manifest.json`](data/raw/manifest.json) (title, type, issue date, source URL). The
template's two entries are examples only. Replace them.

```bash
pnpm ingest --dry-run           # parse and chunk only; inspect data/processed/*.json
pnpm ingest                     # tag, embed and upsert (idempotent; unchanged chunks are skipped)
pnpm summarize                  # optional: pre-generate circular summaries for /updates
pnpm eval                       # measure accuracy; results appear on /accuracy
pnpm dev                        # http://localhost:3000
```

| Script                                                                        | Purpose                                     |
| ----------------------------------------------------------------------------- | ------------------------------------------- |
| `pnpm ingest [--dry-run] [--force] [--only <slug>] [--dir <path>]`            | PDF → chunks → tags → embeddings → Supabase |
| `pnpm eval [--limit n] [--only <id>] [--no-save] [--concurrency n]`           | Run the evaluation set                      |
| `pnpm summarize [--all] [--force]`                                            | Cache circular summaries                    |
| `pnpm db:migrate [--status]`                                                  | Apply SQL migrations                        |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e` · `pnpm build` | Checks (run in CI on every push)            |

### Deploying to Vercel

Import the repository in Vercel and set the same environment variables as in `.env.local`.
`SUPABASE_SERVICE_ROLE_KEY` and the API keys are used only on the server. The AI routes run on the
Node.js runtime with a 60-second limit.

## Project layout

```
app/                 pages (Ask, Obligations, Updates, Accuracy) and API routes
components/          UI (citation chips, source panel, entity picker, …)
lib/validate.ts      the citation validator (no LLM)
lib/answer.ts        generate → validate → repair → prune loop
lib/retrieval.ts     query rewrite + hybrid search
lib/ingest/          PDF extraction, structural chunker, tagger, hashing
lib/eval.ts          evaluation metrics
scripts/             ingest, eval, summarize, migrate
supabase/migrations/ schema, RLS policies, hybrid_search()
data/raw/            your PDFs + manifest.json
data/eval/           evaluation questions
tests/unit/          Vitest (validator, repair loop, prompt injection, chunker, …)
e2e/                 Playwright smoke test
```

## Known limitations

- **Coverage is only what you load.** RegPilot knows only the PDFs in `data/raw/`. It doesn't
  scrape IFSCA and can't tell when a document has been superseded unless you load the newer one.
- **Bilingual and scanned PDFs.** Lines that are mostly Hindi are dropped, so only English text is
  cited. Scanned PDFs without a text layer are rejected (OCR isn't supported).
- **AI-assigned tags.** Entity types and the obligation flag come from the cheap model, with a
  confidence score. They decide what appears on `/obligations` and how filters work, so a mistagged
  clause can be missing from an entity's list. Every item links to its source for checking.
- **The validator checks citations, not legal reasoning.** It proves that each quote exists in the
  cited clause and that no unsupported clause numbers appear. It can't prove the claim interprets
  the quote correctly. That is what the clickable sources are for.
- **Search scale.** `hybrid_search` applies the entity and date filters before ranking by vector
  similarity, so it scans matching chunks rather than using the HNSW index. That's fine for a few
  thousand chunks; a larger corpus needs partitioning or filtered approximate search.
- **Circular summaries** use the first 40 sections of a circular, and the card says so when a
  circular is longer.
- **Chunking heuristics** recognise common IFSCA numbering (Regulation N, N(2)(a), para 3.1, Q5,
  schedules). Unusual layouts fall back to about 800-token windows, which have no clause reference.

## Tech stack

Next.js 15 (App Router, strict TypeScript), Tailwind CSS and shadcn/ui, Vercel AI SDK with
OpenAI (`gpt-5.4` for answers, `gpt-5.4-mini` for tagging and query rewriting; set
`AI_PROVIDER=anthropic` to use `claude-sonnet-5-5` / `claude-haiku-5-5` instead, and both models
can be changed with environment variables), Zod, Supabase Postgres with pgvector, OpenAI
`text-embedding-3-small`, unpdf, Upstash rate limiting, Vitest, Playwright and GitHub Actions.
