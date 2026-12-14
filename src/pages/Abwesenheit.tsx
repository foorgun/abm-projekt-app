import { useSearchParams } from "react-router-dom";
import { CalendarOff } from "lucide-react";
import { PageHead } from "../components/layout/PageHead";
import { Card, EmptyState, ErrorState, Skeleton, Tabs } from "../components/ui";
import { hatUrlaubskonto, istAntrag } from "../lib/abwesenheit/urlaub";
import { useSession } from "../lib/session";
import { useData } from "../lib/store";
import { Genehmigen, ungemeldeteKrankmeldungen } from "./abwesenheit/Genehmigen";
import { Kalender } from "./abwesenheit/Kalender";
import { MeinUrlaub } from "./abwesenheit/MeinUrlaub";
import { Team } from "./abwesenheit/Team";

type Tab = "mein" | "genehmigen" | "team" | "kalender";

/**
 * Urlaub und Krankheit. Admin und Mitarbeiter: eigener Urlaubsstand, Urlaub oder Überstundenabbau beantragen,
 * krank melden, Übersicht bestätigen, Kalender (andere nur als "abwesend").
 * Admin zusätzlich: Anträge anderer entscheiden (nie den eigenen), Krankmeldungen als gemeldet vermerken,
 * Jahresübersicht mit Export, Arbeitszeitmodelle, Konten, Nachträge, Storno und Protokoll.
 * Ohne eigenes Urlaubskonto (Migration 0035, z. B. ein Admin, der nicht angestellt ist): kein Reiter "Mein Urlaub".
 * Vertraulich: Mitarbeiter bekommen von der Datenbank nur die eigenen Zeilen (Migrationen 0012 und 0034), auch wenn
 * die Oberfläche einen Fehler hätte. Freiberufler haben keinen Zugang.
 */
export function Abwesenheit() {
  const { data, loading, error, reload, today } = useData();
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const admin = user.role === "admin";
  const eigenesKonto = !data?.meId || hatUrlaubskonto(data.mitarbeiter.find((m) => m.id === data.meId) ?? {});
  const tabs: Tab[] = (admin ? (["mein", "genehmigen", "team", "kalender"] as Tab[]) : (["mein", "kalender"] as Tab[])).filter((t) => t !== "mein" || eigenesKonto);
  const requested = params.get("reiter") as Tab | null;
  const tab: Tab = requested && tabs.includes(requested) ? requested : tabs[0];

  const head = <PageHead title="Urlaub & Krankheit" sub="Urlaub beantragen, krank melden und sehen, wer wann abwesend ist." />;

  if (user.role === "freiberufler") {
    return (
      <>
        {head}
        <Card>
          <EmptyState icon={<CalendarOff size={18} />} title="Diese Seite ist nur für Mitarbeiter sichtbar" />
        </Card>
      </>
    );
  }
  if (error) {
    return (
      <>
        {head}
        <Card>
          <ErrorState message={error} onRetry={() => void reload()} />
        </Card>
      </>
    );
  }
  if (loading || !data || !data.meId) {
    return (
      <>
        {head}
        <div className="stack" aria-busy="true">
          <Skeleton h={120} round />
          <Skeleton h={220} round />
        </div>
      </>
    );
  }

  const me = data.meId;
  const offen = admin ? data.abwesenheiten.filter((a) => istAntrag(a) && a.status === "offen" && a.userId !== me).length + ungemeldeteKrankmeldungen(data).length : 0;

  return (
    <>
      {head}
      <div className="stack">
        <Tabs<Tab>
          label="Bereiche"
          value={tab}
          onChange={(t) => setParams(t === tabs[0] ? {} : { reiter: t }, { replace: true })}
          items={tabs.map((t) => ({ key: t, label: { mein: "Mein Urlaub", genehmigen: "Genehmigen", team: "Team", kalender: "Kalender" }[t], count: t === "genehmigen" ? offen : undefined }))}
        />
        {tab === "mein" && eigenesKonto && <MeinUrlaub data={data} me={me} today={today} />}
        {tab === "genehmigen" && admin && <Genehmigen data={data} me={me} today={today} />}
        {tab === "team" && admin && <Team data={data} me={me} today={today} />}
        {tab === "kalender" && <Kalender data={data} me={me} today={today} admin={admin} />}
      </div>
    </>
  );
}
