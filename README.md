<div align="center">

<img src="app/icon.svg" width="72" alt="RegPilot logo" />

# RegPilot

### Ask IFSCA regulations in plain English. Get the clause that proves it.

An AI compliance copilot for firms in GIFT City's International Financial Services Centre.
Every statement it makes is checked **by code** against the exact clause it cites,
and when the regulations don't answer a question, it says so instead of guessing.

![Next.js 15](https://img.shields.io/badge/Next.js-15-000?logo=nextdotjs)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Supabase pgvector](https://img.shields.io/badge/Supabase-pgvector-3ecf8e?logo=supabase&logoColor=white)
![Tests](https://img.shields.io/badge/tests-135%20unit%20%2B%20e2e-2ea44f)
![Verified answers](https://img.shields.io/badge/shown%20answers%20verified-100%25-16234a)

_Built for the GIFT IFIH Young Builders' Program 2.0_

</div>

<p align="center">
  <img src="docs/screenshots/answer.png" alt="RegPilot answering a question about Fund Management Entity net worth, with every statement verified and a sources rail showing the exact quoted clause text" width="100%" />
</p>

---

## The problem

IFSCA, the unified regulator for GIFT IFSC, has issued a fast-growing body of regulations, amendments,
circulars and FAQs across funds, capital markets, banking, insurance and fintech. A compliance officer
at a new IFSC unit has to know which of them apply to their entity and keep up with every new circular.

General-purpose AI chatbots are a poor fit for this work. They answer confidently, mix in rules from
other jurisdictions, and invent clause numbers that look real. **In compliance, a wrong citation is
worse than no answer**, because someone might act on it.

## The idea

RegPilot treats the language model as a drafter that has to show its working, never as the authority:

1. It answers **only from official IFSCA documents** that have been loaded and indexed clause by clause.
2. Every statement must carry an **exact quote** from the clause it relies on.
3. **Code, not the model, verifies every quote** against the clause text. Failed answers go back to the
   model with the precise errors to be repaired, and anything still unverifiable is removed before the
   user sees it.
4. If nothing in the documents answers the question, RegPilot **declines** and explains what's missing.

The result is an answer a compliance officer can check in one click, instead of one they have to take on trust.

## What it does

<table>
<tr>
<td width="50%" valign="top">

**Ask** · plain-English questions, filtered by entity type. Each statement shows its citation
numbers, and a sources rail shows the exact verified quote from each clause, with the page and a
link to the original PDF.

<img src="docs/screenshots/home.png" alt="Ask page" />

</td>
<td width="50%" valign="top">

**Refuses to guess** · questions the regulations don't cover (tax rates, other regulators,
immigration) get a clear "not in the loaded documents" answer instead of a made-up one.

<img src="docs/screenshots/refusal.png" alt="RegPilot declining an out-of-scope tax question" />

</td>
</tr>
<tr>
<td valign="top">

**Obligations register** · every clause that requires or prohibits something, mapped to the 7
entity types (339 for Fund Management Entities, 140 for Broker-Dealers…), searchable and
exportable to CSV as a compliance checklist.

<img src="docs/screenshots/obligations.png" alt="Obligations register for Broker-Dealers" />

</td>
<td valign="top">

**What changed** · each new circular summarised into _what changed_, _who is affected_ and
_actions to take_, with every point verified against the circular by the same pipeline.

<img src="docs/screenshots/updates.png" alt="Circular change summaries" />

</td>
</tr>
<tr>
<td valign="top">

**Source panel** · one click opens the full clause, with the quoted words highlighted.

<img src="docs/screenshots/source-panel.png" alt="Full clause with the quoted text highlighted" />

</td>
<td valign="top">

**Measured accuracy** · a built-in evaluation page shows how the system performs on a fixed test set,
misses included.

<img src="docs/screenshots/accuracy.png" alt="Accuracy page" />

</td>
</tr>
</table>

## How every answer is checked

```mermaid
flowchart LR
    Q["Question<br/>+ entity type"] --> R["Hybrid search<br/>vector + full-text<br/>785 clauses"]
    R --> G["Model drafts claims,<br/>each with an exact quote"]
    G --> V{"Validator<br/>(pure code)"}
    V -- "errors listed back,<br/>max 2 repairs" --> G
    V -- "all verified" --> A["Answer shown<br/>with citations"]
    V -- "still unverifiable" --> P["Unverified claims removed,<br/>user told how many"]
    P --> A
    R -- "nothing relevant" --> N["Declines:<br/>not in the documents"]
```

The validator ([`lib/validate.ts`](lib/validate.ts)) has no AI in it. For every answer it checks that:

| Check                          | What it catches                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| The cited source was retrieved | citations to documents the model never saw                                                                                                        |
| The quote is really in it      | paraphrased or invented quotes (whitespace and punctuation normalised, ≥ 90% similarity, ≥ 4 words, each part of an "…" quote checked separately) |
| Every claim has a citation     | unsupported statements                                                                                                                            |
| No unsupported clause numbers  | "Regulation 99"-style references that don't appear in any cited source                                                                            |

When a check fails, the exact error list is sent back to the model (up to two repair rounds, keeping
the best attempt). Anything that still fails is removed by code, and the user sees
"_N statements removed because they couldn't be verified_". The same loop produces the circular
summaries on the Updates page.

## Results

`pnpm eval` runs a fixed set of **42 questions** across all 7 loaded documents (36 answerable, 6 the
documents can't answer) through exactly the same pipeline as the Ask page. Every expected clause in the
set was checked by hand against the PDF text.

| Citation validity                    | First draft | After repair loop | Shown to user |
| ------------------------------------ | :---------: | :---------------: | :-----------: |
| Answers with every citation verified |     95%     |       100%        |   **100%**    |

| Metric                                            | Result                                |
| ------------------------------------------------- | ------------------------------------- |
| Expected clause found in the top 8 search results | 81% (33/36 in a retrieval-only rerun) |
| Out-of-scope questions correctly declined         | 83% (5 of 6)                          |
| Answerable questions answered                     | 97% (35 of 36)                        |
| Average / p95 response time                       | 20.3 s / 32.9 s                       |
| Average cost per answer                           | $0.018                                |
| Errors                                            | 0                                     |

**What the misses are.** We report them rather than hide them. Search sometimes doesn't surface the
right clause for a few Venture Capital and portfolio-management rules in the Fund Management
Regulations and two paragraphs of the cyber security certification circular. In one case, an
IFSC Banking Unit capital question, RegPilot answered from a related clause instead of declining.
Crucially, **none of these produced an unverified citation**: when search misses, the answer is
incomplete or declined, never fabricated. Per-question results are on the Accuracy page, and the
raw numbers are in [`data/eval/results/latest.md`](data/eval/results/latest.md).

**Speed was measured, not guessed.** Timing each pipeline step showed answer drafting dominated, so
reasoning effort was lowered and answers capped at about six focused statements. That cut the
average from 33 s to 20 s (p95 57 s → 33 s) and cost by a quarter, with citation validity unchanged.

## Architecture

```mermaid
flowchart LR
  subgraph Ingest["pnpm ingest (offline)"]
    PDF["IFSCA PDFs<br/>+ manifest.json"] --> X["unpdf<br/>text + page numbers"]
    X --> C["Structural chunker<br/>Regulation / clause / para / schedule"]
    C --> T["Small model tags<br/>entity types · obligation?"]
    T --> E["Embeddings<br/>text-embedding-3-small"]
  end
  E -->|"upsert by content hash"| DB[("Supabase Postgres<br/>pgvector + tsvector<br/>row-level security")]

  subgraph Ask["/api/ask (streamed progress)"]
    Q["Question"] --> RW["Query rewrite"]
    RW --> HS["hybrid_search() in SQL<br/>Reciprocal Rank Fusion<br/>entity + date filters"]
    HS --> G["Answer model<br/>Zod-typed claims + quotes"]
    G --> V{"validate.ts"}
    V -->|"repair"| G
    V --> A["Verified answer"]
  end
  DB --> HS
  RL["Per-IP rate limit<br/>(Upstash)"] -.-> Q
```

## Engineering highlights

- **Clause-aware ingestion.** PDFs are split by their legal structure (Regulation 5 → 5(2) → 5(2)(a),
  circular paragraphs, schedules), not fixed-size windows, so every citation points to a real clause
  and page. Re-running ingestion is idempotent (content hashes), and only changed clauses are re-embedded.
- **Hybrid search in Postgres.** One SQL function merges pgvector similarity and full-text ranking with
  Reciprocal Rank Fusion, filtered by entity type and date. When a clause says "as specified in the
  Second Schedule", the schedule is pulled in too, because that's where the numbers usually are.
- **Prompt-injection defence.** The question and the sources are wrapped in marked sections, and the
  system prompt treats their contents as data. A test simulates a model that obeys an injected
  instruction and invents "Regulation 99"; the validator removes it before the user sees anything.
- **Typed end to end.** Every model output is a Zod schema; strict TypeScript; no untyped `any`.
- **Safe by default.** API keys stay server-side; Supabase row-level security gives public read only;
  per-IP rate limiting on AI routes; input validated and length-limited; each request is logged as
  one JSON line with no personal data (question length, entity type, chunk IDs, validation errors,
  repairs, latency, cost).
- **Provider-agnostic.** Runs on OpenAI (`gpt-5.4` / `gpt-5.4-mini`) by default; set
  `AI_PROVIDER=anthropic` to use Claude instead. Models and reasoning levels live in one place.
- **Tested.** 135 unit tests (validator, repair loop, prompt injection, chunker on real IFSCA layouts,
  retrieval, evaluation metrics), a Playwright smoke test, and GitHub Actions running lint, typecheck,
  tests and build on every push.

## Run it yourself

You need Node 20+, pnpm 10, a Supabase project and an OpenAI API key. Upstash Redis is optional
(rate limiting falls back to memory).

```bash
pnpm install
cp .env.example .env.local      # every variable is explained in the file
pnpm db:migrate                 # creates tables, RLS policies and hybrid_search()
```

Put IFSCA PDFs in `data/raw/` with an entry for each in [`data/raw/manifest.json`](data/raw/manifest.json)
(the manifest already lists the 7 documents used here, with their official ifsca.gov.in links).

```bash
pnpm ingest --dry-run           # parse and chunk only; inspect data/processed/*.json
pnpm ingest                     # tag, embed and store (about $0.25 for the 7 documents)
pnpm summarize                  # pre-generate circular summaries for the Updates page
pnpm eval                       # run the 42-question evaluation; results appear on /accuracy
pnpm dev                        # http://localhost:3000
```

| Script                                                              | Purpose                                      |
| ------------------------------------------------------------------- | -------------------------------------------- |
| `pnpm ingest [--dry-run] [--force] [--only <slug>] [--dir <path>]`  | PDF → clauses → tags → embeddings → Supabase |
| `pnpm eval [--limit n] [--only <id>] [--no-save] [--concurrency n]` | Run the evaluation set                       |
| `pnpm summarize [--all] [--force]`                                  | Cache circular summaries                     |
| `pnpm db:migrate [--status]`                                        | Apply SQL migrations                         |
| `pnpm lint` · `typecheck` · `test` · `test:e2e` · `build`           | Checks (also run in CI)                      |

**Deploying:** import the repository in Vercel and set the same environment variables. The
service-role key and API keys are only ever used on the server.

## Project layout

```
app/                  Ask, Obligations, Updates and Accuracy pages; API routes
components/           UI: answer view, sources rail, source panel, entity chips…
lib/validate.ts       the citation validator (no AI)
lib/answer.ts         draft → validate → repair → prune loop
lib/retrieval.ts      query rewrite, hybrid search, schedule cross-references
lib/ingest/           PDF extraction, structural chunker, tagger, hashing
lib/eval.ts           evaluation metrics
scripts/              ingest, eval, summarize, migrate
supabase/migrations/  schema, row-level security, hybrid_search()
data/raw/             manifest of the loaded IFSCA documents (PDFs not committed)
data/eval/            the 42 evaluation questions and latest results
tests/unit/ · e2e/    Vitest and Playwright
docs/DEMO.md          2-minute demo script
```

## Limitations and what's next

- **It knows only what's loaded.** Seven documents today: the Fund Management, Capital Market
  Intermediaries, Finance Company and Insurance regulations, and three recent circulars. Banking-unit
  rules aren't loaded yet. Next: ingest the full IFSCA library and watch for new circulars automatically.
- **The validator checks citations, not legal reasoning.** It proves each quote exists in the cited
  clause; it can't prove the interpretation is right. That's why every claim is one click from its source.
- **Entity tags are AI-assigned**, with a confidence score, so an obligation can occasionally be missing
  from an entity's list. Next: a reviewer workflow for compliance teams to confirm or correct tags.
- **Search misses a few clauses** (see Results). Next: better handling of tables and long multi-part
  regulations, and a larger evaluation set.
- **English text only.** Mostly-Hindi lines in bilingual PDFs are skipped; scanned PDFs need OCR.

---

<p align="center">
<sub>RegPilot supports compliance teams and does not give legal advice. Always check the cited source.</sub>
</p>
