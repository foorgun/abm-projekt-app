# Urlaub und Krankheit ("Abwesenheit")

Seite `/abwesenheit` (Menüpunkt "Abwesenheit"), Migrationen `0012_abwesenheit.sql` und `0034_personal_urlaub.sql`
(Personalverwaltung, siehe unten).

## Welche Daten

| Daten | Tabelle | Inhalt |
|---|---|---|
| Urlaubsanspruch | `urlaubs_anspruch` | je Person und Jahr: Tage (Standard 30) und Übertrag aus dem Vorjahr |
| Urlaubsanträge | `abwesenheiten` (art `urlaub`) | Zeitraum, Werktage, Status (offen, genehmigt, abgelehnt, zurückgezogen), optionale Notiz, wer wann entschieden hat, optionale Begründung einer Ablehnung |
| Krankmeldungen | `abwesenheiten` (art `krank`) | erster und letzter Krankheitstag (das Ende darf offen sein), Meldestatus an die Lohnbuchhaltung (Datum, wer), sonst nichts |
| Überstundenabbau | `abwesenheiten` (art `ueberstunden`, 0034) | wie ein Urlaubsantrag, optional Stunden; zählt nicht gegen das Urlaubskonto |
| Arbeitszeitmodell | `arbeitszeit_modelle` (0034) | je Person ab einem Datum: Arbeitstage (z. B. Mo–Do, Di–Sa), Wochenstunden, Vertragsurlaub |
| Bestätigung | `urlaub_freigaben` (0034) | die Person bestätigt ihre Jahresübersicht; die Zahlen werden mitgespeichert |
| Protokoll | `personal_protokoll` (0034) | jede Änderung an den Tabellen oben, mit Person, Zeitpunkt, alt und neu |

**Krankmeldungen enthalten keine Diagnose und keinen Freitext.** Dafür gibt es kein Eingabefeld, die Schnittstelle
nimmt keinen Text an, und die Datenbank lehnt eine Krankmeldung mit Notiz ab (Constraint `abwesenheiten_krank_schlicht`).
Eine Krankschreibung (AU) wird weiterhin beim Büro eingereicht, nicht in der App.

Auch Urlaubsnotizen sind für Organisatorisches gedacht (z. B. "Vertretung abgesprochen"), nicht für Gesundheitliches.

## Wer sieht was

| Rolle | Eigene Zeilen | Zeilen anderer | Kalender | Anspruch, Modell, Nachtrag, Storno | Anträge entscheiden | Protokoll |
|---|---|---|---|---|---|---|
| Admin | ja | ja, auch Krankmeldungen | mit Grund (Urlaub, Überstundenabbau, krank) | ja, aber nie für sich selbst | ja, aber nie den eigenen | ja |
| Mitarbeiter | ja | nein | nur "abwesend", ohne Grund | nein | nein | nein |
| Freiberufler | kein Zugriff | nein | nein | nein | nein | nein |

**Wichtigste Regel (Wunsch von ABM, 12.12.2026): Niemand außer den Admins sieht, wie viele Urlaubstage andere haben.**
Mitarbeiter bekommen von der Datenbank nur ihre eigenen Zeilen (Anspruch, Einträge, Arbeitszeitmodell, Bestätigungen).
Den gemeinsamen Kalender sehen alle, aber nur als "wer ist wann abwesend", ohne Grund und ohne Tage. Da Urlaub,
Überstundenabbau und Krankheit dort gleich aussehen, lässt sich auch durch Zählen kein Urlaubsstand ableiten.

- Durchgesetzt wird das in der Datenbank (Zeilenregeln, Spaltenrechte, ein Trigger), nicht nur in der Oberfläche.
- **Vier-Augen-Prinzip:** Ein Admin kann den eigenen Urlaubsantrag nicht genehmigen oder ablehnen. Das muss ein anderer
  Admin tun. Mit nur einem Admin-Konto bleiben dessen Anträge offen.
- **Kalender für Mitarbeiter:** Die Funktion `kalender_abwesenheiten` liefert Nicht-Admins Name und Zeitraum, aber nie die
  Art. Eine Krankmeldung ohne Ende erscheint dort bis heute, damit das fehlende Ende nicht verrät, dass jemand krank ist.
  Enthalten sind nur genehmigter Urlaub und Krankmeldungen; offene, abgelehnte und zurückgezogene Anträge nicht.
- Im eigenen Kalender sieht jede Person den Grund ihrer eigenen Abwesenheit (aus den eigenen Zeilen).
- Status, Werktage und die Entscheidung setzt nie der Browser: dafür gibt es kein Schreibrecht. Die Werktage rechnet die
  Datenbank (Montag bis Freitag ohne Feiertage in Baden-Württemberg; der 24.12. und der 31.12. sind Werktage).
- Gelöscht wird nichts: ein Antrag wird zurückgezogen oder abgelehnt, die Zeile bleibt.

## Hinweise zum Datenschutz

- Krankmeldungen sind auch ohne Diagnose Gesundheitsdaten im Sinn von Art. 9 DSGVO (die Tatsache "krank von … bis …").
  Deshalb sehen sie nur die betroffene Person und die Admins, und der Kalender zeigt anderen nur "abwesend".
- Die Daten liegen in der Supabase-Datenbank (Frankfurt). Für den Echtbetrieb gilt dieselbe Voraussetzung wie für die
  übrigen Personendaten: Auftragsverarbeitungsvertrag mit Supabase (siehe `docs/offene-fragen.md`).
- Die Sicherung (`npm run export:backup`) enthält alle diese Tabellen. Wer die Sicherung aufbewahrt, bewahrt damit auch
  Krankmeldungen auf.
- **Löschfrist (offen):** Vorschlag: Abwesenheitsdaten drei Jahre nach Ende des Kalenderjahres löschen (Verjährung von
  Urlaubsansprüchen). Das ist noch nicht entschieden und nicht eingebaut; es gibt derzeit kein automatisches Löschen.
  Siehe `docs/offene-fragen.md`.
- Bei nur rund zehn Personen lässt sich aus "abwesend" und dem Büroalltag oft trotzdem auf den Grund schließen. Das
  kann die App nicht verhindern; sie zeigt den Grund nur nicht an.

## Einrichten

1. Migration 0012 anwenden: `npm run db:bundle -- --ab 0012`, Datei im SQL-Editor ausführen.
2. `npm run konten:anlegen`: legt für alle Konten mit Rolle Admin oder Mitarbeiter den Anspruch des laufenden Jahres an
   (30 Tage). Vorhandene Einträge bleiben, wie sie sind.
3. Optional `npm run seed:demo`: lädt erfundene Anträge in allen Stati und eine Krankmeldung. Sie hängen an den
   vorhandenen Konten (Admins zuerst) und tragen `is_demo`; `npm run seed:demo -- --loeschen` entfernt sie wieder.
   Achtung: Solange sie geladen sind, zählen sie im Urlaubsstand dieser Konten mit.
4. `npm run check:roles` prüft die Rechte. Dabei entstehen Testanträge für den 2. und 3. März 2099, die am Ende
   zurückgezogen bzw. abgelehnt sind. Sie bleiben als Zeilen stehen (gelöscht wird nie), zählen aber in keinem Jahr.

## Personalverwaltung (Migration 0034, 12.12.2026)

Grundlage sind die Vorgaben aus der Übergabe "Urlaub und Krankheit 2026" (Stand 11.12.2026, nicht im Repo).

- **Arbeitszeitmodell mit Gültigkeitsdatum.** Ohne Modell gilt Montag bis Freitag und 30 Tage. Ändert ein Admin ein
  Modell, rechnet die Datenbank die Tage aller betroffenen Einträge ab dem Gültigkeitsdatum neu (und protokolliert es).
- **Urlaubstage nach Arbeitstagen.** Gezählt werden nur die Arbeitstage der Person; arbeitsfreie Tage und Feiertage in
  Baden-Württemberg nicht. Beispiel: eine ganze Woche kostet bei einer 4-Tage-Woche 4 Tage, bei Di–Sa zählt der Samstag.
- **Anspruch:** Vertragsurlaub × Arbeitstage / 5 (30 bei 4 Tagen → 24), bei einem Wechsel im Jahr anteilig. Die App zeigt
  das als Vorschlag; gebucht wird, was ein Admin im Konto einträgt.
- **24.12. und 31.12. zählen 0,5 Tage**, wenn sie Arbeitstage sind (Konstante `HALBE_TAGE` und Datenbankfunktion
  `urlaubstag_wert`, beide gleich ändern). Halbe Urlaubstage gibt es für einzelne Tage. Bestehende Anträge wurden mit
  der Migration nach dieser Regel neu gerechnet.
- **Übertrag getrennt.** Der Resturlaub aus dem Vorjahr steht im Konto für sich und wird zuerst verbraucht; die Übersicht
  zeigt, wie viel davon schon verplant ist (z. B. Januarurlaub aus dem Rest). Eine Notiz im Konto dokumentiert die
  Übertragung und ist für die Person sichtbar. Ein Verfallsdatum (z. B. 31.03.) ist nicht eingebaut.
- **Getrennt angezeigt:** genommen (genehmigt, bis heute, plus Übernahme), geplant (genehmigt, nach heute), beantragt
  (offen) und Saldo (Anspruch + Übertrag − genommen − geplant). Ein negativer Saldo bleibt stehen und wird nicht
  automatisch vom nächsten Jahr abgezogen.
- **Überstundenabbau** ist eine eigene Art mit Genehmigung wie Urlaub, in Tagen und optional Stunden. Er zählt nicht gegen
  das Urlaubskonto.
- **Krankmeldungen:** Datum und Meldestatus an die Lohnbuchhaltung. Den Meldestatus setzt nur ein Admin
  (Reiter "Genehmigen", Liste der noch nicht gemeldeten). Krankheitstage zählen ganze Arbeitstage.
- **Korrekturen:** Ein Admin trägt für andere nach (sofort genehmigt, "nachgetragen von …") und storniert genehmigte
  Einträge mit Grund. Stornierte Einträge bleiben sichtbar und zählen nicht mehr. Für sich selbst kann ein Admin weder
  nachtragen noch stornieren (Vier-Augen-Prinzip).
- **Bestätigung durch die Person:** "Übersicht bestätigen" speichert die Zahlen mit Zeitpunkt. Ändert sich danach etwas,
  sehen Person und Admins "geändert".
- **Datenübernahme:** Tage aus der bisherigen Liste ohne Einzeldaten trägt ein Admin im Konto unter "Urlaub aus
  bisheriger Liste" und "Krankheitstage aus bisheriger Liste" ein. Was danach einzeln nachgetragen wird, muss dort
  abgezogen werden, sonst zählt es doppelt.
- **Export:** Reiter "Team" › "Export (CSV)", eine Zeile je Person (Excel, Semikolon). Enthält Krankheitstage: nur an
  Berechtigte weitergeben.
- **Protokoll:** Jede Änderung landet per Trigger in `personal_protokoll` (nur Admins lesen, niemand schreibt oder löscht
  von Hand). `aufraeumen:pruefdaten` entfernt mit den Testanträgen auch deren Protokolleinträge.
- **Ohne Urlaubskonto (Migration 0035):** Konten ohne Anstellung (z. B. ein externer Admin) nimmt ein Admin unter
  Team › Person › "Kein Urlaubskonto führen" heraus (`user_roles.urlaubskonto = false`). Sie fehlen dann in
  Jahresübersicht, Kalender und Export und haben keinen Reiter "Mein Urlaub"; Genehmigen und alle anderen Rechte
  bleiben. Wiederaufnahme unter der Jahresübersicht. Beides steht im Personalprotokoll (Bereich "konto").

## Termine diese Woche (Dashboard)

Die Karte zeigt erfundene Demo-Termine (`src/demo/termine.ts`), relativ zur laufenden Woche. Es gibt keinen
Netzwerkaufruf und keine Zugangsdaten. Die Schnittstelle `TermineQuelle` (`src/lib/termine.ts`) ist der Punkt, an dem
später Outlook über Microsoft Graph angeschlossen wird: serverseitig über eine Edge Function, nie mit einem Schlüssel
im Frontend.
