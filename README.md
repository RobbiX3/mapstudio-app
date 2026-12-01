# Map Studio

Editor di mappe concettuali che gira nel browser: **nessun server, nessun account, nessuna rete**. I progetti restano sul tuo computer.
Si usa da solo, oppure **insieme a un agente AI** che scrive le mappe in una cartella condivisa (vedi sotto).

## Avvio

- Doppio clic su `index.html` (funziona anche da file), oppure
- `python -m http.server 8080` in questa cartella e apri `http://localhost:8080` (così puoi installarla come app dal browser: c'è un service worker per l'uso offline).
- Per avere **già dentro le tue mappe** in un solo file: `python ../scripts/bundle_studio.py mappa1.json mappa2.json -o studio.html --title "Titolo" [--details dettagli.json]`; l'app sola: `--empty`.
- Il pulsante **?** in alto apre la guida rapida.

## Lavorare con un agente (cartella di lavoro)

1. **Apri → Apri una cartella di lavoro…** e scegli una cartella (Chrome o Edge; l'app chiede il permesso una volta).
2. L'agente (Claude Code, Antigravity, qualunque strumento che modifica file) scrive le mappe in `maps/*.json` — vedi `../SKILL.md`.
3. L'app controlla la cartella ogni ~1,2 s: **le modifiche dell'agente compaiono in tempo reale**, i concetti nuovi lampeggiano. Ogni tua modifica viene salvata nei file dopo mezzo secondo.
4. Se cambiate lo stesso file insieme, si fondono **per concetto**; se avete cambiato lo *stesso* concetto vince il file su disco (e l'app te lo segnala). Un file scritto a metà viene ignorato finché non è valido.

```
cartella/
  mapstudio.json          titolo, ordine delle mappe, collegamenti tra mappe
  maps/01_nome.json       UNA mappa per file: {title, focus_question, root, orient, nodes:[{id,label,group,detail}], links:[{from,to,label}]}
  .studio/layout.json     posizioni e curvature degli archi (le scrive solo l'app)
  source/<doc>/           testo del PDF (lo crea workspace.py)
  AGENTS.md  CLAUDE.md    regole per l'agente
```

L'indicatore in alto (verde = sincronizzata) apre il menu: *Sincronizza ora*, *Copia le istruzioni per l'agente*, *Scollega*. Senza Chrome/Edge si lavora con **Apri/Salva** su file.

## Cosa fa

| Area | Funzioni |
|---|---|
| **Mappa a tutta pagina** | Trascini i concetti dove vuoi (Maiusc = selezione multipla, Alt o ramo = sposti anche i figli). Trascini la **pillola con la frase** per piegare l'arco; tasto destro → «Raddrizza». Doppio clic sullo sfondo crea un concetto; doppio clic su un concetto lo rinomina; dalla maniglia → colleghi due concetti; la maniglia + (o Tab) aggiunge un figlio. **La frase sull'arco è facoltativa.** |
| **Dettagli** | Clic su un concetto: pannello a destra con spiegazione e **editor** (grassetto, corsivo, titoletti, elenchi, citazioni, codice, `[[rimandi]]` con completamento, anteprima, editor grande a due colonne, Ctrl+B/I/K), gruppo/colore, frasi del concetto, dove compare nelle altre mappe. |
| **Collegamenti tra mappe** | Il programma confronta i concetti di tutte le mappe: *stesso concetto*, *approfondito in*, *collegato a*. I casi sicuri si creano da soli, gli altri sono **proposte** da confermare o ignorare. Un badge sul concetto apre l'altra mappa; la **Panoramica** mostra la rete delle mappe. |
| **Studio** | Vista *Frasi* (tutte le frasi complete) e *Ripasso* (fine della frase nascosta, clic per controllare, rimescola). Ricerca su concetti e dettagli (Ctrl+F). |
| **Strumenti** | Annulla/Ripeti (100 passi), riordino automatico animato, orientamento verticale/orizzontale, griglia, focus, mostra/nascondi le frasi, comprimi rami, minimappa (compare solo se serve), zoom, controlli di qualità della mappa, tema chiaro/scuro. |
| **File** | **Salva** (Ctrl+S; in Chrome/Edge sovrascrive il file scelto), **Apri** (anche trascinando file o intere cartelle sulla pagina; accetta progetti Map Studio, mappe `.json` della skill in cartelle/sottocartelle e cartelle di PDF da preparare per l'agente o trasformare in mappe segnaposto), salvataggio automatico nel browser, **Esporta**: SVG, PNG, Markdown, JSON, stampa. |

## Scorciatoie

`V` seleziona · `N` nuovo concetto · `C` collega · `H` o Spazio sposta la vista · `Tab` figlio · `Invio` fratello · `F2` rinomina · `Canc` elimina (concetto: i figli passano al superiore) · `Maiusc+Canc` elimina il ramo · `R` riordina · `O` orientamento · `L` frasi · `F` focus · `G` griglia · `0` adatta · `+`/`-` zoom · `Ctrl+Z/Y` annulla/ripeti · `Ctrl+S` salva · `Ctrl+O` apri · `Ctrl+F` cerca · `Ctrl+B` pannello mappe.

## Principi di progetto (per non incasinarlo)

- **Una sola fonte di verità**: o un file, o la cartella condivisa; niente stati nascosti nel browser (il salvataggio automatico è solo una rete di sicurezza).
- **Pochi concetti, pochi pulsanti**: le funzioni avanzate stanno nei menu, nel pannello a destra o sotto una scorciatoia; la mappa resta pulita.
- **L'app non interpreta**: non riscrive i file dell'agente (se il contenuto non cambia, non li tocca); le posizioni stanno in un file a parte.
- **Ogni funzione ha un test** (`e2e.mjs`, `ws_e2e.mjs`, `fuzz.mjs`); una modifica che rompe la mappa deve far fallire un test, non l'utente.

## Formato del file di progetto (`*.mapstudio.json`)

```json
{ "format": "atlas-mapstudio", "version": 1, "title": "…",
  "maps": [{ "id": "m…", "title": "…", "question": "…", "root": "n…", "orient": "v",
             "nodes": [{ "id": "n…", "label": "…", "group": "…", "detail": "testo", "x": 0, "y": 0 }],
             "links": [{ "id": "l…", "from": "n…", "to": "n…", "label": "frase", "off": { "dx": 0, "dy": 0 } }] }],
  "crossLinks": [{ "id": "x…", "a": { "m": "…", "n": "…" }, "b": { "m": "…", "n": "…" }, "kind": "same|deeper|related" }],
  "dismissed": [] }
```

Un file con `nodes` e `links` (la specifica della skill, anche un elenco di mappe) si apre direttamente: le posizioni si calcolano da sole.
Un progetto con `"autolink": true` (lo crea `pdf_to_maps.py build`) collega da solo le mappe all'apertura.

## Limiti dichiarati

- I collegamenti tra mappe si basano sul **testo delle etichette**: propongono, non capiscono; i meno sicuri vanno confermati a mano.
- «Salva» sovrascrive il file e la cartella condivisa funzionano solo in Chrome/Edge (File System Access API); altrove si scarica un nuovo file.
- Con la cartella condivisa, **Ctrl+Z annulla anche una modifica dell'agente** (e riscrive il file).
- Non è pensata per il tocco: funziona, ma trascinare archi e nodi è comodo con mouse o trackpad.
- Test: `node e2e.mjs`, `node ws_e2e.mjs`, `node fuzz.mjs [passi] [seme]` (Playwright da `web/node_modules`).
