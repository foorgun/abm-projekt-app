import { describe, expect, it, vi } from "vitest";
import { PHOTON_RUNDEN, photonHolen } from "./photon";

const URL = "https://photon.komoot.io/api/?q=Weinheim&limit=5&lang=de";
const antwort = (status: number, text = '{"features":[]}') => ({ ok: status < 400, status, text: async () => text }) as unknown as Response;

describe("Photon aus dem Browser", () => {
  it("holt nur Photon-Adressen und gibt den Text zurück", async () => {
    const holen = vi.fn(async () => antwort(200, '{"features":[1]}'));
    expect(await photonHolen(URL, holen as unknown as typeof fetch)).toEqual({ ok: true, text: '{"features":[1]}' });
    expect(holen).toHaveBeenCalledWith(URL, { headers: { accept: "application/json" } });
    const fremd = await photonHolen("https://example.org/api/?q=x", holen as unknown as typeof fetch);
    expect(fremd).toMatchObject({ ok: false, fehler: { code: "error" } });
    expect(holen).toHaveBeenCalledTimes(1);
  });

  it("HTTP-Fehler und Netzfehler werden zu Meldungen, nie zu Ausnahmen", async () => {
    const sperre = await photonHolen(URL, (async () => antwort(403)) as unknown as typeof fetch);
    expect(sperre).toMatchObject({ ok: false, fehler: { code: "error" } });
    expect(!sperre.ok && sperre.fehler.message).toContain("HTTP 403");
    const netz = await photonHolen(URL, (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch);
    expect(!netz.ok && netz.fehler.message).toContain("vom Browser aus nicht erreichbar");
  });

  it("drei Suchen je Adresse: Adresse, Straße, Ort", () => {
    expect(PHOTON_RUNDEN).toBe(3);
  });
});
