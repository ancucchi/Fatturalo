# Fatturalo

**Fatturalo** è un'applicazione web open source progettata per **leggere, analizzare e convertire le Fatture Elettroniche italiane (standard FatturaPA)** in documenti **HTML** e **PDF** immediatamente consultabili e stampabili, accompagnati da report tecnici di controllo.

Tutta l'elaborazione avviene **interamente nel browser dell'utente (100% client-side)**: nessun file XML, firmato o archivio compresso viene mai inviato a server esterni o servizi cloud. Questo garantisce la massima riservatezza per dati fiscali, anagrafiche e documenti aziendali, rendendo lo strumento utilizzabile anche su connessioni `http://` locali, su sottocartelle IIS/Cloudflare, in modalità offline e all'interno di pacchetti desktop portatili (es. Tauri).

- **Versione attuale:** `2.1` (`12/12/2026`)
- **Repository:** [github.com/ancucchi/Fatturalo](https://github.com/ancucchi/Fatturalo)

---

## Screenshot

### Interfaccia principale
Caricamento file/cartelle, pulsanti rapidi in alto a destra (**Carica fattura di esempio**, **Fattura demo HTML**, **Help**), scelta formato HTML/PDF, esportazione ZIP e registro operazioni in tempo reale:

![Interfaccia principale di Fatturalo](docs/screenshots/interfaccia-principale.png)

### Anteprima fattura convertita
Visualizzazione strutturata di tutti i dati FatturaPA prima del salvataggio in PDF o HTML:

![Anteprima della fattura convertita in Fatturalo](docs/screenshots/anteprima-fattura.png)

### Fattura demo HTML completa
Documento dimostrativo apribile in una nuova finestra dal pulsante **Fattura demo HTML**, con dati fittizi e tutti i campi FatturaPA compilati inclusi i riquadri **TRASMITTENTE** e **TERZO INTERMEDIARIO** e il piè di pagina versionato (`Fatturalo v2.1`):

![Fattura demo HTML completa generata da Fatturalo](docs/screenshots/fattura-demo-html.png)

### Anteprima report tecnico XML
Controlli strutturali, metadati SdI, quadratura contabile e riepilogo IVA:

![Anteprima del report tecnico XML di Fatturalo](docs/screenshots/anteprima-report.png)

---

## A cosa serve Fatturalo

Le fatture elettroniche ricevute o inviate tramite il Sistema di Interscambio (SdI) sono distribuite in formato XML strutturato (`FatturaElettronica` FPA12 / FPR12), spesso racchiuse dentro buste di firma digitale CAdES (`.xml.p7m`), marcature temporali (`.tsd`) o archivi compressi (`.zip`) contenenti centinaia di documenti suddivisi per mese o fornitore.

**Fatturalo** nasce per semplificare il lavoro di professionisti, studi contabili, aziende e privati che vogliono:

1. **Leggere subito le fatture** senza dover aprire manualmente i tag XML o installare software proprietari.
2. **Estrarre automaticamente i contenuti firmati o compressi**, gestendo file `.p7m`, `.tsd` e archivi `.zip` anche annidati su più livelli.
3. **Generare copie complete e leggibili in HTML o PDF** con tutti i dati fiscali previsti dallo standard FatturaPA: anagrafiche complete (inclusi `IscrizioneREA` con ufficio, numero REA, capitale sociale, numero soci e stato di liquidazione, `AlboProfessionale`, `StabileOrganizzazione`), `RappresentanteFiscale`, `Art. 73`, causali e riferimenti (`OrdineAcquisto`, `Contratto`, `Convenzione`, `Ricezione`, `FattureCollegate`, `DDT`, `SAL`, `FatturaPrincipale`, `CUP`, `CIG`), linee di dettaglio complete (codice articolo, `TipoCessionePrestazione`, unità di misura, sconti/maggiorazioni, periodi e `AltriDatiGestionali`), riepilogo IVA (con `SpeseAccessorie`, `Arrotondamento`, esigibilità e riferimenti normativi), casse previdenziali, bollo, ritenute, dati di trasporto, dettagli completi di pagamento (`IBAN`, `ABI`, `CAB`, `BIC`, beneficiario, istituto, quietanzante e scadenze), allegati e i due riquadri dedicati in calce **TRASMITTENTE** (sinistra) e **TERZO INTERMEDIARIO** (destra, con indicazione *Dati non presenti* se assenti), oltre al numero di versione (`Fatturalo v2.1`) nel piè di pagina.
4. **Ottenere un report tecnico per ogni fattura**, utile per verificare la struttura XML, la quadratura tra imponibili, imposte e totale documento e la presenza di eventuali anomalie o avvisi.
5. **Elaborare interi lotti in pochi secondi**, mantenendo la struttura delle cartelle di origine negli archivi esportati.

---

## Come funziona

### 1. Caricamento flessibile dei documenti e strumenti rapidi
Dall'area operativa puoi importare i file in quattro modi diversi:
- **File singoli o multipli** (`.xml`, `.p7m`, `.tsd`).
- **Archivi `.zip`** (con decompressione ricorsiva in memoria tramite `JSZip`, inclusi eventuali `.zip`, `.p7m` e `.tsd` interni).
- **Intere cartelle locali** con sottocartelle, utilizzando la File System Access API nei contesti supportati o il selettore compatibile `webkitdirectory` su `http://` e iframe.
- **Trascinamento (Drag & Drop)** diretto di file, archivi o cartelle nell'area dedicata.

In alto a destra nella prima sezione sono inoltre disponibili tre controlli immediati:
- **Carica fattura di esempio** — inserisce nella coda una fattura FatturaPA di prova per testare anteprima, report ed esportazione.
- **Fattura demo HTML** — apre in una nuova finestra una fattura HTML dimostrativa con dati fittizi e tutti i campi FatturaPA compilati.
- **Help** — apre in una nuova finestra la guida completa dell'applicazione.

### 2. Estrazione, validazione e sicurezza
Per ogni elemento individuato:
- I file `.p7m` e `.tsd` vengono analizzati client-side tramite parser ASN.1 (DER, BER a lunghezza indefinita e PEM/Base64) per estrarre il payload XML o ZIP originale.
- Il parser `parseFatturaPA` legge l'XML gestendo eventuali BOM UTF-8, verifica la presenza di `FatturaElettronicaHeader` e `FatturaElettronicaBody`, estrae tutti i blocchi informativi e segnala eventuali incongruenze contabili nei log.
- Tutti i valori testuali estratti dagli XML vengono sanitizzati prima del rendering HTML per prevenire attacchi **XSS**, mentre i percorsi relativi vengono normalizzati per evitare path traversal. Anche la descrizione testuale esterna in `descrizione.txt` supporta tag HTML di formattazione sicuri tramite allowlist controllata.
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

*made by Ancucchi*