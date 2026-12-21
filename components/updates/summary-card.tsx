"use client";

import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  BadgeCheck,
  ClipboardCheck,
  Loader2,
  TriangleAlert,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfidenceBadge } from "@/components/confidence-badge";
import { SourcePanel, type PanelSource } from "@/components/source-panel";
import { ENTITY_TYPES } from "@/lib/entities";
import type { AnswerClaim, CitedSource } from "@/lib/schemas";
import type { DocSummary } from "@/lib/summaries";
import { groupCitations } from "@/lib/highlight";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; summary: DocSummary }
  | { kind: "error"; message: string };

const shortLabel = (id: string) => ENTITY_TYPES.find((e) => e.id === id)?.short ?? id;

export function SummaryCard({ documentId, autoLoad }: { documentId: string; autoLoad: boolean }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [sel, setSel] = useState<{ source: PanelSource; quotes: string[] } | null>(null);
  const [open, setOpen] = useState(false);

  async function load() {
    setState({ kind: "loading" });
    try {
      const res = await fetch(`/api/updates/${documentId}/summary`);
      const body = (await res.json()) as DocSummary | { error: string };
      if (!res.ok || "error" in body) {
        setState({ kind: "error", message: "error" in body ? body.error : `Error ${res.status}` });
      } else setState({ kind: "ready", summary: body });
    } catch {
      setState({ kind: "error", message: "Couldn't reach RegPilot." });
    }
  }

  useEffect(() => {
    if (autoLoad) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, [autoLoad]);

  if (state.kind === "idle") {
    return (
      <Button variant="outline" size="sm" className="rounded-xl" onClick={load}>
        Summarise what changed
      </Button>
    );
  }
  if (state.kind === "loading") {
    return (
      <div className="space-y-3" aria-live="polite">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> Summarising and
          checking every citation…
        </p>
        <div className="grid gap-3 md:grid-cols-2" aria-hidden>
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <p className="flex items-center gap-2 text-sm text-destructive">
        <TriangleAlert className="size-4" aria-hidden /> {state.message}
        <Button variant="link" size="sm" onClick={load}>
          Retry
        </Button>
      </p>
    );
  }

  const { summary } = state;
  const { answer } = summary;
  const byNumber = new Map(answer.sources.map((s) => [s.number, s]));
  const changes = answer.claims.filter((c) => c.kind !== "action");
  const actions = answer.claims.filter((c) => c.kind === "action");

  const cite = (s: CitedSource, quotes: string[]) => {
    setSel({ source: s, quotes });
    setOpen(true);
  };

  const claimList = (claims: AnswerClaim[]) => (
    <ul className="space-y-2">
      {claims.map((c, i) => (
        <li key={i} className="flex gap-2 text-sm leading-relaxed">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
          <span>
            {c.text}
            {groupCitations(c.citations).map((ct) => {
              const s = byNumber.get(ct.sourceNumber);
              return s ? (
                <button
                  key={ct.sourceNumber}
                  type="button"
                  onClick={() => cite(s, ct.quotes)}
                  aria-label={`Source ${ct.sourceNumber}: ${s.clauseRef ?? "passage"}`}
                  className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-md border border-primary/25 bg-primary/5 px-1 align-middle text-[11px] font-semibold text-primary transition-colors hover:border-gold hover:bg-gold hover:text-navy"
                >
                  {ct.sourceNumber}
                </button>
              ) : null;
            })}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-4">
      {answer.status === "not_found" ? (
        <p className="text-sm text-muted-foreground">
          RegPilot couldn&apos;t produce a verified summary of this circular.
        </p>
      ) : (
        <>
          {answer.summary ? (
            <p className="font-serif text-[17px] leading-relaxed text-navy">{answer.summary}</p>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            {changes.length ? (
              <div className="rounded-xl border bg-muted/30 p-4">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <ArrowRightLeft className="size-3.5" aria-hidden /> What changed
                </h3>
                {claimList(changes)}
              </div>
            ) : null}
            {actions.length ? (
              <div className="rounded-xl border border-gold/30 bg-gold/[0.06] p-4">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <ClipboardCheck className="size-3.5" aria-hidden /> Actions to take
                </h3>
                {claimList(actions)}
              </div>
            ) : null}
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <Users className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="text-xs text-muted-foreground">Affects:</span>
        {summary.appliesToAll ? <Badge variant="secondary">All regulated entities</Badge> : null}
        {summary.affectedEntityTypes.map((id) => (
          <Badge key={id} variant="outline">
            {shortLabel(id)}
          </Badge>
        ))}
        {!summary.appliesToAll && !summary.affectedEntityTypes.length ? (
          <span className="text-xs text-muted-foreground">
            no entity-specific obligations tagged
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
        {answer.status === "answered" ? (
          <span className="inline-flex items-center gap-1 font-medium text-verified">
            <BadgeCheck className="size-3.5" aria-hidden />
            {answer.claims.length} points verified against the circular
          </span>
        ) : null}
        {answer.status === "answered" ? <ConfidenceBadge confidence={answer.confidence} /> : null}
        {answer.removedCount ? (
          <span className="text-amber-800">
            {answer.removedCount} unverified{" "}
            {answer.removedCount === 1 ? "statement" : "statements"} removed
          </span>
        ) : null}
        {summary.coveredChunks < summary.totalChunks ? (
          <span>
            Based on the first {summary.coveredChunks} of {summary.totalChunks} sections
          </span>
        ) : null}
      </div>

      <SourcePanel
        source={sel?.source ?? null}
        quotes={sel?.quotes ?? []}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}
