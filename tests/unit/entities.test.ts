import { describe, expect, it } from "vitest";
import { ENTITY_IDS, entityLabel, entityTagSchema, isEntityTypeId } from "@/lib/entities";

describe("entities", () => {
  it("has unique ids", () => {
    expect(new Set(ENTITY_IDS).size).toBe(ENTITY_IDS.length);
  });

  it("accepts `all` as a tag but not as an entity type", () => {
    expect(entityTagSchema.safeParse("all").success).toBe(true);
    expect(isEntityTypeId("all")).toBe(false);
    expect(isEntityTypeId("ifsc_banking_unit")).toBe(true);
  });

  it("labels unknown ids with the id itself", () => {
    expect(entityLabel("all")).toBe("All regulated entities");
    expect(entityLabel("nope")).toBe("nope");
  });
});
