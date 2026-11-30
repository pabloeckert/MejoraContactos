import { describe, it, expect } from "vitest";
import {
  sortContactsByTrust,
  detectGrayZoneCases,
  applyGrayZoneDecision,
  applyBulkGrayZoneDecision,
} from "@/lib/gray-zone";
import type { UnifiedContact } from "@/types/contact";

function makeContact(overrides: Partial<UnifiedContact>): UnifiedContact {
  return {
    id: "c1",
    firstName: "",
    lastName: "",
    whatsapp: "",
    company: "",
    jobTitle: "",
    email: "",
    source: "base.xlsx",
    isDuplicate: false,
    confidence: 100,
    aiCleaned: false,
    trustLevel: "record",
    ...overrides,
  };
}

describe("Tabla Récord & Zona Gris", () => {
  it("prioritizes record contacts before untrusted contacts regardless of upload order", () => {
    const dirty = makeContact({ id: "u1", firstName: "Sucia", trustLevel: "untrusted" });
    const safe = makeContact({ id: "r1", firstName: "Segura", trustLevel: "record" });
    const sorted = sortContactsByTrust([dirty, safe]);
    expect(sorted.map((c) => c.id)).toEqual(["r1", "u1"]);
  });

  it("detects data_conflict when untrusted row contradicts record name or email", () => {
    const master = makeContact({
      id: "m1",
      firstName: "Carlos",
      lastName: "Gómez",
      email: "carlos@empresa.com",
      whatsapp: "+5493764112233",
      source: "segura.xlsx",
      trustLevel: "record",
    });
    const incoming = makeContact({
      id: "d1",
      firstName: "Pedro",
      lastName: "Ramírez",
      email: "pedro@otro.com",
      whatsapp: "+5493764112233",
      source: "sucia.csv",
      trustLevel: "untrusted",
      isDuplicate: true,
      duplicateOf: "m1",
      confidence: 95,
    });

    const { cases } = detectGrayZoneCases([master, incoming]);
    expect(cases).toHaveLength(1);
    expect(cases[0].category).toBe("data_conflict");
    expect(cases[0].recommendedDecision).toBe("keep_record");
    expect(cases[0].justification).toContain("segura.xlsx");
    expect(cases[0].justification).toContain("sucia.csv");
  });

  it("detects untrusted_enrichment when untrusted duplicate proposes filling empty fields", () => {
    const master = makeContact({
      id: "m1",
      firstName: "Ana",
      lastName: "Silva",
      whatsapp: "+5493764998877",
      source: "segura.xlsx",
      trustLevel: "record",
    });
    const incoming = makeContact({
      id: "d1",
      firstName: "Ana",
      lastName: "Silva",
      whatsapp: "+5493764998877",
      email: "ana@silva.com",
      company: "Estudio Silva",
      source: "evento_externo.xlsx",
      trustLevel: "untrusted",
      isDuplicate: true,
      duplicateOf: "m1",
      confidence: 95,
    });

    const { contacts, cases } = detectGrayZoneCases([master, incoming]);
    expect(cases).toHaveLength(1);
    expect(cases[0].category).toBe("untrusted_enrichment");
    expect(cases[0].recommendedDecision).toBe("accept_merge");

    const { contacts: afterAccept, updatedCase } = applyGrayZoneDecision(
      contacts,
      cases[0],
      "accept_merge"
    );
    expect(updatedCase.resolvedDecision).toBe("accept_merge");
    const updatedMaster = afterAccept.find((c) => c.id === "m1")!;
    expect(updatedMaster.email).toBe("ana@silva.com");
    expect(updatedMaster.company).toBe("Estudio Silva");
    expect(updatedMaster.validatedByRecord).toBe(true);
  });

  it("detects untrusted_bare_contact for phone-only numbers from untrusted files", () => {
    const bare = makeContact({
      id: "u1",
      whatsapp: "+5493764000111",
      source: "campana_sucia.txt",
      trustLevel: "untrusted",
      phoneValid: true,
    });

    const { contacts, cases } = detectGrayZoneCases([bare]);
    expect(cases).toHaveLength(1);
    expect(cases[0].category).toBe("untrusted_bare_contact");
    expect(cases[0].recommendedDecision).toBe("discard_incoming");

    const { contacts: afterDiscard } = applyGrayZoneDecision(
      contacts,
      cases[0],
      "discard_incoming"
    );
    expect(afterDiscard[0].isDuplicate).toBe(true);
  });

  it("detects ambiguous_phone when phoneValid is false", () => {
    const badPhone = makeContact({
      id: "p1",
      firstName: "Luis",
      whatsapp: "1234567",
      phoneValid: false,
      source: "raro.csv",
    });
    const { cases } = detectGrayZoneCases([badPhone]);
    expect(cases).toHaveLength(1);
    expect(cases[0].category).toBe("ambiguous_phone");
  });

  it("applies bulk decisions across all pending cases or filtered by category", () => {
    const m1 = makeContact({
      id: "m1",
      firstName: "Ana",
      whatsapp: "+5493764998877",
      trustLevel: "record",
    });
    const d1 = makeContact({
      id: "d1",
      firstName: "Ana",
      whatsapp: "+5493764998877",
      email: "ana@test.com",
      trustLevel: "untrusted",
      isDuplicate: true,
      duplicateOf: "m1",
      confidence: 95,
    });
    const u1 = makeContact({
      id: "u1",
      whatsapp: "+5493764111222",
      trustLevel: "untrusted",
      phoneValid: true,
    });

    const { contacts, cases } = detectGrayZoneCases([m1, d1, u1]);
    expect(cases).toHaveLength(2);

    const bulkRes = applyBulkGrayZoneDecision(contacts, cases, "recommended");
    expect(bulkRes.cases.every((c) => Boolean(c.resolvedDecision))).toBe(true);
    expect(bulkRes.contacts.find((c) => c.id === "m1")?.email).toBe("ana@test.com");
    expect(bulkRes.contacts.find((c) => c.id === "u1")?.isDuplicate).toBe(true);
  });
});
