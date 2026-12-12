/**
 * Parser XML puro client-side ed estrattore completo per Fattura Elettronica (FatturaPA).
 * Non dipende da DOMParser del browser, garantendo comportamento identico in browser e nei test Node.
 */

import type {
  AllegatoInfo,
  DatiBollo,
  DatiCassaPrevidenziale,
  DatiDocumentoCollegato,
  DatiRitenuta,
  DatiTrasmissione,
  DatiTrasporto,
  DettaglioPagamento,
  FatturaBody,
  Indirizzo,
  LineaDettaglio,
  ParsedFattura,
  RiepilogoIVA,
  SoggettoFiscale,
  ValidationCheck,
} from '../types/fattura';

export interface XmlNode {
  tagName: string;
  localName: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const TIPO_DOCUMENTO_LABELS: Record<string, string> = {
  TD01: 'Fattura',
  TD02: 'Acconto/Anticipo su fattura',
  TD03: 'Acconto/Anticipo su parcella',
  TD04: 'Nota di credito',
  TD05: 'Nota di debito',
  TD06: 'Parcella',
  TD16: 'Integrazione fattura reverse charge interno',
  TD17: 'Integrazione/autofattura per acquisto servizi dall’estero',
  TD18: 'Integrazione per acquisto di beni intracomunitari',
  TD19: 'Integrazione/autofattura per acquisto di beni ex art.17 c.2',
  TD20: 'Autofattura per regolarizzazione e integrazione delle fatture',
  TD21: 'Autofattura per splafonamento',
  TD22: 'Estrazione beni da Deposito IVA',
  TD23: 'Estrazione beni da Deposito IVA con versamento dell’IVA',
  TD24: 'Fattura differita di cui all’art.21, comma 4, lett. a)',
  TD25: 'Fattura differita di cui all’art.21, comma 4, terzo periodo lett. b)',
  TD26: 'Cessione di beni ammortizzabili e per passaggi interni',
  TD27: 'Fattura per autoconsumo o per cessioni gratuite senza rivalsa',
  TD28: 'Acquisti da San Marino con IVA (fattura cartacea)',
};

const MODALITA_PAGAMENTO_LABELS: Record<string, string> = {
  MP01: 'Contanti',
  MP02: 'Assegno',
  MP03: 'Assegno circolare',
  MP04: 'Contanti presso Tesoreria',
  MP05: 'Bonifico',
  MP06: 'Vaglia cambiario',
  MP07: 'Bollettino bancario',
  MP08: 'Carta di pagamento',
  MP09: 'RID',
  MP10: 'RID utenze',
  MP11: 'RID veloce',
  MP12: 'RIBA',
  MP13: 'MAV',
  MP14: 'Quietanza erario',
  MP15: 'Giroconto su conti di contabilità speciale',
  MP16: 'Domiciliazione bancaria',
  MP17: 'Domiciliazione postale',
  MP18: 'Bollettino di c/c postale',
  MP19: 'SEPA Direct Debit',
  MP20: 'SEPA Direct Debit CORE',
  MP21: 'SEPA Direct Debit B2B',
  MP22: 'Trattenuta su somme già riscosse',
  MP23: 'PagoPA',
};

const CONDIZIONI_PAGAMENTO_LABELS: Record<string, string> = {
  TP01: 'Pagamento a rate',
  TP02: 'Pagamento completo',
  TP03: 'Anticipo',
};

export const REGIME_FISCALE_LABELS: Record<string, string> = {
  RF01: 'Ordinario',
  RF02: 'Contribuenti minimi (art. 1, c.96-117, L. 244/07)',
  RF04: 'Agricoltura e attività connesse e pesca',
  RF05: 'Vendita sali e tabacchi',
  RF06: 'Commercio fiammiferi',
  RF07: 'Editoria',
  RF08: 'Gestione servizi telefonia pubblica',
  RF09: 'Rivendita documenti di trasporto pubblico',
  RF10: 'Intrattenimenti, giochi e altre attività',
  RF11: 'Agenzie viaggi e turismo',
  RF12: 'Agriturismo',
  RF13: 'Vendite a domicilio',
  RF14: 'Rivendita beni usati, oggetti d’arte, antiquariato',
  RF15: 'Agenzie di vendite all’asta',
  RF16: 'IVA per cassa P.A.',
  RF17: 'IVA per cassa (art. 32-bis, D.L. 83/2012)',
  RF18: 'Altro',
  RF19: 'Regime forfettario (art. 1, c.54-89, L. 190/2014)',
};

export const ESIGIBILITA_IVA_LABELS: Record<string, string> = {
  I: 'Immediata',
  D: 'Differita',
  S: 'Scissione dei pagamenti (Split Payment)',
};

export const SOCIO_UNICO_LABELS: Record<string, string> = {
  SU: 'socio unico',
  SM: 'più soci',
};

export const STATO_LIQUIDAZIONE_LABELS: Record<string, string> = {
  LS: 'in liquidazione',
  LN: 'non in liquidazione',
};

export const TIPO_CESSIONE_LABELS: Record<string, string> = {
  SC: 'Sconto',
  PR: 'Premio',
  AB: 'Abbuono',
  AC: 'Spesa accessoria',
};

export const SOGGETTO_EMITTENTE_LABELS: Record<string, string> = {
  CC: 'Cessionario / Committente',
  TZ: 'Terzo',
};

/**
 * Decodifica un buffer binario XML rilevando BOM ed eventuale encoding dichiarato.
 */
export function decodeXmlBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    throw new Error('Il file è vuoto (0 byte).');
  }

  // Rilevamento BOM UTF-8, UTF-16LE, UTF-16BE
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // Decodifica provvisoria ASCII/Latin1 dei primi 256 byte per leggere la dichiarazione XML
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(256, bytes.length)));
  const encodingMatch = /<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(head);
  const declared = encodingMatch ? encodingMatch[1].trim().toLowerCase() : 'utf-8';

  if (declared === 'iso-8859-1' || declared === 'latin1' || declared === 'windows-1252') {
    return new TextDecoder('windows-1252').decode(bytes);
  }

  // Controllo presenza di byte nulli tipici di file binari non testuali
  const sampleLimit = Math.min(bytes.length, 512);
  let nullCount = 0;
  for (let i = 0; i < sampleLimit; i += 1) {
    if (bytes[i] === 0) {
      nullCount += 1;
    }
  }
  if (nullCount > 2) {
    throw new Error('Contenuto binario non testuale rilevato: impossibile interpretare come XML.');
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        if (entity.startsWith('#x')) {
          const code = Number.parseInt(entity.slice(2), 16);
          return Number.isFinite(code) ? String.fromCodePoint(code) : full;
        }
        if (entity.startsWith('#')) {
          const code = Number.parseInt(entity.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : full;
        }
        return full;
      }
    }
  });
}

function getLocalName(tagName: string): string {
  const colonIdx = tagName.indexOf(':');
  return colonIdx >= 0 ? tagName.slice(colonIdx + 1) : tagName;
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

/**
 * Parser XML rigoroso a zero dipendenze che costruisce un albero di nodi e verifica
 * la corretta chiusura e annidamento di tutti i tag.
 */
export function parseXmlString(xmlInput: string): XmlNode {
  const xml = xmlInput.replace(/^\uFEFF/, '').trim();
  if (!xml || !xml.includes('<')) {
    throw new Error('Il contenuto non contiene markup XML valido.');
  }

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let pos = 0;
  const len = xml.length;

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      const trailing = xml.slice(pos).trim();
      if (trailing.length > 0 && stack.length === 0) {
        throw new Error('Testo imprevisto dopo la chiusura del documento XML.');
      }
      break;
    }

    if (lt > pos) {
      const textChunk = xml.slice(pos, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeXmlEntities(textChunk);
      } else if (textChunk.trim().length > 0) {
        throw new Error('Caratteri non validi prima del tag radice XML.');
      }
    }

    // Commento XML <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const endComment = xml.indexOf('-->', lt + 4);
      if (endComment === -1) {
        throw new Error('Commento XML non chiuso.');
      }
      pos = endComment + 3;
      continue;
    }

    // Sezione CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const endCdata = xml.indexOf(']]>', lt + 9);
      if (endCdata === -1) {
        throw new Error('Sezione CDATA XML non chiusa.');
      }
      if (stack.length > 0) {
        stack[stack.length - 1].text += xml.slice(lt + 9, endCdata);
      }
      pos = endCdata + 3;
      continue;
    }

    // Processing instruction <?...?>
    if (xml.startsWith('<?', lt)) {
      const endPi = xml.indexOf('?>', lt + 2);
      if (endPi === -1) {
        throw new Error('Dichiarazione o istruzione XML <?...?> non chiusa.');
      }
      pos = endPi + 2;
      continue;
    }

    // DOCTYPE / Dichiarazioni <!...>
    if (xml.startsWith('<!', lt)) {
      const endDecl = xml.indexOf('>', lt + 2);
      if (endDecl === -1) {
        throw new Error('Dichiarazione XML non chiusa.');
      }
      pos = endDecl + 1;
      continue;
    }

    // Fine tag </tag>
    if (xml.startsWith('</', lt)) {
      const gt = xml.indexOf('>', lt + 2);
      if (gt === -1) {
        throw new Error('Tag di chiusura XML malformato (manca ">").');
      }
      const closeTagName = xml.slice(lt + 2, gt).trim();
      const top = stack.pop();
      if (!top) {
        throw new Error(`Tag di chiusura imprevisto </${closeTagName}>.`);
      }
      if (top.tagName !== closeTagName) {
        throw new Error(`Tag XML non bilanciato: atteso </${top.tagName}> ma trovato </${closeTagName}>.`);
      }
      pos = gt + 1;
      continue;
    }

    // Tag di apertura <tag ...> o <tag ... /> (rispettando le virgolette negli attributi)
    let gt = -1;
    let inQuote: '"' | "'" | null = null;
    for (let i = lt + 1; i < len; i += 1) {
      const ch = xml[i];
      if (inQuote) {
        if (ch === inQuote) {
          inQuote = null;
        }
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        gt = i;
        break;
      }
    }

    if (gt === -1) {
      throw new Error('Tag di apertura XML non chiuso (manca ">").');
    }

    let rawInside = xml.slice(lt + 1, gt).trim();
    const selfClosing = rawInside.endsWith('/');
    if (selfClosing) {
      rawInside = rawInside.slice(0, -1).trim();
    }

    if (!rawInside) {
      throw new Error('Tag XML vuoto "<>" rilevato.');
    }

    const spaceIdx = rawInside.search(/\s/);
    const tagName = spaceIdx >= 0 ? rawInside.slice(0, spaceIdx) : rawInside;
    if (!/^[A-Za-z_][\w:.-]*$/.test(tagName)) {
      throw new Error(`Nome tag XML non valido: "${tagName}".`);
    }

    const attrPart = spaceIdx >= 0 ? rawInside.slice(spaceIdx + 1) : '';
    const node: XmlNode = {
      tagName,
      localName: getLocalName(tagName),
      attributes: parseAttributes(attrPart),
      children: [],
      text: '',
    };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (!root) {
      root = node;
    } else {
      throw new Error(`Elemento radice multiplo non consentito: <${tagName}>.`);
    }

    if (!selfClosing) {
      stack.push(node);
    }

    pos = gt + 1;
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    throw new Error(`Tag XML non chiuso: manca </${unclosed.tagName}>.`);
  }

  if (!root) {
    throw new Error('Nessun elemento radice trovato nel file XML.');
  }

  return root;
}

// Helper di navigazione sull'albero XmlNode
function findChild(node: XmlNode | undefined, localName: string): XmlNode | undefined {
  if (!node) return undefined;
  return node.children.find((c) => c.localName === localName);
}

function findChildren(node: XmlNode | undefined, localName: string): XmlNode[] {
  if (!node) return [];
  return node.children.filter((c) => c.localName === localName);
}

function getText(node: XmlNode | undefined, localName?: string): string {
  if (!node) return '';
  const target = localName ? findChild(node, localName) : node;
  return target ? target.text.trim() : '';
}

function getNumber(node: XmlNode | undefined, localName?: string): number | undefined {
  const txt = getText(node, localName);
  if (!txt) return undefined;
  const parsed = Number.parseFloat(txt.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractIndirizzo(sedeNode: XmlNode | undefined): Indirizzo | undefined {
  if (!sedeNode) return undefined;
  return {
    indirizzo: getText(sedeNode, 'Indirizzo'),
    numeroCivico: getText(sedeNode, 'NumeroCivico') || undefined,
    cap: getText(sedeNode, 'CAP'),
    comune: getText(sedeNode, 'Comune'),
    provincia: getText(sedeNode, 'Provincia') || undefined,
    nazione: getText(sedeNode, 'Nazione') || 'IT',
  };
}

function extractSimpleParty(node: XmlNode | undefined):
  | {
      denominazione: string;
      titolo?: string;
      codEori?: string;
      idPaese?: string;
      idCodice?: string;
      codiceFiscale?: string;
    }
  | undefined {
  if (!node) return undefined;
  const datiAnag = findChild(node, 'DatiAnagrafici');
  if (!datiAnag) return undefined;
  const idFisc = findChild(datiAnag, 'IdFiscaleIVA');
  const anag = findChild(datiAnag, 'Anagrafica');
  const denominazione =
    getText(anag, 'Denominazione') ||
    [getText(anag, 'Nome'), getText(anag, 'Cognome')].filter(Boolean).join(' ') ||
    'Soggetto non specificato';

  return {
    denominazione,
    titolo: getText(anag, 'Titolo') || undefined,
    codEori: getText(anag, 'CodEORI') || undefined,
    idPaese: getText(idFisc, 'IdPaese') || undefined,
    idCodice: getText(idFisc, 'IdCodice') || undefined,
    codiceFiscale: getText(datiAnag, 'CodiceFiscale') || undefined,
  };
}

function extractSoggetto(node: XmlNode | undefined): SoggettoFiscale {
  const datiAnagrafici = findChild(node, 'DatiAnagrafici');
  const idFiscaleIVA = findChild(datiAnagrafici, 'IdFiscaleIVA');
  const anagrafica = findChild(datiAnagrafici, 'Anagrafica');
  const contatti = findChild(node, 'Contatti');
  const rea = findChild(node, 'IscrizioneREA');

  const denominazione =
    getText(anagrafica, 'Denominazione') ||
    [getText(anagrafica, 'Nome'), getText(anagrafica, 'Cognome')].filter(Boolean).join(' ') ||
    'Soggetto non specificato';

  const albo = getText(datiAnagrafici, 'AlboProfessionale');
  const provAlbo = getText(datiAnagrafici, 'ProvinciaAlbo');
  const numAlbo = getText(datiAnagrafici, 'NumeroIscrizioneAlbo');
  const dataAlbo = getText(datiAnagrafici, 'DataIscrizioneAlbo');
  const alboParts = [
    albo,
    provAlbo ? `(${provAlbo})` : '',
    numAlbo ? `n. ${numAlbo}` : '',
    dataAlbo ? `del ${dataAlbo}` : '',
  ].filter(Boolean);

  return {
    denominazione,
    titolo: getText(anagrafica, 'Titolo') || undefined,
    codEori: getText(anagrafica, 'CodEORI') || undefined,
    idPaese: getText(idFiscaleIVA, 'IdPaese') || undefined,
    idCodice: getText(idFiscaleIVA, 'IdCodice') || undefined,
    codiceFiscale: getText(datiAnagrafici, 'CodiceFiscale') || undefined,
    regimeFiscale: getText(datiAnagrafici, 'RegimeFiscale') || undefined,
    alboProfessionale: alboParts.length > 0 ? alboParts.join(' ') : undefined,
    sede: extractIndirizzo(findChild(node, 'Sede')),
    stabileOrganizzazione: extractIndirizzo(findChild(node, 'StabileOrganizzazione')),
    telefono: getText(contatti, 'Telefono') || undefined,
    fax: getText(contatti, 'Fax') || undefined,
    email: getText(contatti, 'Email') || undefined,
    reaUfficio: getText(rea, 'Ufficio') || undefined,
    reaNumero: getText(rea, 'NumeroREA') || undefined,
    reaCapitaleSociale: getNumber(rea, 'CapitaleSociale'),
    reaSocioUnico: getText(rea, 'SocioUnico') || undefined,
    reaStatoLiquidazione: getText(rea, 'StatoLiquidazione') || undefined,
    riferimentoAmministrazione: getText(node, 'RiferimentoAmministrazione') || undefined,
    rappresentanteFiscale: extractSimpleParty(findChild(node, 'RappresentanteFiscale')),
  };
}

function formatScontiMaggiorazioni(nodes: XmlNode[]): string | undefined {
  if (nodes.length === 0) return undefined;
  return nodes
    .map((n) => {
      const tipo = getText(n, 'Tipo') === 'MG' ? 'Magg.' : 'Sconto';
      const perc = getNumber(n, 'Percentuale');
      const imp = getNumber(n, 'Importo');
      const parts: string[] = [tipo];
      if (perc !== undefined) parts.push(`${perc.toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`);
      if (imp !== undefined) parts.push(imp.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      return parts.join(' ');
    })
    .join(', ');
}

function computeScontiMaggiorazioniNetto(nodes: XmlNode[]): number {
  let total = 0;
  for (const n of nodes) {
    const tipo = getText(n, 'Tipo');
    const imp = getNumber(n, 'Importo');
    if (imp !== undefined) {
      total += tipo === 'MG' ? imp : -imp;
    }
  }
  return total;
}

function extractDatiTrasporto(node: XmlNode | undefined): DatiTrasporto | undefined {
  if (!node) return undefined;
  const vettore = findChild(node, 'DatiAnagraficiVettore');
  const vettIdFisc = findChild(vettore, 'IdFiscaleIVA');
  const vettAnag = findChild(vettore, 'Anagrafica');
  const vettDenom =
    getText(vettAnag, 'Denominazione') ||
    [getText(vettAnag, 'Nome'), getText(vettAnag, 'Cognome')].filter(Boolean).join(' ') ||
    undefined;
  const vettIdStr = [getText(vettIdFisc, 'IdPaese'), getText(vettIdFisc, 'IdCodice')].filter(Boolean).join('');

  const result: DatiTrasporto = {
    vettoreDenominazione: vettDenom,
    vettoreIdFiscale: vettIdStr || getText(vettore, 'CodiceFiscale') || undefined,
    mezzoTrasporto: getText(node, 'MezzoTrasporto') || undefined,
    causaleTrasporto: getText(node, 'CausaleTrasporto') || undefined,
    numeroColli: getText(node, 'NumeroColli') || undefined,
    descrizione: getText(node, 'Descrizione') || undefined,
    unitaMisuraPeso: getText(node, 'UnitaMisuraPeso') || undefined,
    pesoLordo: getNumber(node, 'PesoLordo'),
    pesoNetto: getNumber(node, 'PesoNetto'),
    dataOraRitiro: getText(node, 'DataOraRitiro') || undefined,
    dataInizioTrasporto: getText(node, 'DataInizioTrasporto') || undefined,
    tipoResa: getText(node, 'TipoResa') || undefined,
    indirizzoResa: extractIndirizzo(findChild(node, 'IndirizzoResa')),
    dataOraConsegna: getText(node, 'DataOraConsegna') || undefined,
  };

  const hasAny = Object.values(result).some((v) => v !== undefined);
  return hasAny ? result : undefined;
}

function extractBody(bodyNode: XmlNode): FatturaBody {
  const datiGenerali = findChild(bodyNode, 'DatiGenerali');
  const datiGenDoc = findChild(datiGenerali, 'DatiGeneraliDocumento');

  const tipoDocumento = getText(datiGenDoc, 'TipoDocumento') || 'TD01';
  const divisa = getText(datiGenDoc, 'Divisa') || 'EUR';
  const data = getText(datiGenDoc, 'Data');
  const numero = getText(datiGenDoc, 'Numero');
  const importoTotaleDocumento = getNumber(datiGenDoc, 'ImportoTotaleDocumento');
  const arrotondamento = getNumber(datiGenDoc, 'Arrotondamento');
  const art73 = getText(datiGenDoc, 'Art73') || undefined;
  const scontiDocNodes = findChildren(datiGenDoc, 'ScontoMaggiorazione');
  const scontoMaggiorazioneDocumentoText = formatScontiMaggiorazioni(scontiDocNodes);
  const scontoMaggiorazioneDocumentoImporto =
    scontiDocNodes.some((n) => getNumber(n, 'Importo') !== undefined)
      ? computeScontiMaggiorazioniNetto(scontiDocNodes)
      : undefined;

  const causali = findChildren(datiGenDoc, 'Causale')
    .map((c) => c.text.trim())
    .filter(Boolean);

  const datiRitenuta: DatiRitenuta[] = findChildren(datiGenDoc, 'DatiRitenuta').map((r) => ({
    tipoRitenuta: getText(r, 'TipoRitenuta'),
    importoRitenuta: getNumber(r, 'ImportoRitenuta') ?? 0,
    aliquotaRitenuta: getNumber(r, 'AliquotaRitenuta') ?? 0,
    causalePagamento: getText(r, 'CausalePagamento') || undefined,
  }));

  const datiCassa: DatiCassaPrevidenziale[] = findChildren(datiGenDoc, 'DatiCassaPrevidenziale').map((c) => ({
    tipoCassa: getText(c, 'TipoCassa'),
    alCassa: getNumber(c, 'AlCassa') ?? 0,
    importoContributoCassa: getNumber(c, 'ImportoContributoCassa') ?? 0,
    imponibileCassa: getNumber(c, 'ImponibileCassa'),
    aliquotaIVA: getNumber(c, 'AliquotaIVA') ?? 0,
    ritenuta: getText(c, 'Ritenuta') || undefined,
    natura: getText(c, 'Natura') || undefined,
  }));

  const bolloNode = findChild(datiGenDoc, 'DatiBollo');
  const datiBollo: DatiBollo | undefined = bolloNode
    ? {
        bolloVirtuale: getText(bolloNode, 'BolloVirtuale') || 'SI',
        importoBollo: getNumber(bolloNode, 'ImportoBollo') ?? 0,
      }
    : undefined;

  const documentiCollegati: DatiDocumentoCollegato[] = [];
  const relatedMap: Array<[string, DatiDocumentoCollegato['tipo']]> = [
    ['DatiOrdineAcquisto', 'Ordine Acquisto'],
    ['DatiContratto', 'Contratto'],
    ['DatiConvenzione', 'Convenzione'],
    ['DatiRicezione', 'Ricezione'],
    ['DatiFattureCollegate', 'Fattura Collegata'],
  ];
  for (const [tag, label] of relatedMap) {
    for (const node of findChildren(datiGenerali, tag)) {
      const idDoc = getText(node, 'IdDocumento');
      if (idDoc) {
        documentiCollegati.push({
          tipo: label,
          idDocumento: idDoc,
          data: getText(node, 'Data') || undefined,
          numItem: getText(node, 'NumItem') || undefined,
          codiceCommessaConvenzione: getText(node, 'CodiceCommessaConvenzione') || undefined,
          codiceCUP: getText(node, 'CodiceCUP') || undefined,
          codiceCIG: getText(node, 'CodiceCIG') || undefined,
        });
      }
    }
  }
  for (const ddt of findChildren(datiGenerali, 'DatiDDT')) {
    const idDoc = getText(ddt, 'NumeroDDT');
    if (idDoc) {
      documentiCollegati.push({
        tipo: 'DDT',
        idDocumento: idDoc,
        data: getText(ddt, 'DataDDT') || undefined,
      });
    }
  }

  const datiSal = findChildren(datiGenerali, 'DatiSAL')
    .map((s) => getText(s, 'RiferimentoFase'))
    .filter(Boolean);

  const datiTrasporto = extractDatiTrasporto(findChild(datiGenerali, 'DatiTrasporto'));

  const fattPrincNode = findChild(datiGenerali, 'FatturaPrincipale');
  const fattPrincNum = getText(fattPrincNode, 'NumeroFatturaPrincipale');
  const fatturaPrincipale = fattPrincNum
    ? { numero: fattPrincNum, data: getText(fattPrincNode, 'DataFatturaPrincipale') || undefined }
    : undefined;

  const beniServizi = findChild(bodyNode, 'DatiBeniServizi');
  const linee: LineaDettaglio[] = findChildren(beniServizi, 'DettaglioLinee').map((l, idx) => {
    const codici = findChildren(l, 'CodiceArticolo').map((ca) => {
      const tipo = getText(ca, 'CodiceTipo');
      const val = getText(ca, 'CodiceValore');
      return tipo ? `${tipo}: ${val}` : val;
    });
    const altriDati = findChildren(l, 'AltriDatiGestionali')
      .map((adg) => {
        const parts = [
          getText(adg, 'TipoDato'),
          getText(adg, 'RiferimentoTesto'),
          getText(adg, 'RiferimentoNumero'),
          getText(adg, 'RiferimentoData'),
        ].filter(Boolean);
        return parts.join(' · ');
      })
      .filter(Boolean);

    return {
      numeroLinea: getText(l, 'NumeroLinea') || String(idx + 1),
      tipoCessionePrestazione: getText(l, 'TipoCessionePrestazione') || undefined,
      codiceArticolo: codici.length > 0 ? codici.join(' | ') : undefined,
      descrizione: getText(l, 'Descrizione') || 'Voce senza descrizione',
      quantita: getNumber(l, 'Quantita'),
      unitaMisura: getText(l, 'UnitaMisura') || undefined,
      dataInizioPeriodo: getText(l, 'DataInizioPeriodo') || undefined,
      dataFinePeriodo: getText(l, 'DataFinePeriodo') || undefined,
      prezzoUnitario: getNumber(l, 'PrezzoUnitario') ?? 0,
      scontoMaggiorazioneText: formatScontiMaggiorazioni(findChildren(l, 'ScontoMaggiorazione')),
      prezzoTotale: getNumber(l, 'PrezzoTotale') ?? 0,
      aliquotaIVA: getNumber(l, 'AliquotaIVA') ?? 0,
      natura: getText(l, 'Natura') || undefined,
      riferimentoAmministrazione: getText(l, 'RiferimentoAmministrazione') || undefined,
      altriDatiGestionali: altriDati.length > 0 ? altriDati : undefined,
    };
  });

  const riepilogoIVA: RiepilogoIVA[] = findChildren(beniServizi, 'DatiRiepilogo').map((r) => ({
    aliquotaIVA: getNumber(r, 'AliquotaIVA') ?? 0,
    natura: getText(r, 'Natura') || undefined,
    speseAccessorie: getNumber(r, 'SpeseAccessorie'),
    arrotondamento: getNumber(r, 'Arrotondamento'),
    imponibileImporto: getNumber(r, 'ImponibileImporto') ?? 0,
    imposta: getNumber(r, 'Imposta') ?? 0,
    esigibilitaIVA: getText(r, 'EsigibilitaIVA') || undefined,
    riferimentoNormativo: getText(r, 'RiferimentoNormativo') || undefined,
  }));

  const datiPagNode = findChild(bodyNode, 'DatiPagamento');
  const condizioniPagamento = getText(datiPagNode, 'CondizioniPagamento') || undefined;
  const pagamenti: DettaglioPagamento[] = [];
  for (const dpNode of findChildren(bodyNode, 'DatiPagamento')) {
    for (const det of findChildren(dpNode, 'DettaglioPagamento')) {
      const mod = getText(det, 'ModalitaPagamento') || 'MP05';
      const quietanzanteParts = [
        getText(det, 'TitoloQuietanzante'),
        getText(det, 'NomeQuietanzante'),
        getText(det, 'CognomeQuietanzante'),
        getText(det, 'CFQuietanzante') ? `CF ${getText(det, 'CFQuietanzante')}` : '',
      ].filter(Boolean);

      pagamenti.push({
        beneficiario: getText(det, 'Beneficiario') || undefined,
        modalitaPagamento: mod,
        modalitaPagamentoLabel: MODALITA_PAGAMENTO_LABELS[mod] || mod,
        dataRiferimentoTermini: getText(det, 'DataRiferimentoTermini') || undefined,
        giorniTerminiPagamento: getText(det, 'GiorniTerminiPagamento') || undefined,
        dataScadenzaPagamento: getText(det, 'DataScadenzaPagamento') || undefined,
        importoPagamento: getNumber(det, 'ImportoPagamento') ?? 0,
        codUfficioPostale: getText(det, 'CodUfficioPostale') || undefined,
        quietanzante: quietanzanteParts.length > 0 ? quietanzanteParts.join(' ') : undefined,
        istitutoFinanziario: getText(det, 'IstitutoFinanziario') || undefined,
        iban: getText(det, 'IBAN') || undefined,
        abi: getText(det, 'ABI') || undefined,
        cab: getText(det, 'CAB') || undefined,
        bic: getText(det, 'BIC') || undefined,
        scontoPagamentoAnticipato: getNumber(det, 'ScontoPagamentoAnticipato'),
        penalitaPagamentiRitardati: getNumber(det, 'PenalitaPagamentiRitardati'),
      });
    }
  }

  const allegati: AllegatoInfo[] = findChildren(bodyNode, 'Allegati').map((a) => ({
    nomeAttachment: getText(a, 'NomeAttachment') || 'Allegato',
    formatoAttachment: getText(a, 'FormatoAttachment') || undefined,
    descrizioneAttachment: getText(a, 'DescrizioneAttachment') || undefined,
  }));

  const sommaImponibili = riepilogoIVA.reduce((acc, r) => acc + r.imponibileImporto, 0);
  const sommaImposte = riepilogoIVA.reduce((acc, r) => acc + r.imposta, 0);
  const sommaRighe = linee.reduce((acc, l) => acc + l.prezzoTotale, 0);
  const totaleCalcolato =
    sommaImponibili +
    sommaImposte +
    (datiBollo ? datiBollo.importoBollo : 0) +
    (arrotondamento ?? 0);

  return {
    tipoDocumento,
    tipoDocumentoLabel: TIPO_DOCUMENTO_LABELS[tipoDocumento] || tipoDocumento,
    divisa,
    data,
    numero,
    importoTotaleDocumento,
    arrotondamento,
    art73,
    scontoMaggiorazioneDocumentoText,
    scontoMaggiorazioneDocumentoImporto,
    causali,
    datiRitenuta,
    datiCassa,
    datiBollo,
    documentiCollegati,
    datiSal: datiSal.length > 0 ? datiSal : undefined,
    datiTrasporto,
    fatturaPrincipale,
    linee,
    riepilogoIVA,
    condizioniPagamento,
    condizioniPagamentoLabel: condizioniPagamento
      ? CONDIZIONI_PAGAMENTO_LABELS[condizioniPagamento] || condizioniPagamento
      : undefined,
    pagamenti,
    allegati,
    sommaImponibili,
    sommaImposte,
    sommaRighe,
    totaleCalcolato,
  };
}

/**
 * Esegue il parsing completo di una Fattura Elettronica FatturaPA da stringa XML o buffer binario.
 */
export function parseFatturaPA(input: string | Uint8Array): ParsedFattura {
  const rawByteSize = typeof input === 'string' ? new TextEncoder().encode(input).byteLength : input.byteLength;
  const xmlText = typeof input === 'string' ? input : decodeXmlBytes(input);
  const root = parseXmlString(xmlText);

  if (root.localName !== 'FatturaElettronica') {
    throw new Error(
      `Elemento radice non conforme allo schema FatturaPA: trovato <${root.localName}>, atteso <FatturaElettronica>.`
    );
  }

  const header = findChild(root, 'FatturaElettronicaHeader');
  if (!header) {
    throw new Error('Sezione obbligatoria <FatturaElettronicaHeader> mancante.');
  }

  const bodyNodes = findChildren(root, 'FatturaElettronicaBody');
  if (bodyNodes.length === 0) {
    throw new Error('Sezione obbligatoria <FatturaElettronicaBody> mancante.');
  }

  const datiTrasmNode = findChild(header, 'DatiTrasmissione');
  const idTrasmNode = findChild(datiTrasmNode, 'IdTrasmittente');
  const contattiTrasmNode = findChild(datiTrasmNode, 'ContattiTrasmittente');

  const datiTrasmissione: DatiTrasmissione = {
    idPaese: getText(idTrasmNode, 'IdPaese') || undefined,
    idCodice: getText(idTrasmNode, 'IdCodice') || undefined,
    progressivoInvio: getText(datiTrasmNode, 'ProgressivoInvio') || undefined,
    formatoTrasmissione: getText(datiTrasmNode, 'FormatoTrasmissione') || undefined,
    codiceDestinatario: getText(datiTrasmNode, 'CodiceDestinatario') || undefined,
    pecDestinatario: getText(datiTrasmNode, 'PECDestinatario') || undefined,
    telefonoTrasmittente: getText(contattiTrasmNode, 'Telefono') || undefined,
    emailTrasmittente: getText(contattiTrasmNode, 'Email') || undefined,
  };

  const cedente = extractSoggetto(findChild(header, 'CedentePrestatore'));
  const cessionario = extractSoggetto(findChild(header, 'CessionarioCommittente'));
  const rappresentanteFiscale = extractSimpleParty(findChild(header, 'RappresentanteFiscale'));
  const terzoIntermediario = extractSimpleParty(findChild(header, 'TerzoIntermediarioOSoggettoEmittente'));
  const soggettoEmittente = getText(header, 'SoggettoEmittente') || undefined;

  const bodies = bodyNodes.map(extractBody);
  const versione = root.attributes.versione || datiTrasmissione.formatoTrasmissione || 'FPR12';

  // Costruzione dei controlli di validazione struttura e coerenza contabile
  const validationChecks: ValidationCheck[] = [];
  const warnings: string[] = [];

  validationChecks.push({
    id: 'root-schema',
    label: 'Elemento radice FatturaPA',
    status: 'passed',
    detail: `Struttura <FatturaElettronica versione="${versione}"> riconosciuta correttamente.`,
  });

  const hasCedenteId = Boolean(cedente.idCodice || cedente.codiceFiscale);
  validationChecks.push({
    id: 'cedente-id',
    label: 'Identificativi Cedente/Prestatore',
    status: hasCedenteId ? 'passed' : 'warning',
    detail: hasCedenteId
      ? `${cedente.denominazione} (${cedente.idCodice ? `P.IVA ${cedente.idPaese ?? ''}${cedente.idCodice}` : `CF ${cedente.codiceFiscale}`})`
      : 'Partita IVA o Codice Fiscale del Cedente/Prestatore non valorizzati.',
  });
  if (!hasCedenteId) {
    warnings.push('Identificativi fiscali del Cedente/Prestatore incompleti.');
  }

  const hasCessionarioId = Boolean(cessionario.idCodice || cessionario.codiceFiscale);
  validationChecks.push({
    id: 'cessionario-id',
    label: 'Identificativi Cessionario/Committente',
    status: hasCessionarioId ? 'passed' : 'warning',
    detail: hasCessionarioId
      ? `${cessionario.denominazione} (${cessionario.idCodice ? `P.IVA ${cessionario.idPaese ?? ''}${cessionario.idCodice}` : `CF ${cessionario.codiceFiscale}`})`
      : 'Partita IVA o Codice Fiscale del Cessionario/Committente non valorizzati.',
  });
  if (!hasCessionarioId) {
    warnings.push('Identificativi fiscali del Cessionario/Committente incompleti.');
  }

  const hasCodiceDest = Boolean(datiTrasmissione.codiceDestinatario || datiTrasmissione.pecDestinatario);
  validationChecks.push({
    id: 'trasmissione',
    label: 'Metadati di trasmissione SDI',
    status: hasCodiceDest ? 'passed' : 'warning',
    detail: hasCodiceDest
      ? `Formato ${versione} · Codice Destinatario: ${datiTrasmissione.codiceDestinatario || '—'}${datiTrasmissione.pecDestinatario ? ` · PEC: ${datiTrasmissione.pecDestinatario}` : ''}`
      : 'Codice Destinatario e PEC Destinatario assenti in <DatiTrasmissione>.',
  });
  if (!hasCodiceDest) {
    warnings.push('Codice Destinatario SDI assente.');
  }

  // Verifica coerenza righe / riepilogo IVA / totale documento per ogni body
  bodies.forEach((b, idx) => {
    const labelSuffix = bodies.length > 1 ? ` (Lotto #${idx + 1})` : '';
    const hasDocMeta = Boolean(b.numero && b.data);
    validationChecks.push({
      id: `doc-meta-${idx}`,
      label: `Estremi documento${labelSuffix}`,
      status: hasDocMeta ? 'passed' : 'warning',
      detail: hasDocMeta
        ? `${b.tipoDocumento} n. ${b.numero} del ${b.data} (${b.linee.length} righe, ${b.riepilogoIVA.length} aliquote IVA)`
        : 'Numero o data documento mancanti in <DatiGeneraliDocumento>.',
    });
    if (!hasDocMeta) {
      warnings.push(`Numero o data documento mancante${labelSuffix}.`);
    }

    if (b.importoTotaleDocumento !== undefined) {
      const diff = Math.abs(b.importoTotaleDocumento - b.totaleCalcolato);
      const bollo = b.datiBollo?.importoBollo ?? 0;
      const scontoDoc = b.scontoMaggiorazioneDocumentoImporto ?? 0;
      const diffNoBollo = Math.abs(b.importoTotaleDocumento - (b.sommaImponibili + b.sommaImposte + (b.arrotondamento ?? 0)));
      const diffWithDocDiscount = Math.abs(
        b.importoTotaleDocumento - (b.totaleCalcolato + scontoDoc)
      );
      const effectiveDiff = Math.min(diff, diffNoBollo, diffWithDocDiscount);
      const isOk = effectiveDiff <= 0.05;
      validationChecks.push({
        id: `totale-check-${idx}`,
        label: `Verifica quadratura totale${labelSuffix}`,
        status: isOk ? 'passed' : 'warning',
        detail: isOk
          ? `Totale dichiarato (${b.importoTotaleDocumento.toFixed(2)} ${b.divisa}) coerente con riepilogo IVA + imposte${bollo > 0 ? ` (bollo ${bollo.toFixed(2)})` : ''}.`
          : `Scostamento rilevato: dichiarato ${b.importoTotaleDocumento.toFixed(2)} ${b.divisa} vs calcolato ${b.totaleCalcolato.toFixed(2)} ${b.divisa} (Δ ${effectiveDiff.toFixed(2)}).`,
      });
      if (!isOk) {
        warnings.push(`Scostamento quadratura totale di ${effectiveDiff.toFixed(2)} ${b.divisa}${labelSuffix}.`);
      }
    } else {
      validationChecks.push({
        id: `totale-check-${idx}`,
        label: `Totale calcolato${labelSuffix}`,
        status: 'passed',
        detail: `ImportoTotaleDocumento non esplicitato; totale calcolato da riepilogo IVA: ${b.totaleCalcolato.toFixed(2)} ${b.divisa}.`,
      });
    }
  });

  const isValidStructure = validationChecks.every((c) => c.status !== 'failed');

  return {
    versione,
    datiTrasmissione,
    cedente,
    cessionario,
    rappresentanteFiscale,
    terzoIntermediario,
    soggettoEmittente,
    bodies,
    validationChecks,
    isValidStructure,
    warnings,
    rawByteSize,
  };
}
