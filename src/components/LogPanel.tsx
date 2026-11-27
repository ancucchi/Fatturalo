import React, { useState } from 'react';
import { Copy, Download, Trash2, Check, FolderOpen } from 'lucide-react';
import type { LogDownloadAction, LogEntry, LogLevel } from '../types/fattura';
import { copyTextToClipboard, triggerBrowserDownload } from '../utils/archiveService';

interface LogPanelProps {
  logs: LogEntry[];
  onClearLogs: () => void;
  onOpenDownloadFolder: (action: LogDownloadAction) => void;
}

const LEVEL_STYLES: Record<LogLevel, { label: string; textClass: string; rowClass: string }> = {
  info: {
    label: 'INFO',
    textClass: 'text-neutral-700',
    rowClass: 'bg-white',
  },
  success: {
    label: 'OK',
    textClass: 'text-[#004d00]',
    rowClass: 'bg-white',
  },
  warning: {
    label: 'AVVISO',
    textClass: 'text-amber-800',
    rowClass: 'bg-amber-50/50',
  },
  error: {
    label: 'ERRORE',
    textClass: 'text-red-700',
    rowClass: 'bg-red-50/60',
  },
};

/**
 * Pannello dei log operativi in tempo reale con timestamp, copia negli appunti,
 * esportazione .txt e tasto cartellina per la destinazione dei download.
 */
export const LogPanel: React.FC<LogPanelProps> = ({
  logs,
  onClearLogs,
  onOpenDownloadFolder,
}) => {
  const [copied, setCopied] = useState(false);

  const formatAllLogsAsText = () =>
    logs
      .map((entry) => {
        const dest = entry.downloadAction
          ? ` [Destinazione: ${entry.downloadAction.destinationLabel}]`
          : '';
        return `[${entry.timestamp}] [${LEVEL_STYLES[entry.level].label}] ${entry.message}${entry.detail ? ` — ${entry.detail}` : ''}${dest}`;
      })
      .join('\n');

  const handleCopy = async () => {
    const text = formatAllLogsAsText();
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportTxt = () => {
    const text = formatAllLogsAsText();
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerBrowserDownload(blob, `fatturalo_log_${stamp}.txt`);
  };

  const errorCount = logs.filter((l) => l.level === 'error').length;
  const warningCount = logs.filter((l) => l.level === 'warning').length;

  return (
    <section aria-labelledby="log-heading" className="border border-neutral-300 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
        <div>
          <h2 id="log-heading" className="text-lg font-bold text-black">
            Registro operazioni in tempo reale
          </h2>
          <p className="mt-0.5 text-xs text-neutral-600 tabular-nums">
            {logs.length} eventi registrati · {warningCount} avvisi · {errorCount} errori
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={logs.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-black transition-colors hover:border-black disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#004d00]" aria-hidden="true" />
                Copiato
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copia log
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportTxt}
            disabled={logs.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-black transition-colors hover:border-black disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Esporta log (.txt)
          </button>

          <button
            type="button"
            onClick={onClearLogs}
            disabled={logs.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-black transition-colors hover:border-red-700 hover:text-red-700 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Pulisci
          </button>
        </div>
      </div>

      <div
        className="mt-4 max-h-72 overflow-y-auto border border-neutral-200 font-mono text-xs"
        role="log"
        aria-live="polite"
      >
        {logs.length === 0 ? (
          <div className="p-4 text-center font-sans text-sm text-neutral-600">
            Nessuna operazione registrata. Carica un file XML, P7M, TSD, uno ZIP o una cartella per iniziare.
          </div>
        ) : (
          <ul className="divide-y divide-neutral-200">
            {logs.map((entry) => {
              const style = LEVEL_STYLES[entry.level];
              return (
                <li
                  key={entry.id}
                  className={`flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:gap-3 ${style.rowClass}`}
                >
                  <span className="shrink-0 text-neutral-500 tabular-nums">{entry.timestamp}</span>
                  <span className={`w-14 shrink-0 font-bold ${style.textClass}`}>
                    [{style.label}]
                  </span>
                  <div className="min-w-0 flex-1 font-sans text-xs text-black">
                    <span className="font-medium">{entry.message}</span>
                    {entry.detail && (
                      <span className="ml-1.5 text-neutral-700">— {entry.detail}</span>
                    )}
                    {entry.downloadAction && (
                      <span className="ml-2 text-neutral-700">
                        · Cartella destinazione: <strong>{entry.downloadAction.destinationLabel}</strong>
                      </span>
                    )}
                  </div>
                  {entry.downloadAction && (
                    <button
                      type="button"
                      onClick={() => onOpenDownloadFolder(entry.downloadAction!)}
                      aria-label={`Apri o scegli cartella di destinazione per ${entry.downloadAction.fileName}`}
                      title={`Apri / scegli cartella di destinazione per ${entry.downloadAction.fileName}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center border border-neutral-300 bg-white text-[#004d00] transition-colors hover:border-[#004d00] hover:bg-[#f4f8f4] cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};
