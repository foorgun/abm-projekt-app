// Repo-Interface: einziger Weg der Oberfläche zu den Daten.
// demoRepo (erfundene Daten im Speicher) und supabaseRepo (echte Datenbank) implementieren es gleich.
// Die UI spricht nie direkt mit Supabase.

import type { ActivityLogFilter, ActivityLogResult } from "./activityLog";
import type { DocumentFilter, DocumentListResult } from "./documentFilters";
import type { SessionUser } from "./session";
import type { DraftFormState, ExtractRequest, ExtractResponse, ProjectDraft } from "./extract/types";
import type { DetailAntwort, Fehler as SchornsteinfegerFehler, SuchAnfrage, SuchAntwort } from "./planungsprotokoll/schornsteinfeger";
import type { VersorgerAnfrage, VersorgerAntwort, VersorgerFehler } from "./planungsprotokoll/versorger";
import type { StandortAntwort, StandortFehler } from "./planungsprotokoll/standort";
import type { LaermKarteAntwort } from "./planungsprotokoll/laermNachweis";
import type { StandortWert,
  Abwesenheit,
  FreigabeStand,
  PersonalProtokollEintrag,
  Activity,
  AgentRule,
  AgentSettings,
  BueroDaten,
  Company,
  ContractMeta,
  Dataset,
  Einverstaendnis,
  Baugrundauftrag,
  BaugrundVorlage,
  DocumentType,
  KalenderEintrag,
  Mailbox,
  MailboxStatus,
  PartyRole,
  Planungsprotokoll,
  Project,
  ProjectDocument,
  ProjectDraftRecord,
  DraftFileRecord,
  DraftFileStatus,
  ExtractionCosts,
  ProtokollVariante,
  ProtokollVorlage,
  Salesperson,
  Task,
  TeamMember,
} from "./types";

export interface NewProject {
  bauherrLabel: string;
  abmNr: string | null;
  hausbauNr: string | null;
  kind: Project["kind"];
  companyId: string | null;
  salespersonId: string | null;
  location: string | null;
  /** Bundesland als Kürzel, optional */
  bundesland?: string | null;
  architectId: string | null;
  planerId: string | null;
  /** Erster Tag des Eingangsmonats */
  intakeMonth: string | null;
  /** "anfrage": Anfrage vom Verkäufer statt laufendes Projekt. Nicht genannt gilt als aktiv. */
  status?: "anfrage" | "aktiv";
  /** Nachricht des Verkäufers zur Anfrage */
  anfrageText?: string | null;
  /** Anfrage ohne Bauherr: bauherrLabel ist dann der Bauort bzw. "Anfrage <Firma> <Datum>" (siehe anfrageOhneBauherr) */
  bauherrOffen?: boolean;
  /** Baubegleitung beauftragt? Nicht genannt gilt als ja (ältere Entwürfe). */
  baubegleitung?: boolean;
  /** Name des Vermessers (Firma). Wird als Projektbeteiligter gespeichert. */
  vermesser?: string | null;
  flurstueck?: string | null;
  gemarkung?: string | null;
  flur?: string | null;
  /** Kontaktdaten des Bauherrn (nur Admin und Mitarbeiter). */
  bauherr?: BauherrInput | null;
  /** Projektordner aus der Vorlage anlegen (im Echtbetrieb im Speicher; im Demo-Modus protokolliert) */
  createFolders: boolean;
}

/**
 * Kontaktdaten des Bauherrn. Leere Werte leeren das Feld. Ohne Namen gilt der Nachname des Projekts.
 * Sind Vorname oder Nachname genannt, wird der Name daraus gebildet (namenErgaenzen); nicht genannt = unverändert.
 */
export interface BauherrInput {
  name?: string | null;
  vorname?: string | null;
  nachname?: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  buildingAddress: string | null;
  /** Weitere Bauherren. Nicht genannt (undefined) = unverändert. */
  name2?: string | null;
  vorname2?: string | null;
  nachname2?: string | null;
  phone2?: string | null;
  email2?: string | null;
  /** Eigene Anschrift von Bauherr 2, einzeilig wie `address` (Migration 0033). */
  address2?: string | null;
  name3?: string | null;
  vorname3?: string | null;
  nachname3?: string | null;
  phone3?: string | null;
  email3?: string | null;
  name4?: string | null;
  vorname4?: string | null;
  nachname4?: string | null;
  phone4?: string | null;
  email4?: string | null;
  /** Getrennte Anschrift, Mobil und Bauort (Planungsprotokoll). Nicht genannt (undefined) = unverändert. */
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  mobile?: string | null;
  siteStreet?: string | null;
  sitePostalCode?: string | null;
  siteCity?: string | null;
  siteDistrict?: string | null;
  siteState?: string | null;
}

/** Ein Beteiligter. Außer dem Namen gilt: nicht genannt (undefined) = unverändert, null oder leer = leeren. */
export interface PartyInput {
  name: string;
  contact?: string | null;
  address?: string | null;
  phone?: string | null;
  mobile?: string | null;
  email?: string | null;
  fax?: string | null;
}

/** Erzeugtes Planungsprotokoll ablegen: als Dokument im Projektordner plus Eintrag in der Liste der Fassungen. */
export interface ProtokollAblage {
  projectId: string;
  vorlage: ProtokollVorlage;
  variante: ProtokollVariante;
  fileName: string;
  blob: Blob;
}

/** Erzeugte Einverständniserklärung ablegen: als Dokument im Projektordner plus Eintrag in der Liste der Fassungen. */
export interface EinverstaendnisAblage {
  projectId: string;
  fileName: string;
  blob: Blob;
}

/** Erzeugten Baugrundauftrag (Clayton) ablegen: als Dokument im Projektordner plus Eintrag in der Liste der Fassungen. */
export interface BaugrundauftragAblage {
  projectId: string;
  fileName: string;
  blob: Blob;
}

/** Angaben des Architekten für die Einverständniserklärung (Migration 0028). Leere Werte leeren das Feld. */
export type ArchitektAngaben = Pick<TeamMember, "anrede" | "titel" | "anschrift" | "tel" | "email">;

/** Felder des Projekts, die sich auf der Projektseite bearbeiten lassen (Status und Art gehören nicht dazu). */
export type ProjectFields = Pick<
  Project,
  "bauherrLabel" | "abmNr" | "hausbauNr" | "companyId" | "salespersonId" | "location" | "bundesland" | "architectId" | "planerId" | "intakeMonth" | "baubetreuung" | "anfrageText" | "flurstueck" | "gemarkung" | "flur"
>;

/** Änderung an einem Projekt: nur was genannt ist, ändert sich. */
export interface ProjectPatch {
  project?: Partial<ProjectFields>;
  /** Ja/Nein statt Text, deshalb nicht in den Projektfeldern. */
  baubegleitung?: boolean;
  /** Alle Kontaktfelder auf einmal (die Kachel wird als Ganzes gespeichert). */
  bauherr?: BauherrInput;
  /** Beteiligte je Rolle; null trägt den Beteiligten aus. */
  parties?: Partial<Record<PartyRole, PartyInput | null>>;
}

export interface NewTask {
  title: string;
  projectId: string | null;
  dueOn: string | null;
  assigneeId: string | null;
  source?: Task["source"];
  sourceKey?: string | null;
}

export type TaskPatch = Partial<Pick<Task, "title" | "dueOn" | "assigneeId" | "status">>;

export interface UploadInput {
  projectId: string;
  /** Konkreter Ordnerpfad (Vorlagenpfad oder mit eingesetztem Datum). */
  folderPath: string;
  file: { name: string; size: number; type: string };
  /** Inhalt der Datei. Im Demo-Modus ungenutzt (dort werden nur die Angaben gespeichert). */
  blob?: Blob;
  /** Vertrag: Typ und Metadaten (Vertragsdatum, Vertragspreis, Angebotsnummer, Haustyp). */
  docType?: DocumentType | null;
  meta?: ContractMeta;
}

/** Entwurf speichern: ohne `id` neu anlegen (dann mit Datei), mit `id` den Stand der Prüfmaske aktualisieren. */
export interface DraftInput {
  id?: string;
  draft: ProjectDraft;
  form: DraftFormState;
  docType: DocumentType;
  file: { name: string; size: number; type: string };
  /** Inhalt der Datei, nur beim ersten Speichern nötig. */
  blob?: Blob;
}

/** Eine Datei zu einem Entwurf hinzufügen (legt den Entwurf an, wenn es noch keinen gibt). Datei zuerst speichern, dann auslesen. */
export interface DraftFileInput {
  draftId?: string | null;
  file: { name: string; size: number; type: string };
  blob: Blob;
  docType?: DocumentType;
  /** Stand der Prüfmaske für einen neuen Entwurf */
  form?: DraftFormState;
}

export interface DraftFilePatch {
  docType?: DocumentType;
  status?: DraftFileStatus;
  error?: string | null;
  draft?: ProjectDraft | null;
  meta?: ContractMeta;
}

/** Vertrag aus der Prüfmaske in ein Projekt ablegen und den Entwurf abschließen. */
export interface ContractFiling {
  projectId: string;
  docType: DocumentType;
  meta: ContractMeta;
  file: { name: string; size: number; type: string };
  blob?: Blob;
  /** Entwurf, der damit erledigt ist (wird als übernommen markiert, seine Datei im Entwurfsspeicher entfernt). */
  draftId?: string | null;
  /** Datei eines Entwurfs mit mehreren Dateien: Inhalt kommt aus dem Entwurfsspeicher, die Datei gilt danach als abgelegt. */
  draftFileId?: string | null;
}

export type NewAgentRule = Pick<AgentRule, "kind" | "match" | "projectId" | "folderPath">;

/** Ergebnis eines Agentenlaufs ("Jetzt prüfen") */
export interface AgentRunSummary {
  fetched: number;
  filed: number;
  toReview: number;
  ignored: number;
  errors: number;
  duplicates: number;
  /** Mails in pausierten Postfächern, die liegen bleiben */
  waitingPaused: number;
}

/** Entscheidung eines Menschen in der Prüfliste */
export interface ReviewResolution {
  action: "bestaetigen" | "aendern" | "ignorieren";
  /** bei "aendern": Zielprojekt */
  projectId?: string;
  /** bei "aendern": konkreter Ordnerpfad (Datum eingesetzt) */
  folderPath?: string;
  /** Regel merken: Absender → Projekt / Absender → Ordner / Absender ignorieren */
  rememberRule?: "absender_projekt" | "absender_ordner" | "ignorieren" | null;
}

export type MailboxInput = Pick<Mailbox, "label" | "address" | "provider" | "watchFolder"> & { id?: string };

/** Fehler, den die Datenbank (RLS) bzw. das Demo-Repo bei fehlender Berechtigung meldet. */
export class PermissionError extends Error {
  constructor(message = "Keine Berechtigung für diese Aktion") {
    super(message);
    this.name = "PermissionError";
  }
}

export interface Repo {
  readonly mode: "demo" | "supabase";
  /** Lädt alles, was der Benutzer sehen darf (Filter wie RLS). Merkt sich den Benutzer für Änderungen. */
  load(user: SessionUser): Promise<Dataset>;

  setStepDate(projectId: string, stepKey: string, date: string | null): Promise<void>;
  /** Pflicht ist nur der Bauherr. Fehlen Angaben, entsteht eine Aufgabe "Fehlende Angaben nachfragen". */
  createProject(input: NewProject): Promise<Project>;
  /**
   * Projektdaten bearbeiten (nur Admin und Mitarbeiter), mit Protokolleintrag. Gleicht die Aufgabe
   * "Fehlende Angaben nachfragen" ab: fehlt nichts mehr, wird sie erledigt.
   */
  updateProject(projectId: string, patch: ProjectPatch): Promise<void>;
  /** Stammdaten direkt beim Anlegen eines Projekts ergänzen (nur Admin und Mitarbeiter). Der Name genügt. */
  createCompany(name: string, numberPrefix?: string | null): Promise<Company>;
  /** Nummernkreis einer Hausbaufirma setzen oder leeren (vier Ziffern, eindeutig; nur Admin, Migration 0017). Auch beim Anlegen nur Admin. */
  setCompanyPrefix(companyId: string, numberPrefix: string | null): Promise<void>;
  /** Kürzel für die Anfrage-Nummer (z. B. "SH"), nur Admins (Migration 0027). */
  setCompanyKuerzel(companyId: string, kuerzel: string | null): Promise<void>;
  createSalesperson(companyId: string, name: string): Promise<Salesperson>;
  createTeamMember(name: string, role: TeamMember["role"]): Promise<TeamMember>;
  setProjectStatus(projectId: string, status: Project["status"]): Promise<void>;
  /**
   * Projekt endgültig löschen, mit Schritten, Aufgaben, Rechnungen, Aktivitäten, Dokumenten (auch den Dateien im Speicher),
   * Beteiligten, Zuweisungen und Entwürfen. Der Bauherr-Kontakt geht mit, wenn er an keinem anderen Projekt hängt.
   * Nur Admin. `filesLeft`: Dateien, die sich nicht aus dem Speicher entfernen ließen (die Zeilen sind trotzdem gelöscht).
   */
  deleteProject(projectId: string): Promise<{ filesLeft: number }>;
  markInvoiceSent(invoiceId: string, sentOn: string): Promise<void>;
  uploadDocument(input: UploadInput): Promise<ProjectDocument>;
  /**
   * Alle Dokumente, die der Benutzer sehen darf, mit Filtern (Seite "Dokumente").
   * Liefert je Dokument Projekt und, bei Herkunft Agent, die zugehörige Mail (Betreff, Absender, Begründung).
   */
  listDocuments(filter: DocumentFilter): Promise<DocumentListResult>;
  /** Nur Echtbetrieb: kurzlebiger Link zum Öffnen einer Datei aus dem privaten Speicher. Vermerkt das Öffnen im Verlauf. */
  documentUrl?(doc: ProjectDocument): Promise<string>;
  /**
   * Verlauf eines Projekts, neueste zuerst, höchstens `limit` Einträge. Wird erst beim Aufklappen in der Projektliste geladen.
   * Sichtbarkeit wie in der Datenbank: Freiberufler nur zugewiesene Projekte, ohne Einträge zu Rechnungen und Aufgaben.
   */
  projectHistory(projectId: string, limit: number): Promise<Activity[]>;
  /**
   * Aktivitätsprotokoll über alle Projekte (Seite nur für Admins), neueste zuerst, gefiltert, mit Gesamtzahl.
   * Sichtbarkeit wie projectHistory: das regelt die Datenbank, nicht die Seite.
   */
  activityLog(filter: ActivityLogFilter): Promise<ActivityLogResult>;
  /** Namen für den Personenfilter des Aktivitätsprotokolls (Benutzer plus "Agent" und "System"). */
  activityActors(): Promise<string[]>;

  createTask(input: NewTask): Promise<Task>;
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  /** Warnungsaufgabe nach Verschärfung der Warnung weiterführen: neuer Schlüssel und Termin, bleibt offen, kein Aktivitätseintrag. */
  rekeyAlertTask(id: string, sourceKey: string, dueOn: string | null): Promise<void>;
  /**
   * Offene Warnungsaufgabe automatisch erledigen, weil die Ursache behoben ist. Ohne Aktivitätseintrag, wie beim
   * automatischen Anlegen: Sonst stünde dort der Name dessen, der die App gerade geöffnet hat.
   */
  closeAlertTask(id: string): Promise<void>;

  setMailboxStatus(id: string, status: MailboxStatus): Promise<void>;
  saveAgentRule(rule: NewAgentRule): Promise<AgentRule>;
  removeAgentRule(id: string): Promise<void>;
  saveAgentSettings(settings: AgentSettings): Promise<void>;
  saveMailbox(input: MailboxInput): Promise<Mailbox>;

  /** Posteingänge lesen und zuordnen (Demo: nächste Lieferung erfundener Mails; später: Edge Function). */
  runAgent(): Promise<AgentRunSummary>;
  resolveReview(attachmentId: string, resolution: ReviewResolution): Promise<void>;
  /** Automatisch abgelegter Anhang war falsch: zurück in die Prüfliste (zählt gegen die Trefferquote). */
  reportWrongFiling(attachmentId: string): Promise<void>;

  // --- Neues Projekt aus einem Vertrag (nur Admin und Mitarbeiter) ---
  saveProjectDraft(input: DraftInput): Promise<ProjectDraftRecord>;
  /** Entwurf verwerfen (Status, kein Löschen der Zeile); die Datei im Entwurfsspeicher wird entfernt. */
  discardProjectDraft(id: string): Promise<void>;
  /** Datei eines offenen Entwurfs zum Fortsetzen (Vorschau, spätere Ablage). null, wenn sie fehlt. */
  draftFile(id: string): Promise<Blob | null>;
  /** Legt den Vertrag im Zielordner seines Typs ab (privater Speicher) und schließt den Entwurf ab. */
  fileContract(input: ContractFiling): Promise<ProjectDocument>;
  /** Datei speichern (Entwurfsspeicher) und als Zeile im Entwurf anlegen; legt den Entwurf an, wenn nötig. */
  addDraftFile(input: DraftFileInput): Promise<{ draft: ProjectDraftRecord; file: DraftFileRecord }>;
  updateDraftFile(id: string, patch: DraftFilePatch): Promise<DraftFileRecord>;
  /** Datei aus dem Entwurf nehmen (Status "entfernt", Datei im Entwurfsspeicher gelöscht). */
  removeDraftFile(id: string): Promise<void>;
  /** Inhalt einer Datei im Entwurf (Vorschau, Fortsetzen). null, wenn sie fehlt. */
  draftFileBlob(id: string): Promise<Blob | null>;
  /** Entwurf mit mehreren Dateien abschließen, nachdem alle Dateien abgelegt sind. */
  completeProjectDraft(draftId: string, projectId: string): Promise<void>;
  /** Nur Admin: Kosten der KI-Auslesung je Monat und je Projekt. */
  extractionCosts(): Promise<ExtractionCosts>;
  /** Nur Echtbetrieb: KI-Auslesung über die Edge Function extract-project. Fehlt im Demo-Modus. */
  extractProject?(request: ExtractRequest): Promise<ExtractResponse>;

  // --- Urlaub und Krankheit (nur Admin und Mitarbeiter; Regeln erzwingt die Datenbank, Migrationen 0012 und 0034) ---
  /**
   * Eigenen Urlaub oder Überstundenabbau beantragen. Status "offen"; die Tage rechnet die Datenbank nach dem
   * Arbeitszeitmodell. `halberTag` nur für einen einzelnen Tag, `stunden` nur beim Überstundenabbau.
   */
  requestUrlaub(input: { von: string; bis: string; notiz?: string | null; art?: "urlaub" | "ueberstunden"; halberTag?: boolean; stunden?: number | null }): Promise<Abwesenheit>;
  /** Eigenen offenen Antrag zurückziehen. */
  withdrawUrlaub(id: string): Promise<void>;
  /** Sich krank melden: sofort wirksam, ohne Notiz. `bis` leer = noch krank. */
  reportKrank(input: { von: string; bis: string | null }): Promise<Abwesenheit>;
  /** Bei der eigenen Krankmeldung den letzten Krankheitstag nachtragen. */
  setKrankBis(id: string, bis: string): Promise<void>;
  /** Nur Admins, nie den eigenen Antrag: Urlaub oder Überstundenabbau genehmigen oder ablehnen. */
  decideUrlaub(id: string, status: "genehmigt" | "abgelehnt", grund?: string | null): Promise<void>;
  /**
   * Nur Admins, nie für sich selbst: Urlaub, Überstundenabbau oder Krankmeldung für eine andere Person nachtragen
   * (sofort genehmigt, mit Vermerk). Für Korrekturen und Einträge aus der bisherigen Liste.
   */
  nachtragen(input: { userId: string; art: "urlaub" | "ueberstunden" | "krank"; von: string; bis: string | null; halberTag?: boolean; stunden?: number | null; notiz?: string | null; gemeldetAm?: string | null }): Promise<Abwesenheit>;
  /** Nur Admins, nie Eigenes: genehmigten Eintrag stornieren (bleibt sichtbar, zählt nicht mehr). */
  stornieren(id: string, grund: string | null): Promise<void>;
  /** Nur Admins: Krankmeldung als an die Lohnbuchhaltung gemeldet markieren (Datum) oder zurücksetzen (null). */
  setKrankGemeldet(id: string, gemeldetAm: string | null): Promise<void>;
  /** Nur Admins: Anspruch, Übertrag, Übernahme aus der bisherigen Liste und Notiz für ein Jahr. */
  setUrlaubsAnspruch(userId: string, jahr: number, werte: { tage: number; uebertrag: number; uebernommenUrlaub?: number; uebernommenKrank?: number; notiz?: string | null }): Promise<void>;
  /** Nur Admins: Arbeitszeitmodell ab einem Datum anlegen oder (gleiches Datum) ändern. Rechnet betroffene Einträge neu. */
  setArbeitszeitModell(input: { userId: string; gueltigAb: string; arbeitstage: number[]; wochenstunden: number | null; urlaubVertrag: number; notiz?: string | null }): Promise<void>;
  /** Nur Admins: eine Person in den Urlaubsbereich aufnehmen oder herausnehmen (Migration 0035). Rechte ändern sich nicht. */
  setUrlaubskonto(userId: string, aktiv: boolean): Promise<void>;
  /** Die eigene Jahresübersicht bestätigen (die Zahlen werden mitgespeichert). */
  bestaetigeJahr(jahr: number, stand: FreigabeStand): Promise<void>;
  /** Nur Admins: Personalprotokoll, neueste zuerst, wahlweise für eine Person. */
  personalProtokoll(userId?: string): Promise<PersonalProtokollEintrag[]>;
  /** Kalender: wer im Zeitraum abwesend ist. Für Nicht-Admins ohne Grund (art ist null). */
  kalenderAbwesenheiten(von: string, bis: string): Promise<KalenderEintrag[]>;

  // --- Planungsprotokoll (nur Admin und Mitarbeiter; Migration 0013/0014) ---
  /** Bürodaten speichern (nur Admin). Leere Werte leeren das Feld. */
  saveBueroDaten(daten: BueroDaten): Promise<void>;
  /** PDF-Vorlage laden: Echtbetrieb aus dem privaten Bucket "vorlagen", Demo-Modus aus dem lokalen Ordner. */
  vorlageLaden(vorlage: ProtokollVorlage): Promise<ArrayBuffer>;
  /** Erzeugtes Protokoll im Projektordner ablegen und als neue Fassung eintragen (nie überschreiben). */
  savePlanungsprotokoll(input: ProtokollAblage): Promise<Planungsprotokoll>;
  /** Datei einer Fassung zum Herunterladen. */
  planungsprotokollDatei(protokoll: Planungsprotokoll): Promise<Blob>;
  /**
   * Eine erstellte Fassung endgültig löschen: den Eintrag, das Dokument im Projektordner und die Datei (Migration 0032).
   * `fileLeft`: Die Datei ließ sich nicht aus dem Speicher entfernen (Eintrag und Dokument sind trotzdem gelöscht).
   */
  deletePlanungsprotokoll(protokollId: string): Promise<{ fileLeft: boolean }>;

  // --- Einverständniserklärung (nur Admin und Mitarbeiter; Migration 0028) ---
  /** Bezeichnung des Bauvorhabens setzen (leer = entfernen). Kein Verlaufseintrag (den bekommt erst das abgelegte PDF). */
  setBauvorhaben(projectId: string, bauvorhaben: string | null): Promise<void>;
  /** Anrede, Berufsbezeichnung und Kontakt eines Architekten speichern (gilt für alle seine Projekte). */
  saveArchitektAngaben(teamMemberId: string, angaben: ArchitektAngaben): Promise<void>;
  /** Erzeugte Erklärung im Projektordner ablegen und als neue Fassung eintragen (nie überschreiben). */
  saveEinverstaendnis(input: EinverstaendnisAblage): Promise<Einverstaendnis>;
  /** Datei einer Fassung zum Herunterladen. */
  einverstaendnisDatei(e: Einverstaendnis): Promise<Blob>;

  // --- Baugrundauftrag an Clayton (nur Admin und Mitarbeiter, nur Schwabenhaus; Migration 0031) ---
  /** Clayton-Vorlage laden: Echtbetrieb aus dem privaten Bucket "vorlagen", Demo-Modus aus vorlagen/clayton/. */
  baugrundVorlageLaden(teil: BaugrundVorlage): Promise<ArrayBuffer>;
  /** Erzeugten Auftrag im Projektordner ablegen und als neue Fassung eintragen (nie überschreiben, nie versenden). */
  saveBaugrundauftrag(input: BaugrundauftragAblage): Promise<Baugrundauftrag>;
  /** Datei einer Fassung zum Herunterladen. */
  baugrundauftragDatei(b: Baugrundauftrag): Promise<Blob>;
  /**
   * Schornsteinfeger zur Bauadresse vorschlagen (Echtbetrieb: Edge Function schornsteinfeger-suche, Demo: feste Beispielantwort).
   * Wirft nie wegen der Quelle: Fehler kommen als { ok: false } bzw. Status quelle_nicht_erreichbar zurück.
   */
  schornsteinfegerSuchen(anfrage: SuchAnfrage): Promise<SuchAntwort | SchornsteinfegerFehler>;
  /** Kontaktdaten des gewählten Kandidaten (nur nach einer Suche). */
  schornsteinfegerDetails(bsmId: string): Promise<DetailAntwort | SchornsteinfegerFehler>;
  /**
   * Bauamt, Wasser, Abwasser und Strom zum Bauort vorschlagen (Echtbetrieb: Edge Function versorger-suche mit KI-Websuche,
   * Demo: feste Beispielantwort). Wirft nie wegen der Suche: Fehler kommen als { ok: false } zurück.
   */
  versorgerSuchen(anfrage: VersorgerAnfrage): Promise<VersorgerAntwort | VersorgerFehler>;
  /**
   * Standortangaben zur Bauadresse vorschlagen (Echtbetrieb: Edge Function standort-analyse, Demo: feste Beispielantwort).
   * Schreibt nichts ins Projekt. Wirft nie wegen der Dienste: Fehler kommen als { ok: false } bzw. als Status je Thema zurück.
   */
  standortAnalyse(projectId: string): Promise<StandortAntwort | StandortFehler>;
  /** Kartenbilder der Lärmkartierung um den Standort (Grundkarte und Lärm-Ebenen); es gehen nur Koordinaten an die Dienste. */
  laermKarte(punkt: { land: string; lat: number; lon: number }): Promise<LaermKarteAntwort | StandortFehler>;
  /** Übernommene Standortangaben speichern (ersetzt die bisherigen des Projekts). Nur diese landen im PDF. */
  saveStandortAngaben(projectId: string, angaben: Record<string, StandortWert>): Promise<void>;

  /** Nur Demo-Modus: alle Änderungen verwerfen und die erfundenen Ausgangsdaten neu laden. */
  resetDemo?(): Promise<void>;
}
