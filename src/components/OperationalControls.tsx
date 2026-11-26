import React, { useRef, useState } from 'react';
import {
  Archive,
  FileCode2,
  FileSpreadsheet,
  FolderOpen,
  FileText,
  Download,
} from 'lucide-react';
import type { OutputFormat, ZipExportMode } from '../types/fattura';

interface OperationalControlsProps {
  format: OutputFormat;
  onFormatChange: (format: OutputFormat) => void;
  onXmlFilesSelected: (files: FileList | File[]) => void;
  onZipFilesSelected: (files: FileList | File[]) => void;
  onFolderFilesSelected: (files: FileList | File[]) => void;
  onPickDirectoryModern: (fallbackToInput: () => void) => void;
  onDataTransferDrop: (dataTransfer: DataTransfer) => void;
  onLoadSample: () => void;
  onExportZip: (mode: ZipExportMode) => void;
  validCount: number;
  isBusy: boolean;
}

/**
 * Area operativa principale: caricamento XML/ZIP/Cartella, scelta formato HTML/PDF
 * e pulsanti per il download nelle 3 modalità ZIP richieste.
 */
export const OperationalControls: React.FC<OperationalControlsProps> = ({
  format,
  onFormatChange,
  onXmlFilesSelected,
  onZipFilesSelected,
  onFolderFilesSelected,
  onPickDirectoryModern,
  onDataTransferDrop,
  onLoadSample,
  onExportZip,
  validCount,
  isBusy,
}) => {
  const xmlInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openFallbackFolderInput = () => {
    folderInputRef.current?.click();
  };

  const handleFolderClick = () => {
    // showDirectoryPicker è bloccata nei sub-frame cross-origin (SecurityError) e su HTTP non sicuro:
    // in tali casi apriamo direttamente in modo sincrono l'input webkitdirectory.
    let isEmbeddedFrame = false;
    try {
      isEmbeddedFrame = window.self !== window.top;
    } catch {
      isEmbeddedFrame = true;
    }

    const win = window as unknown as { showDirectoryPicker?: unknown };
    if (!isEmbeddedFrame && window.isSecureContext && typeof win.showDirectoryPicker === 'function') {
      onPickDirectoryModern(openFallbackFolderInput);
    } else {
      openFallbackFolderInput();
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isBusy) return;
    onDataTransferDrop(e.dataTransfer);
  };

  const canExport = validCount > 0 && !isBusy;

  return (
    <section aria-labelledby="operational-heading" className="border border-neutral-300 bg-white p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-neutral-200 pb-4">
        <div>
          <h2 id="operational-heading" className="text-lg font-bold text-black">
            1. Carica i file da convertire
          </h2>
          <p className="mt-1 text-sm text-neutral-700">
            Seleziona singoli file XML, archivi ZIP oppure un’intera cartella locale con sottocartelle.
          </p>
        </div>
        <button
          type="button"
          onClick={onLoadSample}
          disabled={isBusy}
          className="inline-flex items-center gap-2 border border-neutral-300 bg-white px-3.5 py-2 text-sm font-medium text-black transition-colors hover:border-[#004d00] hover:text-[#004d00] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          Carica fattura di esempio
        </button>
      </div>

      {/* Input nascosti compatibili con qualsiasi browser, iframe e protocollo HTTP */}
      <input
        ref={xmlInputRef}
        type="file"
        accept=".xml,text/xml,application/xml"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onXmlFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onZipFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <input
        ref={folderInputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFolderFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Pulsanti di caricamento e area drag & drop */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`mt-5 border border-dashed p-5 transition-colors ${
          isDragging ? 'border-[#004d00] bg-[#f4f8f4]' : 'border-neutral-300 bg-neutral-50/50'
        }`}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <button
            type="button"
            onClick={() => xmlInputRef.current?.click()}
            disabled={isBusy}
            className="flex min-h-[48px] items-center justify-center gap-2.5 border border-[#004d00] bg-[#004d00] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#003800] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Carica file .XML
          </button>

          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            disabled={isBusy}
            className="flex min-h-[48px] items-center justify-center gap-2.5 border border-black bg-white px-4 py-3 text-sm font-bold text-black transition-colors hover:bg-neutral-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />
            Carica archivio .ZIP
          </button>

          <button
            type="button"
            onClick={handleFolderClick}
            disabled={isBusy}
            className="flex min-h-[48px] items-center justify-center gap-2.5 border border-black bg-white px-4 py-3 text-sm font-bold text-black transition-colors hover:bg-neutral-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            Seleziona cartella locale
          </button>
        </div>

        <p className="mt-3 text-center text-xs text-neutral-600">
          Oppure trascina qui file <span className="font-mono">.xml</span> o archivi{' '}
          <span className="font-mono">.zip</span>. Le sottocartelle vengono scansionate ricorsivamente in memoria.
        </p>
      </div>

      {/* Sezione 2: Formato di output e 3 modalità di esportazione ZIP */}
      <div className="mt-6 border-t border-neutral-200 pt-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-bold text-black">
              2. Formato di output e modalità di esportazione
            </h3>
            <p className="mt-0.5 text-sm text-neutral-700">
              Scegli il formato desiderato per fatture e report tecnici, quindi genera l’archivio ZIP.
            </p>
          </div>

          {/* Selettore formato HTML / PDF */}
          <div className="flex items-center gap-2 shrink-0" role="group" aria-label="Formato di output">
            <span className="text-sm font-bold text-black mr-1">Formato:</span>
            <button
              type="button"
              aria-pressed={format === 'html'}
              onClick={() => onFormatChange('html')}
              className={`min-h-[40px] border px-4 py-2 text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                format === 'html'
                  ? 'border-[#004d00] bg-[#004d00] text-white'
                  : 'border-neutral-300 bg-white text-black hover:border-black'
              }`}
            >
              HTML
            </button>
            <button
              type="button"
              aria-pressed={format === 'pdf'}
              onClick={() => onFormatChange('pdf')}
              className={`min-h-[40px] border px-4 py-2 text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                format === 'pdf'
                  ? 'border-[#004d00] bg-[#004d00] text-white'
                  : 'border-neutral-300 bg-white text-black hover:border-black'
              }`}
            >
              PDF
            </button>
          </div>
        </div>

        {/* 3 Modalità di download ZIP richieste */}
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => onExportZip('invoices_only')}
            className={`flex min-h-[52px] items-center justify-between gap-3 border px-4 py-3 text-left transition-colors ${
              canExport
                ? 'border-[#004d00] bg-white hover:bg-[#f4f8f4] cursor-pointer'
                : 'border-neutral-300 bg-neutral-100 cursor-not-allowed'
            }`}
          >
            <div>
              <div className={`text-sm font-bold ${canExport ? 'text-[#004d00]' : 'text-neutral-400'}`}>
                ZIP solo Fatture convertite
              </div>
              <div className={`text-xs ${canExport ? 'text-neutral-600' : 'text-neutral-400'}`}>
                Solo documenti in formato {format.toUpperCase()}
              </div>
            </div>
            <Download
              className={`h-4 w-4 shrink-0 ${canExport ? 'text-[#004d00]' : 'text-neutral-400'}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled={!canExport}
            onClick={() => onExportZip('reports_only')}
            className={`flex min-h-[52px] items-center justify-between gap-3 border px-4 py-3 text-left transition-colors ${
              canExport
                ? 'border-neutral-800 bg-white hover:bg-neutral-100 cursor-pointer'
                : 'border-neutral-300 bg-neutral-100 cursor-not-allowed'
            }`}
          >
            <div>
              <div className={`text-sm font-bold ${canExport ? 'text-black' : 'text-neutral-400'}`}>
                ZIP solo Report tecnici
              </div>
              <div className={`text-xs ${canExport ? 'text-neutral-600' : 'text-neutral-400'}`}>
                File [nome]_report.{format} di validazione
              </div>
            </div>
            <FileSpreadsheet
              className={`h-4 w-4 shrink-0 ${canExport ? 'text-black' : 'text-neutral-400'}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled={!canExport}
            onClick={() => onExportZip('invoices_and_reports')}
            className={`flex min-h-[52px] items-center justify-between gap-3 border px-4 py-3 text-left transition-colors ${
              canExport
                ? 'border-[#004d00] bg-[#004d00] text-white hover:bg-[#003800] cursor-pointer'
                : 'border-neutral-300 bg-neutral-100 text-neutral-400 cursor-not-allowed'
            }`}
          >
            <div>
              <div className="text-sm font-bold">
                ZIP Fatture + Report completi
              </div>
              <div className={`text-xs ${canExport ? 'opacity-90' : 'text-neutral-400'}`}>
                Fatture convertite e report in {format.toUpperCase()}
              </div>
            </div>
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};
