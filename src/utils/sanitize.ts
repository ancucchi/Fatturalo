/**
 * Utility di sanitizzazione XSS, gestione sicura dei nomi file e formattazione italiana.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#x2F;',
  '`': '&#x60;',
  '=': '&#x3D;',
};

/**
 * Sanitizza qualsiasi stringa estratta da XML prima dell'inserimento in HTML
 * per prevenire attacchi XSS (Cross-Site Scripting).
 */
export function escapeHtml(input: string | number | null | undefined): string {
  if (input === null || input === undefined) {
    return '';
  }
  return String(input).replace(/[&<>"'`=/]/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Normalizza e sanitizza un percorso relativo o nome file evitando path traversal
 * e caratteri di controllo non validi nei file ZIP o su filesystem.
 */
export function sanitizeRelativePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  const segments = normalized
    .split('/')
    .map((seg) => seg.replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  if (segments.length === 0) {
    return 'documento.xml';
  }
  return segments.join('/');
}

/**
 * Rimuove l'estensione .xml (o .xml.p7m / .p7m se presente) mantenendo l'eventuale
 * prefisso di sottocartella relativa.
 */
export function stripXmlExtension(relativePath: string): string {
  const clean = sanitizeRelativePath(relativePath);
  return clean.replace(/(?:\.xml)?(?:\.p7m|\.tsd)+$/i, '').replace(/\.xml$/i, '');
}

/**
 * Restituisce solo il nome file finale senza percorso di cartella e senza estensione .xml.
 */
export function getBaseFileName(relativePath: string): string {
  const withoutExt = stripXmlExtension(relativePath);
  const lastSlash = withoutExt.lastIndexOf('/');
  return lastSlash >= 0 ? withoutExt.slice(lastSlash + 1) : withoutExt;
}

/**
 * Formatta un importo numerico secondo la convenzione italiana (es. 1.234,56 €).
 */
export function formatCurrency(amount: number | undefined | null, currency = 'EUR'): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) {
    return '—';
  }
  const formatted = new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);

  const symbol = currency.toUpperCase() === 'EUR' ? '€' : escapeHtml(currency);
  return `${formatted} ${symbol}`;
}

/**
 * Formatta un numero con precisione variabile (es. quantità o prezzi unitari fino a 8 decimali).
 */
export function formatDecimal(value: number | undefined | null, minDecimals = 2, maxDecimals = 6): string {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return '—';
  }
  return new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

/**
 * Converte una data ISO YYYY-MM-DD (o YYYY-MM-DD+HH:MM) in formato DD/MM/YYYY.
 */
export function formatDateIt(isoDate?: string | null): string {
  if (!isoDate) {
    return '—';
  }
  const trimmed = isoDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Genera un timestamp leggibile HH:MM:SS.mmm per il pannello log in tempo reale.
 */
export function formatLogTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`;
}
