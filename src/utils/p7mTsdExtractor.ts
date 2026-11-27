/**
 * Estrattore puro client-side per buste crittografiche P7M (CAdES / CMS SignedData)
 * e TSD (RFC 5544 TimeStampedData), con supporto DER, BER a lunghezza indefinita e Base64/PEM.
 */

export interface ExtractionResult {
  bytes: Uint8Array;
  detectedType: 'xml' | 'zip' | 'unknown';
  steps: string[];
  suggestedName: string;
}

interface Asn1Node {
  tagByte: number;
  tagClass: number;
  isConstructed: boolean;
  tagNumber: number;
  headerLength: number;
  contentStart: number;
  contentEnd: number;
  totalEnd: number;
  indefinite: boolean;
  children: Asn1Node[];
}

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_DATA = '1.2.840.113549.1.7.1';
const OID_TIMESTAMPED_DATA = '1.2.840.113549.1.9.16.1.31';

/**
 * Converte eventuale input Base64 / PEM in Uint8Array DER binario.
 */
function normalizeToDerBytes(input: Uint8Array): Uint8Array {
  if (input.length === 0) {
    throw new Error('File vuoto (0 byte).');
  }
  // Se inizia già con 0x30 (ASN.1 SEQUENCE), è già DER/BER binario
  if (input[0] === 0x30) {
    return input;
  }

  // Controlla se è testo Base64 / PEM (es. -----BEGIN PKCS7-----)
  const sampleText = new TextDecoder('latin1').decode(input.subarray(0, Math.min(input.length, 4096)));
  if (/^[A-Za-z0-9+/=\r\n\s-]+$/.test(sampleText)) {
    const fullText = new TextDecoder('latin1').decode(input);
    const cleaned = fullText
      .replace(/-----BEGIN [^-]+-----/g, '')
      .replace(/-----END [^-]+-----/g, '')
      .replace(/\s+/g, '');

    if (cleaned.length >= 16 && /^[A-Za-z0-9+/=]+$/.test(cleaned)) {
      const decodedStr =
        typeof atob === 'function'
          ? atob(cleaned)
          : Buffer.from(cleaned, 'base64').toString('binary');
      const out = new Uint8Array(decodedStr.length);
      for (let i = 0; i < decodedStr.length; i += 1) {
        out[i] = decodedStr.charCodeAt(i);
      }
      if (out.length > 0 && out[0] === 0x30) {
        return out;
      }
    }
  }

  return input;
}

function parseAsn1Node(buf: Uint8Array, offset: number, limit: number): Asn1Node {
  if (offset >= limit) {
    throw new Error('Struttura ASN.1 troncata.');
  }

  const tagByte = buf[offset];
  const tagClass = (tagByte >> 6) & 0x03;
  const isConstructed = (tagByte & 0x20) !== 0;
  let tagNumber = tagByte & 0x1f;
  let cursor = offset + 1;

  if (tagNumber === 0x1f) {
    tagNumber = 0;
    while (cursor < limit) {
      const b = buf[cursor];
      cursor += 1;
      tagNumber = (tagNumber << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
  }

  if (cursor >= limit) {
    throw new Error('Lunghezza ASN.1 mancante.');
  }

  const lenByte = buf[cursor];
  cursor += 1;

  let indefinite = false;
  let contentLength = 0;

  if (lenByte === 0x80) {
    if (!isConstructed) {
      throw new Error('Lunghezza indefinita non valida su tag ASN.1 primitivo.');
    }
    indefinite = true;
  } else if ((lenByte & 0x80) === 0) {
    contentLength = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    if (numOctets === 0 || numOctets > 6 || cursor + numOctets > limit) {
      throw new Error('Intestazione lunghezza ASN.1 non valida.');
    }
    for (let i = 0; i < numOctets; i += 1) {
      contentLength = contentLength * 256 + buf[cursor + i];
    }
    cursor += numOctets;
  }

  const contentStart = cursor;
  const children: Asn1Node[] = [];

  if (indefinite) {
    let pos = contentStart;
    while (pos + 1 < limit) {
      if (buf[pos] === 0x00 && buf[pos + 1] === 0x00) {
        return {
          tagByte,
          tagClass,
          isConstructed,
          tagNumber,
          headerLength: contentStart - offset,
          contentStart,
          contentEnd: pos,
          totalEnd: pos + 2,
          indefinite: true,
          children,
        };
      }
      const child = parseAsn1Node(buf, pos, limit);
      children.push(child);
      pos = child.totalEnd;
    }
    throw new Error('Marcatore di fine contenuto ASN.1 (00 00) mancante.');
  }

  const contentEnd = Math.min(limit, contentStart + contentLength);
  if (contentStart + contentLength > limit) {
    throw new Error('Lunghezza ASN.1 oltre la fine del file.');
  }

  if (isConstructed) {
    let pos = contentStart;
    while (pos < contentEnd) {
      const child = parseAsn1Node(buf, pos, contentEnd);
      children.push(child);
      pos = child.totalEnd;
    }
  }

  return {
    tagByte,
    tagClass,
    isConstructed,
    tagNumber,
    headerLength: contentStart - offset,
    contentStart,
    contentEnd,
    totalEnd: contentEnd,
    indefinite: false,
    children,
  };
}

function decodeOid(buf: Uint8Array, node: Asn1Node): string {
  if (node.tagClass !== 0 || node.tagNumber !== 6 || node.contentEnd <= node.contentStart) {
    return '';
  }
  const first = buf[node.contentStart];
  const arcs: number[] = [Math.floor(first / 40), first % 40];
  let value = 0;
  for (let i = node.contentStart + 1; i < node.contentEnd; i += 1) {
    const b = buf[i];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      arcs.push(value);
      value = 0;
    }
  }
  return arcs.join('.');
}

function collectOctetStringBytes(buf: Uint8Array, node: Asn1Node): Uint8Array {
  // Tag OCTET STRING primitivo (0x04)
  if (node.tagClass === 0 && node.tagNumber === 4 && !node.isConstructed) {
    return buf.subarray(node.contentStart, node.contentEnd);
  }
  // Tag OCTET STRING costruito (0x24) o contenitore [0] EXPLICIT
  if (node.children.length > 0) {
    const parts: Uint8Array[] = [];
    let totalLen = 0;
    for (const child of node.children) {
      const part = collectOctetStringBytes(buf, child);
      if (part.length > 0) {
        parts.push(part);
        totalLen += part.length;
      }
    }
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.length;
    }
    return merged;
  }
  return new Uint8Array(0);
}

function extractFromSignedDataNode(buf: Uint8Array, signedData: Asn1Node): Uint8Array {
  // SignedData ::= SEQUENCE { version, digestAlgorithms, encapContentInfo, ... }
  for (const child of signedData.children) {
    // encapContentInfo è una SEQUENCE il cui primo figlio è un OID (es. id-data)
    if (child.tagClass === 0 && child.tagNumber === 16 && child.children.length >= 2) {
      const oid = decodeOid(buf, child.children[0]);
      if (oid === OID_DATA || oid.startsWith('1.2.840.113549.1.7.')) {
        // Il secondo figlio è [0] EXPLICIT eContent (tagClass === 2, tagNumber === 0)
        const eContentWrapper = child.children.find((c) => c.tagClass === 2 && c.tagNumber === 0);
        if (eContentWrapper) {
          const payload = collectOctetStringBytes(buf, eContentWrapper);
          if (payload.length > 0) {
            return payload;
          }
        }
      }
    }
  }
  throw new Error('Contenuto incapsulato (eContent) non trovato nella firma P7M (possibile firma detached).');
}

function extractFromTimeStampedDataNode(buf: Uint8Array, tsdSeq: Asn1Node): Uint8Array {
  // TimeStampedData ::= SEQUENCE { version INTEGER, dataUri OPTIONAL, metaData OPTIONAL, content OCTET STRING OPTIONAL, temporalEvidence SEQUENCE }
  // Cerchiamo il figlio OCTET STRING (universale tagNumber 4) diretto di TimeStampedData
  for (const child of tsdSeq.children) {
    if (child.tagClass === 0 && child.tagNumber === 4) {
      const payload = collectOctetStringBytes(buf, child);
      if (payload.length > 0) {
        return payload;
      }
    }
  }
  throw new Error('Contenuto incapsulato assente nel file TSD (marcatura temporale detached).');
}

/**
 * Estrae il payload singolo da una busta P7M o TSD ASN.1.
 */
function extractSingleEnvelope(rawBytes: Uint8Array): { bytes: Uint8Array; envelopeKind: 'P7M' | 'TSD' } {
  const der = normalizeToDerBytes(rawBytes);
  const root = parseAsn1Node(der, 0, der.length);

  if (root.tagClass !== 0 || root.tagNumber !== 16 || root.children.length === 0) {
    throw new Error('Struttura ASN.1 non valida: atteso ContentInfo/SEQUENCE.');
  }

  const firstChild = root.children[0];
  // Caso 1: ContentInfo standard con OID iniziale
  if (firstChild.tagClass === 0 && firstChild.tagNumber === 6) {
    const contentType = decodeOid(der, firstChild);
    const contentWrapper = root.children.find((c) => c.tagClass === 2 && c.tagNumber === 0);

    if (contentType === OID_SIGNED_DATA && contentWrapper && contentWrapper.children.length > 0) {
      return {
        bytes: extractFromSignedDataNode(der, contentWrapper.children[0]),
        envelopeKind: 'P7M',
      };
    }

    if (contentType === OID_TIMESTAMPED_DATA && contentWrapper && contentWrapper.children.length > 0) {
      return {
        bytes: extractFromTimeStampedDataNode(der, contentWrapper.children[0]),
        envelopeKind: 'TSD',
      };
    }

    throw new Error(`Tipo contenuto ASN.1 non supportato (OID ${contentType || 'sconosciuto'}).`);
  }

  // Caso 2: TimeStampedData diretta (version INTEGER seguito da campi opzionali e OCTET STRING)
  if (firstChild.tagClass === 0 && firstChild.tagNumber === 2) {
    return {
      bytes: extractFromTimeStampedDataNode(der, root),
      envelopeKind: 'TSD',
    };
  }

  throw new Error('Formato P7M/TSD non riconosciuto.');
}

export function detectPayloadType(bytes: Uint8Array): 'xml' | 'zip' | 'unknown' {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    return 'zip';
  }

  // Salta eventuale BOM UTF-8
  let start = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }

  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(start, Math.min(bytes.length, start + 512)))
    .trimStart();

  if (head.startsWith('<?xml') || head.startsWith('<') && head.includes('FatturaElettronica')) {
    return 'xml';
  }
  if (head.startsWith('<')) {
    return 'xml';
  }

  return 'unknown';
}

function stripEnvelopeExtension(name: string): string {
  return name.replace(/\.(tsd|p7m)$/i, '');
}

/**
 * Estrae ricorsivamente il contenuto da file .p7m o .tsd (es. .xml.p7m, .xml.p7m.tsd, .zip.p7m)
 * fino al raggiungimento del documento XML o archivio ZIP interno.
 */
export function unwrapP7mOrTsd(inputBytes: Uint8Array, fileName: string): ExtractionResult {
  let currentBytes = inputBytes;
  let currentName = fileName;
  const steps: string[] = [];

  for (let depth = 0; depth < 4; depth += 1) {
    const payloadType = detectPayloadType(currentBytes);
    if (payloadType === 'xml' || payloadType === 'zip') {
      return {
        bytes: currentBytes,
        detectedType: payloadType,
        steps,
        suggestedName: currentName,
      };
    }

    const { bytes: nextBytes, envelopeKind } = extractSingleEnvelope(currentBytes);
    currentName = stripEnvelopeExtension(currentName);
    steps.push(`Estratto contenuto da busta ${envelopeKind} (${nextBytes.byteLength} byte)`);
    currentBytes = nextBytes;
  }

  const finalType = detectPayloadType(currentBytes);
  return {
    bytes: currentBytes,
    detectedType: finalType,
    steps,
    suggestedName: currentName,
  };
}
