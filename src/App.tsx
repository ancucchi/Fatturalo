/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Fatturalo versione 2.1 — Applicazione web 100% client-side per l'analisi e la conversione
 * di Fatture Elettroniche italiane (FatturaPA XML, P7M, TSD, ZIP) in HTML e PDF.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import descrizioneFallback from '../descrizione.txt?raw';
import readmeRaw from '../README.md?raw';
import ssInterfaccia from '../docs/screenshots/interfaccia-principale.png';
import ssAnteprimaFattura from '../docs/screenshots/anteprima-fattura.png';
import ssAnteprimaReport from '../docs/screenshots/anteprima-report.png';
import ssFatturaDemo from '../docs/screenshots/fattura-demo-html.png';
import { InvoiceQueueTable, type PreviewMode } from './components/InvoiceQueueTable';
import { LogPanel } from './components/LogPanel';
import { OperationalControls } from './components/OperationalControls';
import { PreviewModal } from './components/PreviewModal';
import { SafeDescription } from './components/SafeDescription';
import type {
  LogDownloadAction,
  LogEntry,
  LogLevel,
  OutputFormat,
  ProcessedFileItem,
  ZipExportMode,
} from './types/fattura';
import {
  buildExportZip,
  canUseNativeDirectoryPicker,
  canUseSaveFilePicker,
  extractEntriesFromDataTransfer,
  extractXmlEntriesFromZip,
  isSupportedDocumentFile,
  isTauriRuntime,
  isZipFileName,
  readDirectoryHandleRecursively,
  saveBlobWithDirectoryPicker,
  saveBlobWithFilePicker,
  triggerBrowserDownload,
  type ExtractedXmlEntry,
} from './utils/archiveService';
import { parseFatturaPA } from './utils/fatturaParser';
import { generateHelpHtml } from './utils/helpGuideGenerator';
import { generateInvoiceHtml, generateReportHtml } from './utils/htmlGenerator';
import { unwrapP7mOrTsd } from './utils/p7mTsdExtractor';
import { generateInvoicePdfBytes, generateReportPdfBytes } from './utils/pdfGenerator';
import { FULL_DEMO_FATTURA_XML, SAMPLE_FATTURA_XMLS } from './utils/sampleInvoices';
import { formatLogTimestamp, getBaseFileName, sanitizeRelativePath } from './utils/sanitize';
import { APP_BUILD_DATE, APP_VERSION, GITHUB_REPO_URL } from './version';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const [format, setFormat] = useState<OutputFormat>('pdf');
  const [items, setItems] = useState<ProcessedFileItem[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [descrizione, setDescrizione] = useState<string>(() => descrizioneFallback.trim());
  const savePickerAvailable = canUseSaveFilePicker();
  const [askSaveLocation, setAskSaveLocation] = useState<boolean>(
    () => isTauriRuntime() && canUseSaveFilePicker()
  );
  const [exportNotice, setExportNotice] = useState<{
    fileName: string;
    destination: string;
  } | null>(null);

  const [previewState, setPreviewState] = useState<{
    item: ProcessedFileItem | null;
    mode: PreviewMode;
  }>({ item: null, mode: 'invoice' });

  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 'init-log',
      timestamp: formatLogTimestamp(),
      level: 'info',
      message: `Fatturalo versione ${APP_VERSION} pronto in modalità locale client-side`,
      detail: 'Nessun dato viene inviato a server esterni.',
    },
  ]);

  const [demoInvoiceUrl, setDemoInvoiceUrl] = useState<string>('#');
  const [helpGuideUrl, setHelpGuideUrl] = useState<string>('#');

  // Genera i Blob URL per la Fattura demo HTML completa e per la guida Help identica a README.md
  useEffect(() => {
    const demoParsed = parseFatturaPA(FULL_DEMO_FATTURA_XML);
    const demoHtml = generateInvoiceHtml(demoParsed, 'Fattura_Demo_Completa.xml');
    const demoBlobUrl = URL.createObjectURL(
      new Blob([demoHtml], { type: 'text/html;charset=utf-8' })
    );

    const baseHref = typeof window !== 'undefined' ? window.location.href : '';
    const helpHtml = generateHelpHtml(readmeRaw, {
      baseHref,
      imageMap: {
        'docs/screenshots/interfaccia-principale.png': ssInterfaccia,
        'docs/screenshots/anteprima-fattura.png': ssAnteprimaFattura,
        'docs/screenshots/anteprima-report.png': ssAnteprimaReport,
        'docs/screenshots/fattura-demo-html.png': ssFatturaDemo,
      },
    });
    const helpBlobUrl = URL.createObjectURL(
      new Blob([helpHtml], { type: 'text/html;charset=utf-8' })
    );

    setDemoInvoiceUrl(demoBlobUrl);
    setHelpGuideUrl(helpBlobUrl);

    return () => {
      URL.revokeObjectURL(demoBlobUrl);
      URL.revokeObjectURL(helpBlobUrl);
    };
  }, []);

  // Caricamento dinamico della descrizione dal file /descrizione.txt nella root principale
  useEffect(() => {
    let active = true;
    fetch('./descrizione.txt', { cache: 'no-cache' })
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => {
        if (active && text && text.trim().length > 0) {
          setDescrizione(text.trim());
        }
      })
      .catch(() => {
        // Mantiene il contenuto incluso localmente in caso di esecuzione offline file://
      });
    return () => {
      active = false;
    };
  }, []);

  const appendLog = useCallback(
    (
      level: LogLevel,
      message: string,
      detail?: string,
      downloadAction?: LogDownloadAction
    ) => {
      setLogs((prev) => [
        {
          id: createId(),
          timestamp: formatLogTimestamp(),
          level,
          message,
          detail,
          downloadAction,
        },
        ...prev,
      ]);
    },
    []
  );

  /**
   * Elabora ricorsivamente file XML, P7M, TSD e archivi ZIP (anche annidati)
   * registrando ogni fase nel pannello log e proseguendo in caso di file corrotti.
   */
  const processEntriesRecursively = useCallback(
    async (
      entries: ExtractedXmlEntry[],
      originLabel: ProcessedFileItem['sourceType'],
      depth = 0
    ): Promise<{ ok: number; warn: number; err: number }> => {
      const processed: ProcessedFileItem[] = [];
      let okCount = 0;
      let warnCount = 0;
      let errCount = 0;

      for (const entry of entries) {
        const nowStamp = formatLogTimestamp();

        // Se è un archivio ZIP annidato (es. trovato in cartella o in altro ZIP/P7M)
        if (isZipFileName(entry.originalName)) {
          appendLog('info', `Decompressione archivio ZIP in memoria: ${entry.relativePath}...`);
          try {
            const { xmlEntries, ignoredFiles, nestedZipLogs } = await extractXmlEntriesFromZip(
              entry.bytes,
              entry.originalName,
              depth
            );
            for (const nestedMsg of nestedZipLogs) {
              appendLog(nestedMsg.startsWith('Errore') ? 'error' : 'info', nestedMsg);
            }
            if (ignoredFiles.length > 0) {
              appendLog(
                'info',
                `File non supportati ignorati in ${entry.originalName}`,
                `${ignoredFiles.length} file saltati`
              );
            }
            if (xmlEntries.length === 0) {
              appendLog(
                'warning',
                `Nessun file XML/P7M/TSD trovato in ${entry.originalName}`
              );
            } else {
              appendLog(
                'success',
                `Estratti ${xmlEntries.length} file elaborabili da ${entry.originalName}`
              );
              const subStats = await processEntriesRecursively(xmlEntries, 'zip', depth + 1);
              okCount += subStats.ok;
              warnCount += subStats.warn;
              errCount += subStats.err;
            }
          } catch (err) {
            errCount += 1;
            const msg =
              err instanceof Error
                ? err.message
                : 'Archivio ZIP corrotto o formato non supportato.';
            appendLog('error', `Decompressione fallita per ${entry.originalName}`, msg);
          }
          continue;
        }

        // Elaborazione singolo documento (.xml, .p7m, .tsd)
        try {
          if (!isSupportedDocumentFile(entry.originalName)) {
            throw new Error('Estensione non supportata: richiesti file .xml, .p7m o .tsd.');
          }

          let xmlBytes = entry.bytes;
          let resolvedSourceType: ProcessedFileItem['sourceType'] = originLabel;
          const lowerName = entry.originalName.toLowerCase();

          if (lowerName.endsWith('.p7m') || lowerName.endsWith('.tsd')) {
            const kind = lowerName.endsWith('.tsd') ? 'TSD' : 'P7M';
            resolvedSourceType = lowerName.endsWith('.tsd') ? 'tsd' : 'p7m';
            appendLog('info', `Estrazione contenuto ${kind}: ${entry.originalName}...`);

            const extracted = unwrapP7mOrTsd(entry.bytes, entry.originalName);
            for (const step of extracted.steps) {
              appendLog('info', `${entry.originalName}`, step);
            }

            if (extracted.detectedType === 'zip') {
              appendLog(
                'info',
                `Il file ${entry.originalName} contiene un archivio ZIP: avvio decompressione...`
              );
              const subZipRes = await processEntriesRecursively(
                [
                  {
                    originalName: extracted.suggestedName.endsWith('.zip')
                      ? extracted.suggestedName
                      : `${extracted.suggestedName}.zip`,
                    relativePath: entry.relativePath,
                    bytes: extracted.bytes,
                  },
                ],
                resolvedSourceType,
                depth + 1
              );
              okCount += subZipRes.ok;
              warnCount += subZipRes.warn;
              errCount += subZipRes.err;
              continue;
            }

            if (extracted.detectedType !== 'xml') {
              throw new Error(
                `Il contenuto estratto da ${entry.originalName} non è un file XML valido.`
              );
            }

            xmlBytes = extracted.bytes;
          }

          const parsed = parseFatturaPA(xmlBytes);
          const status = parsed.warnings.length > 0 ? 'warning' : 'success';
          if (status === 'warning') {
            warnCount += 1;
            appendLog(
              'warning',
              `Elaborato con avvisi: ${entry.originalName}`,
              parsed.warnings.join(' · ')
            );
          } else {
            okCount += 1;
            const firstBody = parsed.bodies[0];
            appendLog(
              'success',
              `Fattura convertibile (${format.toUpperCase()}): ${entry.originalName}`,
              firstBody
                ? `${firstBody.tipoDocumento} n. ${firstBody.numero || '—'} (${parsed.cedente.denominazione})`
                : undefined
            );
          }

          processed.push({
            id: createId(),
            originalName: entry.originalName,
            relativePath: entry.relativePath,
            sourceType: resolvedSourceType,
            status,
            parsed,
            processedAt: nowStamp,
          });
        } catch (err) {
          errCount += 1;
          const errorMessage =
            err instanceof Error
              ? err.message
              : 'Errore sconosciuto durante estrazione o parsing XML.';
          appendLog('error', `Errore file ${entry.originalName}`, errorMessage);

          processed.push({
            id: createId(),
            originalName: entry.originalName,
            relativePath: entry.relativePath,
            sourceType: originLabel,
            status: 'error',
            errorMessage,
            processedAt: nowStamp,
          });
        }
      }

      if (processed.length > 0) {
        setItems((prev) => [...processed, ...prev]);
      }

      return { ok: okCount, warn: warnCount, err: errCount };
    },
    [appendLog, format]
  );

  // 1. Caricamento file .XML / .P7M / .TSD singoli o multipli
  const handleXmlFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsBusy(true);
      appendLog('info', `Caricamento di ${files.length} file avviato...`);

      try {
        const entries: ExtractedXmlEntry[] = [];
        for (const file of files) {
          const buffer = await file.arrayBuffer();
          entries.push({
            originalName: file.name,
            relativePath: sanitizeRelativePath(file.name),
            bytes: new Uint8Array(buffer),
          });
        }
        const stats = await processEntriesRecursively(entries, 'xml');
        appendLog(
          stats.err > 0 ? 'warning' : 'info',
          'Riepilogo caricamento file',
          `${stats.ok} validi, ${stats.warn} con avvisi, ${stats.err} con errori.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura file dal browser.';
        appendLog('error', 'Errore durante la lettura dei file selezionati', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processEntriesRecursively]
  );

  // 2. Caricamento e decompressione archivi .ZIP in memoria (inclusi P7M/TSD/ZIP interni)
  const handleZipFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsBusy(true);
      try {
        const entries: ExtractedXmlEntry[] = [];
        for (const zipFile of files) {
          entries.push({
            originalName: zipFile.name,
            relativePath: sanitizeRelativePath(zipFile.name),
            bytes: new Uint8Array(await zipFile.arrayBuffer()),
          });
        }
        const stats = await processEntriesRecursively(entries, 'zip');
        appendLog(
          stats.err > 0 ? 'warning' : 'info',
          'Riepilogo archivi ZIP',
          `${stats.ok} validi, ${stats.warn} con avvisi, ${stats.err} con errori.`
        );
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processEntriesRecursively]
  );

  // 3a. Caricamento cartella tramite fallback universale webkitdirectory (compatibile HTTP e iframe)
  const handleFolderFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const allFiles = Array.from(fileList);
      if (allFiles.length === 0) return;

      setIsBusy(true);
      appendLog(
        'info',
        `Scansione cartella locale completata: rilevati ${allFiles.length} file totali`
      );

      try {
        const entries: ExtractedXmlEntry[] = [];
        let ignoredCount = 0;

        for (const file of allFiles) {
          if (file.name.startsWith('._')) continue;
          if (!isSupportedDocumentFile(file.name) && !isZipFileName(file.name)) {
            ignoredCount += 1;
            continue;
          }
          const rel =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
          const buffer = await file.arrayBuffer();
          entries.push({
            originalName: file.name,
            relativePath: sanitizeRelativePath(rel),
            bytes: new Uint8Array(buffer),
          });
        }

        if (ignoredCount > 0) {
          appendLog('info', `File non supportati nella cartella ignorati: ${ignoredCount}`);
        }
        if (entries.length === 0) {
          appendLog(
            'warning',
            'Nessun file .xml, .p7m, .tsd o .zip individuato nella cartella selezionata.'
          );
        } else {
          const stats = await processEntriesRecursively(entries, 'folder');
          appendLog(
            stats.err > 0 ? 'warning' : 'info',
            'Riepilogo scansione cartella',
            `${stats.ok} validi, ${stats.warn} con avvisi, ${stats.err} con errori.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura cartella.';
        appendLog('error', 'Errore durante la scansione della cartella', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processEntriesRecursively]
  );

  // 3b. Selezione cartella tramite File System Access API con fallback automatico su SecurityError
  const handlePickDirectoryModern = useCallback(
    async (fallbackToInput: () => void) => {
      const win = window as unknown as {
        showDirectoryPicker?: () => Promise<unknown>;
      };
      if (!win.showDirectoryPicker) {
        fallbackToInput();
        return;
      }

      try {
        setIsBusy(true);
        const dirHandle = await win.showDirectoryPicker();
        appendLog('info', 'Scansione ricorsiva cartella tramite File System Access API...');
        const { xmlEntries, zipEntries, ignoredCount } =
          await readDirectoryHandleRecursively(dirHandle);
        if (ignoredCount > 0) {
          appendLog('info', `File non supportati nella cartella ignorati: ${ignoredCount}`);
        }
        const combined = [...xmlEntries, ...zipEntries];
        if (combined.length === 0) {
          appendLog(
            'warning',
            'Nessun file .xml, .p7m, .tsd o .zip trovato nella cartella selezionata.'
          );
        } else {
          const stats = await processEntriesRecursively(combined, 'folder');
          appendLog(
            stats.err > 0 ? 'warning' : 'info',
            'Riepilogo scansione cartella',
            `${stats.ok} validi, ${stats.warn} con avvisi, ${stats.err} con errori.`
          );
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          appendLog('info', 'Selezione cartella annullata dall’utente.');
        } else if (
          err instanceof Error &&
          (err.name === 'SecurityError' || err.name === 'NotAllowedError')
        ) {
          appendLog(
            'info',
            'Selezione cartella standard attivata',
            'File System Access API non disponibile in questo contesto.'
          );
          fallbackToInput();
        } else {
          const msg = err instanceof Error ? err.message : 'Errore accesso cartella.';
          appendLog('error', 'Errore lettura cartella locale', msg);
        }
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processEntriesRecursively]
  );

  // 3c. Drag & drop di file XML, P7M, TSD, archivi ZIP o intere cartelle
  const handleDataTransferDrop = useCallback(
    async (dataTransfer: DataTransfer) => {
      setIsBusy(true);
      try {
        const { xmlEntries, zipFiles, ignoredCount } =
          await extractEntriesFromDataTransfer(dataTransfer);

        if (ignoredCount > 0) {
          appendLog('info', `File non supportati ignorati nel trascinamento: ${ignoredCount}`);
        }

        const zipEntries: ExtractedXmlEntry[] = [];
        for (const zf of zipFiles) {
          zipEntries.push({
            originalName: zf.name,
            relativePath: sanitizeRelativePath(zf.name),
            bytes: new Uint8Array(await zf.arrayBuffer()),
          });
        }

        const allEntries = [...xmlEntries, ...zipEntries];
        if (allEntries.length === 0) {
          appendLog(
            'warning',
            'Nessun file .xml, .p7m, .tsd o .zip rilevato negli elementi trascinati.'
          );
        } else {
          const stats = await processEntriesRecursively(allEntries, 'folder');
          appendLog(
            stats.err > 0 ? 'warning' : 'info',
            'Riepilogo trascinamento',
            `${stats.ok} validi, ${stats.warn} con avvisi, ${stats.err} con errori.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura elementi trascinati.';
        appendLog('error', 'Errore durante il caricamento tramite trascinamento', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processEntriesRecursively]
  );

  // Caricamento fattura di esempio integrata
  const handleLoadSample = useCallback(async () => {
    appendLog('info', 'Caricamento fattura FatturaPA di esempio...');
    const entries: ExtractedXmlEntry[] = SAMPLE_FATTURA_XMLS.map((s) => ({
      originalName: s.fileName,
      relativePath: s.fileName,
      bytes: new TextEncoder().encode(s.xmlContent),
    }));
    await processEntriesRecursively(entries, 'sample');
  }, [appendLog, processEntriesRecursively]);

  // Azione del tasto cartellina nei log (Opzione B)
  const handleOpenDownloadFolder = useCallback(
    async (action: LogDownloadAction) => {
      if (!canUseNativeDirectoryPicker()) {
        appendLog(
          'warning',
          `Impossibile aprire la cartella locale per ${action.fileName}`,
          'Il browser blocca l’accesso diretto alle cartelle locali su HTTP standard o all’interno di un iframe. Trovi il file nella Cartella Download predefinita del browser.'
        );
        return;
      }

      try {
        const { folderName, handle } = await saveBlobWithDirectoryPicker(
          action.fileName,
          action.blob,
          action.directoryHandle
        );
        appendLog(
          'success',
          `File salvato nella cartella scelta: ${action.fileName}`,
          `Cartella: ${folderName}`,
          {
            fileName: action.fileName,
            destinationLabel: folderName,
            blob: action.blob,
            directoryHandle: handle,
          }
        );
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          appendLog('info', 'Selezione cartella di destinazione annullata.');
        } else {
          const msg = err instanceof Error ? err.message : 'Accesso cartella negato dal browser.';
          appendLog('warning', `Accesso cartella non consentito per ${action.fileName}`, msg);
        }
      }
    },
    [appendLog]
  );

  // Helper unificato per download diretto o tramite finestra "Salva con nome" (Tauri / desktop)
  const performDownload = useCallback(
    async (
      blob: Blob,
      defaultFileName: string,
      successMessage: string,
      successDetail?: string
    ): Promise<void> => {
      const defaultDestination = isTauriRuntime()
        ? 'Cartella Download predefinita di Windows'
        : 'Cartella Download del browser';

      if (askSaveLocation && canUseSaveFilePicker()) {
        try {
          const { savedFileName } = await saveBlobWithFilePicker(defaultFileName, blob);
          const chosenDestination = 'Cartella scelta dall’utente (Salva con nome)';
          setExportNotice({ fileName: savedFileName, destination: chosenDestination });
          appendLog('success', `${successMessage}: ${savedFileName}`, successDetail, {
            fileName: savedFileName,
            destinationLabel: chosenDestination,
            blob,
          });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            appendLog('info', `Salvataggio annullato dall’utente per ${defaultFileName}`);
            return;
          }
          const fallbackMsg =
            err instanceof Error
              ? err.message
              : 'Finestra "Salva con nome" non disponibile in questo contesto.';
          triggerBrowserDownload(blob, defaultFileName);
          setExportNotice({ fileName: defaultFileName, destination: defaultDestination });
          appendLog(
            'warning',
            `Salvataggio diretto in ${defaultDestination}: ${defaultFileName}`,
            `${fallbackMsg}${successDetail ? ` · ${successDetail}` : ''}`,
            {
              fileName: defaultFileName,
              destinationLabel: defaultDestination,
              blob,
            }
          );
          return;
        }
      }

      triggerBrowserDownload(blob, defaultFileName);
      setExportNotice({ fileName: defaultFileName, destination: defaultDestination });
      appendLog('success', `${successMessage}: ${defaultFileName}`, successDetail, {
        fileName: defaultFileName,
        destinationLabel: defaultDestination,
        blob,
      });
    },
    [appendLog, askSaveLocation]
  );

  // Esportazione ZIP nelle 3 modalità richieste (con suffisso _pdf.zip o _html.zip)
  const handleExportZip = useCallback(
    async (mode: ZipExportMode) => {
      setIsBusy(true);
      const modeDesc =
        mode === 'invoices_only'
          ? 'solo fatture convertite'
          : mode === 'reports_only'
            ? 'solo report tecnici'
            : 'fatture convertite e report tecnici';

      appendLog(
        'info',
        `Generazione archivio ZIP (${modeDesc}) in formato ${format.toUpperCase()}...`
      );

      try {
        const result = await buildExportZip(items, format, mode);
        const detail = `${result.invoiceCount} fatture · ${result.reportCount} report${result.skippedCount > 0 ? ` · ${result.skippedCount} file con errori esclusi` : ''}`;
        await performDownload(result.blob, result.zipFileName, 'Archivio scaricato', detail);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore generazione ZIP.';
        appendLog('error', 'Impossibile generare l’archivio ZIP', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, format, items, performDownload]
  );

  // Download singolo documento (Fattura o Report)
  const handleDownloadSingleInvoice = useCallback(
    async (item: ProcessedFileItem, targetFormat: OutputFormat = format) => {
      if (!item.parsed) return;
      const base = getBaseFileName(item.originalName);
      const outName = `${base}.${targetFormat}`;

      const blob =
        targetFormat === 'html'
          ? new Blob([generateInvoiceHtml(item.parsed, item.originalName)], {
              type: 'text/html;charset=utf-8',
            })
          : new Blob(
              [generateInvoicePdfBytes(item.parsed, item.originalName).buffer as ArrayBuffer],
              { type: 'application/pdf' }
            );

      await performDownload(blob, outName, 'Esportazione singola completata');
    },
    [format, performDownload]
  );

  const handleDownloadSingleReport = useCallback(
    async (item: ProcessedFileItem, targetFormat: OutputFormat = format) => {
      if (!item.parsed) return;
      const base = getBaseFileName(item.originalName);
      const outName = `${base}_report.${targetFormat}`;

      const blob =
        targetFormat === 'html'
          ? new Blob([generateReportHtml(item.parsed, item.originalName)], {
              type: 'text/html;charset=utf-8',
            })
          : new Blob(
              [generateReportPdfBytes(item.parsed, item.originalName).buffer as ArrayBuffer],
              { type: 'application/pdf' }
            );

      await performDownload(blob, outName, 'Report tecnico generato');
    },
    [format, performDownload]
  );

  const validCount = useMemo(
    () => items.filter((item) => item.status !== 'error' && item.parsed).length,
    [items]
  );

  return (
    <div className="min-h-screen flex flex-col bg-white text-black">
      {/* Header centrato con titolo "Fatturalo versione 2.1" in verde scuro #004d00 e descrizione da /descrizione.txt */}
      <header className="mx-auto w-full max-w-6xl px-6 pt-10 pb-6 text-center">
        <h1 className="text-4xl font-bold tracking-tight text-[#004d00]">
          Fatturalo versione {APP_VERSION}
        </h1>
        <div className="mx-auto mt-4 max-w-3xl text-base leading-relaxed text-black">
          <SafeDescription html={descrizione} />
        </div>
      </header>

      {/* Area Operativa, Elenco Documenti e Pannello Log */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 pb-12">
        <OperationalControls
          format={format}
          onFormatChange={(nextFormat) => {
            setFormat(nextFormat);
            appendLog('info', `Formato di output impostato su ${nextFormat.toUpperCase()}`);
          }}
          askSaveLocation={askSaveLocation}
          onAskSaveLocationChange={(ask) => {
            setAskSaveLocation(ask);
            appendLog(
              'info',
              ask
                ? 'Modalità "Chiedi dove salvare" attivata per i prossimi export.'
                : 'Modalità download diretto nella cartella predefinita attivata.'
            );
          }}
          savePickerAvailable={savePickerAvailable}
          exportNotice={exportNotice}
          onDismissExportNotice={() => setExportNotice(null)}
          onXmlFilesSelected={handleXmlFilesSelected}
          onZipFilesSelected={handleZipFilesSelected}
          onFolderFilesSelected={handleFolderFilesSelected}
          onPickDirectoryModern={handlePickDirectoryModern}
          onDataTransferDrop={handleDataTransferDrop}
          onLoadSample={handleLoadSample}
          demoInvoiceUrl={demoInvoiceUrl}
          helpGuideUrl={helpGuideUrl}
          onExportZip={handleExportZip}
          validCount={validCount}
          isBusy={isBusy}
        />

        <InvoiceQueueTable
          items={items}
          format={format}
          onPreview={(item, mode) => setPreviewState({ item, mode })}
          onDownloadSingleInvoice={(item) => handleDownloadSingleInvoice(item, format)}
          onDownloadSingleReport={(item) => handleDownloadSingleReport(item, format)}
          onRemoveItem={(id) => {
            setItems((prev) => prev.filter((item) => item.id !== id));
          }}
          onClearAll={() => {
            setItems([]);
            appendLog('info', 'Elenco documenti svuotato.');
          }}
        />

        <LogPanel
          logs={logs}
          onClearLogs={() => setLogs([])}
          onOpenDownloadFolder={handleOpenDownloadFolder}
        />
      </main>

      {/* Footer: GitHub a sinistra, Versione + data al centro, firma a destra — tutto in corsivo verde scuro #004d00 */}
      <footer className="mx-auto w-full max-w-6xl border-t border-neutral-200 px-6 py-5 grid grid-cols-1 gap-2 items-center text-center sm:grid-cols-3 text-sm italic font-medium text-[#004d00]">
        <div className="flex justify-center sm:justify-start">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Verifica il codice sorgente di Fatturalo su GitHub"
            title="Codice sorgente su GitHub"
            className="inline-flex items-center gap-1.5 text-[#004d00] hover:opacity-80 transition-opacity"
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="currentColor"
              aria-hidden="true"
              className="shrink-0"
            >
              <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12Z" />
            </svg>
            <span>GitHub</span>
          </a>
        </div>
        <div className="text-center">
          Versione n. {APP_VERSION} - Generata in data {APP_BUILD_DATE}
        </div>
        <div className="flex justify-center sm:justify-end">
          <span>made by Ancucchi</span>
        </div>
      </footer>

      {/* Modale di anteprima fattura / report tecnico */}
      <PreviewModal
        item={previewState.item}
        mode={previewState.mode}
        format={format}
        onModeChange={(mode) => setPreviewState((prev) => ({ ...prev, mode }))}
        onClose={() => setPreviewState({ item: null, mode: 'invoice' })}
        onDownloadInvoice={handleDownloadSingleInvoice}
        onDownloadReport={handleDownloadSingleReport}
      />
    </div>
  );
}
