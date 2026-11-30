/**
 * Web Worker for CPU-intensive pipeline operations.
 * Reuses the exact ruleClean and DedupIndex implementations from src/lib
 * so main-thread and worker results are 100% consistent for 50K+ records.
 */

import { ruleClean, type CleanResult } from "../lib/rule-cleaner";
import { DedupIndex } from "../lib/dedup";

interface WorkerRequest {
  type: "ruleClean" | "dedup";
  contacts: Array<Record<string, string>>;
  defaultCountry?: string;
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { type, contacts } = e.data;

  try {
    if (type === "ruleClean") {
      const cleaned: CleanResult[] = [];
      const aiIndices: number[] = [];
      const BATCH_SIZE = 5000;

      for (let i = 0; i < contacts.length; i++) {
        const result = ruleClean(contacts[i]);
        cleaned.push(result);
        if (result.needsAI) aiIndices.push(i);

        if (i % BATCH_SIZE === 0 && i > 0) {
          (self as unknown as Worker).postMessage({
            type: "progress",
            processed: i,
            total: contacts.length,
          });
        }
      }

      (self as unknown as Worker).postMessage({
        type: "ruleClean:done",
        cleaned,
        aiIndices,
      });
    }

    if (type === "dedup") {
      const dedupIndex = new DedupIndex();
      const results: Array<{ id: string; isDuplicate: boolean; duplicateOf?: string; confidence: number }> = [];
      const BATCH_SIZE = 5000;

      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const dedupResult = dedupIndex.add({
          id: c.id || String(i),
          firstName: c.firstName || "",
          lastName: c.lastName || "",
          email: c.email || "",
          whatsapp: c.whatsapp || "",
          company: c.company || "",
          jobTitle: c.jobTitle || "",
          city: c.city || "",
          notes: c.notes || "",
          origin: c.origin || "",
          trustLevel: c.trustLevel === "untrusted" ? "untrusted" : "record",
        });
        results.push({
          id: c.id || String(i),
          ...dedupResult,
        });

        if (i % BATCH_SIZE === 0 && i > 0) {
          (self as unknown as Worker).postMessage({
            type: "progress",
            processed: i,
            total: contacts.length,
          });
        }
      }

      (self as unknown as Worker).postMessage({
        type: "dedup:done",
        results,
      });
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({
      type: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
