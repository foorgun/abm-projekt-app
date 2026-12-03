-- ABM Projekt-App: erstelltes Planungsprotokoll löschen (Wunsch ABM 03.12.2026).
--
-- Bisher galt für Protokolle "kein Löschen" (0014). Beim Ausprobieren und nach Korrekturen sammeln sich aber Fassungen, die
-- niemand mehr braucht. Diese Funktion entfernt genau eine Fassung: die Zeile in planungsprotokolle und das zugehörige
-- Dokument im Projektordner.
--
-- Wie delete_project (0011) als Funktion mit den Rechten des Eigentümers und OHNE neue DELETE-Rechte oder -Regeln:
--   * Clients dürfen weiterhin keine Zeile in planungsprotokolle oder documents direkt löschen.
--   * Die Funktion prüft selbst, dass Admin oder Mitarbeiter aufrufen (dieselben, die Protokolle erstellen dürfen).
--     Freiberufler und Konten ohne Rolle werden abgewiesen.
--   * Sie löscht nur ein Dokument, das an dieser Fassung hängt, nie ein beliebiges.
--
-- Der Projektverlauf vermerkt das Löschen über den vorhandenen Trigger documents_activity (0016): "<Datei> entfernt".
-- Die Datei im Speicher kann SQL nicht entfernen. Die Funktion gibt deshalb den Speicherpfad zurück; die App löscht die
-- Datei danach über die Storage-API (Regel project_documents_delete aus 0001: nur Admin und Mitarbeiter).
-- Die Datei lässt sich mehrfach ausführen.

create or replace function public.delete_planungsprotokoll(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_doc  uuid;
  v_path text;
begin
  -- Berechtigung zuerst, noch bevor irgendetwas über das Protokoll verraten wird
  if not public.is_staff() then raise exception 'Keine Berechtigung für diese Aktion'; end if;

  select dokument_id into v_doc from public.planungsprotokolle where id = p_id for update;
  if not found then raise exception 'Planungsprotokoll nicht gefunden'; end if;

  if v_doc is not null then
    select storage_path into v_path from public.documents where id = v_doc;
    -- nimmt die Protokollzeile über den Fremdschlüssel mit (on delete cascade)
    delete from public.documents where id = v_doc;
  end if;
  delete from public.planungsprotokolle where id = p_id;

  return v_path;
end $$;

revoke all on function public.delete_planungsprotokoll(uuid) from public, anon;
grant execute on function public.delete_planungsprotokoll(uuid) to authenticated, service_role;
