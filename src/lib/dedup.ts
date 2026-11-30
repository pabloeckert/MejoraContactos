/**
 * Deduplicación optimizada con índice hash O(n) y fusión enriquecida.
 */

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function canonicalPhoneDedupKey(phone: string): string {
  if (!phone) return "";
  let digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 7) return "";
  const corruptedForeign = digits.match(/^549?(5959\d{8}|5989\d{7}|55\d{10,11}|569\d{8})$/);
  if (corruptedForeign) digits = corruptedForeign[1];
  if (/^549\d{10}$/.test(digits)) digits = digits.slice(3);
  else if (/^54\d{10}$/.test(digits)) digits = digits.slice(2);
  else if (/^5959\d{8}$/.test(digits)) digits = digits.slice(3);
  else if (/^5989\d{7}$/.test(digits)) digits = digits.slice(3);
  else if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
  else if (/^569\d{8}$/.test(digits)) digits = digits.slice(2);
  else if (digits.length >= 10 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.length >= 8 ? digits.slice(-10) : digits.slice(-7);
}

function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  if (!s1.length || !s2.length) return 0;

  const matchDistance = Math.floor(Math.max(s1.length, s2.length) / 2) - 1;
  const s1Matches = new Array(s1.length).fill(false);
  const s2Matches = new Array(s2.length).fill(false);
  let matches = 0;
  let transpositions = 0;

  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, Math.min(s1.length, s2.length)); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

export interface DedupResult {
  isDuplicate: boolean;
  duplicateOf?: string;
  confidence: number;
}

export interface ContactForDedup {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  whatsapp: string;
  company?: string;
  jobTitle?: string;
  city?: string;
  notes?: string;
  origin?: string;
  trustLevel?: "record" | "untrusted";
}

export function enrichContactRecord<T extends ContactForDedup>(master: T, duplicate: T): void {
  if (!master.firstName && duplicate.firstName) master.firstName = duplicate.firstName;
  if (!master.lastName && duplicate.lastName) master.lastName = duplicate.lastName;
  if (!master.email && duplicate.email) master.email = duplicate.email;
  if (!master.company && duplicate.company) master.company = duplicate.company;
  if (!master.jobTitle && duplicate.jobTitle) master.jobTitle = duplicate.jobTitle;
  if (!master.city && duplicate.city) master.city = duplicate.city;
  if (!master.notes && duplicate.notes) master.notes = duplicate.notes;
  if (!master.origin && duplicate.origin) master.origin = duplicate.origin;
  if (duplicate.whatsapp && duplicate.whatsapp.startsWith("+") && !master.whatsapp.startsWith("+")) {
    master.whatsapp = duplicate.whatsapp;
  } else if (!master.whatsapp && duplicate.whatsapp) {
    master.whatsapp = duplicate.whatsapp;
  }
}

export class DedupIndex {
  private emailIndex = new Map<string, string>();
  private phoneIndex = new Map<string, string>();
  private nameIndex = new Map<string, string[]>();
  private contactMap = new Map<string, ContactForDedup>();
  private contacts: ContactForDedup[] = [];

  private registerDuplicate(existingId: string, contact: ContactForDedup, confidence: number): DedupResult {
    const existing = this.contactMap.get(existingId);
    if (existing && existing.trustLevel !== "untrusted" && contact.trustLevel !== "untrusted") {
      enrichContactRecord(existing, contact);
      if (existing.email) {
        const em = normalize(existing.email);
        if (em && !this.emailIndex.has(em)) this.emailIndex.set(em, existing.id);
      }
      if (existing.whatsapp) {
        const pk = canonicalPhoneDedupKey(existing.whatsapp);
        if (pk && !this.phoneIndex.has(pk)) this.phoneIndex.set(pk, existing.id);
      }
    }
    return { isDuplicate: true, duplicateOf: existingId, confidence };
  }

  add(contact: ContactForDedup, threshold = 0.88): DedupResult {
    // 1. Verificación exacta por email (O(1))
    if (contact.email) {
      const normalizedEmail = normalize(contact.email);
      if (normalizedEmail && this.emailIndex.has(normalizedEmail)) {
        return this.registerDuplicate(this.emailIndex.get(normalizedEmail)!, contact, 100);
      }
    }

    // 2. Verificación exacta por clave telefónica nacional canónica (O(1))
    if (contact.whatsapp) {
      const phoneKey = canonicalPhoneDedupKey(contact.whatsapp);
      if (phoneKey && this.phoneIndex.has(phoneKey)) {
        return this.registerDuplicate(this.phoneIndex.get(phoneKey)!, contact, 95);
      }
    }

    // 3. Fuzzy matching por nombre — solo contra candidatos del índice (O(k))
    const fullName = normalize(`${contact.firstName}${contact.lastName}`);
    if (fullName.length >= 3) {
      const bucket = fullName.slice(0, 3);
      const candidates = this.nameIndex.get(bucket) || [];

      for (const candidateId of candidates) {
        const candidate = this.contactMap.get(candidateId);
        if (!candidate) continue;
        const candidateName = normalize(`${candidate.firstName}${candidate.lastName}`);
        if (candidateName.length < 3) continue;

        const sim = jaroWinkler(fullName, candidateName);
        if (sim >= threshold) {
          return this.registerDuplicate(candidate.id, contact, Math.round(sim * 100));
        }
      }
    }

    // No es duplicado — agregar al índice
    this.contacts.push(contact);
    this.contactMap.set(contact.id, contact);

    if (contact.email) {
      const normalizedEmail = normalize(contact.email);
      if (normalizedEmail) this.emailIndex.set(normalizedEmail, contact.id);
    }

    if (contact.whatsapp) {
      const phoneKey = canonicalPhoneDedupKey(contact.whatsapp);
      if (phoneKey) this.phoneIndex.set(phoneKey, contact.id);
    }

    if (fullName.length >= 3) {
      const bucket = fullName.slice(0, 3);
      const existing = this.nameIndex.get(bucket) || [];
      existing.push(contact.id);
      this.nameIndex.set(bucket, existing);
    }

    return { isDuplicate: false, confidence: 70 };
  }

  get size(): number {
    return this.contacts.length;
  }

  clear(): void {
    this.emailIndex.clear();
    this.phoneIndex.clear();
    this.nameIndex.clear();
    this.contactMap.clear();
    this.contacts = [];
  }
}
