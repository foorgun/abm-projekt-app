-- ABM Projekt-App: eigene Anschrift für den zweiten Bauherrn (selten, z. B. getrennte Wohnsitze).
--   * Eine Spalte address2 bei den Kontaktdaten, einzeilig wie address bei Bauherr 1 ("Straße, PLZ Ort"). Für Bauherr 3
--     und 4 gibt es sie nicht: Dort zählt weiter die Anschrift von Bauherr 1.
--   * Liegt wie name2 (0010) bei den Kontaktdaten, nicht am Projekt: Die Zeilenregel bauherren_staff (0001) gilt damit
--     auch hier, Freiberufler sehen die Spalte nie.
--   * set_project_bauherr wie zuletzt in 0026 (mit "Bauherr noch offen"), zusätzlich mit address2. Der neue Schlüssel
--     ändert nur, wenn er im JSON steht (ältere Aufrufer lassen ihn damit unverändert). Eine Anschrift allein legt
--     Kontaktdaten an.
-- Die Datei lässt sich mehrfach ausführen.

alter table public.bauherren
  add column if not exists address2 text;

grant insert (address2) on public.bauherren to authenticated;
grant update (address2) on public.bauherren to authenticated;

create or replace function public.set_project_bauherr(p_project uuid, p_bauherr jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_b     uuid;
  v_label text;
  v_name  text;
  j       jsonb := p_bauherr;
begin
  if not public.is_staff() then raise exception 'Keine Berechtigung für diese Aktion'; end if;
  if j is null or jsonb_typeof(j) <> 'object' then return; end if;
  -- Bauherr noch offen: der Projektname ist dann z. B. der Bauort und kein Name eines Bauherrn
  select bauherr_id, case when bauherr_offen then null else bauherr_label end into v_b, v_label from public.projects where id = p_project;
  v_name := coalesce(public.clean_text(j->>'name'), v_label, 'Bauherr noch offen');
  if v_b is null then
    -- ohne jede Angabe keinen leeren Bauherrn anlegen
    if coalesce(public.clean_text(j->>'phone'), public.clean_text(j->>'email'), public.clean_text(j->>'address'),
                public.clean_text(j->>'building_address'), public.clean_text(j->>'name'), public.clean_text(j->>'name2'),
                public.clean_text(j->>'phone2'), public.clean_text(j->>'email2'), public.clean_text(j->>'address2'),
                public.clean_text(j->>'name3'), public.clean_text(j->>'phone3'), public.clean_text(j->>'email3'),
                public.clean_text(j->>'name4'), public.clean_text(j->>'phone4'), public.clean_text(j->>'email4'),
                public.clean_text(j->>'vorname'), public.clean_text(j->>'vorname2'), public.clean_text(j->>'nachname2'),
                public.clean_text(j->>'vorname3'), public.clean_text(j->>'nachname3'),
                public.clean_text(j->>'vorname4'), public.clean_text(j->>'nachname4'),
                public.clean_text(j->>'street'),
                public.clean_text(j->>'postal_code'), public.clean_text(j->>'city'), public.clean_text(j->>'mobile'),
                public.clean_text(j->>'site_street'), public.clean_text(j->>'site_postal_code'), public.clean_text(j->>'site_city'),
                public.clean_text(j->>'site_district'), public.clean_text(j->>'site_state')) is null then
      return;
    end if;
    insert into public.bauherren (name, address, phone, email, building_address, name2, phone2, email2, address2,
                                  name3, phone3, email3, name4, phone4, email4,
                                  vorname, nachname, vorname2, nachname2, vorname3, nachname3, vorname4, nachname4,
                                  street, postal_code, city, mobile, site_street, site_postal_code, site_city, site_district, site_state)
    values (v_name, public.clean_text(j->>'address'), public.clean_text(j->>'phone'), public.clean_text(j->>'email'),
            public.clean_text(j->>'building_address'), public.clean_text(j->>'name2'), public.clean_text(j->>'phone2'),
            public.clean_text(j->>'email2'), public.clean_text(j->>'address2'),
            public.clean_text(j->>'name3'), public.clean_text(j->>'phone3'), public.clean_text(j->>'email3'),
            public.clean_text(j->>'name4'), public.clean_text(j->>'phone4'), public.clean_text(j->>'email4'),
            public.clean_text(j->>'vorname'), public.clean_text(j->>'nachname'),
            public.clean_text(j->>'vorname2'), public.clean_text(j->>'nachname2'),
            public.clean_text(j->>'vorname3'), public.clean_text(j->>'nachname3'),
            public.clean_text(j->>'vorname4'), public.clean_text(j->>'nachname4'),
            public.clean_text(j->>'street'), public.clean_text(j->>'postal_code'),
            public.clean_text(j->>'city'), public.clean_text(j->>'mobile'), public.clean_text(j->>'site_street'),
            public.clean_text(j->>'site_postal_code'), public.clean_text(j->>'site_city'), public.clean_text(j->>'site_district'),
            public.clean_text(j->>'site_state'))
    returning id into v_b;
    update public.projects set bauherr_id = v_b where id = p_project;
  else
    update public.bauherren
      set name = v_name,
          address = public.clean_text(j->>'address'),
          phone = public.clean_text(j->>'phone'),
          email = public.clean_text(j->>'email'),
          building_address = public.clean_text(j->>'building_address'),
          name2 = public.clean_text(j->>'name2'),
          phone2 = public.clean_text(j->>'phone2'),
          email2 = public.clean_text(j->>'email2'),
          address2         = case when j ? 'address2'         then public.clean_text(j->>'address2')         else address2         end,
          name3            = case when j ? 'name3'            then public.clean_text(j->>'name3')            else name3            end,
          phone3           = case when j ? 'phone3'           then public.clean_text(j->>'phone3')           else phone3           end,
          email3           = case when j ? 'email3'           then public.clean_text(j->>'email3')           else email3           end,
          name4            = case when j ? 'name4'            then public.clean_text(j->>'name4')            else name4            end,
          phone4           = case when j ? 'phone4'           then public.clean_text(j->>'phone4')           else phone4           end,
          email4           = case when j ? 'email4'           then public.clean_text(j->>'email4')           else email4           end,
          vorname          = case when j ? 'vorname'          then public.clean_text(j->>'vorname')          else vorname          end,
          nachname         = case when j ? 'nachname'         then public.clean_text(j->>'nachname')         else nachname         end,
          vorname2         = case when j ? 'vorname2'         then public.clean_text(j->>'vorname2')         else vorname2         end,
          nachname2        = case when j ? 'nachname2'        then public.clean_text(j->>'nachname2')        else nachname2        end,
          vorname3         = case when j ? 'vorname3'         then public.clean_text(j->>'vorname3')         else vorname3         end,
          nachname3        = case when j ? 'nachname3'        then public.clean_text(j->>'nachname3')        else nachname3        end,
          vorname4         = case when j ? 'vorname4'         then public.clean_text(j->>'vorname4')         else vorname4         end,
          nachname4        = case when j ? 'nachname4'        then public.clean_text(j->>'nachname4')        else nachname4        end,
          street           = case when j ? 'street'           then public.clean_text(j->>'street')           else street           end,
          postal_code      = case when j ? 'postal_code'      then public.clean_text(j->>'postal_code')      else postal_code      end,
          city             = case when j ? 'city'             then public.clean_text(j->>'city')             else city             end,
          mobile           = case when j ? 'mobile'           then public.clean_text(j->>'mobile')           else mobile           end,
          site_street      = case when j ? 'site_street'      then public.clean_text(j->>'site_street')      else site_street      end,
          site_postal_code = case when j ? 'site_postal_code' then public.clean_text(j->>'site_postal_code') else site_postal_code end,
          site_city        = case when j ? 'site_city'        then public.clean_text(j->>'site_city')        else site_city        end,
          site_district    = case when j ? 'site_district'    then public.clean_text(j->>'site_district')    else site_district    end,
          site_state       = case when j ? 'site_state'       then public.clean_text(j->>'site_state')       else site_state       end
      where id = v_b;
  end if;
end $$;

-- "create or replace" behält die Rechte; zur Sicherheit erneut wie in 0013 und 0026
revoke all on function public.set_project_bauherr(uuid, jsonb) from public, anon;
grant execute on function public.set_project_bauherr(uuid, jsonb) to authenticated, service_role;
