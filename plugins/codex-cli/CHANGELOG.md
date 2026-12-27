# 1.0.3

- Rimosso il limite massimo per gli otto moduli DSH, mantenendo le versioni minime precedenti.
- Estesi i test del manifest a versioni future simulate, incluse le prerelease.
- Estesa la compatibilità degli otto moduli DSH alla serie 0.4.x dalla 0.4.0-rc.1, mantenendo la serie 0.3.x dalla 0.3.0-rc.1.
- Aggiunto un test del manifest con il controllo di compatibilità integrato in Harness.

# 1.0.1

- Rimosso il pulsante “Delega a Codex” accanto ai permessi di scrittura. Il comando `/codex` resta disponibile nelle chat Standard e PTC.

# 1.0.0

- Pannello nella pagina del plugin con selezione automatica o manuale della CLI, stato di accesso, versione e diagnostica.
- Catalogo aggiornabile dal pannello, livelli di ragionamento, nuovi modelli e voci nascoste consultabili separatamente.
- Controlli periodici meno frequenti e conservazione in memoria dell’ultimo catalogo valido.
- Compatibilità dichiarata per Harness 0.3.x dalla 0.3.0-rc.1, con verifiche dei servizi chat e delega.

# 0.3.0-rc.1-personal.1

- Supporto per DeepSeek Harness 0.3.0-rc.1. Il plugin mantiene i controlli di compatibilità e usa le librerie già distribuite con Harness.
- La CLI Codex viene cercata automaticamente quando il profilo non specifica `executablePath`.
- Modalità Codex, selettore modelli e ragionamento, delega e identificativi delle chat conservati.

# 0.2.2-rc.5-personal.4

- Il selettore della chat e il comando `/model` mostrano i modelli compatibili con la modalità corrente. Il selettore indica il provider accanto al modello scelto.
- Il pulsante **Delega a Codex** prepara `/codex` nel compositore. Scrivi l’incarico, aggiungi contesto e scegli i file con `@`, poi invia. Il risultato torna alla chat di partenza.

# 0.2.2-rc.5-personal.3

- Modello e ragionamento effettivi nel selettore di Harness.
- Preselezione dalla configurazione Codex per ogni nuova chat.
- Aggiornamento automatico del catalogo a intervalli di circa 30 secondi.
- Conversione delle scelte automatiche v2 e conservazione delle scelte esplicite.
- Diagnostica per modelli o livelli rimossi, con conservazione della chat.

# 0.2.2-rc.5-personal.2

- Modalità Codex per nuove conversazioni, registrata nel selettore di Harness.
- Conversazione persistente attraverso la CLI scelta in fase di installazione.
- Catalogo Codex e livelli di ragionamento nel selettore dei modelli.
- Streaming, interruzione e richieste di approvazione nella chat.
- Delega occasionale al subagente Codex ancora disponibile nelle altre modalità.

# 0.2.2-rc.5-personal.1

- Versione personale del subagente ufficiale.
- Percorso della CLI obbligatorio, senza runtime incluso o fallback.
