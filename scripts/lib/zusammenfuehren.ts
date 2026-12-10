// Doppelt angelegte Projekte zusammenführen: berechnet aus zwei Projekten (behalten, löschen), was vor dem Löschen
// übertragen werden muss. Reine Funktion ohne Datenbank, damit sie sich testen lässt (zusammenfuehren.test.ts).
// Ausgeführt wird der Plan von scripts/duplikate-zusammenfuehren.ts.
//
// Grundsätze:
//   * Im behaltenen Projekt wird nichts überschrieben, nur Leeres gefüllt.
//   * Ja/Nein-Felder (baubegleitung) werden nie übertragen: Ihr Wert ist auch ohne Eingabe gesetzt (Standard "ja"
//     im Bestand), ein Unterschied ist deshalb keine fehlende Angabe.
//   * Tabellen, die das Skript nicht zusammenführen kann (Planungsprotokolle, Standort, Rechnungen …), sperren das Paar.

export type Row = Record<string, unknown>;

export interface Seite {
  project: Row;
  bauherr: Row | null;
  steps: Row[];
  parties: Row[];
  tasks: Row[];
  documents: Row[];
}

export interface Paar {
  name: string;
  behalten: string;
  loeschen: string;
  /** ABM-Nr., die das behaltene Projekt danach bekommen soll (z. B. Tippfehler korrigieren). */
  abm_nr?: string;
}

export interface Plan {
  sperren: string[];
  projektFelder: Row;
  /** bauherr_id des zu löschenden Projekts übernehmen (das behaltene hat keinen Bauherrn). */
  bauherrUebernehmen: string | null;
  bauherrFelder: Row;
  schritte: Row[];
  beteiligte: Row[];
  aufgabenErledigen: { id: string; done_at: unknown; title: string }[];
  aufgabenVerschieben: { id: string; title: string }[];
  dokumenteVerschieben: { id: string; name: string; von: string; nach: string }[];
  dokumenteDoppelt: string[];
  /** Nach dem Löschen setzen: die ABM-Nr. ist eindeutig, solange das Duplikat sie noch trägt, geht es nicht vorher. */
  abmNrDanach: string | null;
  hinweise: string[];
}

/** Projektfelder, die gefüllt werden, wenn sie im behaltenen Projekt leer sind. */
export const PROJEKT_FELDER = [
  "hausbau_nr", "bauvorhaben", "location", "bundesland", "gemarkung", "flur", "flurstueck",
  "company_id", "salesperson_id", "architect_id", "planer_id", "baubetreuung", "intake_month", "anfrage_text",
] as const;

/** Spalten des Bauherrn, die nie übertragen werden. */
const BAUHERR_NIE = new Set(["id", "created_at", "is_demo"]);

/** Notiz des Excel-Imports, die mit einer vergebenen ABM-Nr. erledigt ist. */
const IMPORT_NOTIZ = /^ABM-Nr\. in der Excel unvollständig: \d*-?\s*$/;

/** Aufgaben, die die App aus fehlenden Angaben selbst erzeugt; das behaltene Projekt hat eigene. */
const istAngabenAufgabe = (t: Row) => String(t.source_key ?? "").startsWith("angaben:");
/** Warnungs-Aufgaben haben als Schlüssel "<art>:<projekt-id>:<stufe>"; gleiche Art = gleiche Aufgabe. */
const warnArt = (t: Row) => (t.source === "warnung" ? String(t.source_key ?? "").split(":")[0] : null);

export const leer = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** Neuer Speicherpfad: die Projekt-ID vorn tauschen ("<projekt-id>/<zufall>/<datei>"). */
export function neuerPfad(pfad: string, vonProjekt: string, nachProjekt: string): string {
  if (!pfad.startsWith(`${vonProjekt}/`)) throw new Error(`Speicherpfad gehört nicht zum Projekt: ${pfad}`);
  return `${nachProjekt}/${pfad.slice(vonProjekt.length + 1)}`;
}

export function planeZusammenfuehrung(paar: Paar, keep: Seite, drop: Seite, fremd: Record<string, number>): Plan {
  const kp = keep.project;
  const dp = drop.project;
  const plan: Plan = {
    sperren: [], projektFelder: {}, bauherrUebernehmen: null, bauherrFelder: {}, schritte: [], beteiligte: [],
    aufgabenErledigen: [], aufgabenVerschieben: [], dokumenteVerschieben: [], dokumenteDoppelt: [], abmNrDanach: null, hinweise: [],
  };

  if (kp.id === dp.id) plan.sperren.push("behalten und löschen sind dasselbe Projekt");
  if (kp.is_demo || dp.is_demo) plan.sperren.push("Demo-Projekt beteiligt");
  for (const [tabelle, n] of Object.entries(fremd)) {
    if (n > 0) plan.sperren.push(`${tabelle}: ${n} Einträge am zu löschenden Projekt (von Hand übertragen)`);
  }

  // Projektfelder: nur Leeres füllen
  for (const f of PROJEKT_FELDER) {
    if (leer(kp[f]) && !leer(dp[f])) plan.projektFelder[f] = dp[f];
  }
  if (!leer(dp.notes)) {
    const note = String(dp.notes).trim();
    const erledigt = IMPORT_NOTIZ.test(note) && (!leer(kp.abm_nr) || !leer(paar.abm_nr));
    if (!erledigt && !String(kp.notes ?? "").includes(note)) {
      plan.projektFelder.notes = leer(kp.notes) ? note : `${String(kp.notes).trim()}\n${note}`;
    }
  }

  // ABM-Nr.: ausdrücklich gesetzt, sonst die des Duplikats, wenn das behaltene keine hat
  if (!leer(paar.abm_nr) && paar.abm_nr !== kp.abm_nr) plan.abmNrDanach = paar.abm_nr!;
  else if (leer(kp.abm_nr) && !leer(dp.abm_nr)) plan.abmNrDanach = String(dp.abm_nr);
  if (!leer(kp.abm_nr) && !leer(dp.abm_nr) && kp.abm_nr !== dp.abm_nr && leer(paar.abm_nr)) {
    plan.hinweise.push(`ABM-Nr. ${String(dp.abm_nr)} des Duplikats entfällt, es bleibt ${String(kp.abm_nr)}`);
  }

  // Bauherr
  if (!keep.bauherr && drop.bauherr) plan.bauherrUebernehmen = String(drop.bauherr.id);
  else if (keep.bauherr && drop.bauherr && keep.bauherr.id !== drop.bauherr.id) {
    for (const [k, v] of Object.entries(drop.bauherr)) {
      if (BAUHERR_NIE.has(k) || typeof v === "boolean") continue;
      if (leer(keep.bauherr[k]) && !leer(v)) plan.bauherrFelder[k] = v;
    }
  }

  // Erledigte Schritte
  const keepSteps = new Set(keep.steps.map((s) => s.step_key));
  for (const s of drop.steps) {
    if (!keepSteps.has(s.step_key)) plan.schritte.push({ project_id: kp.id, step_key: s.step_key, occurred_on: s.occurred_on, note: s.note ?? null });
  }

  // Beteiligte (eine Zeile je Rolle)
  const keepRoles = new Set(keep.parties.map((p) => p.role));
  for (const p of drop.parties) {
    if (!keepRoles.has(p.role)) plan.beteiligte.push({ project_id: kp.id, role: p.role, name: p.name, contact: p.contact ?? null });
  }

  // Aufgaben: erledigte Warnungen übernehmen, eigene Aufgaben verschieben, automatische liegen lassen
  for (const t of drop.tasks) {
    if (istAngabenAufgabe(t)) continue;
    const art = warnArt(t);
    if (art) {
      if (t.status !== "erledigt") continue;
      const gegenstueck = keep.tasks.find((k) => warnArt(k) === art && k.status !== "erledigt");
      if (gegenstueck) plan.aufgabenErledigen.push({ id: String(gegenstueck.id), done_at: t.done_at ?? null, title: String(t.title) });
      continue;
    }
    plan.aufgabenVerschieben.push({ id: String(t.id), title: String(t.title) });
  }

  // Dokumente: gleiche Datei (Name und Größe) liegt schon im behaltenen Projekt → bleibt beim Duplikat und geht mit
  for (const d of drop.documents) {
    const doppelt = keep.documents.some((k) => k.name === d.name && k.size_bytes === d.size_bytes);
    if (doppelt) {
      plan.dokumenteDoppelt.push(String(d.name));
      continue;
    }
    if (keep.documents.some((k) => k.name === d.name)) plan.hinweise.push(`${String(d.name)} gibt es im behaltenen Projekt in anderer Größe, beide bleiben`);
    plan.dokumenteVerschieben.push({
      id: String(d.id), name: String(d.name), von: String(d.storage_path), nach: neuerPfad(String(d.storage_path), String(dp.id), String(kp.id)),
    });
  }

  return plan;
}

/** Zeilen für die Ausgabe im Terminal; leer heißt: nichts zu übertragen. */
export function beschreibe(plan: Plan): string[] {
  const out: string[] = [];
  const kurz = (v: unknown) => (typeof v === "string" && v.length > 40 ? `${v.slice(0, 40)}…` : String(v));
  for (const [k, v] of Object.entries(plan.projektFelder)) out.push(`Feld ${k} = ${kurz(v)}`);
  if (plan.bauherrUebernehmen) out.push("Bauherr-Kontakt übernehmen");
  const bh = Object.keys(plan.bauherrFelder);
  if (bh.length) out.push(`Bauherr ergänzen: ${bh.join(", ")}`);
  for (const s of plan.schritte) out.push(`Schritt ${String(s.step_key)} (${String(s.occurred_on)})`);
  for (const p of plan.beteiligte) out.push(`Beteiligte: ${String(p.role)} ${String(p.name)}`);
  for (const t of plan.aufgabenErledigen) out.push(`Aufgabe erledigt: ${t.title}`);
  for (const t of plan.aufgabenVerschieben) out.push(`Aufgabe übernehmen: ${t.title}`);
  for (const d of plan.dokumenteVerschieben) out.push(`Dokument übernehmen: ${d.name}`);
  if (plan.abmNrDanach) out.push(`ABM-Nr. danach: ${plan.abmNrDanach}`);
  return out;
}
