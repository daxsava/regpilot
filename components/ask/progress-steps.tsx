import { Check, Loader2 } from "lucide-react";
import type { PipelineStage } from "@/lib/schemas";
import { cn } from "@/lib/utils";

const STEPS: { key: Exclude<PipelineStage, "repairing">; label: string }[] = [
  { key: "searching", label: "Searching documents" },
  { key: "drafting", label: "Drafting answer" },
  { key: "checking", label: "Checking citations" },
  { key: "done", label: "Done" },
];

function stepIndex(stage: PipelineStage): number {
  // Repairing is a loop back through drafting → checking.
  if (stage === "repairing") return 1;
  return STEPS.findIndex((s) => s.key === stage);
}

export function ProgressSteps({ stage, attempt }: { stage: PipelineStage; attempt?: number }) {
  const current = stepIndex(stage);
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-live="polite">
      {STEPS.map((s, i) => {
        const done = i < current || stage === "done";
        const active = i === current && stage !== "done";
        const label =
          s.key === "drafting" && stage === "repairing" && attempt
            ? `Fixing citations (attempt ${attempt - 1} of 2)`
            : s.label;
        return (
          <li
            key={s.key}
            className={cn("flex items-center gap-1.5", active && "font-medium text-foreground")}
          >
            {done ? (
              <Check className="size-3.5 text-emerald-600" aria-hidden />
            ) : active ? (
              <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
            ) : (
              <span className="size-3.5 rounded-full border" aria-hidden />
            )}
            {label}
          </li>
        );
      })}
    </ol>
  );
}
