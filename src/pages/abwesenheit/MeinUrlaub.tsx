import { useState, type FormEvent } from "react";
import { CalendarOff, CheckCircle2, ThermometerSun } from "lucide-react";
import { useToast } from "../../components/Toast";
import { Button, Card, CardBody, CardHead, Checkbox, EmptyState, Field, Input, Pill, Select } from "../../components/ui";
import { arbeitstageAm, arbeitstageText, modellAm } from "../../lib/abwesenheit/arbeitszeit";
import { letzteFreigabe } from "../../lib/abwesenheit/export";
import { ART_LABEL, freigabeStand, istAntrag, pruefeKrank, pruefeUrlaub, standGeaendert, STATUS_LABEL, urlaubsStand, zahl } from "../../lib/abwesenheit/urlaub";
import { formatDate } from "../../lib/format";
import { useData } from "../../lib/store";
import type { Abwesenheit as Eintrag, Dataset } from "../../lib/types";
import { eintragInfo, Jahreswahl, STATUS_TONE, tageText, zahlAus } from "./shared";

export function MeinUrlaub({ data, me, today }: { data: Dataset; me: string; today: string }) {
  const { mutate } = useData();
  const toast = useToast();
  const [jahr, setJahr] = useState(Number(today.slice(0, 4)));
  const modelle = data.arbeitszeitModelle ?? [];
  const stand = urlaubsStand(me, jahr, data.abwesenheiten, data.urlaubsAnspruch, { modelle, heute: today });
  const meine = data.abwesenheiten.filter((a) => a.userId === me).sort((a, b) => b.von.localeCompare(a.von));
  const stichtag = today.slice(0, 4) === String(jahr) ? today : `${jahr}-12-31`;
  const modell = modellAm(me, stichtag, modelle);
  const freigabe = letzteFreigabe(me, jahr, data.urlaubFreigaben);
  const geaendert = freigabe ? standGeaendert(freigabe.stand, freigabeStand(stand)) : false;
  const anspruchRow = data.urlaubsAnspruch.find((a) => a.userId === me && a.jahr === jahr);

  // --- Antrag: Urlaub oder Überstundenabbau
  const [art, setArt] = useState<"urlaub" | "ueberstunden">("urlaub");
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [halb, setHalb] = useState(false);
  const [stunden, setStunden] = useState("");
  const [notiz, setNotiz] = useState("");
  const [busy, setBusy] = useState(false);
  const einTag = Boolean(von) && von === bis;
  const halberTag = halb && einTag;
  const std = zahlAus(stunden);
  const stundenFehler = art === "ueberstunden" && stunden.trim() !== "" && !(std > 0 && std <= 999) ? "Bitte Stunden größer als 0 eintragen." : null;
  const pruefung = von && bis ? pruefeUrlaub({ userId: me, von, bis, halberTag, art }, data.abwesenheiten, data.urlaubsAnspruch, today, modelle) : null;
  const fehler = [...(pruefung?.fehler ?? []), ...(stundenFehler ? [stundenFehler] : [])];

  async function beantragen(e: FormEvent) {
    e.preventDefault();
    if (!pruefung || fehler.length) return;
    setBusy(true);
    const res = await mutate((r) => r.requestUrlaub({ von, bis, notiz, art, halberTag, stunden: art === "ueberstunden" && stunden.trim() ? std : null }));
    setBusy(false);
    toast(res.ok ? `${ART_LABEL[art]} beantragt` : res.error, res.ok ? "ok" : "danger", res.ok ? "Der Antrag ist offen, bis ein Admin entscheidet." : undefined);
    if (res.ok) {
      setVon("");
      setBis("");
      setHalb(false);
      setStunden("");
      setNotiz("");
    }
  }

  // --- Krank melden
  const [krankVon, setKrankVon] = useState(today);
  const [krankBis, setKrankBis] = useState("");
  const krankFehler = pruefeKrank({ userId: me, von: krankVon, bis: krankBis || null }, data.abwesenheiten, today);

  async function krankMelden(e: FormEvent) {
    e.preventDefault();
    if (krankFehler.length) return;
    setBusy(true);
    const res = await mutate((r) => r.reportKrank({ von: krankVon, bis: krankBis || null }));
    setBusy(false);
    toast(res.ok ? "Krankmeldung gespeichert" : res.error, res.ok ? "ok" : "danger", res.ok ? "Gute Besserung. Die Krankschreibung (AU) bitte wie gewohnt beim Büro einreichen." : undefined);
    if (res.ok) setKrankBis("");
  }

  async function bestaetigen() {
    setBusy(true);
    const res = await mutate((r) => r.bestaetigeJahr(jahr, freigabeStand(stand)));
    setBusy(false);
    toast(res.ok ? `Übersicht ${jahr} bestätigt` : res.error, res.ok ? "ok" : "danger");
  }

  const sub = [
    `Jahresurlaub ${zahl(stand.anspruch)}`,
    stand.uebertrag ? `Übertrag aus ${jahr - 1}: ${zahl(stand.uebertrag)}${stand.ausUebertrag ? ` (davon ${zahl(stand.ausUebertrag)} verplant)` : ""}` : null,
    `Arbeitstage ${arbeitstageText(arbeitstageAm(me, stichtag, modelle))}${modell?.wochenstunden ? `, ${zahl(modell.wochenstunden)} Std./Woche` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Card>
        <CardHead title={`Mein Urlaub ${jahr}`} sub={sub} actions={<Jahreswahl jahr={jahr} onChange={setJahr} heute={today} />} />
        <CardBody>
          <dl className="abw-stand">
            <div>
              <dt>Gesamtanspruch</dt>
              <dd>{zahl(stand.anspruch + stand.uebertrag)}</dd>
            </div>
            <div>
              <dt>Genommen</dt>
              <dd>{zahl(stand.genommen)}</dd>
            </div>
            <div>
              <dt>Geplant (genehmigt)</dt>
              <dd>{zahl(stand.geplant)}</dd>
            </div>
            <div>
              <dt>Beantragt (offen)</dt>
              <dd>{zahl(stand.beantragt)}</dd>
            </div>
            <div data-rest>
              <dt>Saldo {jahr}</dt>
              <dd data-negativ={stand.saldo < 0 || undefined}>{zahl(stand.saldo)}</dd>
            </div>
          </dl>
          <p className="abw-info abw-nebenzahlen">
            {stand.beantragt > 0 && <span>Nach den offenen Anträgen: {zahl(stand.rest)}</span>}
            {stand.uebernommen > 0 && <span>Genommen enthält {tageText(stand.uebernommen)} aus der bisherigen Liste</span>}
            <span>Krankheitstage: {zahl(stand.krank)}</span>
            <span>
              Überstundenabbau: {tageText(stand.ueberstundenTage) || "0 Tage"}
              {stand.ueberstundenStunden ? ` (${zahl(stand.ueberstundenStunden)} Std.)` : ""} <span className="muted">· zählt nicht gegen den Urlaub</span>
            </span>
          </p>
          {anspruchRow?.notiz && <p className="form-note">Hinweis vom Büro: {anspruchRow.notiz}</p>}
          {stand.saldo < 0 && <p className="form-note">Der Saldo ist negativ. Das klärt das Büro gesondert; es wird nichts automatisch vom nächsten Jahr abgezogen.</p>}
          <div className="abw-freigabe">
            {freigabe ? (
              <span className={geaendert ? "form-note" : "muted"}>
                <CheckCircle2 size={14} aria-hidden /> Bestätigt am {formatDate(freigabe.bestaetigtAm.slice(0, 10))}
                {geaendert && ". Seitdem hat sich etwas geändert, bitte noch einmal prüfen."}
              </span>
            ) : (
              <span className="muted">Stimmen die Zahlen? Mit der Bestätigung hält das Büro deinen Stand fest.</span>
            )}
            {(!freigabe || geaendert) && (
              <Button size="sm" onClick={() => void bestaetigen()} disabled={busy}>
                Übersicht {jahr} bestätigen
              </Button>
            )}
          </div>
        </CardBody>
      </Card>

      <div className="grid-2 grid-top">
        <Card>
          <CardHead title="Urlaub oder Überstundenabbau beantragen" />
          <CardBody>
            <form className="dialog-form" onSubmit={beantragen} noValidate>
              <Field label="Art" htmlFor="antrag-art">
                <Select
                  id="antrag-art"
                  value={art}
                  onChange={(e) => setArt(e.target.value as "urlaub" | "ueberstunden")}
                  options={[
                    { value: "urlaub", label: "Urlaub" },
                    { value: "ueberstunden", label: "Überstundenabbau (nicht vom Urlaub)" },
                  ]}
                />
              </Field>
              <div className="dialog-row">
                <Field label="Von" htmlFor="urlaub-von">
                  <Input id="urlaub-von" type="date" value={von} onChange={(e) => (setVon(e.target.value), (!bis || bis < e.target.value) && setBis(e.target.value))} />
                </Field>
                <Field label="Bis (einschließlich)" htmlFor="urlaub-bis">
                  <Input id="urlaub-bis" type="date" value={bis} min={von || undefined} onChange={(e) => setBis(e.target.value)} />
                </Field>
              </div>
              <div className="dialog-row">
                <Checkbox label="Nur ein halber Tag" checked={halberTag} disabled={!einTag} onChange={(e) => setHalb(e.target.checked)} title={einTag ? undefined : "Nur bei einem einzelnen Tag"} />
                {art === "ueberstunden" && (
                  <Field label="Stunden (optional)" htmlFor="antrag-stunden">
                    <Input id="antrag-stunden" inputMode="decimal" value={stunden} onChange={(e) => setStunden(e.target.value)} aria-invalid={Boolean(stundenFehler) || undefined} />
                  </Field>
                )}
              </div>
              <p className="abw-werktage" aria-live="polite">
                {pruefung && !pruefung.fehler.some((f) => /Ende|Bitte|halber/.test(f)) ? (
                  <>
                    = <strong>{tageText(pruefung.werktage)}</strong> <span className="muted">(nur deine Arbeitstage, ohne Feiertage in Baden-Württemberg; 24.12. und 31.12. zählen halb)</span>
                  </>
                ) : (
                  <span className="muted">Zeitraum wählen, dann stehen hier die Tage.</span>
                )}
              </p>
              <Field label="Notiz (optional)" htmlFor="urlaub-notiz">
                <Input id="urlaub-notiz" value={notiz} maxLength={500} onChange={(e) => setNotiz(e.target.value)} placeholder="z. B. Vertretung abgesprochen mit …" autoComplete="off" />
              </Field>
              {fehler.map((f) => (
                <p key={f} className="form-error" role="alert">
                  {f}
                </p>
              ))}
              {pruefung?.warnungen.map((w) => (
                <p key={w} className="form-note" role="status">
                  Hinweis: {w} Der Antrag lässt sich trotzdem stellen.
                </p>
              ))}
              <div className="edit-actions">
                <Button variant="primary" type="submit" disabled={busy || !pruefung || fehler.length > 0}>
                  {art === "urlaub" ? "Urlaub beantragen" : "Überstundenabbau beantragen"}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHead title="Krank melden" icon={<ThermometerSun size={16} />} />
          <CardBody>
            <form className="dialog-form" onSubmit={krankMelden} noValidate>
              <div className="dialog-row">
                <Field label="Krank ab" htmlFor="krank-von">
                  <Input id="krank-von" type="date" value={krankVon} onChange={(e) => setKrankVon(e.target.value)} />
                </Field>
                <Field label="Bis (optional)" htmlFor="krank-bis" hint="Leer lassen, solange du noch krank bist.">
                  <Input id="krank-bis" type="date" value={krankBis} min={krankVon || undefined} onChange={(e) => setKrankBis(e.target.value)} />
                </Field>
              </div>
              <p className="form-note">Bitte keine Diagnose angeben. Die Krankmeldung gilt sofort, ohne Genehmigung. Eine Krankschreibung (AU) bitte wie gewohnt beim Büro einreichen.</p>
              {krankFehler.map((f) => (
                <p key={f} className="form-error" role="alert">
                  {f}
                </p>
              ))}
              <div className="edit-actions">
                <Button type="submit" disabled={busy || krankFehler.length > 0}>
                  Krank melden
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHead title="Meine Anträge und Krankmeldungen" />
        <div className="card-body flush">
          {meine.length ? (
            <ul className="list">
              {meine.map((a) => (
                <EigenerEintrag key={a.id} a={a} today={today} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={<CalendarOff size={18} />} title="Noch keine Einträge" />
          )}
        </div>
      </Card>
    </>
  );
}

function EigenerEintrag({ a, today }: { a: Eintrag; today: string }) {
  const { mutate } = useData();
  const toast = useToast();
  const [bis, setBis] = useState(today);

  async function zurueckziehen() {
    const res = await mutate((r) => r.withdrawUrlaub(a.id));
    toast(res.ok ? "Antrag zurückgezogen" : res.error, res.ok ? "ok" : "danger");
  }
  async function gesund() {
    const res = await mutate((r) => r.setKrankBis(a.id, bis));
    toast(res.ok ? "Ende der Krankmeldung eingetragen" : res.error, res.ok ? "ok" : "danger");
  }

  const hinweise = [
    a.notiz,
    a.status === "abgelehnt" && (a.ablehnGrund ? `Abgelehnt: ${a.ablehnGrund}` : "Abgelehnt ohne Begründung"),
    a.status === "storniert" && `Storniert von ${a.storniertVon ?? "einem Admin"}${a.stornoGrund ? `: ${a.stornoGrund}` : ""}`,
    a.erfasstVon && `nachgetragen von ${a.erfasstVon}`,
    a.entscheidungVon && !a.erfasstVon && `entschieden von ${a.entscheidungVon}`,
    a.art === "krank" && !a.bis && a.status !== "storniert" && "noch krank",
    a.art === "ueberstunden" && "zählt nicht gegen den Urlaub",
  ].filter(Boolean);

  return (
    <li className="list-item abw-zeile" data-storniert={a.status === "storniert" || undefined}>
      <span className="list-item-main">
        <span className="list-item-title">
          {ART_LABEL[a.art]} · {eintragInfo(a)}
        </span>
        <span className="list-item-sub">{hinweise.join(" · ") || " "}</span>
      </span>
      {istAntrag(a) || a.status === "storniert" ? <Pill tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Pill> : <Pill tone="info">krank</Pill>}
      {istAntrag(a) && a.status === "offen" && (
        <Button size="sm" onClick={() => void zurueckziehen()}>
          Zurückziehen
        </Button>
      )}
      {a.art === "krank" && !a.bis && a.status !== "storniert" && (
        <span className="abw-gesund">
          <Input type="date" aria-label="Letzter Krankheitstag" value={bis} min={a.von} onChange={(e) => setBis(e.target.value)} />
          <Button size="sm" onClick={() => void gesund()} disabled={!bis || bis < a.von} title="Letzten Krankheitstag eintragen (wieder gesund ab dem Tag danach)">
            Wieder gesund
          </Button>
        </span>
      )}
    </li>
  );
}
