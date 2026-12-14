// Personendetails für Admins (Seite "Urlaub & Krankheit" › Team): Urlaubskonto, Arbeitszeitmodell, Nachtrag,
// Einträge mit Storno und Meldestatus, Bestätigungen und Protokoll. Die Datenbank prüft jede Aktion selbst (0034).
import { useEffect, useState, type FormEvent } from "react";
import { useToast } from "../../components/Toast";
import { Button, Checkbox, Drawer, ErrorState, Field, Input, Pill, Select, Skeleton } from "../../components/ui";
import { anspruchVorschlag, arbeitstageText, STANDARD_ANSPRUCH, WOCHENTAG_KURZ } from "../../lib/abwesenheit/arbeitszeit";
import { protokollText } from "../../lib/abwesenheit/protokoll";
import { ART_LABEL, darfNachtragen, darfStornieren, pruefeKrank, pruefeUrlaub, STATUS_LABEL, urlaubsStand, zahl } from "../../lib/abwesenheit/urlaub";
import { formatDate, formatDateTime } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useData } from "../../lib/store";
import type { Abwesenheit as Eintrag, Dataset, PersonalProtokollEintrag, StaffMember } from "../../lib/types";
import { eintragInfo, STATUS_TONE, tageText, zahlAus } from "./shared";

interface Props {
  person: StaffMember;
  data: Dataset;
  me: string;
  today: string;
  jahr: number;
  onClose: () => void;
}

export function PersonDetail({ person, data, me, today, jahr, onClose }: Props) {
  const modelle = data.arbeitszeitModelle ?? [];
  const s = urlaubsStand(person.id, jahr, data.abwesenheiten, data.urlaubsAnspruch, { modelle, heute: today });
  return (
    <Drawer title={`${person.name} · ${jahr}`} onClose={onClose} wide>
      <p className="abw-info">
        <span>
          Gesamtanspruch <strong>{zahl(s.anspruch + s.uebertrag)}</strong>
        </span>
        <span>
          genommen <strong>{zahl(s.genommen)}</strong>
        </span>
        <span>
          geplant <strong>{zahl(s.geplant)}</strong>
        </span>
        <span>
          offen <strong>{zahl(s.beantragt)}</strong>
        </span>
        <span>
          Saldo <strong data-negativ={s.saldo < 0 || undefined}>{zahl(s.saldo)}</strong>
        </span>
        {s.uebertrag > 0 && <span>Übertrag verbraucht {zahl(s.ausUebertrag)} von {zahl(s.uebertrag)}</span>}
        <span>Krank {zahl(s.krank)}</span>
        <span>
          Überstundenabbau {tageText(s.ueberstundenTage) || "0 Tage"}
          {s.ueberstundenStunden ? ` / ${zahl(s.ueberstundenStunden)} Std.` : ""}
        </span>
      </p>
      <Konto key={`konto-${person.id}-${jahr}`} person={person} data={data} jahr={jahr} />
      <Arbeitszeit person={person} data={data} jahr={jahr} />
      <Nachtrag person={person} data={data} me={me} today={today} />
      <Eintraege person={person} data={data} me={me} today={today} jahr={jahr} />
      <Bestaetigungen person={person} data={data} />
      <Protokoll person={person} data={data} />
      <Urlaubsbereich person={person} onClose={onClose} />
    </Drawer>
  );
}

// ------------------------------------------------------------------------------------------- Urlaubsbereich (0035)

/** Person aus dem Urlaubsbereich nehmen, z. B. einen Admin, der nicht im Büro angestellt ist. Rechte bleiben gleich. */
function Urlaubsbereich({ person, onClose }: { person: StaffMember; onClose: () => void }) {
  const { mutate } = useData();
  const toast = useToast();
  const [frage, setFrage] = useState(false);
  const [busy, setBusy] = useState(false);

  async function herausnehmen() {
    setBusy(true);
    const res = await mutate((r) => r.setUrlaubskonto(person.id, false));
    setBusy(false);
    toast(res.ok ? `${person.name} ist nicht mehr im Urlaubsbereich` : res.error, res.ok ? "ok" : "danger");
    if (res.ok) onClose();
  }

  return (
    <section className="drawer-section">
      <h3>Urlaubsbereich</h3>
      <p className="muted">
        Für Konten ohne Anstellung, z. B. Inhaber oder externe Admins. Die Person verschwindet aus Jahresübersicht, Kalender und Export und
        hat keinen Reiter „Mein Urlaub“. Rechte und bisherige Einträge bleiben, Wiederaufnahme jederzeit unten in der Jahresübersicht.
      </p>
      {frage ? (
        <div className="edit-actions">
          <Button size="sm" variant="ghost" onClick={() => setFrage(false)} disabled={busy}>
            Abbrechen
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void herausnehmen()} disabled={busy}>
            {person.name} herausnehmen
          </Button>
        </div>
      ) : (
        <div className="edit-actions">
          <Button size="sm" onClick={() => setFrage(true)}>
            Kein Urlaubskonto führen
          </Button>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------- Urlaubskonto

function Konto({ person, data, jahr }: { person: StaffMember; data: Dataset; jahr: number }) {
  const { mutate } = useData();
  const toast = useToast();
  const row = data.urlaubsAnspruch.find((a) => a.userId === person.id && a.jahr === jahr);
  const vorschlag = anspruchVorschlag(person.id, jahr, data.arbeitszeitModelle);
  const [tage, setTage] = useState(String(row?.tage ?? vorschlag ?? STANDARD_ANSPRUCH).replace(".", ","));
  const [uebertrag, setUebertrag] = useState(String(row?.uebertrag ?? 0).replace(".", ","));
  const [urlaubAlt, setUrlaubAlt] = useState(String(row?.uebernommenUrlaub ?? 0).replace(".", ","));
  const [krankAlt, setKrankAlt] = useState(String(row?.uebernommenKrank ?? 0).replace(".", ","));
  const [notiz, setNotiz] = useState(row?.notiz ?? "");
  const [busy, setBusy] = useState(false);
  const werte = [tage, uebertrag, urlaubAlt, krankAlt].map(zahlAus);
  const gueltig = werte.every((n) => n >= 0 && n <= 366 && Number.isInteger(n * 2));

  async function speichern(e: FormEvent) {
    e.preventDefault();
    if (!gueltig) return;
    setBusy(true);
    const [t, u, ua, ka] = werte;
    const res = await mutate((r) => r.setUrlaubsAnspruch(person.id, jahr, { tage: t, uebertrag: u, uebernommenUrlaub: ua, uebernommenKrank: ka, notiz }));
    setBusy(false);
    toast(res.ok ? `Urlaubskonto ${jahr} für ${person.name} gespeichert` : res.error, res.ok ? "ok" : "danger");
  }

  return (
    <section className="drawer-section">
      <h3>Urlaubskonto {jahr}</h3>
      <form className="dialog-form" onSubmit={speichern} noValidate>
        <div className="dialog-row">
          <Field label="Jahresurlaub" htmlFor="konto-tage" hint={vorschlag != null ? `Aus dem Arbeitszeitmodell: ${zahl(vorschlag)}` : `Ohne Modell gelten ${STANDARD_ANSPRUCH}.`}>
            <Input id="konto-tage" inputMode="decimal" value={tage} onChange={(e) => setTage(e.target.value)} />
          </Field>
          <Field label={`Übertrag aus ${jahr - 1}`} htmlFor="konto-uebertrag" hint="Resturlaub, getrennt geführt">
            <Input id="konto-uebertrag" inputMode="decimal" value={uebertrag} onChange={(e) => setUebertrag(e.target.value)} />
          </Field>
        </div>
        <div className="dialog-row">
          <Field label="Urlaub aus bisheriger Liste" htmlFor="konto-alt-urlaub" hint="Genommene Tage, die nicht einzeln in der App stehen">
            <Input id="konto-alt-urlaub" inputMode="decimal" value={urlaubAlt} onChange={(e) => setUrlaubAlt(e.target.value)} />
          </Field>
          <Field label="Krankheitstage aus bisheriger Liste" htmlFor="konto-alt-krank" hint="Ohne Einzeldaten">
            <Input id="konto-alt-krank" inputMode="decimal" value={krankAlt} onChange={(e) => setKrankAlt(e.target.value)} />
          </Field>
        </div>
        <Field label="Notiz (sieht auch die Person)" htmlFor="konto-notiz" hint="z. B. Übertragung vereinbart, Januarurlaub aus dem Rest">
          <Input id="konto-notiz" value={notiz} maxLength={500} onChange={(e) => setNotiz(e.target.value)} autoComplete="off" />
        </Field>
        {!gueltig && (
          <p className="form-error" role="alert">
            Bitte Tage zwischen 0 und 366 eintragen, ganze oder halbe.
          </p>
        )}
        <div className="edit-actions">
          {vorschlag != null && zahlAus(tage) !== vorschlag && (
            <Button size="sm" variant="ghost" onClick={() => setTage(zahl(vorschlag))}>
              Vorschlag {zahl(vorschlag)} übernehmen
            </Button>
          )}
          <Button size="sm" variant="primary" type="submit" disabled={busy || !gueltig}>
            Konto speichern
          </Button>
        </div>
      </form>
    </section>
  );
}

// ------------------------------------------------------------------------------------------- Arbeitszeitmodell

function Arbeitszeit({ person, data, jahr }: { person: StaffMember; data: Dataset; jahr: number }) {
  const { mutate } = useData();
  const toast = useToast();
  const eigene = (data.arbeitszeitModelle ?? []).filter((m) => m.userId === person.id).sort((a, b) => b.gueltigAb.localeCompare(a.gueltigAb));
  const aktuell = eigene[0];
  const [ab, setAb] = useState(`${jahr}-01-01`);
  const [tage, setTage] = useState<number[]>(aktuell?.arbeitstage ?? [1, 2, 3, 4, 5]);
  const [stunden, setStunden] = useState(aktuell?.wochenstunden != null ? zahl(aktuell.wochenstunden) : "");
  const [vertrag, setVertrag] = useState(zahl(aktuell?.urlaubVertrag ?? STANDARD_ANSPRUCH));
  const [notiz, setNotiz] = useState("");
  const [busy, setBusy] = useState(false);
  const std = stunden.trim() ? zahlAus(stunden) : null;
  const v = zahlAus(vertrag);
  const fehler = !tage.length ? "Mindestens ein Arbeitstag." : std != null && !(std > 0 && std <= 80) ? "Wochenstunden zwischen 0 und 80." : !(v >= 0 && v <= 60) ? "Vertragsurlaub zwischen 0 und 60." : !ab ? "Bitte ein Gültigkeitsdatum wählen." : null;
  const vorhanden = eigene.some((m) => m.gueltigAb === ab);

  async function speichern(e: FormEvent) {
    e.preventDefault();
    if (fehler) return;
    setBusy(true);
    const res = await mutate((r) => r.setArbeitszeitModell({ userId: person.id, gueltigAb: ab, arbeitstage: tage, wochenstunden: std, urlaubVertrag: v, notiz }));
    setBusy(false);
    toast(res.ok ? `Arbeitszeitmodell ab ${formatDate(ab)} gespeichert` : res.error, res.ok ? "ok" : "danger", res.ok ? "Betroffene Einträge sind neu gerechnet. Den Jahresurlaub bitte im Konto prüfen." : undefined);
    if (res.ok) setNotiz("");
  }

  return (
    <section className="drawer-section">
      <h3>Arbeitszeitmodell</h3>
      {eigene.length ? (
        <ul className="list abw-liste-kompakt">
          {eigene.map((m) => (
            <li key={m.gueltigAb} className="list-item">
              <span className="list-item-main">
                <span className="list-item-title">
                  ab {formatDate(m.gueltigAb)}: {arbeitstageText(m.arbeitstage)}
                  {m.wochenstunden != null && `, ${zahl(m.wochenstunden)} Std./Woche`}, Vertragsurlaub {zahl(m.urlaubVertrag)}
                </span>
                <span className="list-item-sub">{[m.notiz, m.geaendertVon && `gesetzt von ${m.geaendertVon}`].filter(Boolean).join(" · ") || " "}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted abw-info">Kein Modell hinterlegt: es gilt Montag bis Freitag und {STANDARD_ANSPRUCH} Tage Vertragsurlaub.</p>
      )}
      <form className="dialog-form" onSubmit={speichern} noValidate>
        <fieldset className="abw-wochentage">
          <legend>Arbeitstage</legend>
          {WOCHENTAG_KURZ.map((k, i) => (
            <Checkbox key={k} label={k} checked={tage.includes(i + 1)} onChange={(e) => setTage((t) => (e.target.checked ? [...t, i + 1].sort((a, b) => a - b) : t.filter((x) => x !== i + 1)))} />
          ))}
        </fieldset>
        <div className="dialog-row">
          <Field label="Gültig ab" htmlFor="az-ab" hint={vorhanden ? "Für dieses Datum gibt es schon ein Modell: es wird geändert." : undefined}>
            <Input id="az-ab" type="date" value={ab} onChange={(e) => setAb(e.target.value)} />
          </Field>
          <Field label="Wochenstunden (optional)" htmlFor="az-std">
            <Input id="az-std" inputMode="decimal" value={stunden} onChange={(e) => setStunden(e.target.value)} />
          </Field>
          <Field label="Vertragsurlaub" htmlFor="az-vertrag" hint="bezogen auf 5 Tage/Woche">
            <Input id="az-vertrag" inputMode="decimal" value={vertrag} onChange={(e) => setVertrag(e.target.value)} />
          </Field>
        </div>
        <Field label="Notiz (optional)" htmlFor="az-notiz">
          <Input id="az-notiz" value={notiz} maxLength={300} onChange={(e) => setNotiz(e.target.value)} placeholder="z. B. Vertragsänderung vom …" autoComplete="off" />
        </Field>
        {tage.length > 0 && !fehler && (
          <p className="abw-werktage">
            Ergibt {zahl(Math.round(((v * tage.length) / 5) * 2) / 2)} Urlaubstage im Jahr bei {tage.length} {tage.length === 1 ? "Arbeitstag" : "Arbeitstagen"} pro Woche.
          </p>
        )}
        {fehler && (
          <p className="form-error" role="alert">
            {fehler}
          </p>
        )}
        <div className="edit-actions">
          <Button size="sm" type="submit" disabled={busy || Boolean(fehler)}>
            {vorhanden ? "Modell ändern" : "Modell anlegen"}
          </Button>
        </div>
      </form>
    </section>
  );
}

// ------------------------------------------------------------------------------------------- Nachtrag

function Nachtrag({ person, data, me, today }: { person: StaffMember; data: Dataset; me: string; today: string }) {
  const { mutate } = useData();
  const toast = useToast();
  const { user } = useSession();
  const [art, setArt] = useState<"urlaub" | "ueberstunden" | "krank">("urlaub");
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [halb, setHalb] = useState(false);
  const [stunden, setStunden] = useState("");
  const [notiz, setNotiz] = useState("");
  const [gemeldet, setGemeldet] = useState("");
  const [busy, setBusy] = useState(false);
  if (!darfNachtragen({ id: me, role: user.role }, person.id)) {
    return (
      <section className="drawer-section">
        <h3>Nachtragen</h3>
        <p className="muted abw-info">{person.id === me ? "Für dich selbst trägt ein anderer Admin nach (Vier-Augen-Prinzip). Eigenen Urlaub bitte unter „Mein Urlaub“ beantragen." : "Nur Admins tragen nach."}</p>
      </section>
    );
  }
  const krank = art === "krank";
  const halberTag = !krank && halb && Boolean(von) && von === bis;
  const std = zahlAus(stunden);
  const modelle = data.arbeitszeitModelle ?? [];
  const pruefung = !krank && von && bis ? pruefeUrlaub({ userId: person.id, von, bis, halberTag, art }, data.abwesenheiten, data.urlaubsAnspruch, today, modelle) : null;
  const fehler = krank
    ? von
      ? pruefeKrank({ userId: person.id, von, bis: bis || null }, data.abwesenheiten, today)
      : []
    : [...(pruefung?.fehler ?? []), ...(art === "ueberstunden" && stunden.trim() && !(std > 0 && std <= 999) ? ["Bitte Stunden größer als 0 eintragen."] : [])];
  const bereit = Boolean(von) && (krank || Boolean(bis)) && fehler.length === 0;

  async function nachtragen(e: FormEvent) {
    e.preventDefault();
    if (!bereit) return;
    setBusy(true);
    const res = await mutate((r) =>
      r.nachtragen({ userId: person.id, art, von, bis: bis || null, halberTag, stunden: art === "ueberstunden" && stunden.trim() ? std : null, notiz: krank ? null : notiz, gemeldetAm: krank && gemeldet ? gemeldet : null }),
    );
    setBusy(false);
    toast(res.ok ? `${ART_LABEL[art]} für ${person.name} nachgetragen` : res.error, res.ok ? "ok" : "danger");
    if (res.ok) {
      setVon("");
      setBis("");
      setHalb(false);
      setStunden("");
      setNotiz("");
      setGemeldet("");
    }
  }

  return (
    <section className="drawer-section">
      <h3>Nachtragen (sofort genehmigt)</h3>
      <form className="dialog-form" onSubmit={nachtragen} noValidate>
        <div className="dialog-row">
          <Field label="Art" htmlFor="nt-art">
            <Select
              id="nt-art"
              value={art}
              onChange={(e) => setArt(e.target.value as typeof art)}
              options={[
                { value: "urlaub", label: "Urlaub" },
                { value: "ueberstunden", label: "Überstundenabbau" },
                { value: "krank", label: "Krankmeldung" },
              ]}
            />
          </Field>
          <Field label="Von" htmlFor="nt-von">
            <Input id="nt-von" type="date" value={von} onChange={(e) => (setVon(e.target.value), (!bis || bis < e.target.value) && setBis(e.target.value))} />
          </Field>
          <Field label={krank ? "Bis (optional)" : "Bis"} htmlFor="nt-bis">
            <Input id="nt-bis" type="date" value={bis} min={von || undefined} onChange={(e) => setBis(e.target.value)} />
          </Field>
        </div>
        <div className="dialog-row">
          {!krank && <Checkbox label="halber Tag" checked={halberTag} disabled={!von || von !== bis} onChange={(e) => setHalb(e.target.checked)} />}
          {art === "ueberstunden" && (
            <Field label="Stunden (optional)" htmlFor="nt-std">
              <Input id="nt-std" inputMode="decimal" value={stunden} onChange={(e) => setStunden(e.target.value)} />
            </Field>
          )}
          {krank ? (
            <Field label="An Lohnbuchhaltung gemeldet am (optional)" htmlFor="nt-gemeldet">
              <Input id="nt-gemeldet" type="date" value={gemeldet} onChange={(e) => setGemeldet(e.target.value)} />
            </Field>
          ) : (
            <Field label="Notiz (optional)" htmlFor="nt-notiz">
              <Input id="nt-notiz" value={notiz} maxLength={500} onChange={(e) => setNotiz(e.target.value)} placeholder="z. B. aus der bisherigen Liste" autoComplete="off" />
            </Field>
          )}
        </div>
        {pruefung && !pruefung.fehler.length && <p className="abw-werktage">= {tageText(pruefung.werktage)} nach dem Arbeitszeitmodell</p>}
        {krank && <p className="form-note">Keine Diagnose eintragen. Es gibt dafür bewusst kein Feld.</p>}
        {fehler.map((f) => (
          <p key={f} className="form-error" role="alert">
            {f}
          </p>
        ))}
        <div className="edit-actions">
          <Button size="sm" type="submit" disabled={busy || !bereit}>
            Nachtragen
          </Button>
        </div>
      </form>
    </section>
  );
}

// ------------------------------------------------------------------------------------------- Einträge

function Eintraege({ person, data, me, today, jahr }: { person: StaffMember; data: Dataset; me: string; today: string; jahr: number }) {
  const liste = data.abwesenheiten
    .filter((a) => a.userId === person.id && a.von <= `${jahr}-12-31` && (a.bis ?? today) >= `${jahr}-01-01`)
    .sort((a, b) => b.von.localeCompare(a.von));
  return (
    <section className="drawer-section">
      <h3>Einträge {jahr}</h3>
      {liste.length ? (
        <ul className="list abw-liste-kompakt">
          {liste.map((a) => (
            <EintragZeile key={a.id} a={a} me={me} today={today} />
          ))}
        </ul>
      ) : (
        <p className="muted abw-info">Keine Einträge in {jahr}.</p>
      )}
    </section>
  );
}

function EintragZeile({ a, me, today }: { a: Eintrag; me: string; today: string }) {
  const { mutate } = useData();
  const toast = useToast();
  const { user } = useSession();
  const [storno, setStorno] = useState(false);
  const [grund, setGrund] = useState("");
  const [gemeldet, setGemeldet] = useState(today);
  const [busy, setBusy] = useState(false);
  const darf = darfStornieren({ id: me, role: user.role }, a);

  async function stornieren(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await mutate((r) => r.stornieren(a.id, grund));
    setBusy(false);
    if (res.ok) setStorno(false);
    toast(res.ok ? "Eintrag storniert" : res.error, res.ok ? "ok" : "danger", res.ok ? "Der Eintrag bleibt sichtbar und zählt nicht mehr." : undefined);
  }
  async function meldung(am: string | null) {
    setBusy(true);
    const res = await mutate((r) => r.setKrankGemeldet(a.id, am));
    setBusy(false);
    toast(res.ok ? (am ? "Als gemeldet vermerkt" : "Meldestatus zurückgesetzt") : res.error, res.ok ? "ok" : "danger");
  }

  const hinweise = [
    a.notiz,
    a.erfasstVon && `nachgetragen von ${a.erfasstVon}`,
    a.entscheidungVon && !a.erfasstVon && `entschieden von ${a.entscheidungVon}`,
    a.status === "abgelehnt" && (a.ablehnGrund ? `abgelehnt: ${a.ablehnGrund}` : "abgelehnt"),
    a.status === "storniert" && `storniert von ${a.storniertVon ?? "Admin"}${a.storniertAm ? ` am ${formatDate(a.storniertAm.slice(0, 10))}` : ""}${a.stornoGrund ? `: ${a.stornoGrund}` : ""}`,
    a.art === "krank" && a.status === "genehmigt" && (a.gemeldetAm ? `gemeldet am ${formatDate(a.gemeldetAm)}${a.gemeldetVon ? ` von ${a.gemeldetVon}` : ""}` : "noch nicht an die Lohnbuchhaltung gemeldet"),
  ].filter(Boolean);

  return (
    <li className="list-item abw-zeile" data-storniert={a.status === "storniert" || undefined}>
      <span className="list-item-main">
        <span className="list-item-title">
          {ART_LABEL[a.art]} · {eintragInfo(a)}
        </span>
        <span className="list-item-sub">{hinweise.join(" · ") || " "}</span>
        {storno && (
          <form className="abw-ablehnen" onSubmit={stornieren}>
            <Field label="Grund (kurz)" htmlFor={`storno-${a.id}`}>
              <Input id={`storno-${a.id}`} value={grund} maxLength={300} onChange={(e) => setGrund(e.target.value)} autoFocus autoComplete="off" placeholder="z. B. falsches Datum, richtig ist …" />
            </Field>
            <div className="edit-actions">
              <Button size="sm" onClick={() => setStorno(false)} disabled={busy}>
                Abbrechen
              </Button>
              <Button size="sm" variant="destructive" type="submit" disabled={busy}>
                Stornieren
              </Button>
            </div>
          </form>
        )}
      </span>
      <Pill tone={a.art === "krank" && a.status === "genehmigt" ? "info" : STATUS_TONE[a.status]}>{a.art === "krank" && a.status === "genehmigt" ? "krank" : STATUS_LABEL[a.status]}</Pill>
      {a.art === "krank" && a.status === "genehmigt" && user.role === "admin" && (
        a.gemeldetAm ? (
          <Button size="sm" variant="ghost" onClick={() => void meldung(null)} disabled={busy} title="Meldestatus zurücksetzen">
            Meldung zurücksetzen
          </Button>
        ) : (
          <span className="abw-gesund">
            <Input type="date" aria-label="Gemeldet am" value={gemeldet} min={a.von} onChange={(e) => setGemeldet(e.target.value)} />
            <Button size="sm" onClick={() => void meldung(gemeldet)} disabled={busy || !gemeldet}>
              Gemeldet
            </Button>
          </span>
        )
      )}
      {darf && !storno && (
        <Button size="sm" variant="ghost" onClick={() => setStorno(true)}>
          Stornieren
        </Button>
      )}
    </li>
  );
}

// ------------------------------------------------------------------------------------------- Bestätigungen und Protokoll

function Bestaetigungen({ person, data }: { person: StaffMember; data: Dataset }) {
  const liste = (data.urlaubFreigaben ?? []).filter((f) => f.userId === person.id).sort((a, b) => b.bestaetigtAm.localeCompare(a.bestaetigtAm));
  return (
    <section className="drawer-section">
      <h3>Bestätigungen durch {person.name}</h3>
      {liste.length ? (
        <ul className="list abw-liste-kompakt">
          {liste.map((f) => (
            <li key={f.id} className="list-item">
              <span className="list-item-main">
                <span className="list-item-title">
                  Übersicht {f.jahr} bestätigt am {formatDateTime(f.bestaetigtAm)}
                </span>
                <span className="list-item-sub">
                  {[f.stand.saldo != null && `Saldo ${zahl(f.stand.saldo)}`, f.stand.genommen != null && `genommen ${zahl(f.stand.genommen)}`, f.stand.geplant != null && `geplant ${zahl(f.stand.geplant)}`, f.stand.krank != null && `krank ${zahl(f.stand.krank)}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted abw-info">Noch keine Bestätigung.</p>
      )}
    </section>
  );
}

function Protokoll({ person, data }: { person: StaffMember; data: Dataset }) {
  const { repo } = useData();
  const [eintraege, setEintraege] = useState<PersonalProtokollEintrag[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setFehler(null);
    repo
      .personalProtokoll(person.id)
      .then((rows) => alive && setEintraege(rows))
      .catch((e) => alive && setFehler(e instanceof Error ? e.message : "Das Protokoll konnte nicht geladen werden"));
    return () => {
      alive = false;
    };
    // data: nach jeder Änderung neu laden
  }, [repo, person.id, data]);
  return (
    <section className="drawer-section">
      <h3>Protokoll</h3>
      {fehler ? (
        <ErrorState message={fehler} />
      ) : !eintraege ? (
        <Skeleton h={80} />
      ) : eintraege.length ? (
        <ul className="list abw-liste-kompakt">
          {eintraege.slice(0, 100).map((e) => (
            <li key={e.id} className="list-item">
              <span className="list-item-main">
                <span className="list-item-title">{protokollText(e)}</span>
                <span className="list-item-sub">
                  {formatDateTime(e.at)} · {e.actor}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted abw-info">Noch keine Einträge.</p>
      )}
    </section>
  );
}
