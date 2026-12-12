// Arbeitszeitmodelle (Migration 0034): welche Wochentage eine Person arbeitet, ab wann, und wie viele Urlaubstage
// ein Zeitraum für sie kostet. Gleiche Regeln wie die Datenbankfunktionen arbeitstage_am, urlaubstag_wert und
// urlaubstage; die Datenbank rechnet beim Speichern selbst nach, hier dient es der Anzeige und frühen Hinweisen.

import { addDays } from "../format";
import type { ArbeitszeitModell } from "../types";
import { istFeiertag } from "./feiertage";
import { wochentag } from "./werktage";

/** Ohne Modell: Montag bis Freitag. */
export const STANDARD_ARBEITSTAGE: readonly number[] = [1, 2, 3, 4, 5];

/** Urlaubstage pro Jahr (5-Tage-Woche), wenn für eine Person nichts eingetragen ist. Annahme, mit ABM abzustimmen. */
export const STANDARD_ANSPRUCH = 30;

/** Bezugsgröße des Vertragsurlaubs: eine 5-Tage-Woche. 30 Tage bei 4 Arbeitstagen ergeben 24. */
export const BEZUG_ARBEITSTAGE = 5;

/**
 * Tage, die nur halb zählen, wenn sie Arbeitstage sind (Vereinbarung laut Übergabe vom 11.12.2026, keine Feiertage).
 * Annahme der Firma, keine gesetzliche Regel: als Konstante halten, Datenbank (urlaubstag_wert) gleich ändern.
 */
export const HALBE_TAGE: readonly string[] = ["12-24", "12-31"];

export const WOCHENTAG_KURZ = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Das am Tag gültige Modell der Person (jüngstes mit gueltigAb ≤ tag), oder null. */
export function modellAm(userId: string, tag: string, modelle: readonly ArbeitszeitModell[] = []): ArbeitszeitModell | null {
  let best: ArbeitszeitModell | null = null;
  for (const m of modelle) if (m.userId === userId && m.gueltigAb <= tag && (!best || m.gueltigAb > best.gueltigAb)) best = m;
  return best;
}

export function arbeitstageAm(userId: string, tag: string, modelle: readonly ArbeitszeitModell[] = []): readonly number[] {
  return modellAm(userId, tag, modelle)?.arbeitstage ?? STANDARD_ARBEITSTAGE;
}

/** Arbeitet die Person an diesem Tag (Wochentag laut Modell, kein Feiertag in BW)? */
export function istArbeitstag(userId: string, tag: string, modelle: readonly ArbeitszeitModell[] = []): boolean {
  return arbeitstageAm(userId, tag, modelle).includes(wochentag(tag)) && !istFeiertag(tag);
}

/** Wert eines Tages für das Urlaubskonto: 0, 0,5 (24.12./31.12. als Arbeitstag) oder 1. */
export function tagesWert(userId: string, tag: string, modelle: readonly ArbeitszeitModell[] = []): number {
  if (!istArbeitstag(userId, tag, modelle)) return 0;
  return HALBE_TAGE.includes(tag.slice(5)) ? 0.5 : 1;
}

/**
 * Urlaubstage für den Zeitraum (beide Tage eingeschlossen), wahlweise nur der Teil in einem Jahr.
 * `halberTag` gilt nur für einen einzelnen Tag und zählt höchstens 0,5.
 */
export function urlaubstage(userId: string, von: string, bis: string, modelle: readonly ArbeitszeitModell[] = [], opts: { halberTag?: boolean; jahr?: number } = {}): number {
  if (!ISO.test(von) || !ISO.test(bis) || bis < von) return 0;
  const start = opts.jahr && von < `${opts.jahr}-01-01` ? `${opts.jahr}-01-01` : von;
  const ende = opts.jahr && bis > `${opts.jahr}-12-31` ? `${opts.jahr}-12-31` : bis;
  if (ende < start) return 0;
  if (opts.halberTag) return Math.min(tagesWert(userId, start, modelle), 0.5);
  let n = 0;
  for (let d = start; d <= ende; d = addDays(d, 1)) n += tagesWert(userId, d, modelle);
  return n;
}

/** Arbeitstage im Zeitraum, ganze Tage (für Krankheitstage; die Halbtagsregel gilt nur für Urlaub). */
export function arbeitstageImZeitraum(userId: string, von: string, bis: string, modelle: readonly ArbeitszeitModell[] = [], jahr?: number): number {
  if (!ISO.test(von) || !ISO.test(bis) || bis < von) return 0;
  const start = jahr && von < `${jahr}-01-01` ? `${jahr}-01-01` : von;
  const ende = jahr && bis > `${jahr}-12-31` ? `${jahr}-12-31` : bis;
  let n = 0;
  for (let d = start; d <= ende; d = addDays(d, 1)) if (istArbeitstag(userId, d, modelle)) n++;
  return n;
}

/**
 * Vorschlag für den Jahresanspruch aus den Modellen: Vertragsurlaub × Arbeitstage / 5, bei einem Wechsel im Jahr
 * anteilig nach Kalendertagen, auf halbe Tage gerundet. null, wenn für das Jahr kein Modell gilt.
 * Nur ein Vorschlag: gebucht wird der Anspruch, den ein Admin einträgt.
 */
export function anspruchVorschlag(userId: string, jahr: number, modelle: readonly ArbeitszeitModell[] = []): number | null {
  const eigene = modelle.filter((m) => m.userId === userId);
  if (!eigene.some((m) => m.gueltigAb <= `${jahr}-12-31`)) return null;
  const tage = new Date(Date.UTC(jahr, 1, 29)).getUTCMonth() === 1 ? 366 : 365;
  let summe = 0;
  for (let i = 0, d = `${jahr}-01-01`; i < tage; i++, d = addDays(d, 1)) {
    const m = modellAm(userId, d, eigene);
    // vor dem ersten Modell: Standard (5-Tage-Woche, STANDARD_ANSPRUCH)
    summe += m ? (m.urlaubVertrag * m.arbeitstage.length) / BEZUG_ARBEITSTAGE : STANDARD_ANSPRUCH;
  }
  return Math.round((summe / tage) * 2) / 2;
}

/** Arbeitstage als kurzer Text: "Mo–Fr", "Di–Sa", "Mo, Mi, Fr". */
export function arbeitstageText(tage: readonly number[]): string {
  if (!tage.length) return "–";
  const zusammenhaengend = tage.every((t, i) => i === 0 || t === tage[i - 1] + 1);
  if (zusammenhaengend && tage.length >= 3) return `${WOCHENTAG_KURZ[tage[0] - 1]}–${WOCHENTAG_KURZ[tage[tage.length - 1] - 1]}`;
  return tage.map((t) => WOCHENTAG_KURZ[t - 1]).join(", ");
}
