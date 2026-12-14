# Entscheidungen

Wo `BUILD.md` offen oder widersprüchlich ist, steht hier die gewählte (einfachste vernünftige) Lösung.
Neueste Einträge unten.

## Schritt 0 – Setup

- **Fehlende Module aus `reuse/`:** `alerts.ts` importiert `./steps` und `./types`, die nicht mitgeliefert wurden.
  Beide sind in `src/lib/` neu geschrieben, passend zu den Tests in `alerts.test.ts`.
- **Schrittliste:** Die fünf Excel-Schritte stehen als `CORE_STEPS` in `src/lib/steps.ts` (gleich wie Migration 0001),
  weil die Warnregeln sie per Key referenzieren. Alle Anzeigen (Stepper, Pipeline, Fortschritt) lesen die Liste aus
  `step_definitions` über das Repo, nicht aus dem Code.
- **Logo:** `docs/abm-logo.png` wurde auf den Schriftzug zugeschnitten (`src/assets/abm-logo.png`). Der schwarze
  Hintergrund wird in der Seitenleiste per `mix-blend-mode: screen` unsichtbar, eine zweite Logodatei ist nicht nötig.
- **Screenshots:** `scripts/screenshots.mjs` nutzt `playwright-core` mit dem installierten Google Chrome
  (kein Browser-Download, kein CDN). Ausgabe in `screenshots/` (nicht im Repo).
- **`tools/test-db.sh`:** sucht Postgres zusätzlich unter `/usr/local/opt/postgresql*/bin` (Homebrew auf Intel-Macs).
- **CI:** `.github/workflows/ci.yml` mit drei Jobs (Web, Importer, Datenbank). Ohne GitHub-Remote noch nicht gelaufen.
- **`reuse/`** bleibt bis Schritt 8 liegen (siehe PROMPT.md), die Arbeitskopien liegen in `supabase/`, `tools/`, `src/lib/`.

## Schritt 1 – Design-System und Shell

- **Diagrammfarbe:** `--chart-1` ist `#25a294`, eine Stufe dunkler als `--accent` (`#2bb3a3`). Der Akzent lag knapp außerhalb
  des Helligkeitsbands für Diagrammflächen auf `--surface`. Zweite Serie (gestapelt, nur Agent-Diagramm) `--chart-2` `#8b7cf6`,
  geprüft auf Farbfehlsichtigkeit (ΔE 16) und Kontrast ≥ 3:1. Statusfarben (ok/warn/danger/info) werden nie als Serienfarbe genutzt.
- **Keine Verläufe:** Skeleton pulsiert über Deckkraft statt mit Schimmer-Verlauf, Select-Pfeil ist ein Icon.
- **Zusätzliche Tokens:** `--surface-3`, `--border-strong`, `--text-2`, `--faint`, `--focus`, `--overlay`, Radien, Abstände, Schriftgrößen.
  Hex-Werte stehen nur in `tokens.css`.
- **Tabs:** zwei Varianten derselben Komponente, `line` (Seitenbereiche) und `segmented` (Filter wie Heute/Woche).
- **Einklappen:** ab 1024 px klappt « die Seitenleiste auf Icons ein (gespeichert in `localStorage`, nur Komfort).
  Darunter ist sie ein Drawer über das Menü-Icon, Escape oder Klick daneben schließt ihn.
- **Benutzer im Demo-Modus:** "Mehmet Cetin", Standardrolle Admin (Vorgabe ABM, ersetzt das frühere "Jana Roth").
  Rolle über das Benutzermenü umschaltbar (Admin/Mitarbeiter/Freiberufler), damit die Freiberufler-Sicht vorführbar ist.
  Echter Schutz bleibt RLS (Schritt 8). Begrüßung nimmt den Vornamen aus dem Benutzer.
- **Kein Dark-Mode-Schalter** wie im Referenzbild: Dark ist fest, Light ist nur vorbereitet.
- **Diagramme:** eigene SVG-Komponenten (Säulen, gestapelt, horizontal, Linie), keine Diagrammbibliothek.
  Jede hat Tooltip und eine aufklappbare Tabellenansicht für Barrierefreiheit.
- **Dashboard in Schritt 1** zeigt den Ladezustand (Skeleton) in der Zielstruktur. Die vollständige Komposition mit Beispielwerten
  steht unter `#/styleguide`.

## Design-Korrekturen nach Rückmeldung zu Schritt 1

- Gruppentitel und KPI-Nebenzeilen heller (`--muted` bzw. `--text-2`, 12 px). `--faint` auf `#7a8394` angehoben (≥ 4,5:1 auf allen Flächen).
- Aktiver Menüpunkt: Teal-Balken links plus `--accent-soft` als Hintergrund.
- KPI-Kacheln: gleiche Höhe (Raster `auto 1fr auto`), Beschriftung einzeilig, kurze Labels ("Offene Rechnungen", "Zur Prüfung"), Wert 32 px (neues Token `--fs-32`; mobil 28 px).
- Säulendiagramm: Säulen max. 16 px, gedämpft in `--chart-1-muted` (`#33706b`, 3:1 gegen `--surface`), nur die hervorgehobene Periode
  (aktueller Monat) in `--chart-1` und mit fetter Achsenbeschriftung. Gitterlinien `--chart-grid` deutlicher, Achsenwerte 12 px in `--muted`.
- Karten: `--surface` `#161b23` (vorher `#14181f`), Rand `--border` `#29303c` (vorher `#242a35`). Diagrammfarben auf der neuen Fläche erneut geprüft.
- Begrüßung: bis 11 Uhr "Guten Morgen", 11 bis 17 Uhr "Guten Tag", ab 17 Uhr "Guten Abend" (Test in `src/lib/greeting.test.ts`).

## Schritt 2 – Datenschicht

- **Ordnervorlage aus einer Quelle:** `docs/ordnerstruktur.md` wird geparst (`src/lib/folders.ts`, 127 Ordner).
  Die App nutzt den Parser direkt, Migration 0002 enthält dieselben Zeilen, erzeugt mit `npm run gen:folders`.
  Ein Test schlägt fehl, wenn beides auseinanderläuft. Schlüsselwörter je Ordner stehen in `src/data/folderHints.ts`.
- **Pfade:** Trenner `/`, Datumsplatzhalter (alle Schreibweisen, auch "… am" ohne Datum) normalisiert zu `{datum}`.
  Beim Ablegen wird `{datum}` durch `TT.MM.JJJJ` ersetzt. `<Firma>`, `<Betreff>`, `<Nr>` bleiben als Text (nur von Hand befüllt).
- **"Phase"** = letzter erledigter Schritt in Reihenfolge, ohne Schritt "Eingang" (`src/lib/projects.ts`).
- **Reihenfolge der vorgeschlagenen Phasen** (sort_order, Excel-Schritte unverändert 10–50): Vermesser beauftragt 32,
  Entwurf freigegeben 34, Vorabzug versendet 36, Baufreigabe 60, Bauanlaufgespräch 70, Hausanschlüsse beantragt 80,
  Hausaufstellung 90. Admins können die Liste ändern (neue Policy `steps_def_admin`).
- **Zusätzliche Tabellen/Spalten**, die BUILD.md nicht ausdrücklich nennt, aber die Seiten brauchen:
  `projects.hausbau_nr` (Zuordnung von Mails), `project_parties` (Beteiligte laut Liste.docx; Firmen, daher für zugewiesene
  Freiberufler lesbar), `activities` (unveränderliches Protokoll), `agent_settings` (eine Zeile mit den Schwellen, nur Admin ändert),
  `agent_feedback` (Lernbeispiele), `inbox_attachments.corrected` (für die Trefferquote), `documents.mime`.
- **Aufgaben-Zuweisung** zeigt auf `team_members`, nicht auf Benutzerkonten (so funktionieren auch Personen ohne Login).
- **Schutz in der Datenbank:** `secret_ref` darf keine Passwörter enthalten, `body_excerpt` max. 2000 Zeichen,
  `message_id` eindeutig, Regeln nur auf Vorlagenordner, Ordnerpfade ohne `..`, Aufgaben-`source_key` eindeutig.
- **Demo-Daten** (`src/data/demoData.ts`): 44 erfundene Projekte, deterministisch per Seed und **relativ zu heute** erzeugt,
  damit Warnungen an jedem Tag gleich aussehen (der 10.000-€-Fall ist immer 42 Tage überfällig). Firmennamen
  (Bien-Zenker, Living Haus, Schwabenhaus) wie in `reuse/supabase/seed.sql`. Alle Mailadressen auf `example`-Domains.
- **demoRepo bildet RLS nach:** Freiberufler sehen im Demo-Modus nur Projekte von Planer "S. Kohler", keine Rechnungen,
  keine Bauherren-Kontakte, keine Aufgaben, keinen Agenten. Änderungen ohne Berechtigung werfen `PermissionError`.
  Navigationseinträge Rechnungen, Aufgaben und Agent sind für Freiberufler ausgeblendet.
- **Demo-Daten leben im Speicher:** Neuladen der Seite setzt alles zurück (bewusst, für Vorführungen).
- **supabaseRepo** ist bis Schritt 8 ein Platzhalter, der mit klarer Meldung fehlschlägt, statt still Demo-Daten zu zeigen.
- **Lokales Postgres:** Homebrew konnte `postgresql@16` auf diesem Mac nicht installieren (Intel-Homebrew unter Rosetta auf
  Apple Silicon, Command Line Tools zu alt; Update bräuchte `sudo`). Die Datenbanktests liefen stattdessen gegen
  Postgres 16.14 aus dem npm-Paket `@embedded-postgres/darwin-arm64` mit einem kleinen psql-Ersatz, beides nur temporär
  außerhalb des Repos. In der CI läuft das echte `psql`. `tools/test-db.sh` ist unverändert nutzbar (`PG_BIN=…`).

## Schritt 3 – Dashboard

- **Reihenfolge:** KPI-Kacheln, dann "Handlungsbedarf" in voller Breite (wichtigste Karte, daher vor den Diagrammen),
  dann die zwei Diagramme, dann "Letzte Aktivitäten". Handlungsbedarf zeigt 6 Warnungen, der Rest per "Alle anzeigen".
- **Direktaktion:** Rechnungswarnungen haben "Als versendet markieren" (setzt Versanddatum heute). Alle Zeilen führen zum Projekt.
- **Kein Trend-Badge bei "Aktive Projekte":** Ein Monatsvergleich am Monatsanfang ist irreführend (z. B. −12 am 9. Oktober).
  Stattdessen Fußzeile "x neu im Oktober, y im Vormonat".
- **"Neue Projekte pro Monat"** zählt nach Eingangsmonat inklusive Storno (es war ein Eingang). Aktueller Monat hervorgehoben.
- **"Projekte nach Phase"** nur aktive Projekte, Phasen ohne Projekt entfallen.
- **Freiberufler** sehen nur "Aktive Projekte" und "Warnungen" als Kacheln, keine Aktivitäten (RLS: nur Mitarbeiter).
- **Glocke:** aufklappbar mit den fünf dringendsten Warnungen und Link zum Dashboard.
- **Rückmeldungen** nach Aktionen als kurzer Hinweis unten (Toast, per aria-live vorgelesen); Fehler wie "Keine Berechtigung" ebenso.
- **Demo-Daten:** Zufallsprojekte werden jetzt vorwärts erzeugt (Eingang gleichmäßig über 12 Monate, Schritte bis heute),
  dadurch realistische Monatsverteilung und keine ungeplanten Warnungen. Die gesetzten Fälle bleiben unverändert.

## Rückmeldung zu Schritt 3

- Demo-Namen "Beispiel", "Muster", "Probst", "Storno-Beispiel" ersetzt durch Reinhardt (der 10.000-€-Fall), Engelhardt, Scholz, Fuchs
  (in `demoData.ts` und `supabase/seed.sql`).
- KPI-Kacheln: Der Link deckt per `::after` die ganze Kachel ab, der Info-Button liegt darüber. So steckt kein Button in einem Link
  (gültiges HTML, sauber per Tastatur).
- Sidebar-Badges haben Titel und Screenreader-Text ("heute fällig und überfällig", "offene Prüfungen").
- Seitenleiste im echten Browserfenster geprüft (1280×860, 1440×1000, 1280×600): bleibt beim Scrollen bei top 0, volle Fensterhöhe.
- Werte über den Säulen in "Neue Projekte pro Monat" (`showValues`).

## Schritt 4 – Projekte und Pipeline

- **Tabs sind Routen** (`/projekte`, `/projekte/aktiv`, `/projekte/abgeschlossen`), Wechsel ohne Neuladen. **Filter stehen in der URL**
  (`?q=…&firma=…&architekt=…&phase=…&sort=…&gruppe=monat&storno=1`) und bleiben beim Tabwechsel erhalten; Links sind teilbar.
- **Spalten zusammengelegt**, damit die Tabelle bei 1280 px ohne seitliches Scrollen passt: "Bauherr · Ort" (Ort als zweite Zeile),
  eigene Status-Spalte entfällt. Aktive Projekte zeigen ihre Phase, abgeschlossene und stornierte ihren Status an derselben Stelle.
  "Architekt" heißt im Kopf "Arch." (mit Titel). Inhaltsbereich hat 24 statt 32 px Seitenrand.
- **"Nächste Aufgabe"**: früheste offene Aufgabe des Projekts, überfällige in Rot. Ohne Aufgabe steht der nächste offene Schritt (grau).
- **Suche** (Liste, Pipeline, Kopfzeile): UND-Verknüpfung der Wörter, Umlaute vereinheitlicht, Nummern ohne Leerzeichen/Bindestriche
  verglichen ("8161 101" findet "8161-101"). Kopfzeile: bis 6 Treffer mit Pfeiltasten, Enter öffnet die gefilterte Liste.
- **Stornierte** nur im Tab "Alle" per Häkchen einblendbar.
- **Gruppierung nach Eingangsmonat** sortiert die Gruppen neueste zuerst, innerhalb bleibt die gewählte Sortierung.
- **Pipeline:** Spalten = "Eingang" + jeder Schritt aus `step_definitions`, nur aktive Projekte. Verschieben nur in die direkt nächste
  Spalte (sonst erklärender Hinweis), mit Bestätigungsdialog und Datum (Standard heute, nicht in der Zukunft).
  Zusätzlich je Karte ein Button "→ nächste Phase" für Tastatur und Touch (Drag-and-Drop funktioniert auf Touch-Geräten nicht).
  Freiberufler können nicht verschieben.
- **Neues Projekt:** ein Dialog für Kopfzeile und leere Zustände. ABM-Nr. wird aus Firmenpräfix + höchster Nummer + 1 vorgeschlagen.
  Nach dem Anlegen öffnet sich das Projekt.
- **Warn-Icon** in Tabellen und Karten mit nativem Titel statt eigener Blase (Tabellen scrollen in einem Container, der Blasen abschneiden würde).

## Schritt 5 – Projektdetail

- **Aufbau:** Brotkrumen, Kopf (Bauherr, Status, ABM-Nr., Hausbau-Nr., Ort, Firma, Architekt; Aktionen "Aufgabe anlegen" und "Status"),
  Prozess-Stepper, Warnbanner des Projekts, Tabs Übersicht · Dokumente · Aufgaben · Rechnungen · Aktivität. Der Tab steht in der URL
  (`?tab=dokumente`), damit Links direkt auf einen Bereich zeigen können.
- **Stepper:** alle Schritte aus `step_definitions`, bei 1280 px ohne Scrollen (Beschriftung mit deutscher Silbentrennung), auf Mobil
  vertikal. Datum per Klick bearbeiten, leeres Datum setzt den Schritt zurück. "Fehlt" = offen, obwohl ein späterer Schritt erledigt ist
  (gestrichelt, orange, plus Hinweis im Kartenkopf). Schnellaktion "<nächster Schritt> heute erledigt".
- **Übersicht:** "Projektbeteiligte" mit den Feldern aus Liste.docx; Bauadresse und Kontakt Bauherr nur für Mitarbeiter (sonst Schloss-Hinweis).
- **Ordnerbaum** (`src/lib/folderTree.ts`): Vorlage plus konkrete Datumsordner aus den Dokumenten. Datumsordner der Vorlage erscheinen als
  Sammelknoten "… erhalten am …" mit den echten Datumsordnern darunter (neuestes oben); Vorlagen-Unterordner wiederholen sich unter jedem
  Datumsordner. Zähler zeigt Dateien inkl. Unterordner (Titel zeigt "x hier, y mit Unterordnern"). Leere Ordner gedimmt, optional ausblendbar.
- **Upload:** Drag-and-Drop auf jeden Ordner im Baum, in die Ablagefläche rechts oder per Button; mehrere Dateien auf einmal.
  Ablage auf einem Datums-Sammelknoten fragt nach dem Datum (Standard heute) und legt den Datumsordner an.
  Abgelehnt mit Meldung: CAD (.dwg, .pln, …), ausführbare Dateien, > 50 MB, Pfade außerhalb der Vorlage, Pfad ohne Datum.
  Die Regel liegt in `src/lib/files.ts` und gilt später auch für den Agenten.
- **Herkunft** je Datei als Pill "Agent" bzw. "Upload". Vorschau/Download folgen mit Supabase Storage (Schritt 8); im Demo-Modus
  werden nur Metadaten gespeichert.
- **Status ändern** (Aktiv/Abgeschlossen/Storno) über das Menü "Status", protokolliert in Aktivitäten (neue Repo-Methode `setProjectStatus`).
- **Rechnungen-Tab** mit Summen (gesamt, offen, bezahlt) und "Als versendet markieren"; eine geplante Rechnung, deren Auslöser erreicht ist,
  heißt "Jetzt fällig".
- **Freiberufler** sehen nur Übersicht und Dokumente, keine Aktionen, Stepper nur lesend, dürfen aber hochladen.
  Nicht freigegebene Projekte erscheinen als "nicht gefunden" (verrät nicht, dass es sie gibt).

## Projektanfragen (Migration 0022)

- **Eigener Status `anfrage`** statt eigener Tabelle: Eine Anfrage hat dieselben Felder, Dokumente und Regeln wie ein Projekt und wird
  durch einen Statuswechsel zum aktiven Projekt. Ablauf: Anfrage, aktiv, abgeschlossen; Absage über "storno".
- **Anlegen:** "Neue Anfrage" im Reiter Anfragen nutzt den Dialog "Neues Projekt" mit Dokumenten und Prüfmaske. Die Mail des
  Verkäufers mit den Terminvorschlägen steht als Freitext in `projects.anfrage_text`; die Termine werden nicht ausgewertet.
- **Warnungen, Dashboard und Pipeline** zählen weiter nur aktive Projekte. Der Reiter "Alle" zeigt Anfragen mit Kennzeichen.
- **Zurück zur Anfrage** geht nur bei aktiven Projekten ohne erledigten Schritt (für versehentliches Annehmen).
- **Ablage:** Dokumente der Art "Sonstiges" (z. B. Bebauungsplan, Exposé) landen wie bisher vorläufig in "00 Verträge".

## Baubegleitung als Wahl je Projekt (Migration 0021)

- **Reihenfolge:** Die Stufe Baubegleitung folgt den Ordnern in `11 Baubegleitung`: Ausschreibung, Hausanschlüsse,
  Ausführungspläne, Bauanlaufgespräch, Vermesser, Straßensperrung, BP-Kellerbaufirma, Hausanschlüsse nach der
  Hausaufstellung, Baustellentermine. Damit gibt es 18 statt 12 Schritte; die Schritte 1 bis 9 bleiben unverändert.
- **Schlüssel bleiben:** Der Schritt "Hausaufstellung" heißt jetzt wie Ordner 09, der Schlüssel `hausaufstellung` bleibt,
  damit erfasste Termine und Rechnungsauslöser erhalten bleiben.
- **Ohne Baubegleitung** (`projects.baubegleitung = false`) endet der Prozess bei Schritt 9, der Baufreigabe. `stepsFor`
  in `src/lib/projects.ts` ist die eine Stelle dafür; Phase, Fortschritt, Stufe und Stepper rechnen damit. Schon erfasste
  Termine der Baubegleitung bleiben beim Abwählen gespeichert und zählen erst wieder, wenn sie erneut gewählt wird.
  Der Bestand steht auf "ja".
- **"Baubetreuung" ist dasselbe wie Baubegleitung** (Angabe von ABM): In der Oberfläche gibt es nur noch "Baubegleitung"
  (Ja/Nein). Die Spalte `projects.baubetreuung` bleibt als Angabe der Leistungen ("3.1+3.2"), die Spalte der Projektliste
  heißt "Baubegleitung" und zeigt z. B. "Ja · 3.1+3.2". Bestehende Texte werden nicht umgedeutet: alle Projekte bleiben auf "ja".
- **Ordner:** Ohne Baubegleitung entfällt `11 Baubegleitung` im Projekt und bei der Ordnerwahl (`foldersFor`). Liegen dort
  schon Dateien, bleibt er sichtbar. Der Agent legt für solche Projekte nichts dorthin ab, sondern fragt in der Prüfliste nach.
- **"Fehlt noch" im Bestand:** Sind spätere Schritte schon erfasst, erscheinen neue Schritte davor als fehlend. Termine werden
  bewusst nicht erfunden; wer sie nicht braucht, trägt das Datum nach.
- **Stepper:** Mit mehr als 9 Schritten läuft er in Zeilen zu 9 Schritten, damit bei 1280 px nichts hinter dem Scrollen
  verschwindet (Abschnitt "Stepper" oben gilt damit nur noch für die einzelne Zeile).

## Rückmeldung zu Schritt 5

- **Stufen (Migration 0003):** `step_definitions.stage` fasst die damals 12 Schritte (heute 18, siehe Migration 0021) zu 4 Stufen zusammen:
  Anbahnung (Plangespräch, Vertrag versendet, Vertrag zurück) · Planung (Vermesser, Entwurf, Vorabzug) ·
  Genehmigung (Übergabe Baugesuch, Genehmigung, Baufreigabe) · Baubegleitung (Bauanlaufgespräch, Anschlüsse, Hausaufstellung).
  **Stufe eines Projekts = Stufe des Schritts, der nach der aktuellen Phase ansteht** (dort wird gearbeitet); ein Projekt mit
  "Vertrag zurück" steht also in "Planung". Ohne Schritt: erste Stufe, alles erledigt: letzte Stufe.
- **Verschieben in die nächste Stufe** setzt deren ersten offenen Schritt. Liegen davor noch offene Schritte, nennt der Dialog sie
  ("erscheinen danach als fehlt") und bietet an, sie mit demselben Datum zu erledigen (standardmäßig aus).
- **Kurze Schrittnamen (0003):** Vertrag versendet, Vertrag zurück, Genehmigung, Anschlüsse beantragt. Keys bleiben gleich.
  Die Warnung heißt passend "Vertrag noch nicht zurück".
- **Stepper ohne Silbentrennung:** Schritte sind mindestens so breit wie ihr längstes Wort, Restplatz gleich verteilt; Datum kurz
  (TT.MM.JJ, volles Datum im Tooltip). Passt bei 1280 px genau. Zwischen 1024 und 1280 px scrollt der Stepper seitlich,
  statt Wörter zu trennen. Mobil weiter vertikal mit vollem Datum.
- **Ordnerbaum ohne Platzhalter-Ebene:** Datumsordner hängen direkt am Elternordner. Der Elternordner hat ein "Datumsfach";
  Ablage dort fragt: neuer Datumsordner (Standard, mit Datum) oder direkt in den Ordner. Volle Namen per Tooltip.
- **Projektliste:** "Nächste Aufgabe" breiter, Titel bis zu zwei Zeilen, vollständig im Tooltip. Letzte Spalte heißt "Warnung".
  Platz dafür: Bauvoranfragen zeigen "BVA" (Tooltip), Spalte "Fortschritt" heißt "Schritte".
- **Demo-Aufgaben passen zur Phase** (`TASK_TEMPLATES` mit Bedingung je Aufgabe, per Test geprüft): z. B. Behördenrückfrage nur
  zwischen Übergabe Baugesuch und Genehmigung, Bauanlaufgespräch erst nach Baufreigabe.

## Schritt 6 – Aufgaben

- **Aufgaben aus Warnungen** (`src/lib/taskSync.ts`): genau eine Aufgabe je Warnung, `source_key` = Warnungs-ID + Dringlichkeit.
  Titel je Art ("Rechnung versenden: …", "Vertrag bei der Bauherrschaft nachfassen", "Beim Amt den Stand der Genehmigung erfragen"),
  fällig heute (dringend), in 3 Tagen (Hinweis) bzw. 7 Tagen (Info), zugewiesen an den Architekten des Projekts.
- **"Erledigen blendet die Warnung aus, solange die Ursache fehlt"** ist so umgesetzt: Eine erledigte Warnungsaufgabe blendet die Warnung
  in Handlungsbedarf, Glocke, Bannern und Warn-Icons aus. Verschärft sich die Warnung (Hinweis → Dringend), erscheint sie wieder mit
  neuer Aufgabe. Ist die Ursache behoben (z. B. Rechnung versendet), wird die offene Aufgabe automatisch erledigt.
  **Nachtrag (Dez. 2026):** Ist die Aufgabe beim Verschärfen noch *offen*, bleibt sie offen und wird nur weitergeführt (neuer Schlüssel,
  höchstens früher fällig, kein Eintrag in den Aktivitäten). Vorher wurde sie geschlossen und als "Aufgabe erledigt" mit dem Namen
  dessen protokolliert, der die App gerade geladen hatte, obwohl nichts erledigt war. Auch das automatische Erledigen bei behobener
  Ursache steht nicht mehr in den Aktivitäten (wie schon das automatische Anlegen).
  **Ausnahme Geld:** Die Summe "Offene Rechnungen" auf Dashboard und Rechnungsseite zählt weiter alle nicht versendeten Rechnungen,
  damit Abhaken kein offenes Geld unsichtbar macht.
- **Wo der Abgleich läuft:** im Demo-Modus nach jedem Laden im Store (nur Mitarbeiter). Im Supabase-Modus soll dieselbe Logik
  serverseitig laufen (Datenbankfunktion oder Cron, Schritt 8), damit Aufgaben auch ohne geöffnete App entstehen.
- **Filter:** Heute · Diese Woche (heute bis Sonntag) · Überfällig · Alle offenen (gruppiert: Überfällig, Heute, Diese Woche, Später,
  Ohne Termin) · Erledigt; dazu Person (auch "Niemand zugewiesen") und Projekt. Alles in der URL.
- **In der Zeile:** abhaken, Fälligkeit ändern (Klick aufs Datum), Person zuweisen. Neue Aufgabe über Kopfzeile ("Neue Aufgabe" im
  Dropdown), die Seite oder den Projekt-Tab.
- **Demo-Aufgabe "Vertrag nachfassen"** entfernt, sie entsteht jetzt automatisch aus der Warnung (sonst doppelt).
- **Rechnungen-Seite** (BUILD.md Abschnitt 5, bisher Platzhalter) mitgebaut: Summen oben (jetzt fällig, geplant, versendet, bezahlt),
  Tabs Nicht versendet · Versendet · Bezahlt · Alle, "Als versendet markieren". Jetzt fällige zuerst.

## Schritt 7 – Posteingangs-Agent (Demo)

- **`src/agent/classify.ts`** ist eine reine Funktion (Mail + Kontext → Entscheidung je Anhang), gedacht für Browser-Demo und Edge Function.
  Reihenfolge wie BUILD.md: Dublette → Filter → Projekt → Ordner → Sicherheit = min(Projekt, Ordner) → Schwellen.
- **Sicherheitswerte je Erkennungsweg** (Konstanten `CONFIDENCE`, Annahmen, nach dem Echttest in Schritt 9 zu justieren):
  ABM-Nr. 98 %, Hausbau-Nr. 97 %, Regel Absender → Projekt 95 %, bekannter Absender mit genau einem Projekt 90 %,
  Nachname + Ort/Straße 85 % (also standardmäßig Prüfliste mit Vorschlag), Regel Absender → Ordner 95 %,
  Schlüsselwort im Betreff/Dateinamen 93 %, nur im Text 80 %, mehrere Ordner gleich gut 60 %, Ordner nur nach Absenderart 70 %.
- **KI:** nur wenn deterministisch kein Projekt eindeutig ist (bzw. für den Ordner, wenn Regel/Schlüsselwort unsicher sind).
  Anfrage enthält Betreff, Absender, Dateinamen, max. 500 Zeichen Textauszug, max. 20 vorselektierte Projekte (ohne Kontaktdaten) und
  die erlaubten Ordnerpfade. Antwort wird strikt geprüft (nur Kandidaten-IDs, nur Vorlagenpfade, sonst verworfen und begründet).
  **KI-Sicherheit ist auf 80 % gedeckelt, ein KI-Vorschlag allein legt also nie automatisch ab.** Regeln überstimmen die KI.
  Im Demo-Modus ersetzt `demoAi` das Modell; es "fällt" absichtlich auf eine Prompt-Injection herein, die Prüfung verwirft das.
- **Filter:** Ignorier-Liste (Adresse oder @domain), Newsletter (List-Unsubscribe-Kopf oder typische Absender + "abmelden"),
  Mails ohne Anhang → ignoriert. Bilder < 15 KB gelten als Signaturbild. Ausführbare Dateien und Archive mit Passwort → "Fehler"
  (nie abgelegt, in der Prüfliste unter "Nicht abgelegt", nur "Als erledigt markieren"). CAD-Dateien → ignoriert (bleiben auf dem Fileserver).
- **Mails ohne Anhang** werden im Prototyp ignoriert. Textmails mit Projektbezug (z. B. Rückfragen vom Amt) könnten später als Aufgabe
  in die Prüfliste kommen; offene Frage an ABM.
- **Datumsordner** werden mit dem Maildatum benannt (nicht mit dem Ablagedatum).
- **Demo-Postfächer** (`src/agent/demoMailSource.ts`): 25 erfundene Mails in 3 Lieferungen, je "Jetzt prüfen" eine Lieferung,
  passend zur Phase der Projekte. Enthalten: Behördenpost, Vermesser, Strom, Newsletter, Bauherr mit zwei Projekten ("Vogel"),
  ausführbare Datei, CAD, Dublette, Prompt-Injection, Signaturbilder und eine Mail im pausierten Postfach "Projektleitung",
  die erst nach dem Fortsetzen gelesen wird. Lieferung 2 enthält eine Folgemail des Vermessers, an der man sieht, dass
  "Regel merken" wirkt (mit Regel: abgelegt, ohne: Prüfliste).
- **Prüfliste:** Bestätigen · Ändern (Projektsuche + Ordnerbaum aus der Vorlage, Datumsordner mit Maildatum vorbelegt) · Ignorieren,
  "Regel merken" (Absender → Projekt, → Ordner, immer ignorieren), "Als Aufgabe" (Quelle Agent). Jede Entscheidung → `agent_feedback`.
- **Trefferquote (7 Tage)** = automatisch abgelegte Anhänge ohne spätere Korrektur / alle automatisch abgelegten. "Falsch zugeordnet"
  im Agent-Dashboard schickt einen abgelegten Anhang zurück in die Prüfliste; die Korrektur **verschiebt die vorhandene Kopie**
  (keine zweite Kopie). Von Hand bestätigte Zuordnungen zählen nicht als automatisch.
- **Neue Postfächer** starten pausiert; Zugangsdaten werden nie in der App eingegeben (Supabase Vault, Schritt 9).
  Schwellen ändern nur Admins (wie RLS in 0002).
- **Store-Abgleich der Warnungsaufgaben** legt Aufgaben jetzt parallel an (vorher nacheinander, erster Start dauerte ~1 s länger).
- **Screenshot-Skript** wartet, bis keine Lade-Platzhalter mehr sichtbar sind, statt einer festen Zeit.

## Vor der Vorführung

- **Toast** unten rechts (Mobil: unten über die volle Breite), verdeckt keine Inhalte mehr.
- **Manipulationsversuch** erkennbar daran, dass die Prüfung einen KI-Vorschlag verworfen hat (`isRejectedAi`). Solche Karten stehen
  am Ende der Prüfliste. Hinweis im Demo-Modus "Testfall: Manipulationsversuch (wurde abgefangen)", im Echtbetrieb neutral
  "KI-Vorschlag verworfen: Mail mit Vorsicht prüfen". Karten ohne Vorschlag zeigen keine Prozentzahl.
- **Tooltips in Tabellen** (`CellTip`): per Portal am Fenster positioniert (wird vom scrollenden Tabellencontainer nicht abgeschnitten),
  erscheint sofort bei Hover und Tastaturfokus. Der native Browser-Titel kam erst nach ca. 1 s und nie per Tastatur.
- **Demo-Historie:** jeder Werktag der letzten 7 Tage 3 bis 8 Anhänge (rund 80 % automatisch), Wochenende leer; offene Prüfungen
  liegen auf dem letzten Werktag. Per Test für Freitag, Samstag, Montag und Mittwoch geprüft. Live-Läufe ("Jetzt prüfen") kommen obendrauf.
- **Fälligkeit** als "heute", "morgen", sonst "TT.MM."; Termine außerhalb des laufenden Jahres als "TT.MM.JJ" (sonst nicht eindeutig).
  Überfällig: rot, plus "überfällig" für Screenreader und im Tooltip.
- **Demo zurücksetzen** im Benutzermenü, nur im Demo-Modus (`Repo.resetDemo` ist optional, `supabaseRepo` hat es nicht), mit Rückfrage.
  Setzt Daten, Agent-Postfächer und Rolle (Admin) zurück. Unten links steht im Demo-Modus "Demo-Daten".

## Design v2, Etappe A

Stilbeschreibung in `docs/design-v2.md` (die Vorbilder liegen nicht im Repo).

- **Tokens:** neutral und fast schwarz (`#0a0a0b`, Flächen `#111113`/`#141416`/`#1c1c1f`, Rand `#262629`, Text `#f4f4f5`, gedämpft `#8e8e96`).
  Leiser Text `#7e7e86` statt eines dunkleren Grautons, damit er überall 4,5:1 erreicht. Radien 14/10/8 px, keine Schatten.
- **Keine Teal-Flächen:** `--accent-soft` ist jetzt neutral, `--accent-text` hell. Teal bleibt für Diagramme, den Balken am aktiven
  Menüpunkt, Tab-Unterstrich, Prozessschritte/Fortschritt und den Fokusring. Links sind hell. Häkchen und Schieberegler hell wie der Schalter.
- **Button-Familie:** `primary` (hell), `secondary`, `outline` (Standard), `ghost`, `destructive`, Größen sm/md/lg, `iconRight` für den Pfeil.
  Die alten Varianten `default`/`danger` gibt es nicht mehr. **Destructive ist `#cf3f3f`**, dunkler als das Status-Rot: weiße Schrift auf dem
  helleren Koralle der Vorlage erreicht nur 3:1. "Falsch zugeordnet" ist `outline`, weil nichts gelöscht wird.
- **Kennzahl-Kacheln:** Icon-Kachel neutral, Statusfarbe nur am Icon. Status-Pill "Aktiv" neutral mit Teal-Punkt. Badge "Aufgaben" hell.
- **Toast:** Titel + optionale Beschreibung (`toast(titel, ton, beschreibung)`), unten rechts.
- **Einstellungskarten** (`SettingRow`): Postfächer als einzelne Karten; Schwellenwerte, Regeln und Ignorier-Liste als Karten, deren
  Button den Editor aufklappt. Postfach-Liste im Agent-Dashboard im selben Stil.
- **Kopfzeile:** Glocke als Ghost-Icon-Button mit kleinem Zähler, ein primärer Button "+ Neues Projekt". Der geteilte Button entfällt.
  "Neue Aufgabe" und "Neues Projekt" stehen als Befehle in der Strg+K-Suche (ohne Eingabe sofort sichtbar).
- **Formular "Neues Projekt"** war unvollständig und ist neu: Art, Bauherr, Hausbaufirma, Verkäufer (nach Firma gefiltert), ABM-Nr. (optional,
  Vorschlag = nächste freie Nummer der Firma), Hausbau-Nr., Bauort, Eingangsmonat (Standard aktueller Monat, nicht in der Zukunft), Architekt,
  Planer, Häkchen "Projektordner aus der Vorlage anlegen". Regeln in `src/lib/projectForm.ts` (auch im Repo geprüft): Bauherr Pflicht ohne Ziffern,
  Bauort Pflicht, Firma Pflicht bei Neubau, ABM-Nr. im Format `8161-123` und nicht doppelt (Storno ausgenommen), Hausbau-Nr. im Format `HB-26118`.
  Fehlermeldungen stehen am Feld, der Fokus springt ins erste fehlerhafte Feld.
- **"Projektordner anlegen":** Der Ordnerbaum kommt in der App immer aus der Vorlage. Das Häkchen steuert, ob die Ordner im Speicher
  angelegt werden (Schritt 8); im Demo-Modus wird es nur als Aktivität protokolliert.
- **AreaChart** (`src/components/charts/AreaChart.tsx`): monotone Interpolation nach Fritsch-Carlson (per Test: kein Überschwingen, nie unter 0),
  Verlauf Teal → transparent, Leuchten per `drop-shadow`, Punkte mit Ring, zweite Serie hell/neutral, Tooltip, Tabellenansicht,
  Animation nur bei `prefers-reduced-motion: no-preference`. `TrendPill` zeigt die Veränderung gegenüber der Vorperiode, neutral ohne
  Wertung über Farbe. Der Verlauf unter der Linie ist die eine bewusste Ausnahme von "keine Verläufe" aus BUILD.md.
  Zählwerte (Dashboard) bleiben Säulen. Bisher nur im Styleguide zu sehen, Einsatz in Etappe B (Rechnungen).
- **Aktivitäten:** automatisch aus Warnungen erzeugte Aufgaben werden nicht mehr als Aktivität protokolliert (sie verdrängten echte Ereignisse).
- **Stepper:** 2 px Innenabstand je Schritt; geprüft an allen 46 Demo-Projekten bei 1280 px (vorher nur an einem gemessen, das war zu wenig).

## Design v2, Etappe B – Rechnungen mit Charts

- **Begriff "nicht versendet"** = fällig und noch nicht versendet (es gibt dazu eine Warnung). Geplante Rechnungen, deren Auslöser noch
  nicht erreicht ist, zählen nicht mit und stehen nur im Reiter "Alle". Reiter: Alle (Standard) · Nicht versendet · Versendet · Bezahlt.
- **Kennzahlen** (`src/lib/invoiceStats.ts`): Nicht versendet (Summe + Anzahl, rot) · Versendet und offen · Bezahlt in den letzten 30 Tagen ·
  Durchschnitt Tage von Fälligkeit bis Versand über 12 Monate. **Vor der Fälligkeit versendete Rechnungen zählen als 0 Tage**, nicht negativ.
- **Rechnungsvolumen pro Monat** (`InvoiceVolumeCard`): AreaChart, versendet (Teal) nach Versandmonat, bezahlt (hell) nach Zahlungsmonat.
  **Trend-Pill vergleicht den letzten vollständigen Monat mit dem davor** (z. B. "September ggü. August"), weil der laufende Monat
  unvollständig ist und fast immer einen Einbruch zeigen würde. Die Karte steht auch auf dem Dashboard, als zusätzliche Karte in voller
  Breite unter den zwei Diagrammen (nur Mitarbeiter); keine bestehende Kachel wurde ersetzt.
- **Farben der zwei Serien:** Teal + helles Neutralgrau. Geprüft: unterscheidbar bei Farbfehlsichtigkeit und normalem Sehen, Kontrast zur
  Fläche ≥ 3:1. Die Prüfung meldet für das Grau "liest sich grau": gewollt (Vorgabe "hell/neutral"), dazu Legende und Tooltip.
- **Nicht versendet nach Alter:** Säulen mit Summe in Euro für 0–7, 8–30 und über 30 Tage seit Fälligkeit (Anzahl im Tooltip und in der
  Tabellenansicht). Klick oder Enter auf eine Säule wechselt zum Reiter "Nicht versendet" und filtert; erneuter Klick oder das ✕ am
  Filter-Chip hebt den Filter auf. `BarChart` hat dafür `onSelect`/`selected` (Säulen sind per Tastatur erreichbar).
- **Tabelle:** nicht versendete zuerst (älteste oben), Status-Pill "42 Tage fällig" (rot ab 8 Tagen, darunter orange),
  25 Zeilen, weitere per "Weitere anzeigen" (neue Option `pageSize` der Tabelle).
- **Demo-Daten:** 14 ältere, abgeschlossene Projekte (Eingang vor 13 bis 24 Monaten) ergänzt, damit die 12-Monats-Verläufe nicht bei null
  beginnen; insgesamt 150 erfundene Rechnungen. **Annahmen:** fällig 7 Tage nach dem auslösenden Schritt, Versand −4 bis +9 Tage um die
  Fälligkeit, Zahlung 8 bis 28 Tage nach Versand; Beträge 1.800 bis 12.000 €. Zwei weitere fällige, nicht versendete Rechnungen
  (5 und 18 Tage) für die Altersverteilung; der 10.000-€-Fall bleibt die oberste Warnung. Der Seitenkopf sagt, dass Beträge und Auslöser Annahmen sind.
- **Demo-Uhrzeiten:** alle erfundenen Einträge von heute liegen vor 8 Uhr (per Test), damit nichts "in der Zukunft" erscheint.

### Korrekturen zu Etappe B

- **Sprachregel:** "offen" heißt bei Rechnungen nur noch "versendet, aber nicht bezahlt". Fällige, nicht versendete Rechnungen heißen
  "nicht versendet". Die Dashboard-Kachel heißt deshalb "Nicht versendet" (vorher "Offene Rechnungen", so auch in älteren Einträgen oben),
  Untertitel "5 fällige Rechnungen", Klick führt auf `/rechnungen?reiter=nicht-versendet`. Im Projekt-Tab stehen die Summen als
  "Noch nicht versendet" und "Versendet, offen".
- **Reiter und Altersfilter der Rechnungsseite stehen in der URL** (`?reiter=…&alter=…`), damit Kacheln und Links direkt dorthin führen.
- **Laufender Monat im AreaChart** (`partialLast`): letzter Abschnitt gestrichelt, Punkt hohl, Beschriftung gedämpft/kursiv, die gefüllte
  Fläche endet beim letzten vollständigen Monat; Tooltip und Tabelle nennen "laufender Monat, unvollständig". Die Tangenten der Linie werden
  über alle Punkte berechnet und erst danach geteilt, damit die Form gleich bleibt. Die Linie war schon monoton (Fritsch-Carlson, per Test).
- **Unter 640 px** zeigt die Rechnungsseite eine Kartenliste statt der Tabelle (Projekt, Betrag, Rechnung, Status, Datum, Aktion), 15 je Schritt.
- **Reiterleisten** (alle, `Tabs`): scrollen waagerecht und blenden am Rand aus, solange dort noch Reiter folgen; der gewählte Reiter rückt ins Bild.
- **Fälligkeitsdatum:** fällige Rechnungen ohne eingetragenes Datum (fällig durch den erreichten Schritt) zeigen das Datum, seit dem sie fällig sind.
  Button "Als versendet" mit Tooltip "Als versendet markieren" und vollständigem Aria-Label (auch im Projekt-Tab).

## Design v2, Etappe C – Seite Dokumente

- **Neue Repo-Methode `listDocuments(filter)`**: liefert Zeilen (Datei, Projekt-Kurzangaben, Mailangaben), Gesamtzahl und Kennzahlen.
  Filtern und Blättern passieren im Repo, nicht in der Oberfläche; die reine Logik liegt in `src/lib/documentFilters.ts` (getestet) und wird
  vom `demoRepo` benutzt. Im `supabaseRepo` ist die Methode wie alle anderen noch ein Platzhalter (Schritt 8).
- **Filter stehen in der URL** (`?q=…&projekt=…&ordner=08&quelle=agent&typ=pdf&zeitraum=7`), damit sich eine Ansicht verlinken lässt und
  „Zurück“ funktioniert. Alle Filter sind kombinierbar. Die Suche findet Dateiname, Projekt (ABM-Nr., Bauherr, Ort) und Absender der Mail.
- **Kennzahlen:** „Diese Woche abgelegt“ zählt seit Montag (nicht die letzten 7 Tage), „Davon vom Agenten“ bezieht sich auf diese Woche.
  Die Kennzahlen gelten für alle sichtbaren Dateien und ändern sich nicht mit den Filtern. „Zur Prüfung“ führt in die Prüfliste.
- **Hauptordner als Chips 01–11** aus der Ordnervorlage, einer wählbar, erneuter Klick hebt die Auswahl auf.
- **Seitenpanel (`Drawer`)** statt eigener Detailseite: Metadaten, bei Agent-Dateien Betreff, Absender, Sicherheit und Begründung.
  „Im Ordner anzeigen“ öffnet das Projekt mit vorgewähltem Ordner (`/projekte/:id?tab=dokumente&ordner=<pfad>`).
  Ältere Demo-Dateien des Agenten haben keine gespeicherte Mail; das Panel sagt das dann.
- **Kein Download und keine Vorschau im Demo-Modus:** die Demo speichert nur Angaben zur Datei, keine Inhalte. Das Panel erklärt das.
- **Hochladen:** Dialog mit Projekt, Zielordner (derselbe `FolderPicker` wie in der Prüfliste), bei Datumsordnern ein Datum, mehrere Dateien.
  CAD- und Programmdateien werden in der Liste durchgestrichen und nicht abgelegt (gleiche Prüfung wie im Projekt, `files.ts`).
- **Freiberufler:** Menüpunkt sichtbar, aber nur Dateien zugewiesener Projekte, keine Kachel „Zur Prüfung“ und keine Mailangaben
  (Posteingang ist Mitarbeitern vorbehalten). Das `demoRepo` bildet das wie die RLS-Regeln nach. Für Schritt 8 heißt das:
  keine neue Tabelle nötig, die bestehenden Policies auf `documents` und den Posteingangstabellen müssen genau das leisten (RLS-Test ergänzen).
- **Unter 640 px** Kartenliste statt Tabelle, 40 je Schritt („Weitere anzeigen“).
- Zeitraum ohne Einschränkung heißt „Jederzeit“ (nicht „Alle“), damit er sich vom Quelle-Schalter „Alle“ unterscheidet.

## Schritt 8 – Supabase, Punkte 1 bis 3 (Datenanbindung, Rechte, Anmeldung)

- **Anmeldung mit E-Mail und Passwort**, nicht Magic Link. Gründe: kein Mailversand nötig (der eingebaute Versand im Free-Tarif
  ist stark begrenzt), keine Weiterleitungsadressen, kein Konflikt mit dem HashRouter. Kein "Passwort vergessen" in der App;
  Konten und Passwörter verwaltet der Admin (Dashboard, später Skript). Keine Registrierung in der Oberfläche.
- **Anzeigename bei der Rolle** (`user_roles.full_name`, Migration 0005) statt einer eigenen Profiltabelle: ein Datensatz je Benutzer.
  Ein Konto ohne Rolle sieht nichts; die App zeigt "Konto noch nicht freigeschaltet".
- **GRANTs (Migration 0004):** `anon` bekommt nichts. `authenticated` bekommt je Tabelle nur die Aktionen, die die App ausführt,
  teils spaltengenau (Rechnungen: nur Status und Daten, nie Beträge; Postfächer: ohne `secret_ref`). Löschen ist nur bei
  `project_steps` (Datum zurücksetzen) und `agent_rules` erlaubt. `service_role` (Skripte, später Agent) bekommt alles.
  Folge: **Rollen vergeben und Stammdaten pflegen geht noch nicht über die App**, auch nicht als Admin. Das kommt mit der
  Einstellungsseite als eigene Migration. Zwei frühere Tests ("Admin darf Rolle vergeben", "Admin darf Ordnervorlage ergänzen")
  prüfen deshalb jetzt das Gegenteil.
- **Der lokale Test-Ersatz für Supabase vergibt keine Rechte mehr von selbst** (`supabase/tests/stub.sql`), wie das echte Projekt mit
  "Automatically expose new tables" AUS. Erst dadurch prüfen die Tests die GRANTs wirklich mit.
- **Prüfliste als Datenbankfunktion** (`resolve_review`, `report_wrong_filing`, Migration 0005): Dokument, Anhang, Mail, Lernbeispiel,
  Regel und Protokoll ändern sich in einer Transaktion. Die Funktionen laufen mit den Rechten des Benutzers (kein Umgehen von RLS).
- **Einfache Änderungen schreibt das Repo direkt** (Schritt setzen, Aufgabe, Rechnung versendet), der Protokolleintrag folgt als zweiter
  Aufruf. Schlägt nur der Protokolleintrag fehl, bleibt die Änderung gültig (Warnung in der Konsole).
- **Laden:** das Repo holt beim Start alle sichtbaren Tabellen (seitenweise zu 1000 Zeilen), Aktivitäten und Agent-Läufe nur die
  neuesten 500. `listDocuments` filtert im Repo mit denselben Regeln wie die Demo. Für die Pilotgröße (rund 140 Projekte) reicht das;
  bei deutlich mehr Dokumenten gehört das Filtern in die Datenbank.
- **Zeitstempel** wandelt das Repo in Ortszeit ohne Zone um, damit die Oberfläche dieselbe Form bekommt wie im Demo-Modus.
- **Dateien:** Upload in den privaten Speicher unter `<Projekt-ID>/<zufällig>/<Dateiname ohne Sonderzeichen>`; echter Name und Ordner
  stehen in `documents`. Öffnen über einen Link, der 60 Sekunden gilt (neue Repo-Methode `documentUrl`, nur Echtbetrieb).
  `UploadInput` trägt dafür jetzt auch den Inhalt (`blob`).
- **Agent bleibt Demo:** im Echtbetrieb ist "Jetzt prüfen" gesperrt und erklärt. Prüfliste, Regeln, Postfächer und Schwellen arbeiten
  schon mit der Datenbank.
- **Demo-Build ohne Supabase:** der Supabase-Teil wird nachgeladen und steht hinter einer festen Bedingung. Ein Build ohne
  `VITE_SUPABASE_*` enthält weder den Client noch eine Adresse (geprüft mit `grep supabase.co`). `npm run dev:demo` startet den
  Demo-Modus neben dem Echtbetrieb.
- **Demo-Kennzeichen `is_demo`** (Migration 0006) schon jetzt angelegt, damit die Migrationen in einem Zug angewendet werden können.
  Die App kann es nicht setzen (Trigger), nur das spätere Seed-Skript.
- **Abweichung vom Demo-Modus:** Freiberufler werden über `project_members` zugewiesen (Benutzerkonto), nicht über den Planer am Projekt.

## Schritt 8 – Blocker "Neues Projekt" (leere Auswahllisten)

- **Pflicht ist nur der Bauherr.** ABM-Nr., Hausbaufirma, Bauort und Eingangsmonat sind freiwillig. Eingetragene Werte werden weiter
  geprüft (Format der ABM-Nr. und Hausbau-Nr., Dublette der ABM-Nr.). Bei einer Bauvoranfrage wird die ABM-Nr. weiter auf "Bauvoranfrage" gesetzt.
- **Fehlende Angaben erzeugen eine Aufgabe** "Fehlende Angaben nachfragen: …" (eine je Projekt, fällig in 7 Tagen, zugewiesen an den
  Architekten, falls gewählt). Diese Regel gab es bisher nicht, auch nicht in der Demo; sie ist jetzt in beiden Repos gleich
  (`followupForMissingInfo`, Konstante `FOLLOWUP_DUE_DAYS`, Annahme). Die Aufgabe ist als "manuell" gespeichert und nicht als "warnung",
  weil der Abgleich mit den Warnungen sie sonst sofort wieder schließen würde. Sie schließt sich nicht von selbst, wenn die Angaben
  nachgetragen sind (Projekte lassen sich in der App noch nicht bearbeiten).
- **ABM-Nr. wird nicht mehr vorbelegt**, sondern als Vorschlag zum Anklicken angeboten ("Nächste freie Nummer … übernehmen"), weil sie
  beim Anlegen oft noch nicht bekannt ist. Es ist auch keine Hausbaufirma mehr vorgewählt.
- **"+ Neu anlegen" in der Auswahlliste** bei Hausbaufirma, Verkäufer, Architekt und Vermesser: aus der Liste wird ein Textfeld,
  Enter legt an und wählt den neuen Eintrag, Escape geht zurück zur Liste (schließt nicht den Dialog). Nur der Name; doppelte Namen
  werden abgelehnt (Groß-/Kleinschreibung egal). Der Planer hat die Option bewusst nicht (nicht verlangt).
- **Vermesser ist ein Projektbeteiligter**, keine eigene Stammliste: Die Auswahl zeigt die Vermesser aller bisherigen Projekte, ein neuer
  Name wird erst mit dem Projekt gespeichert (`project_parties`).
- **Rechte (Migration 0007):** Admin und Mitarbeiter dürfen Hausbaufirmen, Verkäufer und Teammitglieder *anlegen*, spaltengenau nur mit
  Namen (kein Nummernkreis, kein Benutzerkonto, kein `is_demo`). Ändern und Löschen bleibt gesperrt. Freiberufler dürfen nichts davon.
- **Die drei Hausbaufirmen** haben die IDs, die der Excel-Import für diese Namen erzeugt, damit der Import später dieselben Zeilen trifft.
  Der Nummernkreis bleibt leer (siehe offene Fragen): ohne ihn gibt es für die Firma keinen Nummernvorschlag.
- **Projekt anlegen ist eine Datenbankfunktion** (`create_project`): Projekt, Vermesser, Aufgabe und Protokoll in einer Transaktion.
- **Nebenbei behoben:** Freiberufler sahen den Knopf "+ Neues Projekt" und die Befehle unter Strg+K, obwohl sie nichts anlegen dürfen.

## Schritt 8 – Fehlende Angaben, Projektdaten bearbeiten, Kontakt Bauherr

- **Regel "Fehlende Angaben nachfragen" neu:** geprüft werden Kontakt des Bauherrn (Telefon *oder* E-Mail), Bauadresse, Hausbaufirma,
  Verkäufer, Vermesser. ABM-Nr. und Eingangsmonat gehören nicht mehr dazu, der Bauort auch nicht (er stand nicht in der neuen Liste).
  Bei einer Bauvoranfrage entfallen Hausbaufirma und Verkäufer. Eine Aufgabe je Projekt (Schlüssel `angaben:<Projekt>`), alle
  fehlenden Felder in einer Zeile.
- **Die Aufgabe gleicht sich bei jedem Speichern ab** (`sync_followup_task`, im Demo-Modus dieselbe Logik):
  fehlt nichts mehr → erledigt; fehlt noch etwas → Titel wird gekürzt; gab es noch keine Aufgabe → sie entsteht.
  Eine erledigte Aufgabe bleibt erledigt und wird nicht neu angelegt, auch wenn später wieder etwas ausgetragen wird.
  Folge für ältere Projekte (z. B. vor dieser Änderung angelegt): Sie bekommen die Aufgabe beim ersten Bearbeiten, nicht rückwirkend
  von selbst. So entstehen nach dem Excel-Import nicht auf einen Schlag über hundert Aufgaben.
- **Projektdaten bearbeiten:** Die drei Kacheln der Übersicht (Projektbeteiligte, Projektdaten, Kontakt Bauherr) haben für Admin und
  Mitarbeiter "Bearbeiten"; die Kachel wird zum Formular mit Speichern/Abbrechen. Status und Art lassen sich dort nicht ändern
  (Status hat sein eigenes Menü). Neue Repo-Methode `updateProject`, im Echtbetrieb als Datenbankfunktion `update_project`
  (Projekt, Bauherr, Beteiligte, Aufgabe, Protokoll in einer Transaktion). Was sich ändert, berechnet `planProjectUpdate` für beide Repos.
- **Protokoll ohne Werte:** Der Eintrag nennt nur die geänderten Felder ("Projektdaten geändert: Telefon, Bauadresse"), nicht die Inhalte.
  Kontaktdaten der Bauherren sollen nicht im Aktivitätenprotokoll stehen.
- **Kachel "Kontakt Bauherr":** Die Rollenabfrage war richtig; der Sperrhinweis erschien auch für Admins, sobald zu einem Projekt noch
  kein Bauherr gespeichert war. Jetzt: Sperrhinweis nur für Freiberufler, sonst die Daten oder "Noch keine Kontaktdaten eingetragen".
- **Kontaktfelder beim Anlegen:** Telefon, E-Mail, Anschrift des Bauherrn und Bauadresse im Dialog "Neues Projekt". Ohne jede Angabe wird
  kein leerer Bauherr angelegt. Die E-Mail wird auf ihr Format geprüft, das Telefon nicht.
- **Wechsel der Hausbaufirma trägt den Verkäufer aus**, wenn er zur alten Firma gehört (mit Hinweis im Formular).
- **Rechte (Migration 0008):** `bauherren` anlegen und ändern (nur die fünf Kontaktspalten), Beteiligte ändern und austragen; jeweils nur
  Admin und Mitarbeiter über die bestehenden Zeilenregeln. Freiberufler sehen weiterhin keine Zeile aus `bauherren`.
- **Nebenbei behoben:** Ein Neubau ohne ABM-Nr. hieß in Überschrift und Listen "(Bauvoranfrage)". Jetzt steht nur der Name.

## Schritt 8 – Skripte für Konten, Rollenprüfung, Sicherung, Demo-Daten

- **Zwei lokale Dateien, beide nicht eingecheckt:** `.env.server` (Secret key) und `konten.local.json` (E-Mail-Adressen, Rollen,
  Passwörter neu angelegter Konten). Vorlage: `konten.beispiel.json`. Kein Skript zeigt Passwörter oder Schlüssel an.
- **Demo-Daten in der echten Datenbank** sind derselbe erfundene Bestand wie im Demo-Modus (`buildSeedTables`), mit festen UUIDs
  (beginnen mit `de30`) und `is_demo = true` auf allen Wurzeldatensätzen. Sie hängen sich an die echten Hausbaufirmen, statt Dubletten
  anzulegen; Demo-Verkäufer bekommen dafür ein eigenes Kennzeichen (Migration 0009). Demo-Architekten haben kein Kürzel, damit
  "BE" und "MC" den echten vorbehalten bleiben. Demo-Dokumente haben keine Datei im Speicher ("Datei öffnen" meldet das).
- **Laden über die API ist keine Transaktion.** Schlägt ein Teil fehl, entfernt das Skript alles bereits Geladene wieder.
  Alternativ gibt es dieselben Zeilen als SQL in einer Transaktion (`--sql`); nur diese Fassung ist lokal geprüft.
- **`check:roles` braucht keinen Secret key:** Bezugswerte ("alle Projekte") kommen aus einem angemeldeten Admin-Konto.
  Schreibversuche sind so gebaut, dass sie nichts ändern, auch wenn eine Regel versagt: Werte werden auf sich selbst gesetzt, oder der
  Versuch enthält einen ungültigen Wert, den die Datenbank erst nach der Berechtigungsprüfung ablehnt. "Gesperrt" zählt nur, wenn
  die Ablehnung wirklich an der Berechtigung liegt.
- **`check:repo` braucht den Secret key** nur zum Vorbereiten (Testmail, Testrechnung: schreibt sonst nur der Agent) und zum Aufräumen
  (die App kann nichts löschen). Die geprüften Aufrufe selbst laufen als angemeldeter Benutzer über das `supabaseRepo`.
  Testdaten heißen "Zzsmoke…" bzw. "ZZ-Smoketest …"; am Ende wird nachgezählt, ob etwas übrig ist.
- **Sicherung ohne Dateien:** `export:backup` schreibt Tabellen, Kontenliste und Dateiliste. Die Dateien im Speicher und eine
  Wiederherstellung aus der Sicherung fehlen noch (offene Punkte).

## Hosting für den Pilotbetrieb

- **Cloudflare Pages + Access, ohne eigene Domain** (`docs/hosting-echtbetrieb.md`). Access mit Einmalcode und einzelnen freigegebenen
  Adressen; die Anmeldung der App bleibt zusätzlich. Vorschau-Builds bekommen keine Supabase-Variablen und laufen im Demo-Modus.
- **Styleguide nur in der Entwicklung:** Die Seite wird nur im Dev-Server geladen und ist im Produktions-Build nicht enthalten.
  Unbekannte Adressen zeigen "Diese Seite gibt es nicht".
- **Suchmaschinen:** `noindex` in `index.html`, `public/robots.txt` (alles gesperrt) und `X-Robots-Tag` in `public/_headers`.
- **Sicherheits-Kopfzeilen** in `public/_headers`, darunter eine Content-Security-Policy: Skripte, Schriften und Bilder nur von der
  eigenen Adresse, Verbindungen nur zur eigenen Adresse und zu `*.supabase.co`. Inline-Styles bleiben erlaubt (Diagramme).
- **`npm run check:build`** prüft den Build vor dem Veröffentlichen auf Geheimnisse, interne Seiten und die Sperre für Suchmaschinen.
- **Texte im Echtbetrieb ohne interne Verweise** ("BUILD.md", "Schritt 9", "Prototyp"). Die Fußzeile zeigt "v0.1 – Pilot".
  Bewusst geblieben: Die Postfächer der Beispieldaten heißen "… (Demo)" und haben die Art "Demo". Das sind Daten, kein Hinweis der
  Oberfläche; sie verschwinden mit den Demo-Daten.
- **Einführung beim ersten Login** (`PilotIntro`), einmal je Konto und Gerät (im Browser gemerkt, nicht in der Datenbank), jederzeit
  unter "Hilfe" nachzulesen. Die Hilfeseite ersetzt den bisherigen Platzhalter.
- **Dialoge:** Kopf und Fuß bleiben stehen, nur der Inhalt scrollt. Vorher scrollte der ganze Dialog, auf dem Handy rutschte der Titel weg.

## Neues Projekt aus einem Vertrag (Migration 0010)

- **Entwurf getrennt vom Datenmodell:** Der Extractor liefert je Feld `{wert, quelle, sicherheit}` (`src/lib/extract/types.ts`).
  Erst die Prüfmaske macht daraus ein Projekt, und ein Mensch bestätigt. Nichts wird ohne Bestätigung angelegt, auch keine
  Stammdaten (eine unbekannte Hausbaufirma wird nur gemeldet).
- **Metadaten am Dokument, nicht am Projekt:** Vertragsdatum, Vertragspreis, Angebotsnummer und Haustyp stehen in
  `documents.meta`. Der Vertragspreis belegt keine Rechnungen vor.
- **Flurstück und Gemarkung** sind optionale Projektfelder und dienen der Duplikatprüfung (gleiche Nummer zählt nur, wenn die
  Gemarkung passt oder auf einer Seite fehlt).
- **Zweiter Bauherr bei den Kontaktdaten** (`bauherren.name2/phone2/email2`), nicht in `projects`: Projekte sehen auch
  Freiberufler, Kontaktdaten der Bauherren nie. Abweichung vom ersten Entwurf ("am Projekt"), aus genau diesem Grund.
- **Im Werkvertrag steht kein Baugrundstück.** Bauadresse, Bauort, Flurstück und Gemarkung werden daraus nie übernommen, weder
  vom Mock noch aus der Antwort des Bildmodells (`normalizeFields` verwirft sie).
- **Geburtsdatum und Beruf** werden nicht ausgelesen und haben weder Feld noch Spalte.
- **Dokumenttyp bestimmt den Ordner** (`src/lib/extract/filing.ts`): Werkvertrag und Sonstiges nach `00 Verträge` (vorläufig),
  Vermessungsvertrag nach `04 Vermesser`. Der neue Ordner hat keine Schlüsselwörter, der Posteingangs-Agent sortiert dort
  vorerst nichts von selbst ein.
- **Entwürfe** (`project_drafts`) entstehen sofort nach dem Auslesen und halten Felder, Formularstand und die Datei
  (Speicher unter `drafts/<Entwurf>/…`, nur Admin und Mitarbeiter). Beim Bestätigen wird die Datei unter der Projekt-ID neu
  abgelegt und die Entwurfsdatei entfernt. Entwürfe werden nie gelöscht, nur als übernommen oder verworfen markiert.
- **Seitenbilder im Browser:** PDFs rendert pdf.js lokal (eigene Dateien im Build, kein CDN). Gesendet wird nur Seite 1,
  auf Wunsch zusätzlich die Plan-Seite, mit höchstens 1568 px Kantenlänge als JPEG (Qualität 85).
- **Mock im Demo-Modus:** Scans kann er nicht lesen. Nur im Demo-Modus liefert er dafür erfundene Beispielwerte und sagt das
  in der Prüfmaske dazu; mit echten Daten rät er höchstens aus dem Dateinamen.
- **Edge Function:** reine Logik in `logic.ts` (ohne Importe, von vitest geprüft), Aufruf in `index.ts`. Einrichtung und
  Absicherung: `docs/vertrag-extraktion.md`.
- **Vorschau zum Blättern und Zoomen** (`src/components/DocumentPreview.tsx`, Logik in `src/lib/extract/previewState.ts`):
  Das Dokument wird einmal geöffnet, jede Seite erst beim Anzeigen gerendert (höchstens vier bleiben im Speicher), die
  Seiten-Übersicht erst beim Aufklappen. Zoom 100 bis 400 % per Schaltfläche, Strg/Cmd+Mausrad und Zwei-Finger-Geste,
  Verschieben durch Ziehen, Blättern auch mit den Pfeiltasten. Die Vorschau zeigt nur an: gesendet wird weiterhin nur, was
  die Auslesung selbst rendert (Seite 1, auf Wunsch die angezeigte Plan-Seite über "Diese Seite lesen", höchstens 1568 px).
- **Kleines Antwort-Schema:** Die erste Fassung band die Antwort an ein Schema mit einem Unterobjekt je Feld (21 Felder, enum,
  alles Pflicht). Der KI-Dienst lehnte das ab ("The compiled grammar is too large"). Jetzt: flaches Array von Einträgen
  `{feld, wert, quelle, seite, sicherheit}`; Feldnamen und Stufen stehen in der Anweisung, geprüft wird in der Funktion
  (`toResponse` in `logic.ts`). Lehnt der Dienst auch das ab, geht es einmal ohne Schema-Bindung weiter (`EXTRACTOR_STRICT`).
- **Datenbanktests ohne lokales Postgres:** `tools/test-db.sh` braucht eine Postgres-Installation. Für diesen Schritt wurden
  Migrationen, Seed und `rls_test.sql` ersatzweise gegen PGlite (Postgres als WASM) ausgeführt, Anweisung für Anweisung wie
  `psql`. Vor dem Einspielen in Supabase trotzdem einmal `bash tools/test-db.sh` auf einem Rechner mit Postgres laufen lassen.

## Projekt löschen (Migration 0011)

- **Ausnahme von "nie löschen":** Bisher galt für Projekte Storno statt Löschen (Migration 0004). Das bleibt der Normalfall.
  Für Fehlanlagen und Testprojekte gibt es jetzt "Projekt löschen …" im Menü "…" der Projektseite, nur für Admins, mit
  Bestätigung durch Eintippen des Bauherrn-Namens.
- **Eine Funktion statt neuer Löschrechte:** `delete_project(p_id)` läuft mit den Rechten des Eigentümers und prüft selbst,
  dass ein Admin aufruft. Es gibt weiterhin kein DELETE-Recht auf `projects`, `activities`, `invoices` oder `bauherren`;
  auch ein Admin kann nicht direkt in den Tabellen löschen.
- **Was mitgeht:** Schritte, Rechnungen, Dokumente, Aufgaben, Aktivitäten, Projektbeteiligte, Zuweisungen und Regeln des
  Agenten (über die Fremdschlüssel), Entwürfe zu diesem Projekt (ausdrücklich), der Bauherr-Kontakt, wenn er an keinem
  anderen Projekt hängt. Mails und Anhänge des Posteingangs bleiben, ihr Verweis auf das Projekt wird geleert.
- **Dateien:** Die Funktion gibt die Speicherpfade zurück, die App entfernt die Dateien danach über die Storage-API.
  Schlägt das fehl, sind die Zeilen trotzdem gelöscht; die App meldet, wie viele Dateien liegen geblieben sind (sie sind
  dann ohne Projekt für niemanden außer Admin und Mitarbeiter erreichbar und lassen sich im Dashboard entfernen).
- **Kein Protokolleintrag:** Die Aktivitäten des Projekts werden mitgelöscht, ein eigener Eintrag entsteht nicht. Wer wann
  gelöscht hat, steht damit nirgends in der App. Vor dem Löschen echter Projekte: `npm run export:backup`.
- **Der Posteingangs-Agent löscht weiterhin nie etwas** (CLAUDE.md). Die Funktion ist nur aus der Oberfläche erreichbar.

## Urlaub und Krankheit, Termine diese Woche (Migration 0012)

- **Regeln in der Datenbank:** Wer was darf, steht in Zeilenregeln, Spaltenrechten und einem Trigger
  (`abwesenheiten_regeln`). Der Browser kann weder Status noch Werktage noch die Entscheidung setzen. Die Oberfläche und
  das Demo-Repo prüfen dieselben Regeln nur, um früh Hinweise zu geben.
- **Werktage zweimal, einmal maßgeblich:** `src/lib/abwesenheit` (Anzeige) und die SQL-Funktionen `ostersonntag`,
  `bw_feiertag`, `werktage` (maßgeblich). Beim Bau wurden beide über 2922 Tage und 402 Zeiträume verglichen.
- **Selbst-Genehmigung** ist per Trigger verboten, auch für Admins. Die Rollenprüfung (`check:roles`) legt dafür
  Testanträge im Jahr 2099 an und lehnt bzw. zieht sie wieder zurück, statt echte Anträge anzufassen.
- **Kalender ohne Grund:** Nicht-Admins bekommen über `kalender_abwesenheiten` nie die Art, und offene Krankmeldungen
  enden dort heute. Die Tabelle selbst gibt Mitarbeitern nur die eigenen Zeilen.
- **Resttage sind eine Warnung, kein Verbot:** Ein Antrag über die Resttage hinaus lässt sich stellen (der Anspruch des
  neuen Jahres fehlt oft noch); entscheiden muss ohnehin ein Admin. Gerechnet wird je Jahr getrennt.
- **Demo-Abwesenheiten in der echten Datenbank** hängen an den vorhandenen Konten und tragen `is_demo`.
- **Termine diese Woche** sind reine Demo-Daten hinter der Schnittstelle `TermineQuelle`. Die Karte ist nur für Admin und
  Mitarbeiter sichtbar. Farbpunkte je Art nutzen vorhandene Tokens; die Art steht zusätzlich in Legende und Tooltip.
- **Demo-Modus:** Je Rolle gibt es eine erfundene Person ("ich" als Admin ist Mehmet Cetin, als Mitarbeiter Jana Albrecht),
  damit sich die Sichten zeigen lassen.


## Projektverlauf in der Projektliste, Darstellung hell/dunkel (Migration 0016)

- **Keine zweite Tabelle:** Den Verlauf gab es schon als `activities` (0002, unveränderlich und unlöschbar). 0016 ergänzt
  `details jsonb` und ändert die Regeln, statt eine `project_history` daneben zu stellen. Die Benutzer-ID steht in `actor_id`.
- **Lesen wie das Projekt:** Admin und Mitarbeiter alles, Freiberufler nur zugewiesene Projekte und dort keine Einträge zu
  Rechnungen und Aufgaben (die sehen sie auch sonst nicht). Der Reiter "Aktivität" im Projekt ist deshalb jetzt auch für
  Freiberufler und im Pilot sichtbar.
- **Schreiben nur über die Datenbank:** Direktes Einfügen über die Daten-API lehnt die Zeilenregel ab. Die App schreibt über
  `log_activity` (nur Admin und Mitarbeiter, keine Dokument- oder Agent-Einträge) und `log_document_event` (Öffnen und
  Herunterladen, jede Rolle mit Zugriff). Dokument abgelegt/entfernt, Statuswechsel und Zuweisungen schreiben Trigger.
  Name und Benutzer setzt immer die Datenbank. `create_project`, `update_project` und `resolve_review` laufen mit den
  Rechten des Aufrufers und schreiben weiter selbst; deshalb bleiben INSERT-Recht und Zeilenregel. Ein Trigger
  (`activities_only_from_functions`) lehnt jedes Einfügen eines angemeldeten Benutzers ab, das nicht aus einer dieser
  drei Funktionen kommt (Aufrufkette `PG_CONTEXT`); ein INSERT über die Daten-API hat keine davon. Eine neue Funktion,
  die mit den Rechten des Aufrufers in `activities` schreibt, muss dort in die Liste (sonst scheitert ihr Eintrag). Der erste Versuch mit
  `ALTER FUNCTION … SET abm.verlauf` scheiterte bei Supabase an fehlenden Rechten (eigene Parameter nur für Superuser).
- **Ohne Anmeldung kein Dokument- oder Statuseintrag:** Seed, Excel-Import und Demo-Daten erzeugen sonst lauter
  "System"-Einträge. Zuweisungen werden immer protokolliert (aus `konten:anlegen` als "System").
- **Nicht protokolliert:** Dokument löschen gibt es in der App nicht (nur mit dem ganzen Projekt); der Trigger dafür greift
  erst, wenn das einmal kommt. Umbenennen oder Verschieben eines Dokuments erzeugt noch keinen Eintrag.
- **Laden erst beim Aufklappen:** Die Projektliste lädt je aufgeklappter Zeile die letzten 10 Einträge
  (`Repo.projectHistory`), nicht den Verlauf aller Projekte.
- **Darstellung pro Browser:** Hell, Dunkel oder System, gespeichert in `localStorage` (`abm.darstellung`). Ein Profil pro
  Benutzer gibt es in der Datenbank nicht (der Name steht bei der Rolle), deshalb nur lokal. Gesetzt wird das Attribut
  `data-theme` vor dem ersten Rendern durch `public/theme-init.js`: eine eigene Datei, weil die Content-Security-Policy
  keine Inline-Skripte erlaubt. Kontrast beider Farbsätze prüft `src/styles/contrast.test.ts`.
- **Einstellungen im Pilot für alle Rollen:** Die Darstellung ist persönlich. Bürodaten sehen weiterhin nur Admin und
  Mitarbeiter. Ändern dürfen sie seit Migration 0025 ebenfalls Admin und Mitarbeiter (Wunsch von ABM: die Büroleitung
  ist Mitarbeiterin); die ABM-Nummernkreise ändern weiterhin nur Admins.


## ABM-Nr. mit Nummernkreis, Spalten der Projektliste (Migration 0017)

- **Format:** vier Ziffern (Nummernkreis der Hausbaufirma), Bindestrich, laufende Nummer ohne führende Nullen und mit
  beliebiger Länge (8161-1588, 8185-633, 8260-321). Regeln in `src/lib/abmNr.ts`. Falsches Format und führende Nullen
  sind im Formular ein Fehler, ein unbekannter Nummernkreis nur ein Hinweis.
- **Keine Tabelle `hausbaufirmen`:** Den Nummernkreis gab es schon als `companies.number_prefix` (0001, bisher leer). Dieselbe
  Firma steuert Verkäufer, Filter und Planungsprotokoll; eine zweite Tabelle hätte die Zuordnung doppelt gehalten. 0017
  trägt 8161/8185/8260 ein, prüft vier Ziffern und Eindeutigkeit. Pflegen dürfen nur Admins (Einstellungen); Mitarbeiter
  legen Firmen weiter nur mit Namen an. Eine Firma hat genau einen Nummernkreis.
- **Eindeutig:** Index über Nummernkreis und Nummer als Zahl (8260-041 = 8260-41), nur für Werte im gültigen Format, auch
  über stornierte Projekte hinweg. "Bauvoranfrage" (so speichert die App Bauvoranfragen) und Altwerte bleiben erlaubt.
  Bestand vor 0017 geprüft: keine Dubletten; 38 Demo-Projekte haben noch führende Nullen (nicht geändert). Beim Bearbeiten
  prüft die App die ABM-Nr. nur, wenn sie sich ändert, damit Altwerte andere Änderungen nicht blockieren.
- **Vorschlag:** höchste Nummer des Nummernkreises + 1, als Zahl verglichen. Wird eine Firma gewählt und ist die ABM-Nr.
  leer (oder noch der letzte Vorschlag), trägt die App den Vorschlag ein. Wird eine Nummer eingegeben und fehlt die Firma,
  setzt sie die Firma des Nummernkreises. Passen beide nicht zusammen, steht das unter dem Feld (mit "übernehmen").
  Auf der Projektseite steht die ABM-Nr. deshalb jetzt in der Kachel "Projektdaten" neben der Hausbaufirma.
- **Spalten der Projektliste:** Alle Felder gab es schon (Verkäufer, Architekt, Planer als Teammitglied mit Kürzel,
  Bauort, Baubetreuung als Freitext, die fünf Excel-Termine als Schritte in `project_steps`); keine neue Spalte in der
  Datenbank. Auswahl und Reihenfolge pro Benutzer nur im Browser (`abm.projekte.spalten.v2.<Benutzer-ID>`), weil es kein
  Nutzerprofil in der Datenbank gibt. Drag-and-drop mit nativem HTML5 (kein Paket), dazu Auf/Ab-Knöpfe für Tastatur und
  Handy (Touch kennt kein HTML5-Drag). Pfeil links und "Projekt öffnen" rechts sind nicht wählbar und bleiben beim
  horizontalen Scrollen stehen, ebenso die erste gewählte Spalte.


## Projektliste wie die Excel, Bundesland, Gruppierung (Migration 0018)

- **Spalten = Excel:** Standard sind die 14 Spalten der Excel-Projektliste in deren Reihenfolge (Anzahl Projekte,
  Fertighausfirma, ABM-Nr., Bauherrschaft, Bundesland - Bauort, Verkäufer, Architekt, Planer, Plan-Gespräch, Übergabe
  Baugesuch, ABM-Vertrag – versendet, ABM-Vertrag – zurück, Baugenehmigung, Baubetreuung), dahinter die
  Fertighausfirma-Nr. (= Hausbau-Nr.). "Bundesland" und "Bauort" einzeln sind wählbar, aber aus. Status, Schritte,
  Nächste Aufgabe und Warnung stehen nicht mehr in der Liste (Daten bleiben, Projektseite zeigt sie). Gespeichert unter
  `abm.projekte.spalten.v3.<Benutzer-ID>`; v3, damit alle einmal den Excel-Standard bekommen.
- **Anzahl Projekte:** laufende Nummer der angezeigten Zeilen, über Gruppen hinweg (wie in der Excel, die über die
  Monate durchzählt), bleibt beim Einklappen gleich. Nicht gespeichert.
- **Bundesland:** neue Spalte `projects.bundesland` (Kürzel, 16 Werte, optional). Es gab schon `bauherren.site_state`
  (0013, Freitext fürs Planungsprotokoll), das liegt aber bei den Kontaktdaten und ist für Freiberufler gesperrt; die
  Listenspalte brauchen alle Rollen. 0018 belegt den Bestand aus `site_state` vor, wenn dort ein Landesname oder Kürzel
  steht. In den Formularen schlägt die App das Land vor (Landesname beim Bauort, sonst PLZ des Bauorts beim Bauherrn,
  sonst eine PLZ im Feld Bauort); die PLZ-Zuordnung ist eine Näherung (Leitregionen, Ausnahmen um Ulm/Neu-Ulm).
- **Datentypen aus der Excel:** Termine sind Datumswerte (wie bisher in `project_steps`). Baubetreuung ist Freitext
  ("3.1+3.2", Namen), bleibt Text. Planer und Architekt sind Teammitglieder mit Kürzel (bisher schon), die Liste zeigt das
  Kürzel. Der Bauort enthält in der Excel weder PLZ noch Bundesland.
- **Gruppierung:** Knopf "Gruppierung" (Keine, Monat, Jahr, Fertighausfirma, Bundesland, Planer, Architekt, Verkäufer),
  je Benutzer im Browser gespeichert (`abm.projekte.gruppierung.v1.<Benutzer-ID>`); "Keine" entfernt den Eintrag. Ersetzt
  den alten Haken "Nach Eingangsmonat gruppieren" (URL-Parameter `gruppe=monat`). Monat/Jahr nach wählbarem Datum,
  Standard Plan-Gespräch: In der Excel fällt es bei 114 von 123 Projekten in den Monat der Monatsüberschrift; die
  übrigen Termine liegen meist später. "Anlage des Projekts" nimmt den Eingangsmonat (ein Anlagedatum führt die App
  nicht im Projekt). Gruppen: neueste zuerst bzw. alphabetisch, Restgruppe ("Ohne Datum" …) am Ende, Kopf mit Anzahl,
  einklappbar; die Sortierung gilt innerhalb der Gruppen.
- **Freiberufler:** sehen Hausbaufirmen und Verkäufer nicht (Stammdaten, seit 0001); in ihrer Liste stehen dort "–".


## Neues Projekt aus mehreren Dokumenten (Migration 0019)

- **Erst speichern, dann auslesen:** Jede Datei wird als Zeile in `project_draft_files` und im Entwurfsspeicher
  abgelegt, bevor sie ausgelesen wird. So bleibt eine Datei auch dann erhalten (und wird mit dem Projekt abgelegt),
  wenn die Auslesung scheitert. Eigene Tabelle statt JSON im Entwurf: Kosten lassen sich je Datei und damit je Projekt
  zuordnen, und die Zugriffsregel ist dieselbe wie bei Entwürfen (nur Admin und Mitarbeiter, nur offene Entwürfe).
- **Seitenbilder statt PDF:** Die Funktion bekommt je Dokument die ersten zwei Seiten als Bild (1568 px, JPEG 85),
  nicht das PDF. Das hält jede Anfrage weit unter 32 MB, unabhängig von der Dateigröße (bis 30 MB), und kostet je Seite
  nur das Bild statt Bild plus extrahiertem Text. Weitere Seiten nur auf Wunsch, je eine; gelesene Seiten stehen in
  der Prüfmaske (keine stille Kürzung).
- **Schema je Art** statt eines großen Schemas: Die Antwort bleibt an das kleine, flache Schema gebunden; welche
  Felder je Art zählen, stehen in der Anweisung, und die Funktion sowie die App verwerfen alles andere.
- **Konflikte:** Abweichende Werte muss der Mensch auflösen, bevor das Projekt angelegt wird; vorbelegt ist der Wert
  aus dem für das Feld verlässlicheren Dokument (Bauherr aus dem Werkvertrag, Grundstück aus dem Vermesservertrag).
  Wer das Feld von Hand ändert, hat damit ebenfalls entschieden.
- **Zähler pro Dokument:** jedes Dokument ein Aufruf, also eine Zeile in `extraction_log`. Das Limit von 20 je Person
  und Tag zählt damit Dokumente; ein Nachlesen einer Seite oder ein erneutes Auslesen zählt ebenfalls.
- **Ordner:** Baugrundauftrag nach "10 Bodengutachten"; für die Honorarvereinbarung gibt es keinen Ordner in der
  Vorlage, deshalb vorläufig "00 Verträge".
- **"Nicht angemeldet" in der Prüfmaske:** Mit frischer Anmeldung nicht nachstellbar (Funktion antwortet korrekt).
  Ursache ist eine fehlende oder abgelaufene Sitzung im Browser: supabase-js schickt mit dem neuen Publishable key dann
  gar kein Token mit. Die App frischt die Sitzung vor dem Aufruf auf, versucht es bei 401 einmal erneut und meldet sonst
  "Anmeldung abgelaufen, die Dateien bleiben im Entwurf". Die Funktion unterscheidet jetzt "keine Sitzung" und
  "abgelaufen".

## Bis zu vier Bauherren, Projektdialog bleibt offen (Migration 0023)

Anlass: Testtermin vom 04.11.2026.

- **Dritter und vierter Bauherr** als Spalten bei den Kontaktdaten (`bauherren.name3/phone3/email3`, `name4/phone4/email4`),
  genau wie der zweite. Damit gilt dieselbe Zugriffsregel (Freiberufler sehen sie nie), und alle Wege (Anlegen, Bearbeiten,
  Entwürfe) funktionieren unverändert. Mehr als vier Bauherren würde eine weitere Migration brauchen; das ist derzeit nicht gefordert.
- **Felder erscheinen auf Knopfdruck** (heute „Bauherr 3 hinzufügen“). Ausgefüllte Bauherren bleiben immer sichtbar
  (`weitereSichtbar`), auch beim Fortsetzen eines Entwurfs. Die Auslesung aus Verträgen füllt weiter nur den ersten und zweiten.
- **Planungsprotokoll:** alle Namen in einer Zeile („A, B und C“); die Schrift des Felds passt sich der Länge an.
- **Klick neben den Dialog** schließt „Neues Projekt“ bzw. „Neue Anfrage“ nicht mehr (`keepOpenOnOutsideClick`), weil sonst
  alle Eingaben verloren gingen. Andere Dialoge schließen weiter wie gehabt. Schließen-Knopf, Abbrechen und Escape bleiben.

## Vorname und Nachname je Bauherr (Migration 0024)

Anlass: Wunsch von ABM, Bauherren als „Bauherr 1: Vorname, Nachname / Bauherr 2: Vorname, Nachname“ zu erfassen.

- **Getrennt gespeichert** (`bauherren.vorname/nachname`, `vorname2/nachname2` bis `vorname4/nachname4`), bei den
  Kontaktdaten wie die übrigen Bauherren-Felder: Freiberufler sehen sie nie.
- **`name`, `name2` … bleiben** der ganze Name. Die App bildet ihn beim Speichern aus Vorname und Nachname
  (`namenErgaenzen`). Planungsprotokoll, Suche, Anzeige und Excel-Import funktionieren damit unverändert.
- **Projektname = Nachname von Bauherr 1.** Das eigene Feld „Bauherr (Nachname)“ entfällt im Dialog und in der
  Kachel „Projektbeteiligte“. Ändert jemand den Nachnamen von Bauherr 1, ändert sich der Projektname mit.
- **Bestand wird nicht umgeschrieben.** Ältere Einträge haben nur den ganzen Namen. Das Formular schlägt eine Teilung vor
  (bekannter Nachname, „Nachname, Vorname“, sonst letztes Leerzeichen; „Familie“, „Herr“, „Frau“ fallen weg). Gespeichert
  wird sie beim nächsten Speichern der Kachel „Kontakt Bauherr“: aus „Familie Nagel“ wird dann „Nagel“ (Wunsch von ABM:
  kein „Familie“ mehr, nur Vorname und Nachname). Demo- und Testdaten nutzen erfundene Vornamen.
- **Bauherr 2 steht immer im Formular**, Bauherr 3 und 4 auf Knopfdruck. Telefon und E-Mail stehen beim jeweiligen
  Bauherrn; die Wohnanschrift bleibt eine (die von Bauherr 1) – seit Migration 0033 mit einer Ausnahme für Bauherr 2, siehe unten.
- **Firmen als Bauherr:** Firmenname ins Feld Nachname, Vorname leer lassen.

## Anfrage aus einer Mail (.eml)

Anlass: Verkäufer schicken Anfragen per Mail (Nachricht plus Unterlagen); bisher wurde die Mail als .eml gespeichert und
später von Hand durchgesehen.

- **Gelesen wird im Browser** (`src/lib/mail/eml.ts`, Bibliothek `postal-mime`, MIT-0, ohne weitere Abhängigkeiten). Die Mail
  geht an keinen Dienst; nur die auslesbaren Anhänge laufen wie hineingezogene Dokumente durch die KI-Auslesung.
- **Übernommen werden:** Nachricht (mit Von, Datum, Betreff) ins Feld „Nachricht des Verkäufers“, Eingangsmonat aus dem
  Sendedatum, Hausbaufirma und Verkäufer aus dem Absender. Ist schon eine Firma gewählt, bleibt sie.
- **Absender-Abgleich ohne KI** (`matchSender`): genaue Adresse eines Verkäufers; sonst die Firma über die Domain (Verkäufer
  mit derselben Domain, oder der Firmenname ohne Rechtsform steckt in der Domain, z. B. „musterhaus.de“ → „Musterhaus
  GmbH“; nie bei Freemail). Der Verkäufer dann über den Namen (Anzeigename und Adresse, „Nachname, Vorname“ und Umlaute
  egal; alle Namensteile oder eindeutiger Nachname). Fehlt er in den Stammdaten, bietet die Prüfmaske „… als Verkäufer
  anlegen“ an. Grund: Aus dem Excel-Import haben Verkäufer meist keine Mail-Adresse. Die Adresse wird beim Anlegen nicht
  gespeichert (dafür fehlt das Einfügerecht auf `salespeople.email`; bei Bedarf eigene Migration).
- **Bauherr und Baugrundstück aus dem Mailtext** über die Edge Function (Modus Mail, `docs/vertrag-extraktion.md`), parallel
  zu den Anhängen. In der Prüfmaske stehen die Werte mit der Quelle „aus der Mail“; widersprechen sie einem Anhang, wählt
  der Mensch. Im Demo-Modus erkennt eine einfache Regel im Browser Flurstück, Straße mit Ort und „Familie …“.
- **Anhänge:** PDF, DOCX und Bilder bis 30 MB werden ausgelesen und je Dokumentart abgelegt (wie bisher). Andere erlaubte
  Dateien (z. B. Excel) und die Mail selbst kommen beim Anlegen nach „02 Schriftverkehr/02 Schriftverkehr mit Hausbaufirma“
  (ohne Datumsunterordner). CAD und ausführbare Dateien werden nicht übernommen (wie überall), kleine Inline-Bilder unter
  20 KB gelten als Signatur. Weitergeleitete Mails werden mitgelesen.
- **Die Mail liegt nur im Dialog**, nicht im Entwurf. Wer „Später weitermachen“ wählt, zieht die .eml beim Fortsetzen erneut
  hinein; schon vorhandene Anhänge werden dann nicht doppelt hinzugefügt, die Nachricht nicht doppelt eingetragen.
- **Outlook-Format .msg** (klassisches Outlook) wird nicht gelesen (anderes, binäres Format); der Dialog sagt das. Die Mail im
  Browser-Postfach bzw. im neuen Outlook als .eml herunterladen.

## Anfrage ohne Bauherr (Migration 0026)

Anlass: Verkäufer fragen oft erst einen Bauplatz an (Prüfung Bebauungsplan), ein Bauherr steht noch nicht fest. Bisher
war der Nachname von Bauherr 1 Pflicht, auch in der Datenbank.

- **Nachname bei Anfragen freiwillig** (Rückmeldung ABM: bei Anfragen ist der Bauherr praktisch nie bekannt). Leer
  gelassen heißt die Anfrage vorläufig wie der Bauort, ohne Bauort „Anfrage <Firma> <Datum>“ (`anfrageOhneBauherr`).
  Bei Anfragen gibt es damit keine Pflichtfelder. Bei Projekten bleibt der Nachname Pflicht.
- **Kennzeichen `projects.bauherr_offen`** statt eines leeren Namens: `bauherr_label` bleibt Pflicht, Liste, Suche und
  Titel funktionieren unverändert. Der Projektname gilt dann nicht als Nachname: „Kontakt Bauherr“ schlägt ihn nicht vor,
  und `set_project_bauherr` speichert ihn nicht als Namen des Bauherrn (sondern „Bauherr noch offen“, nur wenn Kontaktdaten
  ohne Namen eingetragen werden).
- **Bauherr eintragen** (Kontakt Bauherr, Nachname) benennt die Anfrage um; ein Trigger nimmt dabei das Kennzeichen weg.
- **Als Projekt annehmen geht erst mit Bauherr:** Constraint in der Datenbank (Status nur `anfrage` oder `storno`, solange
  der Bauherr offen ist), dazu eine verständliche Meldung im Frontend. Absagen geht auch ohne Bauherr.
- Die Aufgabe „Fehlende Angaben nachfragen“ nennt den fehlenden Bauherrn nicht; das Kennzeichen „Bauherr offen“ steht
  dafür im Kopf der Anfrage.

## Anfrage-Nummer und Ablauf der Anfrage (Migration 0027)

Anlass: Wunsch von ABM. Anfragen sollen nicht schon eine ABM-Nr. aus dem Nummernkreis belegen und einen eigenen, kurzen
Ablauf haben.

- **Anfrage-Nummer `A-<Kürzel>-<Nummer>`**, z. B. A-SH-12. Laufende Nummer je Kürzel ab 1, ohne führende Nullen
  (wie bei der ABM-Nr.), gezählt über alle Projekte mit dieser Form (auch angenommene und abgesagte). Eindeutig je Kürzel,
  in der Datenbank wie in der App. Das Format gilt auch nach dem Annehmen weiter; eine ABM-Nr. vergibt die App dabei nicht
  von selbst.
- **Kürzel der Hausbaufirma** (`companies.kuerzel`, ein bis vier Großbuchstaben, eindeutig), pflegen nur Admins unter
  Einstellungen, Hausbaufirmen. Die Migration belegt LH (Living Haus), SH (Schwabenhaus) und BZ (Bien-Zenker) vor, nur wenn
  der Name genau eine Firma trifft. Ohne Kürzel gibt es keinen Vorschlag, der Dialog sagt warum.
- **Ablauf der Anfrage:** Anfrage eingegangen, Bearbeitet, Beauftragt. Eigene Schritte der Stufe „Anfrage“ in
  `step_definitions` (vor allen Projektschritten); die App führt sie getrennt (`Dataset.anfrageSteps`), Pipeline,
  Projektliste, Dashboard und Warnungen sehen nur die Projektschritte.
- **Automatisch:** „Anfrage eingegangen“ beim Anlegen, „Beauftragt“ beim Annehmen als Projekt (Trigger). Wer „Beauftragt“
  im Ablauf einträgt, nimmt die Anfrage damit an (mit der Prüfung auf den Bauherrn). Danach zeigt die Seite den Ablauf
  des Projekts.
- **Kein Planungsprotokoll** bei Anfragen: der Reiter erscheint erst nach dem Annehmen.

## Seite 1 des Planungsprotokolls: Gemeinde und Baugrundgutachter (Migration 0029)

Auskunft ABM (10.11.2026): Vermesser kommt aus den Mails, Baugrundgutachter ist meist dasselbe Büro (bei allen Hausbaufirmen),
den Kellerbauer legt die Hausbaufirma später fest, die Gemeinde ergibt sich aus dem Bauort.

- **Standard-Baugrundgutachter in den Bürodaten** (Einstellungen, eigene Karte): Name, Anschrift, Tel., Mobil, E-Mail. Hat ein
  Projekt keinen eigenen Baugrundgutachter, steht der Standard im Protokoll. Ein Eintrag im Projekt geht immer vor. Die Daten
  stehen nur in der Datenbank, nicht im Repo. Ändern Admin und Mitarbeiter wie die übrigen Bürodaten (0025).
- **Bürodaten speichern auch Mitarbeiter im Echtbetrieb:** `supabaseRepo.saveBueroDaten` prüfte noch auf Admin, obwohl die
  Datenbank seit 0025 Mitarbeiter zulässt. Jetzt wie im Demo-Modus.
- **Gemeinde aus dem amtlichen Anschriftenverzeichnis** (statt Website-Suche): Zuordnung über den Gemeindeschlüssel aus der
  Standortanalyse, Tabelle in der Edge Function (`verwaltungen.ts`, ca. 380 KB), nicht im Frontend-Bundle. Wikidata kennt die
  Websites, aber kaum Telefon und E-Mail; das Protokoll hat für eine Website kein Feld.
- **Übernahme in derselben Bestätigung wie die Standortangaben** („Alle übernehmen“), nicht still beim Öffnen.
- **Formular „Angaben für Seite 1“ speichert nur geänderte Rollen** und lädt neue Daten nach, solange nichts bearbeitet ist.
  Vorher hätte ein beim Öffnen geladenes Formular eine danach übernommene Gemeinde beim Speichern wieder gelöscht.
- **Kellerbauer und Erdbauer** bleiben Handeingabe. **Vermesser aus Mails** ist noch offen (docs/offene-fragen.md).

## Seite 1 des Planungsprotokolls: feste Feldregeln (Absprache ABM, 11.11.2026)

Ziel: Seite 1 per Knopfdruck vollständig. Regeln in `src/lib/planungsprotokoll/daten.ts`, Tests in `planungsprotokoll.test.ts`.

- **Architekt:** nur die Bürodaten (Büroname, Anschrift, Tel., Mobil, E-Mail), keine Personennamen. Der Sachbearbeiter im
  Projekt wirkt nicht mehr aufs Protokoll; der Abschnitt ist aus dem Formular entfernt (gespeicherte Einträge bleiben).
- **Vermesser und Baugrundgutachter:** immer der Standard aus den Bürodaten (derzeit Clayton), auch wenn im Projekt ein
  anderer steht (z. B. aus dem Vermesservertrag). Nur ohne Standard gilt der Eintrag im Projekt. Die Zusammenfassung nennt
  „Vermessungsbüro variiert (Vermesservertrag)“ und „Vermesser immer Clayton“; entschieden: immer Clayton.
- **Kellerbauer/Bodenplatte:** die Hausbaufirma des Projekts (nur der Name, die Stammdaten haben keine Anschrift). Ein Eintrag
  im Projekt geht vor, insbesondere „Bauseits“ (Knopf im Formular) bei Kauf ohne Keller/Bodenplatte laut Bauvertrag.
  „Bauseits“ ist ein normaler Eintrag der Rolle Kellerbauer, keine eigene Spalte: so braucht es keine Migration, und die
  Vertragsauslesung kann ihn später genauso setzen.
- **Erdbau:** „nicht bekannt“, solange im Projekt keiner steht.
- **Gas und Fernwärme:** bleiben immer leer. Sie sind gar nicht mehr zugeordnet (FB-22: 45 statt 51 Felder), damit der
  Stand „x von y Feldern“ sie nicht als fehlend zählt.
- **Schwabenhaus Seite 2:** Strom, Wasser und Abwasser werden wie der Schornsteinfeger mitbefüllt (Name und Anschrift getrennt,
  ein Telefonfeld: Festnetz, sonst Mobil). Bei FB-22 stehen sie ohnehin auf Seite 1.

## Bauamt, Wasser, Abwasser und Strom vorschlagen (Migration 0030, Edge Function versorger-suche)

Absprache ABM 11.11.2026: Genehmigungsbehörde, Wasser und Abwasser „per Google bzw. KI ermitteln“, Strom über die
Westnetz-Abfrage „Bin ich im Netzgebiet?“.

- **KI mit Websuche** (Anthropic, Modell wie bei der Auslesung `claude-sonnet-5-5`, änderbar mit `VERSORGER_MODEL`), nur
  offizielle Seiten, nichts erfinden: fehlende Telefonnummern bleiben leer. Antwort je Rolle mit Quelle und Sicherheit
  (offizielle Angabe, abgeleitet, unsicher). Knopf „Behörden und Versorger ermitteln“ in „Angaben für Seite 1“.
- **Immer Vorschlag:** vorgewählt nur Rollen, die im Formular leer sind, und nie unsichere Treffer. „Übernehmen“ füllt das
  Formular, gespeichert wird mit „Angaben speichern“.
- **Datensparsam:** an den KI-Dienst gehen nur PLZ, Ort, Ortsteil und Bundesland des Bauorts, keine Namen, keine Straße.
  Schlüssel nur in der Funktion. Abschalten mit `VERSORGER_SUCHE_ENABLED=false`.
- **Kosten:** Zwischenspeicher je Ort 180 Tage, höchstens 20 Suchen je Person und Tag, jede Suche mit Tokens, Anzahl der
  Websuchen und geschätzten Kosten in `versorger_abrufe` (nur Admins lesen; schreiben nur die Funktion).
- **Strom ohne automatische Westnetz-Abfrage:** westnetz.de steht hinter einem Cloudflare-Bot-Schutz; den umgeht die App
  nicht. VNBdigital (Portal aller Verteilnetzbetreiber) hat keine öffentlich dokumentierte Schnittstelle. Deshalb sucht die
  KI auch den Stromnetzbetreiber; zum Gegenprüfen öffnen zwei Knöpfe Westnetz bzw. VNBdigital und kopieren die Bauadresse.
- **Schwabenhaus:** Strom, Wasser und Abwasser stehen dort auf Seite 2 und werden mitbefüllt (siehe oben).

### Wasserhärtebereich (Besprechung 28.11.2026)

- **Quelle:** dieselbe KI-Websuche. Beim Wasserversorger fragt sie die Gesamthärte am Bauort mit ab (°dH, bei mehreren
  Versorgungszonen die des Ortsteils, nur offizielle Seiten, mit Quelle). Eine amtliche Schnittstelle dafür gibt es nicht.
- **Bereich aus den °dH**, nicht aus dem Wort auf der Seite. Grenzen wie in den Vorlagen (`HAERTE_GRENZEN_DH`): weich unter 8,4,
  mittel bis 14, hart bis 21,3, darüber sehr hart. „Sehr hart“ kennt nur FB-22 (Seite 8, Kästchen 8.01 bis 8.04); Schwabenhaus
  (Seite 9, Radio `Trinkwasserbereich`) kreuzt dann „hart“ an. Reicht eine Spanne über eine Grenze, bleibt der Bereich offen
  und muss gewählt werden.
- **Übernahme:** eigene Zeile im Vorschlag, der Bereich lässt sich ändern oder ohne Fund von Hand wählen. Vorgewählt nur mit
  eindeutigem Bereich, wenn die Quelle den Wert für genau diesen Ort nennt (`sicher`, sonst Marke „unsicher“, z. B. nur der
  Vorlieferant), und solange noch keine Härte gespeichert ist. Anders als die Rollen wird sie beim Übernehmen sofort
  gespeichert, und zwar in `standort_angaben` unter `wasserhaerte` (keine neue Tabelle, keine Migration). Von dort kommt das
  Kreuz ins PDF; die Karte „Standortangaben“ zeigt sie unter „Übernommen“.
- **Zwischenspeicher:** Ergebnisse von vor dem 29.11.2026 kennen keine Härte und werden beim nächsten Aufruf neu gesucht
  (einmalig eine bezahlte Suche je Ort). „Gesucht, nichts gefunden“ wird wie bisher 180 Tage gemerkt.

## Vertrag nachträglich auslesen, Keller/Bodenplatte bauseits

Anlass: Der Vermesservertrag kommt oft erst, wenn das Projekt längst angelegt ist. Bisher ließ er sich nur in die
Dokumente hochladen; Flurstück, Flur, Gemarkung und Bauadresse mussten von Hand übertragen werden.

- **Bereich „Vertrag nachträglich auslesen“** im Reiter Planungsprotokoll und im Reiter Dokumente (nur Admin und
  Mitarbeiter, `src/pages/project/VertragNachtraeglich.tsx`). Dieselbe Auslesung wie beim Anlegen (Mock im Demo-Modus,
  sonst Edge Function `extract-project`), die Dokumentart erkennt die Auslesung, der Mensch kann sie ändern.
- **Vergleich statt Formular** (`src/lib/extract/nachtraeglich.ts`): je Feld der Wert im Projekt neben dem ausgelesenen.
  Leere Projektfelder sind vorgewählt, abweichende vorhandene Werte nicht (als „weicht ab“ markiert), gleiche Werte stehen
  nur als Hinweis darunter und werden nie geschrieben. Als gleich gilt auch eine andere Schreibweise (Bauort mit PLZ,
  „Flur 3“ = „3“, „Flst. 1234/5“ = „1234/5“, getrennte Bauadresse = eine Zeile, Telefon ohne Leerzeichen).
- **Übernehmen** schreibt nur die gewählten Felder über `repo.updateProject` (Verlaufseintrag wie beim Bearbeiten) und legt
  die Datei über `repo.fileContract` im Ordner ihrer Art ab (Vermesservertrag → „04 Vermesser“), mit Vertragsdatum usw.
  als Metadaten. Liegt dort schon eine Datei gleichen Namens, ist die Ablage nicht vorgewählt. Keine Migration.
- **Bauadresse** schreibt die eine Zeile und die getrennten Bauort-Felder (Straße, PLZ, Ort), wenn sie eindeutig
  aufteilbar ist. Bauherr 1 im Projekt nur mit Nachname: der volle Name aus dem Vertrag gilt als Ergänzung (vorgewählt).
- **Vermesser:** Name und, soweit ausgelesen, Anschrift, Telefon und E-Mail des Büros (neue Felder `vermesserAnschrift`,
  `vermesserTelefon`, `vermesserEmail`, nur im Vermesservertrag). Gleicher Vermesser: nur fehlende Kontaktangaben werden
  ergänzt. Im Planungsprotokoll steht beim Vermesser der Standard aus den Bürodaten; der ausgelesene wird trotzdem am
  Projekt gespeichert. Neues Feld `flur` (Nummer der Flur, getrennt vom Flurstück) für Vermesservertrag, Baugrundauftrag,
  Honorarvereinbarung und Mail.
- **Keller/Bodenplatte bauseits** (Feld `kellerBauseits`, nur Werkvertrag): „ja“ nur, wenn der Vertrag ausdrücklich
  Keller bzw. Bodenplatte als bauseits, Eigenleistung oder nicht im Leistungsumfang nennt; sonst bleibt das Feld leer
  (nie „nein“). App und Edge Function verwerfen jeden anderen Wert. Folge: Beteiligter „Kellerbauer“ mit Namen „Bauseits“.
  Beim Anlegen aus einem Vertrag wird er nach dem Anlegen eingetragen (die Prüfmaske nennt das am Werkvertrag); beim
  nachträglichen Auslesen ist er nur vorgewählt, solange kein anderer Kellerbauer eingetragen ist.
- Die Konstante `KELLER_BAUSEITS` in `nachtraeglich.ts` hat denselben Text wie `BAUSEITS` aus den festen Feldregeln des
  Planungsprotokolls (`src/lib/planungsprotokoll/daten.ts`, paralleler Zweig); nach dem Zusammenführen dorthin verweisen.

- **Noch offen** (nächste Schritte): Bauamt, Wasser und Abwasser per KI-Suche vorschlagen, Strom über VNBdigital (Westnetz.de
  ist durch einen Bot-Schutz gesperrt und wird nicht automatisch abgefragt), Vermesservertrag nachträglich auslesen,
  Clayton-Auftrag für Schwabenhaus-Kunden erzeugen.

## Baugrundauftrag an Clayton (Migration 0031)

Bei Schwabenhaus beauftragt ABM das Baugrundgutachten für den Kunden (bei Bien-Zenker und Living Haus ist es im Hauspreis).
Die App füllt das Auftragsformular von clayton Umwelt-Consult (F324, 3 Seiten) und die Anlage A aus den Projektdaten und legt
beides als **ein** PDF ab. Sie versendet nichts: der Kunde kreuzt an und unterschreibt, ABM schickt den Auftrag selbst.

- **Wo:** eigene Karte „Baugrundauftrag Clayton“ im Reiter Planungsprotokoll (`src/pages/project/ClaytonAuftrag.tsx`), nur
  wenn die Hausbaufirma Schwabenhaus ist (`brauchtBaugrundauftrag`, gleiche Erkennung wie `vorlageFuerFirma`) und nur für
  Admin und Mitarbeiter. Keine Aufgabe, keine Warnung.
- **Werte** (`src/lib/baugrundauftrag/daten.ts`): Bauherr, Bauort und Kellerbauer kommen aus `protokollDaten` (dieselben Regeln
  wie im Planungsprotokoll, u. a. Kellerbauer = Eintrag im Projekt wie „Bauseits“, sonst die Hausbaufirma). Tel. des
  Bauherrn: Festnetz vor Mobil. Haushersteller: Firma des Projekts, Projektnummer = Hausbau-Nr., Ansprechpartner und E-Mail =
  Verkäufer (eine Telefonnummer des Verkäufers führt die App nicht). Planer: nur die Bürodaten (Name, Tel., E-Mail).
  „PLZ, Ort, Gemarkung“ als „89134 Blaustein, Gemarkung Bermaringen“. Was fehlt, bleibt leer; die Karte zeigt es mit „fehlt“.
- **Ankreuzen:** nur „per E-Mail (im PDF-Format)“ (wenn eine E-Mail des Bauherrn da ist) und „Anlage A beigefügt“.
  Unterkellerung, Art des Bauvorhabens, Geschosse, Garage, Pläne und den eigentlichen Auftragshaken („Ich / Wir beauftragen“)
  setzt der Kunde. Formular-Nr., Anzahl Sondierungen und Preise (schreibgeschützt vorbelegt) bleiben unverändert.
- **PDF** (`src/lib/baugrundauftrag/pdf.ts`): Anlage A wird an das Auftragsformular angehängt (Seite 4), ihre Felder kommen
  ins Formular des Auftrags. Gleich benannte Felder würden verschmelzen: dann gibt es kein PDF. Befüllt wird mit
  `erzeugeProtokoll` aus dem Planungsprotokoll (Liberation Sans für Umlaute, Schriftgröße passend, Prüfung, dass nichts
  anderes verändert wurde, bearbeitbare Fassung). Dateiname `Baugrundauftrag_Clayton_<Bauherr>_<JJJJ-MM-TT_HHMM>.pdf`.
- **Ablage:** Ordner „10 Bodengutachten“, derselbe wie für den Dokumenttyp „baugrundauftrag“ der Vertragsauslesung
  (`CONTRACT_FOLDER.baugrundauftrag`). Jede Fassung ist ein neues Dokument plus Zeile in `baugrundauftraege` (wie 0028:
  Admin und Mitarbeiter lesen und legen an, kein Ändern, kein Löschen; Freiberufler und Konten ohne Rolle sehen nichts).
- **Vorlagen:** Firmendokumente, nicht im Repo. Echtbetrieb: Bucket „vorlagen“ unter `clayton/auftrag.pdf` und
  `clayton/anlage-a.pdf` (`npm run vorlagen:hochladen`, prüft vorher alle Feldnamen). Demo-Modus: lokaler Ordner
  `vorlagen/clayton/` mit den Dateinamen, wie Clayton sie liefert. Feld-Inventar (ohne Personendaten) in
  `docs/baugrundauftrag/clayton.json`, erzeugt mit `node scripts/baugrundauftrag/felder.mjs`; die Tests bauen die Vorlagen
  daraus nach.
- **Datenbanktests in dieser Umgebung:** kein lokales Postgres; `tools/test-db.sh` lief unverändert mit Postgres 16.14 aus
  `@embedded-postgres/darwin-arm64` und einem kleinen psql-Ersatz (Node, `pg`), beides nur temporär außerhalb des Repos.

## „Seite 1 ausfüllen“: ein Knopf, alles automatisch (Absprache ABM, 11.11.2026)

Vorher lieferten drei getrennte Vorschlags-Knöpfe (Standortangaben mit Gemeinde, Schornsteinfeger, Behörden und Versorger)
nur Vorschläge, die einzeln übernommen und gespeichert werden mussten; ohne das blieb Seite 1 im PDF leer. Jetzt:

- **Knopf „Seite 1 ausfüllen“** im Kasten Planungsprotokoll (`src/lib/planungsprotokoll/seite1.ts`): startet die drei
  Suchen zugleich und speichert die Treffer in einem Schritt.
- **Nur leere Rollen:** Was im Projekt schon steht, bleibt unverändert und wird nicht gesucht. Standortangaben nur, solange
  noch keine übernommen sind (dann die vorgewählten, wie „Alle übernehmen“).
- **Unsicheres bleibt offen:** Versorger mit Sicherheit „niedrig“ und Schornsteinfeger ohne eindeutigen Kehrbezirk werden
  nicht eingetragen, sondern mit Grund unter „Offen“ gemeldet. Ebenso Fehler einer Suche (z. B. Tageslimit): die anderen
  laufen weiter.
- **Bundesland im Protokoll:** ohne eigene Angabe beim Bauort das Bundesland des Projekts (Kürzel → Name).
- Die einzelnen Vorschlags-Knöpfe bleiben zum Nachprüfen und für Änderungen.

## Erste Anmeldung: eigenes Passwort erzwingen (01.12.2026)

Wunsch: Mitarbeiter sollen sich ihr Passwort selbst aussuchen, statt dauerhaft mit dem Startpasswort des Admins zu
arbeiten. Der Weg über „E-Mail eingeben, Link per Mail, Passwort setzen“ scheitert derzeit am Mailversand
(Free-Tarif, kein eigener SMTP-Absender; siehe Entscheidung zu Schritt 8). Deshalb:

- **Startpasswort + Pflichtwechsel:** `scripts/konten-anlegen.ts` setzt bei neuen Konten das Benutzer-Metadatum
  `must_change_password`. Die App zeigt solchen Konten nach der Anmeldung die Seite „Eigenes Passwort festlegen“
  (`SetPassword` in `src/pages/Login.tsx`, Sitzungsstatus `passwort-setzen`) und nichts anderes – auch vor „ohne Rolle“,
  denn das Setzen braucht keine Rolle. Der Wechsel verlangt das Startpasswort (wie „Passwort ändern“) und löscht das
  Kennzeichen (`src/lib/supabase/auth.ts`); andere Sitzungen des Kontos werden beendet.
- **Kein Sicherheitsmerkmal:** Das Kennzeichen steuert nur die Oberfläche; der Zugriffsschutz bleibt in der Datenbank (RLS).
- **Später erweiterbar:** Kommt ein eigener SMTP-Absender (M365-Postfach oder z. B. Resend), kann „Passwort vergessen“
  per Mail ergänzt werden; die Weiterleitungsadresse ist in Supabase schon vorbereitet (docs/hosting-echtbetrieb.md).

## Vermesser aus dem Projekt, Erzeugen mit einem Klick (02.12.2026)

Anlass: In zwei erzeugten Protokollen stand beim Vermessungsbüro der Baugrundgutachter mit seiner Baugrund-Adresse.

- **Vermesser:** im Protokoll der Eintrag aus dem Projekt (Vermesservertrag oder Handeingabe), ohne Eintrag leer. Damit ist
  die Regel vom 11.11.2026 („immer Clayton“) für den Vermesser aufgehoben; die Besprechung vom 28.11.2026 nennt den
  Vermesservertrag als Quelle. **Baugrundgutachter:** unverändert immer der Standard aus den Bürodaten.
- **„Planungsprotokoll erzeugen“ sucht zuerst selbst:** Ist eine suchbare Rolle leer (Gemeinde, Bauamt, Wasser, Abwasser,
  Strom, Schornsteinfeger) oder sind noch keine Standortangaben übernommen, läuft vor dem Erzeugen dieselbe Suche wie bei
  „Seite 1 ausfüllen“. Das PDF entsteht aus dem frisch geladenen Stand.
- **Nur einmal je Sitzung von selbst:** Bleibt etwas offen (unsicherer Treffer, nichts gefunden), sucht ein weiteres
  Erzeugen nicht erneut, sonst kostete jeder Klick eine neue Websuche. Erneut suchen geht über „Seite 1 ausfüllen“.
- **Wasserhärte mit der Suche übernehmen:** Nennt die Quelle die Härte für genau den Ort (`sicher`), speichert die Suche
  sie bei den Standortangaben. Unsichere Werte und schon übernommene bleiben, wie sie sind. Eine Suche nur wegen der Härte
  gibt es nicht (Kosten); dafür bleibt der Kasten „Behörden und Versorger ermitteln“.
- **Nicht Teil davon:** Die Seiten ab Abschnitt 1 (Maße, Auflagen, Ja/Nein-Entscheidungen) füllt die App weiterhin nicht.

## Lärmpegelbereich, B-Plan, Haustyp und Gebäudeklasse im Protokoll (02.12.2026)

Aus der Besprechung vom 28.11.2026. Regeln in `src/lib/planungsprotokoll/standort.ts`, Kreuze in `zuordnung.ts`.

- **Speicherort:** wie die Wasserhärte bei den Standortangaben (`standort_angaben.angaben`, Schlüssel `laermpegel`, `bplan`,
  `haustyp`, `gebaeudeklasse`). Keine Migration. Eingabe in der Karte „Angaben zum Bauvorhaben“; leer heißt: nichts ankreuzen.
- **Lärmpegelbereich aus der Lärmkartierung:** Der höchste LDEN am Standort wird den Bereichen I bis V des Formulars
  zugeordnet (bis 55, 60, 65, 70, 75 dB, `LAERMPEGEL_GRENZEN_DB`). Ohne kartierten Pegel und über 75 dB bleibt er leer.
  **Annahme aus der Besprechung, fachlich eine Näherung:** Der LDEN der Umgebungslärmkartierung ist nicht der maßgebliche
  Außenlärmpegel nach DIN 4109. Deshalb bleibt der Wert änderbar und die Herkunft steht daneben.
- **Kreuze FB-22 (Living Haus, Bien-Zenker):** Seite 2 „B-Plan vorhanden?“, Seite 3 „Schallschutzanforderungen infolge“ →
  „Anforderungen infolge Straßen-, Bahn-, Flughafen- oder Industrielärm“ → Bereich, Seite 5 Haustyp und Gebäudeklasse.
  Die Zeile „Auflage aus B-Plan“ bleibt Handarbeit.
- **Kreuze Schwabenhaus:** Seite 5 „Hausart“ und „Gebäudeklasse“. Kein Ziel für den Lärmpegelbereich (die Vorlage fragt nur
  „Schallschutz Auflagen seitens B-Plan“) und für „B-Plan“ (Kreis ohne Beschriftung im Inventar, siehe offene Fragen).
- **Gebäudeklasse:** Vorschlag aus dem Haustyp (Ein- und Zweifamilienhaus 1, mehr als zwei Wohneinheiten 3), änderbar.
  Annahme; Doppelhaushälften (Klasse 2) und die Gebäudehöhe kennt die App nicht.
- **Noch nicht gebaut:** Screenshot der Lärmkartierung als Nachweis, Auflagen und Gebäudevorgaben aus dem Bebauungsplan,
  Haustyp aus dem Plankopf, Bestandsgebäude, Angaben aus Werkvertrag und Leistungszusammenstellung, Flächenkennzahlen.

## Lärmkartierung als Nachweis (02.12.2026)

Aus der Besprechung vom 28.11.2026: Der Hausbaufirma wird ein Bild der Lärmkartierung beigelegt.

- **Knopf „Lärmkartierung als Nachweis ablegen“** in der Karte „Angaben zum Bauvorhaben“. Ergebnis: ein PNG im Ordner
  „08 Bauantrag“ mit Grundkarte, Lärmflächen, Standortmarke in der Bildmitte, Legende, Adresse, Koordinaten, Wert am
  Standort, Quelle und Abrufdatum. Jeder Klick legt eine neue Datei ab, nichts wird überschrieben.
- **Bilder über die Edge Function** `standort-analyse` (Aufruf `{ karte: { land, lat, lon } }`), nicht direkt aus dem
  Browser: So erfahren die Kartendienste weder die IP-Adresse der Nutzer noch mehr als die Koordinaten. Zusammengesetzt
  wird im Browser (`src/lib/planungsprotokoll/laermNachweis.ts`). Kein Tageslimit; aufrufen dürfen nur Admin und Mitarbeiter.
- **Quellen:** Grundkarte TopPlusOpen des BKG (dl-de/by-2-0). Lärm: BW Straßenverkehr LDEN der LUBW, BY
  Hauptverkehrsstraßen LDEN des LfU, HE Straße, Schiene, Industrie und Großflughafen LDEN des HLNUG (alle 2022).
- **Einschränkungen:** Der Dienst der LUBW zeichnet die Lärmflächen einfarbig, ohne Pegelstufen; der Pegel am Standort
  steht im Text. Für BW und BY fehlen Schiene, Flughafen und Industrie, für Ballungsräume (z. B. Stuttgart, München)
  liefern die Landesdienste keine Flächen. Das Bild ersetzt deshalb nicht in jedem Fall den Blick in den Viewer des Landes.
- **Ausschnitt:** 1,2 km breit (`KARTE`), Annahme.

## PLZ des Bauorts selbst ermitteln, kein Protokoll ohne PLZ (02.12.2026)

Anlass: Ein Protokoll aus production hatte eine leere Versorgerseite. Am Projekt stand der Bauort ohne PLZ („Straße, Ort“,
wie in Honorarvereinbarungen üblich); ohne PLZ starten weder die Versorger- noch die Schornsteinfegersuche.

- **PLZ aus der Adresssuche:** `standort-analyse` liefert `plz`, wenn am Projekt keine steht und der Treffer eindeutig
  ist: Hausnummer gefunden, oder alle Treffer der Straße im Ort nennen dieselbe PLZ (`plzAusTreffern`). Auf Ortsebene
  nie, weil ein Ort mehrere PLZ haben kann. Es geht nichts Neues an den Dienst.
- **„Seite 1 ausfüllen“** lässt ohne PLZ zuerst die Standortanalyse laufen, trägt die PLZ ins Feld „Bauort PLZ“ ein und
  startet Versorger und Schornsteinfeger damit. Die Straße liest das Protokoll weiter aus der Bauadresse.
- **Kein Protokoll ohne PLZ:** „Planungsprotokoll erzeugen“ legt dann kein PDF ab, sondern nennt das fehlende Feld.
  Eine fehlende Straße sperrt nicht (Baugebiete und Flurstücke haben oft keine).
- **Neue Suche bei geänderter Bauadresse:** Die Suche läuft beim Erzeugen einmal je Sitzung und Bauadresse.
- **Neues Projekt:** „Bauort PLZ“ steht jetzt neben dem Bauort statt im zugeklappten Bereich.

## Ergebnis der Suche im Fenster, PLZ-Feld bei den Projektdaten (03.12.2026)

- **Fenster statt Kasten:** Was „Seite 1 ausfüllen“ eingetragen hat, was offen blieb und warum kein Protokoll entstand,
  steht jetzt in einem Fenster („Ergebnis der Suche“). Es öffnet sich von selbst, wenn etwas offen blieb oder das
  Erzeugen abbrach; ging alles glatt, reicht die Meldung. Unter den Knöpfen bleibt eine Zeile mit Datum, Zahlen und dem
  Knopf „Ergebnis anzeigen“, über den sich das Fenster jederzeit wieder öffnen lässt (der Bericht bleibt in der Sitzung).
- **Eigenes Feld „Bauort PLZ“** in der Übersicht bei „Projektdaten“ (bisher nur im Reiter Planungsprotokoll und im
  Dialog „Neues Projekt“): Alle Meldungen verweisen auf dieses Feld, statt zu verlangen, den Bauort als „PLZ Ort“ zu
  schreiben. Gespeichert wird weiter `bauherren.site_postal_code`.
- **Mitziehen:** Ändert sich die Bauadresse und stand im PLZ-Feld genau die PLZ der alten Bauadresse, zieht die neue PLZ
  mit (wie `folgeAnschrift` für Straße und Ort). Eine von Hand eingetragene PLZ bleibt stehen. Ist das Feld leer, zeigt
  es die PLZ der Bauadresse als Platzhalter, weil das Protokoll sie dann von dort liest.

## Planungsprotokoll: ein Knopf, Fehlendes im Fenster; Radon bei FB-22 (03.12.2026)

Wunsch ABM: Der Ablauf war mit „Seite 1 ausfüllen“, „Erzeugen“ und „Ergebnis anzeigen“ zu kompliziert.

- **Ein Knopf „Planungsprotokoll erstellen“** (dazu „Flache Fassung erstellen“). Der Knopf „Seite 1 ausfüllen“ entfällt; die
  Suche läuft nur noch innerhalb des Erstellens.
- **Fenster nach dem Erstellen**, wenn etwas leer bleibt, das die App befüllen könnte (`offen.ts`): leere Felder auf Seite 1
  mit dem Grund aus der Suche, und Kreuze ohne Wert, je mit Sprung zur Karte, in der es sich ergänzen lässt. Felder, die
  oft zu Recht leer sind (Hausbau-Nr., Mobil, Gemarkung, Ortsteil, Flurstück), stehen nur als Hinweis da und öffnen kein
  Fenster. Planungsentscheidungen im Rest des Formulars werden nicht aufgelistet.
- **Erneute Suche** nur auf Wunsch über „Noch einmal suchen und neu erstellen“ im Fenster, sonst einmal je Sitzung und
  Bauadresse (jede Websuche kostet).
- **Radon bei Living Haus und Bien-Zenker:** Die Vorlage FB-22 hat die Kästchen 2.23 (Ja) und 2.24 (Nein); sie fehlten in
  der Zuordnung, weil sie im Feldinventar keine Zeilenbeschriftung haben. Der Wert „Bq/m³“ bleibt Handarbeit.

## Erstellte Planungsprotokolle löschen (03.12.2026, Migration 0032)

Wunsch ABM: Fassungen, die beim Ausprobieren oder vor einer Korrektur entstanden sind, sollen sich entfernen lassen.
Bisher galt für Protokolle „kein Löschen“ (0014).

- **Wer:** Admin und Mitarbeiter, dieselben, die Protokolle erstellen. Annahme, nicht eigens abgestimmt.
- **Was:** genau eine Fassung: der Eintrag in der Liste, das Dokument im Ordner „08 Bauantrag“ und die Datei im Speicher.
  Endgültig, deshalb mit Rückfrage. Der Projektverlauf vermerkt „<Datei> entfernt“.
- **Wie:** Funktion `delete_planungsprotokoll` mit eigener Rollenprüfung, wie `delete_project`. Es gibt weiterhin keine
  DELETE-Rechte auf `planungsprotokolle` und `documents`; andere Dokumente lassen sich darüber nicht löschen.
- **Reihenfolge beim Ausrollen:** Ohne Migration 0032 meldet der Knopf, dass das Löschen noch nicht eingerichtet ist.

## Rückmeldungen aus dem Büro (03.12.2026): Hausbau-Nr. und Bauvorhaben

- **Hausbau-Nr. wird kaum noch geprüft.** Das Muster `HB-26118` (1–4 Buchstaben, Bindestrich, 3–8 Ziffern) war eine Annahme und
  hat echte Nummern abgewiesen, das Projekt ließ sich nicht speichern. Jede Hausbaufirma nummeriert anders. Jetzt gilt nur:
  Buchstaben, Ziffern, Leerzeichen und `- / . _`, mindestens eine Ziffer, höchstens 40 Zeichen (`HAUSBAU_MAX` in
  `src/lib/projectForm.ts`). Die Datenbank hatte nie eine Formatregel, nichts einzuspielen.
- **Bauvorhaben in der Einverständniserklärung:** Das Feld gab es, aber als eigene Karte unter der Liste der Fassungen; es wurde
  nicht gefunden. Die Karte steht jetzt direkt unter der Hauptkarte, die Vorschauzeile und der Hinweis „Noch leer“ verlinken
  dorthin (Sprung mit Fokus ins Feld).

## Eigene Anschrift für Bauherr 2 (03.12.2026, Migration 0033)

Wunsch ABM: Bauherr 2 wohnt selten woanders als Bauherr 1 (getrennte Wohnsitze), das soll sich eintragen lassen.
Bisher galt für alle Bauherren eine Anschrift, die von Bauherr 1 (0013, 0024).

- **Nur Bauherr 2**, nicht 3 und 4: So war es gewünscht, und jede weitere Anschrift wäre eine eigene Spalte. Für Bauherr 3
  und 4 gilt weiter die Anschrift von Bauherr 1.
- **Eine Spalte `bauherren.address2`**, einzeilig wie `address` bei Bauherr 1 („Straße, PLZ Ort“) und bei den Kontaktdaten:
  Freiberufler sehen sie nie (Zeilenregel `bauherren_staff`). Getrennte Felder (Straße/PLZ/Ort) gibt es dafür nicht; wo
  Straße und Ort einzeln gebraucht werden, wird die Zeile geteilt, wie bei älteren Einträgen von Bauherr 1.
- **Leer heißt „wohnt bei Bauherr 1“**, nicht „fehlt“: In der Kachel „Kontakt Bauherr“ erscheint die Zeile nur, wenn etwas
  eingetragen ist, und im Formular steht statt des Felds der Knopf „Eigene Anschrift für Bauherr 2“ (selten gebraucht).
- **Einverständniserklärung:** Hat Bauherr 2 eine eigene Anschrift, steht er im Kopf unter „Bauherrschaft“ mit eigenem Namen
  und eigener Anschrift, die übrigen Bauherren bleiben zusammen in der ersten Zeile. Der Kopf wird dadurch drei Zeilen
  höher; der großzügige Abstand vor „Aufgestellt“ gibt sie her, damit die Erklärung auf einer Seite bleibt (Test prüft den
  Abstand zum Blattrand). Ohne Namen von Bauherr 2 gibt es keinen zweiten Block.
- **Planungsprotokoll unverändert:** Das Formular hat genau ein Feld für Straße und PLZ/Ort der Bauherrschaft; dort steht
  weiter die Anschrift von Bauherr 1.
- **Auslesen aus Dokumenten füllt das Feld nicht.** Eine zweite Anschrift steht praktisch nie im Vertrag; sie wird von Hand
  eingetragen.
- **Reihenfolge beim Ausrollen: erst die Migration, dann das Frontend.** Die Abfrage der Kontaktdaten nennt die neue Spalte;
  ohne 0033 schlägt das Laden der Bauherren fehl.
  Am 03.12.2026 lief es umgekehrt: Der Branch dieser Änderung war die Basis für PR #44, damit ging das Frontend mit nach
  `main` und live, bevor production die Spalte hatte. Nachgezogen mit `db:bundle --ab 32` (0032 und 0033 zusammen).
- **Die erste Fassung der Migration war falsch:** Sie baute auf `set_project_bauherr` aus 0024 auf statt auf der neuesten
  Fassung (0026) und hätte „Bauherr noch offen“ zurückgedreht. Gefunden haben es die RLS-Tests in der CI. Dagegen prüft
  jetzt `src/lib/supabase/migrationen.test.ts` jede neu definierte Funktion gegen ihre Vorgängerfassung.

## Adresssuche aus dem Browser; App lädt sich nach Updates neu (03.12.2026)

- **Photon sperrt Supabase.** Ein Projekt in BW bekam keine Gemeinde, PLZ und Erdbebenzone mehr: Die Adresssuche Photon
  antwortet den Edge Functions seit Ende November mit HTTP 403 (auch aus Frankfurt), Nominatim ebenso; alle anderen
  Dienste gehen. Entschieden mit ABM: **Der Browser holt die Photon-Antworten** (Büro-Anschluss, CORS erlaubt), die
  Funktion wertet sie wie bisher aus (`photon_noetig` → Abruf → erneuter Aufruf, höchstens drei Runden). Kein neuer
  Anbieter, kein Schlüssel, gleicher Datenfluss wie zuvor, zusätzlich sieht komoot die Büro-IP. Nicht gewählt: Dienst mit
  API-Schlüssel (neuer Anbieter, AVV) und Proxy über Cloudflare (mehr Infrastruktur, Sperre ungewiss). Details in
  `docs/standort-analyse.md`.
- **Nach einem Update einmal neu laden.** Ein Browser mit der alten Seite bekam nach dem Deploy „Failed to fetch
  dynamically imported module“ (die Dateinamen tragen Prüfsummen). `main.tsx` lädt die Seite bei diesem Fehler einmal
  neu (Merker im sessionStorage gegen Schleifen).

## Reiter „Anfragen“ aus der Projektliste genommen (10.12.2026)

- **Wunsch von ABM:** Anfragen bekommen später eine eigene Seite. Bis dahin gibt es in der Projektliste nur noch „Alle“,
  „Aktiv“ und „Abgeschlossen“, im Menü keinen Punkt „Projektanfragen“ und keinen Knopf „Neue Anfrage“.
- **Anfragen stehen in keinem Reiter**, auch nicht unter „Alle“ (auch nicht mit „Stornierte zeigen“); die Zähler der Reiter
  zählen sie nicht mit. Wunsch von ABM, nachgeschoben am selben Tag.
- **Daten bleiben unverändert.** Der Status `anfrage` und vorhandene Anfragen bleiben. Erreichbar sind sie bis zur eigenen
  Seite nur über die Suche in der Kopfzeile; im Projekt gehen „Annehmen“ und „Zurück zur Anfrage“ weiter. Ein
  angenommenes Projekt erscheint sofort in „Alle“ und „Aktiv“.
- **Alte Links:** `#/projekte/anfragen` leitet auf `#/projekte` um (sonst hielte die Route `projekte/:id` „anfragen“ für eine
  Projekt-ID). Der Dialog für neue Anfragen (`useNewRequest`) bleibt im Code für die neue Seite.

## Aktivitätsprotokoll für Admins (11.12.2026)

- **Wunsch von ABM:** Admins sehen unter „Verwaltung › Aktivitätsprotokoll“ (`#/protokoll`), wer wann was gemacht hat,
  über alle Projekte. Filter: Person, Projekt, Art, Zeitraum, Freitext im Eintrag; 50 Einträge je Seite, „Weitere anzeigen“.
  Auch im Pilot erreichbar, dort nur für Admins.
- **Keine neue Datenquelle.** Grundlage ist `public.activities` (seit 0002/0016, nicht änderbar, nicht löschbar). Keine
  Migration, keine neue Tabelle.
- **Bewusst nicht erfasst: Zeit in der App.** Keine Sitzungs- oder Verweildauer, kein Seitentracking. Das wäre eine
  Leistungs- und Verhaltenskontrolle (DSGVO, § 26 BDSG) mit wenig Aussagekraft (CAD-Arbeit findet außerhalb der App statt).
- **Admin-only ist eine Frage der Oberfläche, nicht der Datenbank.** Die RLS-Regel von 0016 bleibt: Admin und Mitarbeiter
  dürfen alle Einträge lesen (das brauchen Projektverlauf und Dashboard), Freiberufler nur zugewiesene Projekte ohne
  Rechnungen und Aufgaben. Die Seite zeigt Nicht-Admins nur einen Hinweis und lädt nichts. Soll die büroweite Sicht auch
  technisch nur Admins offenstehen, braucht es eine eigene Funktion und eine engere Regel (eigene Migration).
- **Personenfilter über den gespeicherten Anzeigenamen** (`actor`), nicht über `actor_id`: So passen auch „Agent“ und
  „System“ hinein, und der Demo-Modus kennt keine Benutzer-IDs. Folge: Wird ein Name später geändert, findet der Filter
  ältere Einträge unter dem alten Namen nicht.

## Personalverwaltung Urlaub und Krankheit (12.12.2026, Migration 0034)

- **Wunsch von ABM:** Die Vorgaben aus der Übergabe "Urlaub und Krankheit 2026" ins Tool übernehmen. Ganz wichtig:
  Mitarbeiter sehen nicht, wie viele Urlaubstage andere haben, aber eine Gesamtübersicht, wer wann im Urlaub ist.
- **Vertraulichkeit bleibt in der Datenbank** (RLS wie 0012): Anspruch, Salden, Arbeitszeitmodell, Bestätigungen und
  Krankmeldungen sieht nur die Person selbst und die Admins. Der Kalender zeigt allen "abwesend" ohne Grund. Bewusst
  nicht "Urlaub" für andere: Dann wäre jedes andere "abwesend" als Krankheit erkennbar (Gesundheitsdaten, Art. 9 DSGVO).
- **Meldestatus "an die Lohnbuchhaltung"** statt eines Personennamens: In der Übergabe steht eine konkrete Person; im
  Repo stehen keine echten Namen. Wer gemeldet hat, speichert die App.
- **Anspruch als Vorschlag, nicht automatisch.** Die Übergabe nennt individuelle Jahresurlaube (nicht nur 30 × Tage/5);
  deshalb bucht ein Admin den Anspruch, die App zeigt Vorschlag und Abweichung.
- **Übernahme ohne Einzeldaten** als Zahl im Konto statt erfundener Termine: Die Übergabe enthält nur Summen.
- **Keine Importdatei mit echten Daten.** Die sechs Konten werden von Hand in der App gepflegt (Team › Person); die
  Werte stehen nur in der Übergabe, nicht im Repo.
- **Neu gerechnet:** Mit der Migration zählen 24.12. und 31.12. in bestehenden Anträgen halb (z. B. 28.12.–08.01. jetzt
  7,5 statt 8 Tage). Gewollt laut Übergabe ("neue Vereinbarung für alle").

## Konten ohne Urlaubskonto (14.12.2026, Migration 0035)

Wunsch: Ein Admin, der nicht im Büro angestellt ist, soll nicht in der Urlaubsübersicht stehen.

- **Schalter am Konto statt eigener Liste:** `user_roles.urlaubskonto` (Standard true). Kein Rollenwechsel, weil die
  Person weiterhin Admin bleibt und Anträge entscheiden kann.
- **Nur Oberfläche, kein Zugriffsschutz:** Der Schalter blendet aus (Jahresübersicht, Kalender, Export, "Mein Urlaub"),
  er nimmt keine Rechte. Die Datenbank sperrt deshalb auch keine Einträge für solche Konten; sonst bräche die
  Rollenprüfung, die mit dem ersten Admin-Konto Testanträge anlegt.
- **Nur Admins ändern ihn:** Spaltenrecht nur auf `urlaubskonto`, Policy `user_roles_admin`. Rolle und Name bleiben über
  die App gesperrt. Jede Änderung steht im Personalprotokoll (Bereich "konto").
