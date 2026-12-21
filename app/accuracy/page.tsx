import {
  CheckCircle2,
  Clock,
  Coins,
  FlaskConical,
  SearchCheck,
  ShieldX,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { latestEvalRun } from "@/lib/data";
import { entityLabel } from "@/lib/entities";
import type { EvalMetrics, EvalRunRow } from "@/lib/eval-types";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const pct = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : `${Math.round(v * 100)}%`;
const usd = (v: number) => (v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(3)}`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function Metric({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-xs">
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="flex size-6 items-center justify-center rounded-md bg-navy text-gold">
          <Icon className="size-3.5" />
        </span>
        {label}
      </p>
      <p className="mt-3 font-serif text-3xl font-semibold text-navy tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function BeforeAfter({ m }: { m: EvalMetrics }) {
  const bars = [
    {
      label: "First draft from the model",
      value: m.citationValidityBeforeRepair,
      tone: "bg-muted-foreground/40",
    },
    {
      label: "After the repair loop",
      value: m.citationValidityAfterRepair,
      tone: "bg-primary",
    },
    {
      label: "Shown to users (unverified statements removed)",
      value: m.citationValidityShown,
      tone: "bg-verified",
    },
  ];
  return (
    <div className="space-y-4">
      {bars.map((b) => (
        <div key={b.label} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{b.label}</span>
            <span className="font-serif text-xl font-semibold text-navy tabular-nums">
              {pct(b.value)}
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all", b.tone)}
              style={{ width: `${Math.round((b.value ?? 0) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default async function AccuracyPage() {
  const res = await latestEvalRun();

  return (
    <>
      <PageHeader
        eyebrow="Evaluation"
        title="Measured accuracy"
        description="Results of the latest evaluation run: every test question goes through the same pipeline as the Ask page."
      />
      {!res.ok ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {res.error}
        </p>
      ) : !res.data ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No evaluation run yet. Run <code>pnpm eval</code> to measure accuracy.
        </p>
      ) : (
        <AccuracyReport run={res.data} />
      )}
    </>
  );
}

function AccuracyReport({ run }: { run: EvalRunRow }) {
  const m = run.metrics;
  return (
    <div className="space-y-6">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <FlaskConical className="size-4" aria-hidden />
        <span>
          {m.questionCount} questions ({m.answerableCount} answerable, {m.unanswerableCount}{" "}
          unanswerable)
        </span>
        <span>·</span>
        <span>
          Run{" "}
          {new Date(run.created_at).toLocaleString("en-GB", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </span>
        <span>·</span>
        <span>
          {run.answer_model} + {run.cheap_model}
        </span>
        {run.git_sha ? (
          <>
            <span>·</span>
            <code className="text-xs">{run.git_sha.slice(0, 7)}</code>
          </>
        ) : null}
      </p>

      <section className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col justify-between rounded-2xl bg-navy p-6 text-white shadow-sm">
          <div>
            <p className="text-xs font-semibold tracking-[0.12em] text-gold uppercase">
              Answers shown to users
            </p>
            <p className="mt-3 font-serif text-6xl font-semibold text-gold tabular-nums">
              {pct(m.citationValidityShown)}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-white/75">
              had every citation verified against the clause text, across {m.questionCount} test
              questions.
            </p>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-white/60">
            “Verified” means each quote was found in the cited clause and every clause number
            mentioned is in a cited source. The check is done by code, not by the model.
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-xs">
          <h2 className="font-serif text-lg font-semibold text-navy">
            What the validate → repair loop adds
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">
            Share of answers with all citations valid at each stage of the pipeline.
          </p>
          <BeforeAfter m={m} />
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Metric
          icon={SearchCheck}
          label="Retrieval hit rate"
          value={pct(m.retrievalHitRate)}
          hint="Expected clause appears in the top 8 retrieved passages"
        />
        <Metric
          icon={ShieldX}
          label="Correct refusals"
          value={pct(m.correctRefusalRate)}
          hint="Unanswerable questions where RegPilot declined to answer"
        />
        <Metric
          icon={CheckCircle2}
          label="Answer rate"
          value={pct(m.answerRate)}
          hint="Answerable questions that received a verified answer"
        />
        <Metric
          icon={Wrench}
          label="Repairs per answer"
          value={m.avgRepairAttempts.toFixed(2)}
          hint={`${m.avgRemovedStatements.toFixed(2)} unverified statements removed on average`}
        />
        <Metric
          icon={Clock}
          label="Average latency"
          value={secs(m.avgLatencyMs)}
          hint={`p95 ${secs(m.p95LatencyMs)}`}
        />
        <Metric
          icon={Coins}
          label="Cost per answer"
          value={usd(m.avgCostUSD)}
          hint={`${usd(m.totalCostUSD)} for the whole run`}
        />
      </section>

      <section className="space-y-2">
        <h2 className="font-serif text-lg font-semibold text-navy">Per question</h2>
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Question</TableHead>
                <TableHead>Expected</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead className="text-right">Retrieved</TableHead>
                <TableHead className="text-right">Draft valid</TableHead>
                <TableHead className="text-right">Final valid</TableHead>
                <TableHead className="text-right">Repairs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {run.results.map((r, i) => {
                const ok = r.answerable ? r.status === "answered" : r.status === "not_found";
                return (
                  <TableRow key={i}>
                    <TableCell className="max-w-xs whitespace-normal">
                      <span className="block">{r.question}</span>
                      <span className="text-xs text-muted-foreground">
                        {r.entityType ? entityLabel(r.entityType) : "Any entity"}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs whitespace-normal text-muted-foreground">
                      {r.answerable ? (r.expectedClauseRef ?? "—") : "Should decline"}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          r.status === "error"
                            ? "bg-rose-50 text-rose-800"
                            : ok
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-amber-50 text-amber-800",
                        )}
                      >
                        {r.status === "error"
                          ? "Error"
                          : r.status === "answered"
                            ? "Answered"
                            : "Declined"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {r.retrievalHit === null ? "—" : r.retrievalHit ? "✓" : "✗"}
                    </TableCell>
                    <TableCell className="text-right">{r.firstPassValid ? "✓" : "✗"}</TableCell>
                    <TableCell className="text-right">{r.finalValid ? "✓" : "✗"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.repairAttempts}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
