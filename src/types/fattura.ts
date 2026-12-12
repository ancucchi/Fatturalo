/**
 * Definizioni dei tipi per l'elaborazione client-side delle Fatture Elettroniche (FatturaPA).
 */

export type OutputFormat = 'html' | 'pdf';

export type ZipExportMode = 'invoices_only' | 'reports_only' | 'invoices_and_reports';

export type LogLevel = 'info' | 'success' | 'warning' | 'error';

export interface LogDownloadAction {
  fileName: string;
  destinationLabel: string;
  blob: Blob;
  directoryHandle?: unknown;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  detail?: string;
  downloadAction?: LogDownloadAction;
}

export interface Indirizzo {
  indirizzo: string;
  numeroCivico?: string;
  cap: string;
  comune: string;
  provincia?: string;
  nazione: string;
}

export interface SoggettoFiscale {
  denominazione: string;
  titolo?: string;
  codEori?: string;
  idPaese?: string;
  idCodice?: string;
  codiceFiscale?: string;
  regimeFiscale?: string;
  alboProfessionale?: string;
  sede?: Indirizzo;
  stabileOrganizzazione?: Indirizzo;
  telefono?: string;
  fax?: string;
  email?: string;
  reaUfficio?: string;
  reaNumero?: string;
  reaCapitaleSociale?: number;
  reaSocioUnico?: string;
  reaStatoLiquidazione?: string;
  riferimentoAmministrazione?: string;
  rappresentanteFiscale?: {
    denominazione: string;
    idPaese?: string;
    idCodice?: string;
    codiceFiscale?: string;
  };
}

export interface DatiTrasmissione {
  idPaese?: string;
  idCodice?: string;
  progressivoInvio?: string;
  formatoTrasmissione?: string;
  codiceDestinatario?: string;
  pecDestinatario?: string;
  telefonoTrasmittente?: string;
  emailTrasmittente?: string;
}

export interface LineaDettaglio {
  numeroLinea: string;
  tipoCessionePrestazione?: string;
  codiceArticolo?: string;
  descrizione: string;
  quantita?: number;
  unitaMisura?: string;
  dataInizioPeriodo?: string;
  dataFinePeriodo?: string;
  prezzoUnitario: number;
  scontoMaggiorazioneText?: string;
  prezzoTotale: number;
  aliquotaIVA: number;
  natura?: string;
  riferimentoAmministrazione?: string;
  altriDatiGestionali?: string[];
}

export interface RiepilogoIVA {
  aliquotaIVA: number;
  natura?: string;
  speseAccessorie?: number;
  arrotondamento?: number;
  imponibileImporto: number;
  imposta: number;
  esigibilitaIVA?: string;
  riferimentoNormativo?: string;
}

export interface DettaglioPagamento {
  beneficiario?: string;
  modalitaPagamento: string;
  modalitaPagamentoLabel: string;
  dataRiferimentoTermini?: string;
  giorniTerminiPagamento?: string;
  dataScadenzaPagamento?: string;
  importoPagamento: number;
  codUfficioPostale?: string;
  quietanzante?: string;
  istitutoFinanziario?: string;
  iban?: string;
  abi?: string;
  cab?: string;
  bic?: string;
  scontoPagamentoAnticipato?: number;
  penalitaPagamentiRitardati?: number;
}

export interface DatiRitenuta {
  tipoRitenuta: string;
  importoRitenuta: number;
  aliquotaRitenuta: number;
  causalePagamento?: string;
}

export interface DatiCassaPrevidenziale {
  tipoCassa: string;
  alCassa: number;
  importoContributoCassa: number;
  imponibileCassa?: number;
  aliquotaIVA: number;
  ritenuta?: string;
  natura?: string;
}

export interface DatiBollo {
  bolloVirtuale: string;
  importoBollo: number;
}

export interface DatiDocumentoCollegato {
  tipo: 'Ordine Acquisto' | 'Contratto' | 'Convenzione' | 'Ricezione' | 'Fattura Collegata' | 'DDT';
  idDocumento: string;
  data?: string;
  numItem?: string;
  codiceCommessaConvenzione?: string;
  codiceCUP?: string;
  codiceCIG?: string;
}

export interface DatiTrasporto {
  vettoreDenominazione?: string;
  vettoreIdFiscale?: string;
  mezzoTrasporto?: string;
  causaleTrasporto?: string;
  numeroColli?: string;
  descrizione?: string;
  unitaMisuraPeso?: string;
  pesoLordo?: number;
  pesoNetto?: number;
  dataOraRitiro?: string;
  dataInizioTrasporto?: string;
  tipoResa?: string;
  indirizzoResa?: Indirizzo;
  dataOraConsegna?: string;
}

export interface AllegatoInfo {
  nomeAttachment: string;
  formatoAttachment?: string;
  descrizioneAttachment?: string;
}

export interface ValidationCheck {
  id: string;
  label: string;
  status: 'passed' | 'warning' | 'failed';
  detail: string;
}

export interface FatturaBody {
  tipoDocumento: string;
  tipoDocumentoLabel: string;
  divisa: string;
  data: string;
  numero: string;
  importoTotaleDocumento?: number;
  arrotondamento?: number;
  art73?: string;
  scontoMaggiorazioneDocumentoText?: string;
  scontoMaggiorazioneDocumentoImporto?: number;
  causali: string[];
  datiRitenuta: DatiRitenuta[];
  datiCassa: DatiCassaPrevidenziale[];
  datiBollo?: DatiBollo;
  documentiCollegati: DatiDocumentoCollegato[];
  datiSal?: string[];
  datiTrasporto?: DatiTrasporto;
  fatturaPrincipale?: {
    numero: string;
    data?: string;
  };
  linee: LineaDettaglio[];
  riepilogoIVA: RiepilogoIVA[];
  condizioniPagamento?: string;
  condizioniPagamentoLabel?: string;
  pagamenti: DettaglioPagamento[];
  allegati: AllegatoInfo[];
  sommaImponibili: number;
  sommaImposte: number;
  sommaRighe: number;
  totaleCalcolato: number;
}

export interface ParsedFattura {
  versione: string;
  datiTrasmissione: DatiTrasmissione;
  cedente: SoggettoFiscale;
  cessionario: SoggettoFiscale;
  rappresentanteFiscale?: {
    denominazione: string;
    titolo?: string;
    codEori?: string;
    idPaese?: string;
    idCodice?: string;
    codiceFiscale?: string;
  };
  terzoIntermediario?: {
    denominazione: string;
    titolo?: string;
    codEori?: string;
    idPaese?: string;
    idCodice?: string;
    codiceFiscale?: string;
  };
  soggettoEmittente?: string;
  bodies: FatturaBody[];
  validationChecks: ValidationCheck[];
  isValidStructure: boolean;
  warnings: string[];
  rawByteSize: number;
}

export interface ProcessedFileItem {
  id: string;
  originalName: string;
  relativePath: string;
  sourceType: 'xml' | 'p7m' | 'tsd' | 'zip' | 'folder' | 'sample';
  status: 'success' | 'warning' | 'error';
  parsed?: ParsedFattura;
  errorMessage?: string;
  processedAt: string;
}
