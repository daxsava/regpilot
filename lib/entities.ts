import { z } from "zod";

/**
 * Fixed list of IFSC entity types RegPilot understands.
 * Chunks are tagged with these ids at ingestion time; `all` means the clause
 * applies to every regulated entity (e.g. general AML/KYC provisions).
 */
export const ENTITY_TYPES = [
  {
    id: "fund_management_entity",
    label: "Fund Management Entity (FME)",
    short: "FME",
  },
  { id: "ifsc_banking_unit", label: "IFSC Banking Unit (IBU)", short: "IBU" },
  {
    id: "broker_dealer",
    label: "Broker-Dealer / Capital Market Intermediary",
    short: "Broker-Dealer",
  },
  { id: "fintech_entity", label: "FinTech Entity", short: "FinTech" },
  { id: "insurance_office", label: "IFSC Insurance Office (IIO)", short: "Insurance" },
  { id: "finance_company", label: "Finance Company / Finance Unit", short: "Finance Co." },
  {
    id: "market_infrastructure",
    label: "Market Infrastructure Institution (Exchange / Clearing / Depository)",
    short: "MII",
  },
] as const;

export type EntityTypeId = (typeof ENTITY_TYPES)[number]["id"];

export const ENTITY_IDS = ENTITY_TYPES.map((e) => e.id) as [EntityTypeId, ...EntityTypeId[]];

/** Tag values a chunk may carry: a specific entity type, or `all`. */
export const ENTITY_TAGS = [...ENTITY_IDS, "all"] as const;
export type EntityTag = (typeof ENTITY_TAGS)[number];

export const entityTypeSchema = z.enum(ENTITY_IDS);
export const entityTagSchema = z.enum(ENTITY_TAGS as unknown as [EntityTag, ...EntityTag[]]);

export function entityLabel(id: string): string {
  if (id === "all") return "All regulated entities";
  return ENTITY_TYPES.find((e) => e.id === id)?.label ?? id;
}

export function isEntityTypeId(value: unknown): value is EntityTypeId {
  return typeof value === "string" && (ENTITY_IDS as readonly string[]).includes(value);
}
