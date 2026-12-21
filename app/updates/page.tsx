import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/page-header";
import { docTypeLabel } from "@/lib/doc-types";
import { SummaryCard } from "@/components/updates/summary-card";
import { listDocuments } from "@/lib/data";
import { sourceHref } from "@/lib/source-link";
import { SUMMARY_DOC_TYPES } from "@/lib/summaries";

export const dynamic = "force-dynamic";

/** How many of the newest circulars get a summary loaded automatically. */
const AUTO_SUMMARISE = 3;

export default async function UpdatesPage() {
  const res = await listDocuments();

  const summarisable = (t: string) => (SUMMARY_DOC_TYPES as readonly string[]).includes(t);
  const recentCircularIds = res.ok
    ? res.data
        .filter((d) => summarisable(d.docType))
        .slice(0, AUTO_SUMMARISE)
        .map((d) => d.id)
    : [];

  return (
    <>
      <PageHeader
        eyebrow="Regulatory change feed"
        title="What changed"
        description="IFSCA documents, newest first. For each circular, RegPilot summarises what changed, who is affected and what to do, with every point checked against the circular's own text."
      />
      {!res.ok ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {res.error}
        </p>
      ) : !res.data.length ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No documents loaded yet. Run <code>pnpm ingest</code>.
        </p>
      ) : (
        <ol className="space-y-5">
          {res.data.map((d, i) => {
            const href = sourceHref(d.sourceUrl);
            const date = d.issueDate ? new Date(d.issueDate) : null;
            return (
              <li
                key={d.id}
                className="fade-up grid gap-3 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-5"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="flex items-baseline gap-2 sm:block sm:pt-4 sm:text-right">
                  {date ? (
                    <time dateTime={d.issueDate ?? undefined} className="block leading-tight">
                      <span className="font-serif text-2xl font-semibold text-navy tabular-nums">
                        {date.toLocaleDateString("en-GB", { day: "2-digit" })}
                      </span>{" "}
                      <span className="text-sm font-medium text-muted-foreground sm:block">
                        {date.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}
                      </span>
                    </time>
                  ) : (
                    <span className="text-sm text-muted-foreground">Undated</span>
                  )}
                </div>
                <article className="overflow-hidden rounded-2xl border bg-card shadow-xs">
                  <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/30 px-5 py-4">
                    <div className="max-w-2xl">
                      <Badge
                        variant="outline"
                        className={
                          summarisable(d.docType)
                            ? "mb-1.5 border-gold/50 bg-gold/10 text-gold-foreground"
                            : "mb-1.5"
                        }
                      >
                        {docTypeLabel(d.docType)}
                      </Badge>
                      <h2 className="font-serif text-lg leading-snug font-semibold text-navy">
                        {d.title}
                      </h2>
                    </div>
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border bg-card px-3 py-1 text-xs font-medium text-primary hover:bg-accent"
                      >
                        Original <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : null}
                  </header>
                  <div className="px-5 py-4">
                    {summarisable(d.docType) ? (
                      <SummaryCard documentId={d.id} autoLoad={recentCircularIds.includes(d.id)} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {d.pageCount} pages, fully indexed. Ask questions about it on the Ask page
                        or browse its obligations.
                      </p>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
