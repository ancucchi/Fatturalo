/**
 * Gestione archivi ZIP (decompressione e creazione in memoria con JSZip),
 * lettura ricorsiva cartelle (File System Access API con fallback HTTP universale)
 * e download sicuro lato client.
 */

import JSZip from 'jszip';
import type { OutputFormat, ProcessedFileItem, ZipExportMode } from '../types/fattura';
import { generateInvoiceHtml, generateReportHtml } from './htmlGenerator';
import { generateInvoicePdfBytes, generateReportPdfBytes } from './pdfGenerator';
import { sanitizeRelativePath, stripXmlExtension } from './sanitize';

export interface ExtractedXmlEntry {
  originalName: string;
  relativePath: string;
  bytes: Uint8Array;
}

export interface ZipExtractResult {
  xmlEntries: ExtractedXmlEntry[];
  ignoredFiles: string[];
}

export interface ExportZipResult {
  blob: Blob;
  zipFileName: string;
  invoiceCount: number;
  reportCount: number;
  skippedCount: number;
}

/**
 * Estrae in memoria tutti i file .xml contenuti in un archivio .zip,
 * preservando la struttura delle sottocartelle e ignorando metadati macOS.
 */
export async function extractXmlEntriesFromZip(
  zipBytes: ArrayBuffer | Uint8Array,
  zipFileName: string
): Promise<ZipExtractResult> {
  const zip = await JSZip.loadAsync(zipBytes);
  const xmlEntries: ExtractedXmlEntry[] = [];
  const ignoredFiles: string[] = [];

  const filePaths = Object.keys(zip.files).sort();

  for (const entryPath of filePaths) {
    const zipObj = zip.files[entryPath];
    if (zipObj.dir) {
      continue;
    }

    const baseName = entryPath.split('/').pop() || entryPath;
    // Ignora cartelle e file nascosti macOS
    if (entryPath.includes('__MACOSX/') || baseName.startsWith('._')) {
      continue;
    }

    if (!/\.xml$/i.test(baseName)) {
      ignoredFiles.push(entryPath);
      continue;
    }

    const bytes = await zipObj.async('uint8array');
    const cleanZipBase =
      sanitizeRelativePath(zipFileName).replace(/\.zip$/i, '').split('/').pop() || 'archivio';
    const relativePath = sanitizeRelativePath(`${cleanZipBase}/${entryPath}`);

    xmlEntries.push({
      originalName: baseName,
      relativePath,
      bytes,
    });
  }

  return { xmlEntries, ignoredFiles };
}

interface FsHandleLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<FsHandleLike>;
}

/**
 * Scansiona ricorsivamente una cartella selezionata tramite File System Access API
 * (disponibile in contesti sicuri; su HTTP si attiva automaticamente il fallback webkitdirectory).
 */
export async function readDirectoryHandleRecursively(
  dirHandle: unknown,
  prefix = ''
): Promise<{ xmlEntries: ExtractedXmlEntry[]; ignoredCount: number }> {
  const handle = dirHandle as FsHandleLike;
  const xmlEntries: ExtractedXmlEntry[] = [];
  let ignoredCount = 0;

  const currentPrefix = prefix ? `${prefix}/${handle.name}` : handle.name;
  if (!handle.values) {
    return { xmlEntries, ignoredCount };
  }

  for await (const entry of handle.values()) {
    if (entry.kind === 'directory') {
      if (entry.name === '__MACOSX' || entry.name.startsWith('.')) {
        continue;
      }
      const nested = await readDirectoryHandleRecursively(entry, currentPrefix);
      xmlEntries.push(...nested.xmlEntries);
      ignoredCount += nested.ignoredCount;
    } else if (entry.kind === 'file' && entry.getFile) {
      if (entry.name.startsWith('._')) {
        continue;
      }
      if (!/\.xml$/i.test(entry.name)) {
        ignoredCount += 1;
        continue;
      }
      const file = await entry.getFile();
      const buffer = await file.arrayBuffer();
      xmlEntries.push({
        originalName: entry.name,
        relativePath: sanitizeRelativePath(`${currentPrefix}/${entry.name}`),
        bytes: new Uint8Array(buffer),
      });
    }
  }

  return { xmlEntries, ignoredCount };
}

interface WebkitEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: WebkitEntryLike[]) => void, error?: (err: unknown) => void) => void;
  };
}

async function readWebkitEntryRecursively(
  entry: WebkitEntryLike,
  prefix = ''
): Promise<{ xmlEntries: ExtractedXmlEntry[]; zipFiles: File[]; ignoredCount: number }> {
  const xmlEntries: ExtractedXmlEntry[] = [];
  const zipFiles: File[] = [];
  let ignoredCount = 0;

  if (entry.name.startsWith('._') || entry.name === '__MACOSX') {
    return { xmlEntries, zipFiles, ignoredCount };
  }

  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file!(resolve, reject);
    });
    if (/\.zip$/i.test(file.name)) {
      zipFiles.push(file);
    } else if (/\.xml$/i.test(file.name)) {
      const rel = prefix ? `${prefix}/${file.name}` : file.name;
      xmlEntries.push({
        originalName: file.name,
        relativePath: sanitizeRelativePath(rel),
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    } else {
      ignoredCount += 1;
    }
    return { xmlEntries, zipFiles, ignoredCount };
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    // readEntries restituisce al massimo ~100 elementi per chiamata in Chromium: iteriamo fino a array vuoto
    while (true) {
      const batch = await new Promise<WebkitEntryLike[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (batch.length === 0) break;
      for (const child of batch) {
        const sub = await readWebkitEntryRecursively(child, nextPrefix);
        xmlEntries.push(...sub.xmlEntries);
        zipFiles.push(...sub.zipFiles);
        ignoredCount += sub.ignoredCount;
      }
    }
  }

  return { xmlEntries, zipFiles, ignoredCount };
}

/**
 * Estrae ricorsivamente file XML, cartelle e archivi ZIP da un evento drag-and-drop.
 */
export async function extractEntriesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<{ xmlEntries: ExtractedXmlEntry[]; zipFiles: File[]; ignoredCount: number }> {
  const items = Array.from(dataTransfer.items || []);
  const entries: WebkitEntryLike[] = [];
  for (const item of items) {
    const withWebkit = item as unknown as { webkitGetAsEntry?: () => WebkitEntryLike | null };
    if (typeof withWebkit.webkitGetAsEntry === 'function') {
      const entry = withWebkit.webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
  }

  if (entries.length > 0) {
    const xmlEntries: ExtractedXmlEntry[] = [];
    const zipFiles: File[] = [];
    let ignoredCount = 0;

    for (const entry of entries) {
      const res = await readWebkitEntryRecursively(entry);
      xmlEntries.push(...res.xmlEntries);
      zipFiles.push(...res.zipFiles);
      ignoredCount += res.ignoredCount;
    }
    return { xmlEntries, zipFiles, ignoredCount };
  }

  // Fallback classico su dataTransfer.files
  const files = Array.from(dataTransfer.files || []);
  const zipFiles = files.filter((f) => /\.zip$/i.test(f.name));
  const xmlEntries: ExtractedXmlEntry[] = [];
  let ignoredCount = 0;

  for (const file of files) {
    if (/\.zip$/i.test(file.name)) continue;
    if (/\.xml$/i.test(file.name)) {
      xmlEntries.push({
        originalName: file.name,
        relativePath: sanitizeRelativePath(file.name),
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    } else {
      ignoredCount += 1;
    }
  }

  return { xmlEntries, zipFiles, ignoredCount };
}

/**
 * Assicura un percorso univoco all'interno dello ZIP di output evitando sovrascritture.
 */
function ensureUniqueZipPath(usedPaths: Set<string>, desiredPath: string): string {
  if (!usedPaths.has(desiredPath)) {
    usedPaths.add(desiredPath);
    return desiredPath;
  }

  const dotIdx = desiredPath.lastIndexOf('.');
  const stem = dotIdx >= 0 ? desiredPath.slice(0, dotIdx) : desiredPath;
  const ext = dotIdx >= 0 ? desiredPath.slice(dotIdx) : '';

  let counter = 2;
  while (usedPaths.has(`${stem}_${counter}${ext}`)) {
    counter += 1;
  }
  const unique = `${stem}_${counter}${ext}`;
  usedPaths.add(unique);
  return unique;
}

/**
 * Genera l'archivio ZIP finale in una delle tre modalità richieste:
 * 1) Solo file convertiti
 * 2) Solo report tecnici ([nome_file_originale]_report.[html|pdf])
 * 3) File convertiti + report tecnici
 */
export async function buildExportZip(
  items: ProcessedFileItem[],
  format: OutputFormat,
  mode: ZipExportMode
): Promise<ExportZipResult> {
  const validItems = items.filter((item) => item.status !== 'error' && item.parsed);
  const skippedCount = items.length - validItems.length;

  if (validItems.length === 0) {
    throw new Error('Nessuna fattura valida disponibile per la creazione dell’archivio ZIP.');
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  let invoiceCount = 0;
  let reportCount = 0;

  const includeInvoices = mode === 'invoices_only' || mode === 'invoices_and_reports';
  const includeReports = mode === 'reports_only' || mode === 'invoices_and_reports';

  for (const item of validItems) {
    if (!item.parsed) continue;

    const baseWithoutExt = stripXmlExtension(item.relativePath || item.originalName);

    if (includeInvoices) {
      const invoicePath = ensureUniqueZipPath(usedPaths, `${baseWithoutExt}.${format}`);
      if (format === 'html') {
        const html = generateInvoiceHtml(item.parsed, item.originalName);
        zip.file(invoicePath, html);
      } else {
        const pdfBytes = generateInvoicePdfBytes(item.parsed, item.originalName);
        zip.file(invoicePath, pdfBytes);
      }
      invoiceCount += 1;
    }

    if (includeReports) {
      const reportPath = ensureUniqueZipPath(usedPaths, `${baseWithoutExt}_report.${format}`);
      if (format === 'html') {
        const reportHtml = generateReportHtml(item.parsed, item.originalName);
        zip.file(reportPath, reportHtml);
      } else {
        const reportPdfBytes = generateReportPdfBytes(item.parsed, item.originalName);
        zip.file(reportPath, reportPdfBytes);
      }
      reportCount += 1;
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  const modePrefix =
    mode === 'invoices_only'
      ? 'fatture_convertite'
      : mode === 'reports_only'
        ? 'report_fatture'
        : 'fatture_e_report';

  return {
    blob,
    zipFileName: `${modePrefix}_${format}_${dateTag}.zip`,
    invoiceCount,
    reportCount,
    skippedCount,
  };
}

/**
 * Avvia il download locale di un Blob nel browser (compatibile HTTP, HTTPS e file locale).
 */
export function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Copia testo negli appunti con fallback compatibile anche con protocollo HTTP non sicuro.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Prosegue con fallback classico
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
