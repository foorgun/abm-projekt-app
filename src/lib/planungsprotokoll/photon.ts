// Adresssuche (Photon) aus dem Browser: Photon sperrt die Server von Supabase (HTTP 403, seit Ende November 2026, auch aus
// Frankfurt; Nominatim ebenso). Die Funktion standort-analyse nennt deshalb die Photon-Adresse, die sie braucht (`photon_noetig`),
// der Browser holt sie über den Büro-Anschluss (Photon erlaubt CORS) und gibt die Antwort beim nächsten Aufruf mit.
// Für die Mitarbeiterin sichtbar ist nichts: kein Fenster, keine Rückfrage. Hinaus geht nur, was auch bisher hinausging
// (Straße, PLZ, Ort des Bauvorhabens), nun von der IP des Büros statt von Supabase.

import { istPhotonUrl, type StandortFehler } from "../../../supabase/functions/standort-analyse/logic";

/** Höchstens so viele Photon-Abrufe je Analyse (die Funktion sucht höchstens dreimal: Adresse, Straße, Ort). */
export const PHOTON_RUNDEN = 3;

export type PhotonErgebnis = { ok: true; text: string } | { ok: false; fehler: StandortFehler };

/** Eine Photon-Adresse abrufen. Nur Photon-Adressen, sonst Fehler. Netz- und HTTP-Fehler als StandortFehler, nie als Ausnahme. */
export async function photonHolen(url: string, holen: typeof fetch = fetch): Promise<PhotonErgebnis> {
  if (!istPhotonUrl(url)) return { ok: false, fehler: { ok: false, code: "error", message: "Die Standortanalyse hat eine unerwartete Adresse genannt. Bitte die Seite neu laden." } };
  try {
    const res = await holen(url, { headers: { accept: "application/json" } });
    if (!res.ok) return { ok: false, fehler: { ok: false, code: "error", message: `Die Adresssuche (Photon, OpenStreetMap) antwortet gerade nicht (HTTP ${res.status}). Bitte später erneut versuchen.` } };
    return { ok: true, text: await res.text() };
  } catch {
    return { ok: false, fehler: { ok: false, code: "error", message: "Die Adresssuche (Photon, OpenStreetMap) ist vom Browser aus nicht erreichbar. Bitte Internetverbindung prüfen und später erneut versuchen." } };
  }
}
