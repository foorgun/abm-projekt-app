import { useState } from "react";
import { Check, Send, X } from "lucide-react";
import { useToast } from "../../components/Toast";
import { Button, Card, CardBody, CardHead, EmptyState, Field, Input } from "../../components/ui";
import { urlaubstage } from "../../lib/abwesenheit/arbeitszeit";
import { ART_LABEL, darfEntscheiden, endeVon, gleichzeitigAbwesend, istAntrag, urlaubsStand, zahl } from "../../lib/abwesenheit/urlaub";
import { useSession } from "../../lib/session";
import { useData } from "../../lib/store";
import type { Abwesenheit as Eintrag, Dataset } from "../../lib/types";
import { eintragInfo, zeitraum } from "./shared";

/** Krankmeldungen, die noch nicht an die Lohnbuchhaltung gemeldet sind (nicht storniert). */
export const ungemeldeteKrankmeldungen = (data: Dataset) => data.abwesenheiten.filter((a) => a.art === "krank" && a.status === "genehmigt" && !a.gemeldetAm);

export function Genehmigen({ data, me, today }: { data: Dataset; me: string; today: string }) {
  const { user } = useSession();
  const name = (id: string) => data.mitarbeiter.find((m) => m.id === id)?.name ?? "Unbekannt";
  const offen = data.abwesenheiten.filter((a) => istAntrag(a) && a.status === "offen").sort((a, b) => a.von.localeCompare(b.von));
  const krank = ungemeldeteKrankmeldungen(data).sort((a, b) => a.von.localeCompare(b.von));
  return (
    <>
      {offen.length ? (
        offen.map((a) => <AntragKarte key={a.id} a={a} data={data} name={name} today={today} darf={darfEntscheiden({ id: me, role: user.role }, a)} eigener={a.userId === me} />)
      ) : (
        <Card>
          <EmptyState icon={<Check size={18} />} title="Keine offenen Anträge" />
        </Card>
      )}
      <Card>
        <CardHead title="Krankmeldungen an die Lohnbuchhaltung" sub="Noch nicht gemeldet. Wer meldet und wann, wird gespeichert." icon={<Send size={16} />} />
        <div className="card-body flush">
          {krank.length ? (
            <ul className="list">
              {krank.map((a) => (
                <KrankMeldenZeile key={a.id} a={a} name={name(a.userId)} today={today} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Check size={18} />} title="Alle Krankmeldungen sind gemeldet" />
          )}
        </div>
      </Card>
    </>
  );
}

function KrankMeldenZeile({ a, name, today }: { a: Eintrag; name: string; today: string }) {
  const { mutate } = useData();
  const toast = useToast();
  const [am, setAm] = useState(today);
  async function melden() {
    const res = await mutate((r) => r.setKrankGemeldet(a.id, am));
    toast(res.ok ? `Krankmeldung von ${name} als gemeldet vermerkt` : res.error, res.ok ? "ok" : "danger");
  }
  return (
    <li className="list-item abw-zeile">
      <span className="list-item-main">
        <span className="list-item-title">
          {name} · {zeitraum(a)}
        </span>
        <span className="list-item-sub">{[!a.bis && "noch krank", a.erfasstVon && `nachgetragen von ${a.erfasstVon}`].filter(Boolean).join(" · ") || " "}</span>
      </span>
      <span className="abw-gesund">
        <Input type="date" aria-label={`Gemeldet am (${name})`} value={am} min={a.von} onChange={(e) => setAm(e.target.value)} />
        <Button size="sm" onClick={() => void melden()} disabled={!am}>
          Als gemeldet vermerken
        </Button>
      </span>
    </li>
  );
}

function AntragKarte({ a, data, name, today, darf, eigener }: { a: Eintrag; data: Dataset; name: (id: string) => string; today: string; darf: boolean; eigener: boolean }) {
  const { mutate } = useData();
  const toast = useToast();
  const [ablehnen, setAblehnen] = useState(false);
  const [grund, setGrund] = useState("");
  const [busy, setBusy] = useState(false);
  const modelle = data.arbeitszeitModelle ?? [];
  // Jahre, in die der Antrag Tage legt (ein Antrag bis Neujahr hat im neuen Jahr keine)
  const jahre = [...new Set([a.von.slice(0, 4), (a.bis ?? a.von).slice(0, 4)])].map(Number).filter((j) => !a.bis || urlaubstage(a.userId, a.von, a.bis, modelle, { halberTag: a.halberTag, jahr: j }) > 0);
  const gleichzeitig = gleichzeitigAbwesend(a, data.abwesenheiten, today);
  const urlaub = a.art === "urlaub";

  async function entscheiden(status: "genehmigt" | "abgelehnt") {
    setBusy(true);
    const res = await mutate((r) => r.decideUrlaub(a.id, status, grund));
    setBusy(false);
    toast(res.ok ? (status === "genehmigt" ? `${ART_LABEL[a.art]} genehmigt` : "Antrag abgelehnt") : res.error, res.ok ? "ok" : "danger");
  }

  return (
    <Card>
      <CardHead
        title={`${name(a.userId)} · ${ART_LABEL[a.art]}`}
        sub={`${eintragInfo(a)}${a.notiz ? ` · „${a.notiz}“` : ""}`}
        actions={
          darf && !ablehnen ? (
            <>
              <Button size="sm" icon={<X size={14} />} onClick={() => setAblehnen(true)} disabled={busy}>
                Ablehnen
              </Button>
              <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={() => void entscheiden("genehmigt")} disabled={busy}>
                Genehmigen
              </Button>
            </>
          ) : undefined
        }
      />
      <CardBody>
        <div className="stack-sm">
          <p className="abw-info">
            {urlaub ? (
              jahre.map((j) => {
                const s = urlaubsStand(a.userId, j, data.abwesenheiten, data.urlaubsAnspruch, { modelle, heute: today });
                const n = a.bis ? urlaubstage(a.userId, a.von, a.bis, modelle, { halberTag: a.halberTag, jahr: j }) : 0;
                return (
                  <span key={j}>
                    {jahre.length > 1 && `${zahl(n)} Tage in ${j}. `}Saldo {j} danach: <strong data-negativ={s.rest < 0 || undefined}>{zahl(s.rest)}</strong> <span className="muted">(alle offenen Anträge abgezogen)</span>
                  </span>
                );
              })
            ) : (
              <span>Überstundenabbau zählt nicht gegen das Urlaubskonto.</span>
            )}
          </p>
          {gleichzeitig.length > 0 ? (
            <p className="form-note" role="status">
              Im gleichen Zeitraum bereits abwesend: {gleichzeitig.map((g) => `${name(g.userId)} (${ART_LABEL[g.art]}, ${zeitraum({ von: g.von, bis: g.bis ?? endeVon(g, today) })})`).join("; ")}
            </p>
          ) : (
            <p className="muted abw-info">Niemand sonst ist in diesem Zeitraum abwesend.</p>
          )}
          {eigener && <p className="form-note">Das ist dein eigener Antrag. Entscheiden muss ihn ein anderer Admin.</p>}
          {ablehnen && (
            <form
              className="abw-ablehnen"
              onSubmit={(e) => {
                e.preventDefault();
                void entscheiden("abgelehnt");
              }}
            >
              <Field label="Begründung (optional, kurz)" htmlFor={`grund-${a.id}`}>
                <Input id={`grund-${a.id}`} value={grund} maxLength={300} onChange={(e) => setGrund(e.target.value)} autoFocus autoComplete="off" />
              </Field>
              <div className="edit-actions">
                <Button size="sm" onClick={() => setAblehnen(false)} disabled={busy}>
                  Abbrechen
                </Button>
                <Button size="sm" variant="destructive" type="submit" disabled={busy}>
                  Antrag ablehnen
                </Button>
              </div>
            </form>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
