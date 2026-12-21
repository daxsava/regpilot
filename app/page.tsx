import { AskView, type HomeStats } from "@/components/ask/ask-view";
import { corpusStats, latestEvalRun } from "@/lib/data";
import { DEFAULT_MAX_QUESTION_CHARS } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export default async function AskPage() {
  const max = Number(process.env.MAX_QUESTION_CHARS) || DEFAULT_MAX_QUESTION_CHARS;
  const [corpus, evalRun] = await Promise.all([corpusStats(), latestEvalRun()]);
  const m = evalRun.ok ? evalRun.data?.metrics : undefined;
  const stats: HomeStats | null =
    corpus.ok && corpus.data.documents > 0
      ? {
          ...corpus.data,
          citationValidity: m?.citationValidityShown ?? null,
          evalQuestions: m?.questionCount ?? null,
        }
      : null;
  return <AskView maxChars={max} stats={stats} />;
}
