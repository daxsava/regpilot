"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Ban,
  FileSearch,
  Landmark,
  PenLine,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EntityPicker, useStoredEntity } from "@/components/entity-picker";
import { SourcePanel } from "@/components/source-panel";
import { entityLabel } from "@/lib/entities";
import type { FinalAnswer, PipelineStage } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { AnswerView, type CitationSelection } from "./answer-view";
import { streamAsk } from "./ask-client";
import { ProgressSteps } from "./progress-steps";

export const EXAMPLE_QUESTIONS = [
  "What minimum net worth must a Fund Management Entity maintain?",
  "What must regulated entities do about CERT-In cyber security advisories, and by when?",
  "Who can be appointed as principal officer, and must they be based in the IFSC?",
  "What is the corporate income tax rate for units in GIFT City?",
];

const EXAMPLE_META = [
  { tag: "Capital", icon: Landmark },
  { tag: "Cyber security", icon: ShieldAlert },
  { tag: "Key people", icon: UserCheck },
  { tag: "Out of scope: watch it decline", icon: Ban },
] as const;

export interface HomeStats {
  documents: number;
  clauses: number;
  obligations: number;
  /** Share of evaluation answers whose citations all verified, as shown to users. */
  citationValidity: number | null;
  evalQuestions: number | null;
}

interface Turn {
  id: number;
  question: string;
  entityType: string | null;
  stage: PipelineStage;
  attempt?: number;
  answer?: FinalAnswer;
  error?: string;
}

export function AskView({ maxChars, stats }: { maxChars: number; stats: HomeStats | null }) {
  const [entity, setEntity] = useStoredEntity();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<CitationSelection | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastTurnRef = useRef<HTMLElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    lastTurnRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [turns.length]);

  const update = (id: number, patch: Partial<Turn>) =>
    setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 5 || busy) return;
    const id = Date.now();
    setTurns((ts) => [...ts, { id, question: q, entityType: entity, stage: "searching" }]);
    setQuestion("");
    setBusy(true);
    abortRef.current = new AbortController();
    try {
      for await (const e of streamAsk(
        { question: q, entityType: entity },
        abortRef.current.signal,
      )) {
        if (e.type === "stage") update(id, { stage: e.stage, attempt: e.attempt });
        else if (e.type === "result") update(id, { answer: e.answer, stage: "done" });
        else update(id, { error: e.message, stage: "done" });
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        update(id, {
          error: "Couldn't reach RegPilot. Check your connection and try again.",
          stage: "done",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  function openCitation(sel: CitationSelection) {
    setSelection(sel);
    setPanelOpen(true);
  }

  const composer = (large: boolean) => (
    <form
      className={cn(
        "rounded-2xl border bg-card shadow-lg shadow-navy/5 transition-shadow focus-within:border-primary/40 focus-within:shadow-xl",
        large ? "p-2.5" : "p-2",
      )}
      onSubmit={(e) => {
        e.preventDefault();
        void ask(question);
      }}
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <Textarea
        id="question"
        value={question}
        maxLength={maxChars}
        rows={large ? 3 : 2}
        placeholder="Ask anything about IFSCA regulations, e.g. “How long must a broker-dealer keep its records?”"
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void ask(question);
          }
        }}
        className={cn(
          "resize-none border-0 bg-transparent shadow-none focus-visible:ring-0",
          large && "text-base md:text-base",
        )}
      />
      <div className="flex items-center justify-between gap-2 px-2 pb-1">
        <span className="truncate text-xs text-muted-foreground">
          {entity ? (
            <>
              Answering for{" "}
              <span className="font-medium text-foreground">{entityLabel(entity)}</span>
            </>
          ) : (
            "Answering across all entity types"
          )}
        </span>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
            {question.length}/{maxChars}
          </span>
          <Button
            type="submit"
            size={large ? "default" : "sm"}
            disabled={busy || question.trim().length < 5}
            className="rounded-xl"
          >
            Ask <ArrowUp aria-hidden />
          </Button>
        </div>
      </div>
    </form>
  );

  return (
    <div className="space-y-8">
      {turns.length === 0 ? (
        <>
          <section className="relative -mx-4 overflow-hidden px-4 pt-4 pb-2 sm:mx-0 sm:rounded-3xl sm:border sm:bg-card sm:px-10 sm:pt-12 sm:pb-10 sm:shadow-sm">
            <div
              className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
              aria-hidden
            />
            <div className="relative mx-auto max-w-3xl space-y-6">
              <div className="space-y-4 text-center">
                <p className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-xs font-medium text-gold-foreground">
                  <ShieldCheck className="size-3.5" aria-hidden />
                  Built on official IFSCA regulations and circulars
                </p>
                <h1 className="font-serif text-4xl leading-[1.1] font-semibold tracking-tight text-balance text-navy sm:text-5xl">
                  Ask the regulations. <br className="hidden sm:block" />
                  <span className="text-primary/80">Get the clause that proves it.</span>
                </h1>
                <p className="mx-auto max-w-2xl text-[15px] leading-relaxed text-pretty text-muted-foreground sm:text-base">
                  Plain-English answers for compliance teams in GIFT IFSC. Every statement is
                  matched word for word against the clause it cites, and if the documents don&apos;t
                  cover a question, RegPilot says so instead of guessing.
                </p>
              </div>
              {composer(true)}
              <EntityPicker value={entity} onChange={setEntity} centered />
            </div>
          </section>

          {stats ? <StatsStrip stats={stats} /> : null}

          <section aria-labelledby="examples-heading" className="space-y-3">
            <h2
              id="examples-heading"
              className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase"
            >
              Try an example
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {EXAMPLE_QUESTIONS.map((q, i) => {
                const meta = EXAMPLE_META[i];
                const Icon = meta.icon;
                const refusal = i === EXAMPLE_QUESTIONS.length - 1;
                return (
                  <button
                    key={q}
                    type="button"
                    disabled={busy}
                    onClick={() => ask(q)}
                    className="group flex items-start gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md disabled:opacity-50"
                  >
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-xl",
                        refusal ? "bg-muted text-muted-foreground" : "bg-primary/8 text-primary",
                      )}
                    >
                      <Icon className="size-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "mb-0.5 block text-[11px] font-semibold tracking-wide uppercase",
                          refusal ? "text-muted-foreground" : "text-gold-foreground",
                        )}
                      >
                        {meta.tag}
                      </span>
                      <span className="block text-sm leading-snug font-medium">{q}</span>
                    </span>
                    <ArrowRight
                      className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                      aria-hidden
                    />
                  </button>
                );
              })}
            </div>
          </section>

          <HowItWorks />
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-navy">
            Ask about IFSCA regulations
          </h1>
          <EntityPicker value={entity} onChange={setEntity} />
        </div>
      )}

      <div className="space-y-10">
        {turns.map((t, i) => (
          <article
            key={t.id}
            ref={i === turns.length - 1 ? lastTurnRef : undefined}
            className="scroll-mt-24 space-y-4"
            aria-label={`Answer to: ${t.question}`}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-navy font-serif text-sm font-semibold text-gold">
                Q
              </span>
              <div>
                <p className="font-serif text-xl leading-snug font-semibold text-navy">
                  {t.question}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t.entityType ? entityLabel(t.entityType) : "All entity types"}
                </p>
              </div>
            </div>
            {t.answer ? (
              <AnswerView answer={t.answer} onCite={openCitation} />
            ) : t.error ? (
              <p className="flex items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                <TriangleAlert className="size-4" aria-hidden /> {t.error}
              </p>
            ) : (
              <div className="max-w-2xl rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
                <ProgressSteps stage={t.stage} attempt={t.attempt} clauses={stats?.clauses} />
              </div>
            )}
          </article>
        ))}
      </div>

      {turns.length > 0 ? <div className="sticky bottom-4 z-30">{composer(false)}</div> : null}

      <SourcePanel
        source={selection?.source ?? null}
        quotes={selection?.quotes ?? []}
        open={panelOpen}
        onOpenChange={setPanelOpen}
      />
    </div>
  );
}

function StatsStrip({ stats }: { stats: HomeStats }) {
  const items = [
    { value: stats.documents.toLocaleString("en-IN"), label: "IFSCA documents loaded" },
    { value: stats.clauses.toLocaleString("en-IN"), label: "clauses indexed" },
    { value: stats.obligations.toLocaleString("en-IN"), label: "obligations mapped to entities" },
    stats.citationValidity !== null
      ? {
          value: `${Math.round(stats.citationValidity * 100)}%`,
          label: `of answers fully verified${stats.evalQuestions ? ` on ${stats.evalQuestions} test questions` : ""}`,
          href: "/accuracy",
        }
      : null,
  ].filter((x): x is { value: string; label: string; href?: string } => x !== null);

  return (
    <section
      aria-label="What RegPilot has indexed"
      className="grid grid-cols-2 overflow-hidden rounded-2xl border bg-navy text-white shadow-sm sm:grid-cols-4"
    >
      {items.map((it, i) => {
        const body = (
          <>
            <p className="font-serif text-3xl font-semibold text-gold tabular-nums">{it.value}</p>
            <p className="mt-0.5 text-xs leading-snug text-white/70">
              {it.label}
              {it.href ? <ArrowRight className="ml-1 inline size-3" aria-hidden /> : null}
            </p>
          </>
        );
        const cls = cn(
          "block px-5 py-4",
          i % 2 === 1 && "border-l border-white/10",
          i >= 2 && "border-t border-white/10 sm:border-t-0",
          i >= 1 && "sm:border-l sm:border-white/10",
        );
        return it.href ? (
          <Link
            key={it.label}
            href={it.href}
            className={cn(cls, "transition-colors hover:bg-white/5")}
          >
            {body}
          </Link>
        ) : (
          <div key={it.label} className={cls}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: FileSearch,
      title: "Find the right clauses",
      body: "Keyword and meaning search over every regulation and circular, filtered to your entity type.",
    },
    {
      icon: PenLine,
      title: "Draft with exact quotes",
      body: "The model may only use the retrieved clauses, and every statement must quote one.",
    },
    {
      icon: BadgeCheck,
      title: "Verify by code, not by AI",
      body: "Each quote is matched against the clause text. Failures are sent back for repair, then removed.",
    },
  ];
  return (
    <section aria-labelledby="how-heading" className="space-y-3">
      <h2
        id="how-heading"
        className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase"
      >
        How every answer is checked
      </h2>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => {
          const Icon = s.icon;
          return (
            <li key={s.title} className="rounded-2xl border bg-card p-5 shadow-xs">
              <div className="mb-3 flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-navy text-gold">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
              </div>
              <p className="font-medium text-navy">{s.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
