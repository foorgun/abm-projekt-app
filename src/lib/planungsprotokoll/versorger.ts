// Bauamt, Wasser, Abwasser und Strom vorschlagen (Planungsprotokoll Seite 1). Prüfen und Lesen der Antwort liegen in
// supabase/functions/versorger-suche/logic.ts (ohne Importe, damit die Edge Function dieselbe Datei nutzt). Hier: Anfrage
// aus den Protokolldaten, Übernahme ins Formular, Links zum Gegenprüfen beim Strom, Demo-Antwort.

import { ortTauglich } from "../../../supabase/functions/standort-analyse/logic";
import { HAERTE_TEXT, type Anfrage, type Antwort, type Haerte, type HaerteBereich, type Vorschlag, type VersorgerRolle } from "../../../supabase/functions/versorger-suche/logic";
import type { StandortWert } from "../types";
import type { ProtokollDaten } from "./daten";

export { antwortLesen, cacheAktuell, cacheSchluessel, haerteBereich, haerteLesen, HAERTE_BEREICHE, HAERTE_GRENZEN_DH, HAERTE_TEXT, speichern, frage, kostenEur, parseAnfrage, ROLLE_TEXT, VERSORGER_ROLLEN } from "../../../supabase/functions/versorger-suche/logic";
export type { Haerte, HaerteBereich } from "../../../supabase/functions/versorger-suche/logic";
export type { Anfrage as VersorgerAnfrage, Antwort as VersorgerAntwort, Fehler as VersorgerFehler, Sicherheit, Vorschlag, VersorgerRolle } from "../../../supabase/functions/versorger-suche/logic";

/**
 * Anfrage aus dem Bauort: PLZ und Ort aus „PLZ Ort“ des Protokolls, dazu Ortsteil und Bundesland. Ohne PLZ oder Ort gibt es
 * keine Anfrage, sondern den Hinweis, was fehlt. Die Straße geht bewusst nicht an den KI-Dienst.
 */
export function versorgerAnfrage(bauort: ProtokollDaten["bauort"]): { anfrage: Anfrage | null; fehlt: string | null } {
  const m = bauort.plzOrt?.match(/^(\d{5})\s+(.+)$/);
  if (!m) return { anfrage: null, fehlt: bauort.plzOrt ? "Die PLZ des Bauorts fehlt: bitte in der Übersicht bei „Projektdaten“ im Feld „Bauort PLZ“ eintragen." : "PLZ und Ort des Bauorts fehlen: bitte in der Übersicht bei „Projektdaten“ eintragen." };
  // "Ulm-Söflingen" → Ort "Ulm", Ortsteil "Söflingen", wenn kein Ortsteil eingetragen ist
  const [ort, teil] = m[2].split(/\s*-\s*(?=[A-ZÄÖÜ])/);
  // Ein falsch zerlegter Ort („Ulm - Einsingen,Rappenstraße“) kostet eine teure Websuche ohne Ergebnis: vorher abfangen
  if (!ortTauglich(m[2])) return { anfrage: null, fehlt: `Der Bauort „${m[2]}“ sieht nicht wie ein Ortsname aus. Bitte in der Übersicht bei „Projektdaten“ die Bauadresse als „Straße, PLZ Ort“ eintragen.` };
  return { anfrage: { plz: m[1], ort, ortsteil: bauort.ortsteil ?? teil ?? null, bundesland: bauort.bundesland }, fehlt: null };
}

/** Vorschlag als Formularwerte (Name, Anschrift, Tel., E-Mail; Mobil und Fax bleiben leer). */
export const kontaktAusVorschlag = (v: Vorschlag) => ({ name: v.name, address: v.anschrift ?? "", phone: v.tel ?? "", mobile: "", email: v.email ?? "", fax: "" });

/** Strom zum Gegenprüfen: Abfrage „Bin ich im Netzgebiet?“ von Westnetz und das Portal aller Verteilnetzbetreiber. */
export const STROM_PRUEFEN = [
  { label: "Westnetz prüfen", url: "https://www.westnetz.de/de/einspeisen/netzgebiet-endverbraucher.html#/" },
  { label: "VNBdigital", url: "https://www.vnbdigital.de/" },
] as const;

/** Schlüssel der Wasserhärte in den Standortangaben (Tabelle standort_angaben): Von dort kommt das Kreuz ins PDF. */
export const HAERTE_THEMA = "wasserhaerte";
export const HAERTE_LABEL = "Wasserhärtebereich";

const dhText = (n: number) => String(n).replace(".", ",");
/** „14,2 °dH“ bzw. „12 bis 16 °dH“; ohne Zahl leer. */
export const haerteDh = (h: Haerte): string => (h.dhVon === null || h.dhBis === null ? "" : h.dhVon === h.dhBis ? `${dhText(h.dhVon)} °dH` : `${dhText(h.dhVon)} bis ${dhText(h.dhBis)} °dH`);

/** Wasserhärte als übernommene Standortangabe. `bereich` ist die Auswahl im Formular; weicht sie vom Vorschlag ab, gilt sie als von Hand geändert. */
export function haerteWert(bereich: HaerteBereich, h: Haerte | null | undefined, abgerufenAm: string | null): StandortWert {
  const dh = h ? haerteDh(h) : "";
  return {
    wert: bereich,
    anzeige: `${HAERTE_TEXT[bereich]}${dh ? ` (${dh})` : ""}`,
    quelle: h ? (h.quelle ?? "KI-Websuche beim Wasserversorger") : null,
    abgerufenAm: h ? abgerufenAm : null,
    geaendert: !h || h.bereich !== bereich,
  };
}

export const QUELLE_HINWEIS_VERSORGER = "Vorschlag einer KI-Websuche auf offiziellen Seiten. Bitte prüfen, bevor du übernimmst.";

/** Feste Beispielantwort im Demo-Modus (erfundene Daten, keine echte Suche). */
export function demoVersorger(a: Anfrage): Antwort {
  const ort = a.ort;
  const v = (name: string, rest: Partial<Vorschlag> = {}): Vorschlag => ({
    name,
    anschrift: `Rathausplatz 1, ${a.plz} ${ort}`,
    tel: "0731 0000000",
    email: null,
    quelle: "https://example.org/demo",
    sicherheit: "mittel",
    hinweis: "Demo-Antwort, keine echte Suche.",
    ...rest,
  });
  const vorschlaege: Partial<Record<VersorgerRolle, Vorschlag>> = {
    bauamt: v(`Stadt ${ort}, Bauordnungsamt (Demo)`, { sicherheit: "hoch", email: "bauordnung@demo.example" }),
    wasser: v(`Stadtwerke ${ort} (Demo)`, { haerte: { dhVon: 15.2, dhBis: 15.2, bereich: "hart", sicher: true, quelle: "https://example.org/demo", hinweis: "Demo-Wert, keine echte Suche." } }),
    abwasser: v(`Stadt ${ort}, Tiefbauamt (Demo)`),
    strom: v("Netzgesellschaft Demo GmbH", { anschrift: "Netzweg 5, 70000 Musterstadt", sicherheit: "niedrig" }),
  };
  return { ok: true, vorschlaege, gespeichert: false, abgerufenAm: new Date().toISOString() };
}
