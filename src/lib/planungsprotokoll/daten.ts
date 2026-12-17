// Planungsprotokoll: aus Projekt, Bauherr, Beteiligten und Bürodaten die Werte für Seite 1 bilden. Reine Funktionen.
// Fehlt etwas, bleibt der Wert null (das Feld im PDF bleibt leer); es gibt keinen Fehler.

import { anschriftZerlegen, bauortFelder } from "../../../supabase/functions/standort-analyse/logic";
import { bundeslandName } from "../bundesland";
import type { BauherrContact, BueroDaten, Dataset, PartyRole, ProjectParty } from "../types";

/** Beteiligte, wie sie im Protokoll vorkommen ("architekt" kommt aus den Bürodaten, ggf. mit Sachbearbeiter). */
export const PROTOKOLL_ROLLEN = [
  "architekt",
  "vermesser",
  "baugrundgutachter",
  "erdbauer",
  "kellerbauer",
  "gemeinde",
  "bauamt",
  "schornsteinfeger",
  "strom",
  "gas",
  "fernwaerme",
  "wasser",
  "abwasser",
  "sonstige",
] as const;
export type ProtokollRolle = (typeof PROTOKOLL_ROLLEN)[number];

export interface Kontakt {
  name: string | null;
  anschrift: string | null;
  tel: string | null;
  mobil: string | null;
  mail: string | null;
  fax: string | null;
}

export interface ProtokollDaten {
  projektNr: string | null;
  bauherr: { name: string | null; strasse: string | null; plzOrt: string | null; mobil: string | null; mail: string | null };
  bauort: { strasse: string | null; plzOrt: string | null; gemarkung: string | null; ortsteil: string | null; flurstueck: string | null; bundesland: string | null };
  beteiligte: Record<ProtokollRolle, Kontakt>;
}

const clean = (v: string | null | undefined): string | null => {
  const t = v?.replace(/\s+/g, " ").trim();
  return t ? t : null;
};
const join = (parts: (string | null | undefined)[], sep: string): string | null => clean(parts.map(clean).filter(Boolean).join(sep));

/**
 * Anschrift in einer Zeile aufteilen: "Größlestraße 7, 89077 Ulm" oder "89077 Ulm, Größlestraße 7" → Straße, PLZ, Ort. Nur bei
 * eindeutiger Form (fünfstellige PLZ vor dem Ort); sonst nichts raten. Gemeinsam mit der Standortanalyse (anschriftZerlegen).
 */
export const splitAnschrift = (text: string | null | undefined): { strasse: string | null; plz: string | null; ort: string | null } => anschriftZerlegen(text);

const EMAIL = /[^\s,;]+@[^\s,;]+\.[a-z]{2,}/i;
const PHONE = /\+?\d[\d\s/()-]{5,}\d/;
/** Aus der alten Kontaktzeile Telefon und E-Mail lesen (z. B. "0731 12345, info@firma.de"). */
export function splitKontaktzeile(text: string | null | undefined): { tel: string | null; mail: string | null } {
  const t = clean(text) ?? "";
  return { tel: clean(t.match(PHONE)?.[0]), mail: clean(t.match(EMAIL)?.[0]) };
}

/** Handynummer (deutsches Mobilnetz 015x, 016x, 017x)? */
export const istMobil = (tel: string | null | undefined): boolean => /^(\+49|0049|0)\s*1[5-7]/.test((tel ?? "").replace(/[\s/()-]/g, ""));

const leer: Kontakt = { name: null, anschrift: null, tel: null, mobil: null, mail: null, fax: null };

function kontaktAus(p: ProjectParty | undefined): Kontakt {
  if (!p) return { ...leer };
  const alt = splitKontaktzeile(p.contact);
  return {
    name: clean(p.name),
    anschrift: clean(p.address),
    tel: clean(p.phone) ?? alt.tel,
    mobil: clean(p.mobile),
    mail: clean(p.email) ?? alt.mail,
    fax: clean(p.fax),
  };
}

/**
 * Feste Regeln für Seite 1 (Absprache mit ABM, 11.11.2026, docs/entscheidungen.md):
 * - Architekt: nur das Büro (Bürodaten), keine Personennamen.
 * - Baugrundgutachter: immer der Standard aus den Bürodaten (Clayton). Nur ohne Standard der Eintrag im Projekt.
 * - Vermesser: der Eintrag im Projekt (aus dem Vermesservertrag oder von Hand), sonst leer. Geändert am 02.12.2026:
 *   Vorher stand auch hier der Standard, also der Baugrundgutachter mit seiner Baugrund-Adresse.
 * - Kellerbauer/Bodenplatte: die Hausbaufirma. Ein Eintrag im Projekt geht vor, z. B. „Bauseits“ bei Kauf ohne Keller/Bodenplatte.
 * - Erdbau: „nicht bekannt“, solange im Projekt keiner steht.
 * - Gas und Fernwärme: bleiben leer.
 */
export const BAUSEITS = "Bauseits";
export const ERDBAU_UNBEKANNT = "nicht bekannt";
/** Rollen, die das Protokoll immer leer lässt, auch wenn im Projekt etwas steht. */
export const IMMER_LEER: readonly ProtokollRolle[] = ["gas", "fernwaerme"];

/** Architekt: nur die Bürodaten (Name, Anschrift, Tel., Mobil, E-Mail des Büros). */
export function architektKontakt(buero: BueroDaten | null): Kontakt {
  return { name: clean(buero?.name), anschrift: clean(buero?.anschrift), tel: clean(buero?.tel), mobil: clean(buero?.mobil), mail: clean(buero?.email), fax: null };
}

/** Standard-Gutachter aus den Bürodaten (Migration 0029), sonst null. */
export function standardGutachter(buero: BueroDaten | null): Kontakt | null {
  const g = buero?.gutachter;
  if (!clean(g?.name)) return null;
  return { name: clean(g?.name), anschrift: clean(g?.anschrift), tel: clean(g?.tel), mobil: clean(g?.mobil), mail: clean(g?.email), fax: null };
}

/** Baugrundgutachter: immer der Standard aus den Bürodaten; nur ohne Standard der Eintrag im Projekt. */
export function gutachterKontakt(buero: BueroDaten | null, projekt: ProjectParty | undefined): Kontakt {
  return standardGutachter(buero) ?? kontaktAus(projekt);
}

/** Kellerbauer: Eintrag im Projekt (z. B. „Bauseits“), sonst die Hausbaufirma (nur der Name). */
export function kellerKontakt(projekt: ProjectParty | undefined, hausbaufirma: string | null | undefined): Kontakt {
  if (projekt && clean(projekt.name)) return kontaktAus(projekt);
  return { ...leer, name: clean(hausbaufirma) };
}

/** „Bauseits“ (Bauherr lässt Keller/Bodenplatte selbst ausführen)? */
export const istBauseits = (name: string | null | undefined): boolean => clean(name)?.toLocaleLowerCase("de") === BAUSEITS.toLocaleLowerCase("de");

/** Name und Anschrift in einem Feld ("Name/Anschrift", große Namensfelder). */
export const nameAnschrift = (k: Kontakt): string | null => join([k.name, k.anschrift], ", ");

/** Alle Bauherren in einer Zeile: "A", "A und B", "A, B und C". */
function bauherrNamen(erster: string, contact: BauherrContact | null): string {
  const namen = [erster, contact?.name2, contact?.name3, contact?.name4].map(clean).filter(Boolean);
  const letzter = namen.pop();
  return namen.length ? `${namen.join(", ")} und ${letzter}` : (letzter ?? "");
}

function bauherrTeil(contact: BauherrContact | null, label: string) {
  // Getrennte Felder gehen vor; nur wenn keines gesetzt ist, wird die alte Zeile aufgeteilt
  const getrennt = clean(contact?.street) || clean(contact?.postalCode) || clean(contact?.city);
  const alt = getrennt ? { strasse: null, plz: null, ort: null } : splitAnschrift(contact?.address);
  const phone = clean(contact?.phone);
  return {
    name: bauherrNamen(clean(contact?.name) ?? label, contact),
    strasse: clean(contact?.street) ?? alt.strasse,
    plzOrt: join([clean(contact?.postalCode) ?? alt.plz, clean(contact?.city) ?? alt.ort], " "),
    // Das Protokoll fragt nur "Mobil": ohne eigene Mobilnummer die Telefonnummer, wenn sie eine Handynummer ist
    mobil: clean(contact?.mobile) ?? (istMobil(phone) ? phone : null),
    mail: clean(contact?.email),
  };
}

/** „Erdbeerweg 38, Musterstadt“ → „Erdbeerweg 38“, wenn der letzte Teil der Ort ist; sonst unverändert (z. B. „Baugebiet X, Flst. 1“). */
export function strasseOhneOrt(zeile: string | null | undefined, ort: string | null): string | null {
  const teile = (clean(zeile) ?? "").split(",").map((t) => t.trim());
  const letzter = teile[teile.length - 1].toLowerCase();
  const gleich = !!ort && teile.length > 1 && (letzter === ort.toLowerCase() || letzter === ort.replace(/^\d{5}\s+/, "").toLowerCase());
  return clean((gleich ? teile.slice(0, -1) : teile).join(", "));
}

/**
 * Bauort einzeln, wie das Protokoll ihn liest: Straße/Baugebiet und PLZ aus den getrennten Feldern, sonst aus der Bauadresse.
 * Für die Felder „Straße/Baugebiet“ und „Bauort PLZ“ in den Projektdaten.
 */
export function bauortEinzeln(contact: BauherrContact | null, location: string | null): { strasse: string | null; plz: string | null } {
  const b = bauortTeil(contact, { location });
  return { strasse: b.strasse, plz: b.plzOrt?.match(/^(\d{5})\b/)?.[1] ?? null };
}

/** Ausgelesene Bauadresse in Einzelfelder: mit PLZ aufgeteilt; ohne PLZ ist die Zeile (ohne den Ort am Ende) die Straße bzw. das Baugebiet. */
export function bauortAusZeile(zeile: string | null | undefined, ort: string | null): { strasse: string | null; plz: string | null; ort: string | null } {
  const a = splitAnschrift(zeile);
  return a.plz ? a : { strasse: strasseOhneOrt(zeile, ort), plz: null, ort: null };
}

/** Bauadresse als eine Zeile aus den Einzelfeldern („Straße, PLZ Ort“), für Posteingang und Dublettenprüfung. */
export function bauzeile(strasse: string | null | undefined, plz: string | null | undefined, ort: string | null | undefined): string | null {
  return join([strasse, join([plz, clean(ort)?.replace(/^\d{5}\s+/, "")], " ")], ", ");
}

function bauortTeil(contact: BauherrContact | null, project: { location: string | null; flur?: string | null; flurstueck?: string | null; gemarkung?: string | null; bundesland?: string | null }) {
  // Falsch zerlegte getrennte Felder (z. B. Ort „Ulm - Einsingen,Rappenstraße“ aus einer älteren Auslesung) zählen nicht
  const site = bauortFelder(contact ?? {});
  const getrennt = site.strasse || site.plz || site.ort;
  const roh = splitAnschrift(contact?.buildingAddress);
  const alt = getrennt ? { strasse: null, plz: null, ort: null } : roh;
  // Nur PLZ oder Ort getrennt eingetragen (z. B. die nachträglich ermittelte PLZ): Die Straße kommt weiter aus der Bauadresse,
  // bei „Straße, Ort“ ohne den Ort am Ende
  const ausZeile = roh.plz ? roh.strasse : strasseOhneOrt(contact?.buildingAddress, site.ort ?? clean(project.location));
  const ort = site.ort ?? alt.ort ?? (getrennt ? roh.ort : null) ?? clean(project.location);
  const flur = clean(project.flur);
  const flst = clean(project.flurstueck);
  return {
    // Ohne aufteilbare Form steht die Bauadresse unverändert im Feld "Straße/Baugebiet"
    strasse: site.strasse ?? alt.strasse ?? (getrennt ? ausZeile : alt.plz ? null : clean(contact?.buildingAddress)),
    plzOrt: join([site.plz ?? alt.plz ?? (getrennt ? roh.plz : null), ort], " "),
    gemarkung: clean(project.gemarkung),
    ortsteil: clean(contact?.siteDistrict),
    flurstueck: flur && flst ? `Flur ${flur.replace(/^flur\s*/i, "")}, Flst. ${flst.replace(/^(flst\.?|flurstück)\s*/i, "")}` : flur ? `Flur ${flur.replace(/^flur\s*/i, "")}` : flst,
    // Ohne eigene Angabe im Protokoll das Bundesland des Projekts (Kürzel, z. B. "BW" → "Baden-Württemberg")
    bundesland: clean(contact?.siteState) ?? bundeslandName(project.bundesland),
  };
}

/** Alle Werte für Seite 1 eines Projekts. `data` ist der geladene Datenbestand (Admin oder Mitarbeiter). */
export function protokollDaten(data: Pick<Dataset, "projects" | "bauherren" | "parties" | "buero" | "companies">, projectId: string): ProtokollDaten {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) throw new Error("Projekt nicht gefunden");
  const contact = data.bauherren.find((b) => b.projectId === projectId) ?? null;
  const parties = data.parties.filter((p) => p.projectId === projectId);
  const party = (role: PartyRole) => parties.find((p) => p.role === role);
  const firma = data.companies.find((c) => c.id === project.companyId)?.name;
  const kontakt = (r: ProtokollRolle): Kontakt => {
    if (IMMER_LEER.includes(r)) return { ...leer };
    if (r === "architekt") return architektKontakt(data.buero);
    if (r === "baugrundgutachter") return gutachterKontakt(data.buero, party(r));
    if (r === "kellerbauer") return kellerKontakt(party(r), firma);
    const k = kontaktAus(party(r));
    return r === "erdbauer" && !k.name ? { ...leer, name: ERDBAU_UNBEKANNT } : k;
  };
  const beteiligte = Object.fromEntries(PROTOKOLL_ROLLEN.map((r) => [r, kontakt(r)])) as Record<ProtokollRolle, Kontakt>;
  return {
    // Annahme: "Projekt-Nr." (FB-22) bzw. "Schwabenhaus BV-Nr." ist die Hausbau-Nr. (docs/offene-fragen.md)
    projektNr: clean(project.hausbauNr),
    bauherr: bauherrTeil(contact, project.bauherrLabel),
    bauort: bauortTeil(contact, project),
    beteiligte,
  };
}
