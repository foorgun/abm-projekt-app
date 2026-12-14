// Domänentypen der App. Spiegeln das Schema in supabase/migrations (snake_case → camelCase).

import type { DraftFormState, ProjectDraft } from "./extract/types";
import type { StepDefinition } from "./steps";

export type ProjectKind = "neubau" | "bauvoranfrage";
export type ProjectStatus = "anfrage" | "aktiv" | "storno" | "abgeschlossen";
export type InvoiceStatus = "geplant" | "faellig" | "versendet" | "bezahlt";

/** Schritt-Key → Datum (YYYY-MM-DD). Fehlender Key = Schritt noch offen. */
export type StepDates = Partial<Record<string, string>>;

export interface Company {
  id: string;
  name: string;
  numberPrefix: string | null;
  /** Kürzel für die Anfrage-Nummer, z. B. "SH" in A-SH-12 (Migration 0027) */
  kuerzel?: string | null;
}

export interface Salesperson {
  id: string;
  companyId: string;
  name: string;
  /** Absenderadresse, z. B. für die Zuordnung von Mails (Agent). */
  email?: string | null;
}

export interface TeamMember {
  id: string;
  code: string | null;
  name: string;
  role: "architekt" | "planer";
  /**
   * Angaben für die Einverständniserklärung (Migration 0028), alle optional. Fehlt Anschrift, Tel. oder E-Mail,
   * gelten die Bürodaten. Anrede bestimmt "Herrn"/"Frau" im Text.
   */
  anrede?: "Herr" | "Frau" | null;
  /** Berufsbezeichnung, z. B. "Bachelor of Arts (BA), Freier Architekt" */
  titel?: string | null;
  anschrift?: string | null;
  tel?: string | null;
  email?: string | null;
}

export interface Project {
  id: string;
  abmNr: string | null;
  /** Auftragsnummer der Hausbaufirma ("Hausbau-Nr."). */
  hausbauNr?: string | null;
  kind: ProjectKind;
  status: ProjectStatus;
  companyId: string | null;
  salespersonId: string | null;
  bauherrLabel: string;
  location: string | null;
  /** Bundesland des Bauorts als Kürzel (BW, BY, …), optional (Migration 0018). */
  bundesland?: string | null;
  architectId: string | null;
  planerId: string | null;
  baubetreuung: string | null;
  /** Baubegleitung beauftragt? Nicht genannt gilt als ja; bei nein endet der Prozess bei der Baufreigabe (Migration 0021). */
  baubegleitung?: boolean;
  intakeMonth: string | null;
  notes: string | null;
  /** Nachricht des Verkäufers zur Anfrage, z. B. Terminvorschläge (Migration 0022). */
  anfrageText?: string | null;
  /**
   * Anfrage ohne Bauherr: der Projektname ist dann z. B. der Bauort, nicht der Nachname von Bauherr 1 (Migration 0026).
   * Wird falsch, sobald der Nachname eingetragen ist. Als Projekt annehmen geht erst danach.
   */
  bauherrOffen?: boolean;
  /** Flurstück und Gemarkung des Baugrundstücks (optional; dienen auch der Duplikatprüfung). */
  flurstueck?: string | null;
  gemarkung?: string | null;
  /** Flur (getrennt vom Flurstück, Migration 0013) */
  flur?: string | null;
  /** Bezeichnung des Bauvorhabens, z. B. "Neubau Einfamilienhaus mit Doppelgarage" (Migration 0028) */
  bauvorhaben?: string | null;
  steps: StepDates;
}

export interface Invoice {
  id: string;
  projectId: string;
  label: string;
  amountCents: number;
  triggerStep: string | null;
  status: InvoiceStatus;
  dueOn: string | null;
  sentOn: string | null;
  paidOn: string | null;
}

/** Alles, was die Warnlogik braucht. */
export interface Snapshot {
  companies: Company[];
  salespeople: Salesperson[];
  team: TeamMember[];
  projects: Project[];
  invoices: Invoice[];
  /**
   * Erzeugte Einverständniserklärungen (Migration 0028). Nur für Admin und Mitarbeiter geladen; fehlt das Feld
   * (Freiberufler, alte Tests), gibt es keine Warnung "Einverständniserklärung fehlt".
   */
  einverstaendnisse?: Einverstaendnis[];
}

/** Eine erzeugte Einverständniserklärung / Vollmacht (Migration 0028). Das PDF liegt als Dokument im Projektordner. */
export interface Einverstaendnis {
  id: string;
  projectId: string;
  /** Name der Person, die sie erzeugt hat */
  erstelltVon: string | null;
  erstelltAm: string;
  dokumentId: string | null;
}

/** Ein erzeugter Baugrundauftrag an clayton Umwelt-Consult (Migration 0031, nur Schwabenhaus). Das PDF liegt als Dokument im Projektordner. */
export interface Baugrundauftrag {
  id: string;
  projectId: string;
  /** Name der Person, die ihn erzeugt hat */
  erstelltVon: string | null;
  erstelltAm: string;
  dokumentId: string | null;
}

/** Die beiden Clayton-Vorlagen: Auftragsformular (3 Seiten) und Anlage A. */
export type BaugrundVorlage = "auftrag" | "anlage";

// ---------------------------------------------------------------------------
// Projektdetails (Liste.docx: Projektbeteiligte)
// ---------------------------------------------------------------------------

/**
 * Rollen von Projektbeteiligten. Die ersten fünf stammen aus Liste.docx (sehen auch Freiberufler zugewiesener Projekte),
 * die übrigen kamen mit dem Planungsprotokoll dazu (Migration 0013, nur Admin und Mitarbeiter).
 * "sachbearbeiter" ist der zuständige ABM-Mitarbeiter: seine Tel./Mobil/E-Mail ersetzen im Protokoll die Bürodaten.
 */
export type PartyRole =
  | "vermesser"
  | "erdbauer"
  | "strom"
  | "wasser"
  | "elektriker_baustrom"
  | "kellerbauer"
  | "baugrundgutachter"
  | "gemeinde"
  | "bauamt"
  | "schornsteinfeger"
  | "gas"
  | "fernwaerme"
  | "abwasser"
  | "sonstige"
  | "sachbearbeiter";

/** Rollen aus Liste.docx: für Freiberufler zugewiesener Projekte lesbar (wie vor Migration 0013). */
export const CLASSIC_PARTY_ROLES: readonly PartyRole[] = ["vermesser", "erdbauer", "strom", "wasser", "elektriker_baustrom"];

export interface ProjectParty {
  projectId: string;
  role: PartyRole;
  name: string;
  /** Alte Kontaktzeile: Telefon oder Mail des Unternehmens (keine Privatperson). Bleibt neben den getrennten Feldern erhalten. */
  contact: string | null;
  /** Getrennte Kontaktangaben (Migration 0013), alle optional. */
  address?: string | null;
  phone?: string | null;
  mobile?: string | null;
  email?: string | null;
  fax?: string | null;
}

/** Kontaktdaten des Bauherrn. Nur für Mitarbeiter und Admins sichtbar (RLS). */
export interface BauherrContact {
  projectId: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  buildingAddress: string | null;
  /** Vorname und Nachname getrennt (Migration 0024). `name` ist der daraus gebildete Name; ältere Einträge haben nur ihn. */
  vorname?: string | null;
  nachname?: string | null;
  /** Weitere Bauherren (z. B. Ehepartner): nur Name, Telefon und E-Mail, keine eigene Entität. Siehe weitereBauherren.ts. */
  name2?: string | null;
  vorname2?: string | null;
  nachname2?: string | null;
  phone2?: string | null;
  email2?: string | null;
  /** Eigene Anschrift von Bauherr 2 (selten, z. B. getrennte Wohnsitze; Migration 0033). Leer: Die Anschrift von Bauherr 1 gilt. */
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
  /** Wohnanschrift getrennt (Migration 0013). `address` bleibt als eine Zeile erhalten. */
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  /** Mobil getrennt vom Telefon. */
  mobile?: string | null;
  /** Bauort getrennt (Migration 0013). Liegt wie `buildingAddress` beim Bauherrn: nur für Admin und Mitarbeiter. */
  siteStreet?: string | null;
  sitePostalCode?: string | null;
  siteCity?: string | null;
  /** Ortsteil bzw. Gemeindeteil */
  siteDistrict?: string | null;
  siteState?: string | null;
}

// ---------------------------------------------------------------------------
// Bürodaten und Planungsprotokoll (Migration 0013/0014)
// ---------------------------------------------------------------------------

/** Kontakt in den Bürodaten (Büro selbst bzw. Standard-Baugrundgutachter). */
export interface BueroKontakt {
  name: string | null;
  anschrift: string | null;
  tel: string | null;
  mobil: string | null;
  email: string | null;
}

/**
 * Daten des Büros (Einstellungen, ändern Admin und Mitarbeiter, Migration 0025). Stehen im Planungsprotokoll beim Architekten.
 * `gutachter`: Standard-Baugrundgutachter (Migration 0029), gilt im Protokoll, wenn ein Projekt keinen eigenen hat.
 */
export interface BueroDaten extends BueroKontakt {
  gutachter?: BueroKontakt | null;
}

export type ProtokollVorlage = "schwabenhaus" | "living-haus" | "bien-zenker";
/** "bearbeitbar": Felder bleiben ausfüllbar. "flach": Felder eingebrannt (Fassung zum Versand). */
export type ProtokollVariante = "bearbeitbar" | "flach";

/** Ein übernommener Standortwert: nur solche Werte landen im PDF (Migration 0020). */
export interface StandortWert {
  wert: string;
  anzeige: string;
  quelle: string | null;
  abgerufenAm: string | null;
  /** Der vorgeschlagene Wert wurde vor dem Übernehmen geändert */
  geaendert: boolean;
}

export interface StandortAngabenZeile {
  projectId: string;
  /** Schlüssel: Thema (schneelast, erdbeben, …) */
  angaben: Record<string, StandortWert>;
  geaendertAm: string;
}

export interface Planungsprotokoll {
  id: string;
  projectId: string;
  vorlage: ProtokollVorlage;
  variante: ProtokollVariante;
  /** Name der Person, die es erzeugt hat */
  erstelltVon: string | null;
  erstelltAm: string;
  /** Abgelegtes Dokument im Projektordner */
  dokumentId: string | null;
}

// ---------------------------------------------------------------------------
// Ordner und Dokumente
// ---------------------------------------------------------------------------

export interface FolderTemplate {
  /** Pfad mit "/" als Trenner, Datumsplatzhalter normalisiert zu "{datum}". */
  path: string;
  parentPath: string | null;
  sort: number;
  label: string;
  /** Ordnername enthält ein Datum, das beim Ablegen eingesetzt wird. */
  hasDate: boolean;
  keywords: string[];
  description: string | null;
}

export type DocumentSource = "upload" | "agent";
/** Typ eines abgelegten Vertrags; bestimmt den Zielordner (lib/extract/filing.ts). */
/** Art eines Vertragsdokuments (Migration 0010; Baugrundauftrag und Honorarvereinbarung seit 0019). */
export type DocumentType = "werkvertrag" | "vermessungsvertrag" | "baugrundauftrag" | "honorarvereinbarung" | "sonstiges";
/** Metadaten eines Vertrags am Dokument (keine Projektfelder): Texte, wie sie in der Prüfmaske bestätigt wurden. */
export interface ContractMeta {
  vertragsdatum?: string;
  vertragspreis?: string;
  angebotsnummer?: string;
  haustyp?: string;
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  name: string;
  /** Konkreter Ordnerpfad (Datum bereits eingesetzt). */
  folderPath: string;
  storagePath: string;
  mime: string | null;
  sizeBytes: number | null;
  source: DocumentSource;
  /** Bei Herkunft "agent": der zugehörige Anhang. */
  sourceItemId: string | null;
  receivedOn: string | null;
  uploadedBy: string | null;
  createdAt: string;
  docType?: DocumentType | null;
  meta?: ContractMeta;
}

// ---------------------------------------------------------------------------
// Aufgaben
// ---------------------------------------------------------------------------

export type TaskStatus = "offen" | "erledigt";
export type TaskSource = "manuell" | "warnung" | "agent";

export interface Task {
  id: string;
  projectId: string | null;
  title: string;
  dueOn: string | null;
  /** team_members.id */
  assigneeId: string | null;
  status: TaskStatus;
  source: TaskSource;
  /** Eindeutiger Schlüssel der Quelle (z. B. Warnungs-ID), verhindert Dubletten. */
  sourceKey: string | null;
  createdAt: string;
  doneAt: string | null;
}

// ---------------------------------------------------------------------------
// Aktivitäten
// ---------------------------------------------------------------------------

export type ActivityKind = "schritt" | "datei" | "rechnung" | "aufgabe" | "projekt" | "agent";

export interface Activity {
  id: string;
  projectId: string | null;
  kind: ActivityKind;
  text: string;
  actor: string;
  /** ISO-Zeitstempel */
  at: string;
}

// ---------------------------------------------------------------------------
// Posteingangs-Agent
// ---------------------------------------------------------------------------

export type MailboxProvider = "microsoft365" | "imap" | "demo";
export type MailboxStatus = "verbunden" | "pausiert" | "fehler";

export interface Mailbox {
  id: string;
  label: string;
  address: string;
  provider: MailboxProvider;
  status: MailboxStatus;
  lastCheckedAt: string | null;
  watchFolder: string;
}

export type InboxStatus = "neu" | "abgelegt" | "pruefen" | "ignoriert" | "fehler";

export interface InboxItem {
  id: string;
  mailboxId: string;
  messageId: string;
  receivedAt: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  bodyExcerpt: string;
  status: InboxStatus;
  projectId: string | null;
  confidence: number | null;
  reason: string | null;
  createdAt: string;
}

export interface InboxAttachment {
  id: string;
  itemId: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  storagePath: string | null;
  projectId: string | null;
  /** Vorlagenpfad oder konkreter Pfad (mit Datum). */
  folderPath: string | null;
  confidence: number | null;
  status: InboxStatus;
  documentId: string | null;
  /** Automatisch abgelegt und später von Hand korrigiert (für die Trefferquote). */
  corrected: boolean;
}

export interface AgentRun {
  id: string;
  mailboxId: string;
  startedAt: string;
  finishedAt: string | null;
  fetched: number;
  filed: number;
  toReview: number;
  ignored: number;
  errors: number;
  note: string | null;
}

export type AgentRuleKind = "absender_projekt" | "absender_ordner" | "ignorieren";

export interface AgentRule {
  id: string;
  kind: AgentRuleKind;
  /** Absenderadresse oder Domain (z. B. "@newsletter.example"). */
  match: string;
  projectId: string | null;
  folderPath: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface AgentSettings {
  /** Ab dieser Sicherheit (0–1) wird automatisch abgelegt. */
  autoFileThreshold: number;
  /** Ab dieser Sicherheit kommt ein Vorschlag in die Prüfliste, darunter ohne Vorschlag. */
  suggestThreshold: number;
}

/** Bestätigung oder Korrektur durch einen Menschen: Lernbeispiel für spätere Zuordnungen. */
export interface AgentFeedback {
  id: string;
  attachmentId: string;
  action: "bestaetigt" | "geaendert" | "ignoriert";
  projectId: string | null;
  folderPath: string | null;
  createdBy: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Gesamter Datenbestand, den die App lädt
// ---------------------------------------------------------------------------

export interface Dataset extends Snapshot {
  /** Schritte eines Projekts (ohne die der Anfrage) */
  stepDefinitions: StepDefinition[];
  /** Schritte einer Anfrage: eingegangen, bearbeitet, beauftragt (Migration 0027) */
  anfrageSteps: StepDefinition[];
  folderTemplates: FolderTemplate[];
  parties: ProjectParty[];
  /** Leer für Freiberufler (RLS). */
  bauherren: BauherrContact[];
  documents: ProjectDocument[];
  tasks: Task[];
  activities: Activity[];
  mailboxes: Mailbox[];
  inboxItems: InboxItem[];
  inboxAttachments: InboxAttachment[];
  agentRuns: AgentRun[];
  agentRules: AgentRule[];
  agentSettings: AgentSettings;
  agentFeedback: AgentFeedback[];
  /** Entwürfe "Neues Projekt aus Dokument". Leer für Freiberufler (RLS). */
  projectDrafts: ProjectDraftRecord[];
  /** Eigene Benutzer-ID (für "meine" Zeilen). null im Demo-Modus als Freiberufler. */
  meId: string | null;
  /** Konten mit Rolle Admin oder Mitarbeiter. Admins sehen alle, Mitarbeiter nur sich selbst, Freiberufler niemanden. */
  mitarbeiter: StaffMember[];
  /** Urlaub und Krankheit: eigene Zeilen, für Admins alle. Leer für Freiberufler (RLS). */
  abwesenheiten: Abwesenheit[];
  urlaubsAnspruch: UrlaubsAnspruch[];
  /** Arbeitszeitmodelle und Freigaben (Migration 0034): eigene, für Admins alle. Fehlen vor 0034 und für Freiberufler. */
  arbeitszeitModelle?: ArbeitszeitModell[];
  urlaubFreigaben?: UrlaubFreigabe[];
  /** Bürodaten für das Planungsprotokoll. null, solange keine eingetragen sind, und für Freiberufler. */
  buero: BueroDaten | null;
  /** Erzeugte Planungsprotokolle (neueste zuerst). Leer für Freiberufler (RLS). */
  planungsprotokolle: Planungsprotokoll[];
  /** Übernommene Standortangaben je Projekt. Leer für Freiberufler (RLS). */
  standortAngaben: StandortAngabenZeile[];
  /** Erzeugte Baugrundaufträge an Clayton (neueste zuerst, Migration 0031). Leer bzw. fehlend für Freiberufler (RLS). */
  baugrundauftraege?: Baugrundauftrag[];
}

// ---------------------------------------------------------------------------
// Urlaub und Krankheit
// ---------------------------------------------------------------------------

export interface StaffMember {
  id: string;
  name: string;
  role: "admin" | "mitarbeiter";
  /**
   * false: kein Urlaubskonto (Migration 0035), z. B. ein Admin, der nicht im Büro angestellt ist. Erscheint dann nicht
   * in Jahresübersicht, Kalender und Export und hat keinen Reiter "Mein Urlaub". Fehlt der Wert, gilt true.
   */
  urlaubskonto?: boolean;
}

/** "ueberstunden" = Überstundenabbau (Migration 0034): Genehmigung wie Urlaub, zählt nicht gegen das Urlaubskonto. */
export type AbwesenheitArt = "urlaub" | "krank" | "ueberstunden";
/** "storniert": Korrektur durch einen Admin (Migration 0034). Der Eintrag bleibt sichtbar, zählt aber nicht mehr. */
export type AbwesenheitStatus = "offen" | "genehmigt" | "abgelehnt" | "zurueckgezogen" | "storniert";

export interface Abwesenheit {
  id: string;
  userId: string;
  art: AbwesenheitArt;
  von: string;
  /** Letzter Tag. null nur bei einer Krankmeldung ohne Ende ("noch krank"). */
  bis: string | null;
  /** Urlaubstage (Urlaub und Überstundenabbau) nach dem Arbeitszeitmodell der Person, von der Datenbank berechnet. */
  werktage: number | null;
  /** Krankmeldungen sind sofort "genehmigt" (keine Genehmigung nötig). */
  status: AbwesenheitStatus;
  /** Nur bei Urlaub und Überstundenabbau. Krankmeldungen haben nie eine Notiz (keine Diagnose). */
  notiz: string | null;
  entscheidungVon: string | null;
  entscheidungAm: string | null;
  ablehnGrund: string | null;
  createdAt: string;
  /** Halber Tag (nur ein einzelner Tag, nicht bei Krankmeldungen). Fehlt vor Migration 0034. */
  halberTag?: boolean;
  /** Überstundenabbau in Stunden (optional, zusätzlich zu den Tagen) */
  stunden?: number | null;
  /** Krankmeldung an die Lohnbuchhaltung gemeldet (Datum; setzt nur ein Admin) */
  gemeldetAm?: string | null;
  /** Anzeigename, wer gemeldet hat */
  gemeldetVon?: string | null;
  /** Anzeigename des Admins, der den Eintrag für die Person nachgetragen hat */
  erfasstVon?: string | null;
  storniertVon?: string | null;
  storniertAm?: string | null;
  stornoGrund?: string | null;
}

export interface UrlaubsAnspruch {
  userId: string;
  jahr: number;
  tage: number;
  uebertrag: number;
  /** Aus der bisherigen Liste übernommene Urlaubstage, die nicht einzeln in der App stehen (Migration 0034) */
  uebernommenUrlaub?: number;
  /** Aus der bisherigen Liste übernommene Krankheitstage ohne Einzeldaten */
  uebernommenKrank?: number;
  /** Notiz zu Übertrag und Übernahme, z. B. "2 Tage Rest für 04./05.01. vorgesehen" */
  notiz?: string | null;
}

/** Arbeitszeitmodell einer Person ab einem Datum (Migration 0034). Ohne Modell gilt Montag bis Freitag und 30 Tage. */
export interface ArbeitszeitModell {
  userId: string;
  gueltigAb: string;
  /** ISO-Wochentage 1 (Montag) bis 7 (Sonntag), aufsteigend */
  arbeitstage: number[];
  wochenstunden: number | null;
  /** Vertragsurlaub bezogen auf eine 5-Tage-Woche */
  urlaubVertrag: number;
  notiz: string | null;
  geaendertVon: string | null;
  geaendertAm: string;
}

/** Zahlen der Jahresübersicht, wie die Person sie bestätigt hat. */
export interface FreigabeStand {
  anspruch: number;
  uebertrag: number;
  genommen: number;
  geplant: number;
  beantragt: number;
  saldo: number;
  krank: number;
  ueberstunden: number;
}

/** Bestätigung der eigenen Jahresübersicht (Migration 0034). Nur die Person selbst legt sie an; nie geändert. */
export interface UrlaubFreigabe {
  id: string;
  userId: string;
  jahr: number;
  stand: Partial<FreigabeStand>;
  bestaetigtAm: string;
}

/** Eintrag im Personalprotokoll (Migration 0034, nur Admins). */
export interface PersonalProtokollEintrag {
  id: string;
  at: string;
  /** Anzeigename; "System" ohne angemeldeten Benutzer (Migration, Skript) */
  actor: string;
  userId: string;
  bereich: "abwesenheit" | "anspruch" | "arbeitszeit" | "freigabe" | "konto";
  aktion: "angelegt" | "geaendert";
  ref: string | null;
  alt: Record<string, unknown> | null;
  neu: Record<string, unknown> | null;
}

/** Eintrag im Abwesenheitskalender. `art` ist nur für Admins gesetzt; alle anderen sehen nur "abwesend". */
export interface KalenderEintrag {
  userId: string;
  name: string;
  von: string;
  bis: string;
  art: AbwesenheitArt | null;
}

// ---------------------------------------------------------------------------
// Entwürfe: neues Projekt aus einem Vertrag
// ---------------------------------------------------------------------------

export type DraftStatus = "offen" | "uebernommen" | "verworfen";

/**
 * Datei eines Entwurfs (Migration 0019). Jede Datei wird zuerst gespeichert und dann einzeln ausgelesen; scheitert die
 * Auslesung, bleibt die Datei mit Fehlermeldung im Entwurf und wird mit dem Projekt abgelegt.
 * "entfernt": vom Menschen aus dem Entwurf genommen (Datei im Speicher gelöscht). "abgelegt": im Projekt.
 */
export type DraftFileStatus = "offen" | "ausgelesen" | "fehler" | "entfernt" | "abgelegt";

export interface DraftFileRecord {
  id: string;
  draftId: string;
  /** Reihenfolge im Entwurf */
  sort: number;
  file: { name: string; size: number; type: string };
  docType: DocumentType;
  status: DraftFileStatus;
  /** Grund, warum die Auslesung scheiterte (Datei ist trotzdem gespeichert) */
  error: string | null;
  /** Ergebnis der Auslesung dieser Datei (Felder mit Quelle und Sicherheit), null solange nicht ausgelesen */
  draft: import("./extract/types").ProjectDraft | null;
  /** Metadaten am Dokument (Vertragsdatum, Preis …), wie in der Prüfmaske bestätigt */
  meta: ContractMeta;
  storagePath: string | null;
  documentId: string | null;
}

/** Kosten der KI-Auslesung (nur Admin). Aus extraction_log, geschätzt aus Tokens und Listenpreis. */
export interface ExtractionCostRow {
  /** Monat (JJJJ-MM) bzw. Projekt-ID */
  key: string;
  label: string;
  auslesungen: number;
  fehlgeschlagen: number;
  inputTokens: number;
  outputTokens: number;
  kostenEur: number;
}

export interface ExtractionCosts {
  monate: ExtractionCostRow[];
  projekte: ExtractionCostRow[];
  /** Auslesungen ohne Projekt (Entwurf offen, verworfen oder ohne Datei-ID) */
  ohneProjekt: ExtractionCostRow | null;
}

export interface ProjectDraftRecord {
  id: string;
  status: DraftStatus;
  /** Dateien des Entwurfs in ihrer Reihenfolge (ohne entfernte). Ältere Entwürfe ohne Dateizeilen: leer, dann gilt `file`. */
  files: DraftFileRecord[];
  /** Ergebnis des Extractors (Felder mit Wert, Quelle, Sicherheit). */
  draft: ProjectDraft;
  /** Stand der Prüfmaske, damit man später weitermachen kann. */
  form: DraftFormState;
  docType: DocumentType;
  file: { name: string; size: number; type: string };
  /** Pfad der Datei im privaten Speicher, solange der Entwurf offen ist. */
  storagePath: string | null;
  projectId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}
