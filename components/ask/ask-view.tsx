"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageSquareText, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EntityPicker, useStoredEntity } from "@/components/entity-picker";
import { SourcePanel } from "@/components/source-panel";
import { entityLabel } from "@/lib/entities";
import type { FinalAnswer, PipelineStage } from "@/lib/schemas";
import { AnswerView, type CitationSelection } from "./answer-view";
import { streamAsk } from "./ask-client";
import { ProgressSteps } from "./progress-steps";

export const EXAMPLE_QUESTIONS = [
  "What minimum net worth must a Fund Management Entity maintain?",
  "What must regulated entities do about CERT-In cyber security advisories, and by when?",
  "Who can be appointed as principal officer, and must they be based in the IFSC?",
  "What is the corporate income tax rate for units in GIFT City?",
];

interface Turn {
  id: number;
  question: string;
  entityType: string | null;
  stage: PipelineStage;
  attempt?: number;
  answer?: FinalAnswer;
  error?: string;
}

export function AskView({ maxChars }: { maxChars: number }) {
  const [entity, setEntity] = useStoredEntity();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<CitationSelection | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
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

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-4 shadow-xs">
        <EntityPicker value={entity} onChange={setEntity} />
      </div>

      {turns.length === 0 ? (
        <section aria-labelledby="examples-heading" className="space-y-2">
          <h2 id="examples-heading" className="flex items-center gap-1.5 text-sm font-medium">
            <Sparkles className="size-4 text-primary" aria-hidden /> Try an example
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={busy}
                onClick={() => ask(q)}
                className="rounded-lg border bg-card p-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-accent disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="space-y-6">
        {turns.map((t) => (
          <article key={t.id} className="space-y-3" aria-label={`Answer to: ${t.question}`}>
            <div className="flex items-start gap-2">
              <MessageSquareText
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <div>
                <p className="font-medium">{t.question}</p>
                <p className="text-xs text-muted-foreground">
                  {t.entityType ? entityLabel(t.entityType) : "All entity types"}
                </p>
              </div>
            </div>
            <div className="rounded-xl border bg-card p-4 shadow-xs sm:p-5">
              {t.answer ? (
                <AnswerView answer={t.answer} onCite={openCitation} />
              ) : t.error ? (
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <TriangleAlert className="size-4" aria-hidden /> {t.error}
                </p>
              ) : (
                <ProgressSteps stage={t.stage} attempt={t.attempt} />
              )}
            </div>
          </article>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        className="sticky bottom-3 rounded-xl border bg-card p-2 shadow-md"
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
          rows={2}
          placeholder="Ask about IFSCA regulations, e.g. “What are the reporting obligations for a broker-dealer?”"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(question);
            }
          }}
          className="resize-none border-0 shadow-none focus-visible:ring-0"
        />
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="text-xs text-muted-foreground tabular-nums">
            {question.length}/{maxChars}
          </span>
          <Button type="submit" size="sm" disabled={busy || question.trim().length < 5}>
            Ask <ArrowUp aria-hidden />
          </Button>
        </div>
      </form>

      <SourcePanel
        source={selection?.source ?? null}
        quotes={selection?.quotes ?? []}
        open={panelOpen}
        onOpenChange={setPanelOpen}
      />
    </div>
  );
}
