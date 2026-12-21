"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  CircleHelp,
  FileText,
  ShieldQuestion,
} from "lucide-react";
import { ConfidenceBadge } from "@/components/confidence-badge";
import { docTypeLabel } from "@/lib/doc-types";
import type { CitedSource, FinalAnswer } from "@/lib/schemas";
import { pageLabel } from "@/lib/source-link";
import { groupCitations } from "@/lib/highlight";
import { cn } from "@/lib/utils";

export interface CitationSelection {
  source: CitedSource;
  quotes: string[];
}

function CitationChip({
  n,
  onClick,
  label,
  active,
}: {
  n: number;
  onClick: () => void;
  label: string;
  active: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-md border px-1 align-middle text-[11px] font-semibold tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active
          ? "border-gold bg-gold text-navy"
          : "border-primary/25 bg-primary/5 text-primary hover:border-gold hover:bg-gold hover:text-navy",
      )}
    >
      {n}
    </button>
  );
}

/** All verified quotes the answer takes from one source. */
function quotesFor(answer: FinalAnswer, n: number): string[] {
  return [
    ...new Set(
      answer.claims.flatMap((c) =>
        c.citations.filter((x) => x.sourceNumber === n).map((x) => x.quote),
      ),
    ),
  ];
}

const isDesktop = () =>
  typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

export function AnswerView({
  answer,
  onCite,
}: {
  answer: FinalAnswer;
  /** Opens the full clause in the side panel. */
  onCite: (sel: CitationSelection) => void;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());

  if (answer.status === "not_found") return <NotFound answer={answer} />;

  const byNumber = new Map(answer.sources.map((s) => [s.number, s]));

  // On desktop a citation jumps to its card in the sources rail; on small screens
  // (no rail beside the answer) it opens the full clause in the side panel.
  function cite(src: CitedSource, quotes: string[]) {
    if (!isDesktop()) {
      onCite({ source: src, quotes });
      return;
    }
    setActive(src.number);
    setFlash((f) => f + 1);
    cardRefs.current.get(src.number)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const total = answer.claims.length + answer.removedCount;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="fade-up self-start overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-verified/20 bg-verified/[0.07] px-5 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-verified">
            <BadgeCheck className="size-4" aria-hidden />
            {answer.claims.length} of {total} {total === 1 ? "statement" : "statements"} verified
            against the source text
          </p>
          <ConfidenceBadge confidence={answer.confidence} />
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          {answer.summary ? (
            <p className="font-serif text-lg leading-relaxed text-navy">{answer.summary}</p>
          ) : null}

          <ol className="space-y-3">
            {answer.claims.map((claim, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
                <span
                  className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-verified/10 text-[11px] font-semibold text-verified tabular-nums"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span>
                  {claim.text}
                  {groupCitations(claim.citations).map((c) => {
                    const src = byNumber.get(c.sourceNumber);
                    if (!src) return null;
                    return (
                      <CitationChip
                        key={c.sourceNumber}
                        n={c.sourceNumber}
                        active={active === c.sourceNumber}
                        label={`Source ${c.sourceNumber}: ${src.clauseRef ?? src.document.title}`}
                        onClick={() => cite(src, c.quotes)}
                      />
                    );
                  })}
                </span>
              </li>
            ))}
          </ol>

          <RemovedNote count={answer.removedCount} />

          {answer.notCovered ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-muted/70 p-3.5 text-sm">
              <CircleHelp className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p>
                <span className="font-medium">Not covered by the sources: </span>
                {answer.notCovered}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <aside aria-label="Sources" className="lg:sticky lg:top-20 lg:self-start">
        <p className="mb-2 flex items-center justify-between text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          <span>Sources</span>
          <span className="font-normal tracking-normal normal-case">
            {answer.sources.length} {answer.sources.length === 1 ? "clause" : "clauses"}
          </span>
        </p>
        <ol className="space-y-2.5 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:p-1">
          {answer.sources.map((s, i) => {
            const quotes = quotesFor(answer, s.number);
            const isActive = active === s.number;
            return (
              <li
                key={s.number}
                ref={(el) => {
                  if (el) cardRefs.current.set(s.number, el);
                  else cardRefs.current.delete(s.number);
                }}
                style={{ animationDelay: `${80 + i * 60}ms` }}
                className="fade-up"
              >
                <div
                  key={isActive ? `flash-${flash}` : "idle"}
                  className={cn(
                    "space-y-2 rounded-xl border bg-card p-3.5 shadow-xs transition-colors",
                    isActive && "flash-ring border-gold bg-gold/[0.06]",
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums",
                        isActive ? "bg-gold text-navy" : "bg-primary text-primary-foreground",
                      )}
                    >
                      {s.number}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy">
                        {s.clauseRef ?? "Unnumbered passage"}
                      </p>
                      <p
                        className="truncate text-xs text-muted-foreground"
                        title={s.document.title}
                      >
                        {s.document.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {docTypeLabel(s.document.docType)} · {pageLabel(s.page, s.pageEnd)}
                      </p>
                    </div>
                  </div>
                  {quotes.slice(0, 2).map((q) => (
                    <blockquote
                      key={q}
                      className="line-clamp-4 border-l-2 border-gold pl-2.5 text-[13px] leading-snug text-foreground/85"
                    >
                      “{q}”
                    </blockquote>
                  ))}
                  <button
                    type="button"
                    onClick={() => onCite({ source: s, quotes })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <FileText className="size-3.5" aria-hidden /> Read the full clause
                    <ArrowUpRight className="size-3" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </aside>
    </div>
  );
}

function NotFound({ answer }: { answer: FinalAnswer }) {
  return (
    <div className="fade-up max-w-3xl overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-start gap-4 p-5 sm:p-6">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-navy text-gold">
          <ShieldQuestion className="size-5" aria-hidden />
        </span>
        <div className="space-y-1.5">
          <p className="font-serif text-lg font-semibold text-navy">
            Not in the loaded IFSCA documents
          </p>
          <p className="text-[15px] leading-relaxed">{answer.summary}</p>
          {answer.notCovered ? (
            <p className="text-sm text-muted-foreground">{answer.notCovered}</p>
          ) : null}
        </div>
      </div>
      {answer.removedCount ? (
        <div className="px-5 sm:px-6">
          <RemovedNote count={answer.removedCount} />
        </div>
      ) : null}
      <p className="border-t bg-muted/50 px-5 py-2.5 text-xs text-muted-foreground sm:px-6">
        RegPilot declines rather than guess. An answer is only shown when every statement can be
        traced to a clause.
      </p>
    </div>
  );
}

function RemovedNote({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div className="my-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        {count} {count === 1 ? "statement was" : "statements were"} removed because{" "}
        {count === 1 ? "it" : "they"} couldn&apos;t be verified against the source text.
      </p>
    </div>
  );
}
