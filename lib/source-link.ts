/** Link to the original document, jumping to the page for direct PDF links. */
export function sourceHref(sourceUrl: string | null, page?: number): string | null {
  if (!sourceUrl) return null;
  try {
    const url = new URL(sourceUrl);
    if (!/^https?:$/.test(url.protocol)) return null;
    if (page && /\.pdf$/i.test(url.pathname) && !url.hash) url.hash = `page=${page}`;
    return url.toString();
  } catch {
    return null;
  }
}

export function pageLabel(page: number, pageEnd: number): string {
  return page === pageEnd ? `p. ${page}` : `pp. ${page}–${pageEnd}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "Undated";
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
