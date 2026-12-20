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
    <div className="rounded-xl border bg-card p-4 shadow-xs">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function BeforeAfter({ m }: { m: EvalMetrics }) {
  const rows = [
    {
      label: "Answers with all citations valid",
      before: m.citationValidityBeforeRepair,
      after: m.citationValidityAfterRepair,
      shown: m.citationValidityShown,
    },
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Metric</TableHead>
          <TableHead className="text-right">First draft</TableHead>
          <TableHead className="text-right">After repair loop</TableHead>
          <TableHead className="text-right">Shown to user (after removing unverified)</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.label}>
            <TableCell className="font-medium">{r.label}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(r.before)}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{pct(r.after)}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(r.shown)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default async function AccuracyPage() {
  const res = await latestEvalRun();

  return (
    <>
      <PageHeader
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

      <section className="space-y-2">
        <h2 className="font-medium">Citation validity: before and after repair</h2>
        <div className="rounded-xl border bg-card shadow-xs">
          <BeforeAfter m={m} />
        </div>
        <p className="text-xs text-muted-foreground">
          “Valid” means every citation&apos;s quote was found in the cited clause and every clause
          number mentioned is in a cited source, checked by code, not by the model.
        </p>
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
        <h2 className="font-medium">Per question</h2>
        <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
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
