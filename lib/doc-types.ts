/** Display labels for document types. Plain module: usable from server and client components. */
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
