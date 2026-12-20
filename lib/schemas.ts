import { z } from "zod";
import { entityTypeSchema } from "./entities";

// ---------------------------------------------------------------------------
// LLM output (structured). Kept free of optional fields / open objects so
// Anthropic native structured outputs accept it.
// `chunk_id` is the short source id shown to the model ("S1".."S8"); code maps
// it back to the chunk UUID after validation, so the model never copies UUIDs.
// ---------------------------------------------------------------------------
export const modelAnswerSchema = z.object({
  answer_summary: z.string(),
  claims: z.array(
    z.object({
      text: z.string(),
      citations: z.array(
        z.object({
          chunk_id: z.string(),
          quote: z.string(),
        }),
      ),
    }),
  ),
  confidence: z.enum(["high", "medium", "low"]),
  not_covered: z.string().nullable(),
});
export type ModelAnswer = z.infer<typeof modelAnswerSchema>;
export type Confidence = ModelAnswer["confidence"];

// ---------------------------------------------------------------------------
// Sources and final answer sent to the client
// ---------------------------------------------------------------------------
export interface SourceDocument {
  id: string;
  slug: string;
  title: string;
  docType: string;
  issueDate: string | null;
  sourceUrl: string | null;
}

export interface RetrievedChunk {
  id: string; // chunk UUID
  documentId: string;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  entityTypes: string[];
  isObligation: boolean;
  score: number;
  document: SourceDocument;
}

/** A retrieved chunk as presented to the model: short id + content. */
export interface PromptSource extends RetrievedChunk {
  sourceId: string; // "S1"
}

export interface AnswerCitation {
  chunkId: string; // UUID
  sourceNumber: number; // 1-based, numbering of `sources` below
  quote: string;
}

export type ClaimKind = "change" | "action";

export interface AnswerClaim {
  text: string;
  /** Only for circular summaries: what changed vs. what to do. */
  kind?: ClaimKind;
  citations: AnswerCitation[];
}

export interface CitedSource {
  number: number;
  chunkId: string;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  document: SourceDocument;
}

export const NOT_FOUND_MESSAGE = "I couldn't find this in the loaded IFSCA documents.";

export interface FinalAnswer {
  status: "answered" | "not_found";
  summary: string | null;
  claims: AnswerClaim[];
  confidence: Confidence;
  notCovered: string | null;
  /** Statements removed because they couldn't be verified against the sources. */
  removedCount: number;
  sources: CitedSource[];
}

// ---------------------------------------------------------------------------
// API input
// ---------------------------------------------------------------------------
export const DEFAULT_MAX_QUESTION_CHARS = 1000;

export function askRequestSchema(maxChars = DEFAULT_MAX_QUESTION_CHARS) {
  return z.object({
    question: z
      .string()
      .trim()
      .min(5, "Question is too short.")
      .max(maxChars, `Question must be at most ${maxChars} characters.`),
    entityType: entityTypeSchema.nullable().default(null),
  });
}
export type AskRequest = z.infer<ReturnType<typeof askRequestSchema>>;

// ---------------------------------------------------------------------------
// Progress events streamed to the UI (NDJSON)
// ---------------------------------------------------------------------------
export type PipelineStage = "searching" | "drafting" | "checking" | "repairing" | "done";

export type AskEvent =
  | { type: "stage"; stage: PipelineStage; attempt?: number }
  | { type: "result"; answer: FinalAnswer }
  | { type: "error"; message: string };
