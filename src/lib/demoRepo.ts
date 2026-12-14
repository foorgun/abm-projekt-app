// Demo-Repo: hält den erfundenen Datenbestand im Speicher (Neuladen setzt zurück).
// Bildet die Zugriffsregeln der Datenbank (RLS, Migration 0001/0002) für die Demo nach,
// damit die Rollen-Umschaltung zeigt, was z. B. ein Freiberufler sieht. Echter Schutz liegt in der Datenbank.

import { classify } from "../agent/classify";
import { buildDemoMailQueue, demoAi, type QueuedMail } from "../agent/demoMailSource";
import type { ClassifyContext } from "../agent/types";
import { DEMO_ME } from "../data/demoAbwesenheit";
import { buildDemoDataset, DEMO_FREELANCER_TEAM_ID } from "../data/demoData";
import { darfEntscheiden, darfNachtragen, darfStornieren, endeVon, istAntrag, pruefeKrank, pruefeUrlaub } from "./abwesenheit/urlaub";
import { urlaubstage } from "./abwesenheit/arbeitszeit";
import { filterDocuments, type DocumentFilter, type DocumentRow } from "./documentFilters";
import { cleanMeta } from "./extract/applyDraft";
import { checkContractFile } from "./extract/contractFile";
import { emptyDraft } from "./extract/types";
import { contractFolder } from "./extract/filing";
import { checkFile } from "./files";
import { demoDetails, demoSuche } from "./planungsprotokoll/schornsteinfeger";
import { demoVersorger } from "./planungsprotokoll/versorger";
import { demoStandort } from "./planungsprotokoll/standort";
import { isAllowedFolder, templateOf } from "./folders";
import { EINVERSTAENDNIS_ORDNER } from "./einverstaendnis/daten";
import { BAUGRUND_ORDNER } from "./baugrundauftrag/daten";
import { BAUGRUND_VORLAGEN, BAUGRUND_VORLAGEN_ORDNER } from "./baugrundauftrag/vorlagen";
import { PROTOKOLL_ORDNER, VORLAGEN, VORLAGEN_ORDNER } from "./planungsprotokoll/vorlagen";
import { cleanKuerzel, cleanPrefix } from "./abmNr";
import { ANFRAGE_BEAUFTRAGT, ANFRAGE_EINGEGANGEN } from "./steps";
import { planProjectUpdate } from "./projectEdit";
import { cleanMasterName, followupForMissingInfo, followupKey, infoStateOfNew, validateNewProject } from "./projectForm";
import { actorOptions, filterActivities } from "./activityLog";
import { todayIso } from "./format";
import {
  PermissionError,
  type AgentRunSummary,
  type ContractFiling,
  type DraftFileInput,
  type DraftFilePatch,
  type DraftInput,
  type MailboxInput,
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
import { CLASSIC_PARTY_ROLES } from "./types";
import type { Activity, AgentSettings, Baugrundauftrag, BueroDaten, Dataset, DraftFileRecord, Einverstaendnis, InboxAttachment, InboxStatus, Mailbox, MailboxStatus, Abwesenheit, KalenderEintrag, PersonalProtokollEintrag, Planungsprotokoll, Project, ProjectDocument, ProjectDraftRecord, Task } from "./types";
import { namenErgaenzen } from "./weitereBauherren";

const DELAY_MS = 120; // kleine Verzögerung, damit Ladezustände sichtbar und realistisch bleiben

function wait<T>(value: T, ms = DELAY_MS): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

function now(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${todayIso(d)}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

let idCounter = 0;
function newId(prefix: string) {
  idCounter += 1;
  return `${prefix}-n${Date.now().toString(36)}${idCounter}`;
}

/** Verlaufseinträge, die Freiberufler nie sehen (wie Rechnungen und Aufgaben selbst). */
const FREELANCER_HIDDEN_ACTIVITIES: Activity["kind"][] = ["rechnung", "aufgabe"];

/** Was eine Rolle sehen darf (entspricht den RLS-Policies). */
export function visibleFor(db: Dataset, user: SessionUser): Dataset {
  if (user.role === "admin") return { ...db, meId: DEMO_ME.admin };
  if (user.role === "mitarbeiter") {
    // wie RLS: nur die eigenen Abwesenheiten, der eigene Anspruch, im Team nur man selbst
    const me = DEMO_ME.mitarbeiter;
    return {
      ...db,
      meId: me,
      mitarbeiter: db.mitarbeiter.filter((m) => m.id === me),
      abwesenheiten: db.abwesenheiten.filter((a) => a.userId === me),
      urlaubsAnspruch: db.urlaubsAnspruch.filter((a) => a.userId === me),
      arbeitszeitModelle: (db.arbeitszeitModelle ?? []).filter((m) => m.userId === me),
      urlaubFreigaben: (db.urlaubFreigaben ?? []).filter((f) => f.userId === me),
    };
  }
  const projects = db.projects.filter((p) => p.planerId === DEMO_FREELANCER_TEAM_ID);
  const ids = new Set(projects.map((p) => p.id));
  return {
    ...db,
    companies: [],
    salespeople: [],
    projects,
    invoices: [],
    bauherren: [],
    // wie RLS (0013): nur die Rollen aus Liste.docx; Kellerbauer, Ämter, Sachbearbeiter usw. nicht
    parties: db.parties.filter((x) => ids.has(x.projectId) && CLASSIC_PARTY_ROLES.includes(x.role)),
    documents: db.documents.filter((d) => ids.has(d.projectId)),
    tasks: [],
    // wie RLS (0016): Verlauf der zugewiesenen Projekte, ohne Einträge zu Rechnungen und Aufgaben
    activities: db.activities.filter((a) => a.projectId !== null && ids.has(a.projectId) && FREELANCER_HIDDEN_ACTIVITIES.every((k) => k !== a.kind)),
    mailboxes: [],
    inboxItems: [],
    inboxAttachments: [],
    agentRuns: [],
    agentRules: [],
    agentFeedback: [],
    projectDrafts: [],
    meId: null,
    mitarbeiter: [],
    abwesenheiten: [],
    urlaubsAnspruch: [],
    arbeitszeitModelle: [],
    urlaubFreigaben: [],
    buero: null,
    planungsprotokolle: [],
    standortAngaben: [],
    // undefined statt leer: keine Warnung "Einverständniserklärung fehlt" für Freiberufler
    einverstaendnisse: undefined,
    baugrundauftraege: [],
  };
}

export function createDemoRepo(today: string = todayIso(), opts: { delayMs?: number } = {}): Repo {
  let db: Dataset = buildDemoDataset(today);
  let user: SessionUser = { name: "Demo", role: "admin" };
  const delay = opts.delayMs ?? DELAY_MS;
  const done = <T,>(v: T) => wait(v, delay);

  const isStaff = () => user.role === "admin" || user.role === "mitarbeiter";
  const requireStaff = () => {
    if (!isStaff()) throw new PermissionError();
  };
  const project = (id: string): Project => {
    const p = db.projects.find((x) => x.id === id);
    if (!p) throw new Error(`Projekt ${id} nicht gefunden`);
    return p;
  };
  const log = (a: Omit<Activity, "id" | "at" | "actor">) => {
    db.activities.unshift({ id: newId("a"), at: now(), actor: user.name, ...a });
  };
  const stepLabel = (key: string) => [...db.stepDefinitions, ...db.anfrageSteps].find((s) => s.key === key)?.label ?? key;
  /** Wer "ich" ist (Demo: je Rolle eine erfundene Person). Freiberufler haben keinen Zugang zu Urlaub und Krankheit. */
  const requireMe = (): string => {
    const me = DEMO_ME[user.role];
    if (!me) throw new PermissionError();
    return me;
  };
  /** Personalprotokoll wie Migration 0034 (nur im Speicher dieser Sitzung) */
  const personalLog: PersonalProtokollEintrag[] = [];
  const logPersonal = (userId: string, bereich: PersonalProtokollEintrag["bereich"], ref: string | null, alt: object | null, neu: object) => {
    personalLog.unshift({ id: newId("pp"), at: now(), actor: user.name, userId, bereich, aktion: alt ? "geaendert" : "angelegt", ref, alt: alt ? { ...alt } : null, neu: { ...neu } });
  };
  const meinName = (me: string) => db.mitarbeiter.find((m) => m.id === me)?.name ?? user.name;
  /** Tage nach dem Arbeitszeitmodell (wie die Datenbank); 0 bei Krankmeldungen */
  const tageVon = (a: Pick<Abwesenheit, "userId" | "art" | "von" | "bis" | "halberTag">) =>
    istAntrag(a) && a.bis ? urlaubstage(a.userId, a.von, a.bis, db.arbeitszeitModelle ?? [], { halberTag: a.halberTag }) : null;
  const absence = (id: string): Abwesenheit => {
    const row = db.abwesenheiten.find((a) => a.id === id);
    // wie RLS: fremde Zeilen gibt es für Mitarbeiter nicht
    if (!row || (user.role !== "admin" && row.userId !== DEMO_ME[user.role])) throw new Error("Eintrag nicht gefunden");
    return row;
  };
  /** Dateien offener Entwürfe (im Demo-Modus nur im Speicher des Browsers) */
  const draftBlobs = new Map<string, Blob>();
  /** Erzeugte Planungsprotokolle (PDF) je Fassung: nur in dieser Sitzung, wie alles im Demo-Modus */
  const protokollBlobs = new Map<string, Blob>();
  const erklaerungBlobs = new Map<string, Blob>();
  const baugrundBlobs = new Map<string, Blob>();

  /** Legt eine Kopie ab (Metadaten). Bei Namenskonflikt Zähler anhängen, nie überschreiben. */
  function storeDocument(input: {
    projectId: string;
    folderPath: string;
    file: { name: string; size: number; type: string };
    source: ProjectDocument["source"];
    sourceItemId: string | null;
    receivedOn: string;
    docType?: ProjectDocument["docType"];
    meta?: ProjectDocument["meta"];
  }): ProjectDocument {
    if (input.folderPath.includes("{datum}")) throw new Error("Für diesen Ordner fehlt das Datum");
    if (!isAllowedFolder(input.folderPath, db.folderTemplates)) throw new Error("Ordner gehört nicht zur Vorlage");
    const check = checkFile(input.file.name, input.file.size);
    if (!check.ok) throw new Error(check.reason);
    const base = `${input.projectId}/${input.folderPath}/${input.receivedOn}_${input.file.name}`;
    let storagePath = base;
    for (let n = 2; db.documents.some((d) => d.storagePath === storagePath); n++) {
      storagePath = base.replace(/(\.[^./]+)?$/, (ext) => ` (${n})${ext}`);
    }
    const doc: ProjectDocument = {
      id: newId("d"),
      projectId: input.projectId,
      name: input.file.name,
      folderPath: input.folderPath,
      storagePath,
      mime: input.file.type || null,
      sizeBytes: input.file.size,
      source: input.source,
      sourceItemId: input.sourceItemId,
      receivedOn: input.receivedOn,
      uploadedBy: input.source === "upload" ? user.name : null,
      createdAt: now(),
      docType: input.docType ?? null,
      meta: input.meta ? cleanMeta(input.meta) : {},
    };
    db.documents.push(doc);
    return doc;
  }

  // Simulierte Postfächer: Warteschlange erfundener Mails, je "Jetzt prüfen" eine Lieferung
  let mailQueue: QueuedMail[] | null = null;
  let batch = 0;
  const delivered = new Set<string>();

  function agentContext(): ClassifyContext {
    return {
      projects: db.projects,
      companies: db.companies,
      salespeople: db.salespeople,
      bauherren: db.bauherren,
      parties: db.parties,
      folderTemplates: db.folderTemplates,
      rules: db.agentRules,
      settings: db.agentSettings,
      knownMessageIds: new Set(db.inboxItems.map((i) => i.messageId)),
    };
  }

  function itemStatus(itemId: string): InboxStatus {
    const atts = db.inboxAttachments.filter((a) => a.itemId === itemId);
    if (atts.some((a) => a.status === "pruefen")) return "pruefen";
    if (atts.some((a) => a.status === "fehler")) return "fehler";
    if (atts.some((a) => a.status === "abgelegt")) return "abgelegt";
    return "ignoriert";
  }

  function attachment(id: string): InboxAttachment {
    const a = db.inboxAttachments.find((x) => x.id === id);
    if (!a) throw new Error("Anhang nicht gefunden");
    return a;
  }

  /**
   * Aufgabe "Fehlende Angaben nachfragen" abgleichen (wie sync_followup_task in Migration 0008): eine je Projekt.
   * Fehlt nichts mehr, wird die offene Aufgabe erledigt; sonst umbenannt oder, wenn es noch keine gab, angelegt.
   * Eine erledigte Aufgabe bleibt erledigt.
   */
  function syncFollowup(projectId: string, followup: { title: string; dueOn: string } | null) {
    const key = followupKey(projectId);
    const existing = db.tasks.find((t) => t.sourceKey === key);
    if (!followup) {
      if (existing?.status === "offen") Object.assign(existing, { status: "erledigt", doneAt: now() });
      return;
    }
    if (existing) {
      if (existing.status === "offen") existing.title = followup.title;
      return;
    }
    // "manuell", nicht "warnung": sonst würde der Abgleich mit den Warnungen die Aufgabe sofort schließen
    db.tasks.push({ id: newId("task"), projectId, title: followup.title, dueOn: followup.dueOn, assigneeId: project(projectId).architectId, status: "offen", source: "manuell", sourceKey: key, createdAt: now(), doneAt: null });
  }

  return {
    mode: "demo",

    async resetDemo() {
      db = buildDemoDataset(today);
      mailQueue = null;
      batch = 0;
      delivered.clear();
      draftBlobs.clear();
      protokollBlobs.clear();
      erklaerungBlobs.clear();
      baugrundBlobs.clear();
      return done(undefined);
    },

    async load(u) {
      user = u;
      return done(structuredClone(visibleFor(db, u)));
    },

    async setStepDate(projectId, stepKey, date) {
      requireStaff();
      if (![...db.stepDefinitions, ...db.anfrageSteps].some((s) => s.key === stepKey)) throw new Error(`Unbekannter Schritt ${stepKey}`);
      const p = project(projectId);
      if (date) p.steps[stepKey] = date;
      else delete p.steps[stepKey];
      log({ projectId, kind: "schritt", text: date ? `${stepLabel(stepKey)} erledigt` : `${stepLabel(stepKey)} zurückgesetzt` });
      return done(undefined);
    },

    async createProject(input: NewProject) {
      requireStaff();
      // Dieselben Regeln wie im Formular (in der Datenbank zusätzlich per Constraint)
      const errors = validateNewProject(input, db.projects);
      const first = Object.values(errors)[0];
      if (first) throw new Error(first);
      const p: Project = {
        id: newId("p"),
        abmNr: input.kind === "bauvoranfrage" ? "Bauvoranfrage" : input.abmNr?.trim() || null,
        hausbauNr: input.hausbauNr?.trim() || null,
        kind: input.kind,
        status: input.status ?? "aktiv",
        anfrageText: input.anfrageText?.trim() || null,
        bauherrOffen: input.status === "anfrage" && Boolean(input.bauherrOffen),
        companyId: input.companyId,
        salespersonId: input.salespersonId,
        bauherrLabel: input.bauherrLabel.trim(),
        location: input.location?.trim() || null,
        bundesland: input.bundesland?.trim() || null,
        architectId: input.architectId,
        planerId: input.planerId,
        baubetreuung: null,
        baubegleitung: input.baubegleitung ?? true,
        intakeMonth: input.intakeMonth,
        notes: null,
        flurstueck: input.flurstueck?.trim() || null,
        gemarkung: input.gemarkung?.trim() || null,
        flur: input.flur?.trim() || null,
        // wie der Trigger in der Datenbank (0027)
        steps: input.status === "anfrage" ? { [ANFRAGE_EINGEGANGEN]: todayIso() } : {},
      };
      db.projects.unshift(p);
      const vermesser = input.vermesser?.trim();
      if (vermesser) db.parties.push({ projectId: p.id, role: "vermesser", name: vermesser, contact: null });
      const b = input.bauherr ? namenErgaenzen(input.bauherr) : input.bauherr;
      const val = (v: string | null | undefined) => v?.trim() || null;
      const extra = b ? ([b.vorname, b.nachname, b.vorname2, b.nachname2, b.vorname3, b.nachname3, b.vorname4, b.nachname4, b.address2, b.name3, b.phone3, b.email3, b.name4, b.phone4, b.email4, b.street, b.postalCode, b.city, b.mobile, b.siteStreet, b.sitePostalCode, b.siteCity, b.siteDistrict, b.siteState] as (string | null | undefined)[]) : [];
      if (b && (val(b.phone) || val(b.email) || val(b.address) || val(b.buildingAddress) || val(b.name) || val(b.name2) || val(b.phone2) || val(b.email2) || extra.some(val))) {
        db.bauherren.push({
          projectId: p.id,
          name: val(b.name) ?? (p.bauherrOffen ? "Bauherr noch offen" : p.bauherrLabel),
          vorname: val(b.vorname),
          nachname: val(b.nachname),
          address: val(b.address),
          phone: val(b.phone),
          email: val(b.email),
          buildingAddress: val(b.buildingAddress),
          name2: val(b.name2),
          vorname2: val(b.vorname2),
          nachname2: val(b.nachname2),
          phone2: val(b.phone2),
          email2: val(b.email2),
          address2: val(b.address2),
          name3: val(b.name3),
          vorname3: val(b.vorname3),
          nachname3: val(b.nachname3),
          phone3: val(b.phone3),
          email3: val(b.email3),
          name4: val(b.name4),
          vorname4: val(b.vorname4),
          nachname4: val(b.nachname4),
          phone4: val(b.phone4),
          email4: val(b.email4),
          street: val(b.street),
          postalCode: val(b.postalCode),
          city: val(b.city),
          mobile: val(b.mobile),
          siteStreet: val(b.siteStreet),
          sitePostalCode: val(b.sitePostalCode),
          siteCity: val(b.siteCity),
          siteDistrict: val(b.siteDistrict),
          siteState: val(b.siteState),
        });
      }
      log({ projectId: p.id, kind: "projekt", text: p.status === "anfrage" ? "Anfrage angelegt" : "Projekt angelegt" });
      if (input.createFolders) log({ projectId: p.id, kind: "projekt", text: `Projektordner aus der Vorlage angelegt (${db.folderTemplates.length} Ordner)` });
      // Fehlende Angaben: eine Aufgabe zum Nachfragen (ohne eigenen Protokolleintrag)
      syncFollowup(p.id, followupForMissingInfo(infoStateOfNew(input), todayIso()));
      return done(structuredClone(p));
    },

    async updateProject(projectId, patch: ProjectPatch) {
      requireStaff();
      const p = project(projectId);
      const plan = planProjectUpdate(db, projectId, patch, todayIso());
      const first = Object.values(plan.errors)[0];
      if (first) throw new Error(first);
      // wie der Trigger in der Datenbank (0026): neuer Projektname = Bauherr eingetragen
      const renamed = plan.project.bauherrLabel !== undefined && plan.project.bauherrLabel !== p.bauherrLabel;
      Object.assign(p, plan.project);
      if (renamed) p.bauherrOffen = false;
      if (plan.baubegleitung !== undefined) p.baubegleitung = plan.baubegleitung;
      if (plan.bauherr) {
        const row = { projectId, ...plan.bauherr, name: plan.bauherr.name ?? (p.bauherrOffen ? "Bauherr noch offen" : p.bauherrLabel) };
        const cur = db.bauherren.find((b) => b.projectId === projectId);
        if (cur) Object.assign(cur, row);
        else db.bauherren.push(row);
      }
      for (const [role, value] of Object.entries(plan.parties) as [keyof typeof plan.parties, (typeof plan.parties)[keyof typeof plan.parties]][]) {
        db.parties = db.parties.filter((x) => !(x.projectId === projectId && x.role === role));
        if (value) db.parties.push({ projectId, role, ...value });
      }
      if (plan.activity) log({ projectId, kind: "projekt", text: plan.activity });
      syncFollowup(projectId, plan.followup);
      return done(undefined);
    },

    async createCompany(name, numberPrefix = null) {
      requireStaff();
      // Nummernkreis nur durch Admins (wie die Zeilenregel companies_prefix_insert_admin)
      if (numberPrefix && user.role !== "admin") throw new PermissionError();
      const c = cleanMasterName(name, db.companies.map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const p = cleanPrefix(numberPrefix ?? "", null, db.companies);
      if (!p.ok) throw new Error(p.reason);
      const row = { id: newId("c"), name: c.name, numberPrefix: p.prefix };
      db.companies.push(row);
      return done(structuredClone(row));
    },

    async setCompanyPrefix(companyId, numberPrefix) {
      if (user.role !== "admin") throw new PermissionError();
      const row = db.companies.find((x) => x.id === companyId);
      if (!row) throw new Error("Hausbaufirma nicht gefunden");
      const p = cleanPrefix(numberPrefix ?? "", companyId, db.companies);
      if (!p.ok) throw new Error(p.reason);
      row.numberPrefix = p.prefix;
      return done(undefined);
    },

    async setCompanyKuerzel(companyId, kuerzel) {
      if (user.role !== "admin") throw new PermissionError();
      const row = db.companies.find((x) => x.id === companyId);
      if (!row) throw new Error("Hausbaufirma nicht gefunden");
      const k = cleanKuerzel(kuerzel ?? "", companyId, db.companies);
      if (!k.ok) throw new Error(k.reason);
      row.kuerzel = k.kuerzel;
      return done(undefined);
    },

    async createSalesperson(companyId, name) {
      requireStaff();
      if (!db.companies.some((x) => x.id === companyId)) throw new Error("Hausbaufirma nicht gefunden");
      const c = cleanMasterName(name, db.salespeople.filter((s) => s.companyId === companyId).map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const row = { id: newId("s"), companyId, name: c.name, email: null };
      db.salespeople.push(row);
      return done(structuredClone(row));
    },

    async createTeamMember(name, role) {
      requireStaff();
      const c = cleanMasterName(name, db.team.filter((t) => t.role === role).map((x) => x.name));
      if (!c.ok) throw new Error(c.reason);
      const row = { id: newId("t"), code: null, name: c.name, role };
      db.team.push(row);
      return done(structuredClone(row));
    },

    async setProjectStatus(projectId, status) {
      requireStaff();
      const p = project(projectId);
      if (p.status === status) return done(undefined);
      // wie der Constraint in der Datenbank (0026)
      if (p.bauherrOffen && status !== "anfrage" && status !== "storno") throw new Error("Erst den Bauherrn eintragen (Übersicht, Kontakt Bauherr), dann als Projekt annehmen.");
      // wie der Trigger in der Datenbank (0027): annehmen setzt "Beauftragt", zurück zur Anfrage nimmt es heraus
      if (p.status === "anfrage" && status === "aktiv" && !p.steps[ANFRAGE_BEAUFTRAGT]) p.steps = { ...p.steps, [ANFRAGE_BEAUFTRAGT]: todayIso() };
      if (status === "anfrage") {
        const { [ANFRAGE_BEAUFTRAGT]: _weg, ...rest } = p.steps;
        p.steps = rest;
      }
      const text = { anfrage: "Zurück zu den Anfragen", aktiv: p.status === "anfrage" ? "Anfrage als Projekt angenommen" : "Projekt wieder aktiv", abgeschlossen: "Projekt abgeschlossen", storno: "Projekt storniert" }[status];
      p.status = status;
      log({ projectId, kind: "projekt", text });
      return done(undefined);
    },

    async deleteProject(projectId) {
      // wie die Funktion in der Datenbank: nur Admin, Berechtigung vor allem anderen
      if (user.role !== "admin") throw new PermissionError();
      const p = project(projectId);
      const keep = <T extends { projectId: string | null }>(rows: T[]) => rows.filter((r) => r.projectId !== p.id);
      db.projects = db.projects.filter((x) => x.id !== p.id);
      db.invoices = keep(db.invoices);
      db.documents = keep(db.documents);
      db.tasks = keep(db.tasks);
      db.activities = keep(db.activities);
      db.parties = keep(db.parties);
      db.agentRules = keep(db.agentRules);
      for (const x of db.planungsprotokolle.filter((x) => x.projectId === p.id)) protokollBlobs.delete(x.id);
      db.planungsprotokolle = keep(db.planungsprotokolle);
      for (const x of (db.einverstaendnisse ?? []).filter((x) => x.projectId === p.id)) erklaerungBlobs.delete(x.id);
      db.einverstaendnisse = keep(db.einverstaendnisse ?? []);
      for (const x of (db.baugrundauftraege ?? []).filter((x) => x.projectId === p.id)) baugrundBlobs.delete(x.id);
      db.baugrundauftraege = keep(db.baugrundauftraege ?? []);
      db.standortAngaben = keep(db.standortAngaben);
      // im Demo-Modus hängt der Kontakt am Projekt: er geht mit
      db.bauherren = keep(db.bauherren);
      for (const d of db.projectDrafts.filter((x) => x.projectId === p.id)) draftBlobs.delete(d.id);
      db.projectDrafts = keep(db.projectDrafts);
      // Posteingang und Lernbeispiele bleiben, nur der Verweis auf das Projekt entfällt
      for (const row of [...db.inboxItems, ...db.inboxAttachments, ...db.agentFeedback]) if (row.projectId === p.id) row.projectId = null;
      for (const a of db.inboxAttachments) if (a.documentId && !db.documents.some((d) => d.id === a.documentId)) a.documentId = null;
      return done({ filesLeft: 0 });
    },

    async markInvoiceSent(invoiceId, sentOn) {
      requireStaff();
      const inv = db.invoices.find((i) => i.id === invoiceId);
      if (!inv) throw new Error("Rechnung nicht gefunden");
      if (inv.status === "versendet" || inv.status === "bezahlt") return done(undefined);
      inv.status = "versendet";
      inv.sentOn = sentOn;
      log({ projectId: inv.projectId, kind: "rechnung", text: `Rechnung versendet: ${inv.label}` });
      return done(undefined);
    },

    async uploadDocument({ projectId, folderPath, file, docType, meta }: UploadInput) {
      // Wie RLS: Mitarbeiter überall, Freiberufler nur in zugewiesenen Projekten
      const p = project(projectId);
      if (!isStaff() && p.planerId !== DEMO_FREELANCER_TEAM_ID) throw new PermissionError();
      const doc = storeDocument({ projectId, folderPath, file, source: "upload", sourceItemId: null, receivedOn: todayIso(), docType, meta });
      log({ projectId, kind: "datei", text: `${file.name} abgelegt` });
      return done(structuredClone(doc));
    },

    // ------------------------------------------------------------- Urlaub und Krankheit (Regeln wie Migrationen 0012 und 0034)

    async requestUrlaub({ von, bis, notiz, art = "urlaub", halberTag = false, stunden = null }) {
      const me = requireMe();
      const check = pruefeUrlaub({ userId: me, von, bis, halberTag, art }, db.abwesenheiten, db.urlaubsAnspruch, today, db.arbeitszeitModelle);
      if (check.fehler.length) throw new Error(check.fehler[0]);
      if (stunden != null && (art !== "ueberstunden" || !(stunden > 0 && stunden <= 999))) throw new Error("Stunden nur beim Überstundenabbau, mehr als 0.");
      const row: Abwesenheit = { id: newId("abw"), userId: me, art, von, bis, werktage: check.werktage, status: "offen", notiz: notiz?.trim() || null, entscheidungVon: null, entscheidungAm: null, ablehnGrund: null, createdAt: now(), halberTag, stunden: art === "ueberstunden" ? stunden : null };
      db.abwesenheiten.push(row);
      logPersonal(me, "abwesenheit", row.id, null, row);
      return done(structuredClone(row));
    },

    async withdrawUrlaub(id) {
      const me = requireMe();
      const row = absence(id);
      if (row.userId !== me) throw new Error("Nur die Person selbst kann ihren Antrag zurückziehen.");
      if (!istAntrag(row) || row.status !== "offen") throw new Error("Der Antrag ist nicht mehr offen.");
      row.status = "zurueckgezogen";
      logPersonal(row.userId, "abwesenheit", row.id, { status: "offen" }, { status: row.status });
      return done(undefined);
    },

    async reportKrank({ von, bis }) {
      const me = requireMe();
      const fehler = pruefeKrank({ userId: me, von, bis }, db.abwesenheiten, today);
      if (fehler.length) throw new Error(fehler[0]);
      // sofort wirksam, nie mit Notiz
      const row: Abwesenheit = { id: newId("abw"), userId: me, art: "krank", von, bis, werktage: null, status: "genehmigt", notiz: null, entscheidungVon: null, entscheidungAm: null, ablehnGrund: null, createdAt: now(), gemeldetAm: null };
      db.abwesenheiten.push(row);
      logPersonal(me, "abwesenheit", row.id, null, row);
      return done(structuredClone(row));
    },

    async setKrankBis(id, bis) {
      const me = requireMe();
      const row = absence(id);
      if (row.art !== "krank") throw new Error("Das ist keine Krankmeldung.");
      if (row.status === "storniert") throw new Error("Ein stornierter Eintrag lässt sich nicht mehr ändern.");
      if (row.userId !== me && user.role !== "admin") throw new PermissionError();
      const fehler = pruefeKrank({ userId: row.userId, von: row.von, bis }, db.abwesenheiten, today, row.id);
      if (fehler.length) throw new Error(fehler[0]);
      logPersonal(row.userId, "abwesenheit", row.id, { bis: row.bis }, { bis });
      row.bis = bis;
      return done(undefined);
    },

    async decideUrlaub(id, status, grund) {
      const me = requireMe();
      const row = absence(id);
      if (user.role !== "admin") throw new PermissionError();
      if (!istAntrag(row) || row.status !== "offen") throw new Error("Der Antrag ist nicht mehr offen.");
      // Vier-Augen-Prinzip: nie der eigene Antrag
      if (!darfEntscheiden({ id: me, role: user.role }, row)) throw new Error("Den eigenen Antrag kann nur ein anderer Admin entscheiden.");
      Object.assign(row, { status, entscheidungVon: meinName(me), entscheidungAm: now(), ablehnGrund: status === "abgelehnt" ? grund?.trim() || null : null });
      logPersonal(row.userId, "abwesenheit", row.id, { status: "offen" }, { status });
      return done(undefined);
    },

    async nachtragen({ userId, art, von, bis, halberTag = false, stunden = null, notiz = null, gemeldetAm = null }) {
      const me = requireMe();
      if (!darfNachtragen({ id: me, role: user.role }, userId)) throw user.role === "admin" ? new Error("Für sich selbst bitte normal beantragen; nachtragen kann nur ein anderer Admin.") : new PermissionError();
      if (!db.mitarbeiter.some((m) => m.id === userId)) throw new Error("Person nicht gefunden");
      const krank = art === "krank";
      if (krank) {
        const fehler = pruefeKrank({ userId, von, bis }, db.abwesenheiten, today);
        if (fehler.length) throw new Error(fehler[0]);
      } else {
        const check = pruefeUrlaub({ userId, von, bis: bis ?? "", halberTag, art }, db.abwesenheiten, db.urlaubsAnspruch, today, db.arbeitszeitModelle);
        if (check.fehler.length) throw new Error(check.fehler[0]);
      }
      const row: Abwesenheit = {
        id: newId("abw"),
        userId,
        art,
        von,
        bis,
        werktage: null,
        status: "genehmigt",
        notiz: krank ? null : notiz?.trim() || null,
        entscheidungVon: krank ? null : meinName(me),
        entscheidungAm: krank ? null : now(),
        ablehnGrund: null,
        createdAt: now(),
        halberTag: !krank && halberTag,
        stunden: art === "ueberstunden" ? stunden : null,
        gemeldetAm: krank ? gemeldetAm : null,
        gemeldetVon: krank && gemeldetAm ? meinName(me) : null,
        erfasstVon: meinName(me),
      };
      row.werktage = tageVon(row);
      db.abwesenheiten.push(row);
      logPersonal(userId, "abwesenheit", row.id, null, row);
      return done(structuredClone(row));
    },

    async stornieren(id, grund) {
      const me = requireMe();
      if (user.role !== "admin") throw new PermissionError();
      const row = absence(id);
      if (row.userId === me) throw new Error("Eigene Einträge storniert ein anderer Admin.");
      if (!darfStornieren({ id: me, role: user.role }, row)) throw new Error("Nur genehmigte Einträge lassen sich stornieren. Offene Anträge bitte ablehnen.");
      Object.assign(row, { status: "storniert", storniertVon: meinName(me), storniertAm: now(), stornoGrund: grund?.trim() || null });
      logPersonal(row.userId, "abwesenheit", row.id, { status: "genehmigt" }, { status: "storniert", storno_grund: row.stornoGrund });
      return done(undefined);
    },

    async setKrankGemeldet(id, gemeldetAm) {
      const me = requireMe();
      if (user.role !== "admin") throw new PermissionError();
      const row = absence(id);
      if (row.art !== "krank") throw new Error("Den Meldestatus gibt es nur bei Krankmeldungen.");
      if (row.status === "storniert") throw new Error("Ein stornierter Eintrag lässt sich nicht mehr ändern.");
      logPersonal(row.userId, "abwesenheit", row.id, { gemeldet_am: row.gemeldetAm ?? null }, { gemeldet_am: gemeldetAm });
      Object.assign(row, { gemeldetAm, gemeldetVon: gemeldetAm ? meinName(me) : null });
      return done(undefined);
    },

    async setUrlaubsAnspruch(userId, jahr, { tage, uebertrag, uebernommenUrlaub, uebernommenKrank, notiz }) {
      requireMe();
      if (user.role !== "admin") throw new PermissionError();
      const zahlen = [tage, uebertrag, uebernommenUrlaub ?? 0, uebernommenKrank ?? 0];
      if (!zahlen.every((z) => z >= 0 && z <= 366)) throw new Error("Bitte Tage zwischen 0 und 366 eintragen.");
      const cur = db.urlaubsAnspruch.find((a) => a.userId === userId && a.jahr === jahr);
      const neu = { tage, uebertrag, ...(uebernommenUrlaub !== undefined && { uebernommenUrlaub }), ...(uebernommenKrank !== undefined && { uebernommenKrank }), ...(notiz !== undefined && { notiz: notiz?.trim() || null }) };
      logPersonal(userId, "anspruch", String(jahr), cur ? { ...cur } : null, neu);
      if (cur) Object.assign(cur, neu);
      else db.urlaubsAnspruch.push({ userId, jahr, uebernommenUrlaub: 0, uebernommenKrank: 0, notiz: null, ...neu });
      return done(undefined);
    },

    async setArbeitszeitModell({ userId, gueltigAb, arbeitstage, wochenstunden, urlaubVertrag, notiz = null }) {
      const me = requireMe();
      if (user.role !== "admin") throw new PermissionError();
      const tage = [...new Set(arbeitstage)].sort((a, b) => a - b);
      if (!tage.length || tage.some((t) => !Number.isInteger(t) || t < 1 || t > 7)) throw new Error("Bitte mindestens einen Arbeitstag wählen.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(gueltigAb)) throw new Error("Bitte ein Gültigkeitsdatum wählen.");
      if (!(urlaubVertrag >= 0 && urlaubVertrag <= 60)) throw new Error("Vertragsurlaub zwischen 0 und 60 Tagen.");
      if (wochenstunden != null && !(wochenstunden > 0 && wochenstunden <= 80)) throw new Error("Wochenstunden zwischen 0 und 80.");
      db.arbeitszeitModelle ??= [];
      const cur = db.arbeitszeitModelle.find((m) => m.userId === userId && m.gueltigAb === gueltigAb);
      const neu = { arbeitstage: tage, wochenstunden, urlaubVertrag, notiz: notiz?.trim() || null, geaendertVon: meinName(me), geaendertAm: now() };
      logPersonal(userId, "arbeitszeit", gueltigAb, cur ? { ...cur } : null, neu);
      if (cur) Object.assign(cur, neu);
      else db.arbeitszeitModelle.push({ userId, gueltigAb, ...neu });
      // wie der Trigger arbeitszeit_neu_rechnen: betroffene Einträge neu rechnen
      for (const a of db.abwesenheiten) if (a.userId === userId && istAntrag(a) && a.bis && a.bis >= gueltigAb) a.werktage = tageVon(a);
      return done(undefined);
    },

    async setUrlaubskonto(userId, aktiv) {
      requireMe();
      if (user.role !== "admin") throw new PermissionError();
      const m = db.mitarbeiter.find((x) => x.id === userId);
      if (!m) throw new Error("Person nicht gefunden");
      const alt = m.urlaubskonto !== false;
      if (alt === aktiv) return done(undefined);
      logPersonal(userId, "konto", null, { urlaubskonto: alt }, { urlaubskonto: aktiv });
      m.urlaubskonto = aktiv;
      return done(undefined);
    },

    async bestaetigeJahr(jahr, stand) {
      const me = requireMe();
      db.urlaubFreigaben ??= [];
      const row = { id: newId("uf"), userId: me, jahr, stand: { ...stand }, bestaetigtAm: now() };
      db.urlaubFreigaben.push(row);
      logPersonal(me, "freigabe", row.id, null, row);
      return done(undefined);
    },

    async personalProtokoll(userId) {
      requireMe();
      if (user.role !== "admin") throw new PermissionError();
      return done(structuredClone(personalLog.filter((e) => !userId || e.userId === userId)));
    },

    async kalenderAbwesenheiten(von, bis) {
      requireMe();
      const admin = user.role === "admin";
      const rows: KalenderEintrag[] = db.abwesenheiten
        .filter((a) => a.status === "genehmigt" && a.von <= bis && endeVon(a, today) >= von)
        // andere sehen nur "abwesend": kein Grund, und eine offene Krankmeldung endet in der Anzeige heute
        .map((a) => ({ userId: a.userId, name: db.mitarbeiter.find((m) => m.id === a.userId)?.name ?? "Unbekannt", von: a.von, bis: endeVon(a, today), art: admin ? a.art : null }))
        .sort((x, y) => x.von.localeCompare(y.von) || x.name.localeCompare(y.name, "de"));
      return done(rows);
    },

    // ------------------------------------------------------------- Neues Projekt aus einem Vertrag

    async saveProjectDraft(input: DraftInput) {
      requireStaff();
      if (input.id) {
        const cur = db.projectDrafts.find((d) => d.id === input.id && d.status === "offen");
        if (!cur) throw new Error("Der Entwurf ist nicht mehr offen.");
        Object.assign(cur, { draft: structuredClone(input.draft), form: structuredClone(input.form), docType: input.docType, updatedAt: now() });
        return done(structuredClone(cur));
      }
      const check = checkContractFile(input.file);
      if (!check.ok) throw new Error(check.reason);
      const id = newId("e");
      const rec: ProjectDraftRecord = {
        id,
        status: "offen",
        draft: structuredClone(input.draft),
        form: structuredClone(input.form),
        docType: input.docType,
        files: [],
        file: { ...input.file },
        storagePath: `drafts/${id}/${input.file.name}`,
        projectId: null,
        createdBy: user.name,
        createdAt: now(),
        updatedAt: now(),
      };
      db.projectDrafts.unshift(rec);
      if (input.blob) draftBlobs.set(id, input.blob);
      return done(structuredClone(rec));
    },

    async discardProjectDraft(id) {
      requireStaff();
      const cur = db.projectDrafts.find((d) => d.id === id);
      if (!cur) throw new Error("Entwurf nicht gefunden");
      Object.assign(cur, { status: "verworfen", storagePath: null, updatedAt: now() });
      draftBlobs.delete(id);
      for (const f of cur.files) draftBlobs.delete(f.id);
      return done(undefined);
    },

    async addDraftFile(input: DraftFileInput) {
      requireStaff();
      const check = checkContractFile(input.file);
      if (!check.ok) throw new Error(check.reason);
      let rec = input.draftId ? db.projectDrafts.find((d) => d.id === input.draftId && d.status === "offen") : undefined;
      if (input.draftId && !rec) throw new Error("Der Entwurf ist nicht mehr offen.");
      if (!rec) {
        const id = newId("e");
        rec = {
          id,
          status: "offen",
          draft: emptyDraft(input.file, "mock", []),
          form: structuredClone(input.form ?? { project: {} as DraftInput["form"]["project"], meta: {}, edited: [] }),
          docType: input.docType ?? "sonstiges",
          files: [],
          file: { ...input.file },
          storagePath: null,
          projectId: null,
          createdBy: user.name,
          createdAt: now(),
          updatedAt: now(),
        };
        db.projectDrafts.unshift(rec);
      }
      const fileId = newId("ef");
      const row: DraftFileRecord = {
        id: fileId,
        draftId: rec.id,
        sort: rec.files.length,
        file: { ...input.file },
        docType: input.docType ?? "sonstiges",
        status: "offen",
        error: null,
        draft: null,
        meta: {},
        storagePath: `drafts/${rec.id}/${fileId}-${input.file.name}`,
        documentId: null,
      };
      rec.files.push(row);
      draftBlobs.set(fileId, input.blob);
      return done({ draft: structuredClone(rec), file: structuredClone(row) });
    },

    async updateDraftFile(id: string, patch: DraftFilePatch) {
      requireStaff();
      const row = db.projectDrafts.flatMap((d) => (d.status === "offen" ? d.files : [])).find((f) => f.id === id);
      if (!row) throw new Error("Die Datei gehört zu keinem offenen Entwurf.");
      Object.assign(row, structuredClone(patch));
      return done(structuredClone(row));
    },

    async removeDraftFile(id: string) {
      requireStaff();
      const row = db.projectDrafts.flatMap((d) => (d.status === "offen" ? d.files : [])).find((f) => f.id === id);
      if (!row) throw new Error("Die Datei gehört zu keinem offenen Entwurf.");
      // wie beim Laden aus der Datenbank: entfernte Dateien gehören nicht mehr zum Entwurf
      for (const d of db.projectDrafts) d.files = d.files.filter((f) => f.id !== id);
      draftBlobs.delete(id);
      return done(undefined);
    },

    async draftFileBlob(id: string) {
      requireStaff();
      return done(draftBlobs.get(id) ?? null);
    },

    async completeProjectDraft(draftId: string, projectId: string) {
      requireStaff();
      const cur = db.projectDrafts.find((d) => d.id === draftId && d.status === "offen");
      if (!cur) throw new Error("Der Entwurf ist nicht mehr offen.");
      Object.assign(cur, { status: "uebernommen", projectId, storagePath: null, updatedAt: now() });
      return done(undefined);
    },

    async extractionCosts() {
      if (user.role !== "admin") throw new PermissionError();
      // Im Demo-Modus liest der Browser selbst (kein KI-Dienst): es fallen keine Kosten an
      return done({ monate: [], projekte: [], ohneProjekt: null });
    },

    async draftFile(id) {
      requireStaff();
      return done(draftBlobs.get(id) ?? null);
    },

    async fileContract({ projectId, docType, meta, file, draftId, draftFileId }: ContractFiling) {
      requireStaff();
      project(projectId);
      const check = checkContractFile(file);
      if (!check.ok) throw new Error(check.reason);
      const doc = storeDocument({ projectId, folderPath: contractFolder(docType, db.folderTemplates), file, source: "upload", sourceItemId: null, receivedOn: todayIso(), docType, meta });
      log({ projectId, kind: "datei", text: `${file.name} abgelegt` });
      const draft = draftId ? db.projectDrafts.find((d) => d.id === draftId) : null;
      if (draft) {
        Object.assign(draft, { status: "uebernommen", projectId, storagePath: null, updatedAt: now() });
        draftBlobs.delete(draft.id);
      }
      const row = draftFileId ? db.projectDrafts.flatMap((d) => d.files).find((f) => f.id === draftFileId) : null;
      if (row) {
        Object.assign(row, { status: "abgelegt", storagePath: null, documentId: doc.id });
        draftBlobs.delete(row.id);
      }
      return done(structuredClone(doc));
    },

    async listDocuments(filter: DocumentFilter) {
      // Sichtbarkeit wie RLS: Freiberufler nur Dokumente zugewiesener Projekte, ohne Maildaten (Posteingang ist Mitarbeitern vorbehalten)
      const visible = visibleFor(db, user);
      const projects = new Map(visible.projects.map((p) => [p.id, p]));
      const atts = new Map(visible.inboxAttachments.map((a) => [a.id, a]));
      const items = new Map(visible.inboxItems.map((i) => [i.id, i]));
      const rows: DocumentRow[] = visible.documents.map((doc) => {
        const p = projects.get(doc.projectId);
        const item = doc.sourceItemId ? items.get(atts.get(doc.sourceItemId)?.itemId ?? "") : undefined;
        const att = doc.sourceItemId ? atts.get(doc.sourceItemId) : undefined;
        return {
          doc,
          project: p ? { id: p.id, abmNr: p.abmNr, bauherrLabel: p.bauherrLabel, location: p.location } : null,
          mail: item ? { subject: item.subject, fromName: item.fromName, fromEmail: item.fromEmail, receivedAt: item.receivedAt, reason: item.reason, confidence: att?.confidence ?? null } : null,
        };
      });
      return done(structuredClone(filterDocuments(rows, filter, todayIso())));
    },

    async projectHistory(projectId, limit) {
      const rows = visibleFor(db, user).activities.filter((a) => a.projectId === projectId);
      return done(structuredClone([...rows].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)));
    },

    async activityLog(filter) {
      // Sichtbarkeit wie projectHistory (RLS 0016); die Seite selbst zeigt das Protokoll nur Admins
      return done(structuredClone(filterActivities(visibleFor(db, user).activities, filter, today)));
    },

    async activityActors() {
      return done(actorOptions(visibleFor(db, user).activities.map((a) => a.actor)));
    },

    async createTask(input: NewTask) {
      requireStaff();
      // Dedupliziert über sourceKey (in der Datenbank: unique)
      if (input.sourceKey) {
        const existing = db.tasks.find((t) => t.sourceKey === input.sourceKey);
        if (existing) return done(structuredClone(existing));
      }
      const t: Task = {
        id: newId("task"),
        projectId: input.projectId,
        title: input.title.trim(),
        dueOn: input.dueOn,
        assigneeId: input.assigneeId,
        status: "offen",
        source: input.source ?? "manuell",
        sourceKey: input.sourceKey ?? null,
        createdAt: now(),
        doneAt: null,
      };
      if (!t.title) throw new Error("Titel fehlt");
      db.tasks.push(t);
      // Automatisch aus Warnungen erzeugte Aufgaben nicht als Aktivität protokollieren (sonst verdrängen sie echte Ereignisse)
      if (t.source !== "warnung") log({ projectId: t.projectId, kind: "aufgabe", text: `Aufgabe angelegt: ${t.title}` });
      return done(structuredClone(t));
    },

    async updateTask(id, patch: TaskPatch) {
      requireStaff();
      const t = db.tasks.find((x) => x.id === id);
      if (!t) throw new Error("Aufgabe nicht gefunden");
      const wasDone = t.status === "erledigt";
      Object.assign(t, patch);
      if (patch.status === "erledigt" && !wasDone) {
        t.doneAt = now();
        log({ projectId: t.projectId, kind: "aufgabe", text: `Aufgabe erledigt: ${t.title}` });
      }
      if (patch.status === "offen") t.doneAt = null;
      return done(structuredClone(t));
    },

    async rekeyAlertTask(id, sourceKey, dueOn) {
      requireStaff();
      const t = db.tasks.find((x) => x.id === id && x.source === "warnung" && x.status === "offen");
      if (!t || db.tasks.some((x) => x.sourceKey === sourceKey)) return done(undefined);
      Object.assign(t, { sourceKey, dueOn });
      return done(undefined);
    },

    async closeAlertTask(id) {
      requireStaff();
      const t = db.tasks.find((x) => x.id === id && x.source === "warnung" && x.status === "offen");
      if (!t) return done(undefined);
      Object.assign(t, { status: "erledigt", doneAt: now() }); // ohne Aktivitätseintrag (siehe Repo.closeAlertTask)
      return done(undefined);
    },

    async setMailboxStatus(id, status: MailboxStatus) {
      requireStaff();
      const m = db.mailboxes.find((x) => x.id === id);
      if (!m) throw new Error("Postfach nicht gefunden");
      m.status = status;
      return done(undefined);
    },

    async saveAgentRule(rule: NewAgentRule) {
      requireStaff();
      if (rule.folderPath && !isAllowedFolder(rule.folderPath, db.folderTemplates)) throw new Error("Ordner gehört nicht zur Vorlage");
      const r = { id: newId("rule"), createdBy: user.name, createdAt: now(), ...rule, match: rule.match.trim().toLowerCase() };
      db.agentRules.push(r);
      return done(structuredClone(r));
    },

    async removeAgentRule(id) {
      requireStaff();
      db.agentRules = db.agentRules.filter((r) => r.id !== id);
      return done(undefined);
    },

    async saveMailbox(input: MailboxInput) {
      requireStaff();
      const address = input.address.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error("Bitte eine gültige Mailadresse eintragen");
      if (!input.label.trim()) throw new Error("Bitte einen Namen eintragen");
      if (db.mailboxes.some((m) => m.address === address && m.id !== input.id)) throw new Error("Dieses Postfach gibt es schon");
      let m: Mailbox | undefined = input.id ? db.mailboxes.find((x) => x.id === input.id) : undefined;
      if (m) Object.assign(m, { label: input.label.trim(), address, provider: input.provider, watchFolder: input.watchFolder.trim() || "Posteingang" });
      else {
        // Neues Postfach startet pausiert: Zugangsdaten werden im Echtbetrieb in Supabase Vault hinterlegt
        m = { id: newId("mb"), label: input.label.trim(), address, provider: input.provider, status: "pausiert", lastCheckedAt: null, watchFolder: input.watchFolder.trim() || "Posteingang" };
        db.mailboxes.push(m);
      }
      return done(structuredClone(m));
    },

    async runAgent() {
      requireStaff();
      mailQueue ??= buildDemoMailQueue(db);
      batch += 1;
      const summary: AgentRunSummary = { fetched: 0, filed: 0, toReview: 0, ignored: 0, errors: 0, duplicates: 0, waitingPaused: 0 };
      const started = now();
      const perMailbox = new Map<string, AgentRunSummary>();
      for (const q of mailQueue) {
        if (q.batch > batch || delivered.has(q.mail.messageId + q.batch)) continue;
        const box = db.mailboxes.find((b) => b.id === q.mail.mailboxId);
        if (!box || box.status !== "verbunden") {
          summary.waitingPaused++;
          continue;
        }
        delivered.add(q.mail.messageId + q.batch);
        const mb = perMailbox.get(box.id) ?? { fetched: 0, filed: 0, toReview: 0, ignored: 0, errors: 0, duplicates: 0, waitingPaused: 0 };
        perMailbox.set(box.id, mb);
        summary.fetched++;
        mb.fetched++;

        const decision = classify(q.mail, agentContext(), demoAi);
        if (decision.skipped) {
          summary.duplicates++;
          mb.duplicates++;
          continue;
        }
        const itemId = newId("in");
        db.inboxItems.push({
          id: itemId,
          mailboxId: box.id,
          messageId: q.mail.messageId,
          receivedAt: q.mail.receivedAt,
          fromName: q.mail.fromName,
          fromEmail: q.mail.fromEmail,
          subject: q.mail.subject,
          bodyExcerpt: q.mail.body.slice(0, 2000),
          status: decision.status,
          projectId: decision.projectId,
          confidence: decision.confidence,
          reason: decision.reason,
          createdAt: now(),
        });
        for (const a of decision.attachments) {
          const att: InboxAttachment = {
            id: newId("att"),
            itemId,
            fileName: a.fileName,
            mime: a.mime,
            sizeBytes: a.sizeBytes,
            storagePath: null,
            projectId: a.projectId,
            folderPath: a.folderPath,
            confidence: a.confidence,
            status: a.status,
            documentId: null,
            corrected: false,
          };
          db.inboxAttachments.push(att);
          if (a.status === "abgelegt" && a.projectId && a.folderPath) {
            const doc = storeDocument({
              projectId: a.projectId,
              folderPath: a.folderPath,
              file: { name: a.fileName, size: a.sizeBytes, type: a.mime },
              source: "agent",
              sourceItemId: att.id,
              receivedOn: q.mail.receivedAt.slice(0, 10),
            });
            att.documentId = doc.id;
            att.storagePath = doc.storagePath;
            db.activities.unshift({ id: newId("a"), projectId: a.projectId, kind: "agent", text: `${a.fileName} abgelegt`, actor: "Agent", at: now() });
          }
        }
        const key = { abgelegt: "filed", pruefen: "toReview", ignoriert: "ignored", fehler: "errors" } as const;
        summary[key[decision.status]]++;
        mb[key[decision.status]]++;
      }
      for (const box of db.mailboxes) {
        if (box.status !== "verbunden") continue;
        box.lastCheckedAt = now();
        const mb = perMailbox.get(box.id);
        db.agentRuns.push({
          id: newId("run"),
          mailboxId: box.id,
          startedAt: started,
          finishedAt: now(),
          fetched: mb?.fetched ?? 0,
          filed: mb?.filed ?? 0,
          toReview: mb?.toReview ?? 0,
          ignored: mb?.ignored ?? 0,
          errors: mb?.errors ?? 0,
          note: mb?.duplicates ? `${mb.duplicates} Dublette(n) übersprungen` : null,
        });
      }
      return wait(summary, delay * 4); // ein Lauf dauert sichtbar etwas länger
    },

    async resolveReview(attachmentId, r: ReviewResolution) {
      requireStaff();
      const att = attachment(attachmentId);
      const item = db.inboxItems.find((i) => i.id === att.itemId)!;
      if (r.action === "ignorieren") {
        att.status = "ignoriert";
        db.agentFeedback.push({ id: newId("fb"), attachmentId, action: "ignoriert", projectId: null, folderPath: null, createdBy: user.name, createdAt: now() });
        if (r.rememberRule === "ignorieren") db.agentRules.push({ id: newId("rule"), kind: "ignorieren", match: item.fromEmail.toLowerCase(), projectId: null, folderPath: null, createdBy: user.name, createdAt: now() });
      } else {
        const projectId = r.action === "aendern" ? r.projectId : att.projectId;
        const folderPath = r.action === "aendern" ? r.folderPath : att.folderPath;
        if (!projectId || !folderPath) throw new Error("Projekt und Ordner wählen");
        if (!db.projects.some((p) => p.id === projectId)) throw new Error("Projekt nicht gefunden");
        if (att.documentId) {
          // Korrektur einer automatischen Ablage: die Kopie wandert in den richtigen Ordner (keine zweite Kopie)
          const doc = db.documents.find((d) => d.id === att.documentId)!;
          if (!isAllowedFolder(folderPath, db.folderTemplates) || folderPath.includes("{datum}")) throw new Error("Ordner gehört nicht zur Vorlage");
          Object.assign(doc, { projectId, folderPath, storagePath: `${projectId}/${folderPath}/${doc.receivedOn}_${doc.name}` });
        } else {
          const doc = storeDocument({ projectId, folderPath, file: { name: att.fileName, size: att.sizeBytes, type: att.mime }, source: "agent", sourceItemId: att.id, receivedOn: item.receivedAt.slice(0, 10) });
          att.documentId = doc.id;
          att.storagePath = doc.storagePath;
        }
        att.status = "abgelegt";
        att.projectId = projectId;
        att.folderPath = folderPath;
        item.projectId = projectId;
        db.agentFeedback.push({ id: newId("fb"), attachmentId, action: r.action === "aendern" ? "geaendert" : "bestaetigt", projectId, folderPath, createdBy: user.name, createdAt: now() });
        db.activities.unshift({ id: newId("a"), projectId, kind: "agent", text: `${att.fileName} nach Prüfung abgelegt`, actor: user.name, at: now() });
        if (r.rememberRule === "absender_projekt") {
          db.agentRules.push({ id: newId("rule"), kind: "absender_projekt", match: item.fromEmail.toLowerCase(), projectId, folderPath: null, createdBy: user.name, createdAt: now() });
        }
        if (r.rememberRule === "absender_ordner") {
          const tpl = templateOf(folderPath, db.folderTemplates)?.path ?? null;
          if (tpl) db.agentRules.push({ id: newId("rule"), kind: "absender_ordner", match: item.fromEmail.toLowerCase(), projectId: null, folderPath: tpl, createdBy: user.name, createdAt: now() });
        }
      }
      item.status = itemStatus(item.id);
      return done(undefined);
    },

    async reportWrongFiling(attachmentId) {
      requireStaff();
      const att = attachment(attachmentId);
      if (att.status !== "abgelegt") throw new Error("Nur abgelegte Anhänge lassen sich als falsch melden");
      att.corrected = true;
      att.status = "pruefen";
      const item = db.inboxItems.find((i) => i.id === att.itemId)!;
      item.status = itemStatus(item.id);
      return done(undefined);
    },

    // ------------------------------------------------------------- Planungsprotokoll (Regeln wie Migration 0013/0014)

    async saveBueroDaten(daten: BueroDaten) {
      // Admin und Mitarbeiter (Migration 0025)
      if (user.role === "freiberufler") throw new PermissionError();
      const c = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim() || null;
      const mail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
      const g = daten.gutachter === undefined ? db.buero?.gutachter : daten.gutachter;
      const gutachter = g ? { name: c(g.name), anschrift: c(g.anschrift), tel: c(g.tel), mobil: c(g.mobil), email: c(g.email) } : null;
      if (gutachter && !gutachter.name && (gutachter.anschrift || gutachter.tel || gutachter.mobil || gutachter.email)) throw new Error("Bitte beim Baugrundgutachter einen Namen eintragen.");
      const next: BueroDaten = { name: c(daten.name), anschrift: c(daten.anschrift), tel: c(daten.tel), mobil: c(daten.mobil), email: c(daten.email), gutachter: gutachter?.name ? gutachter : null };
      if (next.email && !mail.test(next.email)) throw new Error("Bitte eine gültige E-Mail-Adresse eintragen.");
      if (next.gutachter?.email && !mail.test(next.gutachter.email)) throw new Error("Bitte eine gültige E-Mail-Adresse beim Baugrundgutachter eintragen.");
      db.buero = next;
      return done(undefined);
    },

    async vorlageLaden(vorlage) {
      requireStaff();
      // Im Demo-Modus aus dem lokalen Ordner (Firmendokumente, nicht im Repo und nicht im Build)
      const url = `${VORLAGEN_ORDNER}/${encodeURIComponent(VORLAGEN[vorlage].datei)}`;
      const fehlt = new Error(`Vorlage „${VORLAGEN[vorlage].firma}“ nicht gefunden. Im Demo-Modus muss die Datei „${VORLAGEN[vorlage].datei}“ im Ordner ${VORLAGEN_ORDNER}/ liegen.`);
      const res = await fetch(url).catch(() => null);
      if (!res?.ok) throw fehlt;
      const bytes = await res.arrayBuffer();
      // Der Entwicklungsserver liefert für fehlende Dateien die Startseite aus: nur echte PDFs annehmen
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw fehlt;
      return bytes;
    },

    async savePlanungsprotokoll({ projectId, vorlage, variante, fileName, blob }: ProtokollAblage) {
      requireStaff();
      project(projectId);
      const doc = storeDocument({ projectId, folderPath: PROTOKOLL_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, source: "upload", sourceItemId: null, receivedOn: todayIso() });
      const row: Planungsprotokoll = { id: newId("pp"), projectId, vorlage, variante, erstelltVon: user.name, erstelltAm: now(), dokumentId: doc.id };
      db.planungsprotokolle.unshift(row);
      protokollBlobs.set(row.id, blob);
      log({ projectId, kind: "datei", text: `${fileName} abgelegt` });
      return done(structuredClone(row));
    },

    async planungsprotokollDatei(protokoll) {
      requireStaff();
      const blob = protokollBlobs.get(protokoll.id);
      if (!blob) throw new Error("Im Demo-Modus gibt es die Datei nur in der Sitzung, in der sie erzeugt wurde.");
      return blob;
    },

    async deletePlanungsprotokoll(protokollId) {
      requireStaff();
      const row = db.planungsprotokolle.find((x) => x.id === protokollId);
      if (!row) throw new Error("Planungsprotokoll nicht gefunden");
      const doc = db.documents.find((d) => d.id === row.dokumentId);
      db.planungsprotokolle = db.planungsprotokolle.filter((x) => x.id !== protokollId);
      if (doc) {
        db.documents = db.documents.filter((d) => d.id !== doc.id);
        log({ projectId: row.projectId, kind: "datei", text: `${doc.name} entfernt` });
      }
      protokollBlobs.delete(protokollId);
      return done({ fileLeft: false });
    },

    async setBauvorhaben(projectId, bauvorhaben) {
      requireStaff();
      project(projectId).bauvorhaben = bauvorhaben?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
      return done(undefined);
    },

    async saveArchitektAngaben(teamMemberId, a) {
      requireStaff();
      const t = db.team.find((x) => x.id === teamMemberId);
      if (!t) throw new Error("Architekt nicht gefunden");
      const c = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim() || null;
      const email = c(a.email);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Die E-Mail-Adresse ist ungültig.");
      Object.assign(t, { anrede: a.anrede ?? null, titel: c(a.titel), anschrift: c(a.anschrift), tel: c(a.tel), email });
      return done(undefined);
    },

    async saveEinverstaendnis({ projectId, fileName, blob }: EinverstaendnisAblage) {
      requireStaff();
      project(projectId);
      const doc = storeDocument({ projectId, folderPath: EINVERSTAENDNIS_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, source: "upload", sourceItemId: null, receivedOn: todayIso() });
      const row: Einverstaendnis = { id: newId("ev"), projectId, erstelltVon: user.name, erstelltAm: now(), dokumentId: doc.id };
      db.einverstaendnisse = [row, ...(db.einverstaendnisse ?? [])];
      erklaerungBlobs.set(row.id, blob);
      log({ projectId, kind: "datei", text: `${fileName} abgelegt` });
      return done(structuredClone(row));
    },

    async einverstaendnisDatei(e) {
      requireStaff();
      const blob = erklaerungBlobs.get(e.id);
      if (!blob) throw new Error("Im Demo-Modus gibt es die Datei nur in der Sitzung, in der sie erzeugt wurde.");
      return blob;
    },

    async baugrundVorlageLaden(teil) {
      requireStaff();
      // Im Demo-Modus aus dem lokalen Ordner (Firmendokumente, nicht im Repo und nicht im Build)
      const info = BAUGRUND_VORLAGEN[teil];
      const fehlt = new Error(`Vorlage „${info.label}“ nicht gefunden. Im Demo-Modus muss die Datei „${info.datei}“ im Ordner ${BAUGRUND_VORLAGEN_ORDNER}/ liegen.`);
      // encodeURI statt encodeURIComponent: der Entwicklungsserver findet „%2C“ (Komma im Dateinamen) nicht
      const res = await fetch(`${BAUGRUND_VORLAGEN_ORDNER}/${encodeURI(info.datei)}`).catch(() => null);
      if (!res?.ok) throw fehlt;
      const bytes = await res.arrayBuffer();
      // Der Entwicklungsserver liefert für fehlende Dateien die Startseite aus: nur echte PDFs annehmen
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw fehlt;
      return bytes;
    },

    async saveBaugrundauftrag({ projectId, fileName, blob }: BaugrundauftragAblage) {
      requireStaff();
      project(projectId);
      const doc = storeDocument({ projectId, folderPath: BAUGRUND_ORDNER, file: { name: fileName, size: blob.size, type: "application/pdf" }, source: "upload", sourceItemId: null, receivedOn: todayIso() });
      const row: Baugrundauftrag = { id: newId("bg"), projectId, erstelltVon: user.name, erstelltAm: now(), dokumentId: doc.id };
      db.baugrundauftraege = [row, ...(db.baugrundauftraege ?? [])];
      baugrundBlobs.set(row.id, blob);
      log({ projectId, kind: "datei", text: `${fileName} abgelegt` });
      return done(structuredClone(row));
    },

    async baugrundauftragDatei(b) {
      requireStaff();
      const blob = baugrundBlobs.get(b.id);
      if (!blob) throw new Error("Im Demo-Modus gibt es die Datei nur in der Sitzung, in der sie erzeugt wurde.");
      return blob;
    },

    async schornsteinfegerSuchen(anfrage) {
      requireStaff();
      return done(demoSuche(anfrage));
    },

    async schornsteinfegerDetails(bsmId) {
      requireStaff();
      return done(demoDetails(bsmId));
    },

    async versorgerSuchen(anfrage) {
      requireStaff();
      return done(demoVersorger(anfrage));
    },

    async laermKarte() {
      requireStaff();
      // Demo: einfarbige Platzhalter statt echter Karten (1 × 1 Pixel, grau bzw. durchsichtig), kein Dienst wird abgefragt
      const grau = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mO8cOHCfwAHiAMD5nP1mQAAAABJRU5ErkJggg==";
      const leer = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
      return done({ ok: true as const, grundkarte: grau, ebenen: [leer], legende: [], ebenenText: "Demo-Modus: Platzhalter statt Lärmkarte", quelle: "Demo-Modus: erfundener Beispielwert", grundkarteQuelle: "Demo-Modus: keine Grundkarte", abgerufenAm: new Date().toISOString() });
    },

    async standortAnalyse(projectId) {
      requireStaff();
      const p = project(projectId);
      const c = db.bauherren.find((b) => b.projectId === projectId);
      return done(demoStandort({ bundesland: p.bundesland, location: p.location, gemarkung: p.gemarkung, siteStreet: c?.siteStreet, sitePostalCode: c?.sitePostalCode, siteCity: c?.siteCity, siteState: c?.siteState, buildingAddress: c?.buildingAddress }));
    },

    async saveStandortAngaben(projectId, angaben) {
      requireStaff();
      project(projectId);
      db.standortAngaben = [...db.standortAngaben.filter((x) => x.projectId !== projectId), { projectId, angaben: structuredClone(angaben), geaendertAm: now() }];
      done(undefined);
    },

    async saveAgentSettings(settings: AgentSettings) {
      requireStaff();
      if (!(settings.suggestThreshold >= 0 && settings.suggestThreshold < settings.autoFileThreshold && settings.autoFileThreshold <= 1)) {
        throw new Error("Schwellen ungültig: 0 ≤ Vorschlag < Auto-Ablage ≤ 100 %");
      }
      db.agentSettings = { ...settings };
      return done(undefined);
    },
  };
}
