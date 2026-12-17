# Offene Fragen an ABM

Nicht geraten, sondern gesammelt. Antworten bitte direkt hier eintragen.

- Welche Phasen und Schritte gelten wirklich, und in welcher Reihenfolge? (Vorschlag in BUILD.md Abschnitt 6, im Demo so umgesetzt)
- Wann wird welche Rechnung gestellt (Meilensteine, Beträge)? Ab wann gilt sie als überfällig?
- Warn-Schwellen 7 / 21 / 42 / 120 Tage sind Annahmen. Passen sie?
- Was bedeuten "3.1+3.2" und die Werte in der Spalte Baubegleitung (früher "Baubetreuung") aus der Excel-Liste? Heißt ein leeres Feld "keine Baubegleitung"? Bisher stehen alle Projekte auf "ja".
- Wohin gehören Bebauungsplan und Exposé aus einer Anfrage? In der Ordnervorlage gibt es dafür keinen Ordner, vorläufig "00 Verträge".
- Schritt "Hausanschlüsse nach der Hausaufstellung": Reicht das, oder soll die Hausaufstellung ein eigener Schritt bleiben? Vorläufig umbenannt, frühere Termine der Hausaufstellung stehen unter diesem Namen.
- Planer: intern oder freiberuflich? Volle Namen der Architekten (BE, MC)?
- Wer ist "Clayton" (Ordner "Schriftverkehr mit Clayton")?
- Ordnervorlage: In "11 Baubegleitung" fehlt die Nummer 08. Absicht oder Lücke?
- Welche Postfächer soll der Agent überwachen (Sammelpostfach, persönliche)? Wer verwaltet Microsoft 365 (App-Registrierung, Admin-Zustimmung)?
- Dürfen Mailtexte (Auszüge) an einen KI-Dienst gesendet werden? AVV vorhanden?
- Backup des Fileservers: wo, wie oft, Wiederherstellung getestet?
- Ordner mit Namens-Platzhaltern (`<Firma> am …`, `<Betreff> …`, `BAUANTRAG VERSAND <Nr>`): Soll der Agent dort je ablegen,
  oder nur Menschen von Hand?
- `08 Bauantrag/02 Bauantragspläne/01 Blanko/02 DWGs` liegt in der Vorlage, aber CAD-Dateien bleiben laut Regel auf dem
  Fileserver. Ordner in der App ausblenden oder nur als Hinweis zeigen?
- Wer pflegt Aufgaben: auch Freiberufler (eigene Aufgaben), oder nur Mitarbeiter? (Im Prototyp: nur Mitarbeiter.)
- Agent: Sollen Mails ohne Anhang mit Projektbezug (z. B. Rückfrage vom Amt) als Aufgabe oder in der Prüfliste landen?
- Agent: Passen die Sicherheitswerte (z. B. Nachname + Ort = 85 %, also immer Prüfliste)? Nach dem Testlauf mit 20 echten Mails anpassen.
- Agent: Wer darf Regeln anlegen und Schwellen ändern (im Prototyp: Regeln alle Mitarbeiter, Schwellen nur Admin)?
- Rechnungen: Ab wann gilt eine Rechnung als fällig zum Versand (im Prototyp 7 Tage nach dem auslösenden Schritt)? Welche Rechnungen
  gibt es je Projekt (im Prototyp: Abschlag Vorplanung, Genehmigungsplanung, Ausführungsplanung/Baubegleitung, Schlussrechnung)?
- Rechnungen: Soll auch "bezahlt" in der App gepflegt werden, oder kommt das später aus der Buchhaltung?
- Rechnungen: Es gibt kein Zahlungsziel. Deshalb kennt die App nur "Nicht versendet" (fällig, noch nicht raus) und "Offen"
  (versendet, nicht bezahlt), aber kein "überfällig" im Sinn von "Kunde zahlt nicht". Späterer Schritt: Feld Zahlungsziel je Rechnung
  (Datum oder Tage ab Versand, eigene Migration), daraus "überfällig" als Kennzahl und als Warnung. Welche Frist gilt bei ABM (14 Tage?)?

## Zu Schritt 8 (Supabase)

- Vertrag zur Auftragsverarbeitung (AVV): zwischen Furkan Cetin (Auftragsverarbeiter) und ABM, Anthropic und Supabase als Unterauftragnehmer. Noch nicht unterschrieben. Vor echten Bauherren-Daten klären, auch ob die Verträge mit den Unterauftragnehmern im gewählten Tarif vorliegen.
- Wechsel auf den Pro-Tarif: wann, und wer zahlt (Backups, keine Pause)?
- Sollen Admins Rollen und Projektzuweisungen in der App pflegen (Nutzerverwaltung), oder reicht Skript/Dashboard?
- Passwörter: Mindestlänge in production ist 12. Zwei-Faktor-Anmeldung gewünscht?
- Wird ein Dokument in der Prüfliste in ein anderes Projekt verschoben, bleibt die Datei im Speicher unter der alten Projekt-ID liegen.
  Das muss der Agent in Schritt 9 lösen (Datei mit verschieben), sonst passt die Zugriffsregel des Speichers nicht mehr.
- Nummernkreise der Hausbaufirmen (z. B. 8161 für Bien-Zenker?): stimmen die Zuordnungen aus der Demo? Erst mit bestätigtem
  Nummernkreis schlägt die App die nächste freie ABM-Nr. vor. Schreibweise der Firmennamen muss zur Excel-Liste passen (Import).
- Soll die Aufgabe "Fehlende Angaben nachfragen" nach 7 Tagen fällig sein, und an wen geht sie, wenn kein Architekt gewählt ist?
- Sicherung: Sollen auch die Dateien aus dem Speicher gesichert werden, und wohin? Wer führt `export:backup` wie oft aus?
  Ein Skript zur Wiederherstellung aus der Sicherung gibt es noch nicht.

## Zu "Neues Projekt aus einem Vertrag"

- **Ablageort des Werkvertrags:** vorläufig der neue Ordner `00 Verträge` (Migration 0010, `docs/ordnerstruktur.md`). Wo legt ABM
  den Werkvertrag heute ab? Sobald das klar ist: Ordner in der Vorlage umbenennen bzw. `CONTRACT_FOLDER` in
  `src/lib/extract/filing.ts` anpassen (eigene Migration). Dokumente vom Typ "Sonstiges" landen bis dahin ebenfalls dort.
- **Hausbau-Nr.:** Steht sie im Werkvertrag, und ist sie dieselbe Nummer wie die Angebotsnummer? Bis das geklärt ist, bleibt das
  Feld beim Anlegen aus einem Vertrag leer (es wird nicht geraten); die Angebotsnummer steht als Metadatum am Dokument.
- **Vermessungsauftrag erzeugen:** Der Vermessungsauftrag ist eine leere Vorlage, die ABM ausfüllt, kein Dokument zum Auslesen.
  Spätere Funktion: den Auftrag aus den Projektdaten (Bauherr, Baugrundstück, Flurstück, Gemarkung, Vermesser) vorausgefüllt als
  PDF erzeugen. Noch nicht gebaut. Dafür braucht es die Vorlage des jeweiligen Vermessungsbüros und die Liste der Leistungen.
- **KfW/WEF-Förderung:** Ist sie im Vertrag angekreuzt, zeigt die Prüfmaske die Frist (15 Monate ab Vertragsdatum) nur als Hinweis.
  Soll daraus eine Aufgabe oder Warnung werden, und stimmt die Frist für alle Hausbaufirmen?
- **Baugrundstück:** Bauadresse, Flurstück und Gemarkung stehen nicht im Werkvertrag. Kommen sie verlässlich aus der Mail des
  Verkäufers oder erst aus dem Vermessungsauftrag? Davon hängt ab, ob der Posteingangs-Agent sie später vorschlagen kann.
- **Zweiter Bauherr:** gespeichert als zweiter Kontakt (Name, Telefon, E-Mail) bei den Kontaktdaten des Bauherrn, nicht am Projekt,
  damit Freiberufler ihn nicht sehen. Reicht das, oder braucht es mehr als zwei Bauherren (Bauherrengemeinschaft)?
- **AVV und Freigabe:** Die KI-Auslesung sendet Seite 1 des Vertrags (Name, Anschrift, Telefon, E-Mail der Bauherren) als Bild an
  den KI-Dienst. Vor dem Freischalten (`EXTRACTOR_ENABLED=true`) in production muss der AVV zwischen Furkan Cetin und ABM unterschrieben sein
  (Anthropic als Unterauftragnehmer). Siehe `docs/vertrag-extraktion.md`.
- **Limits der Auslesung:** 20 je Person und Tag, 100 je Tag, 20 € im Monat sind Annahmen. Passen sie zum Büro?
- **Keller/Bodenplatte bauseits:** Wie steht das in den Werkverträgen der Hausbaufirmen genau da (z. B. „Ausführung ab
  Oberkante Bodenplatte“, „Keller bauseits“, Kreuz bei „ohne Keller“)? Die Auslesung setzt „ja“ nur bei ausdrücklicher
  Nennung; ein bloßes „ohne Keller“ zählt nicht (dann kann die Bodenplatte trotzdem von der Hausbaufirma kommen).
  Mit echten Verträgen prüfen.
- **Vertrag nachträglich auslesen:** Die ausgelesenen Werte werden nicht zwischengespeichert; wer die Vorschau schließt,
  liest neu (zählt beim echten Extractor wieder gegen das Tageslimit). Reicht das?

## Zu Urlaub und Krankheit

- **Löschfrist:** Vorschlag: Abwesenheitsdaten (Urlaub, Krankmeldungen) drei Jahre nach Ende des Kalenderjahres löschen.
  Passt das zu den Aufbewahrungspflichten von ABM (Lohnunterlagen, Steuerberater)? Bisher wird nichts automatisch gelöscht.
- **Anspruch:** Standard sind 30 Tage für alle. Gibt es abweichende Ansprüche (Teilzeit, Eintritt im laufenden Jahr), und
  verfällt der Übertrag aus dem Vorjahr zu einem Stichtag (z. B. 31.03.)? Der Übertrag ist derzeit nur ein Zahlenfeld.
- **Halbe Tage:** Die Felder können halbe Tage speichern, die Oberfläche bietet aber nur ganze Tage an. Gebraucht?
- **Heiligabend und Silvester** zählen als ganze Werktage. Sind sie bei ABM frei oder halbe Tage?
- **Vier-Augen-Prinzip:** Den eigenen Antrag kann ein Admin nicht entscheiden. Wer entscheidet, wenn nur ein Admin da ist?
- **Krankmeldung:** Soll ein Admin eine Person krank melden können (z. B. nach einem Anruf)? Derzeit meldet sich jede Person
  selbst; ein Admin kann nur das Ende nachtragen.
- **Benachrichtigung:** Es gibt keine Mail an Admins bei neuen Anträgen und keine an die Person nach der Entscheidung
  (die App sendet nie Mails). Reicht die Zahl am Reiter "Genehmigen"?
- **Konto Willi:** In `konten.local.json` steht der Platzhalter `willi@abm-partner.de`. Die echte Adresse fehlt noch.
- **Termine diese Woche:** Die Karte zeigt Demo-Termine. Für Outlook braucht es eine App-Registrierung in Microsoft 365
  (dieselbe Frage wie beim Posteingangs-Agenten) und die Entscheidung, wessen Kalender gezeigt wird (eigener, Bürokalender).


## Zum Planungsprotokoll (Stufe a: Seite 1)

- **Versorger-Suche (KI):** Passen 20 Suchen je Person und Tag und 180 Tage Zwischenspeicher? Die Suche sendet nur Ortsangaben
  (keine Personendaten); trotzdem den AVV mit Anthropic vor dem Echtbetrieb klären (wie bei der Auslesung).
- **Telefon der Gemeinde:** steht nicht im amtlichen Anschriftenverzeichnis und bleibt Handeingabe.
- **Clayton-Formular:** Im Baugrundauftrag steht „Ausführung Keller/Bodenplatte durch Firma“. Ist das Feld ausgefüllt, ließe sich
  der Kellerbauer daraus lesen. Gewünscht?

- **Annahme:** „Projekt-Nr.“ (Living Haus, Bien-Zenker) und „Schwabenhaus BV-Nr.“ sind die Hausbau-Nr. (`projects.hausbau_nr`).
  Stimmt das, oder vergeben die Firmen dafür eine eigene Nummer?
- **Annahme:** Erzeugte Protokolle liegen im Ordner „08 Bauantrag“. Gehören sie woandershin (z. B. „03 Hausbaufirma“)?
- Mobil des Bauherrn: Ohne eigene Mobilnummer setzt das Protokoll die Telefonnummer ein, wenn sie eine Handynummer ist (015…, 016…, 017…).
  Gewollt, oder lieber leer lassen?
- Living Haus/Bien-Zenker haben nur eine „Genehmigungsbehörde (Gemeinde bzw. Bauamt)“: die App setzt das Bauamt ein, ohne Bauamt die
  Gemeinde. Passt das?
- Vermesser und Baugrundgutachter: Werden sie auf Seite 1 oder 2 abgefragt (Mehmet prüft)? Die App füllt den Baugrundgutachter
  mit dem Standard (Clayton), den Vermesser seit 02.12.2026 mit dem Eintrag aus dem Projekt (sonst leer).
- Architekt: In der Zusammenfassung des Calls steht „HBM Bäcker & Co. GbR“. Die App nimmt den Büronamen aus den Einstellungen
  (Bürodaten); vermutlich ist „ABM … Becker und Cetin GbR“ gemeint. Bitte dort die gewünschte Schreibweise eintragen.
- Schwabenhaus hat beim Schornsteinfeger nur ein Telefonfeld („SchornsteinTel“, im Formular beschriftet mit „Mobil:“). Die App setzt
  die Mobilnummer ein, ohne Mobilnummer die Festnetznummer. Passt das?
- Nehmen die Hausbaufirmen die bearbeitbare Fassung an, oder nur die flache?
- Wer liefert neue Revisionen der Vorlagen, und wer lädt sie hoch (`npm run vorlagen:hochladen -- --ersetzen`)?

## Zum Schornsteinfeger-Vorschlag (Planungsprotokoll)

- **Nutzungsbedingungen der Quelle** (automatische Abfrage durch eine App) mit dem Landesinnungsverband BW klären.
  Zwischenspeicher und Limit sind gesetzt. Die Bauadresse (PLZ, Straße) geht als Suchbegriff an die Seite, keine Namen.
  (Zwischenspeicher 90 Tage, höchstens 30 Abrufe je Person und Tag, Details nur für den gewählten Kandidaten.)
- Die Quelle nennt manche Straßen ohne Bezirksangabe (nur über weitere Abfragen der Seite erreichbar, die die App bewusst nicht nutzt).
  Dann meldet die App „nicht gefunden“ und es bleibt die Handeingabe. Kommt das in der Praxis oft vor?
- Hausnummernbereiche wie „96-104“ gelten als unsicher (nur gleiche Parität wie der Startwert) und werden nie vorgewählt.
- Zwischenspeicher: Treffer 90 Tage, „nicht gefunden“ nur 24 Stunden (neue Straßen im Neubaugebiet tauchen so bald auf),
  „Quelle nicht erreichbar“ gar nicht. Passen diese Fristen?

## Zu den Standortangaben (Planungsprotokoll)

- **Schneelast Ulm und Kassel:** Beide Städte fehlen in der DIBt-Tabelle. Die App meldet „nicht ermittelbar“. Beim DIBt nachfragen (dibt@dibt.de)?
- **Erdbeben BW:** Seit 28.11.2026 aus der Ortsabfrage des GFZ Potsdam (Ortsmitte, laut GFZ „informativ“), vorausgewählt mit Hinweis. Ist das die Seite, die ihr bisher per PLZ nutzt, und reicht „informativ“? Verbindlich bleibt die Karte 1:350 000; der LUBW-Datensatz „Erdbebenzone und Geologische Untergrundklasse“ ist zugangsgeschützt, laut Metadaten kostenlos oder nach Aufwand bestellbar. Zusätzlich bestellen? Das GFZ nennt keine Regel zu automatischen Abfragen: dort nachfragen?
- **Radon Bodenluft:** Die App zeigt die Klasse der BfS-Legende (z. B. „20 bis 40 kBq/m³“) neben dem Vorsorgegebiet. Im Schwabenhaus-PDF gibt es nur „ja/nein“. Soll die Klasse irgendwo ins PDF?
- **Wasserschutz ohne Hausnummer:** Findet die Adresssuche nur die Straße, ist der Wert jetzt trotzdem angehakt, wenn im Umkreis von rund 150 m überall dasselbe gilt. Passt der Umkreis?
- **Küstenentfernung:** Für BW, BY und HE fest „Radius > 30 km“ (nur FB-22). Kommt je ein Küstenland dazu?
- **Wasserhärte:** Die KI-Suche liefert die Härte des Versorgers mit Quelle. Bei Orten mit mehreren Versorgungszonen kann sie die falsche Zone treffen: reicht „bitte Quelle prüfen“, oder braucht es die Straße in der Suche (geht bisher bewusst nicht an den KI-Dienst)? Schwabenhaus kennt kein „sehr hart“ und bekommt dann „hart“: richtig so?
- **Radon Schwabenhaus:** Die Frage im PDF lautet „Maßnahmen erforderlich“. Annahme: „ja“ genau im Radonvorsorgegebiet. Stimmt das so?
- **Lizenz:** Lärmdienst HLNUG (`laerm_oden`) und die UIS-Nutzungsvereinbarung der LUBW regeln automatische Abfragen nicht ausdrücklich. Der LUBW-Lärmdienst (Straßenverkehr) nennt gar keine Lizenz. Bei HLNUG und LUBW nachfragen?
- **Lärm BW in großen Städten:** Für Ulm und Stuttgart liefert der LUBW-Dienst keine Werte; die App zeigt dann „Kein kartierter Straßenlärm“ mit Hinweis. Braucht es dort die Lärmkarten der Städte?
- **Automatisch ermitteln:** Beim Öffnen des Reiters startet die Analyse von selbst, solange nichts übernommen ist. Erwünscht, oder lieber nur auf Klick?
- **Adresssuche:** Photon läuft ohne Zusage (Fair Use) und sperrt seit Ende November 2026 die Server von Supabase; seit 03.12.2026 ruft deshalb der Browser Photon ab (`docs/standort-analyse.md`). Reicht das, oder später ein Dienst mit Vertrag (z. B. Geoapify oder OpenCage, beide Deutschland, mit AVV)?
- **Höhe:** Öffentliche API von Open Topo Data ohne Zusage und ohne Nutzungsbedingungen. Reicht das, oder später auf das DGM des BKG wechseln?

## Zur Einverständniserklärung / Vollmacht (Migration 0028)

- **Auslöser der Aufgabe:** Annahme: ab „Vertrag zurück“ bis zur Übergabe des Baugesuchs, nur bei Neubauten (`ALERT_RULES.einverstaendnisAbSchritt`).
  Beim ersten Start bekommen alle laufenden Projekte in diesem Abschnitt eine Aufgabe, auch wenn die Vollmacht dort schon auf Papier vorliegt.
  Die Aufgabe dann einfach abhaken (das blendet die Warnung aus). Passt der Schritt, oder lieber später (z. B. „Entwurf freigegeben“)?
- **Text:** fest wie in der bisherigen Vorlage, bei einer Person „bevollmächtige ich“ statt „wir“. „als Vertreter“ bleibt auch bei einer Architektin. So lassen?
- **Ortsteil:** Das Baugrundstück steht als „PLZ Ort-Ortsteil“ (z. B. „72401 Haigerloch-Owingen“). Gilt das so für alle Gemeinden?
- **Entwurfsverfasser (Vorgabe von ABM, umgesetzt):** MC nur, wenn MC der Architekt des Projekts ist und der Bauort in Baden-Württemberg
  liegt, sonst immer BE (`ENTWURFSVERFASSER_REGEL`). Bundesland kommt aus dem Feld am Projekt, sonst aus dem Bundesland beim Bauort,
  nie aus der PLZ. Fehlt es bei MC, steht vorerst BE drin und die App weist darauf hin. Passt das so?
  Bezeichnung (Vorgabe ABM 17.12.2026, umgesetzt): BE steht als „Architekt und Vertreter der Bauherrschaft“, MC als
  „Entwurfsverfasser und Vertreter der Bauherrschaft“.
- **Unterschrift:** Die Erklärung ist ein PDF zum Ausdrucken und Unterschreiben. Versand per Mail und Rücklauf (unterschrieben zurück) kommen später.

## Zum Baugrundauftrag an Clayton (Migration 0031)

- **Ablageordner:** Annahme „10 Bodengutachten“ (dort legt auch die Vertragsauslesung den Typ „baugrundauftrag“ ab). Die
  Ordnervorlage hat außerdem „07 Vorabzug / 04 Formular Bodengutachten“. Wäre der passender?
- **Namen im Feld „Vor- und Zuname(n)“:** wie im Planungsprotokoll alle Bauherren ausgeschrieben („A und B“); ohne Namen im
  Kontakt steht die Projektbezeichnung (meist der Nachname). Bei langen Namen wird die Schrift klein (bis 6 pt). So lassen?
- **Auftragshaken auf Seite 2** („Ich / Wir beauftragen clayton …“) setzt die App nicht, das soll der Kunde tun. Oder soll er
  vorab angekreuzt sein?
- **Tel. des Herstellers:** Für Verkäufer gibt es kein Telefonfeld, das Feld bleibt leer. Braucht es eins?
- **Bauherrschaft (falls abweichend):** bleibt immer leer, weil Auftraggeber = Bauherr. Gibt es Fälle mit abweichendem Auftraggeber?
- **Neue Revision von Clayton** (anderes Formular, andere Preise): `npm run vorlagen:hochladen -- --ersetzen` lehnt Vorlagen
  mit fehlenden Feldern ab; bei geänderten Feldnamen `docs/baugrundauftrag/clayton.json` neu erzeugen und Zuordnung anpassen.
- Lärmpegelbereich: Die App leitet ihn aus dem LDEN der Lärmkartierung ab (Besprechung 28.11.2026). Ist das für die
  Hausbaufirmen als Nachweis ausreichend, oder verlangen sie den maßgeblichen Außenlärmpegel nach DIN 4109?
- Schwabenhaus Seite 3, Kreis „B-Plan“ (ohne Beschriftung im Inventar): Bedeutet ein Kreuz „B-Plan vorhanden“?
- Gebäudeklasse aus dem Haustyp: Passt der Vorschlag (EFH/ZFH Klasse 1, mehr als zwei Wohneinheiten Klasse 3)?
- Erdbebenzone: Die App nutzt für Baden-Württemberg die Zonen nach DIN 4149 (GFZ). Erwarten die Hausbaufirmen die Zonen nach
  DIN EN 1998-1?
