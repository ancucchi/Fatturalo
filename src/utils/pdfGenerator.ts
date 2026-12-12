/**
 * Generatore PDF vettoriale 100% client-side e offline tramite jsPDF.
 * Evita dipendenze da html2canvas e funziona su HTTP, HTTPS e file locali.
 */

import { jsPDF } from 'jspdf';
import type { FatturaBody, Indirizzo, ParsedFattura, SoggettoFiscale } from '../types/fattura';
import {
  ESIGIBILITA_IVA_LABELS,
  REGIME_FISCALE_LABELS,
  SOCIO_UNICO_LABELS,
  SOGGETTO_EMITTENTE_LABELS,
  STATO_LIQUIDAZIONE_LABELS,
} from './fatturaParser';
import { formatCurrency, formatDateIt, formatDecimal } from './sanitize';
import { APP_VERSION } from '../version';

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

function formatIndirizzoLines(ind: Indirizzo | undefined, prefix = ''): string[] {
  if (!ind) return [];
  const out: string[] = [];
  const via = [ind.indirizzo, ind.numeroCivico].filter(Boolean).join(' ');
  const loc = [ind.cap, ind.comune, ind.provincia ? `(${ind.provincia})` : '', ind.nazione]
    .filter(Boolean)
    .join(' ');
  if (via) out.push(`${prefix}${via}`);
  if (loc) out.push(loc);
  return out;
}

function buildSoggettoLines(s: SoggettoFiscale): string[] {
  const lines: string[] = [s.titolo ? `${s.titolo} ${s.denominazione}` : s.denominazione];
  if (s.idCodice) {
    lines.push(`P.IVA: ${s.idPaese ?? ''}${s.idCodice}`);
  }
  if (s.codiceFiscale) {
    lines.push(`C.F.: ${s.codiceFiscale}`);
  }
  if (s.codEori) {
    lines.push(`Cod. EORI: ${s.codEori}`);
  }
  if (s.regimeFiscale) {
    lines.push(`Regime: ${s.regimeFiscale} (${REGIME_FISCALE_LABELS[s.regimeFiscale] || 'Altro'})`);
  }
  if (s.alboProfessionale) {
    lines.push(`Albo: ${s.alboProfessionale}`);
  }
  if (s.sede) {
    lines.push(...formatIndirizzoLines(s.sede));
  }
  if (s.stabileOrganizzazione) {
    lines.push(...formatIndirizzoLines(s.stabileOrganizzazione, 'Stabile Org.: '));
  }
  if (s.reaUfficio || s.reaNumero) {
    lines.push(`Iscrizione REA: ${[s.reaUfficio, s.reaNumero].filter(Boolean).join('-')}`);
  }
  if (s.reaCapitaleSociale !== undefined) {
    lines.push(`Capitale Sociale: ${formatDecimal(s.reaCapitaleSociale, 2, 2)}`);
  }
  if (s.reaSocioUnico) {
    lines.push(
      `Numero soci: ${s.reaSocioUnico} (${SOCIO_UNICO_LABELS[s.reaSocioUnico] || s.reaSocioUnico})`
    );
  }
  if (s.reaStatoLiquidazione) {
    lines.push(
      `Stato di liquidazione: ${s.reaStatoLiquidazione} (${STATO_LIQUIDAZIONE_LABELS[s.reaStatoLiquidazione] || s.reaStatoLiquidazione})`
    );
  }
  if (s.email) lines.push(`Email: ${s.email}`);
  if (s.telefono) lines.push(`Tel: ${s.telefono}`);
  if (s.fax) lines.push(`Fax: ${s.fax}`);
  if (s.riferimentoAmministrazione) lines.push(`Rif. Amm.: ${s.riferimentoAmministrazione}`);
  if (s.rappresentanteFiscale) {
    const rfId = [s.rappresentanteFiscale.idPaese, s.rappresentanteFiscale.idCodice].filter(Boolean).join('');
    lines.push(`Rappr. Fiscale: ${s.rappresentanteFiscale.denominazione}${rfId ? ` (${rfId})` : ''}`);
  }
  return lines;
}

function drawNoteBlock(doc: jsPDF, y: number, text: string): number {
  const lines = doc.splitTextToSize(text, CONTENT_W - 4);
  const blockH = lines.length * 4.2 + 3;
  const nextY = ensureSpace(doc, y, blockH + 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...BLACK_RGB);
  doc.text(lines, MARGIN, nextY);
  return nextY + blockH;
}

function renderPdfBody(doc: jsPDF, body: FatturaBody, startY: number): number {
  let y = startY;
  const divisa = body.divisa || 'EUR';

  // Barra estremi documento (Tipologia | Art. 73 | Numero | Data | Divisa)
  y = ensureSpace(doc, y, 22);
  doc.setFillColor(...BG_LIGHT_RGB);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, CONTENT_W, 16, 'FD');

  doc.setFontSize(8);
  doc.setTextColor(...MUTED_RGB);
  doc.setFont('helvetica', 'normal');
  doc.text('Tipo Documento', MARGIN + 3, y + 5);
  doc.text('Art. 73', MARGIN + 72, y + 5);
  doc.text('Numero', MARGIN + 92, y + 5);
  doc.text('Data', MARGIN + 132, y + 5);
  doc.text('Divisa', MARGIN + 164, y + 5);

  doc.setFontSize(9.5);
  doc.setTextColor(...BLACK_RGB);
  doc.setFont('helvetica', 'bold');
  const tipoStr = `${body.tipoDocumento} - ${body.tipoDocumentoLabel}`;
  doc.text(tipoStr.slice(0, 36), MARGIN + 3, y + 11.5);
  doc.text(body.art73 || '—', MARGIN + 72, y + 11.5);
  doc.text((body.numero || '—').slice(0, 20), MARGIN + 92, y + 11.5);
  doc.text(formatDateIt(body.data), MARGIN + 132, y + 11.5);
  doc.text(divisa, MARGIN + 164, y + 11.5);
  y += 18;

  if (body.causali.length > 0) {
    y = drawNoteBlock(doc, y, `Causale: ${body.causali.join(' · ')}`);
  }

  if (body.documentiCollegati.length > 0) {
    const refs = body.documentiCollegati
      .map((d) => {
        const extra = [
          d.data ? `del ${formatDateIt(d.data)}` : '',
          d.numItem ? `Voce ${d.numItem}` : '',
          d.codiceCommessaConvenzione ? `Commessa ${d.codiceCommessaConvenzione}` : '',
          d.codiceCUP ? `CUP ${d.codiceCUP}` : '',
          d.codiceCIG ? `CIG ${d.codiceCIG}` : '',
        ].filter(Boolean);
        return `${d.tipo} n. ${d.idDocumento}${extra.length > 0 ? ` (${extra.join(', ')})` : ''}`;
      })
      .join(' · ');
    y = drawNoteBlock(doc, y, `Riferimenti: ${refs}`);
  }

  if (body.datiSal && body.datiSal.length > 0) {
    y = drawNoteBlock(doc, y, `SAL: Fasi ${body.datiSal.join(', ')}`);
  }

  if (body.fatturaPrincipale) {
    y = drawNoteBlock(
      doc,
      y,
      `Fattura Principale: n. ${body.fatturaPrincipale.numero}${body.fatturaPrincipale.data ? ` del ${formatDateIt(body.fatturaPrincipale.data)}` : ''}`
    );
  }

  if (body.datiTrasporto) {
    const dt = body.datiTrasporto;
    const tParts = [
      dt.vettoreDenominazione ? `Vettore: ${dt.vettoreDenominazione}${dt.vettoreIdFiscale ? ` (${dt.vettoreIdFiscale})` : ''}` : '',
      dt.mezzoTrasporto ? `Mezzo: ${dt.mezzoTrasporto}` : '',
      dt.causaleTrasporto ? `Causale: ${dt.causaleTrasporto}` : '',
      dt.numeroColli ? `Colli: ${dt.numeroColli}` : '',
      dt.descrizione ? `Aspetto: ${dt.descrizione}` : '',
      dt.pesoLordo !== undefined ? `Peso lordo: ${formatDecimal(dt.pesoLordo, 2, 3)}${dt.unitaMisuraPeso ? ` ${dt.unitaMisuraPeso}` : ''}` : '',
      dt.pesoNetto !== undefined ? `Peso netto: ${formatDecimal(dt.pesoNetto, 2, 3)}${dt.unitaMisuraPeso ? ` ${dt.unitaMisuraPeso}` : ''}` : '',
      dt.dataInizioTrasporto ? `Inizio: ${formatDateIt(dt.dataInizioTrasporto)}` : '',
      dt.dataOraRitiro ? `Ritiro: ${dt.dataOraRitiro}` : '',
      dt.dataOraConsegna ? `Consegna: ${dt.dataOraConsegna}` : '',
      dt.tipoResa ? `Resa: ${dt.tipoResa}` : '',
    ].filter(Boolean);
    if (tParts.length > 0) {
      y = drawNoteBlock(doc, y, `Dati Trasporto: ${tParts.join(' · ')}`);
    }
  }

  y += 2;

  // Tabella Linee di dettaglio: N. | Cod. | Descrizione | Q.tà | UM | Prezzo U. | Sc. | IVA | Importo
  y = ensureSpace(doc, y, 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Linee di Dettaglio', MARGIN, y);
  y += 4;

  // Larghezze colonne (somma = 182 = CONTENT_W):
  // [N., Cod., Descrizione, Q.tà, UM, Prezzo U., Sc., IVA, Importo]
  const colW = [8, 16, 62, 14, 11, 20, 14, 14, 23];
  const xN = MARGIN;
  const xCod = xN + colW[0];
  const xDesc = xCod + colW[1];
  const xQty = xDesc + colW[2];
  const xUm = xQty + colW[3];
  const xPu = xUm + colW[4];
  const xSc = xPu + colW[5];
  const xIva = xSc + colW[6];
  const xTot = xIva + colW[7];

  const drawLineHeader = () => {
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...BLACK_RGB);
    doc.text('N.', xN + 1.5, y + 4.8);
    doc.text('Cod.', xCod + 1.5, y + 4.8);
    doc.text('Descrizione', xDesc + 1.5, y + 4.8);
    doc.text('Q.tà', xUm - 1.5, y + 4.8, { align: 'right' });
    doc.text('UM', xUm + 1.5, y + 4.8);
    doc.text('Prezzo U.', xSc - 1.5, y + 4.8, { align: 'right' });
    doc.text('Sc.', xIva - 1.5, y + 4.8, { align: 'right' });
    doc.text('IVA', xTot - 1.5, y + 4.8, { align: 'right' });
    doc.text('Importo', MARGIN + CONTENT_W - 1.5, y + 4.8, { align: 'right' });
    y += 7;
  };
  drawLineHeader();

  for (const linea of body.linee) {
    const mainDesc = linea.tipoCessionePrestazione
      ? `${linea.descrizione} (${linea.tipoCessionePrestazione})`
      : linea.descrizione;
    const descParts = [mainDesc];
    if (linea.dataInizioPeriodo || linea.dataFinePeriodo) {
      descParts.push(`Periodo: ${formatDateIt(linea.dataInizioPeriodo)} - ${formatDateIt(linea.dataFinePeriodo)}`);
    }
    if (linea.riferimentoAmministrazione) {
      descParts.push(`Rif. Amm.: ${linea.riferimentoAmministrazione}`);
    }
    if (linea.altriDatiGestionali && linea.altriDatiGestionali.length > 0) {
      descParts.push(linea.altriDatiGestionali.join(' · '));
    }

    const wrappedDesc = doc.splitTextToSize(descParts.join('\n'), colW[2] - 3);
    const wrappedCod = doc.splitTextToSize(linea.codiceArticolo || '—', colW[1] - 2.5);
    const wrappedSc = doc.splitTextToSize(linea.scontoMaggiorazioneText || '—', colW[6] - 2);
    const ivaStr = `${formatDecimal(linea.aliquotaIVA, 0, 2)}%${linea.natura ? ` ${linea.natura}` : ''}`;
    const wrappedIva = doc.splitTextToSize(ivaStr, colW[7] - 2);

    const maxLines = Math.max(wrappedDesc.length, wrappedCod.length, wrappedSc.length, wrappedIva.length);
    const rowH = Math.max(6.5, maxLines * 3.6 + 2.6);

    if (y + rowH > PAGE_H - 18) {
      doc.addPage();
      y = 18;
      drawLineHeader();
    }

    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, rowH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...BLACK_RGB);

    doc.text(linea.numeroLinea, xN + 1.5, y + 4.4);
    doc.text(wrappedCod, xCod + 1.5, y + 4.4);
    doc.text(wrappedDesc, xDesc + 1.5, y + 4.4);

    const qtyText = linea.quantita !== undefined ? formatDecimal(linea.quantita, 2, 4) : '—';
    doc.text(qtyText, xUm - 1.5, y + 4.4, { align: 'right' });
    doc.text((linea.unitaMisura || '—').slice(0, 6), xUm + 1.5, y + 4.4);
    doc.text(formatDecimal(linea.prezzoUnitario, 2, 4), xSc - 1.5, y + 4.4, { align: 'right' });
    doc.text(wrappedSc, xIva - 1.5, y + 4.4, { align: 'right' });
    doc.text(wrappedIva, xTot - 1.5, y + 4.4, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.text(formatCurrency(linea.prezzoTotale, divisa), MARGIN + CONTENT_W - 1.5, y + 4.4, { align: 'right' });
    y += rowH;
  }

  y += 5.5;

  // Riepilogo IVA (Aliquota | Natura | Spese Acc. | Arr. | Esigibilità | Rif. Normativo | Imponibile | Imposta)
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...GREEN_RGB);
  doc.text('Riepilogo IVA', MARGIN, y);
  y += 4;

  // Larghezze (somma = 182 = CONTENT_W):
  // [16, 14, 21, 15, 29, 35, 27, 25]
  const ivaColW = [16, 14, 21, 15, 29, 35, 27, 25];
  const ixAliq = MARGIN;
  const ixNat = ixAliq + ivaColW[0];
  const ixSpese = ixNat + ivaColW[1];
  const ixArr = ixSpese + ivaColW[2];
  const ixEsig = ixArr + ivaColW[3];
  const ixRif = ixEsig + ivaColW[4];
  const ixImp = ixRif + ivaColW[5];
  const ixIva = ixImp + ivaColW[6];

  doc.setFillColor(242, 242, 242);
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, CONTENT_W, 7, 'FD');
  doc.setFontSize(7.5);
  doc.setTextColor(...BLACK_RGB);
  doc.text('Aliquota', ixAliq + 1.5, y + 4.8);
  doc.text('Natura', ixNat + 1.5, y + 4.8);
  doc.text('Spese Acc.', ixArr - 1.5, y + 4.8, { align: 'right' });
  doc.text('Arr.', ixEsig - 1.5, y + 4.8, { align: 'right' });
  doc.text('Esigibilità', ixEsig + 1.5, y + 4.8);
  doc.text('Rif. Normativo', ixRif + 1.5, y + 4.8);
  doc.text('Imponibile', ixIva - 1.5, y + 4.8, { align: 'right' });
  doc.text('Imposta', MARGIN + CONTENT_W - 1.5, y + 4.8, { align: 'right' });
  y += 7;

  for (const r of body.riepilogoIVA) {
    const normLines = doc.splitTextToSize(r.riferimentoNormativo || '—', ivaColW[5] - 3);
    const esigStr = r.esigibilitaIVA
      ? `${r.esigibilitaIVA} (${ESIGIBILITA_IVA_LABELS[r.esigibilitaIVA] || ''})`
      : '—';
    const esigLines = doc.splitTextToSize(esigStr, ivaColW[4] - 3);
    const rowH = Math.max(7, Math.max(normLines.length, esigLines.length) * 3.9 + 3);
    y = ensureSpace(doc, y, rowH);
    doc.setDrawColor(...BORDER_RGB);
    doc.rect(MARGIN, y, CONTENT_W, rowH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`${formatDecimal(r.aliquotaIVA, 2, 2)}%`, ixAliq + 1.5, y + 4.4);
    doc.text(r.natura || '—', ixNat + 1.5, y + 4.4);
    doc.text(
      r.speseAccessorie !== undefined ? formatCurrency(r.speseAccessorie, divisa) : '—',
      ixArr - 1.5,
      y + 4.4,
      { align: 'right' }
    );
    doc.text(
      r.arrotondamento !== undefined ? formatCurrency(r.arrotondamento, divisa) : '—',
      ixEsig - 1.5,
      y + 4.4,
      { align: 'right' }
    );
    doc.text(esigLines, ixEsig + 1.5, y + 4.4);
    doc.text(normLines, ixRif + 1.5, y + 4.4);
    doc.text(formatCurrency(r.imponibileImporto, divisa), ixIva - 1.5, y + 4.4, { align: 'right' });
    doc.text(formatCurrency(r.imposta, divisa), MARGIN + CONTENT_W - 1.5, y + 4.4, { align: 'right' });
    y += rowH;
  }

  y += 5.5;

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
  if (body.scontoMaggiorazioneDocumentoText || body.scontoMaggiorazioneDocumentoImporto !== undefined) {
    totalLines.push([
      `Sconto/Magg. (${body.scontoMaggiorazioneDocumentoText || 'Doc.'})`,
      body.scontoMaggiorazioneDocumentoImporto !== undefined
        ? formatCurrency(body.scontoMaggiorazioneDocumentoImporto, divisa)
        : '—',
      false,
    ]);
  }
  if (body.arrotondamento !== undefined) {
    totalLines.push(['Arrotondamento', formatCurrency(body.arrotondamento, divisa), false]);
  }
  for (const r of body.datiRitenuta) {
    totalLines.push([
      `Ritenuta (${r.tipoRitenuta} ${r.aliquotaRitenuta}%${r.causalePagamento ? ` ${r.causalePagamento}` : ''})`,
      `- ${formatCurrency(r.importoRitenuta, divisa)}`,
      false,
    ]);
  }
  totalLines.push([`Totale Documento (${divisa})`, formatCurrency(totaleDoc, divisa), true]);

  const boxH = totalLines.length * 6 + 6;
  y = ensureSpace(doc, y, boxH + 4);
  const boxW = 94;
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
  y += boxH + 5;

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
      const scadParts = [
        p.dataScadenzaPagamento ? `Scadenza: ${formatDateIt(p.dataScadenzaPagamento)}` : '',
        p.giorniTerminiPagamento ? `${p.giorniTerminiPagamento} gg` : '',
        p.dataRiferimentoTermini ? `da ${formatDateIt(p.dataRiferimentoTermini)}` : '',
      ].filter(Boolean);
      const payParts = [
        `${p.modalitaPagamento} (${p.modalitaPagamentoLabel})`,
        p.beneficiario ? `Beneficiario: ${p.beneficiario}` : '',
        ...scadParts,
        `Importo: ${formatCurrency(p.importoPagamento, divisa)}`,
        p.istitutoFinanziario ? `Istituto: ${p.istitutoFinanziario}` : '',
        p.iban ? `IBAN: ${p.iban}` : '',
        p.abi ? `ABI: ${p.abi}` : '',
        p.cab ? `CAB: ${p.cab}` : '',
        p.bic ? `BIC: ${p.bic}` : '',
        p.codUfficioPostale ? `Uff. Postale: ${p.codUfficioPostale}` : '',
        p.quietanzante ? `Quietanzante: ${p.quietanzante}` : '',
        p.scontoPagamentoAnticipato !== undefined
          ? `Sconto ant.: ${formatCurrency(p.scontoPagamentoAnticipato, divisa)}`
          : '',
        p.penalitaPagamentiRitardati !== undefined
          ? `Penale rit.: ${formatCurrency(p.penalitaPagamentiRitardati, divisa)}`
          : '',
      ].filter(Boolean);

      const wrappedPay = doc.splitTextToSize(payParts.join(' · '), CONTENT_W - 6);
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

  // Allegati dichiarati nell'XML
  if (body.allegati.length > 0) {
    const allegatiText = body.allegati
      .map(
        (a) =>
          `${a.nomeAttachment}${a.formatoAttachment ? ` (${a.formatoAttachment})` : ''}${a.descrizioneAttachment ? ` — ${a.descrizioneAttachment}` : ''}`
      )
      .join(', ');
    y = drawNoteBlock(doc, y + 2, `Allegati dichiarati nell'XML: ${allegatiText}`);
  }

  return y + 1.5;
}

/**
 * Genera il PDF vettoriale completo della Fattura Elettronica.
 */
export function generateInvoicePdfBytes(fattura: ParsedFattura, sourceFileName: string): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const trasmittente = [fattura.datiTrasmissione.idPaese, fattura.datiTrasmissione.idCodice]
    .filter(Boolean)
    .join('');

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text(`Fattura Elettronica (${fattura.versione})`, MARGIN, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED_RGB);
  const subParts = [
    `File: ${sourceFileName}`,
    `Cod. Dest.: ${fattura.datiTrasmissione.codiceDestinatario || '—'}`,
    `Progr.: ${fattura.datiTrasmissione.progressivoInvio || '—'}`,
    fattura.datiTrasmissione.pecDestinatario ? `PEC: ${fattura.datiTrasmissione.pecDestinatario}` : '',
  ].filter(Boolean);
  const subLines = doc.splitTextToSize(subParts.join(' · '), CONTENT_W);
  doc.text(subLines, MARGIN, 20);
  const headerBottomY = 20 + subLines.length * 3.6;

  doc.setDrawColor(...GREEN_RGB);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, headerBottomY, PAGE_W - MARGIN, headerBottomY);
  doc.setLineWidth(0.2);

  // Cedente & Cessionario affiancati
  const cedenteLines = buildSoggettoLines(fattura.cedente);
  const cessionarioLines = buildSoggettoLines(fattura.cessionario);
  const wrappedCed = cedenteLines.flatMap((l) => doc.splitTextToSize(l, 82));
  const wrappedCes = cessionarioLines.flatMap((l) => doc.splitTextToSize(l, 82));
  const partyBoxH = Math.max(wrappedCed.length, wrappedCes.length) * 3.8 + 10.5;

  let y = headerBottomY + 4;
  const colHalf = (CONTENT_W - 6) / 2;

  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, colHalf, partyBoxH);
  doc.rect(MARGIN + colHalf + 6, y, colHalf, partyBoxH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text('CEDENTE / PRESTATORE', MARGIN + 3, y + 5);
  doc.text('CESSIONARIO / COMMITTENTE', MARGIN + colHalf + 9, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...BLACK_RGB);
  doc.text(wrappedCed, MARGIN + 3, y + 9.5);
  doc.text(wrappedCes, MARGIN + colHalf + 9, y + 9.5);

  y += partyBoxH + 4;

  // Eventuale Rappresentante Fiscale a livello Header
  if (fattura.rappresentanteFiscale) {
    const rfId = [fattura.rappresentanteFiscale.idPaese, fattura.rappresentanteFiscale.idCodice]
      .filter(Boolean)
      .join('');
    y = drawNoteBlock(
      doc,
      y,
      `Rappresentante Fiscale: ${fattura.rappresentanteFiscale.denominazione}${rfId ? ` (${rfId})` : ''}`
    );
  }

  for (const body of fattura.bodies) {
    y = renderPdfBody(doc, body, y);
  }

  // Riquadri finali: TRASMITTENTE (a sinistra) e TERZO INTERMEDIARIO (a destra)
  const dt = fattura.datiTrasmissione;
  const trasmLines: string[] = [];
  if (trasmittente) trasmLines.push(`ID Fiscale: ${trasmittente}`);
  if (dt.progressivoInvio) trasmLines.push(`Progressivo Invio: ${dt.progressivoInvio}`);
  if (dt.formatoTrasmissione) trasmLines.push(`Formato Trasmissione: ${dt.formatoTrasmissione}`);
  if (dt.codiceDestinatario) trasmLines.push(`Codice Destinatario: ${dt.codiceDestinatario}`);
  if (dt.pecDestinatario) trasmLines.push(`PEC Destinatario: ${dt.pecDestinatario}`);
  if (dt.telefonoTrasmittente) trasmLines.push(`Telefono: ${dt.telefonoTrasmittente}`);
  if (dt.emailTrasmittente) trasmLines.push(`Email: ${dt.emailTrasmittente}`);
  const hasTrasmData = trasmLines.length > 0;
  if (!hasTrasmData) {
    trasmLines.push('Dati non presenti');
  }

  const ti = fattura.terzoIntermediario;
  const terzoLines: string[] = [];
  if (ti) {
    terzoLines.push(ti.titolo ? `${ti.titolo} ${ti.denominazione}` : ti.denominazione);
    if (ti.idCodice) terzoLines.push(`P.IVA: ${ti.idPaese ?? ''}${ti.idCodice}`);
    if (ti.codiceFiscale) terzoLines.push(`C.F.: ${ti.codiceFiscale}`);
    if (ti.codEori) terzoLines.push(`Cod. EORI: ${ti.codEori}`);
  } else {
    terzoLines.push('Dati non presenti');
  }
  if (fattura.soggettoEmittente) {
    const seLabel = SOGGETTO_EMITTENTE_LABELS[fattura.soggettoEmittente] || fattura.soggettoEmittente;
    terzoLines.push(`Soggetto Emittente: ${fattura.soggettoEmittente} (${seLabel})`);
  }

  const wrappedTrasm = trasmLines.flatMap((l) => doc.splitTextToSize(l, colHalf - 6));
  const wrappedTerzo = terzoLines.flatMap((l) => doc.splitTextToSize(l, colHalf - 6));
  const bottomBoxH = Math.max(wrappedTrasm.length, wrappedTerzo.length) * 3.8 + 10.5;

  y = y + 1.5;
  if (y + bottomBoxH > PAGE_H - 14.5) {
    doc.addPage();
    y = 18;
  }
  doc.setDrawColor(...BORDER_RGB);
  doc.rect(MARGIN, y, colHalf, bottomBoxH);
  doc.rect(MARGIN + colHalf + 6, y, colHalf, bottomBoxH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GREEN_RGB);
  doc.text('TRASMITTENTE', MARGIN + 3, y + 5.2);
  doc.text('TERZO INTERMEDIARIO', MARGIN + colHalf + 9, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...(hasTrasmData ? BLACK_RGB : MUTED_RGB));
  doc.text(wrappedTrasm, MARGIN + 3, y + 9.8);

  doc.setTextColor(...(ti ? BLACK_RGB : MUTED_RGB));
  doc.text(wrappedTerzo, MARGIN + colHalf + 9, y + 9.8);

  drawFooterOnAllPages(doc, `Fatturalo v${APP_VERSION} — ${sourceFileName}`);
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

  drawFooterOnAllPages(doc, `Report Fatturalo v${APP_VERSION} — ${sourceFileName}`);
  return new Uint8Array(doc.output('arraybuffer'));
}
