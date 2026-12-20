import { AskView } from "@/components/ask/ask-view";
import { PageHeader } from "@/components/page-header";
import { DEFAULT_MAX_QUESTION_CHARS } from "@/lib/schemas";

export default function AskPage() {
  const max = Number(process.env.MAX_QUESTION_CHARS) || DEFAULT_MAX_QUESTION_CHARS;
  return (
    <>
      <PageHeader
        title="Ask about IFSCA regulations"
        description="Plain-English answers in which every statement cites the exact regulation and clause. If the loaded documents don't cover it, RegPilot says so."
      />
      <AskView maxChars={max} />
    </>
  );
}
