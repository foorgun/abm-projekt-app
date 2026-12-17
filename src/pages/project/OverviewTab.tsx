import { useState, type FormEvent, type ReactNode } from "react";
import { Lock, Pencil } from "lucide-react";
import { AbmHinweise } from "../../components/AbmHinweise";
import { BaubegleitungField } from "../../components/BaubegleitungField";
import { BundeslandSelect } from "../../components/BundeslandSelect";
import { SelectOrCreate } from "../../components/SelectOrCreate";
import { useToast } from "../../components/Toast";
import { Button, Card, CardBody, CardHead, Field, IconButton, Input, Select } from "../../components/ui";
import { companyForAbm, suggestNummer } from "../../lib/abmNr";
import { bundeslandName, suggestBundesland } from "../../lib/bundesland";
import { isPilot } from "../../lib/appMode";
import { formatMonth } from "../../lib/format";
import { ortTauglich } from "../../../supabase/functions/standort-analyse/logic";
import { bauortEinzeln, bauzeile } from "../../lib/planungsprotokoll/daten";
import { PARTY_LABEL, planProjectUpdate } from "../../lib/projectEdit";
import { ANSCHRIFT2, NAMENS_FELDER, namenVorbelegen, WEITERE_BAUHERREN, weitereSichtbar } from "../../lib/weitereBauherren";
import { baubegleitungText } from "../../lib/projects";
import { followupKey, missingProjectInfo } from "../../lib/projectForm";
import type { ProjectPatch } from "../../lib/repo";
import { useData } from "../../lib/store";
import { CLASSIC_PARTY_ROLES, type BauherrContact, type Dataset, type PartyRole, type Project } from "../../lib/types";

/** Rollen aus Liste.docx. Die weiteren Rollen (Kellerbauer, Ämter, Versorger, Sachbearbeiter) pflegt der Reiter "Planungsprotokoll". */
const ROLES = CLASSIC_PARTY_ROLES as PartyRole[];

/** „89073 Ulm“ aus PLZ und Bauort; steht die PLZ schon im Bauort (ältere Projekte), bleibt er, wie er ist. */
function bauortZeile(plz: string | null | undefined, ort: string | null): string {
  const o = ort?.trim() ?? "";
  if (!plz?.trim() || /^\d{5}\b/.test(o)) return o;
  return o ? `${plz.trim()} ${o}` : plz.trim();
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dl-row">
      <dt>{label}</dt>
      <dd>{children || <span className="muted">–</span>}</dd>
    </div>
  );
}

/**
 * Speichert eine Änderung an den Projektdaten. Prüft vorher mit denselben Regeln wie das Repo und meldet,
 * wenn sich dadurch die Aufgabe "Fehlende Angaben nachfragen" erledigt.
 */
function useProjectSave(project: Project, data: Dataset, pilot = isPilot()) {
  const { mutate, today } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: ProjectPatch, onDone: () => void) {
    setError(null);
    const plan = planProjectUpdate(data, project.id, patch, today);
    const first = Object.values(plan.errors)[0];
    if (first) return setError(first);
    if (!plan.changed.length) return onDone();
    const openTask = data.tasks.some((t) => t.sourceKey === followupKey(project.id) && t.status === "offen");
    setBusy(true);
    const res = await mutate((r) => r.updateProject(project.id, patch));
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast("Gespeichert", "ok", openTask && !plan.followup && !pilot ? "Alle Angaben sind da: Aufgabe „Fehlende Angaben nachfragen“ erledigt." : `Geändert: ${plan.changed.join(", ")}`);
    onDone();
  }
  return { save, busy, error, clearError: () => setError(null) };
}

/** Kachel, die sich für Admin und Mitarbeiter in ein Formular umschalten lässt. */
function EditableCard({
  title,
  sub,
  canEdit,
  view,
  form,
}: {
  title: string;
  sub?: string;
  canEdit: boolean;
  view: ReactNode;
  form: (close: () => void) => ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <Card>
      <CardHead
        title={title}
        sub={sub}
        actions={
          canEdit && !editing ? (
            <IconButton size="sm" label={`${title} bearbeiten`} onClick={() => setEditing(true)}>
              <Pencil size={14} />
            </IconButton>
          ) : undefined
        }
      />
      <CardBody>{editing ? form(() => setEditing(false)) : view}</CardBody>
    </Card>
  );
}

function EditForm({ onSubmit, onCancel, onEdit, busy, error, children }: { onSubmit: () => void; onCancel: () => void; onEdit: () => void; busy: boolean; error: string | null; children: ReactNode }) {
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit();
  }
  return (
    <form className="edit-form" onSubmit={submit} noValidate onChange={onEdit} onKeyDown={(e) => e.key === "Escape" && !busy && onCancel()}>
      {children}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="edit-actions">
        <Button size="sm" onClick={onCancel} disabled={busy}>
          Abbrechen
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>
          {busy ? "Speichert …" : "Speichern"}
        </Button>
      </div>
    </form>
  );
}

/** Übersicht: Projektdaten und Projektbeteiligte (Felder wie in Liste.docx). Für Admin und Mitarbeiter bearbeitbar. */
export function OverviewTab({ project, data, contact, staff, pilot = false }: { project: Project; data: Dataset; contact: BauherrContact | null; staff: boolean; pilot?: boolean }) {
  const company = data.companies.find((c) => c.id === project.companyId);
  const bauort = bauortEinzeln(contact, project.location);
  const sales = data.salespeople.find((s) => s.id === project.salespersonId);
  const member = (id: string | null) => data.team.find((t) => t.id === id);
  const architect = member(project.architectId);
  const planer = member(project.planerId);
  const parties = data.parties.filter((p) => p.projectId === project.id);
  const missing = staff
    ? missingProjectInfo({
        kind: project.kind,
        companyId: project.companyId,
        salespersonId: project.salespersonId,
        phone: contact?.phone ?? null,
        email: contact?.email ?? null,
        buildingAddress: contact?.buildingAddress ?? null,
        vermesser: parties.find((x) => x.role === "vermesser")?.name ?? null,
      })
    : [];

  return (
    <div className="stack">
      {missing.length > 0 && (
        <p className="form-note" role="status">
          Noch offen: {missing.join(", ")}.{pilot ? " Über den Stift an der jeweiligen Kachel nachtragen." : " Sobald alles eingetragen ist, erledigt sich die Aufgabe „Fehlende Angaben nachfragen“ von selbst."}
        </p>
      )}
      <div className="grid-2 grid-top">
        <div className="stack">
          <EditableCard
            title="Projektbeteiligte"
            canEdit={staff}
            form={(close) => <PartiesForm project={project} data={data} onClose={close} />}
            view={
              <>
                <dl className="dl">
                  {/* ABM-Nr., Hausbau-Nr. und Bauherr stehen im Seitenkopf; hier nur, wenn die Hausbau-Nr. noch fehlt */}
                  {!project.hausbauNr && project.kind === "neubau" && <Row label="Hausbau-Nr.">{null}</Row>}
                  <Row label="Verkäufer">{sales ? `${sales.name}${company ? ` (${company.name})` : ""}` : null}</Row>
                </dl>
                <details className="dl-more">
                  <summary>
                    Weitere Beteiligte · {parties.filter((x) => ROLES.includes(x.role)).length} von {ROLES.length} eingetragen
                    {parties.some((x) => !ROLES.includes(x.role)) ? ` (+${parties.filter((x) => !ROLES.includes(x.role)).length} fürs Planungsprotokoll)` : ""}
                  </summary>
                  <dl className="dl">
                    {[...ROLES, ...parties.filter((x) => !ROLES.includes(x.role)).map((x) => x.role)].map((role) => {
                      const p = parties.find((x) => x.role === role);
                      return (
                        <Row key={role} label={PARTY_LABEL[role]}>
                          {p && (
                            <>
                              {p.name}
                              {(p.contact || p.phone || p.email) && <span className="cell-sub">{[p.contact, p.phone, p.email].filter((x, i, a) => x && a.indexOf(x) === i && !(i > 0 && p.contact?.includes(x))).join(" · ")}</span>}
                            </>
                          )}
                        </Row>
                      );
                    })}
                  </dl>
                </details>
              </>
            }
          />
          <EditableCard
            title="Kontakt Bauherr"
            canEdit={staff}
            form={(close) => <ContactForm project={project} data={data} contact={contact} onClose={close} />}
            view={
              // Admin und Mitarbeiter sehen die Kontaktdaten (oder dass noch keine eingetragen sind). Der Sperrhinweis gilt nur für Freiberufler.
              !staff ? (
                <p className="muted locked">
                  <Lock size={13} aria-hidden /> Kontaktdaten der Bauherren sind nur für Mitarbeiter sichtbar.
                </p>
              ) : contact ? (
                <BauherrenAnsicht contact={ohnePlatzhalter(contact, project)} projektName={project.bauherrOffen ? null : project.bauherrLabel} />
              ) : (
                <p className="muted">Noch keine Kontaktdaten eingetragen. Über den Stift oben rechts lassen sie sich nachtragen.</p>
              )
            }
          />
        </div>
        <EditableCard
          title="Projektdaten"
          canEdit={staff}
          form={(close) => <ProjectDataForm project={project} data={data} contact={contact} onClose={close} />}
          view={
            <>
            <dl className="dl">
              <Row label="Art">{project.kind === "bauvoranfrage" ? "Bauvoranfrage" : "Neubau"}</Row>
              {project.kind === "neubau" && <Row label={project.status === "anfrage" ? "Anfrage-Nr." : "ABM-Nr."}>{project.abmNr}</Row>}
              <Row label="Hausbaufirma">{company?.name}</Row>
              <Row label="Straße/Baugebiet">
                {staff ? (
                  bauort.strasse
                ) : (
                  <span className="muted locked">
                    <Lock size={12} aria-hidden /> nur für Mitarbeiter
                  </span>
                )}
              </Row>
              <Row label="Bauort">{bauortZeile(bauort.plz, project.location)}</Row>
              <Row label="Bundesland">{project.bundesland ? `${project.bundesland} · ${bundeslandName(project.bundesland) ?? ""}` : null}</Row>
              <Row label="Architekt">{architect ? `${architect.name}${architect.code ? ` (${architect.code})` : ""}` : null}</Row>
              <Row label="Planer">{planer ? `${planer.name}${planer.code ? ` (${planer.code})` : ""}` : null}</Row>
              {project.anfrageText && (
                <Row label="Nachricht zur Anfrage">
                  <span className="preline">{project.anfrageText}</span>
                </Row>
              )}
              <Row label="Eingang">{project.intakeMonth ? formatMonth(project.intakeMonth) : null}</Row>
              <Row label="Baubegleitung">{project.baubegleitung === false ? "Nein, Prozess endet bei der Baufreigabe" : baubegleitungText(project)}</Row>
            </dl>
            <details className="dl-more">
              <summary>Weitere Angaben{project.flurstueck || project.gemarkung ? "" : " · noch leer"}</summary>
              <dl className="dl">
                <Row label="Flurstück">{project.flurstueck}</Row>
                <Row label="Gemarkung">{project.gemarkung}</Row>
              </dl>
            </details>
            </>
          }
        />
      </div>
    </div>
  );
}

/** Kontaktdaten je Bauherr: Vorname und Nachname getrennt (ältere Einträge aus dem ganzen Namen geteilt). */
/**
 * Bauherr offen (Migration 0026): Projektname (Bauort) und der Platzhalter-Name "Bauherr noch offen" sind keine Namen von
 * Bauherr 1 und werden nicht in Vorname und Nachname geteilt. Bauherr 2 bis 4 bleiben unverändert.
 */
function ohnePlatzhalter<T extends { name?: string | null } | null | undefined>(contact: T, project: { bauherrOffen?: boolean }): T {
  if (!project.bauherrOffen || !contact) return contact;
  return { ...contact, name: null };
}

function BauherrenAnsicht({ contact, projektName }: { contact: BauherrContact; projektName: string | null }) {
  const namen = namenVorbelegen(contact, projektName);
  const tel = (x: string | null | undefined) => x && <a href={`tel:${x.replace(/[^\d+]/g, "")}`}>{x}</a>;
  const mail = (x: string | null | undefined) => x && <a href={`mailto:${x}`}>{x}</a>;
  const weitere = WEITERE_BAUHERREN.filter((b) => contact[b.name] || contact[b.phone] || contact[b.email] || (b.nr === 2 && contact[ANSCHRIFT2]));
  return (
    <div className="bauherren-ansicht">
      <section aria-label="Bauherr 1">
        <h3 className="bauherr-titel">Bauherr 1</h3>
        <dl className="dl">
          <Row label="Vorname">{namen.vorname}</Row>
          <Row label="Nachname">{namen.nachname}</Row>
          <Row label="Anschrift">{contact.address}</Row>
          <Row label="Telefon">{tel(contact.phone)}</Row>
          <Row label="E-Mail">{mail(contact.email)}</Row>
        </dl>
      </section>
      {weitere.map((b) => (
        <section key={b.nr} aria-label={b.label}>
          <h3 className="bauherr-titel">{b.label}</h3>
          <dl className="dl">
            <Row label="Vorname">{namen[b.vorname]}</Row>
            <Row label="Nachname">{namen[b.nachname]}</Row>
            {/* Eigene Anschrift nur, wenn eingetragen: sonst gilt die von Bauherr 1 (kein fehlender Wert) */}
            {b.nr === 2 && contact[ANSCHRIFT2] && <Row label="Anschrift">{contact[ANSCHRIFT2]}</Row>}
            <Row label="Telefon">{tel(contact[b.phone])}</Row>
            <Row label="E-Mail">{mail(contact[b.email])}</Row>
          </dl>
        </section>
      ))}
    </div>
  );
}

/** Einzelfelder des Bauorts aus dem Formular, dazu die Zeile „Straße, PLZ Ort“. Ein Ort mit PLZ davor (ältere Projekte) zählt ohne sie. */
function bauortFelderAus(strasse: string, plz: string, ort: string) {
  const o = ort.trim().replace(/^\d{5}\s+/, "");
  return {
    siteStreet: strasse.trim() || null,
    sitePostalCode: plz.trim() || null,
    siteCity: ortTauglich(o) ? o : null,
    buildingAddress: bauzeile(strasse, plz, o),
  };
}

const contactOf = (c: BauherrContact | null) => ({ name: c?.name ?? null, phone: c?.phone ?? null, email: c?.email ?? null, address: c?.address ?? null, buildingAddress: c?.buildingAddress ?? null });

function PartiesForm({ project, data, onClose }: { project: Project; data: Dataset; onClose: () => void }) {
  const { mutate } = useData();
  const { save, busy, error, clearError } = useProjectSave(project, data);
  const current = data.parties.filter((p) => p.projectId === project.id);
  const [v, setV] = useState({
    hausbauNr: project.hausbauNr ?? "",
    salespersonId: project.salespersonId ?? "",
  });
  const [parties, setParties] = useState(() => Object.fromEntries(ROLES.map((r) => [r, { name: current.find((x) => x.role === r)?.name ?? "", contact: current.find((x) => x.role === r)?.contact ?? "" }])) as Record<PartyRole, { name: string; contact: string }>);
  const salespeople = data.salespeople.filter((s) => s.companyId === project.companyId);
  const surveyors = [...new Set(data.parties.filter((p) => p.role === "vermesser").map((p) => p.name))].sort((a, b) => a.localeCompare(b, "de"));
  const id = `pf-${project.id}`;

  function submit() {
    void save(
      {
        project: { hausbauNr: v.hausbauNr, salespersonId: v.salespersonId || null },
        parties: Object.fromEntries(ROLES.map((r) => [r, parties[r].name.trim() ? { name: parties[r].name, contact: parties[r].contact || null } : null])),
      },
      onClose,
    );
  }

  return (
    <EditForm onSubmit={submit} onCancel={onClose} onEdit={clearError} busy={busy} error={error}>
      <Field label="Hausbau-Nr." htmlFor={`${id}-hb`} hint={project.kind === "neubau" ? "Die ABM-Nr. steht unter „Projektdaten“ bei der Hausbaufirma." : undefined}>
        <Input id={`${id}-hb`} value={v.hausbauNr} onChange={(e) => setV({ ...v, hausbauNr: e.target.value })} placeholder="HB-26118" autoFocus />
      </Field>
      {project.kind === "neubau" && (
        <Field label="Verkäufer" htmlFor={`${id}-sales`} hint={project.companyId ? undefined : "Erst unter „Projektdaten“ die Hausbaufirma wählen."}>
          <SelectOrCreate
            id={`${id}-sales`}
            value={v.salespersonId}
            emptyLabel={project.companyId ? "Noch offen" : "Erst Hausbaufirma wählen"}
            disabled={!project.companyId}
            options={salespeople.map((s) => ({ value: s.id, label: s.name }))}
            onChange={(x) => setV((old) => ({ ...old, salespersonId: x }))}
            onCreate={async (name) => {
              const res = await mutate((r) => r.createSalesperson(project.companyId!, name));
              if (!res.ok) throw new Error(res.error);
              return res.value.id;
            }}
            canCreate
            createPlaceholder="Name des Verkäufers"
          />
        </Field>
      )}
      <datalist id={`${id}-surveyors`}>
        {surveyors.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {ROLES.map((role) => (
        <div className="dialog-row" key={role}>
          <Field label={PARTY_LABEL[role]} htmlFor={`${id}-${role}`}>
            <Input
              id={`${id}-${role}`}
              value={parties[role].name}
              list={role === "vermesser" ? `${id}-surveyors` : undefined}
              onChange={(e) => setParties({ ...parties, [role]: { ...parties[role], name: e.target.value } })}
              placeholder="Firma"
              autoComplete="off"
            />
          </Field>
          <Field label={`Kontakt ${PARTY_LABEL[role]}`} htmlFor={`${id}-${role}-k`}>
            <Input
              id={`${id}-${role}-k`}
              value={parties[role].contact}
              onChange={(e) => setParties({ ...parties, [role]: { ...parties[role], contact: e.target.value } })}
              placeholder="Telefon oder E-Mail der Firma"
              autoComplete="off"
            />
          </Field>
        </div>
      ))}
    </EditForm>
  );
}

function ProjectDataForm({ project, data, contact, onClose }: { project: Project; data: Dataset; contact: BauherrContact | null; onClose: () => void }) {
  const { mutate, today } = useData();
  const { save, busy, error, clearError } = useProjectSave(project, data);
  const [start] = useState(() => bauortEinzeln(contact, project.location));
  const [v, setV] = useState({
    abmNr: project.abmNr ?? "",
    companyId: project.companyId ?? "",
    // Straße und PLZ des Bauorts einzeln (Versorger-, Behörden- und Schornsteinfegersuche brauchen sie getrennt). Stehen sie nur in
    // der alten Bauadresse-Zeile, werden sie daraus vorbelegt: als echte Werte, nicht als graue Platzhalter
    siteStreet: start.strasse ?? "",
    sitePostalCode: start.plz ?? "",
    location: project.location ?? "",
    bundesland: project.bundesland ?? "",
    architectId: project.architectId ?? "",
    planerId: project.planerId ?? "",
    intakeMonth: project.intakeMonth?.slice(0, 7) ?? "",
    baubetreuung: project.baubetreuung ?? "",
    anfrageText: project.anfrageText ?? "",
    baubegleitung: project.baubegleitung ?? true,
    flurstueck: project.flurstueck ?? "",
    gemarkung: project.gemarkung ?? "",
  });
  const architects = data.team.filter((t) => t.role === "architekt");
  const planers = data.team.filter((t) => t.role === "planer");
  const id = `pd-${project.id}`;
  // Bundesland leer: Vorschlag aus dem Bauort (Landesname oder PLZ beim Bauherrn, sonst PLZ im Feld Bauort), änderbar
  const [blTouched, setBlTouched] = useState(Boolean(project.bundesland));
  const blSuggestion = suggestBundesland({ siteState: contact?.siteState, sitePostalCode: v.sitePostalCode, location: v.location });
  const bundesland = blTouched ? v.bundesland : (blSuggestion ?? "");
  const others = data.projects.filter((x) => x.id !== project.id);
  // Anfragen: Anfrage-Nummer A-<Kürzel>-<Nummer> (Migration 0027)
  const nummerOf = (companyId: string) => suggestNummer(data.companies.find((c) => c.id === companyId), others, project.status === "anfrage");
  const suggestion = nummerOf(v.companyId);
  /** Firma gewählt: leere ABM-Nr. (oder der letzte Vorschlag) wird mit der nächsten Nummer der Firma vorbelegt */
  const chooseCompany = (companyId: string) =>
    setV((old) => {
      const auto = !old.abmNr.trim() || old.abmNr === nummerOf(old.companyId);
      return { ...old, companyId, ...(auto ? { abmNr: nummerOf(companyId) } : {}) };
    });
  /** ABM-Nr. eingegeben: fehlt die Firma, wird sie aus dem Nummernkreis vorgeschlagen */
  const typeAbm = (abmNr: string) =>
    setV((old) => {
      const match = !old.companyId ? companyForAbm(abmNr, data.companies) : null;
      return { ...old, abmNr, ...(match ? { companyId: match.id } : {}) };
    });
  const create = async <T extends { id: string }>(fn: Parameters<typeof mutate<T>>[0]) => {
    const res = await mutate(fn);
    if (!res.ok) throw new Error(res.error);
    return res.value.id;
  };

  function submit() {
    const bauortGeaendert = v.siteStreet.trim() !== (start.strasse ?? "") || v.sitePostalCode.trim() !== (start.plz ?? "") || v.location.trim() !== (project.location ?? "").trim();
    void save(
      {
        project: {
          ...(project.kind === "neubau" ? { companyId: v.companyId || null, abmNr: v.abmNr } : {}),
          location: v.location,
          bundesland: bundesland || null,
          architectId: v.architectId || null,
          planerId: v.planerId || null,
          intakeMonth: v.intakeMonth ? `${v.intakeMonth}-01` : null,
          baubetreuung: v.baubetreuung,
          anfrageText: v.anfrageText,
          flurstueck: v.flurstueck,
          gemarkung: v.gemarkung,
        },
        baubegleitung: v.baubegleitung,
        // Der Bauort gehört zu den Kontaktdaten: die übrigen Felder bleiben, wie sie sind. Nur wenn Straße, PLZ oder Ort geändert
        // sind, werden die Einzelfelder geschrieben und die Zeile „Straße, PLZ Ort“ (Posteingang, Dublettenprüfung) neu gebildet
        bauherr: { ...contactOf(contact), ...(bauortGeaendert ? bauortFelderAus(v.siteStreet, v.sitePostalCode, v.location) : {}) },
      },
      onClose,
    );
  }

  return (
    <EditForm onSubmit={submit} onCancel={onClose} onEdit={clearError} busy={busy} error={error}>
      {project.kind === "neubau" && (
        <Field label="Hausbaufirma" htmlFor={`${id}-company`} hint={v.companyId !== (project.companyId ?? "") && project.salespersonId ? "Der bisherige Verkäufer wird ausgetragen, weil er zur alten Firma gehört." : undefined}>
          <SelectOrCreate
            id={`${id}-company`}
            value={v.companyId}
            emptyLabel="Noch offen"
            options={data.companies.map((c) => ({ value: c.id, label: c.name }))}
            onChange={chooseCompany}
            onCreate={(name) => create((r) => r.createCompany(name))}
            canCreate
            createPlaceholder="Name der Hausbaufirma"
          />
        </Field>
      )}
      {project.kind === "neubau" && (
        <Field label={project.status === "anfrage" ? "Anfrage-Nr." : "ABM-Nr."} htmlFor={`${id}-abm`}>
          <Input
            id={`${id}-abm`}
            value={v.abmNr}
            onChange={(e) => typeAbm(e.target.value)}
            placeholder={project.status === "anfrage" ? "z. B. A-SH-12" : "z. B. 8161-1588"}
            inputMode={project.status === "anfrage" ? "text" : "numeric"}
            autoComplete="off"
          />
          <AbmHinweise abmNr={v.abmNr} companyId={v.companyId} companies={data.companies} onUseCompany={(c) => chooseCompany(c.id)} />
          {suggestion && v.abmNr === suggestion && v.abmNr !== project.abmNr && <span className="field-hint">Vorschlag: nächste freie {project.status === "anfrage" ? "Anfrage-Nummer" : "Nummer"} dieser Hausbaufirma, änderbar.</span>}
        </Field>
      )}
      <Field label="Straße/Baugebiet" htmlFor={`${id}-str`}>
        <Input id={`${id}-str`} value={v.siteStreet} onChange={(e) => setV({ ...v, siteStreet: e.target.value })} placeholder="z. B. Lindenweg 4 oder Baugebiet Nord" autoComplete="off" />
      </Field>
      <div className="dialog-row dialog-row-plz">
        <Field label="Bauort PLZ" htmlFor={`${id}-plz`} hint="Fürs Planungsprotokoll nötig.">
          <Input
            id={`${id}-plz`}
            value={v.sitePostalCode}
            onChange={(e) => setV({ ...v, sitePostalCode: e.target.value })}
            placeholder="89073"
            inputMode="numeric"
            maxLength={5}
            autoComplete="off"
          />
        </Field>
        <Field label="Bauort" htmlFor={`${id}-ort`}>
          <Input id={`${id}-ort`} value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} placeholder="z. B. Ulm" />
        </Field>
        <Field label="Bundesland" htmlFor={`${id}-bl`} hint={!blTouched && blSuggestion ? "Vorschlag aus der PLZ bzw. dem Land des Bauorts, änderbar." : undefined}>
          <BundeslandSelect
            id={`${id}-bl`}
            value={bundesland}
            onChange={(x) => {
              setBlTouched(true);
              setV((old) => ({ ...old, bundesland: x }));
            }}
          />
        </Field>
      </div>
      <div className="dialog-row">
        <Field label="Eingangsmonat" htmlFor={`${id}-month`}>
          <Input id={`${id}-month`} type="month" value={v.intakeMonth} max={today.slice(0, 7)} onChange={(e) => setV({ ...v, intakeMonth: e.target.value })} />
        </Field>
      </div>
      <div className="dialog-row">
        <Field label="Architekt" htmlFor={`${id}-arch`}>
          <SelectOrCreate
            id={`${id}-arch`}
            value={v.architectId}
            emptyLabel="Noch offen"
            options={architects.map((t) => ({ value: t.id, label: t.code ? `${t.code} (${t.name})` : t.name }))}
            onChange={(x) => setV((old) => ({ ...old, architectId: x }))}
            onCreate={(name) => create((r) => r.createTeamMember(name, "architekt"))}
            canCreate
            createPlaceholder="Name des Architekten"
          />
        </Field>
        <Field label="Planer" htmlFor={`${id}-planer`}>
          <Select id={`${id}-planer`} value={v.planerId} onChange={(e) => setV({ ...v, planerId: e.target.value })} options={[{ value: "", label: "Noch offen" }, ...planers.map((t) => ({ value: t.id, label: t.name }))]} />
        </Field>
      </div>
      {(project.status === "anfrage" || project.anfrageText) && (
        <Field label="Nachricht zur Anfrage" htmlFor={`${id}-anfrage`}>
          <textarea id={`${id}-anfrage`} className="input textarea" rows={6} value={v.anfrageText} onChange={(e) => setV({ ...v, anfrageText: e.target.value })} />
        </Field>
      )}
      <BaubegleitungField
        name={`${id}-baubegleitung`}
        value={v.baubegleitung}
        onChange={(baubegleitung) => setV((old) => ({ ...old, baubegleitung }))}
        detail={{ value: v.baubetreuung, onChange: (baubetreuung) => setV((old) => ({ ...old, baubetreuung })) }}
      />
      <div className="dialog-row">
        <Field label="Flurstück" htmlFor={`${id}-flst`}>
          <Input id={`${id}-flst`} value={v.flurstueck} onChange={(e) => setV({ ...v, flurstueck: e.target.value })} placeholder="z. B. 412/3" autoComplete="off" />
        </Field>
        <Field label="Gemarkung" htmlFor={`${id}-gem`}>
          <Input id={`${id}-gem`} value={v.gemarkung} onChange={(e) => setV({ ...v, gemarkung: e.target.value })} autoComplete="off" />
        </Field>
      </div>
    </EditForm>
  );
}

function ContactForm({ project, data, contact, onClose }: { project: Project; data: Dataset; contact: BauherrContact | null; onClose: () => void }) {
  const { save, busy, error, clearError } = useProjectSave(project, data);
  // Vorname und Nachname: gespeichert oder (ältere Einträge) aus dem Namen vorgeschlagen; Nachname 1 ohne Namen = Projektname
  // Bauherr offen: der Projektname ist der Bauort, kein Nachname (Migration 0026)
  const [start] = useState(() => namenVorbelegen(ohnePlatzhalter(contact, project), project.bauherrOffen ? null : project.bauherrLabel));
  const [v, setV] = useState({
    ...start,
    address: contact?.address ?? "",
    address2: contact?.address2 ?? "",
    phone: contact?.phone ?? "",
    email: contact?.email ?? "",
    phone2: contact?.phone2 ?? "",
    email2: contact?.email2 ?? "",
    phone3: contact?.phone3 ?? "",
    email3: contact?.email3 ?? "",
    phone4: contact?.phone4 ?? "",
    email4: contact?.email4 ?? "",
  });
  // Bauherr 2 steht hier immer im Formular; Bauherr 3 und 4 erst auf Wunsch oder wenn eingetragen
  const [weitereAngefordert, setWeitereAngefordert] = useState(1);
  const weitere = weitereSichtbar(v, weitereAngefordert);
  // Eigene Anschrift für Bauherr 2: selten, deshalb erst auf Wunsch
  const [anschrift2Angefordert, setAnschrift2Angefordert] = useState(false);
  const anschrift2 = anschrift2Angefordert || Boolean(v.address2);
  const id = `pc-${project.id}`;

  function submit() {
    // Der Name wird immer aus Vorname und Nachname gebildet: ältere Einträge ("Familie Hoffmann") werden dabei umgestellt
    const namen = Object.fromEntries(NAMENS_FELDER.flatMap((f) => [[f.vorname, v[f.vorname]], [f.nachname, v[f.nachname]]]));
    // Der Nachname von Bauherr 1 ist der Projektname: geändert, ändert er ihn mit
    const projektName = v.nachname.trim() !== start.nachname.trim() ? { project: { bauherrLabel: v.nachname } } : {};
    void save(
      {
        ...projektName,
        // Die Bauadresse steht in der Kachel "Projektdaten" und bleibt hier unverändert
        bauherr: { ...namen, address: v.address, phone: v.phone, email: v.email, buildingAddress: contact?.buildingAddress ?? null, phone2: v.phone2, email2: v.email2, address2: v.address2, phone3: v.phone3, email3: v.email3, phone4: v.phone4, email4: v.email4 },
      },
      onClose,
    );
  }

  const bauherr1 = { nr: 1, label: "Bauherr 1", vorname: "vorname", nachname: "nachname", phone: "phone", email: "email" } as const;
  return (
    <EditForm onSubmit={submit} onCancel={onClose} onEdit={clearError} busy={busy} error={error}>
      {[bauherr1, ...WEITERE_BAUHERREN.slice(0, weitere)].map((b) => (
        <div key={b.nr} className="bauherr-block" role="group" aria-labelledby={`${id}-bh${b.nr}`}>
          <h3 className="bauherr-titel" id={`${id}-bh${b.nr}`}>
            {b.label}
          </h3>
          <div className="dialog-row">
            <Field label="Vorname" htmlFor={`${id}-vorname${b.nr}`}>
              <Input id={`${id}-vorname${b.nr}`} value={v[b.vorname]} onChange={(e) => setV({ ...v, [b.vorname]: e.target.value })} autoComplete="off" autoFocus={b.nr === 1} />
            </Field>
            <Field label={b.nr === 1 ? "Nachname *" : "Nachname"} htmlFor={`${id}-nachname${b.nr}`} hint={b.nr === 1 ? "Ist der Projektname." : undefined}>
              <Input id={`${id}-nachname${b.nr}`} value={v[b.nachname]} onChange={(e) => setV({ ...v, [b.nachname]: e.target.value })} autoComplete="off" />
            </Field>
          </div>
          <div className="dialog-row">
            <Field label="Telefon" htmlFor={`${id}-tel${b.nr}`}>
              <Input id={`${id}-tel${b.nr}`} type="tel" value={v[b.phone]} onChange={(e) => setV({ ...v, [b.phone]: e.target.value })} autoComplete="off" />
            </Field>
            <Field label="E-Mail" htmlFor={`${id}-mail${b.nr}`}>
              <Input id={`${id}-mail${b.nr}`} type="email" value={v[b.email]} onChange={(e) => setV({ ...v, [b.email]: e.target.value })} autoComplete="off" />
            </Field>
          </div>
          {b.nr === 1 && (
            <Field label="Anschrift" htmlFor={`${id}-addr`}>
              <Input id={`${id}-addr`} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} placeholder="Straße, PLZ Ort" autoComplete="off" />
            </Field>
          )}
          {b.nr === 2 &&
            (anschrift2 ? (
              <Field label="Anschrift" htmlFor={`${id}-addr2`} hint="Nur, wenn Bauherr 2 nicht bei Bauherr 1 wohnt.">
                <Input id={`${id}-addr2`} value={v.address2} onChange={(e) => setV({ ...v, address2: e.target.value })} placeholder="Straße, PLZ Ort" autoComplete="off" />
              </Field>
            ) : (
              <button type="button" className="hint-action form-more" onClick={() => setAnschrift2Angefordert(true)}>
                Eigene Anschrift für Bauherr 2
              </button>
            ))}
        </div>
      ))}
      {weitere < WEITERE_BAUHERREN.length && (
        <button type="button" className="hint-action form-more" onClick={() => setWeitereAngefordert(weitere + 1)}>
          {WEITERE_BAUHERREN[weitere].hinzufuegen}
        </button>
      )}
    </EditForm>
  );
}
