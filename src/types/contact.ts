export type FileTrustLevel = "record" | "untrusted";

export interface RawContact {
  [key: string]: string;
}

export interface ParsedFile {
  id: string;
  name: string;
  size: number;
  type: string;
  rows: RawContact[];
  columns: string[];
  addedAt: Date;
  trustLevel?: FileTrustLevel;
}

export interface ColumnMapping {
  source: string;
  target: ContactField;
}

export type ContactField =
  | "firstName"
  | "lastName"
  | "whatsapp"
  | "company"
  | "jobTitle"
  | "email"
  | "city"
  | "notes"
  | "origin"
  | "ignore";

export const CONTACT_FIELDS: { value: ContactField; label: string }[] = [
  { value: "firstName", label: "Nombre" },
  { value: "lastName", label: "Apellido" },
  { value: "whatsapp", label: "Teléfono / WhatsApp" },
  { value: "company", label: "Empresa" },
  { value: "jobTitle", label: "Cargo" },
  { value: "email", label: "Email" },
  { value: "city", label: "Ciudad" },
  { value: "notes", label: "Notas" },
  { value: "origin", label: "Origen" },
  { value: "ignore", label: "⊘ Ignorar" },
];

export interface UnifiedContact {
  id: string;
  firstName: string;
  lastName: string;
  whatsapp: string;
  company: string;
  jobTitle: string;
  email: string;
  source: string;
  isDuplicate: boolean;
  duplicateOf?: string;
  confidence: number;
  aiCleaned: boolean;
  // Phone validation metadata
  phoneValid?: boolean;
  phoneWhatsApp?: boolean;
  phoneCountry?: string;
  // Field validation scores
  validationScore?: number;
  fieldValidations?: FieldValidation[];
  // Extended fields (from TXT parser and enrichment)
  city?: string;
  notes?: string;
  origin?: string;
  // Relevance scoring
  relevanceScore?: number;
  segment?: "A" | "B" | "C";
  needsAIScoring?: boolean;
  // Tabla Récord / Validación de confianza
  trustLevel?: FileTrustLevel;
  validatedByRecord?: boolean;
}

export type GrayZoneCategory =
  | "data_conflict"
  | "untrusted_enrichment"
  | "fuzzy_match"
  | "ambiguous_phone"
  | "untrusted_bare_contact";

export type GrayZoneDecision =
  | "keep_record"
  | "accept_merge"
  | "replace_with_new"
  | "keep_both"
  | "discard_incoming";

export interface GrayZoneFieldDiff {
  field: ContactField;
  label: string;
  recordValue: string;
  incomingValue: string;
}

export interface GrayZoneCase {
  id: string;
  category: GrayZoneCategory;
  title: string;
  justification: string;
  masterContactId?: string;
  incomingContactId: string;
  diffs: GrayZoneFieldDiff[];
  recommendedDecision: GrayZoneDecision;
  resolvedDecision?: GrayZoneDecision;
}

export interface FieldValidation {
  field: 'firstName' | 'lastName' | 'whatsapp' | 'email' | 'company' | 'jobTitle';
  isValid: boolean;
  score: number; // 0-100
  correctedValue?: string;
  reason?: string;
}

export interface ContactValidationResult {
  contactId: string;
  validations: FieldValidation[];
  overallScore: number; // 0-100
  needsReview: boolean;
}

export interface ProcessingStats {
  totalRows: number;
  processedRows: number;
  uniqueContacts: number;
  duplicatesFound: number;
  aiCleanedCount: number;
  rowsPerSecond: number;
  startTime: number;
  status: "idle" | "processing" | "cleaning" | "paused" | "done" | "error";
}

export interface ProcessingLog {
  id: string;
  timestamp: Date;
  type: "info" | "warning" | "error" | "success";
  message: string;
}
