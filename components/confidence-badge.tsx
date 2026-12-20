import { Gauge } from "lucide-react";
import type { Confidence } from "@/lib/schemas";
import { cn } from "@/lib/utils";

const STYLES: Record<Confidence, string> = {
  high: "border-emerald-200 bg-emerald-50 text-emerald-800",
  medium: "border-amber-200 bg-amber-50 text-amber-800",
  low: "border-rose-200 bg-rose-50 text-rose-800",
};

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        STYLES[confidence],
      )}
    >
      <Gauge className="size-3.5" aria-hidden />
      {confidence[0].toUpperCase() + confidence.slice(1)} confidence
    </span>
  );
}
