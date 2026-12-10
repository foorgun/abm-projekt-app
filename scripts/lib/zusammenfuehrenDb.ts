// Datenbankteil zu zusammenfuehren.ts: liest beide Projekte, führt den Plan aus und löscht das Duplikat.
// Läuft mit dem Secret key (scripts/duplikate-zusammenfuehren.ts). Keine Transaktion über die API möglich, deshalb:
// Jeder Schritt prüft den aktuellen Stand, ein abgebrochener Lauf lässt sich einfach wiederholen (der Plan wird neu
// berechnet, Übertragenes erscheint dann nicht mehr). Gelöscht wird erst, wenn alles übertragen ist.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Plan, Row, Seite } from "./zusammenfuehren";

export const BUCKET = "project-documents";

/** Tabellen, deren Einträge das Skript nicht überträgt: Einträge am Duplikat sperren das Paar. */
export const NICHT_UEBERTRAGBAR = [
  "planungsprotokolle", "standort_angaben", "baugrundauftraege", "einverstaendniserklaerungen",
  "invoices", "project_members", "inbox_items", "agent_rules",
] as const;

async function rows(sb: SupabaseClient, tabelle: string, spalte: string, wert: string): Promise<Row[]> {
  const { data, error } = await sb.from(tabelle).select("*").eq(spalte, wert);
  if (error) throw new Error(`${tabelle}: ${error.message}`);
  return (data ?? []) as Row[];
}

/** Liest ein Projekt mit allem, was der Plan braucht. null, wenn es das Projekt nicht (mehr) gibt. */
export async function ladeSeite(sb: SupabaseClient, projectId: string): Promise<Seite | null> {
  const [project] = await rows(sb, "projects", "id", projectId);
  if (!project) return null;
  const bauherr = project.bauherr_id ? ((await rows(sb, "bauherren", "id", String(project.bauherr_id)))[0] ?? null) : null;
  const [steps, parties, tasks, documents] = await Promise.all(
    ["project_steps", "project_parties", "tasks", "documents"].map((t) => rows(sb, t, "project_id", projectId)),
  );
  return { project, bauherr, steps, parties, tasks, documents };
}

export async function zaehleFremd(sb: SupabaseClient, projectId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of NICHT_UEBERTRAGBAR) {
    const { count, error } = await sb.from(t).select("*", { count: "exact", head: true }).eq("project_id", projectId);
    if (error) throw new Error(`${t}: ${error.message}`);
    out[t] = count ?? 0;
  }
  return out;
}

function ok<T>(res: { error: { message: string } | null; data?: T }, was: string): T {
  if (res.error) throw new Error(`${was}: ${res.error.message}`);
  return res.data as T;
}

/** Führt den Plan aus und löscht danach das Duplikat. Gibt die Zahl der Dateien zurück, die im Speicher liegen blieben. */
export async function fuehreAus(sb: SupabaseClient, plan: Plan, keep: Seite, drop: Seite): Promise<{ dateienUebrig: number }> {
  if (plan.sperren.length) throw new Error(`gesperrt: ${plan.sperren.join("; ")}`);
  const K = String(keep.project.id);
  const D = String(drop.project.id);

  // 1. Projektfelder (und Bauherr übernehmen)
  const felder: Row = { ...plan.projektFelder };
  if (plan.bauherrUebernehmen) felder.bauherr_id = plan.bauherrUebernehmen;
  if (Object.keys(felder).length) ok(await sb.from("projects").update(felder).eq("id", K), "Projektfelder");

  // 2. Bauherr ergänzen
  if (Object.keys(plan.bauherrFelder).length && keep.bauherr) {
    ok(await sb.from("bauherren").update(plan.bauherrFelder).eq("id", String(keep.bauherr.id)), "Bauherr");
  }

  // 3. Schritte und Beteiligte (Primärschlüssel verhindern Doppeltes bei einer Wiederholung)
  if (plan.schritte.length) ok(await sb.from("project_steps").upsert(plan.schritte, { onConflict: "project_id,step_key", ignoreDuplicates: true }), "Schritte");
  if (plan.beteiligte.length) ok(await sb.from("project_parties").upsert(plan.beteiligte, { onConflict: "project_id,role", ignoreDuplicates: true }), "Beteiligte");

  // 4. Aufgaben
  for (const t of plan.aufgabenErledigen) {
    ok(await sb.from("tasks").update({ status: "erledigt", done_at: t.done_at ?? new Date().toISOString() }).eq("id", t.id).eq("project_id", K), `Aufgabe ${t.title}`);
  }
  for (const t of plan.aufgabenVerschieben) {
    ok(await sb.from("tasks").update({ project_id: K }).eq("id", t.id).eq("project_id", D), `Aufgabe ${t.title}`);
  }

  // 5. Dokumente: Datei kopieren, Zeile umhängen, erst dann das Original entfernen
  const store = sb.storage.from(BUCKET);
  for (const d of plan.dokumenteVerschieben) {
    ok(await store.copy(d.von, d.nach), `Datei kopieren ${d.name}`);
    const upd = await sb.from("documents").update({ project_id: K, storage_path: d.nach }).eq("id", d.id).eq("project_id", D).select("id");
    if (upd.error || !upd.data?.length) {
      await store.remove([d.nach]);
      throw new Error(`Dokument ${d.name} umhängen: ${upd.error?.message ?? "Zeile nicht gefunden"}`);
    }
    const rm = await store.remove([d.von]);
    if (rm.error) console.warn(`    Hinweis: alte Datei ${d.von} blieb liegen (${rm.error.message})`);
  }

  // 6. Entwürfe ("Projekt aus Dokument") mitnehmen, statt sie mit dem Duplikat zu löschen
  ok(await sb.from("project_drafts").update({ project_id: K }).eq("project_id", D), "Entwürfe");

  // 7. Verlauf im behaltenen Projekt
  const wer = [drop.project.abm_nr || "ohne Nr.", drop.project.bauherr_label, String(drop.project.created_at ?? "").slice(0, 10)].join(", ");
  ok(await sb.from("activities").insert({
    project_id: K, kind: "projekt", actor: "System", actor_id: null,
    text: `Doppelt angelegtes Projekt zusammengeführt (${wer})`,
    details: {
      aktion: "zusammengefuehrt", geloescht: D, felder: Object.keys(plan.projektFelder), bauherr: Object.keys(plan.bauherrFelder),
      schritte: plan.schritte.map((s) => s.step_key), beteiligte: plan.beteiligte.map((p) => p.role),
      dokumente: plan.dokumenteVerschieben.map((x) => x.name), abm_nr: plan.abmNrDanach,
    },
  }), "Verlauf");

  // 8. Duplikat löschen wie delete_project (0011): Entwürfe, Projekt (Rest per Fremdschlüssel), verwaisten Bauherrn, Dateien
  const rest = await rows(sb, "documents", "project_id", D);
  const pfade = rest.map((r) => String(r.storage_path)).filter(Boolean);
  ok(await sb.from("project_drafts").delete().eq("project_id", D), "Entwürfe löschen");
  const del = await sb.from("projects").delete().eq("id", D).select("id");
  if (del.error || del.data?.length !== 1) throw new Error(`Projekt löschen: ${del.error?.message ?? "nicht gefunden"}`);
  const bh = drop.project.bauherr_id ? String(drop.project.bauherr_id) : null;
  if (bh && bh !== plan.bauherrUebernehmen) {
    const { count } = await sb.from("projects").select("id", { count: "exact", head: true }).eq("bauherr_id", bh);
    if (count === 0) ok(await sb.from("bauherren").delete().eq("id", bh), "Bauherr des Duplikats löschen");
  }
  let dateienUebrig = 0;
  if (pfade.length) {
    const rm = await store.remove(pfade);
    if (rm.error) dateienUebrig = pfade.length;
  }

  // 9. ABM-Nr. erst jetzt: sie ist eindeutig, das Duplikat hätte sie vorher noch getragen
  if (plan.abmNrDanach) ok(await sb.from("projects").update({ abm_nr: plan.abmNrDanach }).eq("id", K), "ABM-Nr.");

  return { dateienUebrig };
}
