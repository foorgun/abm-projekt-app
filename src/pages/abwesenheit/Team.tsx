import { useCallback, useState } from "react";
import { Download } from "lucide-react";
import { useToast } from "../../components/Toast";
import { Button, Card, CardHead, Pill } from "../../components/ui";
import { anspruchVorschlag, arbeitstageAm, arbeitstageText } from "../../lib/abwesenheit/arbeitszeit";
import { jahresuebersichtCsv, letzteFreigabe } from "../../lib/abwesenheit/export";
import { freigabeStand, hatUrlaubskonto, standGeaendert, urlaubsStand, zahl } from "../../lib/abwesenheit/urlaub";
import { formatDate } from "../../lib/format";
import { useData } from "../../lib/store";
import type { Dataset } from "../../lib/types";
import { PersonDetail } from "./PersonDetail";
import { Jahreswahl } from "./shared";

/** Lädt die CSV im Browser herunter (keine Übertragung an einen Dienst). */
function herunterladen(name: string, inhalt: string) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Team({ data, me, today }: { data: Dataset; me: string; today: string }) {
  const [jahr, setJahr] = useState(Number(today.slice(0, 4)));
  const [offen, setOffen] = useState<string | null>(null);
  const modelle = data.arbeitszeitModelle ?? [];
  const stichtag = today.slice(0, 4) === String(jahr) ? today : `${jahr}-12-31`;
  const person = offen ? data.mitarbeiter.find((m) => m.id === offen) : undefined;
  const team = data.mitarbeiter.filter(hatUrlaubskonto);
  const ohneKonto = data.mitarbeiter.filter((m) => !hatUrlaubskonto(m));
  // stabil, sonst holt der Drawer bei jedem Neuzeichnen den Fokus zurück
  const schliessen = useCallback(() => setOffen(null), []);
  const { mutate } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function aufnehmen(id: string, name: string) {
    setBusy(id);
    const res = await mutate((r) => r.setUrlaubskonto(id, true));
    setBusy(null);
    toast(res.ok ? `${name} ist wieder im Urlaubsbereich` : res.error, res.ok ? "ok" : "danger");
  }

  return (
    <>
      <Card>
        <CardHead
          title={`Jahresübersicht ${jahr}`}
          sub="Vertraulich: nur Admins sehen diese Zahlen. Eine Zeile anklicken für Arbeitszeit, Konto, Korrekturen und Protokoll."
          actions={
            <>
              <Jahreswahl jahr={jahr} onChange={setJahr} heute={today} />
              <Button size="sm" icon={<Download size={14} />} onClick={() => herunterladen(`urlaub-krankheit-${jahr}.csv`, jahresuebersichtCsv(data, jahr, today))}>
                Export (CSV)
              </Button>
            </>
          }
        />
        <div className="table-wrap">
          <table className="table abw-team">
            <caption className="sr-only">Urlaub und Krankheit {jahr} je Person</caption>
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Arbeitstage</th>
                <th scope="col" className="num">
                  Jahres&shy;urlaub
                </th>
                <th scope="col" className="num">
                  Übertrag
                </th>
                <th scope="col" className="num">
                  Genommen
                </th>
                <th scope="col" className="num">
                  Geplant
                </th>
                <th scope="col" className="num">
                  Offen
                </th>
                <th scope="col" className="num">
                  Saldo
                </th>
                <th scope="col" className="num">
                  Krank
                </th>
                <th scope="col" className="num">
                  Überstd.-Abbau
                </th>
                <th scope="col">Bestätigt</th>
              </tr>
            </thead>
            <tbody>
              {team.map((m) => {
                const s = urlaubsStand(m.id, jahr, data.abwesenheiten, data.urlaubsAnspruch, { modelle, heute: today });
                const vorschlag = anspruchVorschlag(m.id, jahr, modelle);
                const freigabe = letzteFreigabe(m.id, jahr, data.urlaubFreigaben);
                const geaendert = freigabe ? standGeaendert(freigabe.stand, freigabeStand(s)) : false;
                return (
                  <tr key={m.id} data-clickable="true" onClick={() => setOffen(m.id)}>
                    <td>
                      <button type="button" className="link-button cell-main" onClick={(e) => (e.stopPropagation(), setOffen(m.id))}>
                        {m.name}
                      </button>
                      <span className="cell-sub">{m.role === "admin" ? "Admin" : "Mitarbeiter"}</span>
                    </td>
                    <td>{arbeitstageText(arbeitstageAm(m.id, stichtag, modelle))}</td>
                    <td className="num" title={vorschlag != null && vorschlag !== s.anspruch ? `Aus dem Arbeitszeitmodell ergäben sich ${zahl(vorschlag)} Tage` : undefined}>
                      {zahl(s.anspruch)}
                      {vorschlag != null && vorschlag !== s.anspruch && <span className="abw-abweichung" aria-label={`Vorschlag ${zahl(vorschlag)}`}> ≠ {zahl(vorschlag)}</span>}
                    </td>
                    <td className="num">{s.uebertrag ? zahl(s.uebertrag) : "–"}</td>
                    <td className="num">{zahl(s.genommen)}</td>
                    <td className="num">{zahl(s.geplant)}</td>
                    <td className="num">{s.beantragt ? zahl(s.beantragt) : "–"}</td>
                    <td className="num">
                      <strong data-negativ={s.saldo < 0 || undefined}>{zahl(s.saldo)}</strong>
                    </td>
                    <td className="num">
                      {zahl(s.krank)}
                      {s.krankNichtGemeldet > 0 && (
                        <span className="abw-abweichung" title={`${s.krankNichtGemeldet} Krankmeldung(en) noch nicht an die Lohnbuchhaltung gemeldet`}>
                          {" "}
                          !
                        </span>
                      )}
                    </td>
                    <td className="num">{s.ueberstundenTage ? zahl(s.ueberstundenTage) : "–"}</td>
                    <td>{freigabe ? <Pill tone={geaendert ? "warn" : "ok"}>{geaendert ? "geändert" : formatDate(freigabe.bestaetigtAm.slice(0, 10))}</Pill> : <span className="muted">offen</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {ohneKonto.length > 0 && (
          <div className="abw-ohne-konto">
            <span className="muted">Ohne Urlaubskonto (nicht in Übersicht, Kalender und Export):</span>
            {ohneKonto.map((m) => (
              <span key={m.id} className="abw-ohne-konto-person">
                {m.name}
                <Button size="sm" variant="ghost" disabled={busy === m.id} onClick={() => void aufnehmen(m.id, m.name)}>
                  Wieder aufnehmen
                </Button>
              </span>
            ))}
          </div>
        )}
      </Card>
      {person && <PersonDetail person={person} data={data} me={me} today={today} jahr={jahr} onClose={schliessen} />}
    </>
  );
}
