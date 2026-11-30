import { handleParseError } from "./error-handler";
import type { ParsedFile, RawContact } from "@/types/contact";

const IGNORED_CAMPAIGN_TOKENS = new Set([
  "sent",
  "pending",
  "failed",
  "delivered",
  "read",
  "n/a",
  "na",
  "-",
  "--",
  "ok",
  "si",
  "no",
  "mc",
  "administrador",
]);

const TEMPLATE_MARKERS = [
  "[[firstname]]",
  "<script",
  "data-preference-id",
  "league spartan variable font",
];

function looksLikeTemplateOrCode(text: string): boolean {
  const sample = text.slice(0, 4000).toLowerCase();
  return TEMPLATE_MARKERS.some((marker) => sample.includes(marker));
}

function isPhoneToken(token: string): boolean {
  const t = token.trim();
  if (!t || /@/.test(t) || /[a-zA-Z]{2,}/.test(t)) return false;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 && /^\+?[\d\s\-().]+$/.test(t);
}

function isEmailToken(token: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token.trim());
}

/**
 * Parsea líneas sin fila de encabezados (ej. listas de campaña WhatsApp:
 * "Nombre,+5493755...,Sent", "N/A,+549...,Pending", "549,3765391323" o teléfonos puros por línea).
 */
export function parseHeaderlessLines(text: string): RawContact[] {
  const rows: RawContact[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Caso 1: línea con solo un teléfono
    if (isPhoneToken(line)) {
      rows.push({ Phone: line });
      continue;
    }

    // Caso 2: línea delimitada por coma, punto y coma o tabulación
    const delim = line.includes("\t") ? "\t" : line.includes(";") ? ";" : line.includes(",") ? "," : null;
    if (!delim) continue;

    const tokens = line.split(delim).map((t) => t.trim());
    let phone = "";
    let email = "";
    const nameParts: string[] = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) continue;
      const low = tok.toLowerCase();

      if (isEmailToken(tok)) {
        if (!email) email = tok;
        continue;
      }

      // Código de país separado del número (ej. "549", "3765391323")
      if (/^(54|549|595|55|598)$/.test(tok) && i + 1 < tokens.length) {
        const nextDigits = tokens[i + 1].replace(/\D/g, "");
        if (nextDigits.length >= 7 && nextDigits.length <= 12) {
          if (!phone) phone = `+${tok}${nextDigits}`;
          i++;
          continue;
        }
      }

      if (isPhoneToken(tok)) {
        if (!phone) phone = tok;
        continue;
      }

      if (IGNORED_CAMPAIGN_TOKENS.has(low)) continue;

      if (/[a-zA-ZÀ-ÿ]{2,}/.test(tok) && !/^\d+$/.test(tok)) {
        nameParts.push(tok);
      }
    }

    if (phone || email) {
      const row: RawContact = {};
      if (nameParts.length > 0) row["First Name"] = nameParts.join(" ");
      if (phone) row["Phone"] = phone;
      if (email) row["Email"] = email;
      rows.push(row);
    }
  }

  return rows;
}

export function decodeArrayBufferSmart(buffer: ArrayBuffer): string {
  try {
    let text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  } catch {
    let text = new TextDecoder("windows-1252").decode(buffer);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  }
}

function readFileAsSmartText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(decodeArrayBufferSmart(e.target!.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function hasTableHeader(firstLine: string): boolean {
  const lower = firstLine.toLowerCase();
  return /\b(nombre|apellido|first|last|email|correo|mail|tel[eé]fono|phone|whatsapp|cel|empresa|company|cargo)\b/.test(
    lower
  );
}

function extractFallback(text: string): RawContact | null {
  const row: RawContact = {};
  const emailMatch = text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/);
  if (emailMatch) row["Email"] = emailMatch[0];
  const phoneMatch = text.match(/(?:\+?[\d\s\-().]{7,})/);
  if (phoneMatch && isPhoneToken(phoneMatch[0])) row["Phone"] = phoneMatch[0].trim();
  if (!row["Email"] && !row["Phone"]) return null;
  row["Notes"] = text.trim();
  return row;
}

export async function parseTxt(file: File): Promise<ParsedFile> {
  const text = await readFileAsSmartText(file);

  if (!text.trim() || looksLikeTemplateOrCode(text)) {
    return {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      type: "TXT",
      rows: [],
      columns: [],
      addedAt: new Date(),
    };
  }

  const nonEmptyLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const firstLine = nonEmptyLines[0] || "";

  // 1. TXT estructurado CON encabezado real (CSV/TSV disfrazado de .txt)
  const delimMatch = firstLine.match(/[,;\t|]/);
  const looksDelimited = Boolean(delimMatch);
  const hasConsistentCols =
    delimMatch !== null &&
    nonEmptyLines.length >= 2 &&
    !/\d{6,}/.test(firstLine) &&
    !/@/.test(firstLine) &&
    nonEmptyLines.every((l) => l.split(delimMatch[0]).length === firstLine.split(delimMatch[0]).length);
  if (looksDelimited && (hasTableHeader(firstLine) || hasConsistentCols)) {
    const Papa = (await import("papaparse")).default;
    return new Promise((resolve, reject) => {
      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete(results) {
          const rows = results.data as RawContact[];
          resolve({
            id: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            type: "TXT",
            rows,
            columns: results.meta.fields || [],
            addedAt: new Date(),
          });
        },
        error: (err) => reject(err),
      });
    });
  }

  // 2. TXT de campaña sin encabezado o lista de teléfonos
  const campaignRows = parseHeaderlessLines(text);
  if (campaignRows.length > 0) {
    const columns = [...new Set(campaignRows.flatMap((r) => Object.keys(r)))];
    return {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      type: "TXT",
      rows: campaignRows,
      columns,
      addedAt: new Date(),
    };
  }

  // 3. Fallback por bloques de texto libre
  const rawBlocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
  const blocks = rawBlocks.length > 1 ? rawBlocks : nonEmptyLines;
  const rows: RawContact[] = [];
  try {
    for (const block of blocks) {
      const r = extractFallback(block);
      if (r) rows.push(r);
    }
  } catch (err) {
    handleParseError(err, file.name, "TXT");
    throw err;
  }

  const columns = rows.length > 0 ? [...new Set(rows.flatMap((r) => Object.keys(r)))] : [];
  return {
    id: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    type: "TXT",
    rows,
    columns,
    addedAt: new Date(),
  };
}
