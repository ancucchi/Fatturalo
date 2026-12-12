import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { parseFatturaPA } from './fatturaParser';
import { generateInvoiceHtml, generateReportHtml } from './htmlGenerator';
import { generateInvoicePdfBytes, generateReportPdfBytes } from './pdfGenerator';
import { buildExportZip, extractXmlEntriesFromZip } from './archiveService';
import { unwrapP7mOrTsd } from './p7mTsdExtractor';
import { FULL_DEMO_FATTURA_XML, SAMPLE_FATTURA_XMLS } from './sampleInvoices';
import { generateHelpHtml } from './helpGuideGenerator';
import { escapeHtml, sanitizeRelativePath, stripXmlExtension } from './sanitize';
import { parseSafeHtmlDescription } from './safeHtmlDescription';
import { APP_VERSION } from '../version';
import type { ProcessedFileItem } from '../types/fattura';

// Helper per costruire nodi ASN.1 DER / BER nei test di estrazione P7M/TSD
function derLen(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Uint8Array): Uint8Array {
  const l = derLen(content.length);
  const out = new Uint8Array(1 + l.length + content.length);
  out[0] = tag;
  out.set(l, 1);
  out.set(content, 1 + l.length);
  return out;
}

function berIndefiniteTlv(tag: number, parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(2 + total + 2);
  out[0] = tag;
  out[1] = 0x80;
  let off = 2;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  out[off] = 0x00;
  out[off + 1] = 0x00;
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

// OID 1.2.840.113549.1.7.1 (id-data)
const OID_DATA_BYTES = new Uint8Array([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01]);
// OID 1.2.840.113549.1.7.2 (signedData)
const OID_SIGNED_DATA_BYTES = new Uint8Array([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]);
// OID 1.2.840.113549.1.9.16.1.31 (id-ct-timestampedData)
const OID_TSD_BYTES = new Uint8Array([
  0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x1f,
]);

function buildSyntheticP7m(payload: Uint8Array, indefinite = false): Uint8Array {
  const version = derTlv(0x02, new Uint8Array([0x01]));
  const digestAlgs = derTlv(0x31, new Uint8Array(0));

  let encapContent: Uint8Array;
  if (indefinite) {
    const mid = Math.floor(payload.length / 2);
    const chunk1 = derTlv(0x04, payload.subarray(0, mid));
    const chunk2 = derTlv(0x04, payload.subarray(mid));
    const constructedOctet = berIndefiniteTlv(0x24, [chunk1, chunk2]);
    const eContent = berIndefiniteTlv(0xa0, [constructedOctet]);
    encapContent = berIndefiniteTlv(0x30, [OID_DATA_BYTES, eContent]);
    const signedData = berIndefiniteTlv(0x30, [version, digestAlgs, encapContent]);
    const contentWrapper = berIndefiniteTlv(0xa0, [signedData]);
    return berIndefiniteTlv(0x30, [OID_SIGNED_DATA_BYTES, contentWrapper]);
  }

  const octet = derTlv(0x04, payload);
  const eContent = derTlv(0xa0, octet);
  encapContent = derTlv(0x30, concatBytes(OID_DATA_BYTES, eContent));
  const signedData = derTlv(0x30, concatBytes(version, digestAlgs, encapContent));
  const contentWrapper = derTlv(0xa0, signedData);
  return derTlv(0x30, concatBytes(OID_SIGNED_DATA_BYTES, contentWrapper));
}

function buildSyntheticTsd(payload: Uint8Array): Uint8Array {
  const version = derTlv(0x02, new Uint8Array([0x01]));
  const content = derTlv(0x04, payload);
  const evidence = derTlv(0x30, new Uint8Array(0));
  const tsdSeq = derTlv(0x30, concatBytes(version, content, evidence));
  const wrapper = derTlv(0xa0, tsdSeq);
  return derTlv(0x30, concatBytes(OID_TSD_BYTES, wrapper));
}

test('parseFatturaPA estrae correttamente tutti i campi principali da XML FatturaPA valido', () => {
  const sample = SAMPLE_FATTURA_XMLS[0];
  const parsed = parseFatturaPA(sample.xmlContent);

  assert.equal(parsed.versione, 'FPR12');
  assert.equal(parsed.cedente.denominazione, 'Officina Digitale Verde S.r.l.');
  assert.equal(parsed.cedente.idCodice, '01234567890');
  assert.equal(parsed.cessionario.denominazione, 'Studio Tecnico Bianchi & Associati S.r.l.');
  assert.equal(parsed.bodies.length, 1);

  const body = parsed.bodies[0];
  assert.equal(body.numero, 'FT-2026/104');
  assert.equal(body.data, '2026-11-20');
  assert.equal(body.linee.length, 2);
  assert.equal(body.riepilogoIVA.length, 1);
  assert.equal(body.sommaImponibili, 1640);
  assert.equal(body.sommaImposte, 360.8);
  assert.equal(body.importoTotaleDocumento, 2000.8);
  assert.equal(body.pagamenti[0]?.iban, 'IT60X0542811101000000123456');
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.isValidStructure, true);
});

test('parseFatturaPA supporta BOM UTF-8 e respinge XML corrotti o non FatturaPA', () => {
  const sampleBytes = new TextEncoder().encode(SAMPLE_FATTURA_XMLS[0].xmlContent);
  const withBom = new Uint8Array(sampleBytes.length + 3);
  withBom[0] = 0xef;
  withBom[1] = 0xbb;
  withBom[2] = 0xbf;
  withBom.set(sampleBytes, 3);

  const parsed = parseFatturaPA(withBom);
  assert.equal(parsed.bodies[0].numero, 'FT-2026/104');

  assert.throws(() => parseFatturaPA('<FatturaElettronica><FatturaElettronicaHeader></FatturaElettronica>'), {
    message: /non bilanciato|manca/i,
  });

  assert.throws(() => parseFatturaPA('<Ordine><Numero>1</Numero></Ordine>'), {
    message: /non conforme/i,
  });

  assert.throws(() => parseFatturaPA(new Uint8Array([0, 1, 2, 0, 0, 0, 5])), {
    message: /binario/i,
  });
});

test('unwrapP7mOrTsd estrae XML da P7M DER, P7M BER indefinito, Base64 e TSD annidati', () => {
  const xmlBytes = new TextEncoder().encode(SAMPLE_FATTURA_XMLS[0].xmlContent);

  // 1. P7M DER standard
  const p7mDer = buildSyntheticP7m(xmlBytes, false);
  const resDer = unwrapP7mOrTsd(p7mDer, 'fattura.xml.p7m');
  assert.equal(resDer.detectedType, 'xml');
  assert.equal(parseFatturaPA(resDer.bytes).bodies[0].numero, 'FT-2026/104');

  // 2. P7M BER a lunghezza indefinita con OCTET STRING spezzato
  const p7mBer = buildSyntheticP7m(xmlBytes, true);
  const resBer = unwrapP7mOrTsd(p7mBer, 'fattura_ber.xml.p7m');
  assert.equal(resBer.detectedType, 'xml');
  assert.equal(parseFatturaPA(resBer.bytes).bodies[0].numero, 'FT-2026/104');

  // 3. P7M codificato PEM/Base64
  const b64 = Buffer.from(p7mDer).toString('base64');
  const pemBytes = new TextEncoder().encode(`-----BEGIN PKCS7-----\n${b64}\n-----END PKCS7-----`);
  const resPem = unwrapP7mOrTsd(pemBytes, 'fattura_pem.xml.p7m');
  assert.equal(resPem.detectedType, 'xml');
  assert.equal(parseFatturaPA(resPem.bytes).bodies[0].numero, 'FT-2026/104');

  // 4. TSD contenente P7M contenente XML (.xml.p7m.tsd)
  const tsdWrapped = buildSyntheticTsd(p7mDer);
  const resTsd = unwrapP7mOrTsd(tsdWrapped, 'fattura.xml.p7m.tsd');
  assert.equal(resTsd.detectedType, 'xml');
  assert.equal(resTsd.steps.length, 2);
  assert.equal(parseFatturaPA(resTsd.bytes).bodies[0].numero, 'FT-2026/104');
});

test('escapeHtml e generatori HTML neutralizzano tentativi XSS negli XML', () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt;');

  const cdataXml = SAMPLE_FATTURA_XMLS[0].xmlContent.replace(
    'Audit di sicurezza e configurazione server HTTP locale',
    '<![CDATA[<script>alert("xss")</script><img src=x onerror=alert(1)>]]>'
  );

  const parsed = parseFatturaPA(cdataXml);
  const html = generateInvoiceHtml(parsed, 'test_<script>.xml');
  const reportHtml = generateReportHtml(parsed, 'test_<script>.xml');

  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(reportHtml.includes('<script>'), false);
  assert.equal(reportHtml.includes('&lt;script&gt;'), true);
});

test('generatori PDF producono documenti binari PDF validi', () => {
  const parsed = parseFatturaPA(SAMPLE_FATTURA_XMLS[0].xmlContent);
  const invoicePdf = generateInvoicePdfBytes(parsed, 'IT01234567890_00001.xml');
  const reportPdf = generateReportPdfBytes(parsed, 'IT01234567890_00001.xml');

  const invHeader = new TextDecoder().decode(invoicePdf.subarray(0, 5));
  const repHeader = new TextDecoder().decode(reportPdf.subarray(0, 5));
  assert.equal(invHeader, '%PDF-');
  assert.equal(repHeader, '%PDF-');
  assert.ok(invoicePdf.byteLength > 1000);
  assert.ok(reportPdf.byteLength > 1000);
});

test('archiveService estrae ZIP annidati + P7M/TSD e genera i 6 archivi ZIP con suffisso pdf/html', async () => {
  const innerZip = new JSZip();
  const p7mBytes = buildSyntheticP7m(new TextEncoder().encode(SAMPLE_FATTURA_XMLS[0].xmlContent));
  innerZip.file('firma.xml.p7m', p7mBytes);
  const innerZipBytes = await innerZip.generateAsync({ type: 'uint8array' });

  const outerZip = new JSZip();
  outerZip.file('2026/IT01234567890_00001.xml', SAMPLE_FATTURA_XMLS[0].xmlContent);
  outerZip.file('2026/archivio_interno.zip', innerZipBytes);
  outerZip.file('2026/note.txt', 'ignorato');
  outerZip.file('__MACOSX/._IT01234567890_00001.xml', 'spazzatura');
  const zipBytes = await outerZip.generateAsync({ type: 'uint8array' });

  const extracted = await extractXmlEntriesFromZip(zipBytes, 'fatture_novembre.zip');
  assert.equal(extracted.xmlEntries.length, 2);
  assert.equal(extracted.ignoredFiles.length, 1);
  assert.equal(extracted.nestedZipLogs.length, 1);

  const parsed = parseFatturaPA(extracted.xmlEntries[0].bytes);
  const items: ProcessedFileItem[] = [
    {
      id: '1',
      originalName: extracted.xmlEntries[0].originalName,
      relativePath: extracted.xmlEntries[0].relativePath,
      sourceType: 'zip',
      status: 'success',
      parsed,
      processedAt: '12:00:00',
    },
  ];

  const fileKeys = (z: JSZip) => Object.keys(z.files).filter((k) => !z.files[k].dir).sort();

  const onlyInvoicesHtml = await buildExportZip(items, 'html', 'invoices_only');
  assert.equal(onlyInvoicesHtml.zipFileName, 'Fatturalo_fatture_html.zip');
  const zip1 = await JSZip.loadAsync(await onlyInvoicesHtml.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip1), ['fatture_novembre/2026/IT01234567890_00001.html']);

  const onlyInvoicesPdf = await buildExportZip(items, 'pdf', 'invoices_only');
  assert.equal(onlyInvoicesPdf.zipFileName, 'Fatturalo_fatture_pdf.zip');

  const onlyReportsPdf = await buildExportZip(items, 'pdf', 'reports_only');
  assert.equal(onlyReportsPdf.zipFileName, 'Fatturalo_report_pdf.zip');
  const zip2 = await JSZip.loadAsync(await onlyReportsPdf.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip2), ['fatture_novembre/2026/IT01234567890_00001_report.pdf']);

  const onlyReportsHtml = await buildExportZip(items, 'html', 'reports_only');
  assert.equal(onlyReportsHtml.zipFileName, 'Fatturalo_report_html.zip');

  const bothHtml = await buildExportZip(items, 'html', 'invoices_and_reports');
  assert.equal(bothHtml.zipFileName, 'Fatturalo_fatture_e_report_html.zip');
  const zip3 = await JSZip.loadAsync(await bothHtml.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip3), [
    'fatture_novembre/2026/IT01234567890_00001.html',
    'fatture_novembre/2026/IT01234567890_00001_report.html',
  ]);

  const bothPdf = await buildExportZip(items, 'pdf', 'invoices_and_reports');
  assert.equal(bothPdf.zipFileName, 'Fatturalo_fatture_e_report_pdf.zip');
});

test('sanitizeRelativePath e stripXmlExtension gestiscono XML, P7M e TSD senza path traversal', () => {
  assert.equal(sanitizeRelativePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(stripXmlExtension('cartella/fattura.XML'), 'cartella/fattura');
  assert.equal(stripXmlExtension('cartella/fattura.xml.p7m'), 'cartella/fattura');
  assert.equal(stripXmlExtension('cartella/fattura.xml.p7m.tsd'), 'cartella/fattura');
});

test('parseSafeHtmlDescription elabora br, b, i, link sicuri e blocca script/XSS', () => {
  const nodes = parseSafeHtmlDescription(
    'Prima riga <br><b>Grassetto</b> &amp; <i>Corsivo</i> <script>alert(1)</script><a href="javascript:alert(2)">NoJS</a>'
  );
  assert.equal(nodes[0]?.type, 'text');
  assert.equal(nodes[1]?.type, 'br');
  assert.deepEqual(nodes[2], {
    type: 'element',
    tag: 'b',
    href: undefined,
    children: [{ type: 'text', text: 'Grassetto' }],
  });
  assert.deepEqual(nodes[3], { type: 'text', text: ' & ' });
  assert.deepEqual(nodes[4], {
    type: 'element',
    tag: 'i',
    href: undefined,
    children: [{ type: 'text', text: 'Corsivo' }],
  });
  assert.deepEqual(nodes[6], {
    type: 'element',
    tag: 'a',
    href: undefined,
    children: [{ type: 'text', text: 'NoJS' }],
  });
});

test('parseFatturaPA, HTML e PDF includono REA completo, SpeseAccessorie, TipoCessionePrestazione (AC), Trasmittente e Art.73', () => {
  const xmlCompleta = `<?xml version="1.0" encoding="UTF-8"?>
<ns2:FatturaElettronica versione="FPR12" xmlns:ns2="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>00519590954</IdCodice></IdTrasmittente>
      <ProgressivoInvio>7105</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>0000000</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>00519590954</IdCodice></IdFiscaleIVA>
        <CodiceFiscale>00519590954</CodiceFiscale>
        <Anagrafica><Denominazione>GROSSI S.A.S.</Denominazione></Anagrafica>
        <RegimeFiscale>RF01</RegimeFiscale>
      </DatiAnagrafici>
      <Sede><Indirizzo>VICO BRUXELLES SN</Indirizzo><CAP>09170</CAP><Comune>ORISTANO</Comune><Provincia>OR</Provincia><Nazione>IT</Nazione></Sede>
      <IscrizioneREA>
        <Ufficio>OR</Ufficio>
        <NumeroREA>00519590954</NumeroREA>
        <CapitaleSociale>10500.00</CapitaleSociale>
        <SocioUnico>SM</SocioUnico>
        <StatoLiquidazione>LN</StatoLiquidazione>
      </IscrizioneREA>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01481400917</IdCodice></IdFiscaleIVA>
        <CodiceFiscale>01481400917</CodiceFiscale>
        <Anagrafica><Denominazione>SAR.GE.AL. SRL</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede><Indirizzo>LOC. MUTRUCONE SNC</Indirizzo><CAP>08028</CAP><Comune>OROSEI</Comune><Provincia>NU</Provincia><Nazione>IT</Nazione></Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2019-09-10</Data>
        <Numero>4624</Numero>
        <Art73>SI</Art73>
        <ImportoTotaleDocumento>357.70</ImportoTotaleDocumento>
        <Causale>VENDITA INGROSSO</Causale>
      </DatiGeneraliDocumento>
      <DatiDDT><NumeroDDT>DDT-99</NumeroDDT><DataDDT>2019-09-09</DataDDT></DatiDDT>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <CodiceArticolo><CodiceTipo>INT</CodiceTipo><CodiceValore>ALG10</CodiceValore></CodiceArticolo>
        <Descrizione>ALGHICIDA 10KG</Descrizione>
        <Quantita>2.00</Quantita>
        <UnitaMisura>TAN</UnitaMisura>
        <PrezzoUnitario>143.60</PrezzoUnitario>
        <PrezzoTotale>287.20</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DettaglioLinee>
        <NumeroLinea>2</NumeroLinea>
        <TipoCessionePrestazione>AC</TipoCessionePrestazione>
        <Descrizione>SPESE DI TRASPORTO</Descrizione>
        <Quantita>1.00</Quantita>
        <PrezzoUnitario>6.00</PrezzoUnitario>
        <PrezzoTotale>6.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <SpeseAccessorie>6.00</SpeseAccessorie>
        <ImponibileImporto>293.20</ImponibileImporto>
        <Imposta>64.50</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP01</CondizioniPagamento>
      <DettaglioPagamento>
        <Beneficiario>GROSSI S.A.S.</Beneficiario>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2019-10-10</DataScadenzaPagamento>
        <ImportoPagamento>357.70</ImportoPagamento>
        <IstitutoFinanziario>Banca Test</IstitutoFinanziario>
        <ABI>01015</ABI>
        <CAB>17400</CAB>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</ns2:FatturaElettronica>`;

  const parsed = parseFatturaPA(xmlCompleta);
  assert.equal(parsed.cedente.reaUfficio, 'OR');
  assert.equal(parsed.cedente.reaNumero, '00519590954');
  assert.equal(parsed.cedente.reaCapitaleSociale, 10500);
  assert.equal(parsed.cedente.reaSocioUnico, 'SM');
  assert.equal(parsed.cedente.reaStatoLiquidazione, 'LN');
  assert.equal(parsed.bodies[0].art73, 'SI');
  assert.equal(parsed.bodies[0].linee[1].tipoCessionePrestazione, 'AC');
  assert.equal(parsed.bodies[0].riepilogoIVA[0].speseAccessorie, 6);

  const html = generateInvoiceHtml(parsed, 'IT00519590954_07105.xml');
  for (const expected of [
    'OR-00519590954',
    '10.500,00',
    'SM (più soci)',
    'LN (non in liquidazione)',
    'IT00519590954',
    'Art. 73',
    'SPESE DI TRASPORTO',
    '(AC)',
    'TAN',
    'Spese Acc.',
    '6,00',
    'DDT-99',
    'Banca Test',
    'ABI: 01015',
  ]) {
    assert.equal(html.includes(expected), true, `HTML mancante campo: ${expected}`);
  }

  const pdfBytes = generateInvoicePdfBytes(parsed, 'IT00519590954_07105.xml');
  assert.equal(new TextDecoder().decode(pdfBytes.subarray(0, 5)), '%PDF-');
  const pdfRawText = new TextDecoder('latin1').decode(pdfBytes);
  for (const expected of [
    'OR-00519590954',
    '10.500,00',
    'SPESE DI TRASPORTO \\(AC\\)',
    'Spese Acc.',
    '6,00',
    'DDT-99',
    'Istituto: Banca',
    'ABI: 01015',
    'CAB: 17400',
    'TRASMITTENTE',
    'TERZO INTERMEDIARIO',
    'Dati non presenti',
  ]) {
    assert.equal(pdfRawText.includes(expected), true, `PDF mancante campo: ${expected}`);
  }
});

test('riquadri finali TRASMITTENTE e TERZO INTERMEDIARIO mostrano tutti i dati o indicano assenza', () => {
  const xmlConTerzo = `<?xml version="1.0" encoding="UTF-8"?>
<FatturaElettronica versione="FPR12">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>11223344556</IdCodice></IdTrasmittente>
      <ProgressivoInvio>A99</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>KRRH6B9</CodiceDestinatario>
      <PECDestinatario>sdi@pec.esempio.it</PECDestinatario>
      <ContattiTrasmittente><Telefono>02998877</Telefono><Email>trasm@esempio.it</Email></ContattiTrasmittente>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Cedente Srl</Denominazione></Anagrafica>
        <RegimeFiscale>RF01</RegimeFiscale>
      </DatiAnagrafici>
      <Sede><Indirizzo>Via Roma 1</Indirizzo><CAP>00100</CAP><Comune>Roma</Comune><Nazione>IT</Nazione></Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>09876543210</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Cliente Spa</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede><Indirizzo>Via Milano 2</Indirizzo><CAP>20100</CAP><Comune>Milano</Comune><Nazione>IT</Nazione></Sede>
    </CessionarioCommittente>
    <TerzoIntermediarioOSoggettoEmittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>55443322110</IdCodice></IdFiscaleIVA>
        <CodiceFiscale>55443322110</CodiceFiscale>
        <Anagrafica><Denominazione>Intermediario Digitale Srl</Denominazione><CodEORI>IT55443322110</CodEORI></Anagrafica>
      </DatiAnagrafici>
    </TerzoIntermediarioOSoggettoEmittente>
    <SoggettoEmittente>TZ</SoggettoEmittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2026-12-12</Data>
        <Numero>10</Numero>
        <ImportoTotaleDocumento>122.00</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Servizio</Descrizione>
        <PrezzoUnitario>100.00</PrezzoUnitario>
        <PrezzoTotale>100.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <ImponibileImporto>100.00</ImponibileImporto>
        <Imposta>22.00</Imposta>
      </DatiRiepilogo>
    </DatiBeniServizi>
  </FatturaElettronicaBody>
</FatturaElettronica>`;

  const parsedWith = parseFatturaPA(xmlConTerzo);
  assert.equal(parsedWith.terzoIntermediario?.denominazione, 'Intermediario Digitale Srl');
  assert.equal(parsedWith.terzoIntermediario?.codEori, 'IT55443322110');

  const htmlWith = generateInvoiceHtml(parsedWith, 'terzo.xml');
  for (const s of [
    '<h2>Trasmittente</h2>',
    '<h2>Terzo Intermediario</h2>',
    'IT11223344556',
    'A99',
    'KRRH6B9',
    'sdi@pec.esempio.it',
    '02998877',
    'trasm@esempio.it',
    'Intermediario Digitale Srl',
    'IT55443322110',
    'TZ (Terzo)',
  ]) {
    assert.equal(htmlWith.includes(s), true, `HTML mancante: ${s}`);
  }
  assert.equal(htmlWith.includes('Dati non presenti'), false);

  const pdfWith = new TextDecoder('latin1').decode(generateInvoicePdfBytes(parsedWith, 'terzo.xml'));
  for (const s of [
    'TRASMITTENTE',
    'TERZO INTERMEDIARIO',
    'ID Fiscale: IT11223344556',
    'PEC Destinatario: sdi@pec.esempio.it',
    'Telefono: 02998877',
    'Email: trasm@esempio.it',
    'Intermediario Digitale Srl',
    'P.IVA: IT55443322110',
    'Cod. EORI: IT55443322110',
    'Soggetto Emittente: TZ \\(Terzo\\)',
  ]) {
    assert.equal(pdfWith.includes(s), true, `PDF mancante: ${s}`);
  }

  // Caso senza Terzo Intermediario né campi Trasmittente
  const xmlVuoto = xmlConTerzo
    .replace(/<DatiTrasmissione>[\s\S]*?<\/DatiTrasmissione>/, '<DatiTrasmissione></DatiTrasmissione>')
    .replace(/<TerzoIntermediarioOSoggettoEmittente>[\s\S]*?<\/TerzoIntermediarioOSoggettoEmittente>/, '')
    .replace('<SoggettoEmittente>TZ</SoggettoEmittente>', '');
  const parsedEmpty = parseFatturaPA(xmlVuoto);
  const htmlEmpty = generateInvoiceHtml(parsedEmpty, 'vuoto.xml');
  const matches = htmlEmpty.match(/Dati non presenti/g) ?? [];
  assert.equal(matches.length, 2, 'Entrambi i riquadri HTML devono indicare Dati non presenti');

  const pdfEmpty = new TextDecoder('latin1').decode(generateInvoicePdfBytes(parsedEmpty, 'vuoto.xml'));
  assert.equal(pdfEmpty.includes('TRASMITTENTE'), true);
  assert.equal(pdfEmpty.includes('TERZO INTERMEDIARIO'), true);
  assert.equal(pdfEmpty.includes('Dati non presenti'), true);
});

test('versione accanto a Fatturalo nei footer HTML/PDF, FULL_DEMO_FATTURA_XML completa e guida Help sicura', () => {
  const demoParsed = parseFatturaPA(FULL_DEMO_FATTURA_XML);
  assert.equal(demoParsed.isValidStructure, true);
  assert.equal(demoParsed.warnings.length, 0, `Avvisi inattesi: ${demoParsed.warnings.join(', ')}`);

  const demoHtml = generateInvoiceHtml(demoParsed, 'Fattura_Demo_Completa.xml');
  for (const field of [
    `Fatturalo v${APP_VERSION}`,
    'Azienda Demo Soluzioni S.r.l.',
    'Impresa Cliente Demo S.p.A.',
    'Ordine Ingegneri (MI) n. 12345',
    'MI-2045890',
    '120.000,00',
    'Studio Rappresentanza Fiscale Rossi S.r.l.',
    'ODA-2026-450',
    'J12B26000010001',
    '9876543210',
    'DDT-2026-77',
    'Corriere Espresso Demo S.r.l.',
    'FP-2026-01',
    'Spese di trasporto e imballaggio',
    '(AC)',
    'Esente art. 10 DPR 633&#x2F;72',
    'Banca Demo Nazionale S.p.A.',
    'DEMBITMMXXX',
    'scheda_tecnica_demo.pdf',
    'Hub Fatturazione Elettronica Demo S.r.l.',
    'TZ (Terzo)',
  ]) {
    if (field) {
      assert.equal(demoHtml.includes(field), true, `Campo demo HTML mancante: ${field}`);
    }
  }

  const demoPdf = new TextDecoder('latin1').decode(
    generateInvoicePdfBytes(demoParsed, 'Fattura_Demo_Completa.xml')
  );
  assert.equal(demoPdf.includes(`Fatturalo v${APP_VERSION}`), true, 'Footer PDF deve includere versione');

  const helpHtml = generateHelpHtml(
    '# Fatturalo\n\nTest **grassetto** e `codice` e <script>xss()</script>\n\n- Voce 1\n  - Sottovoce\n\n![Anteprima](docs/screenshots/interfaccia-principale.png)',
    {
      baseHref: 'https://esempio.it/',
      imageMap: {
        'docs/screenshots/interfaccia-principale.png': '/assets/interfaccia.png',
      },
    }
  );
  assert.equal(helpHtml.includes('<h1>Fatturalo</h1>'), true);
  assert.equal(helpHtml.includes('<strong>grassetto</strong>'), true);
  assert.equal(helpHtml.includes('<code>codice</code>'), true);
  assert.equal(helpHtml.includes('<li>Sottovoce</li>'), true);
  assert.equal(helpHtml.includes('src="https:&#x2F;&#x2F;esempio.it&#x2F;assets&#x2F;interfaccia.png"'), true);
  assert.equal(helpHtml.includes('<script>'), false);
});
