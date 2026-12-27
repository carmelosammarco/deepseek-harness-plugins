# Codex CLI personale per DeepSeek Harness

Usa la tua installazione di Codex in due modi. Seleziona **Codex** all’inizio di una nuova chat per lavorare con Codex per tutta la conversazione. Nelle altre modalità puoi continuare a chiedere al subagente Codex di svolgere un singolo incarico.

In **Plugin → Codex CLI personale**, scegli la CLI e premi **Aggiorna modelli**. La modalità automatica usa la versione più recente che risponde con un catalogo valido, privilegiando ChatGPT Desktop a parità di versione. Il controllo si ripete ogni cinque minuti e alla riapertura del selettore se la lettura ha più di 30 secondi. Il plugin rileva gli aggiornamenti installati sul computer. Le voci nascoste sono consultabili nel pannello.

## Installa da Harness

1. Scarica il file `carmelosammarco-dsh-subagent-codex-cli-1.0.3.tgz` e lascialo compresso.
2. In **Plugin**, disinstalla la versione precedente se risulta ancora installata.
3. Scegli **Aggiungi plugin** e incolla il percorso assoluto del file `.tgz`. Su Mac puoi copiarlo in Finder selezionando il file e premendo **⌥⌘C**.
4. Conferma l’installazione e, se Harness lo chiede, l’abilitazione o il riavvio.
5. Crea una nuova chat e scegli **Codex** dal menu delle modalità.

Il plugin accetta la serie **0.3.x dalla 0.3.0-rc.1** e tutte le versioni **dalla 0.4.0-rc.1 in poi**, senza limite massimo per DSH. Il controllo di Harness include anche le prerelease future. Il solo cambio di versione non richiede un nuovo pacchetto. Se Harness modifica i servizi o i moduli usati dal plugin, può essere necessario un aggiornamento. I test sulle versioni future verificano solo il manifest. La diagnostica legge la versione del modulo LLM di Harness.

Su macOS il plugin cerca la CLI di ChatGPT Desktop, quella in `~/.local/bin`, le installazioni Homebrew e il percorso configurato nel profilo. Se mancano le installazioni standard e il percorso configurato cerca nel PATH. Un percorso personalizzato esistente viene mantenuto alla prima apertura. Puoi passare alla selezione automatica dal pannello. La scelta vale per i prossimi turni e per la delega. Una scelta manuale resta vincolata al percorso selezionato.

Se il plugin non trova la CLI o se vuoi scegliere un’installazione specifica, apri il Terminale ed esegui `command -v codex` su macOS o Linux, oppure `(Get-Command codex.exe).Source` in PowerShell. Usa il file trovato come `executablePath` nella configurazione del componente `subagent-codex`. Puoi verificare la sessione della CLI con `codex login status`.

## Usa la modalità Codex

1. Apri una **nuova chat** nel progetto scelto. Apri il menu delle modalità, dove normalmente vedi Standard o PTC, e scegli **Codex**.
2. Nel menu **Modello e ragionamento** trovi il gruppo **Codex CLI**. Una nuova chat parte dal modello configurato nella CLI, mostrato con il suo nome. Seleziona un altro modello del gruppo per cambiarlo solo in quella chat.
3. Il pannello del ragionamento mostra i livelli del modello selezionato. La nuova chat parte dal livello configurato nella CLI, quando supportato, o dal livello predefinito dichiarato dal modello. Le modifiche valgono dal turno successivo e restano nella singola chat.
4. Invia un messaggio di testo. Le risposte arrivano nella chat e puoi fermare il turno con il normale pulsante di Harness. Puoi riaprire la stessa chat per continuare nello stesso progetto.
5. Per una verifica rapida, scrivi «Ricorda il codice ZAFFIRO-815 e rispondi solo OK». Poi chiedi «Quale codice ti ho chiesto di ricordare?».

Per delegare un incarico da una chat Standard o PTC, digita `/codex` seguito dall’incarico. Per esempio, scrivi `/codex Rivedi @src/index.ts e dimmi se la gestione degli errori è chiara`. Digita `@` per scegliere i file dal menu di Harness, oppure aggiungi i dettagli che vuoi passare dopo il comando. Codex riceve l’incarico e i riferimenti che hai scelto. Harness riporta il risultato nella chat principale. Puoi ancora chiedere al modello principale di usare il subagente come prima.

Se la lettura fallisce, il pannello conserva l’ultimo catalogo valido in memoria e segnala il problema. Gli identificativi dei modelli e le preferenze del pannello sono salvati in `codex-cli-personale` nei dati di Harness. I modelli aggiunti compaiono nel menu, quelli rimossi scompaiono. Una scelta salvata che diventa indisponibile richiede una nuova selezione. La conversazione resta disponibile. Le chat create con la v2 convertono la vecchia scelta automatica all’apertura e conservano le eventuali scelte esplicite.

Il selettore e `/model` mostrano il gruppo **Codex CLI** in modalità Codex e i provider di Harness nelle altre modalità. Il controllo della chat mostra il nome del provider accanto al modello scelto. Un modello può apparire nel catalogo della CLI e risultare indisponibile per l’account durante una richiesta.

## Permessi e cronologia

Codex può chiedere in chat l’approvazione per un comando specifico o per scrivere in un percorso. La decisione vale per quella richiesta. La modalità segue la scelta di sola lettura o scrittura nell’area di lavoro e non concede accesso completo al filesystem. Richieste di permessi generici o domande interattive di strumenti esterni non ricevono autorizzazione. Gli allegati non sono supportati in questa versione.

La CLI salva la propria conversazione. Harness conserva la chat e il plugin salva il collegamento tra le due nella cartella `codex-cli-personale/threads` dei dati di Harness. Per continuare dopo un riavvio, riapri la stessa chat nello stesso progetto e lascia disponibili i dati di Codex e Harness.

## Installazione con il comando dsh

Se usi Harness tramite il Terminale, chiudi l’istanza del profilo. Sostituisci `web` con il nome del tuo profilo e il percorso di esempio con quello reale.

```sh
dsh plugin --profile web add "/percorso/carmelosammarco-dsh-subagent-codex-cli-1.0.3.tgz" --ignore-scripts
```

Per l’app Desktop su Mac usa il comando dsh incluso nell’app e il profilo `desktop`.

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add "/percorso/carmelosammarco-dsh-subagent-codex-cli-1.0.3.tgz" --ignore-scripts
```

Se devi specificare un eseguibile, configura il componente dal pannello Plugin oppure aggiorna la relativa voce in `cordis.patch.yml` del profilo.

```yaml
- id: subagent-codex
  name: '@carmelosammarco/dsh-subagent-codex-cli'
  config:
    executablePath: '/percorso/reale/codex'
```

## Sorgenti

`src/` contiene i sorgenti. `lib/` contiene il codice già compilato. Per ricompilare, installa le dipendenze di sviluppo con `npm install --ignore-scripts`, poi esegui `npm run build` e `npm test`. Su macOS con Harness 0.4.0-rc.1, esegui `npm run test:compatibility` per controllare il manifest con Harness e `DSH_HOME="$(mktemp -d)" npm run test:chat-controls` per il collaudo con CLI simulata. Per produrre l’archivio installabile esegui `npm pack --ignore-scripts`.

Basato sul plugin ufficiale DeepSeek Codex subagent, versione `0.2.2-rc.5`. La licenza MIT originale è in `LICENSE`.
