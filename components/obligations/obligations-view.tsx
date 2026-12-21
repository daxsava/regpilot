"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Download, ExternalLink, ListChecks, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EntityPicker, useStoredEntity } from "@/components/entity-picker";
import { SourcePanel, type PanelSource } from "@/components/source-panel";
import { docTypeLabel } from "@/lib/doc-types";
import { toCsv } from "@/lib/csv";
import { entityLabel, type EntityTypeId } from "@/lib/entities";
import { formatDate, pageLabel, sourceHref } from "@/lib/source-link";

export interface ObligationItem {
  chunkId: string;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  appliesToAll: boolean;
  document: PanelSource["document"];
}

function matches(o: ObligationItem, q: string): boolean {
  if (!q) return true;
  const hay =
    `${o.clauseRef ?? ""} ${o.headingPath.join(" ")} ${o.text} ${o.document.title}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function ObligationsView({
  entity,
  items,
  error,
  counts,
}: {
  entity: EntityTypeId | null;
  items: ObligationItem[];
  error: string | null;
  counts?: Record<string, number>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [stored, setStored] = useStoredEntity();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ObligationItem | null>(null);
  const [open, setOpen] = useState(false);

  // Arriving without ?entity= : use the entity remembered from the Ask page.
  useEffect(() => {
    if (!entity && stored) router.replace(`${pathname}?entity=${stored}`);
  }, [entity, stored, pathname, router]);

  const choose = (v: EntityTypeId | null) => {
    setStored(v);
    router.push(v ? `${pathname}?entity=${v}` : pathname);
  };

  const filtered = useMemo(() => items.filter((o) => matches(o, query)), [items, query]);
  const groups = useMemo(() => {
    const m = new Map<string, { doc: ObligationItem["document"]; items: ObligationItem[] }>();
    for (const o of filtered) {
      const g = m.get(o.document.id) ?? { doc: o.document, items: [] };
      g.items.push(o);
      m.set(o.document.id, g);
    }
    return [...m.values()];
  }, [filtered]);

  function exportCsv() {
    const csv = toCsv(
      [
        "Document",
        "Document type",
        "Issue date",
        "Clause",
        "Section",
        "Page",
        "Applies to",
        "Obligation text",
        "Source URL",
      ],
      filtered.map((o) => [
        o.document.title,
        docTypeLabel(o.document.docType),
        o.document.issueDate ?? "",
        o.clauseRef ?? "",
        o.headingPath.join(" > "),
        pageLabel(o.page, o.pageEnd),
        o.appliesToAll ? "All regulated entities" : entityLabel(entity ?? ""),
        o.text,
        sourceHref(o.document.sourceUrl, o.page) ?? "",
      ]),
    );
    const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `regpilot-obligations-${entity ?? "all"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
        <EntityPicker
          value={entity}
          onChange={choose}
          allowAll={false}
          counts={counts}
          id="obligations-entity"
        />
        {entity && !error ? (
          <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search obligations (e.g. reporting, KYC, net worth)"
                aria-label="Search obligations"
                className="h-10 rounded-xl pl-8"
              />
            </div>
            <Button
              variant="outline"
              className="h-10 rounded-xl"
              onClick={exportCsv}
              disabled={!filtered.length}
            >
              <Download aria-hidden /> Export CSV
            </Button>
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {error}
        </p>
      ) : !entity ? (
        <div className="rounded-2xl border border-dashed bg-card/50 px-6 py-12 text-center">
          <ListChecks className="mx-auto mb-3 size-8 text-gold" aria-hidden />
          <p className="font-serif text-lg font-semibold text-navy">Pick your entity type</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            RegPilot lists every obligation that applies to it, grouped by regulation, with a link
            to the exact clause. Export it to CSV for your compliance checklist.
          </p>
        </div>
      ) : !items.length ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No obligations tagged for {entityLabel(entity)} in the loaded documents yet.
        </p>
      ) : (
        <>
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <ListChecks className="size-4 text-gold-foreground" aria-hidden />
            <span>
              <span className="font-semibold text-foreground tabular-nums">{filtered.length}</span>
              {filtered.length !== items.length ? ` of ${items.length}` : ""} obligations for{" "}
              <span className="font-medium text-foreground">{entityLabel(entity)}</span> across{" "}
              {groups.length} {groups.length === 1 ? "document" : "documents"}
            </span>
          </p>
          {groups.map(({ doc, items: list }) => {
            const href = sourceHref(doc.sourceUrl);
            return (
              <details
                key={doc.id}
                open
                className="group/doc overflow-hidden rounded-2xl border bg-card shadow-xs"
              >
                <summary className="flex cursor-pointer list-none flex-wrap items-start justify-between gap-2 border-b bg-muted/30 px-4 py-3.5 select-none [&::-webkit-details-marker]:hidden">
                  <div className="flex items-start gap-3">
                    <ChevronDown
                      className="mt-1 size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open/doc:rotate-0"
                      aria-hidden
                    />
                    <div>
                      <h2 className="font-serif text-base leading-snug font-semibold text-navy">
                        {doc.title}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {docTypeLabel(doc.docType)} · Issued {formatDate(doc.issueDate)}
                      </p>
                    </div>
                  </div>
                  <span className="flex items-center gap-3">
                    <span className="rounded-full bg-navy px-2.5 py-0.5 text-xs font-semibold text-gold tabular-nums">
                      {list.length}
                    </span>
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
                  </span>
                </summary>
                <ul className="divide-y">
                  {list.map((o) => (
                    <li key={o.chunkId}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(o);
                          setOpen(true);
                        }}
                        className="group w-full space-y-1.5 px-4 py-3.5 text-left transition-colors hover:bg-accent/50"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-primary/20 bg-primary/5 px-1.5 py-0.5 text-xs font-semibold text-primary">
                            {o.clauseRef ?? "Unnumbered passage"}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {pageLabel(o.page, o.pageEnd)}
                          </span>
                          {o.appliesToAll ? <Badge variant="secondary">All entities</Badge> : null}
                        </span>
                        <span className="line-clamp-3 block text-sm leading-relaxed text-foreground/90">
                          {o.text}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          {!filtered.length ? (
            <p className="text-center text-sm text-muted-foreground">
              No obligations match “{query}”.
            </p>
          ) : null}
        </>
      )}

      <SourcePanel source={selected} quotes={[]} open={open} onOpenChange={setOpen} />
    </div>
  );
}
