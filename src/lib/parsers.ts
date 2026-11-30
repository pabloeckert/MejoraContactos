// Lazy load: papaparse and xlsx loaded on-demand (not in initial bundle)
import { autoDetectMappings } from "./column-mapper";
import { handleParseError } from "./error-handler";
import { decodeArrayBufferSmart, parseHeaderlessLines, parseTxt } from "./txt-parser";
import type { ParsedFile, RawContact } from "@/types/contact";

const LARGE_CSV_THRESHOLD_BYTES = 25 * 1024 * 1024;
const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const IGNORED_SHEET_RE = /^(descartes|dudosos|estad[ií]stica|presupuesto|ppto\b|calendario|men[uú]|c[oó]digo\s*descuentos)/i;

function genId(): string {
  return crypto.randomUUID();
}

function splitDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

async function parseLargeCSVStreaming(file: File): Promise<ParsedFile> {
  let offset = 0;
  let leftover = "";
  let headerParsed = false;
  let delim = ",";
  let mappedCols: Array<{ idx: number; name: string }> = [];
  const rows: RawContact[] = [];

  while (offset < file.size) {
    const slice = file.slice(offset, offset + STREAM_CHUNK_BYTES);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = (e) => resolve(e.target!.result as ArrayBuffer);
      r.onerror = reject;
      r.readAsArrayBuffer(slice);
    });
    const text = leftover + decodeArrayBufferSmart(buffer);
    const lines = text.split(/\r?\n/);
    leftover = offset + STREAM_CHUNK_BYTES < file.size ? (lines.pop() ?? "") : "";

    for (const line of lines) {
      if (!line.trim()) continue;
      if (!headerParsed) {
        headerParsed = true;
        delim = line.includes(";") && !line.includes(",") ? ";" : line.includes("\t") ? "\t" : ",";
        const headers = splitDelimitedLine(line, delim);
        const mappings = autoDetectMappings(headers, true);
        mappedCols = mappings
          .map((m, idx) => ({ idx, name: m.source, target: m.target }))
          .filter((c) => c.target !== "ignore")
          .map(({ idx, name }) => ({ idx, name }));
        if (mappedCols.length === 0) {
          return { id: genId(), name: file.name, size: file.size, type: "CSV", rows: [], columns: [], addedAt: new Date() };
        }
        continue;
      }

      const cells = splitDelimitedLine(line, delim);
      const row: RawContact = {};
      let hasValue = false;
      for (const col of mappedCols) {
        const val = (cells[col.idx] ?? "").trim();
        if (val) {
          row[col.name] = val;
          hasValue = true;
        }
      }
      if (hasValue) rows.push(row);
    }

    offset += STREAM_CHUNK_BYTES;
  }

  const columns = mappedCols.map((c) => c.name);
  return { id: genId(), name: file.name, size: file.size, type: "CSV", rows, columns, addedAt: new Date() };
}

export async function parseCSV(file: File): Promise<ParsedFile> {
  if (file.size >= LARGE_CSV_THRESHOLD_BYTES) {
    return parseLargeCSVStreaming(file);
  }

  const Papa = (await import("papaparse")).default;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = decodeArrayBufferSmart(e.target!.result as ArrayBuffer);
        const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || "";

        Papa.parse(text, {
          header: true,
          skipEmptyLines: true,
          complete(results) {
            const fields = results.meta.fields || [];
            const mapped = autoDetectMappings(fields, true).filter((m) => m.target !== "ignore");

            // Si la fila 1 no tiene encabezados reconocibles pero ya contiene un teléfono o email,
            // tratarlo como archivo sin encabezado (ej. "Administrador,MC,549,3765391323").
            if (mapped.length === 0 && (/@/.test(firstLine) || /\d{7,}/.test(firstLine))) {
              const headerlessRows = parseHeaderlessLines(text);
              const cols = [...new Set(headerlessRows.flatMap((r) => Object.keys(r)))];
              resolve({
                id: genId(),
                name: file.name,
                size: file.size,
                type: "CSV",
                rows: headerlessRows,
                columns: cols,
                addedAt: new Date(),
              });
              return;
            }

            const rows = results.data as RawContact[];
            resolve({
              id: genId(),
              name: file.name,
              size: file.size,
              type: "CSV",
              rows,
              columns: fields,
              addedAt: new Date(),
            });
          },
          error: (err) => reject(err),
        });
      } catch (err) {
        handleParseError(err, file.name, "CSV");
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function inferSyntheticHeader(values: string[]): string {
  const nonEmpty = values.filter(Boolean);
  if (nonEmpty.length === 0) return "";
  const emails = nonEmpty.filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)).length;
  if (emails >= Math.max(1, nonEmpty.length * 0.4)) return "Email";
  const phones = nonEmpty.filter((v) => /^\+?[\d\s\-().]{7,18}$/.test(v) && /\d{7,}/.test(v)).length;
  if (phones >= Math.max(1, nonEmpty.length * 0.4)) return "WhatsApp";
  return "";
}

export async function parseExcel(file: File): Promise<ParsedFile> {
  const XLSX = await import("xlsx");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const allRows: RawContact[] = [];
        const colSet = new Set<string>();

        for (const sheetName of wb.SheetNames) {
          if (IGNORED_SHEET_RE.test(sheetName.trim())) continue;
          const ws = wb.Sheets[sheetName];
          if (!ws) continue;

          const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
          if (matrix.length === 0) continue;

          // Buscar en las primeras 10 filas la mejor fila de encabezados
          let bestHeaderRow = -1;
          let bestScore = 0;
          const maxProbe = Math.min(10, matrix.length);
          for (let r = 0; r < maxProbe; r++) {
            const cells = (matrix[r] || []).map((c) => String(c ?? "").trim());
            const nonEmpty = cells.filter(Boolean);
            if (nonEmpty.length < 2) continue;
            const detected = autoDetectMappings(cells, true).filter((m) => m.target !== "ignore");
            if (detected.length > bestScore) {
              bestScore = detected.length;
              bestHeaderRow = r;
            }
          }

          if (bestHeaderRow >= 0) {
            const rawHeaders = (matrix[bestHeaderRow] || []).map((c, idx) => {
              const s = String(c ?? "").trim();
              return s || `Columna${idx + 1}`;
            });
            for (const h of rawHeaders) colSet.add(h);

            for (let r = bestHeaderRow + 1; r < matrix.length; r++) {
              const rowCells = matrix[r] || [];
              const obj: RawContact = {};
              let hasData = false;
              for (let c = 0; c < rawHeaders.length; c++) {
                const val = String(rowCells[c] ?? "").trim();
                obj[rawHeaders[c]] = val;
                if (val) hasData = true;
              }
              if (hasData) allRows.push(obj);
            }
          } else {
            // Hoja sin encabezados explícitos (ej. título arriba + datos directo): inferir columnas por contenido
            const maxCols = Math.max(...matrix.slice(0, 20).map((rw) => rw.length), 0);
            if (maxCols === 0) continue;
            const syntheticHeaders: string[] = [];
            let hasEmailOrPhone = false;
            let assignedFirstName = false;
            let assignedLastName = false;

            for (let c = 0; c < maxCols; c++) {
              const colSample = matrix.slice(0, 20).map((rw) => String(rw[c] ?? "").trim());
              const inferred = inferSyntheticHeader(colSample);
              if (inferred) {
                hasEmailOrPhone = true;
                syntheticHeaders.push(inferred);
              } else if (!assignedFirstName && colSample.some((v) => /^[a-zA-ZÀ-ÿ\s.'-]{2,}$/.test(v))) {
                assignedFirstName = true;
                syntheticHeaders.push("Nombre");
              } else if (!assignedLastName && colSample.some((v) => /^[a-zA-ZÀ-ÿ\s.'-]{2,}$/.test(v))) {
                assignedLastName = true;
                syntheticHeaders.push("Apellido");
              } else {
                syntheticHeaders.push(`Empresa_${c + 1}`);
              }
            }

            if (!hasEmailOrPhone) continue;
            for (const h of syntheticHeaders) colSet.add(h);
            for (const rw of matrix) {
              const obj: RawContact = {};
              const rowText = rw.map((v) => String(v ?? "").trim());
              if (rowText.filter(Boolean).length < 2) continue;
              // Saltar fila de título solitaria en columna 0
              if (rowText[0] && rowText.slice(1).every((x) => !x)) continue;
              for (let c = 0; c < syntheticHeaders.length; c++) {
                obj[syntheticHeaders[c]] = rowText[c] ?? "";
              }
              allRows.push(obj);
            }
          }
        }

        resolve({
          id: genId(),
          name: file.name,
          size: file.size,
          type: "Excel",
          rows: allRows,
          columns: Array.from(colSet),
          addedAt: new Date(),
        });
      } catch (err) {
        handleParseError(err, file.name, "Excel");
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

export function parseVCF(file: File): Promise<ParsedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = decodeArrayBufferSmart(e.target!.result as ArrayBuffer);
        const contacts: RawContact[] = [];
        const vcards = text.split("BEGIN:VCARD").filter((v) => v.trim());

        for (const vcard of vcards) {
          const contact: RawContact = {};
          const lines = vcard.split(/\r?\n/);

          for (const line of lines) {
            if (line.startsWith("FN:") || line.startsWith("FN;")) {
              const colonIdx = line.indexOf(":");
              contact["Full Name"] = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : "";
            }
            if (line.startsWith("N:") || line.startsWith("N;")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1) : "";
              const parts = val.split(";");
              contact["Last Name"] = parts[0]?.trim() || "";
              contact["First Name"] = parts[1]?.trim() || "";
            }
            if (line.startsWith("TEL") && line.includes(":")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : "";
              if (val) {
                const isCell = line.toUpperCase().includes("CELL") || line.toUpperCase().includes("MOBILE");
                if (!contact["Phone"]) {
                  contact["Phone"] = val;
                  if (isCell) contact["Phone Type"] = "CELL";
                } else if (!contact["Phone 2"]) {
                  contact["Phone 2"] = val;
                }
              }
            }
            if (line.startsWith("EMAIL") && line.includes(":")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : "";
              if (val) contact["Email"] = val;
            }
            if (line.startsWith("ORG") && line.includes(":")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1).replace(/;/g, " ").trim() : "";
              if (val) contact["Company"] = val;
            }
            if (line.startsWith("TITLE") && line.includes(":")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : "";
              if (val) contact["Job Title"] = val;
            }
            if (line.startsWith("NOTE") && line.includes(":")) {
              const colonIdx = line.indexOf(":");
              const val = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : "";
              if (val) contact["Notes"] = val;
            }
          }

          if (Object.keys(contact).length > 0) {
            contacts.push(contact);
          }
        }

        const columns = [...new Set(contacts.flatMap((c) => Object.keys(c)))];
        resolve({
          id: genId(),
          name: file.name,
          size: file.size,
          type: "VCF",
          rows: contacts,
          columns,
          addedAt: new Date(),
        });
      } catch (err) {
        handleParseError(err, file.name, "VCF");
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

export function parseJSON(file: File): Promise<ParsedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        let data: unknown = JSON.parse(e.target!.result as string);
        if (!Array.isArray(data)) {
          data = Object.values(data as Record<string, unknown>).find(Array.isArray) || [data];
        }
        const rows: RawContact[] = (data as unknown[]).map((item) => {
          const row: RawContact = {};
          for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
            row[k] = typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
          }
          return row;
        });
        const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
        resolve({
          id: genId(),
          name: file.name,
          size: file.size,
          type: "JSON",
          rows,
          columns,
          addedAt: new Date(),
        });
      } catch (err) {
        handleParseError(err, file.name, "JSON");
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

export async function parseFile(file: File): Promise<ParsedFile> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "csv") return parseCSV(file);
  if (ext === "xlsx" || ext === "xls") return parseExcel(file);
  if (ext === "vcf") return parseVCF(file);
  if (ext === "json") return parseJSON(file);
  if (ext === "txt") return parseTxt(file);
  throw new Error(`Formato no soportado: .${ext}`);
}
