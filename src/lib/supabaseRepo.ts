// Supabase-Repo: dieselbe Schnittstelle wie das Demo-Repo, aber gegen die echte Datenbank.
// Was jemand sehen und ändern darf, entscheidet die Datenbank (GRANT in Migration 0004, RLS in 0001/0002).
// Die Prüfungen hier dienen nur verständlichen Fehlermeldungen, sie sind kein Schutz.

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { actorOptions, ilikePattern, periodStart, type ActivityLogFilter } from "./activityLog";
import { filterDocuments, type DocumentFilter, type DocumentRow } from "./documentFilters";
import { cleanMeta } from "./extract/applyDraft";
import { checkContractFile } from "./extract/contractFile";
import { contractFolder } from "./extract/filing";
import { emptyDraft, type ExtractRequest, type ExtractResponse } from "./extract/types";
import { checkFile } from "./files";
import { isAllowedFolder, templateOf } from "./folders";
import { todayIso } from "./format";
import type { DetailAntwort, Fehler as SchornsteinfegerFehler, SuchAntwort } from "./planungsprotokoll/schornsteinfeger";
import type { VersorgerAntwort, VersorgerFehler } from "./planungsprotokoll/versorger";
import type { StandortAntwort, StandortFehler } from "./planungsprotokoll/standort";
import { istPhotonUrl } from "../../supabase/functions/standort-analyse/logic";
import { PHOTON_RUNDEN, photonHolen } from "./planungsprotokoll/photon";
import type { LaermKarteAntwort } from "./planungsprotokoll/laermNachweis";
import { EINVERSTAENDNIS_ORDNER } from "./einverstaendnis/daten";
import { BAUGRUND_ORDNER } from "./baugrundauftrag/daten";
import { BAUGRUND_VORLAGEN } from "./baugrundauftrag/vorlagen";
import { PROTOKOLL_ORDNER, VORLAGEN, VORLAGEN_BUCKET } from "./planungsprotokoll/vorlagen";
import { cleanKuerzel, cleanPrefix } from "./abmNr";
import { ANFRAGE_STAGE } from "./steps";
import { planProjectUpdate } from "./projectEdit";
import { cleanMasterName, followupForMissingInfo, infoStateOfNew, validateNewProject } from "./projectForm";
import {
  PermissionError,
  type BauherrInput,
  type ContractFiling,
  type DraftInput,
  type MailboxInput,
  type ProjectFields,
  type ProjectPatch,
  type EinverstaendnisAblage,
  type BaugrundauftragAblage,
  type ProtokollAblage,
  type NewAgentRule,
  type NewProject,
  type NewTask,
  type Repo,
  type ReviewResolution,
  type TaskPatch,
  type UploadInput,
} from "./repo";
import type { SessionUser } from "./session";
import { getSupabase } from "./supabase/client";
import {
  COLS,
  toDraftFile,
  dbErrorMessage,
  groupSteps,
  storageSafeName,
  toAbwesenheit,
  toActivity,
  toAgentFeedback,
  toAgentRule,
  toAgentRun,
  toBauherrContacts,
  toCompany,
  toDocument,
  toFolderTemplate,
  toInboxAttachment,
  toInboxItem,
  toInvoice,
  toMailbox,
  toParty,
  toPlanungsprotokoll,
  toEinverstaendnis,
  toBaugrundauftrag,
  toProject,
  toProjectDraft,
  toSalesperson,
  toStepDefinition,
  toTask,
  toTeamMember,
  toUrlaubsAnspruch,
  toArbeitszeitModell,
  toUrlaubFreigabe,
  toPersonalProtokoll,
  type Row,
} from "./supabase/mappers";
import type { ActivityKind, AgentSettings, BueroDaten, Dataset, KalenderEintrag, MailboxStatus, StaffMember, StandortWert } from "./types";
import { namenErgaenzen } from "./weitereBauherren";

export const BUCKET = "project-documents";
/** Die Daten-API liefert höchstens 1000 Zeilen je Anfrage: größere Tabellen werden seitenweise geholt. */
const PAGE = 1000;
/** Aktivitäten und Agent-Läufe sind Protokolle: die App lädt nur die neuesten. */
export const ACTIVITY_LIMIT = 500;
const RUN_LIMIT = 500;
const DEFAULT_SETTINGS: AgentSettings = { autoFileThreshold: 0.9, suggestThreshold: 0.6 };
const AGENT_NOT_CONNECTED = "Der Posteingangs-Agent ist noch nicht angeschlossen (folgt in einem späteren Schritt). Prüfliste, Regeln und Postfächer arbeiten bereits mit der Datenbank.";

function fail(error: PostgrestError | { message: string; code?: string } | null, fallback?: string): never {
  const msg = dbErrorMessage(error, fallback);
  if (msg === "Keine Berechtigung für diese Aktion") throw new PermissionError();
  throw new Error(msg);
}

/** Alle Zeilen einer Tabelle, seitenweise. `order` muss eindeutig sortieren, sonst können Zeilen doppelt oder gar nicht kommen. */
async function all(sb: SupabaseClient, table: string, cols: string, order: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select(cols);
    for (const o of order) q = q.order(o, { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) fail(error, `${table} konnte nicht geladen werden`);
    const rows = (data ?? []) as unknown as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function latest(sb: SupabaseClient, table: string, cols: string, by: string, limit: number): Promise<Row[]> {
  const { data, error } = await sb.from(table).select(cols).order(by, { ascending: false }).limit(limit);
  if (error) fail(error, `${table} konnte nicht geladen werden`);
  return (data ?? []) as unknown as Row[];
}

const PROJECT_COLUMN: Record<keyof ProjectFields, string> = {
  bauherrLabel: "bauherr_label",
  abmNr: "abm_nr",
  hausbauNr: "hausbau_nr",
  companyId: "company_id",
  salespersonId: "salesperson_id",
  location: "location",
  bundesland: "bundesland",
  architectId: "architect_id",
  planerId: "planer_id",
  intakeMonth: "intake_month",
  baubetreuung: "baubetreuung",
  anfrageText: "anfrage_text",
  flurstueck: "flurstueck",
  gemarkung: "gemarkung",
  flur: "flur",
};

/** Projektfelder → Spaltennamen. Nur genannte Felder; leere Texte werden zu null. */
export function projectJson(fields: Partial<ProjectFields>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(fields) as [keyof ProjectFields, string | null | undefined][]) {
    if (value === undefined) continue;
    out[PROJECT_COLUMN[key]] = value?.trim() || null;
  }
  return out;
}

export function bauherrJson(input: BauherrInput): Record<string, string | null> {
  // Name aus Vorname und Nachname bilden (bei geplanten Änderungen schon geschehen, hier für das Anlegen)
  const b = namenErgaenzen(input);
  const v = (x: string | null | undefined) => x?.trim() || null;
  const out: Record<string, string | null> = { name: v(b.name), phone: v(b.phone), email: v(b.email), address: v(b.address), building_address: v(b.buildingAddress), name2: v(b.name2), phone2: v(b.phone2), email2: v(b.email2) };
  // Getrennte Felder, Vor- und Nachnamen sowie dritter und vierter Bauherr nur, wenn genannt: fehlt ein Schlüssel, lässt die Datenbank den Wert stehen (Migrationen 0013, 0023, 0024, 0033)
  const extra: [keyof BauherrInput, string][] = [
    ["vorname", "vorname"],
    ["nachname", "nachname"],
    ["vorname2", "vorname2"],
    ["nachname2", "nachname2"],
    ["vorname3", "vorname3"],
    ["nachname3", "nachname3"],
    ["vorname4", "vorname4"],
    ["nachname4", "nachname4"],
    ["address2", "address2"],
    ["name3", "name3"],
    ["phone3", "phone3"],
    ["email3", "email3"],
    ["name4", "name4"],
    ["phone4", "phone4"],
    ["email4", "email4"],
    ["street", "street"],
    ["postalCode", "postal_code"],
    ["city", "city"],
    ["mobile", "mobile"],
    ["siteStreet", "site_street"],
    ["sitePostalCode", "site_postal_code"],
    ["siteCity", "site_city"],
    ["siteDistrict", "site_district"],
    ["siteState", "site_state"],
  ];
  for (const [key, col] of extra) if (b[key] !== undefined) out[col] = v(b[key]);
  return out;
}

/** Bürodaten aus der Zeile von buero_daten; der Standard-Baugrundgutachter nur, wenn ein Name eingetragen ist (Migration 0029). */
export function bueroAus(r: Row): BueroDaten {
  const t = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  const gutachter = t(r.gutachter_name)
    ? { name: t(r.gutachter_name), anschrift: t(r.gutachter_anschrift), tel: t(r.gutachter_tel), mobil: t(r.gutachter_mobil), email: t(r.gutachter_email) }
    : null;
  return { name: t(r.name), anschrift: t(r.anschrift), tel: t(r.tel), mobil: t(r.mobil), email: t(r.email), gutachter };
}

export function createSupabaseRepo(): Repo {
  const sb = getSupabase();
  let user: SessionUser = { name: "", role: "freiberufler" };
  let uid: string | null = null;
  /** Zuletzt geladener Stand: für Prüfungen vor dem Speichern (Ordnervorlage, doppelte ABM-Nr., Schrittnamen). */
  let last: Dataset | null = null;

  const isStaff = () => user.role === "admin" || user.role === "mitarbeiter";
  const requireStaff = () => {
    if (!isStaff()) throw new PermissionError();
  };
  async function userId(): Promise<string> {
    if (uid) return uid;
    const { data } = await sb.auth.getSession();
    uid = data.session?.user.id ?? (await sb.auth.refreshSession()).data.session?.user.id ?? null;
    if (!uid) throw new Error("Nicht angemeldet. Bitte neu anmelden.");
    return uid;
  }

  /**
   * Sitzung vor einem Aufruf der Edge Function sicherstellen. Fehlt sie oder läuft sie in der nächsten Minute ab, einmal
   * auffrischen. Ohne Sitzung schickt supabase-js mit dem Publishable key gar kein Token mit, und die Funktion meldet
   * "Nicht angemeldet" (so entstand der Fehler in der Prüfmaske nach längerer Pause).
   */
  async function freshSession(force = false): Promise<boolean> {
    if (!force) {
      const { data } = await sb.auth.getSession();
      const s = data.session;
      if (s && (s.expires_at ?? 0) * 1000 > Date.now() + 60_000) return true;
    }
    const { data, error } = await sb.auth.refreshSession();
    return Boolean(data.session && !error);
  }
  const SESSION_EXPIRED: ExtractResponse = { ok: false, code: "forbidden", message: "Deine Anmeldung ist abgelaufen. Bitte neu anmelden; die Dateien bleiben im Entwurf gespeichert." };

  async function draftFileRow(id: string): Promise<Row> {
    const { data, error } = await sb.from("project_draft_files").select(COLS.project_draft_files).eq("id", id).maybeSingle();
    if (error) fail(error, "Datei des Entwurfs konnte nicht geladen werden");
    if (!data) throw new Error("Die Datei gehört zu keinem offenen Entwurf.");
    return data as unknown as Row;
  }
  const templates = () => last?.folderTemplates ?? [];
  const stepLabel = (key: string) => [...(last?.stepDefinitions ?? []), ...(last?.anfrageSteps ?? [])].find((s) => s.key === key)?.label ?? key;

  /**
   * Protokolleintrag über die Funktion log_activity (Migration 0016; Name und Benutzer setzt die Datenbank).
   * Schlägt er fehl, bleibt die eigentliche Änderung trotzdem gültig.
   */
  async function log(projectId: string | null, kind: ActivityKind, text: string) {
    if (!isStaff()) return; // log_activity dürfen nur Mitarbeiter aufrufen
    const { error } = await sb.rpc("log_activity", { p_project_id: projectId, p_kind: kind, p_text: text });
    if (error) console.warn("Aktivität nicht protokolliert:", error.message);
  }
  /** Öffnen oder Herunterladen eines Dokuments im Verlauf vermerken (jede Rolle mit Zugriff aufs Projekt). */
  async function logDocument(documentId: string, event: "geoeffnet" | "heruntergeladen") {
    const { error } = await sb.rpc("log_document_event", { p_document_id: documentId, p_event: event });
    if (error) console.warn("Aktivität nicht protokolliert:", error.message);
  }

  /** Datei einer erzeugten Fassung (Einverständniserklärung, Baugrundauftrag) aus dem Speicher; Download wird vermerkt. */
  async function fassungDatei(dokumentId: string | null): Promise<Blob> {
    if (!dokumentId) throw new Error("Zu dieser Fassung gibt es kein Dokument.");
    let path = last?.documents.find((d) => d.id === dokumentId)?.storagePath;
    if (!path) {
      const { data, error } = await sb.from("documents").select("storage_path").eq("id", dokumentId).maybeSingle();
      if (error) fail(error, "Dokument konnte nicht geladen werden");
      path = (data as Row | null)?.storage_path;
    }
    if (!path) throw new Error("Das Dokument zu dieser Fassung ist nicht mehr vorhanden.");
    const { data, error } = await sb.storage.from(BUCKET).download(path);
    if (error || !data) throw new Error("Die Datei ließ sich nicht aus dem Speicher laden.");
    await logDocument(dokumentId, "heruntergeladen");
    return data;
  }

  async function userNames(): Promise<Map<string, string>> {
    const { data, error } = await sb.rpc("list_user_names");
    if (error) fail(error, "Namen konnten nicht geladen werden");
    return new Map(((data ?? []) as Row[]).map((r) => [r.user_id, r.full_name || "Unbekannt"]));
  }

  /** Pfad einer Entwurfsdatei im Speicher: "drafts/<Entwurf>/<Dateiname>". Nur Admin und Mitarbeiter (Migration 0010). */
  const draftPath = (id: string, name: string) => `drafts/${id}/${storageSafeName(name)}`;

  async function draftRow(id: string): Promise<Row> {
    const { data, error } = await sb.from("project_drafts").select(COLS.project_drafts).eq("id", id).maybeSingle();
    if (error) fail(error, "Entwurf konnte nicht geladen werden");
    if (!data) throw new Error("Entwurf nicht gefunden");
    return data as unknown as Row;
  }

  const repo: Repo = {
    mode: "supabase",

    async load(u) {
      if (u.id !== uid) last = null;
      user = u;
      uid = u.id ?? null;
      const [companies, salespeople, team, stepDefs, folders, projects, steps, invoices, bauherren, parties, documents, tasks, activities, mailboxes, items, atts, runs, rules, feedback, drafts, settings, names] =
        await Promise.all([
          all(sb, "companies", COLS.companies, ["name", "id"]),
          all(sb, "salespeople", COLS.salespeople, ["name", "id"]),
          all(sb, "team_members", COLS.team_members, ["name", "id"]),
          all(sb, "step_definitions", COLS.step_definitions, ["sort_order"]),
          all(sb, "folder_templates", COLS.folder_templates, ["sort", "path"]),
          all(sb, "projects", COLS.projects, ["created_at", "id"]),
          all(sb, "project_steps", COLS.project_steps, ["project_id", "step_key"]),
          all(sb, "invoices", COLS.invoices, ["id"]),
          all(sb, "bauherren", COLS.bauherren, ["id"]),
          all(sb, "project_parties", COLS.project_parties, ["project_id", "role"]),
          all(sb, "documents", COLS.documents, ["created_at", "id"]),
          all(sb, "tasks", COLS.tasks, ["created_at", "id"]),
          latest(sb, "activities", COLS.activities, "at", ACTIVITY_LIMIT),
          all(sb, "mailboxes", COLS.mailboxes, ["label", "id"]),
          all(sb, "inbox_items", COLS.inbox_items, ["received_at", "id"]),
          all(sb, "inbox_attachments", COLS.inbox_attachments, ["id"]),
          latest(sb, "agent_runs", COLS.agent_runs, "started_at", RUN_LIMIT),
          all(sb, "agent_rules", COLS.agent_rules, ["created_at", "id"]),
          all(sb, "agent_feedback", COLS.agent_feedback, ["created_at", "id"]),
          // Entwürfe: Freiberufler bekommen von der Datenbank keine Zeile
          sb.from("project_drafts").select(COLS.project_drafts).eq("status", "offen").order("created_at", { ascending: false }).limit(PAGE),
          sb.from("agent_settings").select(COLS.agent_settings).maybeSingle(),
          userNames(),
        ]);
      // Urlaub und Krankheit: nur für Admin und Mitarbeiter (Freiberufler bekämen ohnehin keine Zeile)
      const [absences, entitlements, staffRows, protokolle, bueroRows, standortRows, erklaerungen, baugrund, modelle, freigaben] = isStaff()
        ? await Promise.all([
            all(sb, "abwesenheiten", COLS.abwesenheiten, ["von", "id"]),
            all(sb, "urlaubs_anspruch", COLS.urlaubs_anspruch, ["jahr", "user_id"]),
            // Rollen anderer sehen nur Admins (RLS auf user_roles); Mitarbeiter bekommen hier nur sich selbst
            all(sb, "user_roles", "user_id, role, full_name, urlaubskonto", ["user_id"]),
            // Planungsprotokoll (Migration 0013/0014): nur Admin und Mitarbeiter
            all(sb, "planungsprotokolle", COLS.planungsprotokolle, ["erstellt_am", "id"]),
            all(sb, "buero_daten", COLS.buero_daten, ["name"]),
            all(sb, "standort_angaben", "project_id, angaben, geaendert_am", ["project_id"]),
            // Einverständniserklärungen (Migration 0028): nur Admin und Mitarbeiter
            all(sb, "einverstaendniserklaerungen", COLS.einverstaendniserklaerungen, ["erstellt_am", "id"]),
            // Baugrundaufträge an Clayton (Migration 0031): nur Admin und Mitarbeiter
            all(sb, "baugrundauftraege", COLS.baugrundauftraege, ["erstellt_am", "id"]),
            // Arbeitszeitmodelle und Freigaben (Migration 0034): eigene, Admins alle
            all(sb, "arbeitszeit_modelle", COLS.arbeitszeit_modelle, ["user_id", "gueltig_ab"]),
            all(sb, "urlaub_freigaben", COLS.urlaub_freigaben, ["bestaetigt_am", "id"]),
          ])
        : [[], [], [], [], [], [], null, [], [], []];
      const mitarbeiter: StaffMember[] = staffRows
        .filter((r) => r.role === "admin" || r.role === "mitarbeiter")
        .map((r) => ({ id: r.user_id, name: (r.full_name as string)?.trim() || "Unbekannt", role: r.role, urlaubskonto: r.urlaubskonto !== false }))
        .sort((a, b) => a.name.localeCompare(b.name, "de"));
      if (settings.error) fail(settings.error, "Einstellungen des Agenten konnten nicht geladen werden");
      if (drafts.error) fail(drafts.error, "Entwürfe konnten nicht geladen werden");
      const s = settings.data as Row | null;
      const stepsByProject = groupSteps(steps);
      const data: Dataset = {
        companies: companies.map(toCompany),
        salespeople: salespeople.map(toSalesperson),
        team: team.map(toTeamMember),
        stepDefinitions: stepDefs.map(toStepDefinition).filter((s) => s.stage !== ANFRAGE_STAGE),
        anfrageSteps: stepDefs.map(toStepDefinition).filter((s) => s.stage === ANFRAGE_STAGE),
        folderTemplates: folders.map(toFolderTemplate),
        // neueste zuerst, wie im Demo-Modus
        projects: projects.map((p) => toProject(p, stepsByProject.get(p.id) ?? {})).reverse(),
        invoices: invoices.map(toInvoice),
        bauherren: toBauherrContacts(bauherren, projects),
        parties: parties.map(toParty),
        documents: documents.map((d) => toDocument(d, names)),
        tasks: tasks.map(toTask),
        activities: activities.map(toActivity),
        mailboxes: mailboxes.map(toMailbox),
        inboxItems: items.map(toInboxItem),
        inboxAttachments: atts.map(toInboxAttachment),
        agentRuns: runs.map(toAgentRun).reverse(),
        agentRules: rules.map((r) => toAgentRule(r, names)),
        agentFeedback: feedback.map((f) => toAgentFeedback(f, names)),
        projectDrafts: ((drafts.data ?? []) as unknown as Row[]).map((d) => toProjectDraft(d, names)),
        meId: uid,
        mitarbeiter,
        abwesenheiten: absences.map((a) => toAbwesenheit(a, names)),
        urlaubsAnspruch: entitlements.map(toUrlaubsAnspruch),
        arbeitszeitModelle: modelle.map((m) => toArbeitszeitModell(m, names)),
        urlaubFreigaben: freigaben.map(toUrlaubFreigabe),
        buero: bueroRows[0] ? bueroAus(bueroRows[0]) : null,
        // neueste zuerst
        planungsprotokolle: protokolle.map((r) => toPlanungsprotokoll(r, names)).reverse(),
        // Freiberufler: undefined, damit keine Warnung "Einverständniserklärung fehlt" entsteht
        einverstaendnisse: erklaerungen ? erklaerungen.map((r) => toEinverstaendnis(r, names)).reverse() : undefined,
        baugrundauftraege: baugrund.map((r) => toBaugrundauftrag(r, names)).reverse(),
        standortAngaben: standortRows.map((r) => ({ projectId: r.project_id, angaben: (r.angaben ?? {}) as Record<string, StandortWert>, geaendertAm: r.geaendert_am })),
        agentSettings: s ? { autoFileThreshold: Number(s.auto_file_threshold), suggestThreshold: Number(s.suggest_threshold) } : DEFAULT_SETTINGS,
      };
      last = data;
      return structuredClone(data);
    },

    async setStepDate(projectId, stepKey, date) {
      requireStaff();
      if (last && ![...last.stepDefinitions, ...last.anfrageSteps].some((s) => s.key === stepKey)) throw new Error(`Unbekannter Schritt ${stepKey}`);
      if (date) {
        const { data, error } = await sb
          .from("project_steps")
          .upsert({ project_id: projectId, step_key: stepKey, occurred_on: date }, { onConflict: "project_id,step_key" })
          .select("step_key");
        if (error) fail(error);
        if (!data?.length) throw new PermissionError();
      } else {
        const { error } = await sb.from("project_steps").delete().eq("project_id", projectId).eq("step_key", stepKey);
        if (error) fail(error);
      }
      await log(projectId, "schritt", date ? `${stepLabel(stepKey)} erledigt` : `${stepLabel(stepKey)} zurückgesetzt`);
    },

    async createProject(input: NewProject) {
      requireStaff();
      // Dieselben Regeln wie im Formular
      const first = Object.values(validateNewProject(input, last?.projects ?? []))[0];
      if (first) throw new Error(first);
      const followup = followupForMissingInfo(infoStateOfNew(input), todayIso());
      // Eine Funktion in der Datenbank legt Projekt, Bauherr, Vermesser, Aufgabe und Protokoll in einer Transaktion an (Migration 0008)
      const created = await sb.rpc("create_project", {
        p_project: {
          ...projectJson({
            bauherrLabel: input.bauherrLabel,
            abmNr: input.kind === "bauvoranfrage" ? "Bauvoranfrage" : input.abmNr,
            hausbauNr: input.hausbauNr,
            companyId: input.companyId,
            salespersonId: input.salespersonId,
            location: input.location,
            bundesland: input.bundesland ?? null,
            architectId: input.architectId,
            planerId: input.planerId,
            intakeMonth: input.intakeMonth,
            flurstueck: input.flurstueck ?? null,
            gemarkung: input.gemarkung ?? null,
            flur: input.flur ?? null,
            anfrageText: input.anfrageText ?? null,
          }),
          kind: input.kind,
          status: input.status ?? "aktiv",
          bauherr_offen: input.status === "anfrage" && Boolean(input.bauherrOffen),
          baubegleitung: input.baubegleitung ?? true,
        },
        p_bauherr: input.bauherr ? bauherrJson(input.bauherr) : null,
        p_vermesser: input.vermesser?.trim() || null,
        p_followup_title: followup?.title ?? null,
        p_followup_due: followup?.dueOn ?? null,
        // Ordner sind keine eigenen Zeilen: der Baum entsteht aus der Vorlage, ein Ordner "existiert", sobald eine Datei darin liegt
        p_folders_note: input.createFolders ? `Projektordner aus der Vorlage angelegt (${templates().length} Ordner)` : null,
      });
      if (created.error) fail(created.error, "Projekt konnte nicht angelegt werden");
      const { data, error } = await sb.from("projects").select(COLS.projects).eq("id", created.data as string).single();
      if (error) fail(error, "Projekt wurde angelegt, konnte aber nicht geladen werden. Bitte Seite neu laden.");
      return toProject(data as unknown as Row);
    },

    async updateProject(projectId, patch: ProjectPatch) {
      requireStaff();
      if (!last) throw new Error("Daten noch nicht geladen. Bitte Seite neu laden.");
      const plan = planProjectUpdate(last, projectId, patch, todayIso());
      const first = Object.values(plan.errors)[0];
      if (first) throw new Error(first);
      // Eine Funktion in der Datenbank ändert Projekt, Bauherr, Beteiligte, Aufgabe und Protokoll in einer Transaktion (Migration 0008)
      const { error } = await sb.rpc("update_project", {
        p_id: projectId,
        p_project: { ...projectJson(plan.project), ...(plan.baubegleitung !== undefined ? { baubegleitung: plan.baubegleitung } : {}) },
        p_bauherr: plan.bauherr ? bauherrJson(plan.bauherr) : null,
        p_parties: Object.keys(plan.parties).length ? plan.parties : null,
        p_activity: plan.activity,
        p_followup_title: plan.followup?.title ?? null,
        p_followup_due: plan.followup?.dueOn ?? null,
      });
      if (error) fail(error, "Projektdaten konnten nicht gespeichert werden");
    },

    async createCompany(name, numberPrefix = null) {
      requireStaff();
      // Nummernkreis nur durch Admins; die Datenbank prüft das ebenfalls (companies_prefix_insert_admin, 0017)
      if (numberPrefix && user.role !== "admin") throw new PermissionError();
      const c = cleanMasterName(name, (last?.companies ?? []).map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const p = cleanPrefix(numberPrefix ?? "", null, last?.companies ?? []);
      if (!p.ok) throw new Error(p.reason);
      const { data, error } = await sb
        .from("companies")
        .insert(p.prefix ? { name: c.name, number_prefix: p.prefix } : { name: c.name })
        .select(COLS.companies)
        .single();
      if (error) fail(error, "Hausbaufirma konnte nicht angelegt werden");
      return toCompany(data as unknown as Row);
    },

    async setCompanyPrefix(companyId, numberPrefix) {
      if (user.role !== "admin") throw new PermissionError();
      const p = cleanPrefix(numberPrefix ?? "", companyId, last?.companies ?? []);
      if (!p.ok) throw new Error(p.reason);
      // Die Zeilenregel companies_update_admin lässt nur Admins ändern; trifft das Update keine Zeile, fehlt die Berechtigung
      const { data, error } = await sb.from("companies").update({ number_prefix: p.prefix }).eq("id", companyId).select("id");
      if (error) fail(error, "Nummernkreis konnte nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async setCompanyKuerzel(companyId, kuerzel) {
      if (user.role !== "admin") throw new PermissionError();
      const k = cleanKuerzel(kuerzel ?? "", companyId, last?.companies ?? []);
      if (!k.ok) throw new Error(k.reason);
      // Zeilenregel companies_update_admin: trifft das Update keine Zeile, fehlt die Berechtigung
      const { data, error } = await sb.from("companies").update({ kuerzel: k.kuerzel }).eq("id", companyId).select("id");
      if (error) fail(error, "Kürzel konnte nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async createSalesperson(companyId, name) {
      requireStaff();
      const c = cleanMasterName(name, (last?.salespeople ?? []).filter((s) => s.companyId === companyId).map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const { data, error } = await sb.from("salespeople").insert({ company_id: companyId, name: c.name }).select(COLS.salespeople).single();
      if (error) fail(error, "Verkäufer konnte nicht angelegt werden");
      return toSalesperson(data as unknown as Row);
    },

    async createTeamMember(name, role) {
      requireStaff();
      const c = cleanMasterName(name, (last?.team ?? []).filter((t) => t.role === role).map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const { data, error } = await sb.from("team_members").insert({ name: c.name, role }).select(COLS.team_members).single();
      if (error) fail(error, "Eintrag konnte nicht angelegt werden");
      return toTeamMember(data as unknown as Row);
    },

    async setProjectStatus(projectId, status) {
      requireStaff();
      const { data, error } = await sb.from("projects").update({ status }).eq("id", projectId).neq("status", status).select("id");
      if (error) fail(error);
      if (!data?.length) return; // schon in diesem Status (oder nicht sichtbar)
      // Den Verlaufseintrag schreibt ein Trigger in der Datenbank (Migration 0016)
    },

    async deleteProject(projectId) {
      if (user.role !== "admin") throw new PermissionError();
      // Die Datenbank prüft die Rolle selbst, löscht alles in einer Transaktion und nennt die Speicherpfade (Migration 0011)
      const { data, error } = await sb.rpc("delete_project", { p_id: projectId });
      if (error) fail(error, "Projekt konnte nicht gelöscht werden");
      const paths = ((data ?? []) as string[]).filter(Boolean);
      let filesLeft = 0;
      // Dateien danach entfernen, in Paketen; ein Fehler hier macht das Löschen der Zeilen nicht rückgängig
      for (let i = 0; i < paths.length; i += 100) {
        const chunk = paths.slice(i, i + 100);
        const res = await sb.storage.from(BUCKET).remove(chunk);
        if (res.error) {
          filesLeft += chunk.length;
          console.warn("Dateien nicht entfernt:", res.error.message);
        }
      }
      return { filesLeft };
    },

    async markInvoiceSent(invoiceId, sentOn) {
      requireStaff();
      // Nur wenn noch nicht versendet: zwei gleichzeitige Klicks ergeben einen Eintrag, nicht zwei
      const { data, error } = await sb
        .from("invoices")
        .update({ status: "versendet", sent_on: sentOn })
        .eq("id", invoiceId)
        .in("status", ["geplant", "faellig"])
        .select("project_id, label");
      if (error) fail(error);
      const inv = (data as Row[] | null)?.[0];
      if (inv) await log(inv.project_id, "rechnung", `Rechnung versendet: ${inv.label}`);
    },

    async uploadDocument({ projectId, folderPath, file, blob, docType, meta }: UploadInput) {
      if (folderPath.includes("{datum}")) throw new Error("Für diesen Ordner fehlt das Datum");
      if (!isAllowedFolder(folderPath, templates())) throw new Error("Ordner gehört nicht zur Vorlage");
      const check = checkFile(file.name, file.size);
      if (!check.ok) throw new Error(check.reason);
      if (!blob) throw new Error("Die Datei fehlt (nur Angaben zur Datei übergeben)");
      const me = await userId();
      // Pfad im Speicher: "<Projekt-ID>/<zufällig>/<Dateiname ohne Sonderzeichen>". Die Projekt-ID vorn ist die
      // Grundlage der Zugriffsregel im Speicher; der echte Name und der Ordner stehen in der Tabelle documents.
      const storagePath = `${projectId}/${crypto.randomUUID()}/${storageSafeName(file.name)}`;
      const up = await sb.storage.from(BUCKET).upload(storagePath, blob, { contentType: file.type || "application/octet-stream", upsert: false });
      if (up.error) fail({ message: up.error.message }, "Datei konnte nicht hochgeladen werden");
      const { data, error } = await sb
        .from("documents")
        .insert({
          project_id: projectId,
          name: file.name,
          storage_path: storagePath,
          size_bytes: file.size,
          mime: file.type || null,
          folder_path: folderPath,
          source: "upload",
          received_on: todayIso(),
          uploaded_by: me,
          doc_type: docType ?? null,
          meta: meta ? cleanMeta(meta) : {},
        })
        .select(COLS.documents)
        .single();
      if (error) {
        // Eintrag fehlgeschlagen: die eben hochgeladene Datei wieder entfernen (darf nur Mitarbeiter; sonst bleibt sie ohne Eintrag liegen)
        await sb.storage.from(BUCKET).remove([storagePath]);
        fail(error, "Datei konnte nicht eingetragen werden");
      }
      // "… abgelegt" im Verlauf schreibt ein Trigger auf documents (Migration 0016)
      return toDocument(data as unknown as Row, new Map([[me, user.name]]));
    },

    // ---------------------------------------------------------------- Planungsprotokoll (Migration 0013/0014)

    async saveBueroDaten(daten) {
      // Admin und Mitarbeiter (Migration 0025)
      requireStaff();
      const c = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim() || null;
      const g = daten.gutachter;
      // Bereinigen und E-Mail prüfen macht zusätzlich ein Trigger in der Datenbank
      const { data, error } = await sb
        .from("buero_daten")
        .update({
          name: c(daten.name), anschrift: c(daten.anschrift), tel: c(daten.tel), mobil: c(daten.mobil), email: c(daten.email),
          ...(g !== undefined ? { gutachter_name: c(g?.name), gutachter_anschrift: c(g?.anschrift), gutachter_tel: c(g?.tel), gutachter_mobil: c(g?.mobil), gutachter_email: c(g?.email) } : {}),
        })
        .eq("id", true)
        .select("name");
      if (error) fail(error, "Bürodaten konnten nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async vorlageLaden(vorlage) {
      requireStaff();
      const info = VORLAGEN[vorlage];
      const { data, error } = await sb.storage.from(VORLAGEN_BUCKET).download(info.speicherPfad);
      if (error || !data) throw new Error(`Die Vorlage „${info.firma}“ liegt noch nicht im Speicher (Bucket „${VORLAGEN_BUCKET}“, ${info.speicherPfad}). Ein Admin lädt sie mit scripts/vorlagen-hochladen.ts hoch.`);
      return data.arrayBuffer();
    },

    async savePlanungsprotokoll({ projectId, vorlage, variante, fileName, blob }: ProtokollAblage) {
      requireStaff();
      // Erst als normales Dokument in den Projektordner (eigener Speicherpfad, nie überschrieben), dann als Fassung eintragen
      const doc = await repo.uploadDocument({ projectId, folderPath: PROTOKOLL_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, blob });
      const me = await userId();
      const { data, error } = await sb
        .from("planungsprotokolle")
        .insert({ project_id: projectId, vorlage, variante, erstellt_von: me, dokument_id: doc.id })
        .select(COLS.planungsprotokolle)
        .single();
      if (error) fail(error, `Das PDF liegt im Ordner „${PROTOKOLL_ORDNER}“, ließ sich aber nicht in die Liste der Fassungen eintragen`);
      return toPlanungsprotokoll(data as unknown as Row, new Map([[me, user.name]]));
    },

    async planungsprotokollDatei(protokoll) {
      requireStaff();
      if (!protokoll.dokumentId) throw new Error("Zu dieser Fassung gibt es kein Dokument.");
      let path = last?.documents.find((d) => d.id === protokoll.dokumentId)?.storagePath;
      if (!path) {
        const { data, error } = await sb.from("documents").select("storage_path").eq("id", protokoll.dokumentId).maybeSingle();
        if (error) fail(error, "Dokument konnte nicht geladen werden");
        path = (data as Row | null)?.storage_path;
      }
      if (!path) throw new Error("Das Dokument zu dieser Fassung ist nicht mehr vorhanden.");
      const { data, error } = await sb.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error("Die Datei ließ sich nicht aus dem Speicher laden.");
      await logDocument(protokoll.dokumentId, "heruntergeladen");
      return data;
    },

    async deletePlanungsprotokoll(protokollId) {
      requireStaff();
      // Die Datenbank prüft die Rolle selbst, löscht Eintrag und Dokument in einer Transaktion und nennt den Speicherpfad
      const { data, error } = await sb.rpc("delete_planungsprotokoll", { p_id: protokollId });
      // Die App kann vor der Migration ausgeliefert sein: dann kennt die Datenbank die Funktion noch nicht
      if (error?.code === "PGRST202") throw new Error("Löschen ist in dieser Umgebung noch nicht eingerichtet (Migration 0032 fehlt).");
      if (error) fail(error, "Planungsprotokoll konnte nicht gelöscht werden");
      const path = typeof data === "string" && data ? data : null;
      if (!path) return { fileLeft: false };
      // Datei danach entfernen; ein Fehler hier macht das Löschen der Zeilen nicht rückgängig
      const res = await sb.storage.from(BUCKET).remove([path]);
      if (res.error) console.warn("Datei nicht entfernt:", res.error.message);
      return { fileLeft: Boolean(res.error) };
    },

    // ---------------------------------------------------------------- Einverständniserklärung (Migration 0028)

    async setBauvorhaben(projectId, bauvorhaben) {
      requireStaff();
      const wert = bauvorhaben?.replace(/\s+/g, " ").trim() || null;
      const { data, error } = await sb.from("projects").update({ bauvorhaben: wert }).eq("id", projectId).select("id");
      if (error) fail(error, "Bauvorhaben konnte nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async saveArchitektAngaben(teamMemberId, a) {
      requireStaff();
      const c = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim() || null;
      const { data, error } = await sb
        .from("team_members")
        .update({ anrede: a.anrede ?? null, titel: c(a.titel), anschrift: c(a.anschrift), tel: c(a.tel), email: c(a.email) })
        .eq("id", teamMemberId)
        .select("id");
      if (error) fail(error, "Angaben des Architekten konnten nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async saveEinverstaendnis({ projectId, fileName, blob }: EinverstaendnisAblage) {
      requireStaff();
      // Erst als normales Dokument in den Projektordner (eigener Speicherpfad, nie überschrieben), dann als Fassung eintragen
      const doc = await repo.uploadDocument({ projectId, folderPath: EINVERSTAENDNIS_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, blob });
      const me = await userId();
      const { data, error } = await sb
        .from("einverstaendniserklaerungen")
        .insert({ project_id: projectId, erstellt_von: me, dokument_id: doc.id })
        .select(COLS.einverstaendniserklaerungen)
        .single();
      if (error) fail(error, `Das PDF liegt im Ordner „${EINVERSTAENDNIS_ORDNER}“, ließ sich aber nicht in die Liste der Fassungen eintragen`);
      return toEinverstaendnis(data as unknown as Row, new Map([[me, user.name]]));
    },

    async einverstaendnisDatei(e) {
      requireStaff();
      return fassungDatei(e.dokumentId);
    },

    async baugrundVorlageLaden(teil) {
      requireStaff();
      const info = BAUGRUND_VORLAGEN[teil];
      const { data, error } = await sb.storage.from(VORLAGEN_BUCKET).download(info.speicherPfad);
      if (error || !data) throw new Error(`Die Vorlage „${info.label}“ liegt noch nicht im Speicher (Bucket „${VORLAGEN_BUCKET}“, ${info.speicherPfad}). Ein Admin lädt sie mit scripts/vorlagen-hochladen.ts hoch.`);
      return data.arrayBuffer();
    },

    async saveBaugrundauftrag({ projectId, fileName, blob }: BaugrundauftragAblage) {
      requireStaff();
      // Erst als normales Dokument in den Projektordner (eigener Speicherpfad, nie überschrieben), dann als Fassung eintragen
      const doc = await repo.uploadDocument({ projectId, folderPath: BAUGRUND_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, blob });
      const me = await userId();
      const { data, error } = await sb
        .from("baugrundauftraege")
        .insert({ project_id: projectId, erstellt_von: me, dokument_id: doc.id })
        .select(COLS.baugrundauftraege)
        .single();
      if (error) fail(error, `Das PDF liegt im Ordner „${BAUGRUND_ORDNER}“, ließ sich aber nicht in die Liste der Fassungen eintragen`);
      return toBaugrundauftrag(data as unknown as Row, new Map([[me, user.name]]));
    },

    async baugrundauftragDatei(b) {
      requireStaff();
      return fassungDatei(b.dokumentId);
    },

    async documentUrl(doc) {
      // Kurzlebiger Link (60 Sekunden); die Zugriffsregel des Speichers prüft das Projekt
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(doc.storagePath, 60);
      if (error || !data?.signedUrl) throw new Error("Zu diesem Eintrag liegt keine Datei im Speicher.");
      await logDocument(doc.id, "geoeffnet");
      return data.signedUrl;
    },

    async projectHistory(projectId, limit) {
      // Sichtbarkeit regelt die Datenbank (Migration 0016): Freiberufler nur zugewiesene Projekte, ohne Rechnungen und Aufgaben
      const { data, error } = await sb.from("activities").select(COLS.activities).eq("project_id", projectId).order("at", { ascending: false }).limit(limit);
      if (error) fail(error, "Verlauf konnte nicht geladen werden");
      return ((data ?? []) as unknown as Row[]).map(toActivity);
    },

    async activityLog(filter: ActivityLogFilter) {
      // Filter in der Abfrage (die Tabelle wächst stetig); Sichtbarkeit regelt RLS wie beim Projektverlauf (0016)
      let query = sb.from("activities").select(COLS.activities, { count: "exact" });
      if (filter.actor) query = query.eq("actor", filter.actor);
      if (filter.projectId) query = query.eq("project_id", filter.projectId);
      if (filter.kind) query = query.eq("kind", filter.kind);
      const from = periodStart(filter.period, todayIso());
      // Tagesbeginn in Ortszeit, wie im Demo-Modus
      if (from) query = query.gte("at", new Date(`${from}T00:00:00`).toISOString());
      if (filter.q?.trim()) query = query.ilike("text", ilikePattern(filter.q));
      query = query.order("at", { ascending: false }).order("id", { ascending: false });
      if (filter.limit) query = query.range(0, filter.limit - 1);
      const { data, error, count } = await query;
      if (error) fail(error, "Aktivitätsprotokoll konnte nicht geladen werden");
      const rows = ((data ?? []) as unknown as Row[]).map(toActivity);
      return { rows, total: count ?? rows.length };
    },

    async activityActors() {
      return actorOptions((await userNames()).values());
    },

    async listDocuments(filter: DocumentFilter) {
      // Sichtbarkeit regelt die Datenbank: Freiberufler bekommen nur Dokumente zugewiesener Projekte und keine Maildaten.
      // Gefiltert wird hier im Repo mit denselben Regeln wie im Demo-Modus (bei Pilotgröße reicht das; siehe docs/entscheidungen.md).
      const [docs, projects, atts, items, names] = await Promise.all([
        all(sb, "documents", COLS.documents, ["created_at", "id"]),
        all(sb, "projects", "id, abm_nr, bauherr_label, location", ["id"]),
        all(sb, "inbox_attachments", "id, item_id, confidence", ["id"]),
        all(sb, "inbox_items", "id, subject, from_name, from_email, received_at, reason", ["id"]),
        userNames(),
      ]);
      const projectById = new Map(projects.map((p) => [p.id, p]));
      const attById = new Map(atts.map((a) => [a.id, a]));
      const itemById = new Map(items.map((i) => [i.id, toInboxItem({ ...i, mailbox_id: "", message_id: "", status: "abgelegt", created_at: i.received_at })]));
      const rows: DocumentRow[] = docs.map((d) => {
        const doc = toDocument(d, names);
        const p = projectById.get(doc.projectId);
        const att = doc.sourceItemId ? attById.get(doc.sourceItemId) : undefined;
        const item = att ? itemById.get(att.item_id) : undefined;
        return {
          doc,
          project: p ? { id: p.id, abmNr: p.abm_nr ?? null, bauherrLabel: p.bauherr_label, location: p.location ?? null } : null,
          mail: item
            ? { subject: item.subject, fromName: item.fromName, fromEmail: item.fromEmail, receivedAt: item.receivedAt, reason: item.reason, confidence: att?.confidence == null ? null : Number(att.confidence) }
            : null,
        };
      });
      return filterDocuments(rows, filter, todayIso());
    },

    async createTask(input: NewTask) {
      requireStaff();
      const title = input.title.trim();
      if (!title) throw new Error("Titel fehlt");
      const row = {
        project_id: input.projectId,
        title,
        due_on: input.dueOn,
        assignee_id: input.assigneeId,
        source: input.source ?? "manuell",
        source_key: input.sourceKey ?? null,
        created_by: await userId(),
      };
      if (row.source_key) {
        // Aufgaben aus Warnungen: source_key ist eindeutig. Legen zwei Leute gleichzeitig an, gewinnt die erste Zeile.
        const ins = await sb.from("tasks").upsert(row, { onConflict: "source_key", ignoreDuplicates: true }).select(COLS.tasks);
        if (ins.error) fail(ins.error, "Aufgabe konnte nicht angelegt werden");
        if (ins.data?.length) return toTask(ins.data[0] as unknown as Row);
        const ex = await sb.from("tasks").select(COLS.tasks).eq("source_key", row.source_key).single();
        if (ex.error) fail(ex.error);
        return toTask(ex.data as unknown as Row);
      }
      const { data, error } = await sb.from("tasks").insert(row).select(COLS.tasks).single();
      if (error) fail(error, "Aufgabe konnte nicht angelegt werden");
      const t = toTask(data as unknown as Row);
      // Automatisch aus Warnungen erzeugte Aufgaben nicht protokollieren (sonst verdrängen sie echte Ereignisse)
      if (t.source !== "warnung") await log(t.projectId, "aufgabe", `Aufgabe angelegt: ${t.title}`);
      return t;
    },

    async updateTask(id, patch: TaskPatch) {
      requireStaff();
      const cur = await sb.from("tasks").select("status, title, project_id").eq("id", id).maybeSingle();
      if (cur.error) fail(cur.error);
      if (!cur.data) throw new Error("Aufgabe nicht gefunden");
      const wasDone = cur.data.status === "erledigt";
      const upd: Row = {};
      if (patch.title !== undefined) upd.title = patch.title.trim();
      if (patch.dueOn !== undefined) upd.due_on = patch.dueOn;
      if (patch.assigneeId !== undefined) upd.assignee_id = patch.assigneeId;
      if (patch.status === "erledigt" && !wasDone) Object.assign(upd, { status: "erledigt", done_at: new Date().toISOString() });
      if (patch.status === "offen" && wasDone) Object.assign(upd, { status: "offen", done_at: null });
      if (!Object.keys(upd).length) {
        const same = await sb.from("tasks").select(COLS.tasks).eq("id", id).single();
        if (same.error) fail(same.error);
        return toTask(same.data as unknown as Row);
      }
      const { data, error } = await sb.from("tasks").update(upd).eq("id", id).select(COLS.tasks).single();
      if (error) fail(error, "Aufgabe konnte nicht geändert werden");
      const t = toTask(data as unknown as Row);
      if (upd.status === "erledigt") await log(t.projectId, "aufgabe", `Aufgabe erledigt: ${t.title}`);
      return t;
    },

    async rekeyAlertTask(id, sourceKey, dueOn) {
      requireStaff();
      // Nur offene Warnungsaufgaben; ist der neue Schlüssel schon vergeben (anderes Gerät war schneller), meldet die Datenbank
      // eine Verletzung von unique(source_key) – dann gibt es die Aufgabe bereits, und das ist in Ordnung.
      const { error } = await sb.from("tasks").update({ source_key: sourceKey, due_on: dueOn }).eq("id", id).eq("source", "warnung").eq("status", "offen");
      if (error && error.code !== "23505") fail(error, "Aufgabe konnte nicht geändert werden");
    },

    async closeAlertTask(id) {
      requireStaff();
      // Ohne Aktivitätseintrag: Das hat die App erledigt, nicht die Person, die sie gerade geöffnet hat.
      const { error } = await sb.from("tasks").update({ status: "erledigt", done_at: new Date().toISOString() })
        .eq("id", id).eq("source", "warnung").eq("status", "offen");
      if (error) fail(error, "Aufgabe konnte nicht erledigt werden");
    },

    async setMailboxStatus(id, status: MailboxStatus) {
      requireStaff();
      const { data, error } = await sb.from("mailboxes").update({ status }).eq("id", id).select("id");
      if (error) fail(error);
      if (!data?.length) throw new Error("Postfach nicht gefunden");
    },

    async saveAgentRule(rule: NewAgentRule) {
      requireStaff();
      if (rule.folderPath && !isAllowedFolder(rule.folderPath, templates())) throw new Error("Ordner gehört nicht zur Vorlage");
      const me = await userId();
      const { data, error } = await sb
        .from("agent_rules")
        .insert({ kind: rule.kind, match: rule.match.trim().toLowerCase(), project_id: rule.projectId, folder_path: rule.folderPath, created_by: me })
        .select(COLS.agent_rules)
        .single();
      if (error) fail(error, "Regel konnte nicht gespeichert werden");
      return toAgentRule(data as unknown as Row, new Map([[me, user.name]]));
    },

    async removeAgentRule(id) {
      requireStaff();
      const { error } = await sb.from("agent_rules").delete().eq("id", id);
      if (error) fail(error);
    },

    async saveAgentSettings(settings: AgentSettings) {
      requireStaff();
      if (!(settings.suggestThreshold >= 0 && settings.suggestThreshold < settings.autoFileThreshold && settings.autoFileThreshold <= 1)) {
        throw new Error("Schwellen ungültig: 0 ≤ Vorschlag < Auto-Ablage ≤ 100 %");
      }
      const { data, error } = await sb
        .from("agent_settings")
        .update({ auto_file_threshold: settings.autoFileThreshold, suggest_threshold: settings.suggestThreshold })
        .eq("id", true)
        .select("auto_file_threshold");
      if (error) fail(error);
      // Die Zeilenregel lässt nur Admins ändern; bei allen anderen trifft das Update still keine Zeile
      if (!data?.length) throw new PermissionError("Die Schwellen ändert nur ein Admin");
    },

    async saveMailbox(input: MailboxInput) {
      requireStaff();
      const address = input.address.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error("Bitte eine gültige Mailadresse eintragen");
      if (!input.label.trim()) throw new Error("Bitte einen Namen eintragen");
      const row = { label: input.label.trim(), address, provider: input.provider, watch_folder: input.watchFolder.trim() || "Posteingang" };
      const q = input.id
        ? sb.from("mailboxes").update(row).eq("id", input.id)
        : // Neues Postfach startet pausiert: Zugangsdaten hinterlegt später der Admin im Vault, nie in dieser Tabelle
          sb.from("mailboxes").insert({ ...row, status: "pausiert" });
      const { data, error } = await q.select(COLS.mailboxes).maybeSingle();
      if (error) fail(error.code === "23505" ? { message: "Dieses Postfach gibt es schon" } : error, "Postfach konnte nicht gespeichert werden");
      if (!data) throw new Error("Postfach nicht gefunden");
      return toMailbox(data as unknown as Row);
    },

    async runAgent() {
      requireStaff();
      throw new Error(AGENT_NOT_CONNECTED);
    },

    async resolveReview(attachmentId, r: ReviewResolution) {
      requireStaff();
      let ruleFolder: string | null = null;
      if (r.action === "aendern") {
        if (!r.projectId || !r.folderPath) throw new Error("Projekt und Ordner wählen");
        if (!isAllowedFolder(r.folderPath, templates()) || r.folderPath.includes("{datum}")) throw new Error("Ordner gehört nicht zur Vorlage");
      }
      if (r.rememberRule === "absender_ordner") {
        const folder = r.action === "aendern" ? r.folderPath : last?.inboxAttachments.find((a) => a.id === attachmentId)?.folderPath;
        ruleFolder = folder ? templateOf(folder, templates())?.path ?? null : null;
      }
      // Eine Funktion in der Datenbank erledigt alle Schritte in einer Transaktion (Migration 0005)
      const { error } = await sb.rpc("resolve_review", {
        p_attachment: attachmentId,
        p_action: r.action,
        p_project: r.action === "aendern" ? r.projectId : null,
        p_folder: r.action === "aendern" ? r.folderPath : null,
        p_rule: r.rememberRule ?? null,
        p_rule_folder: ruleFolder,
      });
      if (error) fail(error);
    },

    async reportWrongFiling(attachmentId) {
      requireStaff();
      const { error } = await sb.rpc("report_wrong_filing", { p_attachment: attachmentId });
      if (error) fail(error);
    },
    // ------------------------------------------------------------- Urlaub und Krankheit
    // Wer was darf, wie viele Tage es sind und ob sich etwas überschneidet, entscheidet die Datenbank (Migrationen 0012, 0034).

    async requestUrlaub({ von, bis, notiz, art, halberTag, stunden }) {
      requireStaff();
      const { data, error } = await sb
        .from("abwesenheiten")
        .insert({ user_id: await userId(), art: art ?? "urlaub", von, bis, notiz: notiz?.trim() || null, halber_tag: Boolean(halberTag), stunden: art === "ueberstunden" ? stunden ?? null : null })
        .select(COLS.abwesenheiten)
        .single();
      if (error) fail(error, "Der Antrag konnte nicht gespeichert werden");
      return toAbwesenheit(data as unknown as Row);
    },

    async withdrawUrlaub(id) {
      requireStaff();
      const { data, error } = await sb.from("abwesenheiten").update({ status: "zurueckgezogen" }).eq("id", id).select("id");
      if (error) fail(error, "Der Antrag konnte nicht zurückgezogen werden");
      if (!data?.length) throw new Error("Eintrag nicht gefunden");
    },

    async reportKrank({ von, bis }) {
      requireStaff();
      // bewusst ohne Notiz: es gibt dafür weder Feld noch Spaltenwert
      const { data, error } = await sb.from("abwesenheiten").insert({ user_id: await userId(), art: "krank", von, bis }).select(COLS.abwesenheiten).single();
      if (error) fail(error, "Die Krankmeldung konnte nicht gespeichert werden");
      return toAbwesenheit(data as unknown as Row);
    },

    async setKrankBis(id, bis) {
      requireStaff();
      const { data, error } = await sb.from("abwesenheiten").update({ bis }).eq("id", id).eq("art", "krank").select("id");
      if (error) fail(error, "Das Ende konnte nicht gespeichert werden");
      if (!data?.length) throw new Error("Eintrag nicht gefunden");
    },

    async decideUrlaub(id, status, grund) {
      if (user.role !== "admin") throw new PermissionError();
      const { data, error } = await sb
        .from("abwesenheiten")
        .update({ status, ablehn_grund: status === "abgelehnt" ? grund?.trim() || null : null })
        .eq("id", id)
        .select("id");
      if (error) fail(error, "Die Entscheidung konnte nicht gespeichert werden");
      if (!data?.length) throw new Error("Eintrag nicht gefunden");
    },

    async nachtragen({ userId: fuer, art, von, bis, halberTag, stunden, notiz, gemeldetAm }) {
      if (user.role !== "admin") throw new PermissionError();
      if (fuer === uid) throw new Error("Für sich selbst bitte normal beantragen; nachtragen kann nur ein anderer Admin.");
      const krank = art === "krank";
      const { data, error } = await sb
        .from("abwesenheiten")
        .insert({
          user_id: fuer,
          art,
          von,
          bis,
          notiz: krank ? null : notiz?.trim() || null,
          halber_tag: !krank && Boolean(halberTag),
          stunden: art === "ueberstunden" ? stunden ?? null : null,
          gemeldet_am: krank ? gemeldetAm ?? null : null,
        })
        .select(COLS.abwesenheiten)
        .single();
      if (error) fail(error, "Der Eintrag konnte nicht nachgetragen werden");
      return toAbwesenheit(data as unknown as Row);
    },

    async stornieren(id, grund) {
      if (user.role !== "admin") throw new PermissionError();
      const { data, error } = await sb.from("abwesenheiten").update({ status: "storniert", storno_grund: grund?.trim() || null }).eq("id", id).select("id");
      if (error) fail(error, "Der Eintrag konnte nicht storniert werden");
      if (!data?.length) throw new Error("Eintrag nicht gefunden");
    },

    async setKrankGemeldet(id, gemeldetAm) {
      if (user.role !== "admin") throw new PermissionError();
      const { data, error } = await sb.from("abwesenheiten").update({ gemeldet_am: gemeldetAm }).eq("id", id).eq("art", "krank").select("id");
      if (error) fail(error, "Der Meldestatus konnte nicht gespeichert werden");
      if (!data?.length) throw new Error("Eintrag nicht gefunden");
    },

    async setUrlaubsAnspruch(userIdOf, jahr, { tage, uebertrag, uebernommenUrlaub, uebernommenKrank, notiz }) {
      if (user.role !== "admin") throw new PermissionError();
      const werte: Row = { tage, uebertrag };
      if (uebernommenUrlaub !== undefined) werte.uebernommen_urlaub = uebernommenUrlaub;
      if (uebernommenKrank !== undefined) werte.uebernommen_krank = uebernommenKrank;
      if (notiz !== undefined) werte.notiz = notiz?.trim() || null;
      // Kein upsert: der schriebe auch user_id und jahr neu, dafür gibt es kein Recht (0012, Spaltenrechte)
      const upd = await sb.from("urlaubs_anspruch").update(werte).eq("user_id", userIdOf).eq("jahr", jahr).select("user_id");
      if (upd.error) fail(upd.error, "Der Anspruch konnte nicht gespeichert werden");
      if (upd.data?.length) return;
      const { error } = await sb.from("urlaubs_anspruch").insert({ user_id: userIdOf, jahr, ...werte });
      if (error) fail(error, "Der Anspruch konnte nicht gespeichert werden");
    },

    async setArbeitszeitModell({ userId: fuer, gueltigAb, arbeitstage, wochenstunden, urlaubVertrag, notiz }) {
      if (user.role !== "admin") throw new PermissionError();
      const werte = { arbeitstage: [...new Set(arbeitstage)].sort((a, b) => a - b), wochenstunden, urlaub_vertrag: urlaubVertrag, notiz: notiz?.trim() || null };
      // wie beim Anspruch: erst ändern (gleiches Gültigkeitsdatum), sonst neu anlegen
      const upd = await sb.from("arbeitszeit_modelle").update(werte).eq("user_id", fuer).eq("gueltig_ab", gueltigAb).select("user_id");
      if (upd.error) fail(upd.error, "Das Arbeitszeitmodell konnte nicht gespeichert werden");
      if (upd.data?.length) return;
      const { error } = await sb.from("arbeitszeit_modelle").insert({ user_id: fuer, gueltig_ab: gueltigAb, ...werte });
      if (error) fail(error, "Das Arbeitszeitmodell konnte nicht gespeichert werden");
    },

    async setUrlaubskonto(fuer, aktiv) {
      if (user.role !== "admin") throw new PermissionError();
      // Spaltenrecht nur auf urlaubskonto (0035); die Policy lässt nur Admins zu, sonst ändert sich keine Zeile
      const { data, error } = await sb.from("user_roles").update({ urlaubskonto: aktiv }).eq("user_id", fuer).select("user_id");
      if (error) fail(error, "Die Änderung konnte nicht gespeichert werden");
      if (!data?.length) throw new PermissionError();
    },

    async bestaetigeJahr(jahr, stand) {
      requireStaff();
      const { error } = await sb.from("urlaub_freigaben").insert({ user_id: await userId(), jahr, stand });
      if (error) fail(error, "Die Bestätigung konnte nicht gespeichert werden");
    },

    async personalProtokoll(fuer) {
      if (user.role !== "admin") throw new PermissionError();
      let query = sb.from("personal_protokoll").select(COLS.personal_protokoll).order("at", { ascending: false }).order("id", { ascending: false }).limit(500);
      if (fuer) query = query.eq("user_id", fuer);
      const [{ data, error }, names] = await Promise.all([query, userNames()]);
      if (error) fail(error, "Das Protokoll konnte nicht geladen werden");
      return ((data ?? []) as unknown as Row[]).map((r) => toPersonalProtokoll(r, names));
    },

    async kalenderAbwesenheiten(von, bis): Promise<KalenderEintrag[]> {
      requireStaff();
      const { data, error } = await sb.rpc("kalender_abwesenheiten", { p_von: von, p_bis: bis });
      if (error) fail(error, "Der Kalender konnte nicht geladen werden");
      return ((data ?? []) as Row[]).map((r) => ({ userId: r.user_id, name: r.name, von: r.von, bis: r.bis, art: r.art ?? null }));
    },

    // ------------------------------------------------------------- Neues Projekt aus einem Vertrag

    async saveProjectDraft(input: DraftInput) {
      requireStaff();
      const names = new Map([[await userId(), user.name]]);
      if (input.id) {
        const { data, error } = await sb.from("project_drafts").update({ fields: input.draft, form: input.form, doc_type: input.docType }).eq("id", input.id).eq("status", "offen").select(COLS.project_drafts).maybeSingle();
        if (error) fail(error, "Entwurf konnte nicht gespeichert werden");
        if (!data) throw new Error("Der Entwurf ist nicht mehr offen.");
        return toProjectDraft(data as unknown as Row, names);
      }
      const check = checkContractFile(input.file);
      if (!check.ok) throw new Error(check.reason);
      if (!input.blob) throw new Error("Die Datei fehlt (nur Angaben zur Datei übergeben)");
      const created = await sb
        .from("project_drafts")
        .insert({ fields: input.draft, form: input.form, doc_type: input.docType, file_name: input.file.name, file_size: input.file.size, file_mime: input.file.type || null })
        .select("id")
        .single();
      if (created.error) fail(created.error, "Entwurf konnte nicht gespeichert werden");
      const id = (created.data as Row).id as string;
      const path = draftPath(id, input.file.name);
      const up = await sb.storage.from(BUCKET).upload(path, input.blob, { contentType: input.file.type || "application/octet-stream", upsert: false });
      if (up.error) {
        // ohne Datei ist der Entwurf nicht fortsetzbar: gleich wieder schließen
        await sb.from("project_drafts").update({ status: "verworfen" }).eq("id", id);
        fail({ message: up.error.message }, "Datei konnte nicht hochgeladen werden");
      }
      const { data, error } = await sb.from("project_drafts").update({ storage_path: path }).eq("id", id).select(COLS.project_drafts).single();
      if (error) fail(error, "Entwurf konnte nicht gespeichert werden");
      return toProjectDraft(data as unknown as Row, names);
    },

    async discardProjectDraft(id) {
      requireStaff();
      const row = await draftRow(id);
      if (row.storage_path) await sb.storage.from(BUCKET).remove([row.storage_path]);
      const files = ((row.project_draft_files ?? []) as Row[]).filter((f) => f.storage_path);
      if (files.length) {
        await sb.storage.from(BUCKET).remove(files.map((f) => f.storage_path as string));
        await sb.from("project_draft_files").update({ storage_path: null }).eq("draft_id", id);
      }
      const { error } = await sb.from("project_drafts").update({ status: "verworfen", storage_path: null }).eq("id", id).eq("status", "offen");
      if (error) fail(error, "Entwurf konnte nicht verworfen werden");
    },

    async draftFile(id) {
      requireStaff();
      const row = await draftRow(id);
      if (!row.storage_path) return null;
      const { data, error } = await sb.storage.from(BUCKET).download(row.storage_path);
      if (error || !data) return null;
      return data;
    },

    async fileContract({ projectId, docType, meta, file, blob, draftId, draftFileId }: ContractFiling) {
      requireStaff();
      const check = checkContractFile(file);
      if (!check.ok) throw new Error(check.reason);
      const draft = draftId ? await draftRow(draftId) : null;
      const draftFile = draftFileId ? await draftFileRow(draftFileId) : null;
      let content = blob ?? null;
      if (!content && draft?.storage_path) content = (await sb.storage.from(BUCKET).download(draft.storage_path)).data;
      if (!content && draftFile?.storage_path) content = (await sb.storage.from(BUCKET).download(draftFile.storage_path)).data;
      if (!content) throw new Error("Die Datei zum Vertrag fehlt. Bitte das Dokument noch einmal auswählen.");
      // Der Typ bestimmt den Ordner; abgelegt wird unter der Projekt-ID (Zugriffsregel des Speichers)
      const doc = await repo.uploadDocument({ projectId, folderPath: contractFolder(docType, templates()), file, blob: content, docType, meta });
      if (draft) {
        const { error } = await sb.from("project_drafts").update({ status: "uebernommen", project_id: projectId, document_id: doc.id, storage_path: null }).eq("id", draft.id);
        if (error) console.warn("Entwurf nicht abgeschlossen:", error.message);
        else if (draft.storage_path) await sb.storage.from(BUCKET).remove([draft.storage_path]);
      }
      if (draftFile) {
        const { error } = await sb.from("project_draft_files").update({ status: "abgelegt", document_id: doc.id, storage_path: null }).eq("id", draftFile.id);
        if (error) console.warn("Datei des Entwurfs nicht abgeschlossen:", error.message);
        else if (draftFile.storage_path) await sb.storage.from(BUCKET).remove([draftFile.storage_path]);
      }
      return doc;
    },

    async addDraftFile(input) {
      requireStaff();
      const check = checkContractFile(input.file);
      if (!check.ok) throw new Error(check.reason);
      const names = new Map([[await userId(), user.name]]);
      let draftId = input.draftId ?? null;
      if (!draftId) {
        const created = await sb
          .from("project_drafts")
          .insert({ fields: emptyDraft(input.file, "edge", []), form: input.form ?? {}, doc_type: input.docType ?? "sonstiges", file_name: input.file.name, file_size: input.file.size, file_mime: input.file.type || null })
          .select("id")
          .single();
        if (created.error) fail(created.error, "Entwurf konnte nicht gespeichert werden");
        draftId = (created.data as Row).id as string;
      }
      const { count } = await sb.from("project_draft_files").select("id", { count: "exact", head: true }).eq("draft_id", draftId);
      const inserted = await sb
        .from("project_draft_files")
        .insert({ draft_id: draftId, sort: count ?? 0, file_name: input.file.name, file_size: input.file.size, file_mime: input.file.type || null, doc_type: input.docType ?? "sonstiges" })
        .select("id")
        .single();
      if (inserted.error) fail(inserted.error, "Datei konnte nicht gespeichert werden");
      const fileId = (inserted.data as Row).id as string;
      const path = `drafts/${draftId}/${fileId}-${storageSafeName(input.file.name)}`;
      const up = await sb.storage.from(BUCKET).upload(path, input.blob, { contentType: input.file.type || "application/octet-stream", upsert: false });
      if (up.error) {
        // ohne Datei bleibt nichts zum Ablegen: Zeile gleich wieder herausnehmen
        await sb.from("project_draft_files").update({ status: "entfernt", error: "Hochladen fehlgeschlagen" }).eq("id", fileId);
        fail({ message: up.error.message }, `${input.file.name} konnte nicht hochgeladen werden`);
      }
      const { data, error } = await sb.from("project_draft_files").update({ storage_path: path }).eq("id", fileId).select(COLS.project_draft_files).single();
      if (error) fail(error, "Datei konnte nicht gespeichert werden");
      return { draft: toProjectDraft(await draftRow(draftId), names), file: toDraftFile(data as unknown as Row) };
    },

    async updateDraftFile(id, patch) {
      requireStaff();
      const row: Record<string, unknown> = {};
      if (patch.docType !== undefined) row.doc_type = patch.docType;
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.error !== undefined) row.error = patch.error?.slice(0, 500) ?? null;
      if (patch.draft !== undefined) row.fields = patch.draft ?? {};
      if (patch.meta !== undefined) row.meta = cleanMeta(patch.meta);
      const { data, error } = await sb.from("project_draft_files").update(row).eq("id", id).select(COLS.project_draft_files).maybeSingle();
      if (error) fail(error, "Datei des Entwurfs konnte nicht gespeichert werden");
      if (!data) throw new Error("Die Datei gehört zu keinem offenen Entwurf.");
      return toDraftFile(data as unknown as Row);
    },

    async removeDraftFile(id) {
      requireStaff();
      const row = await draftFileRow(id);
      if (row.storage_path) await sb.storage.from(BUCKET).remove([row.storage_path as string]);
      const { error } = await sb.from("project_draft_files").update({ status: "entfernt", storage_path: null }).eq("id", id);
      if (error) fail(error, "Datei konnte nicht entfernt werden");
    },

    async draftFileBlob(id) {
      requireStaff();
      const row = await draftFileRow(id);
      if (!row.storage_path) return null;
      const { data, error } = await sb.storage.from(BUCKET).download(row.storage_path as string);
      return error || !data ? null : data;
    },

    async completeProjectDraft(draftId, projectId) {
      requireStaff();
      const { error } = await sb.from("project_drafts").update({ status: "uebernommen", project_id: projectId, storage_path: null }).eq("id", draftId).eq("status", "offen");
      if (error) fail(error, "Entwurf konnte nicht abgeschlossen werden");
    },

    async extractionCosts() {
      if (user.role !== "admin") throw new PermissionError();
      const [monate, projekte] = await Promise.all([
        sb.from("extraction_costs_by_month").select("*").order("monat", { ascending: false }).limit(24),
        sb.from("extraction_costs_by_project").select("*").order("kosten_eur", { ascending: false }).limit(200),
      ]);
      if (monate.error) fail(monate.error, "Kosten konnten nicht geladen werden");
      if (projekte.error) fail(projekte.error, "Kosten konnten nicht geladen werden");
      const row = (r: Row, key: string, label: string) => ({
        key,
        label,
        auslesungen: Number(r.auslesungen ?? 0),
        fehlgeschlagen: Number(r.fehlgeschlagen ?? 0),
        inputTokens: Number(r.input_tokens ?? 0),
        outputTokens: Number(r.output_tokens ?? 0),
        kostenEur: Number(r.kosten_eur ?? 0),
      });
      const proj = (projekte.data ?? []) as Row[];
      const ohne = proj.find((r) => !r.project_id);
      return {
        monate: ((monate.data ?? []) as Row[]).map((r) => row(r, r.monat, r.monat)),
        projekte: proj.filter((r) => r.project_id).map((r) => row(r, r.project_id, [r.abm_nr, r.bauherr_label].filter(Boolean).join(" · ") || "Projekt")),
        ohneProjekt: ohne ? row(ohne, "ohne", "Ohne Projekt (Entwurf offen oder verworfen)") : null,
      };
    },

    async extractProject(request: ExtractRequest): Promise<ExtractResponse> {
      requireStaff();
      // Die Funktion prüft Anmeldung, Rolle, Freischaltung und Limits selbst; der Schlüssel zum KI-Dienst liegt nur dort.
      if (!(await freshSession())) return SESSION_EXPIRED;
      let { data, error } = await sb.functions.invoke("extract-project", { body: request });
      // Abgelehnt wegen Sitzung (z. B. Token kurz vorher abgelaufen): einmal auffrischen und erneut senden
      if (error && (error as { context?: Response }).context?.status === 401) {
        if (!(await freshSession(true))) return SESSION_EXPIRED;
        ({ data, error } = await sb.functions.invoke("extract-project", { body: request }));
      }
      if (error) {
        // Fehlerantwort der Funktion (z. B. 403, 429): die Meldung steht im Antworttext
        const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
        if (body && typeof body === "object" && body.ok === false && typeof body.message === "string") return body as ExtractResponse;
        return { ok: false, code: "error", message: "Die Auslesung ist gerade nicht erreichbar." };
      }
      if (!data || typeof data !== "object" || typeof (data as { ok?: unknown }).ok !== "boolean") return { ok: false, code: "error", message: "Unerwartete Antwort der Auslesung." };
      return data as ExtractResponse;
    },

    async schornsteinfegerSuchen(anfrage) {
      requireStaff();
      return schornsteinfeger<SuchAntwort>({ art: "suche", ...anfrage }, (d) => Array.isArray((d as SuchAntwort).kandidaten));
    },

    async schornsteinfegerDetails(bsmId) {
      requireStaff();
      return schornsteinfeger<DetailAntwort>({ art: "details", bsmId }, (d) => typeof (d as DetailAntwort).details?.name === "string");
    },

    async versorgerSuchen(anfrage) {
      requireStaff();
      const nichtErreichbar: VersorgerFehler = { ok: false, code: "error", message: "Die Suche ist gerade nicht erreichbar. Ist die Funktion versorger-suche eingerichtet? Sonst bitte von Hand eintragen." };
      const { data, error } = await sb.functions.invoke("versorger-suche", { body: anfrage }).catch(() => ({ data: null, error: {} }));
      if (error) {
        const res = await (error as { context?: Response }).context?.json?.().catch(() => null);
        return res && typeof res === "object" && res.ok === false && typeof res.message === "string" ? (res as VersorgerFehler) : nichtErreichbar;
      }
      const d = data as VersorgerAntwort | null;
      return d && typeof d === "object" && d.ok === true && d.vorschlaege && typeof d.vorschlaege === "object" ? d : nichtErreichbar;
    },

    async laermKarte(punkt) {
      requireStaff();
      const nichtErreichbar: StandortFehler = { ok: false, code: "error", message: "Das Kartenbild der Lärmkartierung ließ sich nicht abrufen. Bitte später erneut versuchen." };
      const { data, error } = await sb.functions.invoke("standort-analyse", { body: { karte: punkt } }).catch(() => ({ data: null, error: {} }));
      if (error) {
        const res = await (error as { context?: Response }).context?.json?.().catch(() => null);
        // Eine ältere Fassung der Funktion kennt den Kartenaufruf nicht und meldet eine ungültige Projekt-ID
        if (res && typeof res === "object" && typeof res.message === "string" && res.message.includes("Projekt-ID")) {
          return { ok: false, code: "error", message: "Die Funktion standort-analyse kennt das Kartenbild noch nicht. Bitte die Funktion neu einrichten (functions:deploy)." };
        }
        return res && typeof res === "object" && res.ok === false && typeof res.message === "string" ? (res as StandortFehler) : nichtErreichbar;
      }
      // Ältere Fassungen der Funktion kennen den Kartenaufruf nicht und antworten mit einem Fehler zur Projekt-ID
      const k = data as LaermKarteAntwort | null;
      return k && typeof k === "object" && k.ok === true && typeof k.grundkarte === "string" && Array.isArray(k.ebenen) ? { ...k, legende: Array.isArray(k.legende) ? k.legende : [] } : nichtErreichbar;
    },

    async standortAnalyse(projectId) {
      requireStaff();
      const nichtErreichbar: StandortFehler = { ok: false, code: "error", message: "Die Standortanalyse ist gerade nicht erreichbar. Ist die Funktion standort-analyse eingerichtet? Sonst bitte später erneut versuchen." };
      // Die Adresssuche (Photon) sperrt die Server von Supabase. Deshalb nennt die Funktion die Photon-Adresse, die sie braucht,
      // der Browser holt sie (Büro-Anschluss, erlaubt CORS) und gibt die Antwort mit. Höchstens drei Suchen je Adresse.
      const photon: Record<string, string> = {};
      for (let runde = 0; runde <= PHOTON_RUNDEN; runde++) {
        const { data, error } = await sb.functions.invoke("standort-analyse", { body: { projectId, photon } }).catch(() => ({ data: null, error: {} }));
        let res: unknown = data;
        if (error) {
          res = await (error as { context?: Response }).context?.json?.().catch(() => null);
          if (!(res && typeof res === "object" && (res as StandortFehler).ok === false && typeof (res as StandortFehler).message === "string")) return nichtErreichbar;
        }
        const fehler = res as StandortFehler | null;
        if (fehler && fehler.ok === false) {
          if (fehler.code !== "photon_noetig" || typeof fehler.photonUrl !== "string" || !istPhotonUrl(fehler.photonUrl) || runde === PHOTON_RUNDEN) return fehler;
          const antwort = await photonHolen(fehler.photonUrl);
          if (!antwort.ok) return antwort.fehler;
          photon[fehler.photonUrl] = antwort.text;
          continue;
        }
        return res && typeof res === "object" && (res as StandortAntwort).ok === true && Array.isArray((res as StandortAntwort).ergebnisse) ? (res as StandortAntwort) : nichtErreichbar;
      }
      return nichtErreichbar;
    },

    async saveStandortAngaben(projectId, angaben) {
      requireStaff();
      const me = await userId();
      await standortAngabenSpeichern(sb, projectId, angaben, me, new Date().toISOString());
    },
  };

  /** Aufruf der Edge Function schornsteinfeger-suche; sie prüft Anmeldung, Rolle, Zwischenspeicher und Limit selbst. */
  async function schornsteinfeger<T>(body: object, gueltig: (d: unknown) => boolean): Promise<T | SchornsteinfegerFehler> {
    const nichtErreichbar: SchornsteinfegerFehler = { ok: false, code: "quelle_nicht_erreichbar", message: "Der Vorschlag ist gerade nicht erreichbar. Bitte von Hand eintragen." };
    const { data, error } = await sb.functions.invoke("schornsteinfeger-suche", { body }).catch(() => ({ data: null, error: {} }));
    if (error) {
      const res = await (error as { context?: Response }).context?.json?.().catch(() => null);
      if (res && typeof res === "object" && res.ok === false && typeof res.message === "string") return res as SchornsteinfegerFehler;
      return nichtErreichbar;
    }
    if (!data || typeof data !== "object" || (data as { ok?: unknown }).ok !== true || !gueltig(data)) return nichtErreichbar;
    return data as T;
  }
  return repo;
}

/**
 * Standortangaben speichern, ohne project_id zu überschreiben. Ein upsert schreibt bei vorhandener Zeile alle Spalten neu,
 * auch project_id; das Recht dazu hat kein Konto (Migration 0020, Spaltenrechte) → „permission denied“. Deshalb erst
 * ändern und nur, wenn es noch keine Zeile gibt, anlegen.
 */
export async function standortAngabenSpeichern(
  sb: Pick<SupabaseClient, "from">,
  projectId: string,
  angaben: Record<string, StandortWert>,
  me: string,
  am: string,
): Promise<void> {
  const upd = await sb.from("standort_angaben").update({ angaben, geaendert_von: me, geaendert_am: am }).eq("project_id", projectId).select("project_id");
  if (upd.error) throw new Error(upd.error.message);
  if (upd.data?.length) return;
  const ins = await sb.from("standort_angaben").insert({ project_id: projectId, angaben, geaendert_von: me, geaendert_am: am });
  if (ins.error) throw new Error(ins.error.message);
}
