// "Projektdaten bearbeiten": berechnet aus dem aktuellen Stand und einer Änderung, was gespeichert wird,
// was ins Protokoll kommt und wie die Aufgabe "Fehlende Angaben nachfragen" danach aussieht.
// Reine Funktion; Demo-Repo und Supabase-Repo führen das Ergebnis nur noch aus.

import { bauortAusZeile, splitAnschrift } from "./planungsprotokoll/daten";
import { followupForMissingInfo, validateProjectFields, type ProjectFormErrors } from "./projectForm";
import { NAMENS_TEILE, namenErgaenzen } from "./weitereBauherren";
import type { BauherrInput, PartyInput, ProjectFields, ProjectPatch } from "./repo";
import type { Dataset, PartyRole, Project, ProjectParty } from "./types";

export const FIELD_LABEL: Record<keyof ProjectFields, string> = {
  bauherrLabel: "Bauherr",
  abmNr: "ABM-Nr.",
  hausbauNr: "Hausbau-Nr.",
  companyId: "Hausbaufirma",
  salespersonId: "Verkäufer",
  location: "Bauort",
  bundesland: "Bundesland",
  architectId: "Architekt",
  planerId: "Planer",
  intakeMonth: "Eingangsmonat",
  baubetreuung: "Leistungen Baubegleitung",
  anfrageText: "Nachricht zur Anfrage",
  flurstueck: "Flurstück",
  gemarkung: "Gemarkung",
  flur: "Flur",
};

export const BAUHERR_LABEL: Record<keyof BauherrInput, string> = {
  name: "Bauherr 1",
  vorname: "Vorname (Bauherr 1)",
  nachname: "Nachname (Bauherr 1)",
  phone: "Telefon",
  email: "E-Mail",
  address: "Anschrift",
  buildingAddress: "Bauadresse",
  name2: "Bauherr 2",
  vorname2: "Vorname (Bauherr 2)",
  nachname2: "Nachname (Bauherr 2)",
  phone2: "Telefon (Bauherr 2)",
  email2: "E-Mail (Bauherr 2)",
  address2: "Anschrift (Bauherr 2)",
  name3: "Bauherr 3",
  vorname3: "Vorname (Bauherr 3)",
  nachname3: "Nachname (Bauherr 3)",
  phone3: "Telefon (Bauherr 3)",
  email3: "E-Mail (Bauherr 3)",
  name4: "Bauherr 4",
  vorname4: "Vorname (Bauherr 4)",
  nachname4: "Nachname (Bauherr 4)",
  phone4: "Telefon (Bauherr 4)",
  email4: "E-Mail (Bauherr 4)",
  street: "Straße (Bauherr)",
  postalCode: "PLZ (Bauherr)",
  city: "Ort (Bauherr)",
  mobile: "Mobil (Bauherr)",
  siteStreet: "Bauort Straße/Baugebiet",
  sitePostalCode: "Bauort PLZ",
  siteCity: "Bauort Ort",
  siteDistrict: "Ortsteil",
  siteState: "Bundesland",
};

/** Weitere Bauherren und Felder, die erst mit dem Planungsprotokoll kamen: nicht genannt = unverändert. */
const OPTIONAL_BAUHERR: (keyof BauherrInput)[] = ["vorname", "nachname", "vorname2", "nachname2", "vorname3", "nachname3", "vorname4", "nachname4", "name2", "phone2", "email2", "address2", "name3", "phone3", "email3", "name4", "phone4", "email4", "street", "postalCode", "city", "mobile", "siteStreet", "sitePostalCode", "siteCity", "siteDistrict", "siteState"];

export const PARTY_LABEL: Record<PartyRole, string> = {
  vermesser: "Vermesser",
  erdbauer: "Erdbauer",
  strom: "Strom",
  wasser: "Wasser",
  elektriker_baustrom: "Elektriker Baustrom",
  kellerbauer: "Kellerbauer/Bodenplatte",
  baugrundgutachter: "Baugrundgutachter",
  gemeinde: "Gemeinde",
  bauamt: "Bauamt/Bauaufsicht",
  schornsteinfeger: "Schornsteinfeger",
  gas: "Gas",
  fernwaerme: "Fernwärme",
  abwasser: "Abwasser",
  sonstige: "Sonstige",
  sachbearbeiter: "Sachbearbeiter (ABM)",
};

/** Ein Beteiligter vollständig (für den Vergleich und zum Speichern). */
export type PartyValue = Required<Omit<PartyInput, "name">> & { name: string };
const PARTY_FIELDS = ["contact", "address", "phone", "mobile", "email", "fax"] as const;

const clean = (v: string | null | undefined): string | null => {
  const t = v?.trim().replace(/\s+/g, " ");
  return t ? t : null;
};

type Getrennt = Partial<Pick<BauherrInput, "address" | "buildingAddress" | "street" | "postalCode" | "city" | "siteStreet" | "sitePostalCode" | "siteCity">>;

/** Zerlegung einer Anschriftzeile, wie sie bis zum 17.12.2026 lief (nur noch, um damals abgeleitete Felder zu erkennen). */
function alteZerlegung(zeile: string | null | undefined): { strasse: string | null; plz: string | null; ort: string | null } {
  const m = clean(zeile)?.match(/^(?:(.*?)[,\s]+)?(\d{5})\s+(.+)$/);
  return m ? { strasse: clean(m[1]?.replace(/,\s*$/, "")), plz: m[2], ort: clean(m[3]) } : { strasse: null, plz: null, ort: null };
}

/**
 * Getrennte Anschrift mitziehen, wenn sich die einzeilige ändert: Stimmen Straße/PLZ/Ort genau mit der aufgeteilten alten
 * Zeile überein (also abgeleitet, nicht von Hand abweichend), werden sie aus der neuen Zeile neu gebildet. Gleiches gilt
 * für Bauadresse und Bauort. Von Hand abweichende Werte bleiben stehen. Liefert nur die Felder, die sich ändern.
 */
export function folgeAnschrift(before: Getrennt, after: Getrennt): Partial<Getrennt> {
  const out: Partial<Getrennt> = {};
  const paare = [
    ["address", "street", "postalCode", "city"],
    ["buildingAddress", "siteStreet", "sitePostalCode", "siteCity"],
  ] as const;
  for (const [zeile, str, plz, ort] of paare) {
    if ((before[zeile] ?? null) === (after[zeile] ?? null)) continue;
    const gleich = (a: { strasse: string | null; plz: string | null; ort: string | null }) =>
      (before[str] ?? null) === a.strasse && (before[plz] ?? null) === a.plz && (before[ort] ?? null) === a.ort;
    // Auch die Zerlegung vor dem 17.12.2026 gilt als abgeleitet: Sie hat „PLZ Ort, Straße“ falsch aufgeteilt
    const abgeleitet = gleich(splitAnschrift(before[zeile])) || gleich(alteZerlegung(before[zeile])) || (zeile === "buildingAddress" && gleich(bauortAusZeile(before[zeile], null)));
    const leer = !before[str] && !before[plz] && !before[ort];
    if (!abgeleitet || leer) continue;
    const neu = splitAnschrift(after[zeile]);
    Object.assign(out, { [str]: neu.strasse, [plz]: neu.plz, [ort]: neu.ort });
  }
  return out;
}

export interface ProjectUpdatePlan {
  errors: ProjectFormErrors;
  /** Nur Felder, die sich wirklich ändern (bereinigt). */
  project: Partial<ProjectFields>;
  /** Neuer Wert, wenn sich die Baubegleitung ändert. */
  baubegleitung?: boolean;
  /** Kontaktdaten nach der Änderung, oder null, wenn sie gleich bleiben. */
  bauherr: Required<BauherrInput> | null;
  /** Nur Beteiligte, die sich ändern, vollständig; null = austragen. */
  parties: Partial<Record<PartyRole, PartyValue | null>>;
  /** Namen der geänderten Felder, ohne Werte (Kontaktdaten sollen nicht im Protokoll stehen). */
  changed: string[];
  /** Text für das Protokoll, oder null, wenn sich nichts geändert hat. */
  activity: string | null;
  /** Aufgabe nach der Änderung: Titel und Fälligkeit, oder null, wenn nichts mehr fehlt. */
  followup: { title: string; dueOn: string } | null;
}

export function planProjectUpdate(
  data: Pick<Dataset, "projects" | "bauherren" | "parties" | "salespeople">,
  projectId: string,
  patch: ProjectPatch,
  today: string,
): ProjectUpdatePlan {
  const p = data.projects.find((x) => x.id === projectId);
  if (!p) throw new Error("Projekt nicht gefunden");
  const contact = data.bauherren.find((b) => b.projectId === projectId) ?? null;
  const parties = data.parties.filter((x) => x.projectId === projectId);
  const changed: string[] = [];

  // --- Projektfelder
  const project: Partial<ProjectFields> = {};
  const next: Project = { ...p };
  for (const key of Object.keys(patch.project ?? {}) as (keyof ProjectFields)[]) {
    // Die Nachricht zur Anfrage ist mehrzeilig: Zeilenumbrüche bleiben
    const value = key === "anfrageText" ? patch.project![key]?.trim() || null : clean(patch.project![key]);
    if (value === (p[key] ?? null)) continue;
    (project as Record<string, string | null>)[key] = value;
    (next as unknown as Record<string, string | null>)[key] = value;
    changed.push(FIELD_LABEL[key]);
  }
  // Andere Hausbaufirma: ein Verkäufer der alten Firma passt nicht mehr
  if (next.salespersonId && data.salespeople.find((s) => s.id === next.salespersonId)?.companyId !== next.companyId) {
    project.salespersonId = null;
    next.salespersonId = null;
    if (!changed.includes(FIELD_LABEL.salespersonId)) changed.push(FIELD_LABEL.salespersonId);
  }
  if (project.bauherrLabel === null) project.bauherrLabel = ""; // Pflichtfeld: leer wird unten als Fehler gemeldet
  const baubegleitung = patch.baubegleitung !== undefined && patch.baubegleitung !== (p.baubegleitung ?? true) ? patch.baubegleitung : undefined;
  if (baubegleitung !== undefined) changed.push("Baubegleitung");

  // --- Kontaktdaten
  const before: Required<BauherrInput> = {
    name: contact?.name ?? null,
    vorname: contact?.vorname ?? null,
    nachname: contact?.nachname ?? null,
    phone: contact?.phone ?? null,
    email: contact?.email ?? null,
    address: contact?.address ?? null,
    buildingAddress: contact?.buildingAddress ?? null,
    name2: contact?.name2 ?? null,
    vorname2: contact?.vorname2 ?? null,
    nachname2: contact?.nachname2 ?? null,
    phone2: contact?.phone2 ?? null,
    email2: contact?.email2 ?? null,
    address2: contact?.address2 ?? null,
    name3: contact?.name3 ?? null,
    vorname3: contact?.vorname3 ?? null,
    nachname3: contact?.nachname3 ?? null,
    phone3: contact?.phone3 ?? null,
    email3: contact?.email3 ?? null,
    name4: contact?.name4 ?? null,
    vorname4: contact?.vorname4 ?? null,
    nachname4: contact?.nachname4 ?? null,
    phone4: contact?.phone4 ?? null,
    email4: contact?.email4 ?? null,
    street: contact?.street ?? null,
    postalCode: contact?.postalCode ?? null,
    city: contact?.city ?? null,
    mobile: contact?.mobile ?? null,
    siteStreet: contact?.siteStreet ?? null,
    sitePostalCode: contact?.sitePostalCode ?? null,
    siteCity: contact?.siteCity ?? null,
    siteDistrict: contact?.siteDistrict ?? null,
    siteState: contact?.siteState ?? null,
  };
  let after = before;
  let bauherr: Required<BauherrInput> | null = null;
  if (patch.bauherr) {
    // Name aus Vorname und Nachname bilden, wo die Teile genannt sind
    const b = namenErgaenzen(patch.bauherr);
    after = {
      ...before,
      name: b.name === undefined ? before.name : clean(b.name),
      phone: clean(b.phone),
      email: clean(b.email),
      address: clean(b.address),
      buildingAddress: clean(b.buildingAddress),
    };
    // weitere Bauherren und getrennte Felder: nicht genannt = unverändert
    for (const k of OPTIONAL_BAUHERR) if (b[k] !== undefined) after[k] = clean(b[k]);
    // einzeilige Anschrift geändert, getrennte nicht genannt: abgeleitete Werte mitziehen
    const folge = folgeAnschrift(before, after);
    for (const k of Object.keys(folge) as (keyof typeof folge)[]) if (b[k] === undefined) after[k] = folge[k] ?? null;
    const diff = (Object.keys(BAUHERR_LABEL) as (keyof BauherrInput)[]).filter((k) => after[k] !== before[k]);
    if (diff.length) {
      bauherr = after;
      // Vorname und Nachname stehen über den Namen im Protokoll (nur geteilt, Name gleich: kein Eintrag)
      changed.push(...diff.filter((k) => !NAMENS_TEILE.has(k)).map((k) => BAUHERR_LABEL[k]));
    }
  }

  // --- Beteiligte
  const partyPatch: ProjectUpdatePlan["parties"] = {};
  const value = (x: ProjectParty): PartyValue => ({ name: x.name, contact: x.contact ?? null, address: x.address ?? null, phone: x.phone ?? null, mobile: x.mobile ?? null, email: x.email ?? null, fax: x.fax ?? null });
  const nextParty = new Map(parties.map((x) => [x.role, value(x)]));
  for (const role of Object.keys(patch.parties ?? {}) as PartyRole[]) {
    const cur = nextParty.get(role) ?? null;
    const raw = patch.parties![role];
    let want: PartyValue | null = null;
    if (raw && clean(raw.name)) {
      want = { name: clean(raw.name)!, contact: null, address: null, phone: null, mobile: null, email: null, fax: null };
      for (const f of PARTY_FIELDS) want[f] = raw[f] === undefined ? (cur?.[f] ?? null) : clean(raw[f]);
    }
    if (JSON.stringify(cur) === JSON.stringify(want)) continue;
    partyPatch[role] = want;
    if (want) nextParty.set(role, want);
    else nextParty.delete(role);
    changed.push(PARTY_LABEL[role]);
  }

  // ABM-Nr. nur prüfen, wenn sie sich ändert: ein alter Wert in anderem Format blockiert sonst jede andere Änderung
  const errors = validateProjectFields(
    { bauherrLabel: next.bauherrLabel ?? "", kind: next.kind, abmNr: "abmNr" in project ? next.abmNr : null, hausbauNr: next.hausbauNr ?? null, intakeMonth: next.intakeMonth, email: after.email },
    data.projects.filter((x) => x.id !== projectId),
  );

  const followup = followupForMissingInfo(
    {
      kind: next.kind,
      companyId: next.companyId,
      salespersonId: next.salespersonId,
      phone: after.phone,
      email: after.email,
      buildingAddress: after.buildingAddress,
      vermesser: nextParty.get("vermesser")?.name ?? null,
    },
    today,
  );

  return { errors, project, ...(baubegleitung !== undefined ? { baubegleitung } : {}), bauherr, parties: partyPatch, changed, activity: changed.length ? `Projektdaten geändert: ${changed.join(", ")}` : null, followup };
}
