// Aktivitätsprotokoll (Seite "Verwaltung › Aktivitätsprotokoll", nur Admins): alle Einträge aus public.activities über alle
// Projekte, mit Filtern. Reine Funktionen; demoRepo filtert damit, supabaseRepo übersetzt dieselben Regeln in die Abfrage.

import { addDays } from "./format";
import type { Activity, ActivityKind } from "./types";

export type ActivityPeriod = "alle" | "heute" | "7" | "30" | "90";

export interface ActivityLogFilter {
  /** Anzeigename wie im Eintrag gespeichert ("Agent" und "System" eingeschlossen) */
  actor?: string;
  projectId?: string;
  kind?: ActivityKind;
  period?: ActivityPeriod;
  /** Freitext im Eintragstext (Groß-/Kleinschreibung egal) */
  q?: string;
  limit?: number;
}

export interface ActivityLogResult {
  rows: Activity[];
  /** Treffer insgesamt (vor limit) */
  total: number;
}

export const ACTIVITY_PERIOD_LABEL: Record<ActivityPeriod, string> = {
  alle: "Jederzeit",
  heute: "Heute",
  "7": "Letzte 7 Tage",
  "30": "Letzte 30 Tage",
  "90": "Letzte 90 Tage",
};

export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  projekt: "Projekt",
  schritt: "Prozessschritt",
  datei: "Datei",
  agent: "Agent",
  aufgabe: "Aufgabe",
  rechnung: "Rechnung",
};

/** Einträge ohne angemeldeten Benutzer: Posteingangs-Agent und Skripte/SQL-Editor (Migration 0016, activity_actor). */
export const NON_USER_ACTORS = ["Agent", "System"] as const;

/** Erster Tag des Zeitraums (ISO-Datum, Ortszeit) oder null für "Jederzeit". */
export function periodStart(period: ActivityPeriod | undefined, today: string): string | null {
  if (!period || period === "alle") return null;
  return period === "heute" ? today : addDays(today, -(Number(period) - 1));
}

export function matchesActivityFilter(a: Activity, f: ActivityLogFilter, today: string): boolean {
  if (f.actor && a.actor !== f.actor) return false;
  if (f.projectId && a.projectId !== f.projectId) return false;
  if (f.kind && a.kind !== f.kind) return false;
  const from = periodStart(f.period, today);
  if (from && a.at.slice(0, 10) < from) return false;
  const q = f.q?.trim().toLowerCase();
  if (q && !a.text.toLowerCase().includes(q)) return false;
  return true;
}

/** Neueste zuerst; bei gleichem Zeitpunkt nach ID, damit "Mehr laden" stabil bleibt. */
export function filterActivities(rows: Activity[], f: ActivityLogFilter, today: string): ActivityLogResult {
  const hits = rows.filter((a) => matchesActivityFilter(a, f, today)).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  return { rows: f.limit ? hits.slice(0, f.limit) : hits, total: hits.length };
}

/** Auswahl für den Personenfilter: Benutzernamen und Einträge ohne Benutzer, alphabetisch, ohne Doppelte. */
export function actorOptions(names: Iterable<string>): string[] {
  return [...new Set([...names, ...NON_USER_ACTORS].map((n) => n.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
}

/** Muster für ilike: %, _ und \ wörtlich nehmen. */
export function ilikePattern(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
