import { ObligationsView, type ObligationItem } from "@/components/obligations/obligations-view";
import { PageHeader } from "@/components/page-header";
import { listObligations, obligationCounts } from "@/lib/data";
import { isEntityTypeId } from "@/lib/entities";

export const dynamic = "force-dynamic";

export default async function ObligationsPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string | string[] }>;
}) {
  const raw = (await searchParams).entity;
  const entity = isEntityTypeId(raw) ? raw : null;

  const countsRes = await obligationCounts();
  const counts = countsRes.ok ? countsRes.data : undefined;
  let items: ObligationItem[] = [];
  let error: string | null = null;
  if (entity) {
    const res = await listObligations(entity);
    if (res.ok) {
      // Group order: newest documents first; clauses in document order.
      items = res.data
        .sort(
          (a, b) =>
            (b.document.issueDate ?? "").localeCompare(a.document.issueDate ?? "") ||
            a.document.title.localeCompare(b.document.title) ||
            a.chunkIndex - b.chunkIndex,
        )
        .map((o) => ({
          chunkId: o.chunkId,
          clauseRef: o.clauseRef,
          headingPath: o.headingPath,
          page: o.page,
          pageEnd: o.pageEnd,
          text: o.text,
          appliesToAll: o.entityTypes.includes("all"),
          document: o.document,
        }));
    } else error = res.error;
  }

  return (
    <>
      <PageHeader
        eyebrow="Obligations register"
        title="Obligations by entity type"
        description="Every clause that requires or prohibits something, mapped to the entities it applies to. Tags are AI-assigned, so each one links to its source clause for checking."
      />
      <ObligationsView entity={entity} items={items} error={error} counts={counts} />
    </>
  );
}
