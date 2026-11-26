/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Fatturalo — Applicazione web 100% client-side per l'analisi e la conversione
 * di Fatture Elettroniche italiane (FatturaPA XML) in HTML e PDF.
 */

import { useCallback, useMemo, useState } from 'react';
import { InvoiceQueueTable, type PreviewMode } from './components/InvoiceQueueTable';
import { LogPanel } from './components/LogPanel';
import { OperationalControls } from './components/OperationalControls';
import { PreviewModal } from './components/PreviewModal';
import type {
  LogEntry,
  LogLevel,
  OutputFormat,
  ProcessedFileItem,
  ZipExportMode,
} from './types/fattura';
import {
  buildExportZip,
  extractEntriesFromDataTransfer,
  extractXmlEntriesFromZip,
  readDirectoryHandleRecursively,
  triggerBrowserDownload,
  type ExtractedXmlEntry,
} from './utils/archiveService';
import { parseFatturaPA } from './utils/fatturaParser';
import { generateInvoiceHtml, generateReportHtml } from './utils/htmlGenerator';
import { generateInvoicePdfBytes, generateReportPdfBytes } from './utils/pdfGenerator';
import { SAMPLE_FATTURA_XMLS } from './utils/sampleInvoices';
import { formatLogTimestamp, getBaseFileName, sanitizeRelativePath } from './utils/sanitize';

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

  const [previewState, setPreviewState] = useState<{
    item: ProcessedFileItem | null;
    mode: PreviewMode;
  }>({ item: null, mode: 'invoice' });

  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 'init-log',
      timestamp: formatLogTimestamp(),
      level: 'info',
      message: 'Fatturalo pronto in modalità locale client-side',
      detail: 'Nessun dato viene inviato a server esterni.',
    },
  ]);

  const appendLog = useCallback((level: LogLevel, message: string, detail?: string) => {
    setLogs((prev) => [
      {
        id: createId(),
        timestamp: formatLogTimestamp(),
        level,
        message,
        detail,
      },
      ...prev,
    ]);
  }, []);

  /**
   * Elabora un batch di file XML estratti (da selezione diretta, ZIP o cartella)
   * senza interrompere il flusso in caso di file corrotti o non conformi.
   */
  const processXmlBatch = useCallback(
    (entries: ExtractedXmlEntry[], sourceType: ProcessedFileItem['sourceType']) => {
      const processed: ProcessedFileItem[] = [];
      let okCount = 0;
      let warnCount = 0;
      let errCount = 0;

      for (const entry of entries) {
        const nowStamp = formatLogTimestamp();
        try {
          if (!/\.xml$/i.test(entry.originalName)) {
            throw new Error('Estensione non supportata: richiesto file .xml');
          }
          const parsed = parseFatturaPA(entry.bytes);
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
              `Fattura convertibile: ${entry.originalName}`,
              firstBody
                ? `${firstBody.tipoDocumento} n. ${firstBody.numero || '—'} (${parsed.cedente.denominazione})`
                : undefined
            );
          }

          processed.push({
            id: createId(),
            originalName: entry.originalName,
            relativePath: entry.relativePath,
            sourceType,
            status,
            parsed,
            processedAt: nowStamp,
          });
        } catch (err) {
          errCount += 1;
          const errorMessage =
            err instanceof Error ? err.message : 'Errore sconosciuto durante il parsing XML.';
          appendLog('error', `Errore file ${entry.originalName}`, errorMessage);

          processed.push({
            id: createId(),
            originalName: entry.originalName,
            relativePath: entry.relativePath,
            sourceType,
            status: 'error',
            errorMessage,
            processedAt: nowStamp,
          });
        }
      }

      if (processed.length > 0) {
        setItems((prev) => [...processed, ...prev]);
        appendLog(
          errCount > 0 ? 'warning' : 'info',
          `Riepilogo batch (${sourceType.toUpperCase()})`,
          `${okCount} validi, ${warnCount} con avvisi, ${errCount} con errori.`
        );
      }
    },
    [appendLog]
  );

  // 1. Caricamento file .XML singoli o multipli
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
        processXmlBatch(entries, 'xml');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura file dal browser.';
        appendLog('error', 'Errore durante la lettura dei file selezionati', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processXmlBatch]
  );

  // 2. Caricamento e decompressione archivi .ZIP in memoria
  const handleZipFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsBusy(true);
      for (const zipFile of files) {
        appendLog('info', `Decompressione archivio ZIP in memoria: ${zipFile.name}...`);
        try {
          const buffer = await zipFile.arrayBuffer();
          const { xmlEntries, ignoredFiles } = await extractXmlEntriesFromZip(
            buffer,
            zipFile.name
          );
          if (ignoredFiles.length > 0) {
            appendLog(
              'info',
              `File non XML ignorati in ${zipFile.name}`,
              `${ignoredFiles.length} file saltati`
            );
          }
          if (xmlEntries.length === 0) {
            appendLog(
              'warning',
              `Nessun file .xml trovato in ${zipFile.name}`,
              'Verifica che l’archivio contenga file XML FatturaPA.'
            );
          } else {
            appendLog(
              'success',
              `Estratti ${xmlEntries.length} file XML da ${zipFile.name}`
            );
            processXmlBatch(xmlEntries, 'zip');
          }
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Archivio ZIP corrotto o formato non supportato.';
          appendLog('error', `Decompressione fallita per ${zipFile.name}`, msg);
        }
      }
      setIsBusy(false);
    },
    [appendLog, processXmlBatch]
  );

  // 3a. Caricamento cartella tramite fallback universale webkitdirectory (compatibile HTTP)
  const handleFolderFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const allFiles = Array.from(fileList);
      if (allFiles.length === 0) return;

      setIsBusy(true);
      appendLog(
        'info',
        `Scansione cartella locale completata: trovati ${allFiles.length} file totali`
      );

      try {
        const entries: ExtractedXmlEntry[] = [];
        let ignoredCount = 0;

        for (const file of allFiles) {
          if (file.name.startsWith('._')) continue;
          if (!/\.xml$/i.test(file.name)) {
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
          appendLog('info', `File non XML nella cartella ignorati: ${ignoredCount}`);
        }
        if (entries.length === 0) {
          appendLog('warning', 'Nessun file .xml individuato nella cartella selezionata.');
        } else {
          processXmlBatch(entries, 'folder');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura cartella.';
        appendLog('error', 'Errore durante la scansione della cartella', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, processXmlBatch]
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
        const { xmlEntries, ignoredCount } = await readDirectoryHandleRecursively(dirHandle);
        if (ignoredCount > 0) {
          appendLog('info', `File non XML nella cartella ignorati: ${ignoredCount}`);
        }
        if (xmlEntries.length === 0) {
          appendLog('warning', 'Nessun file .xml trovato nella cartella selezionata.');
        } else {
          processXmlBatch(xmlEntries, 'folder');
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
    [appendLog, processXmlBatch]
  );

  // 3c. Drag & drop di file XML, archivi ZIP o intere cartelle
  const handleDataTransferDrop = useCallback(
    async (dataTransfer: DataTransfer) => {
      setIsBusy(true);
      try {
        const { xmlEntries, zipFiles, ignoredCount } =
          await extractEntriesFromDataTransfer(dataTransfer);

        if (ignoredCount > 0) {
          appendLog('info', `File non supportati ignorati nel trascinamento: ${ignoredCount}`);
        }
        if (xmlEntries.length > 0) {
          processXmlBatch(xmlEntries, 'folder');
        }
        if (zipFiles.length > 0) {
          await handleZipFilesSelected(zipFiles);
        }
        if (xmlEntries.length === 0 && zipFiles.length === 0) {
          appendLog(
            'warning',
            'Nessun file .xml o .zip rilevato negli elementi trascinati.'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore lettura elementi trascinati.';
        appendLog('error', 'Errore durante il caricamento tramite trascinamento', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, handleZipFilesSelected, processXmlBatch]
  );

  // Caricamento fattura di esempio integrata
  const handleLoadSample = useCallback(() => {
    appendLog('info', 'Caricamento fattura FatturaPA di esempio...');
    const entries: ExtractedXmlEntry[] = SAMPLE_FATTURA_XMLS.map((s) => ({
      originalName: s.fileName,
      relativePath: s.fileName,
      bytes: new TextEncoder().encode(s.xmlContent),
    }));
    processXmlBatch(entries, 'sample');
  }, [appendLog, processXmlBatch]);

  // Esportazione ZIP nelle 3 modalità richieste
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
        triggerBrowserDownload(result.blob, result.zipFileName);
        appendLog(
          'success',
          `Archivio scaricato: ${result.zipFileName}`,
          `${result.invoiceCount} fatture · ${result.reportCount} report${result.skippedCount > 0 ? ` · ${result.skippedCount} file con errori esclusi` : ''}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore generazione ZIP.';
        appendLog('error', 'Impossibile generare l’archivio ZIP', msg);
      } finally {
        setIsBusy(false);
      }
    },
    [appendLog, format, items]
  );

  // Download singolo documento (Fattura o Report)
  const handleDownloadSingleInvoice = useCallback(
    (item: ProcessedFileItem, targetFormat: OutputFormat = format) => {
      if (!item.parsed) return;
      const base = getBaseFileName(item.originalName);
      const outName = `${base}.${targetFormat}`;

      if (targetFormat === 'html') {
        const html = generateInvoiceHtml(item.parsed, item.originalName);
        triggerBrowserDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), outName);
      } else {
        const pdfBytes = generateInvoicePdfBytes(item.parsed, item.originalName);
        triggerBrowserDownload(
          new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
          outName
        );
      }
      appendLog('success', `Esportazione singola completata: ${outName}`);
    },
    [appendLog, format]
  );

  const handleDownloadSingleReport = useCallback(
    (item: ProcessedFileItem, targetFormat: OutputFormat = format) => {
      if (!item.parsed) return;
      const base = getBaseFileName(item.originalName);
      const outName = `${base}_report.${targetFormat}`;

      if (targetFormat === 'html') {
        const html = generateReportHtml(item.parsed, item.originalName);
        triggerBrowserDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), outName);
      } else {
        const pdfBytes = generateReportPdfBytes(item.parsed, item.originalName);
        triggerBrowserDownload(
          new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
          outName
        );
      }
      appendLog('success', `Report tecnico generato: ${outName}`);
    },
    [appendLog, format]
  );

  const validCount = useMemo(
    () => items.filter((item) => item.status !== 'error' && item.parsed).length,
    [items]
  );

  return (
    <div className="min-h-screen flex flex-col bg-white text-black">
      {/* Header centrato con titolo in verde scuro #004d00 e descrizione (<= 100 parole) */}
      <header className="mx-auto w-full max-w-6xl px-6 pt-10 pb-6 text-center">
        <h1 className="text-4xl font-bold tracking-tight text-[#004d00]">Fatturalo</h1>
        <p className="mx-auto mt-4 max-w-3xl text-base leading-relaxed text-black">
          Fatturalo converte e analizza localmente i file XML della Fattura Elettronica italiana
          (FatturaPA) trasformandoli in documenti HTML o PDF pronti per la consultazione e
          l’archiviazione. Ogni operazione — lettura dei file, decompressione degli archivi ZIP,
          scansione delle cartelle e generazione dei report tecnici — avviene interamente nel tuo
          browser, senza inviare alcun dato a server esterni. L’applicazione funziona anche su
          protocollo HTTP standard e offline.
        </p>
      </header>

      {/* Area Operativa, Elenco Documenti e Pannello Log */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 pb-12">
        <OperationalControls
          format={format}
          onFormatChange={(nextFormat) => {
            setFormat(nextFormat);
            appendLog('info', `Formato di output impostato su ${nextFormat.toUpperCase()}`);
          }}
          onXmlFilesSelected={handleXmlFilesSelected}
          onZipFilesSelected={handleZipFilesSelected}
          onFolderFilesSelected={handleFolderFilesSelected}
          onPickDirectoryModern={handlePickDirectoryModern}
          onDataTransferDrop={handleDataTransferDrop}
          onLoadSample={handleLoadSample}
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
        />
      </main>

      {/* Footer in basso a destra con firma in corsivo verde scuro #004d00 */}
      <footer className="mx-auto w-full max-w-6xl border-t border-neutral-200 px-6 py-5 flex justify-end">
        <span className="italic text-sm font-medium text-[#004d00]">made by Ancucchi</span>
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
