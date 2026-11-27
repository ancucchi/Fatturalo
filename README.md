# Fatturalo

**Fatturalo** è un'applicazione web open source progettata per **leggere, analizzare e convertire le Fatture Elettroniche italiane (standard FatturaPA)** in documenti **HTML** e **PDF** immediatamente consultabili e stampabili, accompagnati da report tecnici di controllo.

Tutta l'elaborazione avviene **interamente nel browser dell'utente (100% client-side)**: nessun file XML, firmato o archivio compresso viene mai inviato a server esterni o servizi cloud. Questo garantisce la massima riservatezza per dati fiscali, anagrafiche e documenti aziendali, rendendo lo strumento utilizzabile anche su connessioni `http://` locali, su GitHub Pages, in modalità offline e all'interno di pacchetti desktop portatili (es. Tauri).

- **Versione attuale:** `1.6` (`27/11/2026`)
- **Demo online:** [ancucchi.github.io/fatturalo](https://ancucchi.github.io/fatturalo/index.html)
- **Repository:** [github.com/ancucchi/Fatturalo](https://github.com/ancucchi/Fatturalo)

---

## A cosa serve Fatturalo

Le fatture elettroniche ricevute o inviate tramite il Sistema di Interscambio (SdI) sono distribuite in formato XML strutturato (`FatturaElettronica`), spesso racchiuse dentro buste di firma digitale CAdES (`.xml.p7m`), marcature temporali (`.tsd`) o archivi compressi (`.zip`) contenenti centinaia di documenti suddivisi per mese o fornitore.

**Fatturalo** nasce per semplificare il lavoro di professionisti, studi contabili, aziende e privati che vogliono:

1. **Leggere subito le fatture** senza dover aprire manualmente i tag XML o installare software proprietari.
2. **Estrarre automaticamente i contenuti firmati o compressi**, gestendo file `.p7m`, `.tsd` e archivi `.zip` anche annidati su più livelli.
3. **Generare copie leggibili in HTML o PDF** con tutti i dati fiscali rilevanti (Cedente/Prestatore, Cessionario/Committente, numero e data documento, linee di dettaglio, riepilogo aliquote IVA, totali e modalità di pagamento).
4. **Ottenere un report tecnico per ogni fattura**, utile per verificare la struttura XML, la quadratura tra imponibili, imposte e totale documento e la presenza di eventuali anomalie o avvisi.
5. **Elaborare interi lotti in pochi secondi**, mantenendo la struttura delle cartelle di origine negli archivi esportati.

---

## Come funziona

### 1. Caricamento flessibile dei documenti
Dall'area operativa puoi importare i file in quattro modi diversi:
- **File singoli o multipli** (`.xml`, `.p7m`, `.tsd`).
- **Archivi `.zip`** (con decompressione ricorsiva in memoria tramite `JSZip`, inclusi eventuali `.zip`, `.p7m` e `.tsd` interni).
- **Intere cartelle locali** con sottocartelle, utilizzando la File System Access API nei contesti supportati o il selettore compatibile `webkitdirectory` su `http://` e iframe.
- **Trascinamento (Drag & Drop)** diretto di file, archivi o cartelle nell'area dedicata, oppure tramite il pulsante **Carica fattura di esempio** per testare subito il flusso.

### 2. Estrazione, validazione e sicurezza
Per ogni elemento individuato:
- I file `.p7m` e `.tsd` vengono analizzati client-side tramite parser ASN.1 (DER, BER a lunghezza indefinita e PEM/Base64) per estrarre il payload XML o ZIP originale.
- Il parser `parseFatturaPA` legge l'XML gestendo eventuali BOM UTF-8, verifica la presenza di `FatturaElettronicaHeader` e `FatturaElettronicaBody`, estrae anagrafiche, righe, riepiloghi IVA e scadenze di pagamento, segnalando eventuali incongruenze contabili nei log.
- Tutti i valori testuali estratti dagli XML vengono sanitizzati prima del rendering HTML per prevenire attacchi **XSS**, mentre i percorsi relativi vengono normalizzati per evitare path traversal.
- Il pannello **Registro operazioni in tempo reale** traccia ogni file analizzato, eventuali file non supportati ignorati, errori di parsing e percorsi di esportazione, con possibilità di copiare o esportare il log in `.txt`.

### 3. Anteprima ed esportazione HTML o PDF
Una volta caricati i documenti nella coda di lavorazione puoi:
- Cercare e filtrare i documenti per stato (**Tutti**, **Validi**, **Avvisi**, **Errori**).
- Aprire l'**anteprima** della fattura o del report tecnico prima di scaricarli, oppure scaricare i singoli file.
- Scegliere il formato di output (**HTML** o **PDF** vettoriale generato localmente con `jsPDF`) ed esportare un archivio ZIP pronto in tre modalità:
  - `Fatturalo_fatture_pdf.zip` / `Fatturalo_fatture_html.zip` — solo le fatture convertite.
  - `Fatturalo_report_pdf.zip` / `Fatturalo_report_html.zip` — solo i report tecnici.
  - `Fatturalo_fatture_e_report_pdf.zip` / `Fatturalo_fatture_e_report_html.zip` — sia le fatture sia i report tecnici.
- Attivare l'opzione **Chiedi dove salvare** (attiva automaticamente negli ambienti Tauri desktop compatibili) per scegliere la cartella di destinazione tramite finestra *Salva con nome*, ricevendo in ogni caso una conferma visibile con nome del file e destinazione.

---

## Sviluppo locale e test

Requisiti: Node.js 20+.

```bash
# Installazione delle dipendenze
npm install

# Avvio del server di sviluppo su http://localhost:3000
npm run dev

# Verifica TypeScript (typecheck)
npm run lint

# Esecuzione dei test unitari (parser XML, P7M/TSD, XSS, PDF e ZIP)
npx tsx --test src/utils/fattura.test.ts

# Build di produzione statica (cartella dist/)
npm run build
```

La descrizione mostrata nella home page viene caricata dinamicamente dal file `descrizione.txt` nella root del progetto (incluso anche nella build `dist/` e dotato di fallback integrato per l'uso offline).

---

## Licenza

Distribuito sotto licenza **Apache-2.0**.
