import type {
  ContactField,
  GrayZoneCase,
  GrayZoneCategory,
  GrayZoneDecision,
  GrayZoneFieldDiff,
  UnifiedContact,
} from "@/types/contact";

const COMPARE_FIELDS: Array<{ field: ContactField; label: string }> = [
  { field: "firstName", label: "Nombre" },
  { field: "lastName", label: "Apellido" },
  { field: "email", label: "Email" },
  { field: "whatsapp", label: "Teléfono" },
  { field: "company", label: "Empresa" },
  { field: "jobTitle", label: "Cargo" },
  { field: "city", label: "Ciudad" },
];

function normText(v?: string): string {
  return (v || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function simpleNameSimilarity(a: string, b: string): number {
  const na = normText(a);
  const nb = normText(b);
  if (!na || !nb) return 1;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  const setA = new Set(na.split(" "));
  const setB = new Set(nb.split(" "));
  let inter = 0;
  for (const w of setA) if (setB.has(w)) inter++;
  return inter / Math.max(setA.size, setB.size);
}

/**
 * Ordena los contactos para que todas las bases seguras ("record") se procesen
 * e indexen primero como Tabla Récord antes que las bases a validar ("untrusted").
 */
export function sortContactsByTrust(contacts: UnifiedContact[]): UnifiedContact[] {
  const records: UnifiedContact[] = [];
  const untrusted: UnifiedContact[] = [];
  for (const c of contacts) {
    if (c.trustLevel === "untrusted") untrusted.push(c);
    else records.push(c);
  }
  return [...records, ...untrusted];
}

function buildFieldDiffs(master: UnifiedContact, incoming: UnifiedContact): {
  conflicts: GrayZoneFieldDiff[];
  enrichments: GrayZoneFieldDiff[];
} {
  const conflicts: GrayZoneFieldDiff[] = [];
  const enrichments: GrayZoneFieldDiff[] = [];

  for (const { field, label } of COMPARE_FIELDS) {
    if (field === "ignore") continue;
    const mVal = String(master[field] ?? "").trim();
    const iVal = String(incoming[field] ?? "").trim();
    if (!iVal) continue;

    if (!mVal) {
      enrichments.push({ field, label, recordValue: "", incomingValue: iVal });
      continue;
    }

    if (field === "whatsapp") {
      // Mismo número en distinto formato (ej. 3751... vs +5493751...) no es conflicto
      const dm = mVal.replace(/\D/g, "").slice(-8);
      const di = iVal.replace(/\D/g, "").slice(-8);
      if (dm && di && dm === di) continue;
    }

    if (field === "firstName" || field === "lastName") {
      if (simpleNameSimilarity(mVal, iVal) >= 0.75) continue;
    } else if (normText(mVal) === normText(iVal)) {
      continue;
    }

    conflicts.push({ field, label, recordValue: mVal, incomingValue: iVal });
  }

  return { conflicts, enrichments };
}

/**
 * Detecta casos de Zona Gris que requieren decisión del usuario y genera una justificación clara.
 */
export function detectGrayZoneCases(contacts: UnifiedContact[]): {
  contacts: UnifiedContact[];
  cases: GrayZoneCase[];
} {
  const cloned = contacts.map((c) => ({ ...c }));
  const byId = new Map<string, UnifiedContact>();
  for (const c of cloned) byId.set(c.id, c);

  const cases: GrayZoneCase[] = [];

  for (const c of cloned) {
    if (c.isDuplicate && c.duplicateOf) {
      const master = byId.get(c.duplicateOf);
      if (!master) continue;

      const { conflicts, enrichments } = buildFieldDiffs(master, c);

      // Caso 3: Coincidencia difusa (sin teléfono ni email exacto)
      if (c.confidence < 95) {
        cases.push({
          id: `gz-${c.id}`,
          category: "fuzzy_match",
          title: `Posible duplicado por similitud (${c.confidence}%)`,
          justification: `Coincidencia aproximada por nombre (${c.confidence}% de similitud) entre '${`${master.firstName} ${master.lastName}`.trim() || master.email}' (${master.source}) y '${`${c.firstName} ${c.lastName}`.trim() || c.email}' (${c.source}), sin teléfono ni email idéntico.`,
          masterContactId: master.id,
          incomingContactId: c.id,
          diffs: [...conflicts, ...enrichments],
          recommendedDecision: "keep_both",
        });
        continue;
      }

      // Caso 1: Conflicto de datos con el maestro / Tabla Récord
      const hasIdentityConflict = conflicts.some(
        (d) => d.field === "firstName" || d.field === "lastName" || d.field === "email"
      );
      if (hasIdentityConflict || conflicts.length > 0) {
        const conflictLabels = conflicts.map((d) => d.label).join(", ");
        cases.push({
          id: `gz-${c.id}`,
          category: "data_conflict",
          title: `Conflicto de datos (${conflictLabels})`,
          justification: `El registro de '${c.source}' coincide con la Tabla Récord ('${master.source}') por teléfono o email, pero contradice ${conflictLabels}. Se protegió el dato original del Récord.`,
          masterContactId: master.id,
          incomingContactId: c.id,
          diffs: [...conflicts, ...enrichments],
          recommendedDecision: "keep_record",
        });
        continue;
      }

      // Caso 2: Enriquecimiento propuesto desde una base a validar ("untrusted")
      if (master.trustLevel !== "untrusted" && c.trustLevel === "untrusted" && enrichments.length > 0) {
        const labels = enrichments.map((d) => d.label).join(", ");
        cases.push({
          id: `gz-${c.id}`,
          category: "untrusted_enrichment",
          title: `Base a validar propone completar ${labels}`,
          justification: `Coincide con tu Tabla Récord (${master.whatsapp || master.email}) y propone completar campos vacíos (${labels}) desde la base a validar '${c.source}'.`,
          masterContactId: master.id,
          incomingContactId: c.id,
          diffs: enrichments,
          recommendedDecision: "accept_merge",
        });
        continue;
      }

      // Coincidencia limpia entre untrusted y record -> marcar como validado por récord
      if (master.trustLevel !== "untrusted" && c.trustLevel === "untrusted") {
        master.validatedByRecord = true;
      }
      continue;
    }

    // Contactos únicos que podrían estar en zona gris
    if (!c.isDuplicate) {
      // Caso 5: Teléfono dudoso / inválido
      if (c.whatsapp && c.phoneValid === false) {
        cases.push({
          id: `gz-${c.id}`,
          category: "ambiguous_phone",
          title: `Teléfono dudoso o sin país claro`,
          justification: `El teléfono '${c.whatsapp}' en '${c.source}' no pudo validarse con certeza para ningún país y requiere revisión.`,
          incomingContactId: c.id,
          diffs: [{ field: "whatsapp", label: "Teléfono", recordValue: "", incomingValue: c.whatsapp }],
          recommendedDecision: "discard_incoming",
        });
        continue;
      }

      // Caso 4: Contacto nuevo de base sucia sin nombre ni email
      if (c.trustLevel === "untrusted" && !c.firstName && !c.lastName && !c.email) {
        cases.push({
          id: `gz-${c.id}`,
          category: "untrusted_bare_contact",
          title: `Número suelto en base a validar`,
          justification: `Número suelto (${c.whatsapp}) en la base a validar '${c.source}' que no figura en tu Tabla Récord y no tiene nombre ni email.`,
          incomingContactId: c.id,
          diffs: [{ field: "whatsapp", label: "Teléfono", recordValue: "", incomingValue: c.whatsapp }],
          recommendedDecision: "discard_incoming",
        });
      }
    }
  }

  return { contacts: cloned, cases };
}

/**
 * Aplica una decisión de 1-click sobre un caso individual de Zona Gris.
 */
export function applyGrayZoneDecision(
  contacts: UnifiedContact[],
  grayCase: GrayZoneCase,
  decision: GrayZoneDecision
): { contacts: UnifiedContact[]; updatedCase: GrayZoneCase } {
  const cloned = contacts.map((c) => ({ ...c }));
  const byId = new Map<string, UnifiedContact>();
  for (const c of cloned) byId.set(c.id, c);

  const master = grayCase.masterContactId ? byId.get(grayCase.masterContactId) : undefined;
  const incoming = byId.get(grayCase.incomingContactId);

  if (incoming) {
    switch (decision) {
      case "keep_record": {
        incoming.isDuplicate = true;
        if (master) {
          incoming.duplicateOf = master.id;
          master.validatedByRecord = true;
        }
        break;
      }
      case "accept_merge": {
        if (master) {
          for (const diff of grayCase.diffs) {
            if (diff.field !== "ignore" && !diff.recordValue && diff.incomingValue) {
              (master as unknown as Record<string, unknown>)[diff.field] = diff.incomingValue;
            }
          }
          master.validatedByRecord = true;
          incoming.duplicateOf = master.id;
        }
        incoming.isDuplicate = true;
        break;
      }
      case "replace_with_new": {
        if (master) {
          for (const diff of grayCase.diffs) {
            if (diff.field !== "ignore" && diff.incomingValue) {
              (master as unknown as Record<string, unknown>)[diff.field] = diff.incomingValue;
            }
          }
          incoming.duplicateOf = master.id;
        }
        incoming.isDuplicate = true;
        break;
      }
      case "keep_both": {
        incoming.isDuplicate = false;
        incoming.duplicateOf = undefined;
        break;
      }
      case "discard_incoming": {
        incoming.isDuplicate = true;
        break;
      }
    }
  }

  return {
    contacts: cloned,
    updatedCase: { ...grayCase, resolvedDecision: decision },
  };
}

/**
 * Aplica una decisión masiva con 1-click sobre todos los casos pendientes (o filtrados por categoría).
 */
export function applyBulkGrayZoneDecision(
  contacts: UnifiedContact[],
  cases: GrayZoneCase[],
  mode: GrayZoneDecision | "recommended",
  categoryFilter?: GrayZoneCategory
): { contacts: UnifiedContact[]; cases: GrayZoneCase[] } {
  let currentContacts = contacts;
  const updatedCases: GrayZoneCase[] = [];

  for (const grayCase of cases) {
    if (grayCase.resolvedDecision || (categoryFilter && grayCase.category !== categoryFilter)) {
      updatedCases.push(grayCase);
      continue;
    }
    const decision = mode === "recommended" ? grayCase.recommendedDecision : mode;
    const res = applyGrayZoneDecision(currentContacts, grayCase, decision);
    currentContacts = res.contacts;
    updatedCases.push(res.updatedCase);
  }

  return { contacts: currentContacts, cases: updatedCases };
}
