// Urlaub und Krankheit: Kennzahlen, Überschneidungen und Prüfung eines Antrags. Reine Funktionen.
// Dieselben Regeln erzwingt die Datenbank (Migrationen 0012 und 0034); hier dienen sie der Anzeige und frühen Hinweisen.

import { addDays } from "../format";
import type { Abwesenheit, ArbeitszeitModell, FreigabeStand, StaffMember, UrlaubsAnspruch } from "../types";
import { arbeitstageImZeitraum, STANDARD_ANSPRUCH, urlaubstage } from "./arbeitszeit";
import { jahreVon } from "./werktage";

export { STANDARD_ANSPRUCH };

export interface UrlaubsStand {
  jahr: number;
  /** Anspruch des Jahres ohne Übertrag */
  anspruch: number;
  /** Resturlaub aus dem Vorjahr, getrennt geführt */
  uebertrag: number;
  /** genommen: genehmigter Urlaub bis heute plus Tage aus der bisherigen Liste (ohne Einzeldaten) */
  genommen: number;
  /** davon aus der bisherigen Liste übernommen */
  uebernommen: number;
  /** genehmigter Urlaub nach heute */
  geplant: number;
  /** beantragte, noch offene Urlaubstage im Jahr */
  beantragt: number;
  /** Anspruch + Übertrag − genommen − geplant (offene Anträge nicht abgezogen). Negativ: gesondert klären. */
  saldo: number;
  /** Saldo nach Abzug der offenen Anträge */
  rest: number;
  /** wie viel vom Übertrag schon verplant ist (der Übertrag wird zuerst verbraucht) */
  ausUebertrag: number;
  /** Krankheitstage (Arbeitstage, offene Krankmeldung bis heute) plus übernommene */
  krank: number;
  /** Krankmeldungen im Jahr, die noch nicht an die Lohnbuchhaltung gemeldet sind */
  krankNichtGemeldet: number;
  /** Überstundenabbau, genehmigt; zählt NICHT gegen das Urlaubskonto */
  ueberstundenTage: number;
  ueberstundenStunden: number;
  /** offen beantragter Überstundenabbau in Tagen */
  ueberstundenBeantragt: number;
}

export interface StandOptionen {
  modelle?: readonly ArbeitszeitModell[];
  /** Stichtag für genommen/geplant. Ohne: alles Genehmigte zählt als genommen. */
  heute?: string;
}

/** Ende eines Zeitraums für Vergleiche: eine offene Krankmeldung reicht bis heute (mindestens bis zu ihrem Beginn). */
export function endeVon(a: Pick<Abwesenheit, "von" | "bis">, heute: string): string {
  return a.bis ?? (a.von > heute ? a.von : heute);
}

/** Zählt für den Urlaubsstand und für Überschneidungen: offene und genehmigte Einträge (nicht storniert). */
export const zaehlt = (a: Pick<Abwesenheit, "status">): boolean => a.status === "offen" || a.status === "genehmigt";

/** Braucht eine Entscheidung durch einen Admin: Urlaub und Überstundenabbau. */
/** Hat die Person ein Urlaubskonto? Ohne (Migration 0035) fehlt sie in Jahresübersicht, Kalender und Export. */
export const hatUrlaubskonto = (m: Pick<StaffMember, "urlaubskonto">): boolean => m.urlaubskonto !== false;

export const istAntrag = (a: Pick<Abwesenheit, "art">): boolean => a.art === "urlaub" || a.art === "ueberstunden";

/** Tage eines Eintrags im Jahr, wahlweise nur bis oder nur nach dem Stichtag. */
function tageIm(a: Abwesenheit, jahr: number, modelle: readonly ArbeitszeitModell[], teil: "alle" | "bis" | "nach" = "alle", heute?: string): number {
  if (!a.bis) return 0;
  let von = a.von;
  let bis = a.bis;
  if (heute && teil === "bis" && bis > heute) bis = heute;
  if (heute && teil === "nach" && von <= heute) von = addDays(heute, 1);
  if (bis < von) return 0;
  return urlaubstage(a.userId, von, bis, modelle, { halberTag: a.halberTag, jahr });
}

export function urlaubsStand(userId: string, jahr: number, abwesenheiten: Abwesenheit[], anspruch: UrlaubsAnspruch[], opts: StandOptionen = {}): UrlaubsStand {
  const modelle = opts.modelle ?? [];
  const row = anspruch.find((x) => x.userId === userId && x.jahr === jahr);
  const tage = row?.tage ?? STANDARD_ANSPRUCH;
  const uebertrag = row?.uebertrag ?? 0;
  const uebernommen = row?.uebernommenUrlaub ?? 0;
  let genommen = uebernommen;
  let geplant = 0;
  let beantragt = 0;
  let krank = row?.uebernommenKrank ?? 0;
  let krankNichtGemeldet = 0;
  let ueberstundenTage = 0;
  let ueberstundenStunden = 0;
  let ueberstundenBeantragt = 0;
  for (const a of abwesenheiten) {
    if (a.userId !== userId) continue;
    if (a.art === "krank") {
      if (a.status !== "genehmigt") continue;
      const ende = opts.heute ? endeVon(a, opts.heute) : (a.bis ?? a.von);
      const n = arbeitstageImZeitraum(userId, a.von, ende, modelle, jahr);
      krank += n;
      if (n > 0 && !a.gemeldetAm) krankNichtGemeldet++;
      continue;
    }
    if (a.art === "ueberstunden") {
      const n = tageIm(a, jahr, modelle);
      if (a.status === "genehmigt") {
        ueberstundenTage += n;
        if (n > 0) ueberstundenStunden += a.stunden ?? 0;
      } else if (a.status === "offen") ueberstundenBeantragt += n;
      continue;
    }
    if (a.status === "genehmigt") {
      if (opts.heute) {
        genommen += tageIm(a, jahr, modelle, "bis", opts.heute);
        geplant += tageIm(a, jahr, modelle, "nach", opts.heute);
      } else genommen += tageIm(a, jahr, modelle);
    } else if (a.status === "offen") beantragt += tageIm(a, jahr, modelle);
  }
  const saldo = tage + uebertrag - genommen - geplant;
  return {
    jahr,
    anspruch: tage,
    uebertrag,
    genommen,
    uebernommen,
    geplant,
    beantragt,
    saldo,
    rest: saldo - beantragt,
    ausUebertrag: Math.min(uebertrag, genommen + geplant),
    krank,
    krankNichtGemeldet,
    ueberstundenTage,
    ueberstundenStunden,
    ueberstundenBeantragt,
  };
}

/** Zahlen, die eine Person mit "Übersicht bestätigen" festhält. */
export function freigabeStand(s: UrlaubsStand): FreigabeStand {
  return { anspruch: s.anspruch, uebertrag: s.uebertrag, genommen: s.genommen, geplant: s.geplant, beantragt: s.beantragt, saldo: s.saldo, krank: s.krank, ueberstunden: s.ueberstundenTage };
}

/** Hat sich seit der letzten Bestätigung an den Zahlen etwas geändert? */
export function standGeaendert(bestaetigt: Partial<FreigabeStand>, jetzt: FreigabeStand): boolean {
  return (Object.keys(jetzt) as (keyof FreigabeStand)[]).some((k) => bestaetigt[k] !== jetzt[k]);
}

/** Eigene Einträge, die sich mit dem Zeitraum überschneiden (offene Anträge, genehmigter Urlaub, Krankmeldungen). */
export function ueberschneidungen(userId: string, von: string, bis: string, abwesenheiten: Abwesenheit[], heute: string, ohneId?: string): Abwesenheit[] {
  return abwesenheiten.filter((a) => a.userId === userId && a.id !== ohneId && zaehlt(a) && a.von <= bis && endeVon(a, heute) >= von);
}

/** Wer im Zeitraum bereits abwesend ist (für die Genehmigung): genehmigte Einträge anderer. */
export function gleichzeitigAbwesend(antrag: Pick<Abwesenheit, "id" | "userId" | "von" | "bis">, abwesenheiten: Abwesenheit[], heute: string): Abwesenheit[] {
  const bis = antrag.bis ?? antrag.von;
  return abwesenheiten.filter((a) => a.userId !== antrag.userId && a.id !== antrag.id && a.status === "genehmigt" && a.von <= bis && endeVon(a, heute) >= antrag.von);
}

export interface AntragPruefung {
  /** Urlaubstage des Antrags insgesamt (nach Arbeitszeitmodell und Halbtagsregel) */
  werktage: number;
  /** Fehler verhindern das Absenden */
  fehler: string[];
  /** Warnungen sind Hinweise (z. B. mehr als die Resttage), kein Hindernis */
  warnungen: string[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface AntragEingabe {
  userId: string;
  von: string;
  bis: string;
  halberTag?: boolean;
  /** Standard: Urlaub */
  art?: "urlaub" | "ueberstunden";
}

/**
 * Prüft einen Urlaubsantrag oder Überstundenabbau. Die Resttage werden je Jahr getrennt gerechnet (Antrag über den
 * Jahreswechsel) und führen nur zu einer Warnung: der Anspruch des neuen Jahres ist oft noch nicht eingetragen,
 * entscheiden muss ohnehin ein Admin. Überstundenabbau berührt das Urlaubskonto nicht.
 */
export function pruefeUrlaub(input: AntragEingabe, abwesenheiten: Abwesenheit[], anspruch: UrlaubsAnspruch[], heute: string, modelle: readonly ArbeitszeitModell[] = []): AntragPruefung {
  const fehler: string[] = [];
  const warnungen: string[] = [];
  if (!ISO.test(input.von) || !ISO.test(input.bis)) return { werktage: 0, fehler: ["Bitte Beginn und Ende wählen."], warnungen };
  if (input.bis < input.von) return { werktage: 0, fehler: ["Das Ende liegt vor dem Beginn."], warnungen };
  if (input.halberTag && input.bis !== input.von) return { werktage: 0, fehler: ["Ein halber Tag geht nur für einen einzelnen Tag."], warnungen };
  const n = urlaubstage(input.userId, input.von, input.bis, modelle, { halberTag: input.halberTag });
  if (n === 0) fehler.push("Im gewählten Zeitraum liegt kein Arbeitstag.");
  if (ueberschneidungen(input.userId, input.von, input.bis, abwesenheiten, heute).length) fehler.push("Der Zeitraum überschneidet sich mit einem eigenen Antrag oder einer Krankmeldung.");
  if ((input.art ?? "urlaub") === "urlaub") {
    for (const jahr of jahreVon(input.von, input.bis)) {
      const tage = urlaubstage(input.userId, input.von, input.bis, modelle, { halberTag: input.halberTag, jahr });
      const rest = urlaubsStand(input.userId, jahr, abwesenheiten, anspruch, { modelle }).rest;
      if (tage > rest) warnungen.push(`${jahr}: ${zahl(tage)} ${tage === 1 ? "Tag" : "Tage"} beantragt, aber nur ${zahl(rest)} Resttage.`);
    }
  }
  return { werktage: n, fehler, warnungen };
}

/** Prüft eine Krankmeldung: Ende nicht vor Beginn, keine Überschneidung mit eigenen Einträgen. */
export function pruefeKrank(input: { userId: string; von: string; bis: string | null }, abwesenheiten: Abwesenheit[], heute: string, ohneId?: string): string[] {
  if (!ISO.test(input.von)) return ["Bitte den ersten Krankheitstag wählen."];
  if (input.bis && (!ISO.test(input.bis) || input.bis < input.von)) return ["Das Ende liegt vor dem Beginn."];
  const bis = input.bis ?? (input.von > heute ? input.von : heute);
  return ueberschneidungen(input.userId, input.von, bis, abwesenheiten, heute, ohneId).length ? ["Der Zeitraum überschneidet sich mit einem eigenen Antrag oder einer Krankmeldung."] : [];
}

/** Darf diese Person den Antrag entscheiden? Nur Admins, und nie den eigenen (die Datenbank erzwingt dasselbe). */
export function darfEntscheiden(entscheider: { id: string | null; role: string }, antrag: Pick<Abwesenheit, "userId" | "art" | "status">): boolean {
  return entscheider.role === "admin" && Boolean(entscheider.id) && istAntrag(antrag) && antrag.status === "offen" && antrag.userId !== entscheider.id;
}

/** Darf diese Person den Eintrag stornieren (Korrektur)? Nur Admins, nur Genehmigtes, nie Eigenes. */
export function darfStornieren(admin: { id: string | null; role: string }, a: Pick<Abwesenheit, "userId" | "status">): boolean {
  return admin.role === "admin" && Boolean(admin.id) && a.status === "genehmigt" && a.userId !== admin.id;
}

/** Darf diese Person für jemanden nachtragen? Nur Admins, nie für sich selbst (Vier-Augen-Prinzip). */
export function darfNachtragen(admin: { id: string | null; role: string }, fuer: string): boolean {
  return admin.role === "admin" && Boolean(admin.id) && fuer !== admin.id;
}

/** Tage als Text: ganze Zahlen ohne Nachkommastelle, halbe mit Komma. */
export function zahl(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

export const STATUS_LABEL: Record<Abwesenheit["status"], string> = { offen: "offen", genehmigt: "genehmigt", abgelehnt: "abgelehnt", zurueckgezogen: "zurückgezogen", storniert: "storniert" };
export const ART_LABEL: Record<Abwesenheit["art"], string> = { urlaub: "Urlaub", krank: "Krank", ueberstunden: "Überstundenabbau" };
