import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileSpreadsheet,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { OutputFormat, ProcessedFileItem } from '../types/fattura';
import { formatCurrency, formatDateIt } from '../utils/sanitize';

export type PreviewMode = 'invoice' | 'report';

interface InvoiceQueueTableProps {
  items: ProcessedFileItem[];
  format: OutputFormat;
  onPreview: (item: ProcessedFileItem, mode: PreviewMode) => void;
  onDownloadSingleInvoice: (item: ProcessedFileItem) => void;
  onDownloadSingleReport: (item: ProcessedFileItem) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

type StatusFilter = 'all' | 'success' | 'warning' | 'error';

/**
 * Tabella delle fatture elaborate con ricerca live, filtri per stato,
 * avviso non bloccante per file corrotti e azioni rapide su Fattura e Report.
 */
export const InvoiceQueueTable: React.FC<InvoiceQueueTableProps> = ({
  items,
  format,
  onPreview,
  onDownloadSingleInvoice,
  onDownloadSingleReport,
  onRemoveItem,
  onClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const counts = useMemo(() => {
    let success = 0;
    let warning = 0;
    let error = 0;
    for (const item of items) {
      if (item.status === 'success') success += 1;
      else if (item.status === 'warning') warning += 1;
      else error += 1;
    }
    return { total: items.length, success, warning, error };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const body = item.parsed?.bodies[0];
      const haystack = [
        item.originalName,
        item.relativePath,
        item.parsed?.cedente.denominazione,
        item.parsed?.cedente.idCodice,
        item.parsed?.cessionario.denominazione,
        body?.numero,
        item.errorMessage,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query, statusFilter]);

  // Reset automatico della chiusura banner se arrivano nuovi errori
  React.useEffect(() => {
    if (counts.error > 0) {
      setBannerDismissed(false);
    }
  }, [counts.error]);

  return (
    <section aria-labelledby="queue-heading" className="border border-neutral-300 bg-white p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-neutral-200 pb-4">
        <div>
          <h2 id="queue-heading" className="text-lg font-bold text-black">
            Documenti elaborati
          </h2>
          <p className="mt-0.5 text-xs text-neutral-700 tabular-nums">
            {counts.total} file caricati · {counts.success} validi · {counts.warning} con avvisi ·{' '}
            {counts.error} con errori
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-black transition-colors hover:border-red-700 hover:text-red-700 whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Svuota elenco
          </button>
        )}
      </div>

      {/* Avviso visivo non bloccante per file corrotti o non conformi */}
      {counts.error > 0 && !bannerDismissed && (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-4 border border-red-700 bg-red-50 p-4 text-sm text-black"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <p className="font-bold text-red-800">
                Rilevati {counts.error} file non leggibili o non conformi allo schema XML FatturaPA
              </p>
              <p className="mt-0.5 text-xs text-neutral-800">
                L’elaborazione è proseguita regolarmente per i file validi rimanenti. Puoi verificare i dettagli nella tabella o nel pannello log.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Chiudi avviso errori"
            className="p-1 text-neutral-700 hover:text-black cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="mt-6 border border-dashed border-neutral-300 p-8 text-center">
          <p className="text-sm font-bold text-black">Nessuna fattura ancora caricata</p>
          <p className="mt-1 text-xs text-neutral-600">
            Usa i pulsanti qui sopra per caricare file XML, un archivio ZIP o una cartella locale, oppure prova la fattura di esempio.
          </p>
        </div>
      ) : (
        <>
          {/* Barra di ricerca e filtri */}
          <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cerca file, numero fattura, cedente o P.IVA..."
                aria-label="Cerca tra i documenti elaborati"
                className="min-h-[40px] w-full border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm text-black placeholder:text-neutral-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtra per stato">
              {(
                [
                  ['all', `Tutti (${counts.total})`],
                  ['success', `Validi (${counts.success})`],
                  ['warning', `Avvisi (${counts.warning})`],
                  ['error', `Errori (${counts.error})`],
                ] as Array<[StatusFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                  className={`min-h-[36px] border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === key
                      ? 'border-[#004d00] bg-[#004d00] text-white'
                      : 'border-neutral-300 bg-white text-black hover:border-black'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Tabella documenti */}
          <div className="mt-4 overflow-x-auto border border-neutral-300">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-300 bg-neutral-100 text-black">
                  <th className="px-3 py-2.5 font-bold">File / Origine</th>
                  <th className="px-3 py-2.5 font-bold">Cedente / Cessionario</th>
                  <th className="px-3 py-2.5 font-bold">Documento</th>
                  <th className="px-3 py-2.5 text-right font-bold">Totale</th>
                  <th className="px-3 py-2.5 font-bold">Stato</th>
                  <th className="px-3 py-2.5 text-right font-bold">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-neutral-600">
                      Nessun documento corrisponde ai criteri di filtro selezionati.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const body = item.parsed?.bodies[0];
                    const totalAmount = body
                      ? body.importoTotaleDocumento ?? body.totaleCalcolato
                      : undefined;

                    return (
                      <tr key={item.id} className="hover:bg-neutral-50">
                        <td className="min-w-[180px] max-w-[230px] px-3 py-3 align-top">
                          <div className="font-bold text-black break-words">{item.originalName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-600 break-words">
                            {item.relativePath}
                          </div>
                        </td>

                        <td className="px-3 py-3 align-top">
                          {item.parsed ? (
                            <>
                              <div className="font-bold text-black">
                                {item.parsed.cedente.denominazione}
                              </div>
                              <div className="mt-0.5 text-neutral-700">
                                A: {item.parsed.cessionario.denominazione}
                              </div>
                            </>
                          ) : (
                            <span className="text-red-700">{item.errorMessage}</span>
                          )}
                        </td>

                        <td className="px-3 py-3 align-top tabular-nums whitespace-nowrap">
                          {body ? (
                            <>
                              <div className="font-bold text-black">
                                {body.tipoDocumento} n. {body.numero || '—'}
                              </div>
                              <div className="mt-0.5 text-neutral-700">
                                {formatDateIt(body.data)} · {body.linee.length} righe
                              </div>
                            </>
                          ) : (
                            <span className="text-neutral-500">—</span>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right align-top font-bold tabular-nums whitespace-nowrap">
                          {body ? formatCurrency(totalAmount, body.divisa) : '—'}
                        </td>

                        <td className="px-3 py-3 align-top whitespace-nowrap">
                          {item.status === 'success' && (
                            <span className="font-bold text-[#004d00]">Valido</span>
                          )}
                          {item.status === 'warning' && (
                            <span
                              className="font-bold text-amber-800"
                              title={item.parsed?.warnings.join(' | ')}
                            >
                              Avvisi ({item.parsed?.warnings.length})
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="font-bold text-red-700">Errore XML</span>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right align-top">
                          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                            {item.parsed && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onPreview(item, 'invoice')}
                                  aria-label={`Anteprima fattura ${item.originalName}`}
                                  className="inline-flex min-h-[32px] items-center gap-1 border border-neutral-300 bg-white px-2 py-1 text-xs font-bold text-black hover:border-[#004d00] hover:text-[#004d00] whitespace-nowrap cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  Fattura
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDownloadSingleInvoice(item)}
                                  aria-label={`Scarica fattura ${item.originalName} in ${format.toUpperCase()}`}
                                  title={`Scarica fattura in ${format.toUpperCase()}`}
                                  className="inline-flex min-h-[32px] items-center gap-1 border border-[#004d00] bg-white px-2 py-1 text-xs font-bold text-[#004d00] hover:bg-[#004d00] hover:text-white whitespace-nowrap cursor-pointer"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  {format.toUpperCase()}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPreview(item, 'report')}
                                  aria-label={`Anteprima report tecnico ${item.originalName}`}
                                  className="inline-flex min-h-[32px] items-center gap-1 border border-neutral-300 bg-white px-2 py-1 text-xs font-bold text-black hover:border-black whitespace-nowrap cursor-pointer"
                                >
                                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                                  Report
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDownloadSingleReport(item)}
                                  aria-label={`Scarica report tecnico ${item.originalName} in ${format.toUpperCase()}`}
                                  title={`Scarica _report.${format}`}
                                  className="inline-flex min-h-[32px] items-center gap-1 border border-neutral-700 bg-white px-2 py-1 text-xs font-bold text-black hover:bg-neutral-100 whitespace-nowrap cursor-pointer"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  Report {format.toUpperCase()}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.id)}
                              aria-label={`Rimuovi ${item.originalName}`}
                              className="inline-flex min-h-[32px] items-center border border-neutral-300 bg-white px-2 py-1 text-xs font-bold text-neutral-700 hover:border-red-700 hover:text-red-700 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
