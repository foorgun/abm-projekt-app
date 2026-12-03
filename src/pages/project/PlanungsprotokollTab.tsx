import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Download, FileCheck2, FilePen, FileText, Search, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useToast } from "../../components/Toast";
import { BauvorhabenAngaben } from "./BauvorhabenAngaben";
import { StandortAngaben } from "./StandortAngaben";
import { VersorgerVorschlag } from "./VersorgerVorschlag";
import { HAERTE_LABEL, HAERTE_THEMA } from "../../lib/planungsprotokoll/versorger";
import { VertragNachtraeglich } from "./VertragNachtraeglich";
import { ClaytonAuftrag } from "./ClaytonAuftrag";
import { Button, Card, CardBody, CardHead, DataTable, Dialog, EmptyState, Field, Input, Pill, Select, type Column } from "../../components/ui";
import { formatDate } from "../../lib/format";
import { BAUSEITS, ERDBAU_UNBEKANNT, protokollDaten, splitAnschrift } from "../../lib/planungsprotokoll/daten";
import { dateiSpeichern, protokollErzeugen } from "../../lib/planungsprotokoll/erzeugen";
import { bauortPlzFehlt, bauortSchluessel, seite1Ermitteln, seite1Offen, type Seite1Ergebnis } from "../../lib/planungsprotokoll/seite1";
import { bauadresseFuerSuche, kontaktAusDetails, QUELLE_HINWEIS, type Kandidat, type Passt, type SuchAntwort } from "../../lib/planungsprotokoll/schornsteinfeger";
import { PROTOKOLL_ORDNER, VARIANTE_LABEL, VORLAGEN, VORLAGEN_LISTE, vorlageFuerFirma } from "../../lib/planungsprotokoll/vorlagen";
import { offenAnzahl, offenePunkte, ORT_TEXT, type OffenOrt, type OffenerPunkt } from "../../lib/planungsprotokoll/offen";
import { feldStand } from "../../lib/planungsprotokoll/zuordnung";
import { PARTY_LABEL } from "../../lib/projectEdit";
import type { PartyInput, ProjectPatch } from "../../lib/repo";
import { useSession } from "../../lib/session";
import { useData } from "../../lib/store";
import type { BauherrContact, Dataset, PartyRole, Planungsprotokoll, Project, ProtokollVariante, ProtokollVorlage } from "../../lib/types";

/** Beteiligte, die das Protokoll auf Seite 1 abfragt, in der Reihenfolge der Vorlagen. Gas und Fernwärme bleiben im Protokoll leer. */
const ROLLEN: PartyRole[] = ["vermesser", "baugrundgutachter", "erdbauer", "kellerbauer", "gemeinde", "bauamt", "schornsteinfeger", "strom", "wasser", "abwasser", "sonstige"];
/** Fax fragt nur Schwabenhaus ab, und nur bei Gemeinde und Bauamt. */
const MIT_FAX: PartyRole[] = ["gemeinde", "bauamt"];

type Kontaktfelder = { name: string; address: string; phone: string; mobile: string; email: string; fax: string };
const LEER: Kontaktfelder = { name: "", address: "", phone: "", mobile: "", email: "", fax: "" };

/**
 * Reiter "Planungsprotokoll" (nur Admin und Mitarbeiter): Seite 1 der Vorlage der Hausbaufirma automatisch befüllen,
 * als bearbeitbare oder flache Fassung im Projektordner ablegen, Fassungen auflisten. Darunter die Angaben, die nur das
 * Protokoll braucht (weitere Beteiligte, getrennte Anschrift und Bauort), alles optional.
 */
export function PlanungsprotokollTab({ project, data, contact }: { project: Project; data: Dataset; contact: BauherrContact | null }) {
  const { repo, mutate } = useData();
  const { user } = useSession();
  const toast = useToast();
  const company = data.companies.find((c) => c.id === project.companyId);
  const auto = vorlageFuerFirma(company?.name);
  const versionen = data.planungsprotokolle.filter((p) => p.projectId === project.id);
  const [wahl, setWahl] = useState<ProtokollVorlage | "">(versionen[0]?.vorlage ?? "");
  const vorlage: ProtokollVorlage | null = auto ?? (wahl || null);
  const [busy, setBusy] = useState<ProtokollVariante | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [fuellt, setFuellt] = useState(false);
  // Ergebnis der Suche und Fehlermeldungen stehen in einem Fenster, nicht mehr unter den Knöpfen (Wunsch ABM 03.12.2026)
  const [zeigt, setZeigt] = useState(false);
  // Dateiname des zuletzt erstellten Protokolls (für das Fenster)
  const [erstellt, setErstellt] = useState<string | null>(null);
  // Bericht der letzten Suche: bleibt beim Wechsel des Reiters und beim Neuladen sichtbar (je Projekt, nur in diesem Tab)
  const berichtKey = `abm-seite1-${project.id}`;
  const [bericht, setBerichtState] = useState<Seite1Bericht | null>(() => berichtLesen(berichtKey));
  const setBericht = (b: Seite1Bericht | null) => {
    setBerichtState(b);
    try {
      if (b) sessionStorage.setItem(berichtKey, JSON.stringify(b));
      else sessionStorage.removeItem(berichtKey);
    } catch {
      // ohne Speicher (z. B. privater Modus) nur bis zum Verlassen des Reiters
    }
  };

  // Suche nach allem, was auf Seite 1 fehlt: alle Suchen zugleich, Treffer nur in leere Rollen, sofort gespeichert. Sie läuft
  // nur innerhalb von „Planungsprotokoll erstellen“ (Wunsch ABM 03.12.2026: ein Knopf); das Ergebnis steht danach im Fenster.
  async function suchen(): Promise<Seite1Bericht | null> {
    if (fuellt) return null;
    setFuellt(true);
    setBericht(null);
    const am = new Date().toISOString();
    // Mit dieser Bauadresse wurde gesucht: Ändert sie sich, sucht „Planungsprotokoll erstellen“ noch einmal
    const adresse = bauortSchluessel(data, project.id);
    const merken = (b: Seite1Bericht) => {
      setBericht(b);
      return b;
    };
    try {
      const e = await seite1Ermitteln(repo, data, project.id);
      // Getrennt speichern: scheitern die Standortangaben, sind die Beteiligten trotzdem im Projekt
      const offen = [...e.offen];
      let eingetragen = e.eingetragen;
      if (Object.keys(e.parties).length || e.bauortPlz) {
        // Die ermittelte PLZ des Bauorts geht mit den Beteiligten in einem Schritt ins Projekt; die übrigen Kontaktfelder bleiben
        const bauherr = e.bauortPlz ? { phone: contact?.phone ?? null, email: contact?.email ?? null, address: contact?.address ?? null, buildingAddress: contact?.buildingAddress ?? null, sitePostalCode: e.bauortPlz } : undefined;
        const res = await mutate((r) => r.updateProject(project.id, { parties: e.parties, ...(bauherr ? { bauherr } : {}) }));
        if (!res.ok) {
          eingetragen = e.standort ? eingetragen.filter(istStandortZeile) : [];
          offen.unshift(`Beteiligte nicht gespeichert: ${res.error}`);
        }
      }
      if (e.standort) {
        const standort = e.standort;
        const res = await mutate((r) => r.saveStandortAngaben(project.id, standort));
        if (!res.ok) {
          eingetragen = eingetragen.filter((x) => !istStandortZeile(x));
          offen.unshift(`Standortangaben nicht gespeichert: ${res.error}`);
        }
      }
      if (offen.length !== e.offen.length) return merken({ am, eingetragen, offen, adresse });
      return merken({ am, eingetragen: e.eingetragen, offen: e.offen, adresse });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      return merken({ am, eingetragen: [], offen: [`Suche abgebrochen: ${m}`], adresse });
    } finally {
      setFuellt(false);
    }
  }

  const daten = useMemo(() => protokollDaten(data, project.id), [data, project.id]);
  const stand = vorlage ? feldStand(vorlage, daten) : null;
  // Was im Protokoll leer bleibt, obwohl die App es befüllen könnte: immer aus dem aktuellen Stand, damit die Liste im Fenster
  // schrumpft, sobald etwas ergänzt ist
  const angaben = data.standortAngaben.find((x) => x.projectId === project.id)?.angaben;
  const offen = useMemo(() => (vorlage ? offenePunkte(vorlage, daten, angaben, bericht?.offen ?? []) : null), [vorlage, daten, angaben, bericht]);

  // Ein Klick: Fehlt noch etwas, das die Suche liefern kann, läuft sie zuerst (einmal je Sitzung und Bauadresse, damit ein nicht
  // auffindbarer Versorger nicht bei jedem Erstellen eine neue Websuche kostet; `neuSuchen` erzwingt sie aus dem Fenster heraus).
  // Ohne PLZ des Bauorts entsteht kein Protokoll: Ohne sie bleiben Versorger, Schornsteinfeger und Standortwerte leer.
  async function erzeugen(variante: ProtokollVariante, neuSuchen = false) {
    if (!vorlage || busy) return;
    setBusy(variante);
    setFehler(null);
    setErstellt(null);
    setZeigt(false);
    // Das Fenster öffnet am Ende, wenn es etwas zu melden gibt: kein Protokoll, oder Angaben, die leer geblieben sind
    let oeffnen = false;
    const melden = (m: string) => {
      oeffnen = true;
      setFehler(m);
    };
    try {
      let stand = data;
      let suche = bericht;
      if ((neuSuchen || !bericht || bericht.adresse !== bauortSchluessel(data, project.id)) && seite1Offen(data, project.id)) {
        suche = await suchen();
        // `data` aus diesem Aufruf ist der Stand vor der Suche: für das PDF frisch laden
        stand = await repo.load(user);
      }
      const plzFehlt = bauortPlzFehlt(stand, project.id);
      if (plzFehlt) return melden(plzFehlt);
      const datei = await protokollErzeugen(repo, stand, project, vorlage, variante);
      const res = await mutate((r) => r.savePlanungsprotokoll({ projectId: project.id, vorlage, variante, fileName: datei.fileName, blob: datei.blob }));
      if (!res.ok) return melden(res.error);
      setErstellt(datei.fileName);
      const fehlt = offenAnzahl(offenePunkte(vorlage, protokollDaten(stand, project.id), stand.standortAngaben.find((x) => x.projectId === project.id)?.angaben, suche?.offen ?? []));
      oeffnen = fehlt > 0;
      toast(variante === "flach" ? "Flache Fassung erstellt" : "Planungsprotokoll erstellt", "ok", `${datei.fileName} liegt im Ordner „${PROTOKOLL_ORDNER}“.${fehlt ? ` ${fehlt} ${fehlt === 1 ? "Angabe fehlt" : "Angaben fehlen"} noch.` : ""}`);
    } catch (e) {
      melden(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      if (oeffnen) setZeigt(true);
    }
  }

  // Aus dem Fenster zur Karte springen, in der sich die Angabe ergänzen lässt
  const springen = (ort: OffenOrt) => {
    setZeigt(false);
    if (ort !== "uebersicht") setTimeout(() => document.getElementById(`pp-${ort}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const fehlt = offen ? offenAnzahl(offen) : 0;

  return (
    <div className="stack">
      <Card>
        <CardHead title="Planungsprotokoll" sub="Ein Klick: Die App sucht Behörden, Versorger und Standortwerte, füllt Seite 1 und die Kreuze und zeigt, was noch fehlt. Planungsentscheidungen füllt ihr wie bisher im PDF aus." icon={<FileText size={16} />} />
        <CardBody>
          <div className="pp-start">
            {auto ? (
              <p className="pp-vorlage">
                Vorlage: <strong>{VORLAGEN[auto].label}</strong> <span className="muted">(nach Hausbaufirma)</span>
              </p>
            ) : (
              <Field label="Vorlage" htmlFor="pp-vorlage" hint={company ? `Zu „${company.name}“ gibt es keine Vorlage: bitte wählen.` : "Keine Hausbaufirma eingetragen: bitte wählen."}>
                <Select
                  id="pp-vorlage"
                  value={wahl}
                  onChange={(e) => setWahl(e.target.value as ProtokollVorlage | "")}
                  options={[{ value: "", label: "Vorlage wählen" }, ...VORLAGEN_LISTE.map((v) => ({ value: v.key, label: v.label }))]}
                />
              </Field>
            )}
            {stand && (
              <p className="pp-stand" role="status">
                Vorbefüllt: <strong>{stand.gefuellt}</strong> von {stand.gesamt} Feldern bekommen einen Wert.
                {!data.buero?.name && (
                  <span className="muted">
                    {" "}
                    Die Bürodaten fehlen noch{user.role === "admin" ? (
                      <>
                        {" "}
                        (<Link to="/einstellungen">Einstellungen</Link>)
                      </>
                    ) : (
                      " (trägt ein Admin in den Einstellungen ein)"
                    )}
                    .
                  </span>
                )}
              </p>
            )}
            <div className="pp-actions">
              <Button variant="primary" icon={<FilePen size={15} />} disabled={!vorlage || !!busy} onClick={() => void erzeugen("bearbeitbar")}>
                {busy === "bearbeitbar" ? (fuellt ? "Sucht fehlende Angaben … (bis zu einer Minute)" : "Wird erstellt …") : "Planungsprotokoll erstellen"}
              </Button>
              <Button icon={<FileCheck2 size={15} />} disabled={!vorlage || !!busy} onClick={() => void erzeugen("flach")}>
                {busy === "flach" ? (fuellt ? "Sucht fehlende Angaben … (bis zu einer Minute)" : "Wird erstellt …") : "Flache Fassung erstellen"}
              </Button>
            </div>
            {!busy && (fehler || (erstellt && fehlt > 0)) && (
              <p className="pp-letzte" role="status">
                <span>{fehler ? "Kein Protokoll erstellt." : `Erstellt. ${fehlt} ${fehlt === 1 ? "Angabe fehlt" : "Angaben fehlen"} noch.`}</span>
                <Button size="sm" onClick={() => setZeigt(true)}>
                  Anzeigen
                </Button>
              </p>
            )}
            <p className="field-hint">
              „Bearbeitbar“: Die Felder bleiben im PDF ausfüllbar. „Flache Fassung“: Die Werte sind eingebrannt, zum Versand. Jede Fassung wird neu im Ordner „{PROTOKOLL_ORDNER}“ abgelegt, nichts wird überschrieben.
            </p>
          </div>
        </CardBody>
      </Card>

      {zeigt && (fehler || offen) && (
        <Dialog
          title={fehler ? "Kein Protokoll erstellt" : fehlt ? `Protokoll erstellt, ${fehlt} ${fehlt === 1 ? "Angabe fehlt" : "Angaben fehlen"}` : "Protokoll erstellt"}
          onClose={() => setZeigt(false)}
          footer={
            <>
              {(fehler || offen?.seite1.some((x) => x.ort === "angaben")) && seite1Offen(data, project.id) && (
                <Button icon={<Search size={15} />} onClick={() => void erzeugen("bearbeitbar", true)}>
                  Noch einmal suchen und neu erstellen
                </Button>
              )}
              <Button variant="primary" onClick={() => setZeigt(false)}>
                Schließen
              </Button>
            </>
          }
        >
          <div className="pp-bericht">
            {fehler ? (
              <p className="form-error" role="alert">
                {fehler}
              </p>
            ) : (
              erstellt && (
                <p>
                  <strong>{erstellt}</strong> liegt im Ordner „{PROTOKOLL_ORDNER}“. Diese Angaben konnte die App nicht befüllen:
                </p>
              )
            )}
            {offen && !fehler && (
              <>
                <OffenListe titel="Seite 1" punkte={offen.seite1} springen={springen} />
                <OffenListe titel="Kreuze" punkte={offen.kreuze} springen={springen} />
                {offen.hinweise.length > 0 && (
                  <ul className="muted">
                    {offen.hinweise.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
                {offen.nebenbei.length > 0 && <p className="field-hint">Außerdem leer, oft zu Recht: {offen.nebenbei.join(", ")}.</p>}
                {bericht && bericht.eingetragen.length > 0 && <p className="field-hint">Von der Suche neu eingetragen: {bericht.eingetragen.join("; ")}. Vorschläge aus Websuche und amtlichen Verzeichnissen, ohne Gewähr.</p>}
              </>
            )}
            {fehler && bericht && bericht.offen.length > 0 && (
              <ul className="muted">
                {bericht.offen.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
        </Dialog>
      )}

      <VertragNachtraeglich project={project} data={data} contact={contact} />
      <ClaytonAuftrag project={project} data={data} />
      <StandortAngaben project={project} data={data} vorlage={vorlage} />
      <BauvorhabenAngaben project={project} data={data} vorlage={vorlage} />

      <Versionen versionen={versionen} data={data} />

      <div id="pp-angaben">
        <AngabenForm project={project} data={data} contact={contact} />
      </div>
    </div>
  );
}

/** Eine Gruppe fehlender Angaben im Fenster: was, warum, und ein Sprung zur Karte, in der es sich ergänzen lässt. */
function OffenListe({ titel, punkte, springen }: { titel: string; punkte: OffenerPunkt[]; springen: (ort: OffenOrt) => void }) {
  if (!punkte.length) return null;
  return (
    <>
      <p>
        <strong>{titel}</strong>
      </p>
      <ul className="pp-offen">
        {punkte.map((x) => (
          <li key={x.was}>
            <span>
              <strong>{x.was}:</strong> {x.grund}
            </span>
            {x.ort === "uebersicht" ? (
              <span className="muted">{ORT_TEXT[x.ort]}</span>
            ) : (
              <Button size="sm" onClick={() => springen(x.ort)}>
                {ORT_TEXT[x.ort]}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

type Seite1Bericht = Pick<Seite1Ergebnis, "eingetragen" | "offen"> & { am: string; /** Bauadresse der Suche (bauortSchluessel); ältere Berichte der Sitzung haben sie nicht */ adresse?: string };

/** Zeilen des Berichts, die mit den Standortangaben gespeichert werden (auch die Wasserhärte). */
const istStandortZeile = (x: string) => x.startsWith("Standortangaben") || x.startsWith(HAERTE_LABEL);

function berichtLesen(key: string): Seite1Bericht | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(key) ?? "null") as Seite1Bericht | null;
    return b && typeof b.am === "string" && Array.isArray(b.eingetragen) && Array.isArray(b.offen) ? b : null;
  } catch {
    return null;
  }
}

function stempel(at: string): string {
  return `${formatDate(at.slice(0, 10))}, ${at.slice(11, 16)} Uhr`;
}

function Versionen({ versionen, data }: { versionen: Planungsprotokoll[]; data: Dataset }) {
  const { repo, mutate } = useData();
  const toast = useToast();
  const name = (p: Planungsprotokoll) => data.documents.find((d) => d.id === p.dokumentId)?.name ?? "Planungsprotokoll.pdf";
  // Löschen ist endgültig: erst nach Rückfrage (Wunsch ABM 03.12.2026)
  const [weg, setWeg] = useState<Planungsprotokoll | null>(null);
  const [loescht, setLoescht] = useState(false);

  async function loeschen(p: Planungsprotokoll) {
    if (loescht) return;
    setLoescht(true);
    const datei = name(p);
    const res = await mutate((r) => r.deletePlanungsprotokoll(p.id));
    setLoescht(false);
    setWeg(null);
    if (!res.ok) return toast("Löschen nicht möglich", "danger", res.error);
    if (res.value.fileLeft) toast("Planungsprotokoll gelöscht", "danger", `${datei} ist aus dem Projekt entfernt, die Datei ließ sich aber nicht aus dem Speicher löschen.`);
    else toast("Planungsprotokoll gelöscht", "ok", `${datei} ist aus der Liste und aus dem Ordner „${PROTOKOLL_ORDNER}“ entfernt.`);
  }

  async function laden(p: Planungsprotokoll) {
    try {
      dateiSpeichern(await repo.planungsprotokollDatei(p), name(p));
    } catch (e) {
      toast("Download nicht möglich", "danger", e instanceof Error ? e.message : String(e));
    }
  }

  const columns: Column<Planungsprotokoll>[] = [
    { key: "am", header: "Erstellt", strong: true, render: (p) => stempel(p.erstelltAm), sortValue: (p) => p.erstelltAm },
    { key: "variante", header: "Fassung", render: (p) => <Pill tone={p.variante === "flach" ? "info" : "neutral"}>{p.variante === "flach" ? "Flach" : "Bearbeitbar"}</Pill> },
    { key: "vorlage", header: "Vorlage", render: (p) => VORLAGEN[p.vorlage].firma },
    { key: "von", header: "Erstellt von", render: (p) => p.erstelltVon ?? "–" },
    {
      key: "dl",
      header: <span className="sr-only">Download und Löschen</span>,
      align: "right",
      render: (p) => (
        <span className="pp-zeile-aktionen">
          <Button size="sm" icon={<Download size={14} />} onClick={() => void laden(p)} aria-label={`${VARIANTE_LABEL[p.variante]} vom ${stempel(p.erstelltAm)} herunterladen`}>
            Download
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setWeg(p)} aria-label={`${VARIANTE_LABEL[p.variante]} vom ${stempel(p.erstelltAm)} löschen`}>
            Löschen
          </Button>
        </span>
      ),
    },
  ];
  return (
    <Card>
      <CardHead title="Erstellte Fassungen" sub={versionen.length ? `${versionen.length} ${versionen.length === 1 ? "Fassung" : "Fassungen"}, neueste zuerst` : undefined} />
      {versionen.length ? <DataTable rows={versionen} columns={columns} rowKey={(p) => p.id} label="Erstellte Planungsprotokolle" initialSort={{ key: "am", dir: "desc" }} compact /> : <EmptyState title="Noch kein Planungsprotokoll erstellt" text="Die Fassungen erscheinen hier und im Reiter Dokumente." />}
      {weg && (
        <Dialog
          title="Planungsprotokoll löschen?"
          onClose={() => !loescht && setWeg(null)}
          footer={
            <>
              <Button onClick={() => setWeg(null)} disabled={loescht}>
                Abbrechen
              </Button>
              <Button variant="destructive" icon={<Trash2 size={15} />} onClick={() => void loeschen(weg)} disabled={loescht}>
                {loescht ? "Wird gelöscht …" : "Endgültig löschen"}
              </Button>
            </>
          }
        >
          <div className="pp-bericht">
            <p>
              <strong>{name(weg)}</strong> ({VARIANTE_LABEL[weg.variante]}, {stempel(weg.erstelltAm)}) wird aus dieser Liste und aus dem Ordner „{PROTOKOLL_ORDNER}“ entfernt.
            </p>
            <p className="muted">Das lässt sich nicht rückgängig machen. Eine schon heruntergeladene oder versendete Kopie bleibt davon unberührt. Der Projektverlauf vermerkt das Löschen.</p>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Angaben, die nur das Protokoll braucht
// ---------------------------------------------------------------------------

function AngabenForm({ project, data, contact }: { project: Project; data: Dataset; contact: BauherrContact | null }) {
  const { mutate } = useData();
  const toast = useToast();
  const parties = data.parties.filter((p) => p.projectId === project.id);
  const standortBisher = data.standortAngaben.find((x) => x.projectId === project.id)?.angaben ?? {};
  const start = () => {
    const party = (r: PartyRole): Kontaktfelder => {
      const p = parties.find((x) => x.role === r);
      return p ? { name: p.name, address: p.address ?? "", phone: p.phone ?? "", mobile: p.mobile ?? "", email: p.email ?? "", fax: p.fax ?? "" } : { ...LEER };
    };
    return {
      bauherr: {
        street: contact?.street ?? "",
        postalCode: contact?.postalCode ?? "",
        city: contact?.city ?? "",
        mobile: contact?.mobile ?? "",
        siteStreet: contact?.siteStreet ?? "",
        sitePostalCode: contact?.sitePostalCode ?? "",
        siteCity: contact?.siteCity ?? "",
        siteDistrict: contact?.siteDistrict ?? "",
        siteState: contact?.siteState ?? "",
        flur: project.flur ?? "",
      },
      rollen: Object.fromEntries(ROLLEN.map((r) => [r, party(r)])) as Record<PartyRole, Kontaktfelder>,
    };
  };
  // basis: Stand beim letzten Laden. Gespeichert werden nur Rollen, die davon abweichen; so löscht das Formular nichts, was
  // inzwischen anderswo eingetragen wurde (z. B. die Gemeinde über die Standortangaben).
  const [basis, setBasis] = useState(start);
  const [v, setV] = useState(basis);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (dirty) return;
    const s = start();
    setBasis(s);
    setV(s);
    // Bewusst nur bei neuen Daten: start() liest data.parties und contact
  }, [data.parties, contact]);
  const id = `pp-${project.id}`;
  // Vorschläge aus den einzeiligen Feldern (wie das Protokoll sie ohne getrennte Angaben aufteilt)
  const altWohn = splitAnschrift(contact?.address);
  const altBau = splitAnschrift(contact?.buildingAddress);
  const setB = (patch: Partial<typeof v.bauherr>) => {
    setV((o) => ({ ...o, bauherr: { ...o.bauherr, ...patch } }));
    setDirty(true);
  };
  const setR = (r: PartyRole, patch: Partial<Kontaktfelder>) => {
    setV((o) => ({ ...o, rollen: { ...o.rollen, [r]: { ...o.rollen[r], ...patch } } }));
    setDirty(true);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const rollen = ROLLEN;
    const ohneName = rollen.filter((r) => !v.rollen[r].name.trim() && Object.entries(v.rollen[r]).some(([k, x]) => k !== "name" && x.trim()));
    if (ohneName.length) return setError(`Bitte einen Namen eintragen bei: ${ohneName.map((r) => PARTY_LABEL[r]).join(", ")}.`);
    const b = v.bauherr;
    const patch: ProjectPatch = {
      project: { flur: b.flur },
      // Die einzeiligen Kontaktfelder bleiben, wie sie sind; nur die getrennten Felder kommen hier dazu
      bauherr: {
        phone: contact?.phone ?? null,
        email: contact?.email ?? null,
        address: contact?.address ?? null,
        buildingAddress: contact?.buildingAddress ?? null,
        street: b.street,
        postalCode: b.postalCode,
        city: b.city,
        mobile: b.mobile,
        siteStreet: b.siteStreet,
        sitePostalCode: b.sitePostalCode,
        siteCity: b.siteCity,
        siteDistrict: b.siteDistrict,
        siteState: b.siteState,
      },
      parties: Object.fromEntries(
        rollen.filter((r) => JSON.stringify(v.rollen[r]) !== JSON.stringify(basis.rollen[r])).map((r) => {
          const x = v.rollen[r];
          const input: PartyInput = { name: x.name, address: x.address, phone: x.phone, mobile: x.mobile, email: x.email, ...(MIT_FAX.includes(r) ? { fax: x.fax } : {}) };
          return [r, x.name.trim() ? input : parties.some((p) => p.role === r) ? null : undefined];
        }).filter(([, x]) => x !== undefined),
      ),
    };
    setBusy(true);
    const res = await mutate((r) => r.updateProject(project.id, patch));
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setDirty(false);
    toast("Angaben gespeichert", "ok");
  }

  const filled = (r: PartyRole) => parties.find((p) => p.role === r);
  // Baugrundgutachter: im Protokoll immer der Standard aus den Bürodaten (Migration 0029). Der Vermesser kommt aus dem Projekt.
  const standardGutachter = data.buero?.gutachter?.name ? data.buero.gutachter : null;
  const mitStandard = (r: PartyRole) => r === "baugrundgutachter" && !!standardGutachter;
  const firma = data.companies.find((c) => c.id === project.companyId)?.name ?? null;
  const zusammenfassung = (r: PartyRole) => {
    if (mitStandard(r)) return `Standard: ${standardGutachter!.name}`;
    const p = filled(r);
    if (p) return [p.name, p.phone, p.email].filter(Boolean).join(" · ");
    if (r === "kellerbauer" && firma) return `Hausbaufirma: ${firma}`;
    if (r === "erdbauer") return ERDBAU_UNBEKANNT;
    return "noch leer";
  };
  const platzhalter = (r: PartyRole, feld: "name" | "anschrift" | "tel" | "mobil" | "email") => {
    if (mitStandard(r)) return standardGutachter?.[feld] ?? "";
    if (feld !== "name") return feld === "anschrift" ? "Straße, PLZ Ort" : "";
    if (r === "kellerbauer" && firma) return firma;
    if (r === "erdbauer") return ERDBAU_UNBEKANNT;
    return "Firma bzw. Behörde";
  };
  const input = (key: string, label: string, value: string, onChange: (x: string) => void, extra: { placeholder?: string; type?: string; list?: string } = {}) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input id={`${id}-${key}`} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" {...extra} />
    </Field>
  );
  return (
    <Card>
      <CardHead title="Angaben für Seite 1" sub="Alles optional. Was fehlt, bleibt im Protokoll leer." />
      <CardBody>
        <form className="edit-form pp-form" onSubmit={(e) => void submit(e)} noValidate>
          <details className="pp-group">
            <summary>
              <span>Bauherr und Bauort</span>
              <span className="muted">{[contact?.street || altWohn.strasse, contact?.siteCity || altBau.ort || project.location].filter(Boolean).join(" · ") || "noch leer"}</span>
            </summary>
            <div className="pp-group-body">
              <p className="field-hint">Leer gelassen, teilt das Protokoll die einzeilige Anschrift bzw. Bauadresse auf (Vorschläge in den Feldern).</p>
              <div className="pp-grid">
                {input("street", "Straße (Bauherr)", v.bauherr.street, (x) => setB({ street: x }), { placeholder: altWohn.strasse ?? "" })}
                {input("plz", "PLZ", v.bauherr.postalCode, (x) => setB({ postalCode: x }), { placeholder: altWohn.plz ?? "" })}
                {input("ort", "Ort", v.bauherr.city, (x) => setB({ city: x }), { placeholder: altWohn.ort ?? "" })}
                {input("mobil", "Mobil (Bauherr)", v.bauherr.mobile, (x) => setB({ mobile: x }), { type: "tel", placeholder: contact?.phone ?? "" })}
              </div>
              <div className="pp-grid">
                {input("sstreet", "Bauort Straße/Baugebiet", v.bauherr.siteStreet, (x) => setB({ siteStreet: x }), { placeholder: altBau.strasse ?? (altBau.plz ? "" : (contact?.buildingAddress ?? "")) })}
                {input("splz", "Bauort PLZ", v.bauherr.sitePostalCode, (x) => setB({ sitePostalCode: x }), { placeholder: altBau.plz ?? "" })}
                {input("sort", "Bauort Ort", v.bauherr.siteCity, (x) => setB({ siteCity: x }), { placeholder: altBau.ort ?? project.location ?? "" })}
                {input("steil", "Ortsteil/Gemeindeteil", v.bauherr.siteDistrict, (x) => setB({ siteDistrict: x }))}
                {input("sland", "Bundesland", v.bauherr.siteState, (x) => setB({ siteState: x }), { list: `${id}-laender`, placeholder: "z. B. Baden-Württemberg" })}
                {input("flur", "Flur", v.bauherr.flur, (x) => setB({ flur: x }), { placeholder: project.flurstueck ? `Flurstück: ${project.flurstueck}` : "" })}
              </div>
              <datalist id={`${id}-laender`}>
                <option value="Baden-Württemberg" />
                <option value="Bayern" />
              </datalist>
            </div>
          </details>

          <VersorgerVorschlag
            // Bauort aus dem gespeicherten Stand (wie im Protokoll); an die Suche gehen nur PLZ, Ort, Ortsteil und Bundesland
            bauort={protokollDaten(data, project.id).bauort}
            belegt={{ bauamt: v.rollen.bauamt.name, wasser: v.rollen.wasser.name, abwasser: v.rollen.abwasser.name, strom: v.rollen.strom.name }}
            uebersicht={`/projekte/${project.id}`}
            onUebernehmen={(r, k) => setR(r, k)}
            haerteBisher={standortBisher[HAERTE_THEMA]?.anzeige}
            // Die Wasserhärte liegt bei den Standortangaben: sofort speichern, die übrigen Werte dort bleiben stehen
            onHaerte={async (w) => {
              const res = await mutate((r) => r.saveStandortAngaben(project.id, { ...standortBisher, [HAERTE_THEMA]: w }));
              return res.ok ? null : res.error;
            }}
          />

          <div className="pp-rollen" role="group" aria-label="Beteiligte">
            {ROLLEN.map((r) => (
              <details className="pp-group" key={r}>
                <summary>
                  <span>{PARTY_LABEL[r]}</span>
                  <span className="muted">{zusammenfassung(r)}</span>
                </summary>
                <div className="pp-group-body">
                  {r === "schornsteinfeger" && (
                    <SchornsteinfegerVorschlag
                      // Nur Bauort und Bauadresse, nie die Anschrift des Bauherrn
                      adresse={{ siteStreet: v.bauherr.siteStreet, sitePostalCode: v.bauherr.sitePostalCode, buildingAddress: contact?.buildingAddress, location: project.location }}
                      uebersicht={`/projekte/${project.id}`}
                      onUebernehmen={(k) => setR("schornsteinfeger", k)}
                    />
                  )}
                  {mitStandard(r) && (
                    <p className="field-hint">
                      Im Protokoll steht immer der Standard aus den Einstellungen ({standardGutachter!.name}). Ein Eintrag hier wird nur gespeichert.
                    </p>
                  )}
                  {r === "kellerbauer" && (
                    <div className="pp-vorschlag-kopf">
                      <Button size="sm" disabled={v.rollen.kellerbauer.name.trim() === BAUSEITS} onClick={() => setR("kellerbauer", { ...LEER, name: BAUSEITS })}>
                        Bauseits
                      </Button>
                      <span className="field-hint">
                        {v.rollen.kellerbauer.name.trim()
                          ? `Der Eintrag hier steht im Protokoll statt der Hausbaufirma${firma ? ` (${firma})` : ""}.`
                          : firma
                            ? `Leer gelassen, steht im Protokoll die Hausbaufirma (${firma}).`
                            : "Leer gelassen, steht im Protokoll die Hausbaufirma (im Projekt noch keine eingetragen)."}{" "}
                        „Bauseits“, wenn laut Bauvertrag ohne Keller/Bodenplatte gekauft.
                      </span>
                    </div>
                  )}
                  {r === "erdbauer" && !filled(r) && <p className="field-hint">Leer gelassen, steht im Protokoll „{ERDBAU_UNBEKANNT}“.</p>}
                  {r === "gemeinde" && !filled(r) && <p className="field-hint">Wird mit den Standortangaben (oben) aus dem amtlichen Anschriftenverzeichnis vorgeschlagen.</p>}
                  <div className="pp-grid">
                    {input(`${r}-name`, "Name", v.rollen[r].name, (x) => setR(r, { name: x }), { placeholder: platzhalter(r, "name") })}
                    {input(`${r}-adr`, "Anschrift", v.rollen[r].address, (x) => setR(r, { address: x }), { placeholder: platzhalter(r, "anschrift") })}
                    {input(`${r}-tel`, "Tel.", v.rollen[r].phone, (x) => setR(r, { phone: x }), { type: "tel", placeholder: platzhalter(r, "tel") })}
                    {input(`${r}-mobil`, "Mobil", v.rollen[r].mobile, (x) => setR(r, { mobile: x }), { type: "tel", placeholder: platzhalter(r, "mobil") })}
                    {input(`${r}-mail`, "E-Mail", v.rollen[r].email, (x) => setR(r, { email: x }), { type: "email", placeholder: platzhalter(r, "email") })}
                    {MIT_FAX.includes(r) && input(`${r}-fax`, "Fax", v.rollen[r].fax, (x) => setR(r, { fax: x }), { type: "tel" })}
                  </div>
                  {filled(r)?.contact && <p className="field-hint">Alte Kontaktzeile (bleibt erhalten): {filled(r)!.contact}</p>}
                </div>
              </details>
            ))}
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="edit-actions">
            <Button
              size="sm"
              disabled={busy || !dirty}
              onClick={() => {
                const s = start();
                setBasis(s);
                setV(s);
                setDirty(false);
                setError(null);
              }}
            >
              Zurücksetzen
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={busy || !dirty}>
              {busy ? "Speichert …" : "Angaben speichern"}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Schornsteinfeger vorschlagen (Quelle: Fegersuche des Landesinnungsverbands BW, über die Edge Function)
// ---------------------------------------------------------------------------

const PASST_LABEL: Record<Passt, { text: string; tone: "ok" | "warn" | "neutral" }> = {
  ja: { text: "Hausnummer passt", tone: "ok" },
  unsicher: { text: "unsicher", tone: "warn" },
  nein: { text: "Hausnummer nicht in der Liste", tone: "neutral" },
};

/**
 * Knopf "Vorschlagen" im Abschnitt Schornsteinfeger: sucht mit PLZ, Straße und Hausnummer des Bauorts, zeigt die Kandidaten
 * zur Auswahl (bei eindeutigem Treffer vorgewählt) und lädt erst nach "Übernehmen" die Kontaktdaten des gewählten. Die Werte
 * landen nur im Formular; gespeichert wird wie immer mit "Angaben speichern". Handeingabe bleibt jederzeit möglich.
 */
function SchornsteinfegerVorschlag({
  adresse,
  uebersicht,
  onUebernehmen,
}: {
  adresse: Parameters<typeof bauadresseFuerSuche>[0];
  /** Link auf die Übersicht des Projekts, wo Bauadresse und Bauort (Projektdaten) bearbeitet werden */
  uebersicht: string;
  onUebernehmen: (k: ReturnType<typeof kontaktAusDetails>) => void;
}) {
  const { repo } = useData();
  const [busy, setBusy] = useState<"suche" | "details" | null>(null);
  const [ergebnis, setErgebnis] = useState<SuchAntwort | null>(null);
  const [wahl, setWahl] = useState<string>("");
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [uebernommen, setUebernommen] = useState<string | null>(null);
  const { anfrage, fehlt } = bauadresseFuerSuche(adresse);
  const key = (k: Kandidat) => `${k.bsmId}|${k.bezirk}|${k.ortsteil ?? ""}`;

  async function suchen() {
    setHinweis(null);
    setUebernommen(null);
    setErgebnis(null);
    if (!anfrage) return;
    setBusy("suche");
    try {
      const res = await repo.schornsteinfegerSuchen(anfrage);
      if (!res.ok) return setHinweis(res.message);
      if (res.status === "quelle_nicht_erreichbar" || res.status === "nicht_gefunden") return setHinweis(res.meldung ?? "Kein Vorschlag möglich. Bitte von Hand eintragen.");
      setErgebnis(res);
      setWahl(res.status === "eindeutig" ? key(res.kandidaten[0]) : "");
    } catch (e) {
      setHinweis(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function uebernehmen() {
    const k = ergebnis?.kandidaten.find((x) => key(x) === wahl);
    if (!k) return;
    setHinweis(null);
    // Ungeteilte Straße: Kontaktdaten kamen mit der Suche
    if (k.details) {
      onUebernehmen(kontaktAusDetails(k.details));
      setUebernommen(k.details.name);
      setErgebnis(null);
      return;
    }
    setBusy("details");
    try {
      const res = await repo.schornsteinfegerDetails(k.bsmId);
      if (res.ok) {
        onUebernehmen(kontaktAusDetails(res.details));
        setUebernommen(res.details.name);
      } else {
        // Ohne Kontaktdaten wenigstens den Namen; Anschrift, Tel., Mobil und E-Mail bleiben leer
        onUebernehmen({ name: k.name, address: "", phone: "", mobile: "", email: "" });
        setUebernommen(k.name);
        setHinweis(`${res.message} Übernommen wurde nur der Name.`);
      }
      setErgebnis(null);
    } catch (e) {
      setHinweis(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="pp-vorschlag">
      <div className="pp-vorschlag-kopf">
        <Button size="sm" icon={<Search size={14} />} disabled={!!busy || !anfrage} onClick={() => void suchen()}>
          {busy === "suche" ? "Sucht …" : "Vorschlagen"}
        </Button>
        <span className="field-hint">
          {anfrage
            ? `Zuständigen Bezirksschornsteinfeger zu ${[anfrage.strasse, anfrage.hausnummer].filter(Boolean).join(" ")}, ${anfrage.plz} suchen (Baden-Württemberg).${anfrage.hausnummer ? "" : " Ohne Hausnummer: alle Bezirke der Straße zur Auswahl."}`
            : "Für den Vorschlag fehlt noch etwas:"}
        </span>
      </div>
      {!anfrage && (
        <ul className="pp-vorschlag-fehlt" role="status">
          {fehlt.map((f) => (
            <li key={f.feld}>
              {f.text} <Link to={uebersicht}>{f.feld === "bauadresse" ? "Zur Bauadresse" : "Zum Bauort"}</Link>
            </li>
          ))}
        </ul>
      )}

      {ergebnis && (
        <fieldset className="pp-kandidaten">
          <legend className="field-hint">{ergebnis.meldung ?? "Ein Bezirk passt zur Hausnummer. Bitte prüfen und übernehmen."}</legend>
          {ergebnis.kandidaten.map((k) => (
            <label key={key(k)} className="pp-kandidat">
              <input type="radio" name="pp-schornsteinfeger" value={key(k)} checked={wahl === key(k)} onChange={() => setWahl(key(k))} />
              <span className="pp-kandidat-text">
                <strong>{k.name}</strong>
                <span className="muted">{[k.bezirk ? `Bezirk ${k.bezirk}` : "für die ganze Straße", k.strasse, k.ortsteil].filter(Boolean).join(" · ")}</span>
              </span>
              {ergebnis.status !== "ohne_hausnummer" && (
                <Pill tone={PASST_LABEL[k.passt].tone} dot={false}>
                  {PASST_LABEL[k.passt].text}
                </Pill>
              )}
            </label>
          ))}
          <div className="pp-actions">
            <Button size="sm" variant="primary" disabled={!wahl || !!busy} onClick={() => void uebernehmen()}>
              {busy === "details" ? "Lädt Kontaktdaten …" : "Übernehmen"}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setErgebnis(null)}>
              Verwerfen
            </Button>
          </div>
        </fieldset>
      )}

      {uebernommen && (
        <p className="field-hint" role="status">
          {uebernommen} ins Formular übernommen. Bitte prüfen und mit „Angaben speichern“ sichern.
        </p>
      )}
      {hinweis && (
        <p className="field-hint pp-vorschlag-hinweis" role="status">
          {hinweis}
        </p>
      )}
      {(ergebnis || uebernommen) && <p className="field-hint">{QUELLE_HINWEIS}</p>}
    </div>
  );
}
