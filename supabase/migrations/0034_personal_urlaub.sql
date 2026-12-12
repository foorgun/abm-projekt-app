-- ABM Projekt-App: Personalverwaltung für Urlaub und Krankheit (Vorgaben aus der Übergabe "Urlaub und Krankheit 2026").
--   * arbeitszeit_modelle: Arbeitstage je Woche, Wochenstunden und Vertragsurlaub je Person, mit Gültigkeitsdatum
--   * Urlaubstage zählen nach den Arbeitstagen der Person; arbeitsfreie Tage und Feiertage in BW zählen nicht;
--     24.12. und 31.12. zählen 0,5, wenn sie Arbeitstage sind; halbe Urlaubstage (ein einzelner Tag)
--   * Überstundenabbau als eigene Art ("ueberstunden"): Genehmigung wie Urlaub, zählt NICHT gegen das Urlaubskonto
--   * Krankmeldung: Meldestatus an die Lohnbuchhaltung (Datum, wer), setzt nur ein Admin
--   * Korrekturen: Admins tragen für andere nach (sofort genehmigt) und stornieren mit Grund; nie für sich selbst
--   * urlaubs_anspruch: Übernahme aus der bisherigen Liste (Tage ohne Einzeldaten) und eine Notiz zur Übertragung
--   * urlaub_freigaben: die Person bestätigt ihre Jahresübersicht (Stand wird mitgespeichert)
--   * personal_protokoll: jede Änderung an diesen Tabellen, nur für Admins lesbar
--
-- Vertraulichkeit (wie 0012): Ansprüche, Salden, Krankmeldungen, Arbeitszeitmodelle, Freigaben sieht nur die Person
-- selbst und Admins. Der Kalender (kalender_abwesenheiten, unverändert aus 0012) zeigt allen Mitarbeitern nur, WER WANN
-- abwesend ist, ohne Grund. Überstundenabbau erscheint dort wie Urlaub als "abwesend".
--
-- Abwärtskompatibel: nur neue Spalten mit Standardwert, neue Tabellen und Funktionen. Das bisherige Frontend läuft weiter.
-- Die Datei lässt sich mehrfach ausführen.

-- ---------------------------------------------------------------------------
-- Arbeitszeitmodelle
-- ---------------------------------------------------------------------------
-- Gültige Wochentage: 1 bis 7 Einträge, je 1 (Montag) bis 7 (Sonntag), aufsteigend, ohne Doppelte
create or replace function public.arbeitstage_gueltig(p_tage smallint[]) returns boolean
language sql immutable as $$
  select p_tage is not null and cardinality(p_tage) between 1 and 7
     and p_tage <@ '{1,2,3,4,5,6,7}'::smallint[]
     and p_tage = (select array_agg(distinct x order by x) from unnest(p_tage) as x)
$$;

create table if not exists public.arbeitszeit_modelle (
  user_id         uuid not null references auth.users(id) on delete cascade,
  gueltig_ab      date not null,
  -- ISO-Wochentage 1 (Montag) bis 7 (Sonntag), aufsteigend, ohne Doppelte
  arbeitstage     smallint[] not null default '{1,2,3,4,5}',
  wochenstunden   numeric(4, 1) check (wochenstunden is null or (wochenstunden > 0 and wochenstunden <= 80)),
  -- Vertragsurlaub bezogen auf eine 5-Tage-Woche (z. B. 30). Der Anspruch ist Vertragsurlaub × Arbeitstage / 5.
  urlaub_vertrag  numeric(4, 1) not null default 30 check (urlaub_vertrag >= 0 and urlaub_vertrag <= 60),
  notiz           text check (notiz is null or length(notiz) <= 300),
  geaendert_von   uuid references auth.users(id) on delete set null,
  geaendert_am    timestamptz not null default now(),
  primary key (user_id, gueltig_ab),
  constraint arbeitszeit_tage_gueltig check (public.arbeitstage_gueltig(arbeitstage))
);

-- Arbeitstage einer Person an einem Tag: das zuletzt gültige Modell, ohne Modell Montag bis Freitag
create or replace function public.arbeitstage_am(p_user uuid, p_tag date) returns smallint[]
language sql stable security invoker set search_path = public as $$
  select coalesce(
    (select m.arbeitstage from public.arbeitszeit_modelle m
      where m.user_id = p_user and m.gueltig_ab <= p_tag order by m.gueltig_ab desc limit 1),
    '{1,2,3,4,5}'::smallint[])
$$;

-- Wert eines Tages für das Urlaubskonto: 0 (kein Arbeitstag oder Feiertag), 0,5 (24.12. und 31.12.) oder 1.
-- Gleiche Regel wie tagesWert in src/lib/abwesenheit/arbeitszeit.ts.
create or replace function public.urlaubstag_wert(p_user uuid, p_tag date) returns numeric
language sql stable security invoker set search_path = public as $$
  select case
    when not (extract(isodow from p_tag)::smallint = any (public.arbeitstage_am(p_user, p_tag))) then 0
    when public.bw_feiertag(p_tag) then 0
    when to_char(p_tag, 'MM-DD') in ('12-24', '12-31') then 0.5
    else 1
  end::numeric
$$;

-- Urlaubstage von p_von bis p_bis (beide eingeschlossen) nach den Arbeitstagen der Person.
-- p_halber: halber Tag (nur bei einem einzelnen Tag), höchstens 0,5.
create or replace function public.urlaubstage(p_user uuid, p_von date, p_bis date, p_halber boolean default false) returns numeric
language sql stable security invoker set search_path = public as $$
  select case
    when p_bis < p_von then 0
    when p_halber then least(public.urlaubstag_wert(p_user, p_von), 0.5)
    else coalesce((select sum(public.urlaubstag_wert(p_user, t.tag::date))
                   from generate_series(p_von::timestamp, p_bis::timestamp, interval '1 day') as t(tag)), 0)
  end::numeric
$$;

-- ---------------------------------------------------------------------------
-- Abwesenheiten: neue Art, Storno, halbe Tage, Stunden, Meldestatus, Nachtrag
-- ---------------------------------------------------------------------------
alter table public.abwesenheiten add column if not exists halber_tag   boolean not null default false;
alter table public.abwesenheiten add column if not exists stunden      numeric(5, 1);
alter table public.abwesenheiten add column if not exists gemeldet_am  date;
alter table public.abwesenheiten add column if not exists gemeldet_von uuid references auth.users(id) on delete set null;
alter table public.abwesenheiten add column if not exists erfasst_von  uuid references auth.users(id) on delete set null;
alter table public.abwesenheiten add column if not exists storniert_von uuid references auth.users(id) on delete set null;
alter table public.abwesenheiten add column if not exists storniert_am timestamptz;
alter table public.abwesenheiten add column if not exists storno_grund text;

alter table public.abwesenheiten drop constraint if exists abwesenheiten_art_check;
alter table public.abwesenheiten add constraint abwesenheiten_art_check check (art in ('urlaub', 'krank', 'ueberstunden'));
alter table public.abwesenheiten drop constraint if exists abwesenheiten_status_check;
alter table public.abwesenheiten add constraint abwesenheiten_status_check
  check (status in ('offen', 'genehmigt', 'abgelehnt', 'zurueckgezogen', 'storniert'));
alter table public.abwesenheiten drop constraint if exists abwesenheiten_urlaub_mit_ende;
alter table public.abwesenheiten add constraint abwesenheiten_urlaub_mit_ende check (art = 'krank' or bis is not null);
alter table public.abwesenheiten drop constraint if exists abwesenheiten_krank_schlicht;
alter table public.abwesenheiten add constraint abwesenheiten_krank_schlicht
  check (art <> 'krank' or (status in ('genehmigt', 'storniert') and notiz is null and ablehn_grund is null and entscheidung_von is null and not halber_tag));
alter table public.abwesenheiten drop constraint if exists abwesenheiten_halber_tag;
alter table public.abwesenheiten add constraint abwesenheiten_halber_tag check (not halber_tag or bis = von);
alter table public.abwesenheiten drop constraint if exists abwesenheiten_stunden;
alter table public.abwesenheiten add constraint abwesenheiten_stunden check (stunden is null or (art = 'ueberstunden' and stunden > 0 and stunden <= 999));
alter table public.abwesenheiten drop constraint if exists abwesenheiten_gemeldet;
alter table public.abwesenheiten add constraint abwesenheiten_gemeldet check (art = 'krank' or (gemeldet_am is null and gemeldet_von is null));
alter table public.abwesenheiten drop constraint if exists abwesenheiten_storno;
alter table public.abwesenheiten add constraint abwesenheiten_storno
  check ((status = 'storniert') = (storniert_am is not null) and (storno_grund is null or length(storno_grund) <= 300));

-- Regeln beim Anlegen und Ändern. Baut auf 0012 auf (einzige frühere Fassung).
-- Neu: Arbeitszeitmodell und Halbtagsregel bei den Tagen, Überstundenabbau, Nachtrag und Storno durch Admins,
-- Meldestatus der Krankmeldung.
create or replace function public.abwesenheiten_regeln() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_nachtrag boolean;
begin
  -- Dem Client wird bei den Werktagen nicht vertraut: Urlaubstage nach dem Arbeitszeitmodell der Person
  -- (Spalte heißt weiter werktage; bei Krankmeldungen leer)
  new.werktage := case when new.art in ('urlaub', 'ueberstunden') then public.urlaubstage(new.user_id, new.von, new.bis, new.halber_tag) else null end;
  if v_uid is null then return new; end if;

  if tg_op = 'INSERT' then
    -- Nachtrag: ein Admin erfasst für eine ANDERE Person (sofort genehmigt). Für sich selbst nie.
    v_nachtrag := new.user_id is distinct from v_uid;
    if v_nachtrag and not public.is_admin() then raise exception 'Keine Berechtigung für diese Aktion'; end if;
    new.ablehn_grund := null;
    new.created_at := now();
    new.is_demo := false;
    new.storniert_von := null;
    new.storniert_am := null;
    new.storno_grund := null;
    new.erfasst_von := case when v_nachtrag then v_uid else null end;
    if new.art = 'krank' or not v_nachtrag then
      new.entscheidung_von := null;
      new.entscheidung_am := null;
    end if;
    -- Meldestatus an die Lohnbuchhaltung setzt nur ein Admin
    if new.gemeldet_am is not null and not public.is_admin() then raise exception 'Den Meldestatus setzt nur ein Admin.'; end if;
    new.gemeldet_von := case when new.gemeldet_am is not null then v_uid else null end;
    if new.art = 'urlaub' or new.art = 'ueberstunden' then
      new.status := case when v_nachtrag then 'genehmigt' else 'offen' end;
      if v_nachtrag then
        new.entscheidung_von := v_uid;
        new.entscheidung_am := now();
      end if;
      new.notiz := public.clean_text(new.notiz);
      if new.werktage <= 0 then raise exception 'Im gewählten Zeitraum liegt kein Werktag.'; end if;
    else
      new.status := 'genehmigt';
      if new.notiz is not null then raise exception 'Bei einer Krankmeldung ist keine Notiz erlaubt (bitte keine Diagnose angeben).'; end if;
    end if;
    -- keine Überschneidung mit eigenen offenen Anträgen, genehmigtem Urlaub oder Krankmeldungen
    -- (eine Krankmeldung ohne Ende reicht bis heute)
    if exists (
      select 1 from public.abwesenheiten a
      where a.user_id = new.user_id and a.status in ('offen', 'genehmigt')
        and a.von <= coalesce(new.bis, greatest(new.von, current_date))
        and coalesce(a.bis, greatest(a.von, current_date)) >= new.von
    ) then
      raise exception 'Der Zeitraum überschneidet sich mit einem eigenen Antrag oder einer Krankmeldung.';
    end if;
    return new;
  end if;

  -- UPDATE: was sich nie ändert
  if new.user_id is distinct from old.user_id or new.art is distinct from old.art or new.von is distinct from old.von
     or new.notiz is distinct from old.notiz or new.created_at is distinct from old.created_at or new.is_demo is distinct from old.is_demo
     or new.halber_tag is distinct from old.halber_tag or new.stunden is distinct from old.stunden or new.erfasst_von is distinct from old.erfasst_von then
    raise exception 'Diese Angaben lassen sich nicht ändern.';
  end if;

  -- Storno (Korrektur): nur ein Admin, nur genehmigte Einträge, nie die eigenen. Der Eintrag bleibt erhalten.
  if new.status = 'storniert' and old.status is distinct from 'storniert' then
    if not public.is_admin() then raise exception 'Keine Berechtigung für diese Aktion'; end if;
    if old.user_id = v_uid then raise exception 'Eigene Einträge storniert ein anderer Admin.'; end if;
    if old.status <> 'genehmigt' then raise exception 'Nur genehmigte Einträge lassen sich stornieren. Offene Anträge bitte ablehnen.'; end if;
    if new.bis is distinct from old.bis or new.gemeldet_am is distinct from old.gemeldet_am then raise exception 'Diese Angaben lassen sich nicht ändern.'; end if;
    new.storniert_von := v_uid;
    new.storniert_am := now();
    new.storno_grund := public.clean_text(new.storno_grund);
    new.ablehn_grund := old.ablehn_grund;
    new.entscheidung_von := old.entscheidung_von;
    new.entscheidung_am := old.entscheidung_am;
    return new;
  end if;
  if old.status = 'storniert' then raise exception 'Ein stornierter Eintrag lässt sich nicht mehr ändern.'; end if;
  if new.storniert_von is distinct from old.storniert_von or new.storniert_am is distinct from old.storniert_am or new.storno_grund is distinct from old.storno_grund then
    raise exception 'Diese Angaben lassen sich nicht ändern.';
  end if;

  if old.art = 'krank' then
    -- nur das Ende nachtragen ("wieder gesund ab"): die Person selbst oder ein Admin
    if new.status is distinct from old.status or new.ablehn_grund is not null or new.entscheidung_von is not null then
      raise exception 'Eine Krankmeldung braucht keine Entscheidung.';
    end if;
    if old.user_id <> v_uid and not public.is_admin() then raise exception 'Keine Berechtigung für diese Aktion'; end if;
    -- Meldestatus an die Lohnbuchhaltung: nur Admins, auch zurücksetzen
    if new.gemeldet_am is distinct from old.gemeldet_am then
      if not public.is_admin() then raise exception 'Den Meldestatus setzt nur ein Admin.'; end if;
      new.gemeldet_von := case when new.gemeldet_am is not null then v_uid else null end;
    elsif new.gemeldet_von is distinct from old.gemeldet_von then
      raise exception 'Diese Angaben lassen sich nicht ändern.';
    end if;
    if new.bis is not null and exists (
      select 1 from public.abwesenheiten a
      where a.user_id = new.user_id and a.id <> new.id and a.status in ('offen', 'genehmigt')
        and a.von <= new.bis and coalesce(a.bis, greatest(a.von, current_date)) >= new.von
    ) then
      raise exception 'Der Zeitraum überschneidet sich mit einem eigenen Antrag oder einer Krankmeldung.';
    end if;
    return new;
  end if;

  -- Urlaub und Überstundenabbau: der Zeitraum steht fest, es ändert sich nur der Status
  if new.bis is distinct from old.bis then raise exception 'Der Zeitraum eines Antrags lässt sich nicht ändern. Bitte zurückziehen und neu beantragen.'; end if;
  if new.gemeldet_am is distinct from old.gemeldet_am or new.gemeldet_von is distinct from old.gemeldet_von then raise exception 'Diese Angaben lassen sich nicht ändern.'; end if;
  if new.status is not distinct from old.status then
    if new.ablehn_grund is distinct from old.ablehn_grund then raise exception 'Diese Angaben lassen sich nicht ändern.'; end if;
    return new;
  end if;
  if old.status <> 'offen' then raise exception 'Der Antrag ist nicht mehr offen.'; end if;

  if new.status = 'zurueckgezogen' then
    if old.user_id <> v_uid then raise exception 'Nur die Person selbst kann ihren Antrag zurückziehen.'; end if;
    new.ablehn_grund := null;
    new.entscheidung_von := null;
    new.entscheidung_am := null;
  elsif new.status in ('genehmigt', 'abgelehnt') then
    if not public.is_admin() then raise exception 'Keine Berechtigung für diese Aktion'; end if;
    -- Vier-Augen-Prinzip: nie der eigene Antrag
    if old.user_id = v_uid then raise exception 'Den eigenen Antrag kann nur ein anderer Admin entscheiden.'; end if;
    new.entscheidung_von := v_uid;
    new.entscheidung_am := now();
    new.ablehn_grund := case when new.status = 'abgelehnt' then public.clean_text(new.ablehn_grund) else null end;
  else
    raise exception 'Dieser Statuswechsel ist nicht vorgesehen.';
  end if;
  return new;
end $$;

-- Anlegen: eigene Zeilen, Admins auch für andere (Nachtrag; Einzelheiten im Trigger)
drop policy if exists abwesenheiten_insert on public.abwesenheiten;
create policy abwesenheiten_insert on public.abwesenheiten for insert to authenticated
  with check (public.is_staff() and (user_id = auth.uid() or public.is_admin()));

-- Rechte: neue Spalten beim Anlegen (Nachtrag, halber Tag, Stunden, Meldestatus) und beim Ändern (Storno, Meldestatus).
-- Wer was davon darf, entscheidet der Trigger.
grant insert (user_id, art, von, bis, notiz, halber_tag, stunden, gemeldet_am) on public.abwesenheiten to authenticated;
grant update (status, bis, ablehn_grund, storno_grund, gemeldet_am) on public.abwesenheiten to authenticated;

-- Bestehende Einträge nach der neuen Halbtagsregel neu rechnen (der Trigger setzt werktage; als Migration ohne Benutzer)
update public.abwesenheiten set bis = bis where art = 'urlaub';

-- ---------------------------------------------------------------------------
-- Anspruch: Übernahme aus der bisherigen Liste und Notiz
-- ---------------------------------------------------------------------------
alter table public.urlaubs_anspruch add column if not exists uebernommen_urlaub numeric(5, 1) not null default 0;
alter table public.urlaubs_anspruch add column if not exists uebernommen_krank  numeric(5, 1) not null default 0;
alter table public.urlaubs_anspruch add column if not exists notiz text;
alter table public.urlaubs_anspruch drop constraint if exists urlaubs_anspruch_uebernahme;
alter table public.urlaubs_anspruch add constraint urlaubs_anspruch_uebernahme check (
  uebernommen_urlaub >= 0 and uebernommen_urlaub <= 366 and uebernommen_krank >= 0 and uebernommen_krank <= 366
  and (notiz is null or length(notiz) <= 500));
grant insert (user_id, jahr, tage, uebertrag, uebernommen_urlaub, uebernommen_krank, notiz) on public.urlaubs_anspruch to authenticated;
grant update (tage, uebertrag, uebernommen_urlaub, uebernommen_krank, notiz) on public.urlaubs_anspruch to authenticated;

-- ---------------------------------------------------------------------------
-- Freigabe der Jahresübersicht durch die Person selbst
-- ---------------------------------------------------------------------------
create table if not exists public.urlaub_freigaben (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  jahr          integer not null check (jahr between 2000 and 2100),
  -- Zahlen, wie die Person sie bestätigt hat (Anspruch, Übertrag, genommen, geplant, Saldo, …)
  stand         jsonb not null check (jsonb_typeof(stand) = 'object' and length(stand::text) <= 2000),
  bestaetigt_am timestamptz not null default now()
);
create index if not exists urlaub_freigaben_user_idx on public.urlaub_freigaben (user_id, jahr, bestaetigt_am);

create or replace function public.urlaub_freigaben_regeln() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.user_id is distinct from auth.uid() then raise exception 'Bestätigen kann nur die Person selbst.'; end if;
  new.bestaetigt_am := now();
  return new;
end $$;
drop trigger if exists urlaub_freigaben_regeln on public.urlaub_freigaben;
create trigger urlaub_freigaben_regeln before insert on public.urlaub_freigaben
  for each row execute function public.urlaub_freigaben_regeln();

-- Arbeitszeitmodell: wer und wann gesetzt; danach die Tage betroffener Einträge neu rechnen
create or replace function public.arbeitszeit_modelle_regeln() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.gueltig_ab is distinct from old.gueltig_ab) then
    raise exception 'Person und Gültigkeitsdatum lassen sich nicht ändern. Bitte ein neues Modell anlegen.';
  end if;
  new.geaendert_von := auth.uid();
  new.geaendert_am := now();
  new.notiz := public.clean_text(new.notiz);
  return new;
end $$;
drop trigger if exists arbeitszeit_modelle_regeln on public.arbeitszeit_modelle;
create trigger arbeitszeit_modelle_regeln before insert or update on public.arbeitszeit_modelle
  for each row execute function public.arbeitszeit_modelle_regeln();

-- Läuft mit den Rechten des Eigentümers: die Tage-Spalte darf kein Client schreiben. Der Trigger auf abwesenheiten
-- rechnet sie beim "Ändern ohne Änderung" selbst neu.
create or replace function public.arbeitszeit_neu_rechnen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.abwesenheiten set bis = bis
  where user_id = new.user_id and art in ('urlaub', 'ueberstunden') and bis >= new.gueltig_ab;
  return null;
end $$;
drop trigger if exists arbeitszeit_neu_rechnen on public.arbeitszeit_modelle;
create trigger arbeitszeit_neu_rechnen after insert or update on public.arbeitszeit_modelle
  for each row execute function public.arbeitszeit_neu_rechnen();

-- ---------------------------------------------------------------------------
-- Protokoll: jede Änderung an Abwesenheiten, Ansprüchen, Arbeitszeitmodellen und Freigaben. Nur Admins lesen.
-- Kein Client schreibt direkt; nichts wird gelöscht.
-- ---------------------------------------------------------------------------
create table if not exists public.personal_protokoll (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid references auth.users(id) on delete set null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  bereich    text not null check (bereich in ('abwesenheit', 'anspruch', 'arbeitszeit', 'freigabe')),
  aktion     text not null check (aktion in ('angelegt', 'geaendert')),
  ref        text,
  -- nur die geänderten Felder (alt und neu); beim Anlegen alle Felder in "neu"
  alt        jsonb,
  neu        jsonb
);
create index if not exists personal_protokoll_user_idx on public.personal_protokoll (user_id, at desc);

create or replace function public.personal_protokollieren() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_neu jsonb := to_jsonb(new);
  v_alt jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  v_diff_alt jsonb := '{}'::jsonb;
  v_diff_neu jsonb := '{}'::jsonb;
  k text;
  v_bereich text := case tg_table_name
    when 'abwesenheiten' then 'abwesenheit' when 'urlaubs_anspruch' then 'anspruch'
    when 'arbeitszeit_modelle' then 'arbeitszeit' else 'freigabe' end;
  v_ref text := case tg_table_name
    when 'abwesenheiten' then v_neu->>'id' when 'urlaub_freigaben' then v_neu->>'id'
    when 'urlaubs_anspruch' then v_neu->>'jahr' else v_neu->>'gueltig_ab' end;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_neu) loop
      if (v_neu->k) is distinct from (v_alt->k) and k not in ('geaendert_am', 'geaendert_von') then
        v_diff_alt := v_diff_alt || jsonb_build_object(k, v_alt->k);
        v_diff_neu := v_diff_neu || jsonb_build_object(k, v_neu->k);
      end if;
    end loop;
    if v_diff_neu = '{}'::jsonb then return null; end if;
    insert into public.personal_protokoll (actor, user_id, bereich, aktion, ref, alt, neu)
    values (auth.uid(), (v_neu->>'user_id')::uuid, v_bereich, 'geaendert', v_ref, v_diff_alt, v_diff_neu);
  else
    insert into public.personal_protokoll (actor, user_id, bereich, aktion, ref, alt, neu)
    values (auth.uid(), (v_neu->>'user_id')::uuid, v_bereich, 'angelegt', v_ref, null, v_neu);
  end if;
  return null;
end $$;

drop trigger if exists personal_protokoll on public.abwesenheiten;
create trigger personal_protokoll after insert or update on public.abwesenheiten
  for each row execute function public.personal_protokollieren();
drop trigger if exists personal_protokoll on public.urlaubs_anspruch;
create trigger personal_protokoll after insert or update on public.urlaubs_anspruch
  for each row execute function public.personal_protokollieren();
drop trigger if exists personal_protokoll on public.arbeitszeit_modelle;
create trigger personal_protokoll after insert or update on public.arbeitszeit_modelle
  for each row execute function public.personal_protokollieren();
drop trigger if exists personal_protokoll on public.urlaub_freigaben;
create trigger personal_protokoll after insert on public.urlaub_freigaben
  for each row execute function public.personal_protokollieren();

-- ---------------------------------------------------------------------------
-- Zeilenregeln: die Person selbst und Admins; Freiberufler und Konten ohne Rolle nichts
-- ---------------------------------------------------------------------------
alter table public.arbeitszeit_modelle enable row level security;
alter table public.urlaub_freigaben    enable row level security;
alter table public.personal_protokoll  enable row level security;

drop policy if exists arbeitszeit_modelle_read on public.arbeitszeit_modelle;
drop policy if exists arbeitszeit_modelle_admin_insert on public.arbeitszeit_modelle;
drop policy if exists arbeitszeit_modelle_admin_update on public.arbeitszeit_modelle;
create policy arbeitszeit_modelle_read on public.arbeitszeit_modelle for select to authenticated
  using (public.is_admin() or (public.is_staff() and user_id = auth.uid()));
create policy arbeitszeit_modelle_admin_insert on public.arbeitszeit_modelle for insert to authenticated
  with check (public.is_admin());
create policy arbeitszeit_modelle_admin_update on public.arbeitszeit_modelle for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists urlaub_freigaben_read on public.urlaub_freigaben;
drop policy if exists urlaub_freigaben_insert on public.urlaub_freigaben;
create policy urlaub_freigaben_read on public.urlaub_freigaben for select to authenticated
  using (public.is_admin() or (public.is_staff() and user_id = auth.uid()));
create policy urlaub_freigaben_insert on public.urlaub_freigaben for insert to authenticated
  with check (public.is_staff() and user_id = auth.uid());

drop policy if exists personal_protokoll_read on public.personal_protokoll;
create policy personal_protokoll_read on public.personal_protokoll for select to authenticated
  using (public.is_admin());

revoke all on public.arbeitszeit_modelle, public.urlaub_freigaben, public.personal_protokoll from anon, authenticated, public;
grant select on public.arbeitszeit_modelle, public.urlaub_freigaben, public.personal_protokoll to authenticated;
grant insert (user_id, gueltig_ab, arbeitstage, wochenstunden, urlaub_vertrag, notiz) on public.arbeitszeit_modelle to authenticated;
grant update (arbeitstage, wochenstunden, urlaub_vertrag, notiz) on public.arbeitszeit_modelle to authenticated;
grant insert (user_id, jahr, stand) on public.urlaub_freigaben to authenticated;
grant all on public.arbeitszeit_modelle, public.urlaub_freigaben, public.personal_protokoll to service_role;

revoke all on function public.arbeitstage_gueltig(smallint[]), public.arbeitstage_am(uuid, date), public.urlaubstag_wert(uuid, date), public.urlaubstage(uuid, date, date, boolean),
  public.urlaub_freigaben_regeln(), public.arbeitszeit_modelle_regeln(), public.arbeitszeit_neu_rechnen(), public.personal_protokollieren()
  from public, anon;
grant execute on function public.arbeitstage_gueltig(smallint[]), public.arbeitstage_am(uuid, date), public.urlaubstag_wert(uuid, date), public.urlaubstage(uuid, date, date, boolean)
  to authenticated, service_role;
