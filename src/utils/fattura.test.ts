import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { parseFatturaPA } from './fatturaParser';
import { generateInvoiceHtml, generateReportHtml } from './htmlGenerator';
import { generateInvoicePdfBytes, generateReportPdfBytes } from './pdfGenerator';
import { buildExportZip, extractXmlEntriesFromZip } from './archiveService';
import { SAMPLE_FATTURA_XMLS } from './sampleInvoices';
import { escapeHtml, sanitizeRelativePath, stripXmlExtension } from './sanitize';
import type { ProcessedFileItem } from '../types/fattura';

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

test('escapeHtml e generatori HTML neutralizzano tentativi XSS negli XML', () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt;');

  const maliciousXml = SAMPLE_FATTURA_XMLS[0].xmlContent.replace(
    'Audit di sicurezza e configurazione server HTTP locale',
    'Servizio &lt;script&gt;alert(1)&lt;/script&gt; <img src=x onerror=alert(2)>'
  );
  // Nota: un XML con <img ...> non chiuso causerebbe errore XML; testiamo payload XSS valido in CDATA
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

test('archiveService estrae ZIP e genera le 3 modalità ZIP richieste con naming report corretto', async () => {
  const inputZip = new JSZip();
  inputZip.file('2026/IT01234567890_00001.xml', SAMPLE_FATTURA_XMLS[0].xmlContent);
  inputZip.file('2026/note.txt', 'ignorato');
  inputZip.file('__MACOSX/._IT01234567890_00001.xml', 'spazzatura');
  const zipBytes = await inputZip.generateAsync({ type: 'uint8array' });

  const extracted = await extractXmlEntriesFromZip(zipBytes, 'fatture_novembre.zip');
  assert.equal(extracted.xmlEntries.length, 1);
  assert.equal(extracted.ignoredFiles.length, 1);
  assert.equal(extracted.xmlEntries[0].relativePath, 'fatture_novembre/2026/IT01234567890_00001.xml');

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

  const onlyInvoices = await buildExportZip(items, 'html', 'invoices_only');
  const zip1 = await JSZip.loadAsync(await onlyInvoices.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip1), ['fatture_novembre/2026/IT01234567890_00001.html']);

  const onlyReports = await buildExportZip(items, 'pdf', 'reports_only');
  const zip2 = await JSZip.loadAsync(await onlyReports.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip2), ['fatture_novembre/2026/IT01234567890_00001_report.pdf']);

  const both = await buildExportZip(items, 'html', 'invoices_and_reports');
  const zip3 = await JSZip.loadAsync(await both.blob.arrayBuffer());
  assert.deepEqual(fileKeys(zip3), [
    'fatture_novembre/2026/IT01234567890_00001.html',
    'fatture_novembre/2026/IT01234567890_00001_report.html',
  ]);
});

test('sanitizeRelativePath e stripXmlExtension prevengono path traversal', () => {
  assert.equal(sanitizeRelativePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(stripXmlExtension('cartella/fattura.XML'), 'cartella/fattura');
});
