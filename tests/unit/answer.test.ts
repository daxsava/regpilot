import { describe, expect, it, vi } from "vitest";
import type { ModelMessage } from "ai";
import { AnswerSchemaError, answerWithValidation, type GenerateAnswer } from "@/lib/answer";
import { NOT_FOUND_MESSAGE, type AskEvent, type ModelAnswer } from "@/lib/schemas";
import { CHUNKS, clone, REFUSAL_ANSWER, VALID_ANSWER } from "../fixtures/sources";

const usage = { inputTokens: 1000, outputTokens: 200 };

/** A generator that returns the scripted outputs in order and records the messages it saw. */
function scripted(...outputs: (ModelAnswer | Error)[]) {
  const calls: ModelMessage[][] = [];
  const generate = vi.fn<GenerateAnswer>(async ({ messages }) => {
    calls.push(structuredClone(messages));
    const next = outputs[Math.min(calls.length - 1, outputs.length - 1)];
    if (next instanceof Error) throw next;
    return { object: clone(next), usage };
  });
  return { generate, calls };
}

const input = {
  question: "What net worth does an FME need?",
  entityType: "fund_management_entity",
  chunks: CHUNKS,
};

function badQuote(): ModelAnswer {
  const a = clone(VALID_ANSWER);
  a.claims[0].citations[0].quote = "an applicant must hold capital of half a million dollars";
  return a;
}

function lastUserText(messages: ModelMessage[]): string {
  const m = messages[messages.length - 1];
  return typeof m.content === "string" ? m.content : JSON.stringify(m.content);
}

describe("answerWithValidation", () => {
  it("returns a valid first draft without repairing", async () => {
    const { generate } = scripted(VALID_ANSWER);
    const { answer, trace } = await answerWithValidation(input, generate);

    expect(generate).toHaveBeenCalledTimes(1);
    expect(trace).toMatchObject({
      firstPassValid: true,
      finalValid: true,
      repairAttempts: 0,
      removedCount: 0,
    });
    expect(answer.status).toBe("answered");
    expect(answer.confidence).toBe("high");
    expect(answer.claims).toHaveLength(2);
    expect(trace.usage).toEqual(usage);
  });

  it("maps short source ids to chunk UUIDs and numbers sources by first citation", async () => {
    const a = clone(VALID_ANSWER);
    a.claims.reverse();
    a.claims.push({
      text: "IBUs must file a monthly return within 7 days of month end.",
      citations: [
        { chunk_id: "S3", quote: "Every IBU shall submit a monthly return within 7 days" },
      ],
    });
    const { answer } = await answerWithValidation(input, scripted(a).generate);

    expect(answer.sources.map((s) => [s.number, s.chunkId, s.clauseRef])).toEqual([
      [1, CHUNKS[0].id, "Regulation 5(2)"],
      [2, CHUNKS[2].id, "Para 3.1"],
    ]);
    expect(answer.claims[2].citations[0]).toMatchObject({ chunkId: CHUNKS[2].id, sourceNumber: 2 });
    expect(answer.sources[1].document.title).toBe(CHUNKS[2].document.title);
  });

  it("sends the exact validation errors back and accepts a repaired answer", async () => {
    const { generate, calls } = scripted(badQuote(), VALID_ANSWER);
    const { answer, trace } = await answerWithValidation(input, generate);

    expect(generate).toHaveBeenCalledTimes(2);
    expect(trace).toMatchObject({
      firstPassValid: false,
      finalValid: true,
      repairAttempts: 1,
      removedCount: 0,
    });
    expect(trace.attempts.map((a) => a.valid)).toEqual([false, true]);

    const repairMessages = calls[1];
    expect(repairMessages).toHaveLength(3);
    expect(repairMessages[1].role).toBe("assistant");
    expect(repairMessages[1].content).toContain("half a million dollars");
    const repairPrompt = lastUserText(repairMessages);
    expect(repairPrompt).toContain(
      'Claim 1, citation 1: quote "an applicant must hold capital of half a million dollars" was not found in S1',
    );
    expect(answer.removedCount).toBe(0);
    expect(trace.usage).toEqual({ inputTokens: 2000, outputTokens: 400 });
  });

  it("stops after maxRepairs and prunes what is still invalid", async () => {
    const a = badQuote(); // claim 1 invalid, claim 2 valid
    const { generate } = scripted(a, a, a, a);
    const { answer, trace } = await answerWithValidation(input, generate);

    expect(generate).toHaveBeenCalledTimes(3); // draft + 2 repairs
    expect(trace).toMatchObject({ finalValid: false, repairAttempts: 2, removedCount: 1 });
    expect(answer.status).toBe("answered");
    expect(answer.removedCount).toBe(1);
    expect(answer.claims.map((c) => c.text)).toEqual([VALID_ANSWER.claims[1].text]);
    expect(answer.confidence).toBe("medium"); // downgraded from high after removal
    expect(trace.validationErrors.map((e) => e.code)).toContain("quote_not_found");
  });

  it("honours a custom maxRepairs", async () => {
    const { generate } = scripted(badQuote());
    await answerWithValidation(input, generate, { maxRepairs: 0 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("returns not_found when nothing can be verified", async () => {
    const a = clone(VALID_ANSWER);
    a.claims = a.claims.map((c) => ({
      ...c,
      citations: [{ chunk_id: "S9", quote: c.citations[0].quote }],
    }));
    const { answer, trace } = await answerWithValidation(input, scripted(a).generate);

    expect(answer).toMatchObject({
      status: "not_found",
      summary: NOT_FOUND_MESSAGE,
      claims: [],
      removedCount: 2,
    });
    expect(trace.removedCount).toBe(2);
  });

  it("passes through a model refusal as not_found with the gap explained", async () => {
    const { answer, trace } = await answerWithValidation(input, scripted(REFUSAL_ANSWER).generate);
    expect(trace.firstPassValid).toBe(true);
    expect(answer).toMatchObject({
      status: "not_found",
      removedCount: 0,
      notCovered: REFUSAL_ANSWER.not_covered,
    });
  });

  it("does not call the model when retrieval found nothing", async () => {
    const { generate } = scripted(VALID_ANSWER);
    const { answer } = await answerWithValidation({ ...input, chunks: [] }, generate);
    expect(generate).not.toHaveBeenCalled();
    expect(answer.status).toBe("not_found");
  });

  it("repairs after a schema (JSON) failure", async () => {
    const { generate, calls } = scripted(
      new AnswerSchemaError("no object", '{"answer_summary": "trunc', {
        inputTokens: 10,
        outputTokens: 5,
      }),
      VALID_ANSWER,
    );
    const { answer, trace } = await answerWithValidation(input, generate);

    expect(trace.attempts[0].errorCodes).toEqual(["schema"]);
    expect(lastUserText(calls[1])).toContain("not valid JSON");
    expect(answer.status).toBe("answered");
    expect(trace.usage.inputTokens).toBe(1010);
  });

  it("propagates non-schema errors (e.g. API outage)", async () => {
    const { generate } = scripted(new Error("503 overloaded"));
    await expect(answerWithValidation(input, generate)).rejects.toThrow("503 overloaded");
  });

  it("uses the best attempt when a later repair is worse", async () => {
    const better = badQuote(); // 1 keepable claim
    const worse = clone(VALID_ANSWER); // 0 keepable claims
    worse.claims = worse.claims.map((c) => ({ ...c, citations: [] }));
    const { answer } = await answerWithValidation(input, scripted(better, worse, worse).generate);
    expect(answer.claims.map((c) => c.text)).toEqual([VALID_ANSWER.claims[1].text]);
  });

  it("removes an unsupported summary but keeps verified claims", async () => {
    const a = clone(VALID_ANSWER);
    a.answer_summary = "Regulation 99 also applies.";
    const { answer } = await answerWithValidation(input, scripted(a).generate, { maxRepairs: 0 });
    expect(answer.summary).toBeNull();
    expect(answer.claims).toHaveLength(2);
  });

  it("emits progress events in order", async () => {
    const events: AskEvent[] = [];
    await answerWithValidation(input, scripted(badQuote(), VALID_ANSWER).generate, {
      onEvent: (e) => events.push(e),
    });
    expect(
      events.map((e) => (e.type === "stage" ? `${e.stage}${e.attempt ?? ""}` : e.type)),
    ).toEqual(["drafting1", "checking1", "repairing2", "checking2", "done"]);
  });
});
