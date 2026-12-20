import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/page-header";
import { docTypeLabel } from "@/components/source-panel";
import { SummaryCard } from "@/components/updates/summary-card";
import { listDocuments } from "@/lib/data";
import { formatDate, sourceHref } from "@/lib/source-link";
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
        title="What changed"
        description="Loaded IFSCA documents, newest first. For recent circulars, RegPilot summarises what changed, who is affected and what to do — with every point checked against the circular's text."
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
        <ol className="relative space-y-4 border-l pl-5">
          {res.data.map((d) => {
            const href = sourceHref(d.sourceUrl);
            return (
              <li key={d.id} className="relative">
                <span
                  className="absolute top-2 -left-[25px] size-2.5 rounded-full border-2 border-background bg-primary"
                  aria-hidden
                />
                <article className="rounded-xl border bg-card p-4 shadow-xs">
                  <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        <time dateTime={d.issueDate ?? undefined}>{formatDate(d.issueDate)}</time>
                      </p>
                      <h2 className="leading-snug font-medium">{d.title}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{docTypeLabel(d.docType)}</Badge>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          Original <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : null}
                    </div>
                  </header>
                  {summarisable(d.docType) ? (
                    <SummaryCard documentId={d.id} autoLoad={recentCircularIds.includes(d.id)} />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {d.pageCount} pages · ask questions about it on the Ask page.
                    </p>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
