"use client";

import { AlertTriangle, CircleHelp, SearchX, ShieldCheck } from "lucide-react";
import { ConfidenceBadge } from "@/components/confidence-badge";
import { docTypeLabel } from "@/lib/doc-types";
import type { CitedSource, FinalAnswer } from "@/lib/schemas";
import { pageLabel } from "@/lib/source-link";
import { groupCitations } from "@/lib/highlight";

export interface CitationSelection {
  source: CitedSource;
  quotes: string[];
}

function CitationChip({ n, onClick, label }: { n: number; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-md border border-primary/30 bg-primary/5 px-1 align-middle text-[11px] font-semibold text-primary tabular-nums transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {n}
    </button>
  );
}

export function AnswerView({
  answer,
  onCite,
}: {
  answer: FinalAnswer;
  onCite: (sel: CitationSelection) => void;
}) {
  const byNumber = new Map(answer.sources.map((s) => [s.number, s]));

  if (answer.status === "not_found") {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-lg border border-dashed p-4">
          <SearchX className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="space-y-1 text-sm">
            <p className="font-medium">{answer.summary}</p>
            {answer.notCovered ? (
              <p className="text-muted-foreground">{answer.notCovered}</p>
            ) : null}
            <p className="text-muted-foreground">
              RegPilot only answers from the IFSCA documents it has loaded, so it won&apos;t guess.
            </p>
          </div>
        </div>
        <RemovedNote count={answer.removedCount} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {answer.summary ? <p className="leading-relaxed">{answer.summary}</p> : null}

      <ul className="space-y-2.5">
        {answer.claims.map((claim, i) => (
          <li key={i} className="flex gap-2.5 text-sm leading-relaxed">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
            <span>
              {claim.text}
              {groupCitations(claim.citations).map((c) => {
                const src = byNumber.get(c.sourceNumber);
                if (!src) return null;
                return (
                  <CitationChip
                    key={c.sourceNumber}
                    n={c.sourceNumber}
                    label={`Source ${c.sourceNumber}: ${src.clauseRef ?? src.document.title}`}
                    onClick={() => onCite({ source: src, quotes: c.quotes })}
                  />
                );
              })}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <ConfidenceBadge confidence={answer.confidence} />
        <span className="text-xs text-muted-foreground">
          Every statement above was checked against the quoted source text.
        </span>
      </div>

      <RemovedNote count={answer.removedCount} />

      {answer.notCovered ? (
        <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
          <CircleHelp className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p>
            <span className="font-medium">Not covered by the sources: </span>
            {answer.notCovered}
          </p>
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Sources
        </p>
        <ol className="space-y-1">
          {answer.sources.map((s) => (
            <li key={s.number}>
              <button
                type="button"
                onClick={() =>
                  onCite({
                    source: s,
                    quotes: answer.claims.flatMap((c) =>
                      c.citations.filter((x) => x.sourceNumber === s.number).map((x) => x.quote),
                    ),
                  })
                }
                className="group flex w-full items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-accent"
              >
                <span className="font-semibold text-primary tabular-nums">[{s.number}]</span>
                <span className="min-w-0">
                  <span className="font-medium">{s.clauseRef ?? "Unnumbered passage"}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {s.document.title} · {docTypeLabel(s.document.docType)} ·{" "}
                    {pageLabel(s.page, s.pageEnd)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function RemovedNote({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        {count} {count === 1 ? "statement was" : "statements were"} removed because{" "}
        {count === 1 ? "it" : "they"} couldn&apos;t be verified against the source text.
      </p>
    </div>
  );
}
