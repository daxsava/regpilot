# RegPilot: 2-minute demo script

**The one idea to land:** _every statement RegPilot shows is checked by code against the source
clause, and when the documents don't answer a question it says so._

## Before the demo (once, about 10 minutes ahead)

1. **Load data.** Run `pnpm ingest` with the real IFSCA PDFs, then `pnpm summarize`, so `/updates`
   loads instantly, then `pnpm eval`, so `/accuracy` has numbers.
2. **Rehearse all three questions on the deployed URL.** Answers aren't deterministic, so pick the
   wording that gives the cleanest result with your documents and swap the questions below if
   needed. Question 1 must cite a clause you can point to. Question 3 must be declined.
3. **Prepare the screen.** Zoom the browser to 110–125% and close other tabs. Set the entity picker
   on the Ask page to **Fund Management Entity**.
4. **Have a fallback.** Keep a screen recording of a good run in case the venue Wi-Fi fails.

## Script (about 2:00)

### 0:00–0:15 · The problem

> "Firms in GIFT IFSC answer to hundreds of pages of IFSCA regulations and a steady stream of
> circulars. A compliance officer can't afford a chatbot that sounds confident and is wrong. So
> RegPilot is built around one rule: no statement without a verifiable clause."

### 0:15–0:55 · Question 1: an answer with citations

Entity type: **Fund Management Entity**. Click the example question, or type:

> **"What minimum net worth must a Fund Management Entity maintain?"**

While it runs, point at the progress steps:

> "It searches the regulations, drafts an answer, and then _checks every citation in code_. If a
> quote doesn't match the source, the model is sent the exact errors and asked to fix them."

The answer gives USD 75,000 / 500,000 / 1,000,000 by FME category. When it appears, click the
chip on that claim (it cites the Second Schedule table):

> "Every statement has a numbered source. Here's the clause, the page, and the exact words the
> answer relies on, highlighted. One click takes you to the original IFSCA PDF at that page."

If the "N statements removed" note appears, point it out; it's a strength, not a flaw:

> "Here it removed a statement it couldn't verify rather than show it to you."

### 0:55–1:20 · Question 2: obligations for an entity

Go to **Obligations** and choose **Broker-Dealer**:

> "Instead of asking, a compliance team can list every obligation that applies to its licence type,
> grouped by document, each with its clause reference."

Type **"report"** in the search box, open one item to show its source, then click **Export CSV**:

> "This goes straight into the firm's compliance tracker."

### 1:20–1:40 · Question 3: a refusal

Back on **Ask**, with entity type set to **All entity types**:

> **"What is the corporate income tax rate for units in GIFT City?"**

> "Tax law isn't in the IFSCA documents we loaded, so instead of answering from general
> knowledge, RegPilot says it couldn't find this in the loaded documents. For compliance, that
> refusal matters as much as the answers."

### 1:40–2:00 · Proof: measured accuracy

Open **Accuracy**:

> "We don't ask you to trust it, we measure it. On 42 test questions across all seven documents,
> the repair loop takes answers with fully valid citations from **95% on the first draft to 100%**,
> and **100%** of what users see is verified by code. Retrieval finds the expected clause **81%** of
> the time, and it declines **5 of 6** out-of-scope questions, in about **20 seconds** and under
> **2 cents** per answer."

These numbers are from the 42-question run on 21 Dec 2026. If asked about the misses: they're listed on the Accuracy page, question by question. Close with:

> "RegPilot: compliance answers you can check."

## Likely questions

- **"What if the model makes up a clause number?"** The validator rejects any clause reference
  that doesn't appear in a cited source. It gets repaired, or removed if it can't be.
- **"Prompt injection?"** The question and the sources sit in marked sections, and the system
  prompt treats them as data. Even if the model follows an injected instruction, an invented
  claim has no matching quote, so the code removes it. There's a unit test for exactly this.
- **"How current is it?"** It covers what's loaded. Re-running `pnpm ingest` adds only new or
  changed clauses, and `/updates` summarises new circulars.
- **"Is this legal advice?"** No. The disclaimer is on every page, and every answer points you to
  the source.
