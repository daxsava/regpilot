import { Scale } from "lucide-react";

export const DISCLAIMER_TEXT =
  "RegPilot supports compliance teams and does not give legal advice. Always check the cited source.";

export function Disclaimer() {
  return (
    <div role="note" className="border-b border-gold/30 bg-gold/10 text-gold-foreground">
      <p className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-1.5 text-xs sm:px-6">
        <Scale className="size-3.5 shrink-0" aria-hidden />
        <span>{DISCLAIMER_TEXT}</span>
      </p>
    </div>
  );
}
