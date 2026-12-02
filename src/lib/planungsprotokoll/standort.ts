// Standortangaben fürs Planungsprotokoll: Zuordnung und Abfragen liegen in supabase/functions/standort-analyse/logic.ts
// (ohne Importe, damit die Edge Function dieselbe Datei nutzt). Hier: Übernahme, Auswahl fürs Formular, Demo-Antwort.

import { adresseText, anfrageAusProjekt, THEMEN, viewerFuer, type Ergebnis, type Projektangaben, type StandortAntwort, type StandortFehler, type Thema, type Verwaltung } from "../../../supabase/functions/standort-analyse/logic";
import type { PartyInput } from "../repo";
import type { ProjectParty, StandortWert } from "../types";

export { THEMA_LABEL, THEMEN, MAX_ANALYSEN_PRO_TAG } from "../../../supabase/functions/standort-analyse/logic";
export type { Ergebnis, Genauigkeit, Projektangaben, StandortAntwort, StandortFehler, Status, Thema, Verwaltung } from "../../../supabase/functions/standort-analyse/logic";

/**
 * Gemeindeverwaltung als Beteiligte „Gemeinde“ (Seite 1). Name, Anschrift und E-Mail kommen aus dem Verzeichnis. Bei derselben
 * Gemeinde bleiben Tel., Mobil und Fax stehen (das Verzeichnis hat keine); bei einer anderen werden sie geleert.
 */
export function gemeindeAusVerwaltung(v: Verwaltung, bisher: ProjectParty | undefined): PartyInput {
  const gleich = bisher?.name.trim().toLowerCase() === v.name.trim().toLowerCase();
  return { name: v.name, address: v.anschrift, email: v.email ?? (gleich ? (bisher?.email ?? null) : null), ...(gleich ? {} : { phone: null, mobile: null, fax: null }) };
}

/** Auswahlwerte der Felder, die im PDF angekreuzt werden. Die übrigen Themen sind Freitext. */
export const AUSWAHL: Partial<Record<Thema, { wert: string; text: string }[]>> = {
  schneelast: ["1", "1a", "2", "2a", "3", "3a", ">3a"].map((z) => ({ wert: z, text: `Zone ${z}` })),
  erdbeben: [{ wert: "keine", text: "Keine Erdbebenzone" }, ...["0", "1", "2", "3"].map((z) => ({ wert: z, text: `Zone ${z}` }))],
  radon: [{ wert: "ja", text: "Radonvorsorgegebiet" }, { wert: "nein", text: "Kein Radonvorsorgegebiet" }],
  wasserschutz: [
    { wert: "keine", text: "Kein Wasserschutzgebiet" },
    { wert: "gebiet", text: "Wasserschutzgebiet, Zone offen" },
    ...["1", "2", "3"].map((z) => ({ wert: z, text: `Wasserschutzgebiet, Zone ${["I", "II", "III"][Number(z) - 1]}` })),
  ],
  hochwasser: [{ wert: "ja", text: "Im HQ100-Gebiet" }, { wert: "nein", text: "Nicht im kartierten HQ100-Gebiet" }],
  kueste: [{ wert: "unter30", text: "Radius unter 30 km" }, { wert: "ueber30", text: "Radius über 30 km" }],
};

// ---------------------------------------------------------------------------
// Weitere Angaben fürs Protokoll (Besprechung 28.11.2026). Sie liegen wie die Wasserhärte bei den Standortangaben
// (standort_angaben.angaben), kommen aber nicht aus der Standortanalyse: Lärmpegelbereich (abgeleitet aus der
// Lärmkartierung), B-Plan, Haustyp und Gebäudeklasse (von Hand, Gebäudeklasse mit Vorschlag aus dem Haustyp).
// ---------------------------------------------------------------------------

export const ANGABE_THEMEN = ["laermpegel", "bplan", "haustyp", "gebaeudeklasse"] as const;
export type AngabeThema = (typeof ANGABE_THEMEN)[number];
export const ANGABE_LABEL: Record<AngabeThema, string> = {
  laermpegel: "Lärmpegelbereich (Verkehrs- und Industrielärm)",
  bplan: "Bebauungsplan vorhanden",
  haustyp: "Haustyp",
  gebaeudeklasse: "Gebäudeklasse",
};
const ROEMISCH = ["I", "II", "III", "IV", "V"];
/**
 * Obergrenzen der Lärmpegelbereiche I bis V in dB(A), wie sie im Formular FB-22 stehen („I (S =< 55 dB)“ … „V (S =< 75 dB)“).
 * ANNAHME aus der Besprechung vom 28.11.2026: Der Pegel der Lärmkartierung (LDEN) wird wie der maßgebliche Außenlärmpegel
 * behandelt („grüner Bereich: 55 dB ankreuzen“, „75 dB entspricht Lärmpegelbereich V“). Fachlich ist das eine Näherung,
 * kein Schallgutachten nach DIN 4109; deshalb bleibt der Wert in der App änderbar.
 */
export const LAERMPEGEL_GRENZEN_DB = [55, 60, 65, 70, 75] as const;
export const ANGABE_AUSWAHL: Record<AngabeThema, { wert: string; text: string }[]> = {
  laermpegel: LAERMPEGEL_GRENZEN_DB.map((db, i) => ({ wert: String(i + 1), text: `${ROEMISCH[i]} (bis ${db} dB)` })),
  bplan: [{ wert: "ja", text: "Ja" }, { wert: "nein", text: "Nein" }],
  haustyp: [
    { wert: "efh", text: "Einfamilienhaus" },
    { wert: "efh_einlieger", text: "Einfamilienhaus mit weiterer Wohneinheit" },
    { wert: "zfh", text: "Zweifamilienhaus" },
    { wert: "mfh", text: "Mehr als 2 Wohneinheiten" },
  ],
  gebaeudeklasse: ["1", "2", "3"].map((k) => ({ wert: k, text: `Klasse ${k}` })),
};

/**
 * Höchster LDEN aus dem Text der Lärmkartierung („Straße LDEN 55 bis 60 dB(A)“, „Straße LDEN 58 dB(A), LNight 49 dB(A);
 * Schiene LDEN 61 dB(A)“, „LDEN über 75 dB(A)“). Bei einer Spanne zählt die Obergrenze, „über N“ ist unendlich. Kein LDEN: null.
 */
export function ldenAus(wert: string | null | undefined): number | null {
  if (!wert) return null;
  const pegel = [...wert.matchAll(/LDEN\s+(über\s+)?(?:\d+(?:[.,]\d+)?\s+bis\s+)?(\d+(?:[.,]\d+)?)\s*dB/g)].map((m) => (m[1] ? Infinity : Number(m[2].replace(",", "."))));
  return pegel.length ? Math.max(...pegel) : null;
}

/** Lärmpegelbereich „1“ bis „5“ zum Pegel; ohne Pegel oder über 75 dB (im Formular kein Kästchen): null. */
export function laermpegelAus(wert: string | null | undefined): string | null {
  const db = ldenAus(wert);
  if (db === null) return null;
  const i = LAERMPEGEL_GRENZEN_DB.findIndex((g) => db <= g);
  return i < 0 ? null : String(i + 1);
}

/**
 * Vorschlag der Gebäudeklasse aus dem Haustyp. ANNAHME (Besprechung: „Einfamilienhaus meist Klasse 1“): freistehende Ein- und
 * Zweifamilienhäuser Klasse 1, mehr als zwei Wohneinheiten Klasse 3. Doppelhaushälften (Klasse 2) kennt der Haustyp nicht.
 */
export function gebaeudeklasseAus(haustyp: string | null | undefined): string | null {
  if (haustyp === "efh" || haustyp === "efh_einlieger" || haustyp === "zfh") return "1";
  return haustyp === "mfh" ? "3" : null;
}

/** Ist aus der Standortanalyse schon etwas übernommen? Von Hand gewählte Angaben (Haustyp, B-Plan …) und die Wasserhärte zählen nicht. */
export const hatStandortwerte = (angaben: Record<string, StandortWert> | undefined): boolean => !!angaben && THEMEN.some((t) => angaben[t]);

/** Von Hand gewählte Angabe als gespeicherter Wert. */
export function angabeWert(thema: AngabeThema, wert: string, quelle: string | null = null): StandortWert {
  const text = ANGABE_AUSWAHL[thema].find((a) => a.wert === wert)?.text ?? wert;
  return { wert, anzeige: text, quelle, abgerufenAm: null, geaendert: !quelle };
}

export interface Zeile {
  thema: Thema;
  gewaehlt: boolean;
  wert: string;
}

/** Ausgangszustand der Liste: Ermitteltes mit Wert, unsichere Werte und Fehlendes nicht angehakt. */
export function zeilenAus(ergebnisse: Ergebnis[]): Zeile[] {
  return ergebnisse.map((e) => ({ thema: e.thema, gewaehlt: e.status === "ermittelt" && e.vorgewaehlt, wert: e.wert ?? "" }));
}

/**
 * Was "Alle übernehmen" speichert: nur angehakte, ermittelte Zeilen mit Wert. Bisher Übernommenes bleibt erhalten, außer bei
 * Themen, die jetzt einen neuen Wert bekommen. Nicht ermittelbare Themen können so nie einen Wert erhalten.
 */
export function uebernahme(ergebnisse: Ergebnis[], zeilen: Zeile[], bisher: Record<string, StandortWert> = {}): Record<string, StandortWert> {
  const out: Record<string, StandortWert> = { ...bisher };
  for (const z of zeilen) {
    const e = ergebnisse.find((x) => x.thema === z.thema);
    const wert = z.wert.trim();
    if (!e || e.status !== "ermittelt" || !z.gewaehlt || !wert) continue;
    const geaendert = wert !== e.wert;
    const auswahl = AUSWAHL[z.thema]?.find((a) => a.wert === wert)?.text;
    out[z.thema] = { wert, anzeige: geaendert ? (auswahl ?? wert) : (e.anzeige ?? wert), quelle: e.quelle, abgerufenAm: e.abgerufenAm, geaendert };
  }
  // Lärmpegelbereich aus der Lärmkartierung, solange keiner gewählt ist. Ohne kartierten Pegel bleibt er leer (nichts ankreuzen).
  const laerm = ergebnisse.find((x) => x.thema === "laerm");
  const bereich = laerm?.status === "ermittelt" ? laermpegelAus(laerm.wert) : null;
  if (bereich && !out.laermpegel) {
    out.laermpegel = { wert: bereich, anzeige: `${ROEMISCH[Number(bereich) - 1]} (bis ${LAERMPEGEL_GRENZEN_DB[Number(bereich) - 1]} dB), aus der Lärmkartierung: ${laerm!.anzeige ?? laerm!.wert}`, quelle: laerm!.quelle, abgerufenAm: laerm!.abgerufenAm, geaendert: false };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Demo-Modus: feste Beispielantwort, kein Dienst wird abgefragt
// ---------------------------------------------------------------------------

const DEMO_QUELLE = "Demo-Modus: erfundener Beispielwert";
const DEMO_WERTE: Partial<Record<Thema, Pick<Ergebnis, "wert" | "anzeige" | "hinweis" | "vorgewaehlt">>> = {
  schneelast: { wert: "2", anzeige: "Zone 2", hinweis: null, vorgewaehlt: true },
  hoehe: { wert: "480 m", anzeige: "etwa 480 m ü. NN", hinweis: "Gelände-Übersichtswert, kein Vermesserwert.", vorgewaehlt: true },
  radon: { wert: "nein", anzeige: "Kein Radonvorsorgegebiet, Bodenluft 20 bis 40 kBq/m³", hinweis: null, vorgewaehlt: true },
  wasserschutz: { wert: "gebiet", anzeige: "Wasserschutzgebiet Musterried", hinweis: "Die Quelle nennt keine Zone. Die genaue Zone bitte wählen.", vorgewaehlt: true },
  hochwasser: { wert: "nein", anzeige: "Nicht im kartierten HQ100-Gebiet", hinweis: null, vorgewaehlt: true },
  kueste: { wert: "ueber30", anzeige: "Radius über 30 km", hinweis: null, vorgewaehlt: true },
  laerm: { wert: "Straße LDEN 58 dB(A), LNight 49 dB(A)", anzeige: "Straße: LDEN 58 dB(A), LNight 49 dB(A)", hinweis: "Kein Ersatz für den Lärmpegelbereich nach DIN 4109.", vorgewaehlt: false },
};
const DEMO_GRUND: Partial<Record<Thema, string>> = {
  erdbeben: "Demo-Modus: Beispiel für ein nicht ermittelbares Feld (die Zone hängt von der Gemarkung ab).",
  strom: "Demo-Modus: Es gibt keine amtliche, frei nutzbare Zuordnung von Standort zu Netzbetreiber.",
};

/** Dieselben Prüfungen wie im Echtbetrieb (fehlende Angaben, Bundesland), dann eine feste Antwort. */
export function demoStandort(p: Projektangaben, jetzt = new Date()): StandortAntwort | StandortFehler {
  const { anfrage, fehler } = anfrageAusProjekt(p);
  if (!anfrage) return fehler!;
  const am = jetzt.toISOString();
  return {
    ok: true,
    adresse: adresseText(anfrage),
    bundesland: anfrage.land,
    gemeinde: "Musterstadt",
    genauigkeit: "haus",
    // erfundener Punkt für das Kartenbild der Lärmkartierung
    punkt: { lat: 48.4, lon: 9.98 },
    // erfundene PLZ, wie die echte Funktion nur ohne PLZ am Projekt
    plz: anfrage.plz ? null : "89000",
    verwaltung: { name: "Gemeindeverwaltung Musterstadt", anschrift: "Rathausplatz 1, 89000 Musterstadt", email: "rathaus@musterstadt.example", quelle: DEMO_QUELLE },
    ergebnisse: THEMEN.map((thema): Ergebnis => {
      const w = DEMO_WERTE[thema];
      return w
        ? { thema, status: "ermittelt", ...w, quelle: DEMO_QUELLE, abgerufenAm: am, grund: null, viewer: null }
        : { thema, status: "nicht_ermittelbar", wert: null, anzeige: null, hinweis: null, quelle: null, abgerufenAm: null, grund: DEMO_GRUND[thema] ?? null, viewer: viewerFuer(thema, anfrage.land), vorgewaehlt: false };
    }),
  };
}
