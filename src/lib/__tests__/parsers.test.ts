import { describe, it, expect } from "vitest";
import { parseCSV, parseVCF, parseJSON, parseFile, parseExcel } from "@/lib/parsers";
import { parseTxt } from "@/lib/txt-parser";
import * as XLSX from "xlsx";

// Helper to create a File from text
function makeFile(content: string, name: string): File {
  return new File([content], name, { type: "text/plain" });
}

describe("parseCSV", () => {
  it("should parse CSV with headers", async () => {
    const csv = "Nombre,Apellido,Email\nJuan,García,juan@test.com\nMaría,López,maria@test.com";
    const result = await parseCSV(makeFile(csv, "test.csv"));
    expect(result.columns).toEqual(["Nombre", "Apellido", "Email"]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]["Nombre"]).toBe("Juan");
    expect(result.name).toBe("test.csv");
    expect(result.type).toBe("CSV");
  });

  it("should skip empty lines", async () => {
    const csv = "A,B\n1,2\n\n3,4\n";
    const result = await parseCSV(makeFile(csv, "test.csv"));
    expect(result.rows).toHaveLength(2);
  });

  it("should handle single column", async () => {
    const csv = "Email\ntest@test.com\nfoo@bar.com";
    const result = await parseCSV(makeFile(csv, "test.csv"));
    expect(result.columns).toEqual(["Email"]);
    expect(result.rows).toHaveLength(2);
  });
});

describe("parseVCF", () => {
  it("should parse basic vCard", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
N:García;Juan;;;
FN:Juan García
TEL;TYPE=CELL:+5491155551234
EMAIL:juan@test.com
ORG:Tech SA
TITLE:CEO
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "test.vcf"));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]["First Name"]).toBe("Juan");
    expect(result.rows[0]["Last Name"]).toBe("García");
    expect(result.rows[0]["Phone"]).toBe("+5491155551234");
    expect(result.rows[0]["Email"]).toBe("juan@test.com");
    expect(result.rows[0]["Company"]).toBe("Tech SA");
    expect(result.rows[0]["Job Title"]).toBe("CEO");
  });

  it("should parse multiple vCards", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
N:A;B;;;
FN:B A
END:VCARD
BEGIN:VCARD
VERSION:3.0
N:C;D;;;
FN:D C
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "test.vcf"));
    expect(result.rows).toHaveLength(2);
  });

  it("should handle FN with CHARSET parameter", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
FN;CHARSET=UTF-8:Juan García
N:García;Juan;;;
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "test.vcf"));
    expect(result.rows[0]["Full Name"]).toBe("Juan García");
  });

  it("should handle multiple phones", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
N:A;B;;;
TEL;TYPE=CELL:+5491155551234
TEL;TYPE=HOME:+541144445555
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "test.vcf"));
    expect(result.rows[0]["Phone"]).toBe("+5491155551234");
    expect(result.rows[0]["Phone 2"]).toBe("+541144445555");
  });

  it("should handle TEL with colon in value", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
N:A;B;;;
TEL;TYPE=CELL:+5491155551234
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "test.vcf"));
    expect(result.rows[0]["Phone"]).toBe("+5491155551234");
  });
});

describe("parseJSON", () => {
  it("should parse JSON array", async () => {
    const json = JSON.stringify([
      { name: "Juan", email: "juan@test.com" },
      { name: "María", email: "maria@test.com" },
    ]);
    const result = await parseJSON(makeFile(json, "test.json"));
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]["name"]).toBe("Juan");
  });

  it("should handle object with nested array", async () => {
    const json = JSON.stringify({
      contacts: [
        { name: "Juan" },
        { name: "María" },
      ],
    });
    const result = await parseJSON(makeFile(json, "test.json"));
    expect(result.rows).toHaveLength(2);
  });

  it("should stringify nested objects", async () => {
    const json = JSON.stringify([{ name: "Juan", address: { city: "Buenos Aires" } }]);
    const result = await parseJSON(makeFile(json, "test.json"));
    expect(typeof result.rows[0]["address"]).toBe("string");
  });
});

describe("parseFile", () => {
  it("should route .csv to parseCSV", async () => {
    const csv = "A,B\n1,2";
    const result = await parseFile(makeFile(csv, "data.csv"));
    expect(result.type).toBe("CSV");
  });

  it("should route .txt to parseTxt (with delimiters → acts as CSV)", async () => {
    const txt = "A,B\n1,2";
    const result = await parseFile(makeFile(txt, "data.txt"));
    expect(result.type).toBe("TXT");
    expect(result.columns).toEqual(["A", "B"]);
    expect(result.rows).toHaveLength(1);
  });

  it("should route .vcf to parseVCF", async () => {
    const vcf = "BEGIN:VCARD\nVERSION:3.0\nN:A;B;;;\nEND:VCARD";
    const result = await parseFile(makeFile(vcf, "data.vcf"));
    expect(result.type).toBe("VCF");
  });

  it("should route .json to parseJSON", async () => {
    const json = JSON.stringify([{ a: 1 }]);
    const result = await parseFile(makeFile(json, "data.json"));
    expect(result.type).toBe("JSON");
  });

  it("should throw for unsupported format", async () => {
    await expect(parseFile(makeFile("data", "data.xml"))).rejects.toThrow("Formato no soportado: .xml");
  });
});

describe("parseCSV — extended coverage", () => {
  it("should handle CSV with BOM", async () => {
    const bom = "\uFEFF";
    const csv = "Nombre,Email\nJuan,juan@test.com";
    const result = await parseCSV(makeFile(bom + csv, "bom.csv"));
    expect(result.columns).toEqual(["Nombre", "Email"]);
    expect(result.rows).toHaveLength(1);
  });

  it("should handle CSV with quoted fields containing commas", async () => {
    const csv = 'Name,Note\nJuan,"Buenos Aires, Argentina"';
    const result = await parseCSV(makeFile(csv, "quoted.csv"));
    expect(result.rows[0]["Note"]).toBe("Buenos Aires, Argentina");
  });

  it("should handle CSV with different delimiters", async () => {
    const csv = "Name;Email\nJuan;juan@test.com";
    const result = await parseCSV(makeFile(csv, "semicolon.csv"));
    // PapaParse auto-detects delimiter
    expect(result.rows).toHaveLength(1);
  });
});

describe("parseVCF — extended coverage", () => {
  it("should handle vCard without N field (use FN)", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
FN:Juan García
EMAIL:juan@test.com
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "nofield.vcf"));
    expect(result.rows).toHaveLength(1);
  });

  it("should handle vCard with NOTE field", async () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
N:A;B;;;
NOTE:This is a note
END:VCARD`;
    const result = await parseVCF(makeFile(vcf, "note.vcf"));
    expect(result.rows).toHaveLength(1);
  });

  it("should handle empty vCard file", async () => {
    const vcf = "";
    const result = await parseVCF(makeFile(vcf, "empty.vcf"));
    expect(result.rows).toHaveLength(0);
    expect(result.columns).toHaveLength(0);
  });
});

describe("parseJSON — extended coverage", () => {
  it("should handle empty JSON array", async () => {
    const json = "[]";
    const result = await parseJSON(makeFile(json, "empty.json"));
    expect(result.rows).toHaveLength(0);
  });

  it("should handle nested object values by stringifying", async () => {
    const json = JSON.stringify([{ name: "Juan", meta: { age: 30, city: "BA" } }]);
    const result = await parseJSON(makeFile(json, "nested.json"));
    expect(typeof result.rows[0]["meta"]).toBe("string");
    const parsed = JSON.parse(result.rows[0]["meta"]);
    expect(parsed.age).toBe(30);
  });

  it("should handle array values by stringifying", async () => {
    const json = JSON.stringify([{ name: "Juan", tags: ["dev", "admin"] }]);
    const result = await parseJSON(makeFile(json, "array.json"));
    expect(typeof result.rows[0]["tags"]).toBe("string");
  });
});

describe("parseTxt — campaign & messy files", () => {
  it("parses headerless WhatsApp campaign lines and skips Sent/Pending tokens", async () => {
    const txt = [
      "5493765391323,Juan Perez,Sent",
      "5493764112233,,Pending",
      "549 3764556677",
    ].join("\n");
    const result = await parseTxt(makeFile(txt, "Enviar.txt"));
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]["Phone"]).toBe("5493765391323");
    expect(result.rows[0]["First Name"]).toBe("Juan Perez");
    expect(result.rows[1]["First Name"]).toBeUndefined();
    expect(result.rows[2]["Phone"]).toBe("549 3764556677");
  });

  it("ignores HTML/CSS/JS templates with [[firstname]] placeholders", async () => {
    const htmlTemplate = "<div>Hola [[firstname]]</div>\n<script>console.log('x')</script>";
    const result = await parseTxt(makeFile(htmlTemplate, "plantilla.txt"));
    expect(result.rows).toHaveLength(0);
  });
});

describe("parseCSV — encoding & headerless fallback", () => {
  it("decodes Windows-1252 accented headers without mojibake", async () => {
    // "Nombre;Teléfono\nJosé;3764112233" in Windows-1252 (ó = 0xF3, é = 0xE9)
    const bytes = new Uint8Array([
      0x4e, 0x6f, 0x6d, 0x62, 0x72, 0x65, 0x3b, // Nombre;
      0x54, 0x65, 0x6c, 0xe9, 0x66, 0x6f, 0x6e, 0x6f, 0x0a, // Teléfono\n
      0x4a, 0x6f, 0x73, 0xe9, 0x3b, // José;
      0x33, 0x37, 0x36, 0x34, 0x31, 0x31, 0x32, 0x32, 0x33, 0x33,
    ]);
    const file = new File([bytes], "win1252.csv", { type: "text/csv" });
    const result = await parseCSV(file);
    expect(result.columns).toContain("Teléfono");
    expect(result.rows[0]["Nombre"]).toBe("José");
  });

  it("parses headerless CSV with split 549,number columns", async () => {
    const csv = "549,3765391323\n549,3764112233";
    const result = await parseCSV(makeFile(csv, "headerless.csv"));
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]["Phone"]).toBe("+5493765391323");
    expect(result.rows[1]["Phone"]).toBe("+5493764112233");
  });
});

describe("parseExcel — multi-sheet & offset headers", () => {
  it("reads multiple sheets, detects non-row-1 headers, and skips Descartes sheet", async () => {
    const wb = XLSX.utils.book_new();
    const wsMain = XLSX.utils.aoa_to_sheet([
      ["EVENTO EMPLEAR 2023"],
      ["Fecha: 30/05"],
      ["Nombre", "Apellido", "Teléfono", "Email"],
      ["Ana", "Gómez", "3764112233", "ana@test.com"],
    ]);
    const wsExtra = XLSX.utils.aoa_to_sheet([
      ["Nombre", "Teléfono"],
      ["Luis", "3764998877"],
    ]);
    const wsIgnored = XLSX.utils.aoa_to_sheet([
      ["Nombre", "Teléfono"],
      ["NoIncluir", "1111111111"],
    ]);
    XLSX.utils.book_append_sheet(wb, wsMain, "Asistentes");
    XLSX.utils.book_append_sheet(wb, wsExtra, "Prensa");
    XLSX.utils.book_append_sheet(wb, wsIgnored, "Descartes");

    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const file = new File([buf], "multi.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const result = await parseExcel(file);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]["Nombre"]).toBe("Ana");
    expect(result.rows[1]["Nombre"]).toBe("Luis");
    expect(result.rows.some(r => r["Nombre"] === "NoIncluir")).toBe(false);
  });
});
