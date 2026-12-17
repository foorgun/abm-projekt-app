// Bauadresse in beiden Reihenfolgen, falsch zerlegte Altwerte und die Schranke vor der Versorger-Suche (erfundene Adressen).
// Anlass 17.12.2026: Eine ausgelesene Bauadresse „PLZ Ort, Straße, Flst.“ ergab den Ort „Ort,Straße,Flst.-Nr. …“ und keine Straße.
import { describe, expect, it } from "vitest";
import { anfrageAusProjekt, anschriftZerlegen, bauortFelder, ortTauglich } from "../../../supabase/functions/standort-analyse/logic";
import { parseAnfrage } from "../../../supabase/functions/versorger-suche/logic";
import { folgeAnschrift } from "../projectEdit";
import { bauortAusZeile, bauortEinzeln, bauzeile, splitAnschrift } from "./daten";
import type { BauherrContact } from "../types";
import { versorgerAnfrage } from "./versorger";

const VERTRAG = "89079 Musterstadt - Lindendorf,Ahornweg,Flst.-Nr. 12/3";

describe("anschriftZerlegen", () => {
  it("Straße zuerst, wie bisher", () => {
    expect(anschriftZerlegen("Ahornweg 7, 89077 Musterstadt")).toEqual({ strasse: "Ahornweg 7", plz: "89077", ort: "Musterstadt" });
    expect(anschriftZerlegen("Ahornweg 7 89077 Musterstadt")).toEqual({ strasse: "Ahornweg 7", plz: "89077", ort: "Musterstadt" });
    expect(anschriftZerlegen("89077 Musterstadt")).toEqual({ strasse: null, plz: "89077", ort: "Musterstadt" });
  });

  it("PLZ und Ort zuerst, Flurstück fällt aus der Straße", () => {
    expect(anschriftZerlegen(VERTRAG)).toEqual({ strasse: "Ahornweg", plz: "89079", ort: "Musterstadt - Lindendorf" });
    expect(anschriftZerlegen("89079 Musterstadt, Ahornweg 3")).toEqual({ strasse: "Ahornweg 3", plz: "89079", ort: "Musterstadt" });
    expect(anschriftZerlegen("Baugebiet Nord, Flst. 12, 89077 Musterstadt")).toEqual({ strasse: "Baugebiet Nord", plz: "89077", ort: "Musterstadt" });
    expect(anschriftZerlegen("D-89077 Musterstadt, Ahornweg 3")).toEqual({ strasse: "Ahornweg 3", plz: "89077", ort: "Musterstadt" });
  });

  it("ohne fünfstellige PLZ wird nichts geraten", () => {
    expect(anschriftZerlegen("Baugebiet Nord, Flst. 12")).toEqual({ strasse: null, plz: null, ort: null });
    expect(anschriftZerlegen(null)).toEqual({ strasse: null, plz: null, ort: null });
    expect(splitAnschrift(VERTRAG).strasse).toBe("Ahornweg");
  });
});

describe("falsch zerlegte Altwerte", () => {
  it("Ort mit Komma, Ziffern oder Flurstück zählt nicht", () => {
    expect(ortTauglich("Musterstadt - Lindendorf")).toBe(true);
    expect(ortTauglich("Musterstadt - Lindendorf,Ahornweg")).toBe(false);
    expect(ortTauglich("Musterstadt Flst 12")).toBe(false);
    expect(bauortFelder({ siteCity: "Musterstadt - Lindendorf,Ahornweg,Flst.-Nr. 12/3", sitePostalCode: "89079" })).toEqual({ strasse: null, plz: "89079", ort: null });
    expect(bauortFelder({ siteStreet: "89079 Musterstadt" }).strasse).toBeNull();
  });

  it("Standortanalyse: Straße und Ort aus der Zeile, auch wenn der getrennte Ort kaputt ist", () => {
    const { anfrage } = anfrageAusProjekt({ bundesland: "BW", buildingAddress: VERTRAG, siteCity: "Musterstadt - Lindendorf,Ahornweg,Flst.-Nr. 12/3", sitePostalCode: "89079" });
    expect(anfrage).toMatchObject({ strasse: "Ahornweg", plz: "89079", ort: "Musterstadt - Lindendorf" });
  });

  it("Bauadresse geändert: die früher falsch abgeleiteten Felder ziehen mit", () => {
    const vorher = { buildingAddress: VERTRAG, siteStreet: null, sitePostalCode: "89079", siteCity: "Musterstadt - Lindendorf,Ahornweg,Flst.-Nr. 12/3" };
    expect(folgeAnschrift(vorher, { ...vorher, buildingAddress: "Ahornweg 5, 89079 Musterstadt" })).toEqual({ siteStreet: "Ahornweg 5", sitePostalCode: "89079", siteCity: "Musterstadt" });
  });
});

describe("Versorger-Suche nur mit tauglichem Ort", () => {
  const bauort = { strasse: null, gemarkung: null, ortsteil: null, flurstueck: null, bundesland: "Baden-Württemberg" };

  it("kaputter Ort: kein Aufruf, sondern ein Hinweis", () => {
    const r = versorgerAnfrage({ ...bauort, plzOrt: "89079 Musterstadt - Lindendorf,Ahornweg" });
    expect(r.anfrage).toBeNull();
    expect(r.fehlt).toContain("sieht nicht wie ein Ortsname aus");
    expect(parseAnfrage({ plz: "89079", ort: "Musterstadt,Ahornweg" })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("Ort mit Ortsteil bleibt gültig", () => {
    expect(versorgerAnfrage({ ...bauort, plzOrt: "89079 Musterstadt - Lindendorf" }).anfrage).toMatchObject({ plz: "89079", ort: "Musterstadt", ortsteil: "Lindendorf" });
    expect(parseAnfrage({ plz: "89079", ort: "Musterstadt" })).toMatchObject({ ok: true });
  });
});

describe("Straße und PLZ einzeln", () => {
  const kontakt = (k: Partial<BauherrContact>) => k as BauherrContact;

  it("aus der alten Zeile vorbelegt, in beiden Reihenfolgen", () => {
    expect(bauortEinzeln(kontakt({ buildingAddress: VERTRAG }), "Musterstadt")).toEqual({ strasse: "Ahornweg", plz: "89079" });
    expect(bauortEinzeln(kontakt({ buildingAddress: "Ahornweg 7, 89077 Musterstadt" }), "Musterstadt")).toEqual({ strasse: "Ahornweg 7", plz: "89077" });
  });

  it("getrennte Felder gehen vor, ein kaputter Ort stört nicht", () => {
    const k = kontakt({ buildingAddress: VERTRAG, siteStreet: "Ahornweg 9", sitePostalCode: "89079", siteCity: "Musterstadt - Lindendorf,Ahornweg" });
    expect(bauortEinzeln(k, "Musterstadt")).toEqual({ strasse: "Ahornweg 9", plz: "89079" });
    expect(bauortEinzeln(null, "Musterstadt")).toEqual({ strasse: null, plz: null });
  });

  it("Auslesung ohne PLZ: die Zeile ohne den Ort ist die Straße bzw. das Baugebiet", () => {
    expect(bauortAusZeile("Baugebiet Nord, Musterstadt", "Musterstadt")).toEqual({ strasse: "Baugebiet Nord", plz: null, ort: null });
    expect(bauortAusZeile(VERTRAG, null)).toEqual({ strasse: "Ahornweg", plz: "89079", ort: "Musterstadt - Lindendorf" });
  });

  it("Zeile „Straße, PLZ Ort“ aus den Einzelfeldern", () => {
    expect(bauzeile("Ahornweg 9", "89079", "Musterstadt")).toBe("Ahornweg 9, 89079 Musterstadt");
    expect(bauzeile("Ahornweg 9", null, "89079 Musterstadt")).toBe("Ahornweg 9, Musterstadt");
    expect(bauzeile(null, "89079", "Musterstadt")).toBe("89079 Musterstadt");
    expect(bauzeile(" ", null, null)).toBeNull();
  });
});
