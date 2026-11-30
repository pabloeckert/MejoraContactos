/**
 * useDedup — Deduplication logic using Web Workers for large datasets
 * with mutual field enrichment for surviving contacts.
 */

import { useCallback } from "react";
import { enrichContactRecord } from "@/lib/dedup";
import { runDedupInWorker } from "@/workers/useWorkerPipeline";
import type { UnifiedContact, ProcessingLog } from "@/types/contact";

interface UseDedupOptions {
  addLog: (type: ProcessingLog["type"], message: string) => void;
}

export function useDedup(options: UseDedupOptions) {
  const { addLog } = options;

  const deduplicate = useCallback(
    async (contacts: UnifiedContact[]): Promise<UnifiedContact[]> => {
      addLog("info", "Detectando duplicados con índice hash O(n)...");
      const result: UnifiedContact[] = [];
      const byId = new Map<string, UnifiedContact>();
      for (const c of contacts) byId.set(c.id, c);

      const dedupResults = await runDedupInWorker(
        contacts as unknown as Record<string, string>[],
        (processed, total) => {
          if (processed % 10000 === 0) addLog("info", `Dedup: ${processed.toLocaleString()}/${total.toLocaleString()}`);
        }
      );

      for (let i = 0; i < contacts.length; i++) {
        const contact = contacts[i];
        const dedupResult = dedupResults[i];
        contact.isDuplicate = dedupResult.isDuplicate;
        contact.duplicateOf = dedupResult.duplicateOf;
        contact.confidence = dedupResult.confidence;
        if (dedupResult.isDuplicate && dedupResult.duplicateOf) {
          const master = byId.get(dedupResult.duplicateOf);
          // Solo enriquecer automáticamente cuando ambos registros provienen de bases seguras (Tabla Récord).
          // Si el entrante es "untrusted", el usuario decidirá en el panel de Zona Gris.
          if (master && master.trustLevel !== "untrusted" && contact.trustLevel !== "untrusted") {
            enrichContactRecord(master, contact);
          }
        }
        result.push(contact);
      }

      return result;
    },
    [addLog]
  );

  return { deduplicate };
}
