import { useEffect, useState } from "react";
import { Home, Map as MapIcon } from "lucide-react";
import { useToast } from "../../components/Toast";
import { Button, Card, CardBody, CardHead, Field, Select } from "../../components/ui";
import { ANGABE_AUSWAHL, ANGABE_LABEL, ANGABE_THEMEN, angabeWert, gebaeudeklasseAus, type AngabeThema } from "../../lib/planungsprotokoll/standort";
import { nachweisBild, nachweisDateiname } from "../../lib/planungsprotokoll/laermNachweis";
import { PROTOKOLL_ORDNER } from "../../lib/planungsprotokoll/vorlagen";
import { ankreuzWerte } from "../../lib/planungsprotokoll/zuordnung";
import { useData } from "../../lib/store";
import type { Dataset, Project, ProtokollVorlage } from "../../lib/types";

const HINWEIS: Record<AngabeThema, string> = {
  laermpegel: "Wird aus der Lärmkartierung vorgeschlagen, sobald die Standortangaben übernommen sind. Ohne kartierten Pegel leer lassen.",
  bplan: "Ergibt sich aus dem hochgeladenen Bebauungsplan, bisher von Hand.",
  haustyp: "Steht im Plankopf, bisher von Hand.",
  gebaeudeklasse: "Vorschlag aus dem Haustyp: Ein- und Zweifamilienhaus Klasse 1, mehr als 2 Wohneinheiten Klasse 3. Doppelhaushälfte meist Klasse 2.",
};

type Wahl = Record<AngabeThema, string>;

/**
 * Karte „Angaben zum Bauvorhaben“ im Reiter Planungsprotokoll: Lärmpegelbereich, B-Plan, Haustyp und Gebäudeklasse. Die Werte
 * liegen bei den Standortangaben und werden im PDF angekreuzt. Leer heißt: nichts ankreuzen.
 */
export function BauvorhabenAngaben({ project, data, vorlage }: { project: Project; data: Dataset; vorlage: ProtokollVorlage | null }) {
  const { repo, mutate } = useData();
  const [karteBusy, setKarteBusy] = useState(false);
  const toast = useToast();
  const angaben = data.standortAngaben.find((x) => x.projectId === project.id)?.angaben ?? {};
  const gespeichert = Object.fromEntries(ANGABE_THEMEN.map((t) => [t, angaben[t]?.wert ?? ""])) as Wahl;
  const schluessel = JSON.stringify(gespeichert);
  const [wahl, setWahl] = useState<Wahl>(gespeichert);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  // Neu geladene Werte übernehmen (z. B. den Lärmpegelbereich nach „Alle übernehmen“), solange hier nichts geändert ist
  const [basis, setBasis] = useState(schluessel);
  useEffect(() => {
    if (schluessel === basis) return;
    if (JSON.stringify(wahl) === basis) setWahl(gespeichert);
    setBasis(schluessel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schluessel]);

  const dirty = JSON.stringify(wahl) !== schluessel;
  const setzen = (t: AngabeThema, wert: string) =>
    setWahl((w) => {
      const neu = { ...w, [t]: wert };
      // Gebäudeklasse vorschlagen, solange keine gewählt ist
      if (t === "haustyp" && !w.gebaeudeklasse) neu.gebaeudeklasse = gebaeudeklasseAus(wert) ?? "";
      return neu;
    });

  async function speichern() {
    setBusy(true);
    setFehler(null);
    const neu = { ...angaben };
    for (const t of ANGABE_THEMEN) {
      if (!wahl[t]) delete neu[t];
      // Unveränderte Werte behalten Quelle und Datum (z. B. der Lärmpegelbereich aus der Lärmkartierung)
      else if (wahl[t] !== angaben[t]?.wert) neu[t] = angabeWert(t, wahl[t]);
    }
    const res = await mutate((r) => r.saveStandortAngaben(project.id, neu));
    setBusy(false);
    if (!res.ok) return setFehler(res.error);
    toast("Angaben zum Bauvorhaben gespeichert", "ok");
  }

  // Lärmkartierung als Nachweis: Standort (aus dem Zwischenspeicher der Analyse) → Kartenbilder → PNG im Projektordner
  async function nachweisAblegen() {
    setKarteBusy(true);
    setFehler(null);
    try {
      const s = await repo.standortAnalyse(project.id);
      if (!s.ok) return setFehler(s.message);
      if (!s.punkt) return setFehler("Die Standortanalyse liefert noch keine Koordinaten. Bitte die Funktion standort-analyse neu einrichten.");
      const k = await repo.laermKarte({ land: s.bundesland, ...s.punkt });
      if (!k.ok) return setFehler(k.message);
      const laerm = s.ergebnisse.find((e) => e.thema === "laerm");
      const blob = await nachweisBild(k, { adresse: s.adresse, ...s.punkt, ergebnis: laerm?.status === "ermittelt" ? (laerm.anzeige ?? laerm.wert) : null, ungenau: s.genauigkeit !== "haus" });
      const name = nachweisDateiname(project.bauherrLabel);
      const res = await mutate((r) => r.uploadDocument({ projectId: project.id, folderPath: PROTOKOLL_ORDNER, file: { name, size: blob.size, type: "image/png" }, blob }));
      if (!res.ok) return setFehler(res.error);
      toast("Lärmkartierung abgelegt", "ok", `${name} liegt im Ordner „${PROTOKOLL_ORDNER}“.`);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setKarteBusy(false);
    }
  }

  const ohneZiel = vorlage ? ANGABE_THEMEN.filter((t) => wahl[t] && !ankreuzWerte(vorlage, { [t]: angabeWert(t, wahl[t]) }).kreuze.length) : [];

  return (
    <Card id="pp-bauvorhaben">
      <CardHead title="Angaben zum Bauvorhaben" sub="Werden im PDF angekreuzt. Leer lassen heißt: nichts ankreuzen." icon={<Home size={16} />} />
      <CardBody>
        <div className="pp-grid pp-grid-breit">
          {ANGABE_THEMEN.map((t) => (
            <Field key={t} label={ANGABE_LABEL[t]} htmlFor={`bv-${project.id}-${t}`} hint={t === "laermpegel" && angaben[t] && !angaben[t].geaendert ? angaben[t].anzeige : HINWEIS[t]}>
              <Select
                id={`bv-${project.id}-${t}`}
                value={wahl[t]}
                onChange={(e) => setzen(t, e.target.value)}
                options={[{ value: "", label: "Keine Angabe" }, ...ANGABE_AUSWAHL[t].map((a) => ({ value: a.wert, label: a.text }))]}
              />
            </Field>
          ))}
        </div>
        {ohneZiel.length > 0 && (
          <p className="field-hint">In dieser Vorlage ohne Ankreuzfeld, bitte von Hand im PDF vermerken: {ohneZiel.map((t) => ANGABE_LABEL[t]).join(", ")}.</p>
        )}
        {fehler && (
          <p className="form-error" role="alert">
            {fehler}
          </p>
        )}
        <div className="pp-actions">
          <Button size="sm" icon={<MapIcon size={14} />} disabled={karteBusy} onClick={() => void nachweisAblegen()}>
            {karteBusy ? "Karte wird geholt …" : "Lärmkartierung als Nachweis ablegen"}
          </Button>
          <Button size="sm" variant="primary" disabled={busy || !dirty} onClick={() => void speichern()}>
            {busy ? "Speichert …" : "Bauvorhaben speichern"}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
