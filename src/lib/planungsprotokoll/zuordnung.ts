// Feldzuordnung Seite 1: Formularfeld der Vorlage → Wert aus den Protokolldaten.
// Grundlage: Feld-Inventar docs/planungsprotokoll/<vorlage>.json (scripts/planungsprotokoll/felder.mjs) und der
// Machbarkeitstest (docs/planungsprotokoll-analyse.md). Living Haus und Bien-Zenker haben dieselben Feldnamen.
// Nicht zugeordnet und damit unberührt: alles ab Seite 2 (Ausnahme: Schornsteinfeger, Strom, Wasser und Abwasser bei
// Schwabenhaus, die dort erst auf Seite 2 stehen), das Rich-Text-Feld von Schwabenhaus und die vier Summenfelder der Flächenberechnung von
// Living Haus/Bien-Zenker.

import type { ProtokollVorlage, StandortWert } from "../types";
import { nameAnschrift, type Kontakt, type ProtokollDaten, type ProtokollRolle } from "./daten";

type Wert = (d: ProtokollDaten) => string | null;
export type Zuordnung = Record<string, Wert>;

const rolle = (r: ProtokollRolle) => (d: ProtokollDaten) => d.beteiligte[r];
/** FB-22 kennt nur eine "Genehmigungsbehörde (Gemeinde bzw. Bauamt)": das Bauamt, sonst die Gemeinde. */
const genehmigung = (d: ProtokollDaten): Kontakt => (d.beteiligte.bauamt.name ? d.beteiligte.bauamt : d.beteiligte.gemeinde);

const SCHWABENHAUS: Zuordnung = {
  "BV-Nr": (d) => d.projektNr,
  BauherrName: (d) => d.bauherr.name,
  BauherrStraße: (d) => d.bauherr.strasse,
  BauherrOrt: (d) => d.bauherr.plzOrt,
  BauherrMobil: (d) => d.bauherr.mobil,
  BauherrMail: (d) => d.bauherr.mail,
  BauortPLZ: (d) => d.bauort.plzOrt,
  BauortStr: (d) => d.bauort.strasse,
  BauortGemarkung: (d) => d.bauort.gemarkung,
  BauortOrtsteil: (d) => d.bauort.ortsteil,
  BauortFlurstück: (d) => d.bauort.flurstueck,
  BauortBundesland: (d) => d.bauort.bundesland,
};
// Beteiligte auf Seite 1: "Name/Anschrift", Tel., Mobil, E-Mail
for (const [prefix, r] of [
  ["Architekt", "architekt"],
  ["Vermesser", "vermesser"],
  ["BGGutachter", "baugrundgutachter"],
  ["Erdbau", "erdbauer"],
  ["Keller", "kellerbauer"],
] as const) {
  const k = rolle(r);
  Object.assign(SCHWABENHAUS, {
    [`${prefix}Name`]: (d: ProtokollDaten) => nameAnschrift(k(d)),
    [`${prefix}Tel`]: (d: ProtokollDaten) => k(d).tel,
    [`${prefix}Mobil`]: (d: ProtokollDaten) => k(d).mobil,
    [`${prefix}Mail`]: (d: ProtokollDaten) => k(d).mail,
  });
}
// Genehmigungsbehörde: Gemeinde und Bauaufsicht getrennt, mit Fax, ohne Mobil
for (const [prefix, r] of [
  ["Gemeinde", "gemeinde"],
  ["Bauamt", "bauamt"],
] as const) {
  const k = rolle(r);
  Object.assign(SCHWABENHAUS, {
    [prefix]: (d: ProtokollDaten) => nameAnschrift(k(d)),
    [`${prefix}Tel`]: (d: ProtokollDaten) => k(d).tel,
    [`${prefix}Mail`]: (d: ProtokollDaten) => k(d).mail,
    [`${prefix}Fax`]: (d: ProtokollDaten) => k(d).fax,
  });
}

// Seite 2: Schornsteinfeger und Versorger mit Name und Anschrift getrennt, je ein Telefonfeld. Beim Schornsteinfeger heißt
// es "SchornsteinTel", ist im Formular aber mit "Mobil:" beschriftet: deshalb die Mobilnummer, ohne sie die Festnetznummer.
// Gas und Fernwärme bleiben nach Absprache leer (daten.ts) und sind deshalb nicht zugeordnet.
Object.assign(SCHWABENHAUS, {
  SchornsteinName: (d: ProtokollDaten) => d.beteiligte.schornsteinfeger.name,
  SchornsteinAnschrift: (d: ProtokollDaten) => d.beteiligte.schornsteinfeger.anschrift,
  SchornsteinTel: (d: ProtokollDaten) => d.beteiligte.schornsteinfeger.mobil ?? d.beteiligte.schornsteinfeger.tel,
  SchornsteinMail: (d: ProtokollDaten) => d.beteiligte.schornsteinfeger.mail,
});
for (const [prefix, r] of [
  ["Strom", "strom"],
  ["Wasser", "wasser"],
  ["Abwasser", "abwasser"],
] as const) {
  const k = rolle(r);
  Object.assign(SCHWABENHAUS, {
    [`${prefix}Name`]: (d: ProtokollDaten) => k(d).name,
    [`${prefix}Anschrift`]: (d: ProtokollDaten) => k(d).anschrift,
    [`${prefix}Tel`]: (d: ProtokollDaten) => k(d).tel ?? k(d).mobil,
    [`${prefix}Mail`]: (d: ProtokollDaten) => k(d).mail,
  });
}

const t = (n: string) => `Textfeld 1.${n}`;
const FB22: Zuordnung = {
  [t("01")]: (d) => d.projektNr,
  [t("02")]: (d) => d.bauherr.name,
  [t("03")]: (d) => d.bauherr.strasse,
  [t("05")]: (d) => d.bauherr.plzOrt,
  [t("04")]: (d) => d.bauherr.mobil,
  [t("06")]: (d) => d.bauherr.mail,
  [t("07")]: (d) => d.bauort.strasse,
  [t("10")]: (d) => d.bauort.plzOrt,
  [t("08")]: (d) => d.bauort.gemarkung,
  [t("11")]: (d) => d.bauort.ortsteil,
  [t("09")]: (d) => d.bauort.flurstueck,
  [t("12")]: (d) => d.bauort.bundesland,
};
// Name, Tel., Mobil (nicht bei den Versorgern), E-Mail. Die Nummern folgen nicht der Reihenfolge auf der Seite.
const FB22_ROLLEN: [(d: ProtokollDaten) => Kontakt, string, string, string | null, string][] = [
  [rolle("architekt"), "13", "14", "15", "16"],
  [rolle("vermesser"), "17", "29", "28", "27"],
  [rolle("kellerbauer"), "18", "32", "31", "30"],
  [rolle("erdbauer"), "19", "35", "34", "33"],
  [genehmigung, "20", "38", "37", "36"],
  [rolle("schornsteinfeger"), "21", "41", "40", "39"],
  [rolle("strom"), "22", "44", null, "43"],
  // Gas (23, 42, 47) und Fernwärme (24, 46, 45) bleiben nach Absprache leer und sind deshalb nicht zugeordnet
  [rolle("wasser"), "25", "50", null, "49"],
  [rolle("abwasser"), "26", "48", null, "51"],
];
for (const [k, name, tel, mobil, mail] of FB22_ROLLEN) {
  FB22[t(name)] = (d) => nameAnschrift(k(d));
  FB22[t(tel)] = (d) => k(d).tel;
  if (mobil) FB22[t(mobil)] = (d) => k(d).mobil;
  FB22[t(mail)] = (d) => k(d).mail;
}

export const ZUORDNUNG: Record<ProtokollVorlage, Zuordnung> = {
  schwabenhaus: SCHWABENHAUS,
  "living-haus": FB22,
  "bien-zenker": FB22,
};

/** Werte je Formularfeld (null = leer lassen). */
export function feldwerte(vorlage: ProtokollVorlage, daten: ProtokollDaten): Record<string, string | null> {
  return Object.fromEntries(Object.entries(ZUORDNUNG[vorlage]).map(([feld, wert]) => [feld, wert(daten)]));
}

// ---------------------------------------------------------------------------
// Standortangaben: Ankreuzfelder. Nur übernommene Werte (Tabelle standort_angaben) werden angekreuzt.
// Schwabenhaus (Seite 3): Radio-Gruppen, in der Datei liegt jede Auswahl dreifach übereinander. `widget` zeigt auf die oberste, zuletzt
// gezeichnete Lage: Ein Kreuz in einer unteren Lage wäre vom leeren Kästchen darüber verdeckt. Reihenfolge je Lage von links nach
// rechts. Living Haus/Bien-Zenker (Seite 2): einzelne Kontrollkästchen.
// Die Wasserhärte (Schwabenhaus Seite 9, FB-22 Seite 8) liegt ebenfalls in standort_angaben, kommt aber aus der Versorgersuche.
// Lärm: Der Text der Lärmkartierung hat kein Ziel; angekreuzt wird der daraus abgeleitete Lärmpegelbereich (`laermpegel`, standort.ts).
// Bewusst ohne Ziel: Hochwasser (kein Feld
// in den Vorlagen), Geländehöhe („Höhe über NN“ meint RFB/FFB des Gebäudes) und das
// Rich-Text-Feld der Wasserschutz-Auflagen.
// ---------------------------------------------------------------------------

export interface Ankreuz {
  feld: string;
  /** Nur bei Radio-Gruppen */
  widget?: number;
}

const kk = (n: string): Ankreuz => ({ feld: `Kontrollkästchen 2.${n}` });
const k = (n: string): Ankreuz => ({ feld: `Kontrollkästchen ${n}` });
const sh = (feld: string, widget: number): Ankreuz => ({ feld, widget });
const FB22_ANKREUZ: Record<string, Record<string, Ankreuz | Ankreuz[]>> = {
  schneelast: { "1": kk("03"), "1a": kk("04"), "2": kk("05"), "2a": kk("06"), "3": kk("07") },
  erdbeben: { keine: kk("11"), "0": kk("12"), "1": kk("13"), "2": kk("14"), "3": kk("15") },
  wasserschutz: { keine: kk("16"), "1": kk("17"), "2": kk("18"), "3": kk("19") },
  // Seite 2, „Liegt das Bauvorhaben in einem Radon-Vorsorgegebiet?“: Ja (2.23) und Nein (2.24). Die Kästchen haben im
  // Feldinventar keine Zeilenbeschriftung und fehlten deshalb bis 03.12.2026. Der Wert „Bq/m³“ bleibt Handarbeit.
  radon: { ja: kk("23"), nein: kk("24") },
  // Zeile „Entfernung zu Nord- und Ostsee“; Schwabenhaus fragt das nicht ab
  kueste: { unter30: kk("27"), ueber30: kk("28") },
  // Seite 8, „Wasserhärtebereich“: weich, mittel, hart, sehr hart (Wert aus der Versorgersuche, nicht aus der Standortanalyse)
  wasserhaerte: { weich: { feld: "Kontrollkästchen 8.01" }, mittel: { feld: "Kontrollkästchen 8.02" }, hart: { feld: "Kontrollkästchen 8.03" }, sehr_hart: { feld: "Kontrollkästchen 8.04" } },
  // Seite 2, „B-Plan vorhanden?“
  bplan: { ja: kk("29"), nein: kk("30") },
  // Seite 3: „Schallschutzanforderungen infolge“ → „Anforderungen infolge Straßen-, Bahn-, Flughafen- oder Industrielärm“ →
  // Lärmpegelbereich I bis V. Die Zeile „Auflage aus B-Plan“ (3.03 bis 3.08) bleibt Handarbeit.
  laermpegel: Object.fromEntries(["1", "2", "3", "4", "5"].map((b, i) => [b, [k("3.02"), k("3.09"), k(`3.${10 + i}`)]])),
  // Seite 5: Haustyp und Gebäudeklasse
  haustyp: { efh: k("5.01"), efh_einlieger: [k("5.01"), k("5.02")], zfh: k("5.03"), mfh: k("5.04") },
  gebaeudeklasse: { "1": k("5.05"), "2": k("5.06"), "3": k("5.07") },
};
export const ANKREUZ: Record<ProtokollVorlage, Record<string, Record<string, Ankreuz | Ankreuz[]>>> = {
  schwabenhaus: {
    schneelast: { "1": sh("SLZ", 10), "1a": sh("SLZ", 11), "2": sh("SLZ", 12), "2a": sh("SLZ", 13), "3": sh("SLZ", 14) },
    erdbeben: { "0": sh("Erdbebenzone", 8), "1": sh("Erdbebenzone", 9), "2": sh("Erdbebenzone", 10), "3": sh("Erdbebenzone", 11) },
    radon: { ja: sh("Radon", 4), nein: sh("Radon", 5) },
    // Ein einziger Kreis "Wasserschutzgebiet, Auflagen": angekreuzt, sobald das Grundstück in einem Gebiet liegt
    wasserschutz: { gebiet: sh("Wasserschutz", 2), "1": sh("Wasserschutz", 2), "2": sh("Wasserschutz", 2), "3": sh("Wasserschutz", 2) },
    // Seite 9, „Härtebereich“: nur weich, mittel, hart (mehr als 14 °dH), hier ohne übereinanderliegende Lagen
    wasserhaerte: { weich: sh("Trinkwasserbereich", 0), mittel: sh("Trinkwasserbereich", 1), hart: sh("Trinkwasserbereich", 2), sehr_hart: sh("Trinkwasserbereich", 2) },
    // Seite 5, „Hausart“: Einfamilienhaus, Zweifamilienhaus (auch Einfamilienhaus mit Einliegerwohnung), mehr als 2
    // Nutzungseinheiten. „EFH“ steht ein zweites Mal auf Seite 37 (Checkliste) und wird dort mit angekreuzt.
    haustyp: { efh: sh("Hausart", 0), efh_einlieger: sh("Hausart", 1), zfh: sh("Hausart", 1), mfh: sh("Hausart", 2) },
    gebaeudeklasse: { "1": sh("Gebäudeklasse", 0), "2": sh("Gebäudeklasse", 1), "3": sh("Gebäudeklasse", 2) },
    // Kein Ziel: Lärmpegelbereich (Schwabenhaus fragt nur „Schallschutz Auflagen seitens B-Plan“) und „B-Plan“ (ein
    // einzelner Kreis ohne Beschriftung im Inventar; Bedeutung noch nicht geklärt, docs/offene-fragen.md)
  },
  "living-haus": FB22_ANKREUZ,
  "bien-zenker": FB22_ANKREUZ,
};

/** Bei "keine" hat Schwabenhaus kein eigenes Kästchen: Der leere Kreis sagt dort bereits "nein". */
const OHNE_KREUZ_RICHTIG: Partial<Record<ProtokollVorlage, Record<string, string[]>>> = { schwabenhaus: { wasserschutz: ["keine"] } };

/** Übernommene Werte in Kreuze übersetzen. `offen`: Werte, die diese Vorlage nicht ankreuzen kann (zum Vermerken von Hand). */
export function ankreuzWerte(vorlage: ProtokollVorlage, angaben: Record<string, StandortWert> | undefined): { kreuze: Ankreuz[]; offen: string[] } {
  const kreuze: Ankreuz[] = [];
  const offen: string[] = [];
  for (const [thema, ziele] of Object.entries(ANKREUZ[vorlage])) {
    const a = angaben?.[thema];
    if (!a) continue;
    const ziel = ziele[a.wert];
    if (ziel) kreuze.push(...(Array.isArray(ziel) ? ziel : [ziel]));
    else if (!OHNE_KREUZ_RICHTIG[vorlage]?.[thema]?.includes(a.wert)) offen.push(a.anzeige);
  }
  return { kreuze, offen };
}

/** Kurzer Stand für die Oberfläche: wie viele Felder auf Seite 1 einen Wert bekommen. */
export function feldStand(vorlage: ProtokollVorlage, daten: ProtokollDaten): { gefuellt: number; gesamt: number } {
  const werte = Object.values(feldwerte(vorlage, daten));
  return { gefuellt: werte.filter(Boolean).length, gesamt: werte.length };
}

/** Beteiligte, die die Vorlage vorbefüllt (für den Hinweis „noch leer“; bei Schwabenhaus Schornsteinfeger und Versorger auf Seite 2). */
export const ROLLEN_SEITE1: Record<ProtokollVorlage, ProtokollRolle[]> = {
  schwabenhaus: ["architekt", "vermesser", "baugrundgutachter", "erdbauer", "kellerbauer", "gemeinde", "bauamt", "schornsteinfeger", "strom", "wasser", "abwasser"],
  // Gas und Fernwärme bleiben nach Absprache leer und fehlen deshalb hier (daten.ts, IMMER_LEER)
  "living-haus": ["architekt", "vermesser", "kellerbauer", "erdbauer", "bauamt", "schornsteinfeger", "strom", "wasser", "abwasser"],
  "bien-zenker": ["architekt", "vermesser", "kellerbauer", "erdbauer", "bauamt", "schornsteinfeger", "strom", "wasser", "abwasser"],
};

export const ROLLE_LABEL: Record<ProtokollRolle, string> = {
  architekt: "Architekt (Bürodaten)",
  vermesser: "Vermesser",
  baugrundgutachter: "Baugrundgutachter",
  erdbauer: "Erdbau",
  kellerbauer: "Kellerbauer/Bodenplatte",
  gemeinde: "Gemeinde",
  bauamt: "Bauamt/Bauaufsicht",
  schornsteinfeger: "Schornsteinfeger",
  strom: "Strom",
  gas: "Gas",
  fernwaerme: "Fernwärme",
  wasser: "Wasser",
  abwasser: "Abwasser",
  sonstige: "Sonstige",
};

/** Was auf Seite 1 dieser Vorlage noch leer bleibt, in Worten. */
export const nochLeer = (vorlage: ProtokollVorlage, d: ProtokollDaten): string[] => leereFelder(vorlage, d).map((f) => f.was);

/** Leere Felder auf Seite 1 dieser Vorlage; bei Beteiligten mit der Rolle (für den Grund aus der Suche). */
export function leereFelder(vorlage: ProtokollVorlage, d: ProtokollDaten): { was: string; rolle?: ProtokollRolle }[] {
  const out: { was: string; rolle?: ProtokollRolle }[] = [];
  const feld = (was: string) => out.push({ was });
  if (!d.projektNr) feld("Hausbau-Nr.");
  const b = d.bauherr;
  for (const [v, l] of [
    [b.strasse, "Straße des Bauherrn"],
    [b.plzOrt, "PLZ/Ort des Bauherrn"],
    [b.mobil, "Mobil des Bauherrn"],
    [b.mail, "E-Mail des Bauherrn"],
  ] as const)
    if (!v) feld(l);
  const o = d.bauort;
  for (const [v, l] of [
    [o.strasse, "Bauort Straße"],
    [o.plzOrt, "Bauort PLZ/Ort"],
    [o.gemarkung, "Gemarkung"],
    [o.ortsteil, "Ortsteil"],
    [o.flurstueck, "Flur/Flurstück"],
    [o.bundesland, "Bundesland"],
  ] as const)
    if (!v) feld(l);
  for (const r of ROLLEN_SEITE1[vorlage]) {
    // FB-22: eine Genehmigungsbehörde, Bauamt oder Gemeinde genügt
    if (r === "bauamt" && vorlage !== "schwabenhaus" && (d.beteiligte.bauamt.name || d.beteiligte.gemeinde.name)) continue;
    if (!d.beteiligte[r].name) out.push({ was: r === "bauamt" && vorlage !== "schwabenhaus" ? "Genehmigungsbehörde" : ROLLE_LABEL[r], rolle: r });
  }
  return out;
}
