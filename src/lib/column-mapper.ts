import type { ColumnMapping, ContactField } from "@/types/contact";

/**
 * Limpia etiquetas HTML incrustadas (ej. Gravity Forms "<br><sub>...") y espacios extras.
 */
export function cleanHeaderName(col: string): string {
  return col
    .replace(/<br\s*\/?>[\s\S]*$/i, "")
    .replace(/<sub[^>]*>[\s\S]*?<\/sub>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/[;:\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const PATTERNS: Record<ContactField, RegExp> = {
  firstName:
    /^(first?.?name|nombre|nombres|given.?name|primer.?nombre|name|nom|nombre\s*y\s*apellido|nombre\s*completo|full.?name|nombre\s*\(nombre\s*original\)|invitado|capacitador|asistente|participante)$/i,
  lastName: /^(last?.?name|apellido|apellidos|family.?name|surname|ape)$/i,
  whatsapp:
    /^(phone|tel|tel[eé]fono|telefono|tel[eé]fono\s*celular|telefono\s*celular|mobile|celular|cel|whatsapp|whatsapp\s*2|wsp|wa|combinado\s*whatsapp|phone?.?1|primary?.?phone|telf|f[eé]l[eé]fono|mobile?.?phone|cell?.?phone|cell|m[oó]vil|movil|phone\s*1\s*-\s*value|tel[eé]fono\s*1\s*-\s*valor|n[uú]mero|numero)$/i,
  company:
    /^(company|org|organization|empresa|organizaci[oó]n|compa[ñn][ií]a|compania|organization\s*1\s*-\s*name|organization\s*name|org\s*1\s*-\s*name|raz[oó]n\s*social|negocio|emprendimiento|rubro)$/i,
  jobTitle:
    /^(job?.?title|title|cargo|puesto|position|rol|rol\/cargo\/posici[oó]n|ocupaci[oó]n|profesion|profesi[oó]n|organization\s*1\s*-\s*title|organization\s*title)$/i,
  email:
    /^(e?.?mail|correo|email?.?address|e-mail|e-mail\s*1\s*-\s*value|email\s*1\s*-\s*value|email\s*personal|e-mail\s*del\s*usuario|mail\s*laboral|correo\s*electr[oó]nico)$/i,
  city: /^(city|ciudad|locality|localidad|location|ubicaci[oó]n|ubicacion|pais|pa[ií]s|provincia|country)$/i,
  notes:
    /^(notes|notas|note|comments|comentarios|observaciones|obs|referencia|referencias|group\s*membership|grupos|etiquetas|cod\.?\s*promo|c[oó]digo\s*de\s*promo|c[oó]digo\s*descuento)$/i,
  origin: /^(origin|origen|source|fuente|canal|procedencia|origen_archivo|__archivo__)$/i,
  ignore: /^$/,
};

export function autoDetectMappings(columns: string[], allowMultiplePerTarget = false): ColumnMapping[] {
  const usedTargets = new Set<ContactField>();

  return columns.map((col) => {
    const cleaned = cleanHeaderName(col);
    for (const [field, pattern] of Object.entries(PATTERNS)) {
      if (field === "ignore") continue;
      if (!allowMultiplePerTarget && usedTargets.has(field as ContactField)) continue;
      if (pattern.test(cleaned) || pattern.test(col.trim())) {
        usedTargets.add(field as ContactField);
        return { source: col, target: field as ContactField };
      }
    }
    return { source: col, target: "ignore" as ContactField };
  });
}
