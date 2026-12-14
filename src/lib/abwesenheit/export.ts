// Jahresübersicht Urlaub und Krankheit als CSV (nur Admins: enthält Salden und Krankheitstage aller Personen).
// Semikolon und Komma als Dezimalzeichen, mit BOM: öffnet sich in Excel mit deutscher Einstellung direkt richtig.

import type { Abwesenheit, ArbeitszeitModell, StaffMember, UrlaubFreigabe, UrlaubsAnspruch } from "../types";
import { arbeitstageText, modellAm } from "./arbeitszeit";
import { hatUrlaubskonto, urlaubsStand, zahl } from "./urlaub";

export interface ExportDaten {
  mitarbeiter: StaffMember[];
  abwesenheiten: Abwesenheit[];
  urlaubsAnspruch: UrlaubsAnspruch[];
  arbeitszeitModelle?: ArbeitszeitModell[];
  urlaubFreigaben?: UrlaubFreigabe[];
}

export const EXPORT_SPALTEN = [
  "Mitarbeiter",
  "Arbeitstage",
  "Wochenstunden",
  "Jahresurlaub",
  "Übertrag Vorjahr",
  "Gesamtanspruch",
  "Genommen",
  "davon übernommen",
  "Geplant (genehmigt)",
  "Beantragt (offen)",
  "Saldo",
  "Übertrag verbraucht",
  "Krankheitstage",
  "Krankmeldungen nicht gemeldet",
  "Überstundenabbau Tage",
  "Überstundenabbau Stunden",
  "Bestätigt am",
  "Notiz",
] as const;

function zelle(v: string): string {
  return /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Datum der letzten Bestätigung einer Person für das Jahr (ISO-Zeitstempel), oder null. */
export function letzteFreigabe(userId: string, jahr: number, freigaben: readonly UrlaubFreigabe[] = []): UrlaubFreigabe | null {
  let best: UrlaubFreigabe | null = null;
  for (const f of freigaben) if (f.userId === userId && f.jahr === jahr && (!best || f.bestaetigtAm > best.bestaetigtAm)) best = f;
  return best;
}

export function jahresuebersichtZeilen(d: ExportDaten, jahr: number, heute: string): string[][] {
  const stichtag = heute < `${jahr}-12-31` ? heute : `${jahr}-12-31`;
  return d.mitarbeiter
    .filter(hatUrlaubskonto)
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((m) => {
      const s = urlaubsStand(m.id, jahr, d.abwesenheiten, d.urlaubsAnspruch, { modelle: d.arbeitszeitModelle, heute });
      const modell = modellAm(m.id, stichtag, d.arbeitszeitModelle);
      const freigabe = letzteFreigabe(m.id, jahr, d.urlaubFreigaben);
      const notiz = d.urlaubsAnspruch.find((a) => a.userId === m.id && a.jahr === jahr)?.notiz ?? "";
      return [
        m.name,
        modell ? arbeitstageText(modell.arbeitstage) : "Mo–Fr",
        modell?.wochenstunden != null ? zahl(modell.wochenstunden) : "",
        zahl(s.anspruch),
        zahl(s.uebertrag),
        zahl(s.anspruch + s.uebertrag),
        zahl(s.genommen),
        zahl(s.uebernommen),
        zahl(s.geplant),
        zahl(s.beantragt),
        zahl(s.saldo),
        zahl(s.ausUebertrag),
        zahl(s.krank),
        String(s.krankNichtGemeldet),
        zahl(s.ueberstundenTage),
        zahl(s.ueberstundenStunden),
        freigabe ? `${freigabe.bestaetigtAm.slice(8, 10)}.${freigabe.bestaetigtAm.slice(5, 7)}.${freigabe.bestaetigtAm.slice(0, 4)}` : "",
        notiz,
      ];
    });
}

export function jahresuebersichtCsv(d: ExportDaten, jahr: number, heute: string): string {
  const zeilen = [EXPORT_SPALTEN as readonly string[], ...jahresuebersichtZeilen(d, jahr, heute)];
  return "﻿" + zeilen.map((z) => z.map(zelle).join(";")).join("\r\n") + "\r\n";
}
