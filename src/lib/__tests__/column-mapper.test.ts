import { describe, it, expect } from "vitest";
import { autoDetectMappings, cleanHeaderName } from "@/lib/column-mapper";

describe("autoDetectMappings", () => {
  it("should detect Spanish column names", () => {
    const mappings = autoDetectMappings(["Nombre", "Apellido", "Email", "Teléfono", "Empresa", "Cargo"]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["Nombre"]).toBe("firstName");
    expect(targets["Apellido"]).toBe("lastName");
    expect(targets["Email"]).toBe("email");
    expect(targets["Teléfono"]).toBe("whatsapp");
    expect(targets["Empresa"]).toBe("company");
    expect(targets["Cargo"]).toBe("jobTitle");
  });

  it("should detect English column names", () => {
    const mappings = autoDetectMappings(["First Name", "Last Name", "Email", "Phone", "Company", "Job Title"]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["First Name"]).toBe("firstName");
    expect(targets["Last Name"]).toBe("lastName");
    expect(targets["Email"]).toBe("email");
    expect(targets["Phone"]).toBe("whatsapp");
    expect(targets["Company"]).toBe("company");
    expect(targets["Job Title"]).toBe("jobTitle");
  });

  it("should detect camelCase variants", () => {
    const mappings = autoDetectMappings(["firstName", "lastName", "email"]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["firstName"]).toBe("firstName");
    expect(targets["lastName"]).toBe("lastName");
    expect(targets["email"]).toBe("email");
  });

  it("should map unknown columns to ignore", () => {
    const mappings = autoDetectMappings(["Nombre", "Notas", "Dirección"]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["Nombre"]).toBe("firstName");
    expect(targets["Notas"]).toBe("notes");
    expect(targets["Dirección"]).toBe("ignore");
  });

  it("should detect city and origin aliases", () => {
    const mappings = autoDetectMappings(["ciudad", "origen", "notas"]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["ciudad"]).toBe("city");
    expect(targets["origen"]).toBe("origin");
    expect(targets["notas"]).toBe("notes");
  });

  it("should detect various phone aliases", () => {
    const columns = ["celular", "cel", "whatsapp", "wsp", "wa", "mobile"];
    for (const col of columns) {
      const mappings = autoDetectMappings([col]);
      expect(mappings[0].target).toBe("whatsapp");
    }
  });

  it("should not map same target twice", () => {
    const mappings = autoDetectMappings(["Nombre", "Name", "First Name"]);
    const firstNameMappings = mappings.filter(m => m.target === "firstName");
    expect(firstNameMappings).toHaveLength(1);
  });

  it("should handle empty columns", () => {
    const mappings = autoDetectMappings([]);
    expect(mappings).toHaveLength(0);
  });

  it("should detect surname alias", () => {
    const mappings = autoDetectMappings(["surname"]);
    expect(mappings[0].target).toBe("lastName");
  });

  it("should detect organization alias", () => {
    const mappings = autoDetectMappings(["organization"]);
    expect(mappings[0].target).toBe("company");
  });

  it("should detect Google Contacts CSV export headers", () => {
    const mappings = autoDetectMappings([
      "First Name",
      "Last Name",
      "E-mail 1 - Value",
      "Phone 1 - Value",
      "Organization 1 - Name",
      "Organization 1 - Title",
      "Notes",
    ]);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["First Name"]).toBe("firstName");
    expect(targets["Last Name"]).toBe("lastName");
    expect(targets["E-mail 1 - Value"]).toBe("email");
    expect(targets["Phone 1 - Value"]).toBe("whatsapp");
    expect(targets["Organization 1 - Name"]).toBe("company");
    expect(targets["Organization 1 - Title"]).toBe("jobTitle");
    expect(targets["Notes"]).toBe("notes");
  });

  it("cleans HTML tags and trailing separators from header names", () => {
    expect(cleanHeaderName("Nombre<br><sub>First Name</sub>")).toBe("Nombre");
    expect(cleanHeaderName("  <span>Teléfono</span> ; ")).toBe("Teléfono");
  });

  it("detects real-world Spanish CRM headers and allows multiple targets when enabled", () => {
    const cols = [
      "Nombre<br><sub>Name</sub>",
      "Apellidos",
      "E-mail del usuario",
      "Teléfono celular",
      "Combinado whatsapp",
      "Compañia",
      "Rol/Cargo/Posición",
    ];
    const mappings = autoDetectMappings(cols, true);
    const targets = Object.fromEntries(mappings.map(m => [m.source, m.target]));
    expect(targets["Nombre<br><sub>Name</sub>"]).toBe("firstName");
    expect(targets["Apellidos"]).toBe("lastName");
    expect(targets["E-mail del usuario"]).toBe("email");
    expect(targets["Teléfono celular"]).toBe("whatsapp");
    expect(targets["Combinado whatsapp"]).toBe("whatsapp");
    expect(targets["Compañia"]).toBe("company");
    expect(targets["Rol/Cargo/Posición"]).toBe("jobTitle");
  });
});
