import { describe, it, expect } from "vitest";
import { DedupIndex, canonicalPhoneDedupKey, enrichContactRecord } from "@/lib/dedup";

describe("DedupIndex", () => {
  it("should detect exact email duplicates", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "juan@gmail.com", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "Juan", lastName: "García", email: "juan@gmail.com", whatsapp: "" });
    expect(result.isDuplicate).toBe(true);
    expect(result.duplicateOf).toBe("1");
    expect(result.confidence).toBe(100);
  });

  it("should detect email case-insensitive", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "Juan@Gmail.COM", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "Pedro", lastName: "López", email: "juan@gmail.com", whatsapp: "" });
    expect(result.isDuplicate).toBe(true);
  });

  it("should detect phone duplicates by last 7 digits", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "", whatsapp: "+5491155551234" });
    const result = index.add({ id: "2", firstName: "Juan", lastName: "García", email: "", whatsapp: "+54 9 11 5555-1234" });
    expect(result.isDuplicate).toBe(true);
    expect(result.confidence).toBe(95);
  });

  it("should not detect duplicate for different phones and names", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "", whatsapp: "+5491155551234" });
    const result = index.add({ id: "2", firstName: "Pedro", lastName: "Martínez", email: "", whatsapp: "+5491155559999" });
    expect(result.isDuplicate).toBe(false);
  });

  it("should detect fuzzy name duplicates", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "Juan", lastName: "García", email: "", whatsapp: "" });
    expect(result.isDuplicate).toBe(true);
    expect(result.confidence).toBeGreaterThanOrEqual(88);
  });

  it("should not detect duplicate for different names", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "María", lastName: "López", email: "", whatsapp: "" });
    expect(result.isDuplicate).toBe(false);
  });

  it("should handle empty contacts", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "", lastName: "", email: "", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "", lastName: "", email: "", whatsapp: "" });
    expect(result.isDuplicate).toBe(false);
  });

  it("should track size correctly", () => {
    const index = new DedupIndex();
    expect(index.size).toBe(0);
    index.add({ id: "1", firstName: "A", lastName: "B", email: "a@b.com", whatsapp: "" });
    expect(index.size).toBe(1);
    index.add({ id: "2", firstName: "C", lastName: "D", email: "c@d.com", whatsapp: "" });
    expect(index.size).toBe(2);
  });

  it("should not count duplicates in size", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "A", lastName: "B", email: "a@b.com", whatsapp: "" });
    index.add({ id: "2", firstName: "A", lastName: "B", email: "a@b.com", whatsapp: "" });
    expect(index.size).toBe(1);
  });

  it("should clear all indexes", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "A", lastName: "B", email: "a@b.com", whatsapp: "" });
    index.clear();
    expect(index.size).toBe(0);
    const result = index.add({ id: "2", firstName: "A", lastName: "B", email: "a@b.com", whatsapp: "" });
    expect(result.isDuplicate).toBe(false);
  });

  it("should handle phone with less than 7 digits", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "A", lastName: "B", email: "", whatsapp: "12345" });
    const result = index.add({ id: "2", firstName: "A", lastName: "B", email: "", whatsapp: "12345" });
    // Phones with < 7 digits are not indexed, so no phone duplicate
    expect(result.isDuplicate).toBe(false);
  });

  it("should detect duplicate via email even if names differ", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "shared@company.com", whatsapp: "" });
    const result = index.add({ id: "2", firstName: "Pedro", lastName: "Martínez", email: "shared@company.com", whatsapp: "" });
    expect(result.isDuplicate).toBe(true);
    expect(result.confidence).toBe(100);
  });

  it("should detect duplicate via phone even if names and emails differ", () => {
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "Juan", lastName: "García", email: "juan@test.com", whatsapp: "+5491155551234" });
    const result = index.add({ id: "2", firstName: "Pedro", lastName: "Martínez", email: "pedro@test.com", whatsapp: "+5491155551234" });
    expect(result.isDuplicate).toBe(true);
    expect(result.confidence).toBe(95);
  });

  it("matches canonical phone key between local 10-digit and +549 E.164", () => {
    expect(canonicalPhoneDedupKey("3751505425")).toBe("3751505425");
    expect(canonicalPhoneDedupKey("+5493751505425")).toBe("3751505425");
    const index = new DedupIndex();
    index.add({ id: "1", firstName: "", lastName: "", email: "", whatsapp: "3751505425" });
    const result = index.add({ id: "2", firstName: "María", lastName: "Silva", email: "maria@empresa.com", whatsapp: "+5493751505425" });
    expect(result.isDuplicate).toBe(true);
    expect(result.duplicateOf).toBe("1");
  });

  it("enriches a phone-only master with data from a richer duplicate via registerDuplicate", () => {
    const index = new DedupIndex();
    const master = {
      id: "1",
      firstName: "",
      lastName: "",
      email: "",
      whatsapp: "+5493751505425",
      company: "",
      jobTitle: "",
      city: "",
      notes: "campana.txt",
    };
    index.add(master);

    const richDuplicate = {
      id: "2",
      firstName: "Carlos",
      lastName: "Gómez",
      email: "carlos@acme.com",
      whatsapp: "3751505425",
      company: "ACME",
      jobTitle: "Director",
      city: "Posadas",
      notes: "evento.xlsx",
    };
    const res = index.add(richDuplicate);
    expect(res.isDuplicate).toBe(true);
    expect(res.duplicateOf).toBe("1");
    expect(master.firstName).toBe("Carlos");
    expect(master.lastName).toBe("Gómez");
    expect(master.email).toBe("carlos@acme.com");
    expect(master.company).toBe("ACME");
    expect(master.jobTitle).toBe("Director");
    expect(master.city).toBe("Posadas");
    expect(master.notes).toBe("campana.txt");

    // Newly enriched email must now be indexed for future duplicates
    const emailDup = index.add({
      id: "3",
      firstName: "Carlos",
      lastName: "Gómez",
      email: "carlos@acme.com",
      whatsapp: "",
    });
    expect(emailDup.isDuplicate).toBe(true);
    expect(emailDup.duplicateOf).toBe("1");
  });

  it("enrichContactRecord does not overwrite existing non-empty fields", () => {
    const target = { id: "1", firstName: "Ana", lastName: "", email: "ana@a.com", whatsapp: "" };
    const source = { id: "2", firstName: "Otro", lastName: "Pérez", email: "otro@b.com", whatsapp: "", company: "Beta" };
    enrichContactRecord(target, source);
    expect(target.firstName).toBe("Ana");
    expect(target.lastName).toBe("Pérez");
    expect(target.email).toBe("ana@a.com");
    expect((target as { company?: string }).company).toBe("Beta");
  });
});
