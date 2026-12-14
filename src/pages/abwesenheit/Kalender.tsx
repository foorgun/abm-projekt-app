import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Card, CardBody, CardHead, ErrorState, IconButton, Skeleton } from "../../components/ui";
import { feiertagName } from "../../lib/abwesenheit/feiertage";
import { endeVon, hatUrlaubskonto } from "../../lib/abwesenheit/urlaub";
import { wochentag } from "../../lib/abwesenheit/werktage";
import { addDays, formatDate, formatMonth } from "../../lib/format";
import { useData } from "../../lib/store";
import type { AbwesenheitArt, Dataset, KalenderEintrag } from "../../lib/types";

// Kalender: wer wann abwesend ist. Andere sehen nur "abwesend", ohne Grund und ohne Urlaubstage (Datenbank, 0012).

export function Kalender({ data, me, today, admin }: { data: Dataset; me: string; today: string; admin: boolean }) {
  const { repo } = useData();
  const [monat, setMonat] = useState(`${today.slice(0, 7)}-01`);
  const [eintraege, setEintraege] = useState<KalenderEintrag[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [y, m] = monat.split("-").map(Number);
  const letzter = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const tage = useMemo(() => Array.from({ length: letzter }, (_, i) => addDays(monat, i)), [monat, letzter]);
  const schieben = (n: number) => setMonat(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10));

  useEffect(() => {
    let alive = true;
    setFehler(null);
    repo
      .kalenderAbwesenheiten(monat, addDays(monat, letzter - 1))
      .then((rows) => alive && setEintraege(rows))
      .catch((e) => alive && setFehler(e instanceof Error ? e.message : "Der Kalender konnte nicht geladen werden"));
    return () => {
      alive = false;
    };
    // data: nach jeder Änderung (neuer Antrag, Entscheidung) neu laden
  }, [repo, monat, letzter, data]);

  // Personen: das Team, soweit sichtbar, plus alle, die im Monat abwesend sind
  const personen = useMemo(() => {
    const ohneKonto = new Set(data.mitarbeiter.filter((p) => !hatUrlaubskonto(p)).map((p) => p.id));
    const map = new Map(data.mitarbeiter.filter(hatUrlaubskonto).map((p) => [p.id, p.name]));
    for (const e of eintraege ?? []) if (!map.has(e.userId) && !ohneKonto.has(e.userId)) map.set(e.userId, e.name);
    return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  }, [data.mitarbeiter, eintraege]);

  /** Grund eines Tages: Admins sehen ihn bei allen, alle anderen nur bei sich selbst (aus den eigenen Zeilen). */
  function zelle(userId: string, tag: string): AbwesenheitArt | "abwesend" | null {
    const e = (eintraege ?? []).find((x) => x.userId === userId && x.von <= tag && x.bis >= tag);
    if (!e) return null;
    if (e.art) return e.art;
    if (userId === me) return data.abwesenheiten.find((a) => a.userId === me && a.status === "genehmigt" && a.von <= tag && endeVon(a, today) >= tag)?.art ?? "abwesend";
    return "abwesend";
  }
  const ZEICHEN = { urlaub: "U", krank: "K", ueberstunden: "Ü", abwesend: "•" } as const;
  const TEXT = { urlaub: "Urlaub", krank: "krank", ueberstunden: "Überstundenabbau", abwesend: "abwesend" } as const;

  return (
    <Card>
      <CardHead
        title={formatMonth(monat)}
        sub={admin ? "Genehmigter Urlaub, Überstundenabbau und Krankmeldungen aller Mitarbeiter." : "Wer wann abwesend ist. Den Grund und Urlaubstage anderer siehst du nicht, nur deine eigenen."}
        actions={
          <>
            <IconButton label="Vorheriger Monat" size="sm" onClick={() => schieben(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <Button size="sm" variant="ghost" onClick={() => setMonat(`${today.slice(0, 7)}-01`)} disabled={monat === `${today.slice(0, 7)}-01`}>
              Heute
            </Button>
            <IconButton label="Nächster Monat" size="sm" onClick={() => schieben(1)}>
              <ChevronRight size={16} />
            </IconButton>
          </>
        }
      />
      <CardBody>
        {fehler ? (
          <ErrorState message={fehler} />
        ) : !eintraege ? (
          <Skeleton h={160} />
        ) : (
          <>
            <div className="abw-kalender-wrap">
              <table className="abw-kalender">
                <caption className="sr-only">Abwesenheiten im {formatMonth(monat)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    {tage.map((t) => (
                      <th key={t} scope="col" data-frei={wochentag(t) > 5 || feiertagName(t) ? true : undefined} data-heute={t === today || undefined} title={feiertagName(t) ?? undefined}>
                        <span className="abw-wt">{["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][wochentag(t) - 1]}</span>
                        {Number(t.slice(8))}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {personen.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">{p.name}</th>
                      {tage.map((t) => {
                        const art = zelle(p.id, t);
                        return (
                          <td key={t} data-art={art ?? undefined} data-frei={wochentag(t) > 5 || feiertagName(t) ? true : undefined} data-heute={t === today || undefined} title={art ? `${p.name}: ${TEXT[art]} am ${formatDate(t)}` : undefined}>
                            {art && (
                              <>
                                <span aria-hidden>{ZEICHEN[art]}</span>
                                <span className="sr-only">{TEXT[art]}</span>
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="termin-legende abw-legende" aria-label="Legende">
              <li>
                <span className="abw-probe" data-art="urlaub" aria-hidden>
                  U
                </span>{" "}
                Urlaub (genehmigt)
              </li>
              <li>
                <span className="abw-probe" data-art="ueberstunden" aria-hidden>
                  Ü
                </span>{" "}
                Überstundenabbau
              </li>
              <li>
                <span className="abw-probe" data-art="krank" aria-hidden>
                  K
                </span>{" "}
                krank
              </li>
              {!admin && (
                <li>
                  <span className="abw-probe" data-art="abwesend" aria-hidden>
                    •
                  </span>{" "}
                  abwesend (andere, ohne Grund)
                </li>
              )}
              <li>
                <span className="abw-probe" data-frei aria-hidden />
                Wochenende oder Feiertag
              </li>
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}
