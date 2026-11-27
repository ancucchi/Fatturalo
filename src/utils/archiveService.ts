/**
 * Gestione archivi ZIP (decompressione ricorsiva e creazione in memoria con JSZip),
 * supporto XML / P7M / TSD / ZIP annidati, lettura ricorsiva cartelle e download client-side.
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
  nestedZipLogs: string[];
}

export interface ExportZipResult {
  blob: Blob;
  zipFileName: string;
  invoiceCount: number;
  reportCount: number;
  skippedCount: number;
}

const MAX_NESTED_ZIP_DEPTH = 5;

export function isSupportedDocumentFile(fileName: string): boolean {
  return /\.(xml|p7m|tsd)$/i.test(fileName);
}

export function isZipFileName(fileName: string): boolean {
  return /\.zip$/i.test(fileName);
}

/**
 * Estrae ricorsivamente in memoria tutti i file .xml, .p7m, .tsd e .zip annidati
 * contenuti in un archivio .zip, preservando i percorsi delle sottocartelle.
 */
export async function extractXmlEntriesFromZip(
  zipBytes: ArrayBuffer | Uint8Array,
  zipFileName: string,
  depth = 0,
  parentPrefix = ''
): Promise<ZipExtractResult> {
  if (depth > MAX_NESTED_ZIP_DEPTH) {
    throw new Error(`Profondità massima archivi annidati (${MAX_NESTED_ZIP_DEPTH}) superata in ${zipFileName}.`);
  }

  const zip = await JSZip.loadAsync(zipBytes);
  const xmlEntries: ExtractedXmlEntry[] = [];
  const ignoredFiles: string[] = [];
  const nestedZipLogs: string[] = [];

  const cleanZipBase =
    sanitizeRelativePath(zipFileName).replace(/\.zip$/i, '').split('/').pop() || 'archivio';
  const currentBase = parentPrefix ? `${parentPrefix}/${cleanZipBase}` : cleanZipBase;

  const filePaths = Object.keys(zip.files).sort();

  for (const entryPath of filePaths) {
    const zipObj = zip.files[entryPath];
    if (zipObj.dir) {
      continue;
    }

    const baseName = entryPath.split('/').pop() || entryPath;
    if (entryPath.includes('__MACOSX/') || baseName.startsWith('._')) {
      continue;
    }

    if (isZipFileName(baseName)) {
      const nestedBytes = await zipObj.async('uint8array');
      const entryDir = entryPath.includes('/')
        ? entryPath.slice(0, entryPath.lastIndexOf('/'))
        : '';
      const nextPrefix = entryDir ? `${currentBase}/${entryDir}` : currentBase;
      try {
        const nested = await extractXmlEntriesFromZip(nestedBytes, baseName, depth + 1, nextPrefix);
        nestedZipLogs.push(
          `Archivio annidato ${entryPath}: estratti ${nested.xmlEntries.length} file elaborabili`
        );
        xmlEntries.push(...nested.xmlEntries);
        ignoredFiles.push(...nested.ignoredFiles);
        nestedZipLogs.push(...nested.nestedZipLogs);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Archivio annidato illeggibile.';
        nestedZipLogs.push(`Errore archivio annidato ${entryPath}: ${msg}`);
      }
      continue;
    }

    if (!isSupportedDocumentFile(baseName)) {
      ignoredFiles.push(entryPath);
      continue;
    }

    const bytes = await zipObj.async('uint8array');
    const relativePath = sanitizeRelativePath(`${currentBase}/${entryPath}`);

    xmlEntries.push({
      originalName: baseName,
      relativePath,
      bytes,
    });
  }

  return { xmlEntries, ignoredFiles, nestedZipLogs };
}

interface FsHandleLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<FsHandleLike>;
}

/**
 * Scansiona ricorsivamente una cartella selezionata tramite File System Access API
 * raccogliendo file .xml, .p7m, .tsd e archivi .zip presenti nelle sottocartelle.
 */
export async function readDirectoryHandleRecursively(
  dirHandle: unknown,
  prefix = ''
): Promise<{ xmlEntries: ExtractedXmlEntry[]; zipEntries: ExtractedXmlEntry[]; ignoredCount: number }> {
  const handle = dirHandle as FsHandleLike;
  const xmlEntries: ExtractedXmlEntry[] = [];
  const zipEntries: ExtractedXmlEntry[] = [];
  let ignoredCount = 0;

  const currentPrefix = prefix ? `${prefix}/${handle.name}` : handle.name;
  if (!handle.values) {
    return { xmlEntries, zipEntries, ignoredCount };
  }

  for await (const entry of handle.values()) {
    if (entry.kind === 'directory') {
      if (entry.name === '__MACOSX' || entry.name.startsWith('.')) {
        continue;
      }
      const nested = await readDirectoryHandleRecursively(entry, currentPrefix);
      xmlEntries.push(...nested.xmlEntries);
      zipEntries.push(...nested.zipEntries);
      ignoredCount += nested.ignoredCount;
    } else if (entry.kind === 'file' && entry.getFile) {
      if (entry.name.startsWith('._')) {
        continue;
      }
      if (isZipFileName(entry.name)) {
        const file = await entry.getFile();
        zipEntries.push({
          originalName: entry.name,
          relativePath: sanitizeRelativePath(`${currentPrefix}/${entry.name}`),
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
        continue;
      }
      if (!isSupportedDocumentFile(entry.name)) {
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

  return { xmlEntries, zipEntries, ignoredCount };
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
    if (isZipFileName(file.name)) {
      zipFiles.push(file);
    } else if (isSupportedDocumentFile(file.name)) {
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
 * Estrae ricorsivamente file XML/P7M/TSD, cartelle e archivi ZIP da un evento drag-and-drop.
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

  const files = Array.from(dataTransfer.files || []);
  const zipFiles = files.filter((f) => isZipFileName(f.name));
  const xmlEntries: ExtractedXmlEntry[] = [];
  let ignoredCount = 0;

  for (const file of files) {
    if (isZipFileName(file.name)) continue;
    if (isSupportedDocumentFile(file.name)) {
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
 * Genera l'archivio ZIP finale nelle tre modalità richieste con estensione formato:
 * - Fatturalo_fatture_[pdf|html].zip
 * - Fatturalo_report_[pdf|html].zip
 * - Fatturalo_fatture_e_report_[pdf|html].zip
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

  const zipFileName =
    mode === 'invoices_only'
      ? `Fatturalo_fatture_${format}.zip`
      : mode === 'reports_only'
        ? `Fatturalo_report_${format}.zip`
        : `Fatturalo_fatture_e_report_${format}.zip`;

  return {
    blob,
    zipFileName,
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

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

/**
 * Verifica se il selettore cartella nativo (File System Access API) è utilizzabile nel contesto corrente.
 */
export function canUseNativeDirectoryPicker(): boolean {
  let isEmbedded = false;
  try {
    isEmbedded = window.self !== window.top;
  } catch {
    isEmbedded = true;
  }
  const win = window as unknown as { showDirectoryPicker?: unknown };
  return !isEmbedded && window.isSecureContext && typeof win.showDirectoryPicker === 'function';
}

/**
 * Verifica se la finestra nativa "Salva con nome" (showSaveFilePicker) è utilizzabile.
 */
export function canUseSaveFilePicker(): boolean {
  let isEmbedded = false;
  try {
    isEmbedded = window.self !== window.top;
  } catch {
    isEmbedded = true;
  }
  const win = window as unknown as { showSaveFilePicker?: unknown };
  return !isEmbedded && window.isSecureContext && typeof win.showSaveFilePicker === 'function';
}

interface WritableDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

/**
 * Chiede all'utente una cartella locale tramite File System Access API e salva il Blob al suo interno.
 */
export async function saveBlobWithDirectoryPicker(
  fileName: string,
  blob: Blob,
  startInHandle?: unknown
): Promise<{ folderName: string; handle: unknown }> {
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: string; startIn?: unknown }) => Promise<WritableDirectoryHandleLike>;
  };
  if (!win.showDirectoryPicker) {
    throw new Error('File System Access API non supportata su questo browser o protocollo.');
  }

  const options: { mode: string; startIn?: unknown } = { mode: 'readwrite' };
  if (startInHandle) {
    options.startIn = startInHandle;
  } else {
    options.startIn = 'downloads';
  }

  const dirHandle = await win.showDirectoryPicker(options);
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();

  return { folderName: dirHandle.name, handle: dirHandle };
}

/**
 * Apre la finestra nativa "Salva con nome" per permettere all'utente di scegliere cartella e nome file.
 */
export async function saveBlobWithFilePicker(
  suggestedName: string,
  blob: Blob
): Promise<{ savedFileName: string }> {
  const win = window as unknown as {
    showSaveFilePicker?: (opts?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<{
      name: string;
      createWritable: () => Promise<{
        write: (data: Blob) => Promise<void>;
        close: () => Promise<void>;
      }>;
    }>;
  };
  if (!win.showSaveFilePicker) {
    throw new Error('Finestra "Salva con nome" non supportata su questo browser o protocollo.');
  }

  const ext = suggestedName.split('.').pop()?.toLowerCase() || '';
  const types =
    ext === 'zip'
      ? [{ description: 'Archivio ZIP', accept: { 'application/zip': ['.zip'] } }]
      : ext === 'pdf'
        ? [{ description: 'Documento PDF', accept: { 'application/pdf': ['.pdf'] } }]
        : ext === 'html'
          ? [{ description: 'Documento HTML', accept: { 'text/html': ['.html'] } }]
          : undefined;

  const fileHandle = await win.showSaveFilePicker({ suggestedName, types });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();

  return { savedFileName: fileHandle.name || suggestedName };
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
