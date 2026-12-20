"use client";

import { ExternalLink, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { findQuoteSpans, segmentText } from "@/lib/highlight";
import { formatDate, pageLabel, sourceHref } from "@/lib/source-link";
import type { SourceDocument } from "@/lib/schemas";

export interface PanelSource {
  number?: number;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  document: SourceDocument;
}

const DOC_TYPE_LABEL: Record<string, string> = {
  regulation: "Regulation",
  circular: "Circular",
  master_circular: "Master circular",
  faq: "FAQ",
  other: "Document",
};

export function docTypeLabel(t: string): string {
  return DOC_TYPE_LABEL[t] ?? t;
}

/** Side panel showing a source clause with the quoted text highlighted. */
export function SourcePanel({
  source,
  quotes,
  open,
  onOpenChange,
}: {
  source: PanelSource | null;
  quotes: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const spans = source ? quotes.flatMap((q) => findQuoteSpans(source.text, q)) : [];
  const segments = source
    ? segmentText(
        source.text,
        spans.sort((a, b) => a.start - b.start),
      )
    : [];
  const href = source ? sourceHref(source.document.sourceUrl, source.page) : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        {source ? (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-center gap-2">
                {source.number ? <Badge>Source {source.number}</Badge> : null}
                <Badge variant="outline">{docTypeLabel(source.document.docType)}</Badge>
                <span className="text-xs text-muted-foreground">
                  Issued {formatDate(source.document.issueDate)}
                </span>
              </div>
              <SheetTitle className="text-base leading-snug">{source.document.title}</SheetTitle>
              <SheetDescription>
                <span className="font-medium text-foreground">
                  {source.clauseRef ?? "Unnumbered passage"}
                </span>
                {" · "}
                {pageLabel(source.page, source.pageEnd)}
                {source.headingPath.length ? (
                  <span className="mt-1 block text-xs">{source.headingPath.join(" › ")}</span>
                ) : null}
              </SheetDescription>
            </SheetHeader>

            <div className="px-4">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                <FileText className="size-3.5" aria-hidden /> Source text
              </p>
              <div className="rounded-lg border bg-muted/40 p-4 text-sm leading-relaxed whitespace-pre-line">
                {segments.map((s, i) =>
                  s.highlight ? (
                    <mark key={i} className="rounded-sm bg-amber-200/80 px-0.5 text-foreground">
                      {s.text}
                    </mark>
                  ) : (
                    <span key={i}>{s.text}</span>
                  ),
                )}
              </div>
              {quotes.length && !spans.length ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Quoted text: “{quotes.join("” · “")}”
                </p>
              ) : null}
            </div>

            <div className="px-4 pb-6">
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  Open original document
                  {/\.pdf/i.test(href) ? ` at ${pageLabel(source.page, source.pageEnd)}` : ""}
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">No link to the original document.</p>
              )}
            </div>
          </>
        ) : (
          <SheetHeader>
            <SheetTitle>Source</SheetTitle>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  );
}
