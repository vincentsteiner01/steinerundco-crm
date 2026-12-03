# Supabase-Attrappe

Ein einzelnes Node-Skript ohne Abhängigkeiten, das Supabase so weit nachstellt, dass die Oberfläche des CRM ohne echte
Anmeldung und ohne echte Daten läuft. Gedacht zum Ansehen und Durchklicken (auch kopflos mit Playwright) – nicht als Test der
Datenbank: Rechte (RLS), Realtime und der Mail-Motor fehlen.

## Starten

```sh
# 1. Attrappe (lauscht nur auf 127.0.0.1, Standard-Port 54399)
node tools/attrappe/server.mjs
ATTRAPPE_PORT=54471 node tools/attrappe/server.mjs     # anderer Port (nicht PORT – den setzt die Vorschau für Vite)
ATTRAPPE_LOG=1 node tools/attrappe/server.mjs          # jede Anfrage auf die Konsole

# 2. Oberfläche dagegen starten (zweites Terminal)
VITE_SUPABASE_URL=http://127.0.0.1:54399 node node_modules/vite/bin/vite.js --port 8772 --strictPort --host 127.0.0.1
```

Der Client liest `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` (`src/data/env.ts`). Den Key prüft die Attrappe nicht – der Wert
aus `.env.development` darf stehen bleiben, jeder andere mit mindestens 20 Zeichen geht auch.

Anmelden: Person wählen, **beliebiger Passcode mit mindestens 10 Zeichen**. Die Kachel „Vincent“ meldet die erste Person an,
„Mike“ die zweite (der Teil der Adresse vor dem @ entscheidet; unbekannte Adressen landen bei der ersten Person).

| Person  | ID                                     | Adresse                 |
| ------- | -------------------------------------- | ----------------------- |
| Vincent | `11111111-1111-4111-8111-111111111111` | `vincent@beispiel.test` |
| Mike    | `22222222-2222-4222-8222-222222222222` | `mike@beispiel.test`    |

Alles liegt im Speicher des Prozesses. Ein Neustart stellt den Anfangsstand wieder her; die Daten entstehen relativ zum
heutigen Tag (Europe/Berlin) und ohne Zufall – derselbe Tag liefert dieselben Zahlen.

## Was nachgestellt ist

- **Auth** (`/auth/v1`): Passwort-Anmeldung, Token-Erneuerung, `user` (lesen und ändern), Abmelden. Das Token hat die Form
  eines JWT (`sub`, `exp`, `role`), die Signatur ist ein fester Text.
- **PostgREST** (`/rest/v1/<tabelle>`, Schemas `crm` und `public` über `Accept-Profile`/`Content-Profile`): `select` mit
  eingebetteten Bezügen (auch `!inner`), Filter `eq neq gt gte lt lte in is like ilike cs cd ov fts`, `not.`, `or=(…)` und
  `and=(…)`, Filter auf Bezügen, `order` (mit `nullsfirst`/`nullslast`), Seiten über `offset`/`limit` oder den Range-Header
  mit `Content-Range` (`Prefer: count=exact`), `Prefer: return=representation`, `.single()` (406/PGRST116 bei 0 oder
  mehreren Zeilen), POST, PATCH, DELETE und Upsert (`resolution=merge-duplicates`, `on_conflict`).
- **Trigger der Datenbank**, soweit die Oberfläche sie braucht: `leads` (voller Name, normalisierter LinkedIn-Link; Wechsel
  der Liste setzt `board_seit`, `board_liste = null` leert `board_seit`, `board_followup_am` und
  `board_angeschrieben_am`, „Verloren“ leert das Follow-up, „Wiedervorlage“ setzt es auf heute + 3 Monate – am
  Wochenende oder Feiertag der nächste Werktag, außer der Aufruf gibt selbst einen Tag mit oder es steht schon ein späterer
  da; `board_angeschrieben_am` ist auf dem Board nie leer – ohne Angabe heute, nach „Rückgängig“ wieder der alte Tag),
  `templates` (Platzhalter), `feedback` (`antwort_at`, `notiz_at`), Kaskaden beim Löschen von Zielen und Key Results.
- **Funktionen** (`/rest/v1/rpc/…`): `board_karte_anlegen` (mit `p_followup` und `p_angeschrieben`; die deutschen
  Fehlertexte kommen als HTTP 400, `code: P0001` – auch „Der Tag des Anschreibens liegt in der Zukunft“),
  `set_counter`, `okr_zaehlen`, `okr_monat_uebernehmen`, `ping`, `export_backup` und in einfacher Form die des
  E-Mail-Bereichs (`mail_kampagne_speichern`, `mail_kampagne_status`, `mail_kampagne_pruefen`,
  `mail_empfaenger_hinzufuegen`, `mail_postfach_speichern` …).
- **Sichten**: `crm.members`, `v_kpi_tage` (ein gespeicherter Tageszähler ersetzt den erzeugten Wert; Karten, die in
  dieser Sitzung angelegt oder verschoben werden, zählen dazu – „Angeschrieben“ am Tag `board_angeschrieben_am`, und
  wird der Tag geändert, wandert die Zahl mit; „Wiedervorlage“ zählt nicht), `v_mail_postfaecher`, `v_mail_kampagnen`;
  die übrigen Sichten sind leer.
- **Storage** (`/storage/v1/object/…`): Hochladen wird angenommen und verworfen; jede signierte Adresse liefert ein
  durchsichtiges 1×1-PNG.
- **Edge Functions**: `mail-motor/test` und `mail-motor/testmail` antworten mit „klappt“.

## Was erfunden ist

Alles. Namen, Firmen, Orte und Adressen sind ausgedacht (`Max Demo`, `Muster Solar GmbH`, `…@beispiel.test`) – keine Zeile
stammt aus der echten Datenbank. `python3 -I tools/pruefe-personendaten.py` muss ohne Treffer durchlaufen.

- zwei Mitglieder mit Profil, Einstellungen (`settings`, darunter die Hamburger Feiertage dieses und des nächsten Jahres)
- 34 Karten in den fünf Listen des Boards (Angeschrieben 14 · Gespräch vereinbart 7 · Im Geschäft 4 · Wiedervorlage 4 ·
  Verloren 5), verteilt auf beide Personen, einige mit Follow-up (überfällig, heute, morgen, in 3 Tagen, in 1 Woche; in
  „Wiedervorlage“ in zwei bis drei Monaten), jede mit „Angeschrieben am“ (der Tag, an dem sie in ihre Liste kam), dazu
  vier Leads ohne Karte
- Leitfäden: drei sichtbare, ein archivierter, zwei E-Mail-Vorlagen
- KPIs: Tageszeilen der letzten 75 Tage je Person (werktags volle Zahlen, am Wochenende und an Feiertagen fast nichts,
  E-Mails nur in den letzten 10 Tagen) und je ein alter Monatszähler am Ersten des Vor-Vormonats
- Ziele: ein Jahres- und ein Quartalsziel ab dem laufenden Monat, die Monatsziele „Sales“ und „Selbstdarstellung“ mit
  Key Results, ein paar Einträgen und vier To-dos; der Folgemonat hat keine Monatsziele
- Feedback: zwei Meldungen, eine mit Antwort
- E-Mail: eine Versand-Domain und zwei Postfächer (Versand, Prüf-Postfach); keine Kampagnen, keine Mails

## Was fehlt

- **Realtime**: Es gibt keinen WebSocket. Die App schreibt den Verbindungsfehler in ihre Konsole und läuft ohne
  Live-Abgleich weiter.
- **Rechte**: keine RLS, keine Prüfung von Key oder Token. Ohne Token gilt die erste Person als angemeldet.
- **Altes CRM**: Sequenzen, Aufgaben, Anrufe, Termine, Aktivitäten und die Heute-Queue sind leere Tabellen; ihre Funktionen
  (`complete_step`, `log_call` …) antworten mit einer deutschen Fehlermeldung.
- **E-Mail**: Es wird nichts versendet oder abgerufen; Platzierungstests und Antworten bleiben leer.
- Sortierung nach Aufzählungstypen folgt dem Alphabet, nicht der Reihenfolge in der Datenbank.

## Lücken finden

Was die Attrappe nicht kennt, schreibt sie mit Methode und Pfad auf ihre Konsole (`[attrappe] UNBEKANNT GET /…`): unbekannte
Pfade und Funktionen beantwortet sie mit 404, unbekannte Tabellen mit einer leeren Liste.
