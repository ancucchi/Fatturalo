/**
 * Generatore PDF vettoriale 100% client-side e offline tramite jsPDF.
 * Evita dipendenze da html2canvas e funziona su HTTP, HTTPS e file locali.
 */

import { jsPDF } from 'jspdf';
import type { FatturaBody, ParsedFattura, SoggettoFiscale } from '../types/fattura';
import { ESIGIBILITA_IVA_LABELS, REGIME_FISCALE_LABELS } from './fatturaParser';
import { formatCurrency, formatDateIt, formatDecimal } from './sanitize';

const GREEN_RGB: [number, number, number] = [0, 77, 0];
const BLACK_RGB: [number, number, number] = [0, 0, 0];
const MUTED_RGB: [number, number, number] = [82, 82, 82];
const BORDER_RGB: [number, number, number] = [205, 205, 205];
const BG_LIGHT_RGB: [number, number, number] = [246, 248, 246];

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;

function ensureSpace(doc: jsPDF, y: number, neededHeight: number): number {
  if (y + neededHeight > PAGE_H - 18) {
    doc.addPage();
    return 18;
  }
  return y;
}

function drawFooterOnAllPages(doc: jsPDF, label: string): void {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER_RGB);
    doc.line(MARGIN, PAGE_H - 13, PAGE_W - MARGIN, PAGE_H - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_RGB);
    doc.text(`${label} · Pagina ${p} di ${totalPages}`, MARGIN, PAGE_H - 8);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...GREEN_RGB);
    doc.text('made by Ancucchi', PAGE_W - MARGIN, PAGE_H - 8, { align: 'right' });
  }
}

function buildSoggettoLines(s: SoggettoFiscale): string[] {
  const lines: string[] = [s.denominazione];
  if (s.idCodice) {
    lines.push(`P.IVA: ${s.idPaese ?? ''}${s.idCodice}`);
  }
  if (s.codiceFiscale) {
    lines.push(`C.F.: ${s.codiceFiscale}`);
  }
  if (s.regimeFiscale) {
    lines.push(`Regime: ${s.regimeFiscale} (${REGIME_FISCALE_LABELS[s.regimeFiscale] || 'Altro'})`);
  }
  if (s.sede) {
    const via = [s.sede.indirizzo, s.sede.numeroCivico].filter(Boolean).join(' ');
    const loc = [s.sede.cap, s.sede.comune, s.sede.provincia ? `(${s.sede.provincia})` : '', s.sede.nazione]
      .filter(Boolean)
      .join(' ');
    if (via) lines.push(via);
    if (loc) lines.push(loc);
  }
  if (s.email) lines.push(`Email: ${s.email}`);
  if (s.telefono) lines.push(`Tel: ${s.telefono}`);
  return lines;
}

function renderPdfBody(doc: jsPDF, body: FatturaBody, startY: number): number {
  let y = startY;
  const divisa = body.divisa || 'EUR';

  // Barra estremi documento
  y = ensureSpace(doc, y, 22);
  doc.setFillColor(...BG_LIGHT_RGB);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, CONTENT_W, 16, 'FD');

  doc.setFontSize(8);
  doc.setTextColor(...MUTED_RGB);
  doc.setFont('helvetica', 'normal');
  doc.text('Tipo Documento', MARGIN + 3, y + 5);
  doc.text('Numero', MARGIN + 78, y + 5);
  doc.text('Data', MARGIN + 125, y + 5);
  doc.text('Divisa', MARGIN + 162, y + 5);

  doc.setFontSize(9.5);
  doc.setTextColor(...BLACK_RGB);
  doc.setFont('helvetica', 'bold');
  const tipoStr = `${body.tipoDocumento} - ${body.tipoDocumentoLabel}`;
  doc.text(tipoStr.slice(0, 42), MARGIN + 3, y + 11.5);
  doc.text(body.numero || '—', MARGIN + 78, y + 11.5);
  doc.text(formatDateIt(body.data), MARGIN + 125, y + 11.5);
  doc.text(divisa, MARGIN + 162, y + 11.5);
  y += 22;

  if (body.causali.length > 0) {
    const causaleLines = doc.splitTextToSize(`Causale: ${body.causali.join(' · ')}`, CONTENT_W - 6);
    y = ensureSpace(doc, y, causaleLines.length * 4.5 + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...BLACK_RGB);
    doc.text(causaleLines, MARGIN, y);
    y += causaleLines.length * 4.5 + 4;
  }

  // Tabella Linee di dettaglio
  y = ensureSpace(doc, y, 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Linee di Dettaglio', MARGIN, y);
  y += 4;

  const colW = [10, 82, 22, 24, 18, 26]; // somma = 182 = CONTENT_W
  const drawLineHeader = () => {
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...BLACK_RGB);
    doc.text('N.', MARGIN + 2, y + 4.8);
    doc.text('Descrizione', MARGIN + colW[0] + 2, y + 4.8);
    doc.text('Q.tà', MARGIN + colW[0] + colW[1] + colW[2] - 2, y + 4.8, { align: 'right' });
    doc.text('Prezzo U.', MARGIN + colW[0] + colW[1] + colW[2] + colW[3] - 2, y + 4.8, { align: 'right' });
    doc.text('IVA', MARGIN + colW[0] + colW[1] + colW[2] + colW[3] + colW[4] - 2, y + 4.8, { align: 'right' });
    doc.text('Importo', MARGIN + CONTENT_W - 2, y + 4.8, { align: 'right' });
    y += 7;
  };
  drawLineHeader();

  for (const linea of body.linee) {
    const descParts = [linea.descrizione];
    if (linea.codiceArticolo) descParts.push(`Cod: ${linea.codiceArticolo}`);
    if (linea.scontoMaggiorazioneText) descParts.push(linea.scontoMaggiorazioneText);
    const wrappedDesc = doc.splitTextToSize(descParts.join('\n'), colW[1] - 4);
    const rowH = Math.max(7, wrappedDesc.length * 4.2 + 3);

    if (y + rowH > PAGE_H - 18) {
      doc.addPage();
      y = 18;
      drawLineHeader();
    }

    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, rowH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...BLACK_RGB);
    doc.text(linea.numeroLinea, MARGIN + 2, y + 4.5);
    doc.text(wrappedDesc, MARGIN + colW[0] + 2, y + 4.5);

    const qtyText =
      linea.quantita !== undefined
        ? `${formatDecimal(linea.quantita, 0, 3)}${linea.unitaMisura ? ` ${linea.unitaMisura}` : ''}`
        : '—';
    doc.text(qtyText, MARGIN + colW[0] + colW[1] + colW[2] - 2, y + 4.5, { align: 'right' });
    doc.text(
      formatDecimal(linea.prezzoUnitario, 2, 4),
      MARGIN + colW[0] + colW[1] + colW[2] + colW[3] - 2,
      y + 4.5,
      { align: 'right' }
    );
    doc.text(
      `${formatDecimal(linea.aliquotaIVA, 0, 2)}%${linea.natura ? ` ${linea.natura}` : ''}`,
      MARGIN + colW[0] + colW[1] + colW[2] + colW[3] + colW[4] - 2,
      y + 4.5,
      { align: 'right' }
    );
    doc.setFont('helvetica', 'bold');
    doc.text(formatCurrency(linea.prezzoTotale, divisa), MARGIN + CONTENT_W - 2, y + 4.5, { align: 'right' });
    y += rowH;
  }

  y += 8;

  // Riepilogo IVA
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Riepilogo IVA', MARGIN, y);
  y += 4;

  doc.setFillColor(242, 242, 242);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, CONTENT_W, 7, 'FD');
  doc.setFontSize(8);
  doc.setTextColor(...BLACK_RGB);
  doc.text('Aliquota', MARGIN + 2, y + 4.8);
  doc.text('Natura', MARGIN + 24, y + 4.8);
  doc.text('Esigibilità', MARGIN + 48, y + 4.8);
  doc.text('Rif. Normativo', MARGIN + 82, y + 4.8);
  doc.text('Imponibile', MARGIN + 148, y + 4.8, { align: 'right' });
  doc.text('Imposta', MARGIN + CONTENT_W - 2, y + 4.8, { align: 'right' });
  y += 7;

  for (const r of body.riepilogoIVA) {
    const normLines = doc.splitTextToSize(r.riferimentoNormativo || '—', 44);
    const rowH = Math.max(7, normLines.length * 4 + 3);
    y = ensureSpace(doc, y, rowH);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, rowH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`${formatDecimal(r.aliquotaIVA, 2, 2)}%`, MARGIN + 2, y + 4.5);
    doc.text(r.natura || '—', MARGIN + 24, y + 4.5);
    doc.text(
      r.esigibilitaIVA ? `${r.esigibilitaIVA} (${ESIGIBILITA_IVA_LABELS[r.esigibilitaIVA] || ''})`.slice(0, 18) : '—',
      MARGIN + 48,
      y + 4.5
    );
    doc.text(normLines, MARGIN + 82, y + 4.5);
    doc.text(formatCurrency(r.imponibileImporto, divisa), MARGIN + 148, y + 4.5, { align: 'right' });
    doc.text(formatCurrency(r.imposta, divisa), MARGIN + CONTENT_W - 2, y + 4.5, { align: 'right' });
    y += rowH;
  }

  y += 8;

  // Box Totali
  const totaleDoc = body.importoTotaleDocumento ?? body.totaleCalcolato;
  const totalLines: Array<[string, string, boolean]> = [
    ['Totale Imponibile', formatCurrency(body.sommaImponibili, divisa), false],
    ['Totale Imposta (IVA)', formatCurrency(body.sommaImposte, divisa), false],
  ];
  for (const c of body.datiCassa) {
    totalLines.push([`Cassa (${c.tipoCassa} ${c.alCassa}%)`, formatCurrency(c.importoContributoCassa, divisa), false]);
  }
  if (body.datiBollo) {
    totalLines.push(['Imposta di bollo', formatCurrency(body.datiBollo.importoBollo, divisa), false]);
  }
  for (const r of body.datiRitenuta) {
    totalLines.push([`Ritenuta (${r.aliquotaRitenuta}%)`, `- ${formatCurrency(r.importoRitenuta, divisa)}`, false]);
  }
  totalLines.push(['Totale Documento', formatCurrency(totaleDoc, divisa), true]);

  const boxH = totalLines.length * 6 + 6;
  y = ensureSpace(doc, y, boxH + 4);
  const boxW = 86;
  const boxX = PAGE_W - MARGIN - boxW;
  doc.setFillColor(...BG_LIGHT_RGB);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(boxX, y, boxW, boxH, 'FD');

  let ty = y + 5.5;
  for (const [label, val, isGrand] of totalLines) {
    if (isGrand) {
      doc.setDrawColor(...GREEN_RGB);
      doc.line(boxX + 3, ty - 3.5, boxX + boxW - 3, ty - 3.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...GREEN_RGB);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...BLACK_RGB);
    }
    doc.text(label, boxX + 3, ty);
    doc.text(val, boxX + boxW - 3, ty, { align: 'right' });
    ty += 6;
  }
  y += boxH + 8;

  // Pagamenti
  if (body.pagamenti.length > 0) {
    y = ensureSpace(doc, y, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...GREEN_RGB);
    doc.text(
      `Dati di Pagamento${body.condizioniPagamentoLabel ? ` — ${body.condizioniPagamentoLabel}` : ''}`,
      MARGIN,
      y
    );
    y += 5;

    for (const p of body.pagamenti) {
      const payText = `${p.modalitaPagamento} (${p.modalitaPagamentoLabel}) · Scadenza: ${formatDateIt(p.dataScadenzaPagamento)} · Importo: ${formatCurrency(p.importoPagamento, divisa)}${p.iban ? ` · IBAN: ${p.iban}` : ''}`;
      const wrappedPay = doc.splitTextToSize(payText, CONTENT_W - 6);
      const pH = wrappedPay.length * 4.5 + 4;
      y = ensureSpace(doc, y, pH);
      doc.setDrawColor(...BORDER_RGB);
      doc.rect(MARGIN, y, CONTENT_W, pH);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...BLACK_RGB);
      doc.text(wrappedPay, MARGIN + 3, y + 4.5);
      y += pH + 2;
    }
  }

  return y + 4;
}

/**
 * Genera il PDF vettoriale completo della Fattura Elettronica.
 */
export function generateInvoicePdfBytes(fattura: ParsedFattura, sourceFileName: string): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...GREEN_RGB);
  doc.text(`Fattura Elettronica (${fattura.versione})`, MARGIN, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text(
    `File: ${sourceFileName} · Cod. Dest.: ${fattura.datiTrasmissione.codiceDestinatario || '—'} · Progr.: ${fattura.datiTrasmissione.progressivoInvio || '—'}`,
    MARGIN,
    24
  );

  doc.setDrawColor(...GREEN_RGB);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, 27, PAGE_W - MARGIN, 27);
  doc.setLineWidth(0.2);

  // Cedente & Cessionario affiancati
  const cedenteLines = buildSoggettoLines(fattura.cedente);
  const cessionarioLines = buildSoggettoLines(fattura.cessionario);
  const wrappedCed = cedenteLines.flatMap((l) => doc.splitTextToSize(l, 82));
  const wrappedCes = cessionarioLines.flatMap((l) => doc.splitTextToSize(l, 82));
  const partyBoxH = Math.max(wrappedCed.length, wrappedCes.length) * 4.2 + 12;

  let y = 32;
  const colHalf = (CONTENT_W - 6) / 2;

  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, colHalf, partyBoxH);
  doc.rect(MARGIN + colHalf + 6, y, colHalf, partyBoxH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text('CEDENTE / PRESTATORE', MARGIN + 3, y + 5.5);
  doc.text('CESSIONARIO / COMMITTENTE', MARGIN + colHalf + 9, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...BLACK_RGB);
  doc.text(wrappedCed, MARGIN + 3, y + 10.5);
  doc.text(wrappedCes, MARGIN + colHalf + 9, y + 10.5);

  y += partyBoxH + 8;

  for (const body of fattura.bodies) {
    y = renderPdfBody(doc, body, y);
  }

  drawFooterOnAllPages(doc, `Fatturalo — ${sourceFileName}`);
  return new Uint8Array(doc.output('arraybuffer'));
}

/**
 * Genera il PDF vettoriale del Report Tecnico di validazione XML e verifica totali.
 */
export function generateReportPdfBytes(fattura: ParsedFattura, sourceFileName: string): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Report Tecnico di Analisi XML — Fatturalo', MARGIN, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_RGB);
  doc.text(`File sorgente: ${sourceFileName}`, MARGIN, 24);

  const statusText =
    fattura.warnings.length === 0 ? 'VALIDAZIONE SUPERATA' : 'VALIDAZIONE SUPERATA CON AVVISI';
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(fattura.warnings.length === 0 ? 0 : 154, fattura.warnings.length === 0 ? 77 : 91, 0);
  doc.text(statusText, PAGE_W - MARGIN, 24, { align: 'right' });

  doc.setDrawColor(...GREEN_RGB);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, 27, PAGE_W - MARGIN, 27);
  doc.setLineWidth(0.2);

  let y = 34;

  // Metadati trasmissione
  doc.setFillColor(...BG_LIGHT_RGB);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, CONTENT_W, 20, 'FD');

  doc.setFontSize(8.5);
  doc.setTextColor(...BLACK_RGB);
  doc.setFont('helvetica', 'normal');
  doc.text(`Formato: ${fattura.versione}`, MARGIN + 4, y + 6);
  doc.text(
    `ID Trasmittente: ${[fattura.datiTrasmissione.idPaese, fattura.datiTrasmissione.idCodice].filter(Boolean).join('') || '—'}`,
    MARGIN + 64,
    y + 6
  );
  doc.text(`Progressivo: ${fattura.datiTrasmissione.progressivoInvio || '—'}`, MARGIN + 132, y + 6);

  doc.text(`Cod. Destinatario: ${fattura.datiTrasmissione.codiceDestinatario || '—'}`, MARGIN + 4, y + 14);
  doc.text(`PEC: ${fattura.datiTrasmissione.pecDestinatario || '—'}`, MARGIN + 64, y + 14);
  doc.text(`Dimensione: ${fattura.rawByteSize.toLocaleString('it-IT')} byte`, MARGIN + 132, y + 14);

  y += 28;

  // Controlli di validazione
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Esito Controlli Strutturali e Contabili', MARGIN, y);
  y += 5;

  for (const check of fattura.validationChecks) {
    const detailLines = doc.splitTextToSize(check.detail, 108);
    const rowH = Math.max(8, detailLines.length * 4.2 + 4);
    y = ensureSpace(doc, y, rowH);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...BLACK_RGB);
    doc.text(doc.splitTextToSize(check.label, 48), MARGIN + 3, y + 4.8);

    const esito = check.status === 'passed' ? 'OK' : check.status === 'warning' ? 'AVVISO' : 'ERRORE';
    doc.setTextColor(
      check.status === 'passed' ? 0 : check.status === 'warning' ? 154 : 185,
      check.status === 'passed' ? 77 : check.status === 'warning' ? 91 : 28,
      check.status === 'failed' ? 28 : 0
    );
    doc.text(esito, MARGIN + 55, y + 4.8);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...BLACK_RGB);
    doc.text(detailLines, MARGIN + 72, y + 4.8);
    y += rowH;
  }

  y += 8;
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Riepilogo Totali Verificati', MARGIN, y);
  y += 5;

  fattura.bodies.forEach((b, idx) => {
    y = ensureSpace(doc, y, 12);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...BLACK_RGB);
    doc.text(
      `Lotto #${idx + 1} · ${b.tipoDocumento} n. ${b.numero || '—'} del ${formatDateIt(b.data)} · ${b.linee.length} righe`,
      MARGIN + 3,
      y + 6.2
    );
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Imponibile: ${formatCurrency(b.sommaImponibili, b.divisa)}  |  IVA: ${formatCurrency(b.sommaImposte, b.divisa)}  |  Totale: ${formatCurrency(b.importoTotaleDocumento ?? b.totaleCalcolato, b.divisa)}`,
      PAGE_W - MARGIN - 3,
      y + 6.2,
      { align: 'right' }
    );
    y += 12;
  });

  drawFooterOnAllPages(doc, `Report Fatturalo — ${sourceFileName}`);
  return new Uint8Array(doc.output('arraybuffer'));
}
