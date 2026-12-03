// Edge Function standort-analyse: ermittelt zur Bauadresse eines Projekts die Standortangaben fürs Planungsprotokoll
// (Schneelast, Erdbeben, Höhe, Radon, Wasserschutz, Hochwasser, Lärm, Küstenentfernung). Aufruf mit { projectId }, für das Kartenbild der Lärmkartierung mit { karte: { land, lat, lon } }. Es werden nur Vorschläge
// zurückgegeben; übernommen wird in der App (Tabelle standort_angaben). Ablauf und Zuordnung: logic.ts, Quellen: docs/standort-analyse.md.
//
// Schonung der Quellen: Cache in standort_cache (Frist je Thema), Fehler werden nie gespeichert. Höchstens 20 Analysen mit
// Abfragen je Person und Tag (standort_abrufe), Timeout 12 s, kein zweiter Versuch. Adresssuche über Photon (Nominatim sperrt die
// Server von Supabase, Stand 01.11.2026). An die Dienste gehen nur Adresse bzw. Koordinaten (ans GFZ nur der Ortsname), keine Namen, keine Projektdaten.
// Aufrufen darf nur, wer angemeldet ist und in user_roles die Rolle admin oder mitarbeiter hat.

import { createClient } from "npm:@supabase/supabase-js@2";
import { analysieren, anfrageAusProjekt, istPhotonUrl, laermKarte, legendeLesen, MAX_ANALYSEN_PRO_TAG, parseKarte, parsePhotonAntworten, parseProjektId, PhotonNoetig, tagesbeginn, TIMEOUT_MS, USER_AGENT, type Dienste, type LaermKarteAntwort, type StandortFehler } from "./logic.ts";
import { GEMEINDEN } from "./gemeinden.ts";
import { VERWALTUNGEN, VERWALTUNGEN_STAND } from "./verwaltungen.ts";
import { ERDBEBEN, ERDBEBEN_BY_KREISE, SCHNEELAST } from "./zonen.ts";
import { serviceKey } from "../_shared/serviceKey.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (code: StandortFehler["code"], message: string, status: number) => json({ ok: false, code, message } satisfies StandortFehler, status);
const env = (name: string) => Deno.env.get(name);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("error", "Nur POST.", 405);

  // --- Anmeldung und Rolle ---------------------------------------------------------------------------
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token) return fail("forbidden", "Nicht angemeldet.", 401);
  const admin = createClient(env("SUPABASE_URL")!, serviceKey(env)!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return fail("forbidden", "Nicht angemeldet.", 401);
  const userId = auth.user.id;
  const { data: role } = await admin.from("user_roles").select("role").eq("user_id", userId).maybeSingle();
  if (role?.role !== "admin" && role?.role !== "mitarbeiter") return fail("forbidden", "Keine Berechtigung für diese Aktion.", 403);

  // --- Eingabe ---------------------------------------------------------------------------------------
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("error", "Ungültiger Aufruf.", 400);
  }
  // --- Kartenbild der Lärmkartierung: nur Koordinaten, kein Projektzugriff -----------------------------
  const karte = parseKarte(body);
  if (karte === null) return fail("error", "Ungültiger Kartenaufruf.", 400);
  if (karte) {
    try {
      const q = laermKarte(karte.land, karte.lat, karte.lon);
      const bild = async (url: string) => {
        const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        const typ = res.headers.get("content-type")?.split(";")[0] ?? "";
        if (!res.ok || !typ.startsWith("image/")) throw new Error(`Kartenbild HTTP ${res.status}`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return `data:${typ};base64,${btoa(bin)}`;
      };
      // Die Legende ist Beiwerk: Fehlt sie, entsteht das Kartenbild trotzdem
      const legende = async () => {
        try {
          if (q.legende.art === "bild") return [{ text: "", bild: await bild(q.legende.url) }];
          const res = await fetch(q.legende.url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
          return (res.ok ? legendeLesen(await res.text(), q.legende.ebene) : null) ?? [];
        } catch {
          return [];
        }
      };
      const [[grundkarte, ...ebenen], leg] = await Promise.all([Promise.all([q.grundkarte, ...q.ebenen].map(bild)), legende()]);
      const antwort: LaermKarteAntwort = { ok: true, grundkarte, ebenen, legende: leg, ebenenText: q.ebenenText, quelle: q.quelle, grundkarteQuelle: q.grundkarteQuelle, abgerufenAm: new Date().toISOString() };
      return json(antwort, 200);
    } catch (e) {
      console.error(`standort-analyse (karte): ${e instanceof Error ? e.message : "unerwarteter Fehler"}`);
      return fail("error", "Das Kartenbild der Lärmkartierung ließ sich gerade nicht abrufen. Bitte später erneut versuchen.", 502);
    }
  }

  const projectId = parseProjektId(body);
  if (!projectId) return fail("error", "Ungültige Projekt-ID.", 400);

  try {
    // Nur Bauort und Bauadresse; die Anschrift des Bauherrn wird gar nicht erst gelesen
    const { data: p, error } = await admin.from("projects").select("location, bundesland, gemarkung, bauherr_id").eq("id", projectId).maybeSingle();
    if (error) throw new Error("projects nicht lesbar");
    if (!p) return fail("error", "Projekt nicht gefunden.", 404);
    const { data: b, error: bError } = p.bauherr_id
      ? await admin.from("bauherren").select("site_street, site_postal_code, site_city, site_state, building_address").eq("id", p.bauherr_id).maybeSingle()
      : { data: null, error: null };
    if (bError) throw new Error("bauherren nicht lesbar");

    const { anfrage, fehler } = anfrageAusProjekt({
      bundesland: p.bundesland,
      location: p.location,
      gemarkung: p.gemarkung,
      siteStreet: b?.site_street,
      sitePostalCode: b?.site_postal_code,
      siteCity: b?.site_city,
      siteState: b?.site_state,
      buildingAddress: b?.building_address,
    });
    if (!anfrage) return json(fehler, 422);

    // Photon-Antworten kommen vom Browser mit (Photon sperrt die Server von Supabase, siehe PhotonNoetig in logic.ts)
    const photon = parsePhotonAntworten(body);
    const dienste: Dienste = {
      jetzt: () => new Date(),
      warten: (ms) => new Promise((r) => setTimeout(r, ms)),
      async holen(url) {
        if (istPhotonUrl(url)) {
          const text = photon[url];
          if (text === undefined) throw new PhotonNoetig(url);
          return text;
        }
        const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return text;
      },
      async cacheLesen(schluessel, jetzt) {
        const { data, error: e } = await admin.from("standort_cache").select("schluessel, wert, abgerufen_am").in("schluessel", schluessel).gt("gueltig_bis", jetzt.toISOString());
        if (e) throw new Error("standort_cache nicht lesbar");
        return new Map((data ?? []).map((r) => [r.schluessel as string, { wert: r.wert as unknown, abgerufenAm: r.abgerufen_am as string }]));
      },
      async cacheSchreiben(x) {
        const { error: e } = await admin.from("standort_cache").upsert({ schluessel: x.schluessel, thema: x.thema, wert: x.wert, abgerufen_am: x.abgerufenAm, gueltig_bis: x.gueltigBis });
        if (e) console.error("standort_cache nicht schreibbar");
      },
      async limitZaehlen() {
        const { count, error: e } = await admin.from("standort_abrufe").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("at", tagesbeginn(new Date()));
        if (e) throw new Error("standort_abrufe nicht lesbar");
        if ((count ?? 0) >= MAX_ANALYSEN_PRO_TAG) return false;
        const log = await admin.from("standort_abrufe").insert({ user_id: userId });
        if (log.error) throw new Error("standort_abrufe nicht schreibbar");
        return true;
      },
      tabellen: { SCHNEELAST, ERDBEBEN, ERDBEBEN_BY_KREISE, GEMEINDEN, VERWALTUNGEN, VERWALTUNGEN_STAND },
    };

    const antwort = await analysieren(anfrage, dienste);
    return json(antwort, antwort.ok ? 200 : antwort.code === "limit" ? 429 : 422);
  } catch (e) {
    console.error(`standort-analyse: ${e instanceof Error ? e.message : "unerwarteter Fehler"}`);
    return fail("error", "Die Standortanalyse ist gerade nicht verfügbar. Bitte später erneut versuchen.", 500);
  }
});
