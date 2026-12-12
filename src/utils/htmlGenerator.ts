/**
 * Generatore HTML5 autosufficiente e sanitizzato (anti-XSS) per fatture FatturaPA e report tecnici.
 */

import type { FatturaBody, Indirizzo, ParsedFattura, SoggettoFiscale } from '../types/fattura';
import {
  ESIGIBILITA_IVA_LABELS,
  REGIME_FISCALE_LABELS,
  SOCIO_UNICO_LABELS,
  SOGGETTO_EMITTENTE_LABELS,
  STATO_LIQUIDAZIONE_LABELS,
} from './fatturaParser';
import { escapeHtml, formatCurrency, formatDateIt, formatDecimal } from './sanitize';
import { APP_VERSION } from '../version';

function formatIndirizzoText(ind: Indirizzo | undefined): string {
  if (!ind) return '';
  const via = [ind.indirizzo, ind.numeroCivico].filter(Boolean).join(' ');
  const loc = [ind.cap, ind.comune, ind.provincia ? `(${ind.provincia})` : '', ind.nazione]
    .filter(Boolean)
    .join(' ');
  return [via, loc].filter(Boolean).join(', ');
}

function renderIndirizzoHtml(ind: Indirizzo | undefined): string {
  if (!ind) return '<span class="muted">Sede non indicata</span>';
  const via = [ind.indirizzo, ind.numeroCivico].filter(Boolean).join(' ');
  const loc = [ind.cap, ind.comune, ind.provincia ? `(${ind.provincia})` : '']
    .filter(Boolean)
    .join(' ');
  const nazione = ind.nazione ? ` — ${ind.nazione}` : '';
  return `${escapeHtml(via)}<br>${escapeHtml(loc)}${escapeHtml(nazione)}`;
}

function renderSoggettoHtml(title: string, s: SoggettoFiscale): string {
  const piva = s.idCodice ? `${s.idPaese ?? ''}${s.idCodice}` : '';
  const regime = s.regimeFiscale
    ? `${s.regimeFiscale} (${REGIME_FISCALE_LABELS[s.regimeFiscale] || 'Altro'})`
    : '';
  const reaCode = [s.reaUfficio, s.reaNumero].filter(Boolean).join('-');
  const socioLabel = s.reaSocioUnico
    ? `${s.reaSocioUnico} (${SOCIO_UNICO_LABELS[s.reaSocioUnico] || s.reaSocioUnico})`
    : '';
  const liqLabel = s.reaStatoLiquidazione
    ? `${s.reaStatoLiquidazione} (${STATO_LIQUIDAZIONE_LABELS[s.reaStatoLiquidazione] || s.reaStatoLiquidazione})`
    : '';

  return `
    <section class="party-box">
      <h2>${escapeHtml(title)}</h2>
      <p class="party-name">${escapeHtml(s.titolo ? `${s.titolo} ${s.denominazione}` : s.denominazione)}</p>
      <dl class="kv-list">
        ${piva ? `<div><dt>Partita IVA</dt><dd class="mono">${escapeHtml(piva)}</dd></div>` : ''}
        ${s.codiceFiscale ? `<div><dt>Codice Fiscale</dt><dd class="mono">${escapeHtml(s.codiceFiscale)}</dd></div>` : ''}
        ${s.codEori ? `<div><dt>Cod. EORI</dt><dd class="mono">${escapeHtml(s.codEori)}</dd></div>` : ''}
        ${regime ? `<div><dt>Regime Fiscale</dt><dd>${escapeHtml(regime)}</dd></div>` : ''}
        ${s.alboProfessionale ? `<div><dt>Albo Prof.</dt><dd>${escapeHtml(s.alboProfessionale)}</dd></div>` : ''}
        <div><dt>Sede</dt><dd>${renderIndirizzoHtml(s.sede)}</dd></div>
        ${s.stabileOrganizzazione ? `<div><dt>Stabile Org.</dt><dd>${renderIndirizzoHtml(s.stabileOrganizzazione)}</dd></div>` : ''}
        ${reaCode ? `<div><dt>Iscrizione REA</dt><dd class="mono">${escapeHtml(reaCode)}</dd></div>` : ''}
        ${s.reaCapitaleSociale !== undefined ? `<div><dt>Capitale Sociale</dt><dd class="mono">${escapeHtml(formatDecimal(s.reaCapitaleSociale, 2, 2))}</dd></div>` : ''}
        ${socioLabel ? `<div><dt>Numero soci</dt><dd>${escapeHtml(socioLabel)}</dd></div>` : ''}
        ${liqLabel ? `<div><dt>Stato liquidazione</dt><dd>${escapeHtml(liqLabel)}</dd></div>` : ''}
        ${s.telefono ? `<div><dt>Telefono</dt><dd>${escapeHtml(s.telefono)}</dd></div>` : ''}
        ${s.fax ? `<div><dt>Fax</dt><dd>${escapeHtml(s.fax)}</dd></div>` : ''}
        ${s.email ? `<div><dt>Email</dt><dd>${escapeHtml(s.email)}</dd></div>` : ''}
        ${s.riferimentoAmministrazione ? `<div><dt>Rif. Amm.</dt><dd>${escapeHtml(s.riferimentoAmministrazione)}</dd></div>` : ''}
        ${s.rappresentanteFiscale ? `<div><dt>Rappr. Fiscale</dt><dd>${escapeHtml(s.rappresentanteFiscale.denominazione)}${s.rappresentanteFiscale.idCodice ? ` (${escapeHtml(`${s.rappresentanteFiscale.idPaese ?? ''}${s.rappresentanteFiscale.idCodice}`)})` : ''}</dd></div>` : ''}
      </dl>
    </section>
  `;
}

function renderBodyHtml(body: FatturaBody, index: number, totalBodies: number): string {
  const divisa = body.divisa || 'EUR';
  const totaleDocumento = body.importoTotaleDocumento ?? body.totaleCalcolato;

  const linesRows =
    body.linee.length > 0
      ? body.linee
          .map(
            (l) => `
          <tr>
            <td class="num">${escapeHtml(l.numeroLinea)}</td>
            <td class="mono">${l.codiceArticolo ? escapeHtml(l.codiceArticolo) : '—'}</td>
            <td>
              <div class="desc-main">${escapeHtml(l.descrizione)}${l.tipoCessionePrestazione ? ` <span class="mono">(${escapeHtml(l.tipoCessionePrestazione)})</span>` : ''}</div>
              ${l.dataInizioPeriodo || l.dataFinePeriodo ? `<div class="desc-sub">Periodo: ${escapeHtml(formatDateIt(l.dataInizioPeriodo))} – ${escapeHtml(formatDateIt(l.dataFinePeriodo))}</div>` : ''}
              ${l.riferimentoAmministrazione ? `<div class="desc-sub">Rif. Amm.: ${escapeHtml(l.riferimentoAmministrazione)}</div>` : ''}
              ${l.altriDatiGestionali && l.altriDatiGestionali.length > 0 ? `<div class="desc-sub">${l.altriDatiGestionali.map((adg) => escapeHtml(adg)).join(' · ')}</div>` : ''}
            </td>
            <td class="num">${l.quantita !== undefined ? escapeHtml(formatDecimal(l.quantita, 2, 4)) : '—'}</td>
            <td class="mono">${l.unitaMisura ? escapeHtml(l.unitaMisura) : '—'}</td>
            <td class="num">${escapeHtml(formatDecimal(l.prezzoUnitario, 2, 6))}</td>
            <td class="num">${l.scontoMaggiorazioneText ? escapeHtml(l.scontoMaggiorazioneText) : '—'}</td>
            <td class="num">${escapeHtml(formatDecimal(l.aliquotaIVA, 2, 2))}%${l.natura ? ` (${escapeHtml(l.natura)})` : ''}</td>
            <td class="num strong">${escapeHtml(formatCurrency(l.prezzoTotale, divisa))}</td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="9" class="empty-cell">Nessuna riga di dettaglio presente.</td></tr>';

  const ivaRows =
    body.riepilogoIVA.length > 0
      ? body.riepilogoIVA
          .map(
            (r) => `
          <tr>
            <td class="num">${escapeHtml(formatDecimal(r.aliquotaIVA, 2, 2))}%</td>
            <td>${r.natura ? escapeHtml(r.natura) : '—'}</td>
            <td class="num">${r.speseAccessorie !== undefined ? escapeHtml(formatCurrency(r.speseAccessorie, divisa)) : '—'}</td>
            <td class="num">${r.arrotondamento !== undefined ? escapeHtml(formatCurrency(r.arrotondamento, divisa)) : '—'}</td>
            <td>${r.esigibilitaIVA ? escapeHtml(`${r.esigibilitaIVA} - ${ESIGIBILITA_IVA_LABELS[r.esigibilitaIVA] || ''}`) : '—'}</td>
            <td>${r.riferimentoNormativo ? escapeHtml(r.riferimentoNormativo) : '—'}</td>
            <td class="num">${escapeHtml(formatCurrency(r.imponibileImporto, divisa))}</td>
            <td class="num">${escapeHtml(formatCurrency(r.imposta, divisa))}</td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="8" class="empty-cell">Nessun riepilogo IVA presente.</td></tr>';

  const pagamentiHtml =
    body.pagamenti.length > 0
      ? `
      <section class="section">
        <h3>Dati di Pagamento${body.condizioniPagamentoLabel ? ` — ${escapeHtml(body.condizioniPagamentoLabel)}` : ''}</h3>
        <table class="data-table">
          <thead>
            <tr>
              <th>Modalità</th>
              <th>Beneficiario</th>
              <th>Istituto / Coordinate</th>
              <th class="num">Scadenza</th>
              <th class="num">Importo</th>
            </tr>
          </thead>
          <tbody>
            ${body.pagamenti
              .map((p) => {
                const coordParts = [
                  p.istitutoFinanziario,
                  p.iban ? `IBAN: ${p.iban}` : '',
                  p.abi ? `ABI: ${p.abi}` : '',
                  p.cab ? `CAB: ${p.cab}` : '',
                  p.bic ? `BIC: ${p.bic}` : '',
                  p.codUfficioPostale ? `Uff. Postale: ${p.codUfficioPostale}` : '',
                  p.quietanzante ? `Quietanzante: ${p.quietanzante}` : '',
                ].filter(Boolean);
                const scadenzaParts = [
                  p.dataScadenzaPagamento ? formatDateIt(p.dataScadenzaPagamento) : '',
                  p.giorniTerminiPagamento ? `${p.giorniTerminiPagamento} gg` : '',
                  p.dataRiferimentoTermini ? `da ${formatDateIt(p.dataRiferimentoTermini)}` : '',
                ].filter(Boolean);
                const extraImp = [
                  p.scontoPagamentoAnticipato !== undefined
                    ? `Sconto ant.: ${formatCurrency(p.scontoPagamentoAnticipato, divisa)}`
                    : '',
                  p.penalitaPagamentiRitardati !== undefined
                    ? `Penale rit.: ${formatCurrency(p.penalitaPagamentiRitardati, divisa)}`
                    : '',
                ].filter(Boolean);

                return `
              <tr>
                <td>${escapeHtml(p.modalitaPagamento)} — ${escapeHtml(p.modalitaPagamentoLabel)}</td>
                <td>${p.beneficiario ? escapeHtml(p.beneficiario) : '—'}</td>
                <td class="mono">${escapeHtml(coordParts.join(' · ') || '—')}</td>
                <td class="num">${escapeHtml(scadenzaParts.join(' · ') || '—')}</td>
                <td class="num strong">${escapeHtml(formatCurrency(p.importoPagamento, divisa))}${extraImp.length > 0 ? `<div class="desc-sub">${escapeHtml(extraImp.join(' · '))}</div>` : ''}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const cassaHtml =
    body.datiCassa.length > 0
      ? body.datiCassa
          .map(
            (c) =>
              `<div class="total-row"><span>Cassa Previdenziale (${escapeHtml(c.tipoCassa)} ${escapeHtml(formatDecimal(c.alCassa, 2, 2))}%)</span><span class="num">${escapeHtml(formatCurrency(c.importoContributoCassa, divisa))}</span></div>`
          )
          .join('')
      : '';

  const ritenutaHtml =
    body.datiRitenuta.length > 0
      ? body.datiRitenuta
          .map(
            (r) =>
              `<div class="total-row"><span>Ritenuta d’acconto (${escapeHtml(r.tipoRitenuta)} ${escapeHtml(formatDecimal(r.aliquotaRitenuta, 2, 2))}%${r.causalePagamento ? ` · ${escapeHtml(r.causalePagamento)}` : ''})</span><span class="num">- ${escapeHtml(formatCurrency(r.importoRitenuta, divisa))}</span></div>`
          )
          .join('')
      : '';

  const bolloHtml = body.datiBollo
    ? `<div class="total-row"><span>Imposta di bollo virtuale</span><span class="num">${escapeHtml(formatCurrency(body.datiBollo.importoBollo, divisa))}</span></div>`
    : '';

  const scontoDocHtml =
    body.scontoMaggiorazioneDocumentoText || body.scontoMaggiorazioneDocumentoImporto !== undefined
      ? `<div class="total-row"><span>Sconto/Maggiorazione (${escapeHtml(body.scontoMaggiorazioneDocumentoText || 'Doc.')})</span><span class="num">${body.scontoMaggiorazioneDocumentoImporto !== undefined ? escapeHtml(formatCurrency(body.scontoMaggiorazioneDocumentoImporto, divisa)) : '—'}</span></div>`
      : '';

  const causaliHtml =
    body.causali.length > 0
      ? `<div class="note-block"><strong>Causale:</strong> ${body.causali.map((c) => escapeHtml(c)).join(' · ')}</div>`
      : '';

  const collegatiHtml =
    body.documentiCollegati.length > 0
      ? `<div class="note-block"><strong>Riferimenti:</strong> ${body.documentiCollegati
          .map((d) => {
            const extra = [
              d.data ? `del ${formatDateIt(d.data)}` : '',
              d.numItem ? `Voce ${d.numItem}` : '',
              d.codiceCommessaConvenzione ? `Commessa ${d.codiceCommessaConvenzione}` : '',
              d.codiceCUP ? `CUP ${d.codiceCUP}` : '',
              d.codiceCIG ? `CIG ${d.codiceCIG}` : '',
            ].filter(Boolean);
            return `${escapeHtml(d.tipo)} n. ${escapeHtml(d.idDocumento)}${extra.length > 0 ? ` (${escapeHtml(extra.join(', '))})` : ''}`;
          })
          .join(' · ')}</div>`
      : '';

  const salHtml =
    body.datiSal && body.datiSal.length > 0
      ? `<div class="note-block"><strong>Stato Avanzamento Lavori (SAL):</strong> Fasi ${body.datiSal.map((s) => escapeHtml(s)).join(', ')}</div>`
      : '';

  const fattPrincHtml = body.fatturaPrincipale
    ? `<div class="note-block"><strong>Fattura Principale:</strong> n. ${escapeHtml(body.fatturaPrincipale.numero)}${body.fatturaPrincipale.data ? ` del ${escapeHtml(formatDateIt(body.fatturaPrincipale.data))}` : ''}</div>`
    : '';

  let trasportoHtml = '';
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
      dt.dataInizioTrasporto ? `Inizio trasporto: ${formatDateIt(dt.dataInizioTrasporto)}` : '',
      dt.dataOraRitiro ? `Ritiro: ${dt.dataOraRitiro}` : '',
      dt.dataOraConsegna ? `Consegna: ${dt.dataOraConsegna}` : '',
      dt.tipoResa ? `Resa: ${dt.tipoResa}` : '',
      dt.indirizzoResa ? `Indirizzo resa: ${formatIndirizzoText(dt.indirizzoResa)}` : '',
    ].filter(Boolean);
    if (tParts.length > 0) {
      trasportoHtml = `<div class="note-block"><strong>Dati Trasporto:</strong> ${escapeHtml(tParts.join(' · '))}</div>`;
    }
  }

  const allegatiHtml =
    body.allegati.length > 0
      ? `<div class="note-block"><strong>Allegati dichiarati nell’XML:</strong> ${body.allegati
          .map((a) => `${escapeHtml(a.nomeAttachment)}${a.formatoAttachment ? ` (${escapeHtml(a.formatoAttachment)})` : ''}${a.descrizioneAttachment ? ` — ${escapeHtml(a.descrizioneAttachment)}` : ''}`)
          .join(', ')}</div>`
      : '';

  return `
    <article class="invoice-body">
      ${totalBodies > 1 ? `<div class="lot-heading">Documento #${index + 1} di ${totalBodies}</div>` : ''}
      <section class="doc-meta-bar">
        <div><span class="label">Tipo Documento</span><strong>${escapeHtml(body.tipoDocumento)} — ${escapeHtml(body.tipoDocumentoLabel)}</strong></div>
        <div><span class="label">Art. 73</span><strong class="mono">${escapeHtml(body.art73 || '—')}</strong></div>
        <div><span class="label">Numero</span><strong class="mono">${escapeHtml(body.numero || '—')}</strong></div>
        <div><span class="label">Data</span><strong class="num">${escapeHtml(formatDateIt(body.data))}</strong></div>
        <div><span class="label">Divisa</span><strong class="mono">${escapeHtml(divisa)}</strong></div>
      </section>

      ${causaliHtml}
      ${collegatiHtml}
      ${salHtml}
      ${fattPrincHtml}
      ${trasportoHtml}

      <section class="section">
        <h3>Linee di Dettaglio</h3>
        <table class="data-table">
          <thead>
            <tr>
              <th class="num" style="width: 38px;">N.</th>
              <th style="width: 82px;">Cod.</th>
              <th>Descrizione</th>
              <th class="num" style="width: 72px;">Q.tà</th>
              <th style="width: 52px;">UM</th>
              <th class="num" style="width: 92px;">Prezzo Unit.</th>
              <th class="num" style="width: 72px;">Sc.</th>
              <th class="num" style="width: 74px;">IVA</th>
              <th class="num" style="width: 105px;">Importo</th>
            </tr>
          </thead>
          <tbody>${linesRows}</tbody>
        </table>
      </section>

      <section class="section">
        <h3>Riepilogo IVA</h3>
        <table class="data-table">
          <thead>
            <tr>
              <th class="num">Aliquota</th>
              <th>Natura</th>
              <th class="num">Spese Acc.</th>
              <th class="num">Arr.</th>
              <th>Esigibilità</th>
              <th>Riferimento Normativo</th>
              <th class="num">Imponibile</th>
              <th class="num">Imposta</th>
            </tr>
          </thead>
          <tbody>${ivaRows}</tbody>
        </table>
      </section>

      <section class="totals-wrapper">
        <div class="totals-box">
          <div class="total-row"><span>Totale Imponibile</span><span class="num">${escapeHtml(formatCurrency(body.sommaImponibili, divisa))}</span></div>
          <div class="total-row"><span>Totale Imposta (IVA)</span><span class="num">${escapeHtml(formatCurrency(body.sommaImposte, divisa))}</span></div>
          ${cassaHtml}
          ${bolloHtml}
          ${scontoDocHtml}
          ${body.arrotondamento !== undefined ? `<div class="total-row"><span>Arrotondamento</span><span class="num">${escapeHtml(formatCurrency(body.arrotondamento, divisa))}</span></div>` : ''}
          ${ritenutaHtml}
          <div class="total-row grand-total"><span>Totale Documento (${escapeHtml(divisa)})</span><span class="num">${escapeHtml(formatCurrency(totaleDocumento, divisa))}</span></div>
        </div>
      </section>

      ${pagamentiHtml}
      ${allegatiHtml}
    </article>
  `;
}

function renderBottomTransmissionBoxes(fattura: ParsedFattura): string {
  const dt = fattura.datiTrasmissione;
  const trasmId = [dt.idPaese, dt.idCodice].filter(Boolean).join('');
  const trasmRows: string[] = [];
  if (trasmId) {
    trasmRows.push(`<div><dt>ID Fiscale</dt><dd class="mono">${escapeHtml(trasmId)}</dd></div>`);
  }
  if (dt.progressivoInvio) {
    trasmRows.push(`<div><dt>Progressivo Invio</dt><dd class="mono">${escapeHtml(dt.progressivoInvio)}</dd></div>`);
  }
  if (dt.formatoTrasmissione) {
    trasmRows.push(`<div><dt>Formato</dt><dd class="mono">${escapeHtml(dt.formatoTrasmissione)}</dd></div>`);
  }
  if (dt.codiceDestinatario) {
    trasmRows.push(`<div><dt>Cod. Destinatario</dt><dd class="mono">${escapeHtml(dt.codiceDestinatario)}</dd></div>`);
  }
  if (dt.pecDestinatario) {
    trasmRows.push(`<div><dt>PEC Destinatario</dt><dd>${escapeHtml(dt.pecDestinatario)}</dd></div>`);
  }
  if (dt.telefonoTrasmittente) {
    trasmRows.push(`<div><dt>Telefono</dt><dd>${escapeHtml(dt.telefonoTrasmittente)}</dd></div>`);
  }
  if (dt.emailTrasmittente) {
    trasmRows.push(`<div><dt>Email</dt><dd>${escapeHtml(dt.emailTrasmittente)}</dd></div>`);
  }

  const trasmContent =
    trasmRows.length > 0
      ? `<dl class="kv-list">${trasmRows.join('')}</dl>`
      : '<p class="muted" style="margin:0;">Dati non presenti</p>';

  const ti = fattura.terzoIntermediario;
  const emittenteLabel = fattura.soggettoEmittente
    ? `${fattura.soggettoEmittente} (${SOGGETTO_EMITTENTE_LABELS[fattura.soggettoEmittente] || fattura.soggettoEmittente})`
    : '';

  let terzoContent = '<p class="muted" style="margin:0;">Dati non presenti</p>';
  if (ti) {
    const tiPiva = ti.idCodice ? `${ti.idPaese ?? ''}${ti.idCodice}` : '';
    const tiName = ti.titolo ? `${ti.titolo} ${ti.denominazione}` : ti.denominazione;
    terzoContent = `
      <p class="party-name">${escapeHtml(tiName)}</p>
      <dl class="kv-list">
        ${tiPiva ? `<div><dt>Partita IVA</dt><dd class="mono">${escapeHtml(tiPiva)}</dd></div>` : ''}
        ${ti.codiceFiscale ? `<div><dt>Codice Fiscale</dt><dd class="mono">${escapeHtml(ti.codiceFiscale)}</dd></div>` : ''}
        ${ti.codEori ? `<div><dt>Cod. EORI</dt><dd class="mono">${escapeHtml(ti.codEori)}</dd></div>` : ''}
        ${emittenteLabel ? `<div><dt>Soggetto Emittente</dt><dd>${escapeHtml(emittenteLabel)}</dd></div>` : ''}
      </dl>
    `;
  } else if (emittenteLabel) {
    terzoContent = `
      <p class="muted" style="margin:0 0 8px;">Dati non presenti</p>
      <dl class="kv-list">
        <div><dt>Soggetto Emittente</dt><dd>${escapeHtml(emittenteLabel)}</dd></div>
      </dl>
    `;
  }

  return `
    <section class="parties-grid bottom-parties">
      <section class="party-box">
        <h2>Trasmittente</h2>
        ${trasmContent}
      </section>
      <section class="party-box">
        <h2>Terzo Intermediario</h2>
        ${terzoContent}
      </section>
    </section>
  `;
}

/**
 * Genera un documento HTML5 autonomo, completo e pronto per stampa/archiviazione della FatturaPA.
 */
export function generateInvoiceHtml(fattura: ParsedFattura, sourceFileName: string): string {
  const firstBody = fattura.bodies[0];
  const docTitle = firstBody
    ? `${firstBody.tipoDocumentoLabel} ${firstBody.numero} - ${fattura.cedente.denominazione}`
    : `Fattura ${sourceFileName}`;
  const trasmittente = [fattura.datiTrasmissione.idPaese, fattura.datiTrasmissione.idCodice]
    .filter(Boolean)
    .join('');

  const extraHeaderNotes: string[] = [];
  if (fattura.rappresentanteFiscale) {
    const rfId = [fattura.rappresentanteFiscale.idPaese, fattura.rappresentanteFiscale.idCodice]
      .filter(Boolean)
      .join('');
    extraHeaderNotes.push(
      `<strong>Rappresentante Fiscale:</strong> ${escapeHtml(fattura.rappresentanteFiscale.denominazione)}${rfId ? ` (${escapeHtml(rfId)})` : ''}`
    );
  }

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      line-height: 1.5;
    }
    .page {
      max-width: 960px;
      margin: 0 auto;
      border: 1px solid #d4d4d4;
      padding: 32px;
      background: #ffffff;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #004d00;
      padding-bottom: 16px;
      margin-bottom: 24px;
      gap: 16px;
    }
    .doc-header h1 {
      margin: 0;
      font-size: 22px;
      color: #004d00;
    }
    .doc-header .sub {
      margin: 4px 0 0;
      color: #404040;
      font-size: 12px;
    }
    .parties-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-bottom: 24px;
    }
    .parties-grid.bottom-parties {
      margin-top: 24px;
      margin-bottom: 0;
    }
    @media (max-width: 720px) {
      .parties-grid { grid-template-columns: 1fr; }
      .page { padding: 18px; }
    }
    .party-box {
      border: 1px solid #d4d4d4;
      padding: 16px;
    }
    .party-box h2 {
      margin: 0 0 8px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #004d00;
      border-bottom: 1px solid #e5e5e5;
      padding-bottom: 6px;
    }
    .party-name {
      margin: 0 0 10px;
      font-size: 15px;
      font-weight: 700;
    }
    .kv-list {
      margin: 0;
      display: grid;
      gap: 5px;
    }
    .kv-list div {
      display: grid;
      grid-template-columns: 122px 1fr;
      gap: 8px;
    }
    .kv-list dt {
      color: #525252;
      font-size: 12px;
    }
    .kv-list dd {
      margin: 0;
      word-break: break-word;
    }
    .doc-meta-bar {
      display: grid;
      grid-template-columns: 2fr 0.7fr 1.1fr 1fr 0.7fr;
      gap: 12px;
      padding: 14px 16px;
      background: #f8faf8;
      border: 1px solid #d4d4d4;
      margin-bottom: 18px;
    }
    @media (max-width: 720px) {
      .doc-meta-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .doc-meta-bar .label {
      display: block;
      font-size: 11px;
      color: #525252;
      margin-bottom: 2px;
    }
    .section {
      margin-top: 22px;
    }
    .section h3 {
      margin: 0 0 10px;
      font-size: 14px;
      color: #004d00;
      border-bottom: 1px solid #e5e5e5;
      padding-bottom: 4px;
    }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .data-table th,
    .data-table td {
      border: 1px solid #d4d4d4;
      padding: 7px 8px;
      text-align: left;
      vertical-align: top;
    }
    .data-table th {
      background: #f5f5f5;
      font-weight: 700;
      color: #000000;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .mono {
      font-family: "Courier New", Courier, monospace;
      font-variant-numeric: tabular-nums;
    }
    .strong { font-weight: 700; }
    .desc-main { font-weight: 400; }
    .desc-sub { font-size: 11px; color: #525252; margin-top: 2px; }
    .empty-cell { text-align: center; color: #525252; padding: 14px; }
    .note-block {
      margin: 12px 0;
      padding: 10px 14px;
      border: 1px solid #d4d4d4;
      background: #fafafa;
      font-size: 12.5px;
    }
    .totals-wrapper {
      display: flex;
      justify-content: flex-end;
      margin-top: 20px;
    }
    .totals-box {
      width: 100%;
      max-width: 400px;
      border: 1px solid #d4d4d4;
      padding: 14px 16px;
      background: #fafafa;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      padding: 4px 0;
      gap: 12px;
    }
    .total-row.grand-total {
      margin-top: 8px;
      padding-top: 10px;
      border-top: 2px solid #004d00;
      font-size: 15px;
      font-weight: 700;
      color: #004d00;
    }
    .lot-heading {
      margin: 24px 0 12px;
      font-size: 14px;
      font-weight: 700;
      color: #004d00;
    }
    .doc-footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e5e5e5;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      font-size: 11px;
      color: #525252;
    }
    .muted { color: #525252; }
    @media print {
      body { padding: 0; }
      .page { border: none; padding: 0; }
    }
  </style>
</head>
<body>
  <main class="page">
    <header class="doc-header">
      <div>
        <h1>Fattura Elettronica (${escapeHtml(fattura.versione)})</h1>
        <p class="sub">File sorgente: <span class="mono">${escapeHtml(sourceFileName)}</span> · Trasmittente: <span class="mono">${escapeHtml(trasmittente || '—')}</span> · Codice Destinatario: <span class="mono">${escapeHtml(fattura.datiTrasmissione.codiceDestinatario || '—')}</span></p>
      </div>
      <div class="sub" style="text-align:right;">
        <div>Progressivo invio: <span class="mono">${escapeHtml(fattura.datiTrasmissione.progressivoInvio || '—')}</span></div>
        ${fattura.datiTrasmissione.pecDestinatario ? `<div>PEC: ${escapeHtml(fattura.datiTrasmissione.pecDestinatario)}</div>` : ''}
        ${fattura.datiTrasmissione.emailTrasmittente || fattura.datiTrasmissione.telefonoTrasmittente ? `<div>Contatti trasm.: ${escapeHtml([fattura.datiTrasmissione.telefonoTrasmittente, fattura.datiTrasmissione.emailTrasmittente].filter(Boolean).join(' · '))}</div>` : ''}
      </div>
    </header>

    <section class="parties-grid">
      ${renderSoggettoHtml('Cedente / Prestatore', fattura.cedente)}
      ${renderSoggettoHtml('Cessionario / Committente', fattura.cessionario)}
    </section>

    ${extraHeaderNotes.length > 0 ? `<div class="note-block">${extraHeaderNotes.join(' · ')}</div>` : ''}

    ${fattura.bodies.map((b, i) => renderBodyHtml(b, i, fattura.bodies.length)).join('')}

    ${renderBottomTransmissionBoxes(fattura)}

    <footer class="doc-footer">
      <span>Fatturalo v${escapeHtml(APP_VERSION)} — <span class="mono">${escapeHtml(sourceFileName)}</span> · Formato: ${escapeHtml(fattura.versione)}</span>
      <span style="font-style:italic;color:#004d00;">made by Ancucchi</span>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Genera il report tecnico riepilogativo/di validazione XML in formato HTML5 autosufficiente.
 */
export function generateReportHtml(fattura: ParsedFattura, sourceFileName: string): string {
  const statusLabel =
    fattura.warnings.length === 0
      ? 'VALIDAZIONE SUPERATA'
      : 'VALIDAZIONE SUPERATA CON AVVISI';

  const statusColor = fattura.warnings.length === 0 ? '#004d00' : '#9a5b00';

  const checkRows = fattura.validationChecks
    .map((c) => {
      const esitoText = c.status === 'passed' ? 'Superato' : c.status === 'warning' ? 'Avviso' : 'Errore';
      const esitoColor = c.status === 'passed' ? '#004d00' : c.status === 'warning' ? '#9a5b00' : '#b91c1c';
      return `
        <tr>
          <td><strong>${escapeHtml(c.label)}</strong></td>
          <td style="color:${esitoColor};font-weight:700;">${escapeHtml(esitoText)}</td>
          <td>${escapeHtml(c.detail)}</td>
        </tr>`;
    })
    .join('');

  const bodySummaries = fattura.bodies
    .map(
      (b, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(b.tipoDocumento)} — ${escapeHtml(b.tipoDocumentoLabel)}</td>
        <td class="mono">${escapeHtml(b.numero || '—')}</td>
        <td class="num">${escapeHtml(formatDateIt(b.data))}</td>
        <td class="num">${b.linee.length}</td>
        <td class="num">${escapeHtml(formatCurrency(b.sommaImponibili, b.divisa))}</td>
        <td class="num">${escapeHtml(formatCurrency(b.sommaImposte, b.divisa))}</td>
        <td class="num"><strong>${escapeHtml(formatCurrency(b.importoTotaleDocumento ?? b.totaleCalcolato, b.divisa))}</strong></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Report Tecnico — ${escapeHtml(sourceFileName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      line-height: 1.55;
    }
    .page {
      max-width: 920px;
      margin: 0 auto;
      border: 1px solid #d4d4d4;
      padding: 32px;
    }
    header {
      border-bottom: 2px solid #004d00;
      padding-bottom: 14px;
      margin-bottom: 22px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
    }
    h1 { margin: 0; font-size: 20px; color: #004d00; }
    h2 { margin: 24px 0 10px; font-size: 14px; color: #004d00; border-bottom: 1px solid #e5e5e5; padding-bottom: 4px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      padding: 14px;
      border: 1px solid #d4d4d4;
      background: #fafafa;
    }
    @media (max-width: 680px) { .meta-grid { grid-template-columns: 1fr; } }
    .meta-label { display: block; font-size: 11px; color: #525252; }
    .mono { font-family: "Courier New", Courier, monospace; font-variant-numeric: tabular-nums; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12.5px; }
    th, td { border: 1px solid #d4d4d4; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f5f5f5; font-weight: 700; }
    footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e5e5e5;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #525252;
    }
  </style>
</head>
<body>
  <main class="page">
    <header>
      <div>
        <h1>Report Tecnico di Analisi XML — Fatturalo</h1>
        <div style="margin-top:4px;color:#525252;">File analizzato: <span class="mono">${escapeHtml(sourceFileName)}</span></div>
      </div>
      <div style="font-weight:700;color:${statusColor};">${escapeHtml(statusLabel)}</div>
    </header>

    <section class="meta-grid">
      <div><span class="meta-label">Formato Trasmissione</span><strong class="mono">${escapeHtml(fattura.versione)}</strong></div>
      <div><span class="meta-label">ID Trasmittente</span><strong class="mono">${escapeHtml([fattura.datiTrasmissione.idPaese, fattura.datiTrasmissione.idCodice].filter(Boolean).join('') || '—')}</strong></div>
      <div><span class="meta-label">Progressivo Invio</span><strong class="mono">${escapeHtml(fattura.datiTrasmissione.progressivoInvio || '—')}</strong></div>
      <div><span class="meta-label">Codice Destinatario SDI</span><strong class="mono">${escapeHtml(fattura.datiTrasmissione.codiceDestinatario || '—')}</strong></div>
      <div><span class="meta-label">PEC Destinatario</span><span>${escapeHtml(fattura.datiTrasmissione.pecDestinatario || '—')}</span></div>
      <div><span class="meta-label">Dimensione XML</span><span class="mono">${fattura.rawByteSize.toLocaleString('it-IT')} byte</span></div>
    </section>

    <h2>Esito Controlli Strutturali e Contabili</h2>
    <table>
      <thead>
        <tr>
          <th style="width:220px;">Controllo</th>
          <th style="width:100px;">Esito</th>
          <th>Dettaglio</th>
        </tr>
      </thead>
      <tbody>${checkRows}</tbody>
    </table>

    <h2>Riepilogo Documenti e Totali Verificati</h2>
    <table>
      <thead>
        <tr>
          <th class="num" style="width:45px;">Lotto</th>
          <th>Tipo</th>
          <th>Numero</th>
          <th class="num">Data</th>
          <th class="num">Righe</th>
          <th class="num">Imponibile</th>
          <th class="num">Imposta</th>
          <th class="num">Totale</th>
        </tr>
      </thead>
      <tbody>${bodySummaries}</tbody>
    </table>

    <footer>
      <span>Report Fatturalo v${escapeHtml(APP_VERSION)} · Generato localmente in browser · Nessun dato inviato a server esterni</span>
      <span style="font-style:italic;color:#004d00;">made by Ancucchi</span>
    </footer>
  </main>
</body>
</html>`;
}
