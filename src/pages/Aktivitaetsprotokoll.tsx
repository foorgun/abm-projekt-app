import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ScrollText, Search, ShieldAlert, X } from "lucide-react";
import { PageHead } from "../components/layout/PageHead";
import { Button, Card, CellTip, DataTable, EmptyState, ErrorState, Input, Select, TableSkeleton, type Column } from "../components/ui";
import { ACTIVITY_KIND_LABEL, ACTIVITY_PERIOD_LABEL, type ActivityLogFilter, type ActivityLogResult, type ActivityPeriod } from "../lib/activityLog";
import { formatDateTime } from "../lib/format";
import { projectTitle } from "../lib/projects";
import { useSession } from "../lib/session";
import { useData } from "../lib/store";
import type { Activity, ActivityKind, Project } from "../lib/types";
import { NARROW, useMediaQuery } from "../lib/useMedia";
import { ACTIVITY_ICON } from "./project/ActivityTab";

const PAGE = 50;
const KINDS = Object.keys(ACTIVITY_KIND_LABEL) as ActivityKind[];
const PERIODS = Object.keys(ACTIVITY_PERIOD_LABEL) as ActivityPeriod[];

/**
 * Aktivitätsprotokoll: wer hat wann was gemacht, über alle Projekte (Verwaltung, nur Admins).
 * Quelle ist public.activities (nicht änderbar, nicht löschbar; Migration 0002/0016). Filter stehen in der URL,
 * geladen wird seitenweise über Repo.activityLog.
 */
export function Aktivitaetsprotokoll() {
  const { user } = useSession();
  const head = <PageHead title="Aktivitätsprotokoll" sub="Wer hat wann was gemacht, über alle Projekte. Einträge lassen sich nicht ändern oder löschen." />;
  if (user.role !== "admin") {
    return (
      <>
        {head}
        <Card>
          <EmptyState icon={<ShieldAlert size={18} />} title="Diese Seite ist nur für Admins sichtbar" />
        </Card>
      </>
    );
  }
  return (
    <>
      {head}
      <Protokoll />
    </>
  );
}

function Protokoll() {
  const { data, repo } = useData();
  const narrow = useMediaQuery(NARROW);
  const [params, setParams] = useSearchParams();
  const [result, setResult] = useState<ActivityLogResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actors, setActors] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [retry, setRetry] = useState(0);
  const [q, setQ] = useState(params.get("q") ?? "");

  const filter = useMemo<ActivityLogFilter>(
    () => ({
      q: params.get("q") ?? "",
      actor: params.get("person") ?? undefined,
      projectId: params.get("projekt") ?? undefined,
      kind: (params.get("art") as ActivityKind | null) ?? undefined,
      period: (params.get("zeitraum") as ActivityPeriod | null) ?? "alle",
    }),
    [params],
  );
  const filtered = Boolean(filter.q || filter.actor || filter.projectId || filter.kind || (filter.period && filter.period !== "alle"));
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
    setLimit(PAGE);
  };
  const reset = () => {
    setQ("");
    setParams(new URLSearchParams(), { replace: true });
    setLimit(PAGE);
  };

  // Suche leicht verzögert in die URL schreiben (nicht bei jedem Tastendruck neu laden)
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q.trim()) set({ q: q.trim() || null });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Neu laden bei anderem Filter, mehr Zeilen oder geändertem Datenbestand (neue Einträge)
  const seq = useRef(0);
  useEffect(() => {
    if (!data) return;
    const mine = ++seq.current;
    setError(null);
    repo
      .activityLog({ ...filter, limit })
      .then((r) => mine === seq.current && setResult(r))
      .catch((e) => mine === seq.current && setError(e instanceof Error ? e.message : String(e)));
  }, [repo, filter, limit, data, retry]);

  useEffect(() => {
    let alive = true;
    repo.activityActors().then(
      (names) => alive && setActors(names),
      () => alive && setActors([]), // ohne Namensliste bleibt nur "Alle Personen"; das Protokoll selbst lädt trotzdem
    );
    return () => {
      alive = false;
    };
  }, [repo]);

  const projectById = useMemo(() => new Map((data?.projects ?? []).map((p) => [p.id, p])), [data]);
  const projectOptions = useMemo(() => [...(data?.projects ?? [])].sort((a, b) => a.bauherrLabel.localeCompare(b.bauherrLabel, "de")), [data]);
  // Eine Person aus einem Link, die (noch) nicht in der Liste steht, trotzdem anzeigen
  const actorList = filter.actor && !actors.includes(filter.actor) ? [filter.actor, ...actors] : actors;

  const columns: Column<Activity>[] = [
    { key: "at", header: "Zeitpunkt", render: (a) => <time dateTime={a.at}>{formatDateTime(a.at)}</time>, className: "nowrap" },
    { key: "actor", header: "Person", strong: true, render: (a) => a.actor, className: "nowrap" },
    { key: "kind", header: "Art", render: (a) => <KindLabel kind={a.kind} />, className: "nowrap" },
    { key: "project", header: "Projekt", render: (a) => <ProjectLink project={a.projectId ? projectById.get(a.projectId) : undefined} /> },
    {
      key: "text",
      header: "Was",
      render: (a) => (
        <CellTip className="log-text" content={a.text}>
          {a.text}
        </CellTip>
      ),
    },
  ];

  return (
    <Card>
      <div className="filters" role="search">
        <Input icon={<Search size={15} />} type="search" placeholder="Im Text suchen" aria-label="Protokoll durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select
          aria-label="Person"
          value={filter.actor ?? ""}
          onChange={(e) => set({ person: e.target.value || null })}
          options={[{ value: "", label: "Alle Personen" }, ...actorList.map((n) => ({ value: n, label: n }))]}
        />
        <Select
          aria-label="Projekt"
          value={filter.projectId ?? ""}
          onChange={(e) => set({ projekt: e.target.value || null })}
          options={[{ value: "", label: "Alle Projekte" }, ...projectOptions.map((p) => ({ value: p.id, label: projectTitle(p) }))]}
        />
        <Select
          aria-label="Art"
          value={filter.kind ?? ""}
          onChange={(e) => set({ art: e.target.value || null })}
          options={[{ value: "", label: "Alle Arten" }, ...KINDS.map((k) => ({ value: k, label: ACTIVITY_KIND_LABEL[k] }))]}
        />
        <Select
          aria-label="Zeitraum"
          value={filter.period ?? "alle"}
          onChange={(e) => set({ zeitraum: e.target.value === "alle" ? null : e.target.value })}
          options={PERIODS.map((k) => ({ value: k, label: ACTIVITY_PERIOD_LABEL[k] }))}
        />
      </div>
      <div className="filters-row2">
        <span className="muted" aria-live="polite">
          {result ? `${result.total.toLocaleString("de-DE")} ${result.total === 1 ? "Eintrag" : "Einträge"}` : "Lädt …"}
        </span>
        {filtered && (
          <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={reset}>
            Filter zurücksetzen
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => setRetry((n) => n + 1)} />
      ) : !result ? (
        <TableSkeleton rows={8} cols={5} />
      ) : !result.rows.length ? (
        <EmptyState
          icon={<ScrollText size={18} />}
          title={filtered ? "Keine Einträge für diese Filter" : "Noch keine Einträge"}
          text={filtered ? "Passe die Suche oder die Filter an." : "Schritte, Dateien, Statuswechsel und Rechnungen erscheinen hier."}
          action={
            filtered ? (
              <Button size="sm" onClick={reset}>
                Filter zurücksetzen
              </Button>
            ) : undefined
          }
        />
      ) : narrow ? (
        <ol className="timeline log-timeline" aria-label="Aktivitätsprotokoll">
          {result.rows.map((a) => {
            const Icon = ACTIVITY_ICON[a.kind];
            const p = a.projectId ? projectById.get(a.projectId) : undefined;
            return (
              <li key={a.id} className="timeline-item" data-kind={a.kind}>
                <span className="timeline-icon" aria-hidden>
                  <Icon size={14} />
                </span>
                <div className="timeline-main">
                  <span className="timeline-text">{a.text}</span>
                  <span className="timeline-meta">
                    {a.actor} · <time dateTime={a.at}>{formatDateTime(a.at)}</time>
                    {p && (
                      <>
                        {" · "}
                        <ProjectLink project={p} />
                      </>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <DataTable label="Aktivitätsprotokoll" rows={result.rows} columns={columns} rowKey={(a) => a.id} compact stickyFirst />
      )}
      {result && result.rows.length < result.total && (
        <div className="card-foot">
          <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
            Weitere anzeigen ({result.rows.length} von {result.total.toLocaleString("de-DE")})
          </Button>
        </div>
      )}
    </Card>
  );
}

function KindLabel({ kind }: { kind: ActivityKind }) {
  const Icon = ACTIVITY_ICON[kind];
  return (
    <span className="log-kind">
      <Icon size={14} aria-hidden />
      {ACTIVITY_KIND_LABEL[kind]}
    </span>
  );
}

function ProjectLink({ project }: { project: Project | undefined }) {
  if (!project) return <span className="muted">–</span>;
  return <Link to={`/projekte/${project.id}?tab=aktivitaet`}>{projectTitle(project)}</Link>;
}
