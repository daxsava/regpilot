import { Info } from "lucide-react";

export const DISCLAIMER_TEXT =
  "RegPilot supports compliance teams and does not give legal advice. Always check the cited source.";

export function Disclaimer() {
  return (
    <div role="note" className="border-b bg-amber-50 text-amber-900">
      <p className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2 text-xs sm:px-6 sm:text-sm">
        <Info className="size-4 shrink-0" aria-hidden />
        <span>{DISCLAIMER_TEXT}</span>
      </p>
    </div>
  );
}
