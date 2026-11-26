/**
 * FatturaPA XML di esempio per consentire test immediati offline senza file esterni.
 */

export interface SampleXmlSpec {
  fileName: string;
  xmlContent: string;
}

export const SAMPLE_FATTURA_XMLS: SampleXmlSpec[] = [
  {
    fileName: 'IT01234567890_00001.xml',
    xmlContent: `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>01234567890</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>00001</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>SUBM70N</CodiceDestinatario>
      <ContattiTrasmittente>
        <Telefono>0298765432</Telefono>
        <Email>amministrazione@officinaverde.it</Email>
      </ContattiTrasmittente>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>01234567890</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>01234567890</CodiceFiscale>
        <Anagrafica>
          <Denominazione>Officina Digitale Verde S.r.l.</Denominazione>
        </Anagrafica>
        <RegimeFiscale>RF01</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>Via Torino</Indirizzo>
        <NumeroCivico>42</NumeroCivico>
        <CAP>20123</CAP>
        <Comune>Milano</Comune>
        <Provincia>MI</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
      <IscrizioneREA>
        <Ufficio>MI</Ufficio>
        <NumeroREA>2145980</NumeroREA>
      </IscrizioneREA>
      <Contatti>
        <Telefono>0298765432</Telefono>
        <Email>fatture@officinaverde.it</Email>
      </Contatti>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>09876543210</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>09876543210</CodiceFiscale>
        <Anagrafica>
          <Denominazione>Studio Tecnico Bianchi &amp; Associati S.r.l.</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>Corso Vittorio Emanuele II</Indirizzo>
        <NumeroCivico>118</NumeroCivico>
        <CAP>10121</CAP>
        <Comune>Torino</Comune>
        <Provincia>TO</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2026-11-20</Data>
        <Numero>FT-2026/104</Numero>
        <ImportoTotaleDocumento>2000.80</ImportoTotaleDocumento>
        <Causale>Fornitura servizi informatici e manutenzione infrastruttura locale</Causale>
      </DatiGeneraliDocumento>
      <DatiOrdineAcquisto>
        <IdDocumento>ODA-2026-88</IdDocumento>
        <Data>2026-11-05</Data>
      </DatiOrdineAcquisto>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <CodiceArticolo>
          <CodiceTipo>INTERNO</CodiceTipo>
          <CodiceValore>SRV-AUDIT</CodiceValore>
        </CodiceArticolo>
        <Descrizione>Audit di sicurezza e configurazione server HTTP locale</Descrizione>
        <Quantita>1.00</Quantita>
        <UnitaMisura>NR</UnitaMisura>
        <PrezzoUnitario>1100.00</PrezzoUnitario>
        <PrezzoTotale>1100.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DettaglioLinee>
        <NumeroLinea>2</NumeroLinea>
        <Descrizione>Canone assistenza tecnica trimestrale (Novembre 2026 - Gennaio 2027)</Descrizione>
        <Quantita>3.00</Quantita>
        <UnitaMisura>MESI</UnitaMisura>
        <DataInizioPeriodo>2026-11-01</DataInizioPeriodo>
        <DataFinePeriodo>2027-01-31</DataFinePeriodo>
        <PrezzoUnitario>200.00</PrezzoUnitario>
        <ScontoMaggiorazione>
          <Tipo>SC</Tipo>
          <Percentuale>10.00</Percentuale>
        </ScontoMaggiorazione>
        <PrezzoTotale>540.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <ImponibileImporto>1640.00</ImponibileImporto>
        <Imposta>360.80</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2026-12-20</DataScadenzaPagamento>
        <ImportoPagamento>2000.80</ImportoPagamento>
        <IstitutoFinanziario>Banca Etica S.p.A.</IstitutoFinanziario>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`,
  },
];
