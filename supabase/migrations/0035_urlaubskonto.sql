-- ABM Projekt-App: Konten ohne Urlaubskonto (z. B. ein Admin, der nicht im Büro angestellt ist).
--   * user_roles.urlaubskonto: false = die Person erscheint nicht in Jahresübersicht, Kalender und Export und hat
--     keinen Reiter "Mein Urlaub". Genehmigen und alle anderen Rechte bleiben, wie die Rolle sie gibt.
--   * Nur Admins ändern den Schalter (Spaltenrecht plus bestehende Policy user_roles_admin).
--   * Jede Änderung steht im Personalprotokoll (Bereich "konto").
-- Kein Zugriffsschutz: Wer kein Urlaubskonto hat, verliert keine Rechte und gewinnt keine. Bestehende Einträge
-- bleiben unverändert in der Datenbank.
-- Abwärtskompatibel: neue Spalte mit Standard true, alte App-Versionen lesen sie nicht.

alter table public.user_roles add column if not exists urlaubskonto boolean not null default true;
comment on column public.user_roles.urlaubskonto is
  'false: kein Urlaubskonto (nicht in Jahresübersicht, Kalender, Export). Nur Admins ändern es.';

-- Nur dieses Feld ist für angemeldete Konten änderbar; die Policy user_roles_admin lässt nur Admins zu.
grant update (urlaubskonto) on public.user_roles to authenticated;

-- Personalprotokoll: neuer Bereich "konto"
alter table public.personal_protokoll drop constraint if exists personal_protokoll_bereich_check;
alter table public.personal_protokoll add constraint personal_protokoll_bereich_check
  check (bereich in ('abwesenheit', 'anspruch', 'arbeitszeit', 'freigabe', 'konto'));

create or replace function public.urlaubskonto_protokollieren() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.urlaubskonto is distinct from old.urlaubskonto then
    insert into public.personal_protokoll (actor, user_id, bereich, aktion, ref, alt, neu)
    values (auth.uid(), new.user_id, 'konto', 'geaendert', null,
            jsonb_build_object('urlaubskonto', old.urlaubskonto), jsonb_build_object('urlaubskonto', new.urlaubskonto));
  end if;
  return null;
end $$;
revoke all on function public.urlaubskonto_protokollieren() from public, anon, authenticated;

drop trigger if exists urlaubskonto_protokoll on public.user_roles;
create trigger urlaubskonto_protokoll after update of urlaubskonto on public.user_roles
  for each row execute function public.urlaubskonto_protokollieren();
