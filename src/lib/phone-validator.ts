/**
 * Validación avanzada de teléfonos con libphonenumber-js.
 * Soporte E.164, detección de tipo (móvil/fijo), compatibilidad WhatsApp,
 * inferencia de país por pistas y reparación de prefijos extranjeros.
 */

import type { CountryCode } from 'libphonenumber-js';

type PhoneNumberLib = typeof import('libphonenumber-js');

let phoneLibPromise: Promise<PhoneNumberLib> | null = null;
let phoneLibSync: PhoneNumberLib | null = null;

function getPhoneLib(): Promise<PhoneNumberLib> {
  if (phoneLibSync) return Promise.resolve(phoneLibSync);
  if (!phoneLibPromise) {
    phoneLibPromise = import('libphonenumber-js').then(mod => {
      phoneLibSync = mod;
      return mod;
    });
  }
  return phoneLibPromise;
}

getPhoneLib();

function basicPhoneCheck(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export interface PhoneHints {
  country?: string;
  city?: string;
  email?: string;
  name?: string;
  notes?: string;
}

export interface PhoneValidation {
  isValid: boolean;
  e164: string;
  isWhatsAppCompatible: boolean;
  country: string;
  countryName: string;
  nationalNumber: string;
  type: 'mobile' | 'landline' | 'voip' | 'toll_free' | 'unknown' | 'invalid';
  whatsappUrl: string;
  originalInput: string;
}

const COUNTRY_NAMES: Record<string, string> = {
  AR: 'Argentina', ES: 'España', MX: 'México', CO: 'Colombia', CL: 'Chile',
  PE: 'Perú', VE: 'Venezuela', UY: 'Uruguay', PY: 'Paraguay', EC: 'Ecuador',
  BO: 'Bolivia', CR: 'Costa Rica', PA: 'Panamá', DO: 'Rep. Dominicana',
  GT: 'Guatemala', HN: 'Honduras', SV: 'El Salvador', NI: 'Nicaragua',
  CU: 'Cuba', PR: 'Puerto Rico', US: 'Estados Unidos', BR: 'Brasil',
  GB: 'Reino Unido', DE: 'Alemania', FR: 'Francia', IT: 'Italia',
  PT: 'Portugal', NL: 'Países Bajos', BE: 'Bélgica', CH: 'Suiza',
  CA: 'Canadá', AU: 'Australia', JP: 'Japón', CN: 'China',
  IN: 'India', RU: 'Rusia', ZA: 'Sudáfrica', NG: 'Nigeria',
};

const NEIGHBOR_COUNTRIES: CountryCode[] = ['AR', 'PY', 'BR', 'UY', 'CL', 'ES', 'MX', 'US'];

/**
 * Infiere código ISO de país a partir de pistas en la fila (TLD de email, ciudad/país, sigla en nombre).
 */
export function inferCountryFromHints(hints?: PhoneHints): CountryCode | undefined {
  if (!hints) return undefined;

  const email = (hints.email || '').trim().toLowerCase();
  if (email.endsWith('.py')) return 'PY';
  if (email.endsWith('.br')) return 'BR';
  if (email.endsWith('.uy')) return 'UY';
  if (email.endsWith('.cl')) return 'CL';
  if (email.endsWith('.bo')) return 'BO';
  if (email.endsWith('.es')) return 'ES';
  if (email.endsWith('.mx')) return 'MX';

  const geo = `${hints.country || ''} ${hints.city || ''} ${hints.notes || ''}`.trim();
  if (geo) {
    if (/\b(paraguay|asunci[oó]n|encarnaci[oó]n|ciudad del este|luque|villarrica|itap[uú]a|hohenau|oblicado|obligado|bella vista|san lorenzo|lambar[eé])\b/i.test(geo)) {
      return 'PY';
    }
    if (/\b(brasil|brazil|foz do igua[cç]u|foz|curitiba|s[aã]o paulo|florian[oó]polis|porto alegre|rio de janeiro)\b/i.test(geo)) {
      return 'BR';
    }
    if (/\b(uruguay|montevideo|maldonado|punta del este|paysand[uú])\b/i.test(geo)) {
      return 'UY';
    }
    if (/\b(chile|santiago|valpara[ií]so|vi[nñ]a del mar)\b/i.test(geo)) {
      return 'CL';
    }
    if (/\b(argentina|posadas|ober[aá]|eldorado|puerto iguaz[uú]|garup[aá]|ap[oó]stoles|alem|montecarlo|misiones|buenos aires|c[oó]rdoba|rosario)\b/i.test(geo)) {
      return 'AR';
    }
  }

  const name = (hints.name || '').trim();
  if (name) {
    const tagMatch = name.match(/[\s\-()]+(PY|BR|UY|CL)$/i);
    if (tagMatch) {
      const code = tagMatch[1].toUpperCase();
      if (code === 'PY' || code === 'BR' || code === 'UY' || code === 'CL') {
        return code;
      }
    }
  }

  return undefined;
}

/**
 * Clave canónica nacional (8-10 dígitos sin prefijos de país/0 inicial) para cruzar duplicados
 * entre un número sin código de país y su versión E.164 completa.
 */
export function getCanonicalPhoneKey(phone: string): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '';

  const corruptedForeign = digits.match(/^549?(5959\d{8}|5989\d{7}|55\d{10,11}|569\d{8})$/);
  if (corruptedForeign) digits = corruptedForeign[1];

  if (/^549\d{10}$/.test(digits)) digits = digits.slice(3);
  else if (/^54\d{10}$/.test(digits)) digits = digits.slice(2);
  else if (/^5959\d{8}$/.test(digits)) digits = digits.slice(3);
  else if (/^5989\d{7}$/.test(digits)) digits = digits.slice(3);
  else if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
  else if (/^569\d{8}$/.test(digits)) digits = digits.slice(2);
  else if (digits.length >= 10 && digits.startsWith('0')) digits = digits.slice(1);

  return digits.length > 10 ? digits.slice(-10) : digits;
}

function preprocessArgentineFormat(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');

  if (/^0\d{2}15\d{8}$/.test(digits)) {
    const area = digits.slice(1, 3);
    const number = digits.slice(5);
    return `+549${area}${number}`;
  }

  if (/^0\d{3}15\d{7,8}$/.test(digits)) {
    const area = digits.slice(1, digits.length - 10);
    const number = digits.slice(digits.length - 8);
    return `+549${area}${number}`;
  }

  if (/^15\d{8}$/.test(digits)) {
    return `+549${digits.slice(2)}`;
  }

  if (/^0\d{10}$/.test(digits)) {
    return `+54${digits.slice(1)}`;
  }

  if (/^549?\d{10}$/.test(digits)) {
    return `+${digits}`;
  }

  // Números locales de Misiones (7 dígitos empezando en 4, ej. 4221234)
  if (/^4\d{6}$/.test(digits)) {
    return `+549376${digits}`;
  }

  return phone;
}

function preprocessMexicanFormat(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (/^045\d{10}$/.test(digits)) return `+521${digits.slice(3)}`;
  if (/^01\d{10}$/.test(digits)) return `+52${digits.slice(2)}`;
  if (/^1\d{10}$/.test(digits)) return `+52${digits}`;
  return phone;
}

function preprocessSpanishFormat(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (/^[679]\d{8}$/.test(digits)) return `+34${digits}`;
  if (/^0034[679]\d{8}$/.test(digits)) return `+34${digits.slice(4)}`;
  return phone;
}

function preprocessPhone(phone: string, defaultCountry?: CountryCode): string {
  let cleaned = phone.trim();
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (cleaned.startsWith('+')) return cleaned;

  const digits = cleaned.replace(/[^\d]/g, '');
  if (digits.length < 6) return cleaned;

  // Reparar prefijo 54 / 549 mal antepuesto a un número extranjero (ej. 549595975178180 -> +595975178180)
  const corruptedForeign = digits.match(/^549?(5959\d{8}|5989\d{7}|55\d{10,11}|569\d{8})$/);
  if (corruptedForeign) {
    return `+${corruptedForeign[1]}`;
  }

  // Prefijos internacionales completos sin '+'
  if (/^(5959\d{8}|5989\d{7}|569\d{8}|55[1-9]\d9\d{8})$/.test(digits)) {
    return `+${digits}`;
  }

  // Formato móvil local exclusivo de Paraguay sin prefijo internacional: 09[6789]XXXXXXX o 9[6789]XXXXXXX
  if (/^09[6789]\d{7}$/.test(digits)) {
    return `+595${digits.slice(1)}`;
  }
  if (/^9[6789]\d{7}$/.test(digits) && (!defaultCountry || defaultCountry === 'AR' || defaultCountry === 'PY')) {
    return `+595${digits}`;
  }

  if (defaultCountry === 'AR' || (!defaultCountry && digits.length >= 10)) {
    const arResult = preprocessArgentineFormat(cleaned);
    if (arResult !== cleaned) return arResult;
  }

  if (defaultCountry === 'MX') {
    const mxResult = preprocessMexicanFormat(cleaned);
    if (mxResult !== cleaned) return mxResult;
  }

  if (defaultCountry === 'ES') {
    const esResult = preprocessSpanishFormat(cleaned);
    if (esResult !== cleaned) return esResult;
  }

  if (digits.length === 10 && !defaultCountry) {
    return `+54${digits}`;
  }

  if (digits.length === 11 && digits.startsWith('0')) {
    return `+54${digits.slice(1)}`;
  }

  return cleaned;
}

function isWhatsAppCompatible(type: string | undefined): boolean {
  if (!type) return false;
  return ['MOBILE', 'FIXED_LINE_OR_MOBILE'].includes(type);
}

function getLineTypeLabel(type: string | undefined): string {
  switch (type) {
    case 'MOBILE': return '📱 Móvil';
    case 'FIXED_LINE': return '📞 Fijo';
    case 'FIXED_LINE_OR_MOBILE': return '📱 Fijo/Móvil';
    case 'VOIP': return '💻 VoIP';
    case 'TOLL_FREE': return '🆓 Gratuito';
    default: return '❓ Desconocido';
  }
}

export function validatePhone(
  phone: string,
  defaultCountry: CountryCode = 'AR',
  hints?: PhoneHints
): PhoneValidation {
  const originalInput = phone;

  if (!phone || phone.replace(/\D/g, '').length < 6) {
    return {
      isValid: false, e164: '', isWhatsAppCompatible: false,
      country: '', countryName: '', nationalNumber: '',
      type: 'invalid', whatsappUrl: '', originalInput,
    };
  }

  if (!phoneLibSync) {
    const basicValid = basicPhoneCheck(phone);
    return {
      isValid: basicValid,
      e164: basicValid ? phone.replace(/\s/g, '') : '',
      isWhatsAppCompatible: false,
      country: '', countryName: '', nationalNumber: phone,
      type: 'unknown', whatsappUrl: '', originalInput,
    };
  }

  const { parsePhoneNumber } = phoneLibSync;
  const effectiveCountry = inferCountryFromHints(hints) || defaultCountry;
  const preprocessed = preprocessPhone(phone, effectiveCountry);

  const tryParse = (input: string, country: CountryCode) => {
    try {
      const parsed = parsePhoneNumber(input, country);
      if (parsed && parsed.isValid()) return parsed;
    } catch {
      return null;
    }
    return null;
  };

  let parsed = tryParse(preprocessed, effectiveCountry);

  // Si falló y no tenía '+' explícito, probar países vecinos ordenados
  if (!parsed && !preprocessed.startsWith('+')) {
    for (const candidateCountry of NEIGHBOR_COUNTRIES) {
      if (candidateCountry === effectiveCountry) continue;
      const altPre = preprocessPhone(phone, candidateCountry);
      const altParsed = tryParse(altPre, candidateCountry);
      if (altParsed) {
        const t = altParsed.getType();
        if (t === 'MOBILE' || t === 'FIXED_LINE' || t === 'FIXED_LINE_OR_MOBILE') {
          parsed = altParsed;
          break;
        }
      }
    }
  }

  if (!parsed) {
    return {
      isValid: false, e164: preprocessed, isWhatsAppCompatible: false,
      country: '', countryName: '', nationalNumber: preprocessed,
      type: 'invalid', whatsappUrl: '', originalInput,
    };
  }

  const countryCode = parsed.country || '';
  const typeStr = parsed.getType() || 'unknown';
  const waCompatible = isWhatsAppCompatible(typeStr);
  const digits = parsed.nationalNumber?.toString() || '';

  return {
    isValid: true,
    e164: parsed.format('E.164'),
    isWhatsAppCompatible: waCompatible,
    country: countryCode,
    countryName: COUNTRY_NAMES[countryCode] || countryCode,
    nationalNumber: parsed.formatNational(),
    type: (waCompatible ? 'mobile' : typeStr === 'FIXED_LINE' ? 'landline' : typeStr === 'VOIP' ? 'voip' : 'unknown') as PhoneValidation['type'],
    whatsappUrl: waCompatible ? `https://wa.me/${parsed.countryCallingCode}${digits}` : '',
    originalInput,
  };
}

export function validatePhoneBatch(
  phones: string[],
  defaultCountry: CountryCode = 'AR'
): PhoneValidation[] {
  return phones.map(p => validatePhone(p, defaultCountry));
}

export function getPhoneBadge(validation: PhoneValidation): {
  icon: string;
  label: string;
  variant: 'default' | 'secondary' | 'destructive' | 'outline';
} {
  if (!validation.isValid) {
    return { icon: '❌', label: 'Inválido', variant: 'destructive' };
  }
  if (validation.isWhatsAppCompatible) {
    return { icon: '📱', label: `WhatsApp ✓ ${validation.country}`, variant: 'default' };
  }
  return { icon: '📞', label: `Solo voz ${validation.country}`, variant: 'secondary' };
}

export { getLineTypeLabel };
