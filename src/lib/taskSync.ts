// Aufgaben aus Warnungen: genau eine Aufgabe je Warnung (dedupliziert über source_key).
//
// Regeln (siehe docs/entscheidungen.md, Schritt 6):
//  * Schlüssel = Warnungs-ID + Dringlichkeit.
//  * Verschärft sich eine Warnung (Hinweis → Dringend), bleibt eine noch offene Aufgabe offen: Sie bekommt den neuen Schlüssel
//    und wird höchstens früher fällig. Kein Eintrag in den Aktivitäten, denn erledigt ist nichts.
//    War die Aufgabe schon erledigt, entsteht eine neue (die Warnung erscheint wieder).
//  * Eine erledigte Aufgabe blendet ihre Warnung aus (Handlungsbedarf, Glocke, Banner, Warn-Icons).
//  * Ist die Ursache behoben (Warnung verschwindet), wird die offene Aufgabe automatisch erledigt (ohne Eintrag in den Aktivitäten).
// Im Supabase-Modus läuft dieselbe Logik serverseitig (geplant: Datenbankfunktion/Cron), hier im Demo-Modus nach dem Laden.

import { addDays } from "./format";
import type { Alert } from "./alerts";
import type { NewTask } from "./repo";
import type { Project, Task } from "./types";

export function alertTaskKey(a: Alert): string {
  return `${a.id}:${a.severity}`;
}

const DUE_IN: Record<Alert["severity"], number> = { dringend: 0, hinweis: 3, info: 7 };

function titleFor(a: Alert): string {
  switch (a.kind) {
    case "invoice_unsent":
      return `${a.title.replace("Rechnung nicht versendet: ", "Rechnung versenden: ")}`;
    case "contract_open":
      return "Vertrag bei der Bauherrschaft nachfassen";
    case "permit_waiting":
      return "Beim Amt den Stand der Genehmigung erfragen";
    case "einverstaendnis_fehlt":
      return "Einverständniserklärung erzeugen";
  }
}

export interface TaskRekey {
  id: string;
  sourceKey: string;
  dueOn: string | null;
}

export interface TaskSyncPlan {
  create: NewTask[];
  /** Offene Warnungsaufgaben, deren Warnung sich verschärft hat: neuer Schlüssel, ggf. früher fällig */
  rekey: TaskRekey[];
  /** Offene Warnungsaufgaben, deren Ursache behoben ist */
  close: string[];
}

/** Warnungs-ID aus dem Schlüssel (alles vor der Dringlichkeit). */
function alertIdOf(sourceKey: string): string {
  return sourceKey.slice(0, sourceKey.lastIndexOf(":"));
}

export function planAlertTaskSync(alerts: Alert[], tasks: Task[], projects: Project[], today: string): TaskSyncPlan {
  const byKey = new Map(tasks.filter((t) => t.sourceKey).map((t) => [t.sourceKey!, t]));
  const current = new Set(alerts.map(alertTaskKey));
  // Offene Warnungsaufgaben, deren Schlüssel nicht mehr zur aktuellen Dringlichkeit passt, je Warnungs-ID
  const staleTasks = tasks.filter((t) => t.source === "warnung" && t.status === "offen" && t.sourceKey && !current.has(t.sourceKey));
  const stale = new Map<string, Task>();
  for (const t of staleTasks) if (!stale.has(alertIdOf(t.sourceKey!))) stale.set(alertIdOf(t.sourceKey!), t);
  const create: NewTask[] = [];
  const rekey: TaskRekey[] = [];
  for (const a of alerts) {
    const key = alertTaskKey(a);
    if (byKey.has(key)) continue;
    const due = addDays(today, DUE_IN[a.severity]);
    const prev = stale.get(a.id);
    if (prev) {
      stale.delete(a.id);
      rekey.push({ id: prev.id, sourceKey: key, dueOn: prev.dueOn && prev.dueOn < due ? prev.dueOn : due });
      continue;
    }
    const p = projects.find((x) => x.id === a.projectId);
    create.push({
      title: titleFor(a),
      projectId: a.projectId,
      dueOn: due,
      assigneeId: p?.architectId ?? null,
      source: "warnung",
      sourceKey: key,
    });
  }
  const kept = new Set(rekey.map((r) => r.id));
  return { create, rekey, close: staleTasks.filter((t) => !kept.has(t.id)).map((t) => t.id) };
}

/** Warnungen, deren Aufgabe erledigt ist, werden ausgeblendet. */
export function visibleAlerts(alerts: Alert[], tasks: Task[]): Alert[] {
  const done = new Set(tasks.filter((t) => t.status === "erledigt" && t.sourceKey).map((t) => t.sourceKey!));
  return alerts.filter((a) => !done.has(alertTaskKey(a)));
}
