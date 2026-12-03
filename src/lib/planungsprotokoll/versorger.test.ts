import { describe, expect, it } from "vitest";
import { antwortLesen, cacheAktuell, cacheSchluessel, haerteBereich, haerteDh, haerteLesen, haerteWert, speichern, demoVersorger, frage, kontaktAusVorschlag, kostenEur, parseAnfrage, versorgerAnfrage } from "./versorger";

const BAUORT = { strasse: "Am Hölzle 12", plzOrt: "89134 Blaustein", gemarkung: "Bermaringen", ortsteil: "Bermaringen", flurstueck: null, bundesland: "Baden-Württemberg" };

describe("Versorger-Suche: Anfrage", () => {
  it("nimmt PLZ, Ort, Ortsteil und Bundesland aus dem Bauort, nie die Straße", () => {
    const { anfrage } = versorgerAnfrage(BAUORT);
    expect(anfrage).toEqual({ plz: "89134", ort: "Blaustein", ortsteil: "Bermaringen", bundesland: "Baden-Württemberg" });
    const text = frage(anfrage!);
    expect(text).toContain("PLZ 89134, Blaustein, Ortsteil Bermaringen, Baden-Württemberg");
    expect(text).not.toContain("Hölzle");
  });
  it("teilt „Ulm-Söflingen“ in Ort und Ortsteil, wenn kein Ortsteil eingetragen ist", () => {
    expect(versorgerAnfrage({ ...BAUORT, plzOrt: "89077 Ulm-Söflingen", ortsteil: null }).anfrage).toMatchObject({ ort: "Ulm", ortsteil: "Söflingen" });
  });
  it("ohne PLZ oder Ort: keine Anfrage, sondern ein Hinweis", () => {
    expect(versorgerAnfrage({ ...BAUORT, plzOrt: null })).toMatchObject({ anfrage: null, fehlt: expect.stringContaining("PLZ und Ort des Bauorts fehlen") });
    expect(versorgerAnfrage({ ...BAUORT, plzOrt: "Blaustein" }).anfrage).toBeNull();
  });
  it("prüft den Aufruf in der Funktion", () => {
    expect(parseAnfrage({ plz: "89134", ort: " Blaustein " })).toEqual({ ok: true, anfrage: { plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null } });
    expect(parseAnfrage({ plz: "891", ort: "Blaustein" }).ok).toBe(false);
    expect(parseAnfrage({ plz: "89134" }).ok).toBe(false);
    expect(parseAnfrage(null).ok).toBe(false);
  });
  it("Zwischenspeicher-Schlüssel: PLZ, Ort und Ortsteil ohne Schreibvarianten", () => {
    expect(cacheSchluessel({ plz: "89077", ort: "Ulm", ortsteil: "Söflingen", bundesland: null })).toBe("89077|ulm|söflingen");
    expect(cacheSchluessel({ plz: "89077", ort: " ULM ", ortsteil: null, bundesland: "BW" })).toBe("89077|ulm|");
    expect(cacheSchluessel({ plz: "73525", ort: "Schwäbisch Gmünd", ortsteil: null, bundesland: null })).toBe("73525|schwäbischgmünd|");
  });
  it("Kosten: Tokens plus Websuchen", () => {
    expect(kostenEur("claude-sonnet-5-5", 100_000, 10_000, 5)).toBe(0.35);
  });
});

describe("Versorger-Suche: Antwort lesen", () => {
  it("liest das JSON auch mit Text oder Codeblock drumherum und prüft jedes Feld", () => {
    const text = `Hier das Ergebnis:\n\`\`\`json\n${JSON.stringify({
      bauamt: { name: "Landratsamt Alb-Donau-Kreis, Baurechtsamt", anschrift: "Schillerstraße 30, 89077 Ulm", tel: "0731 185-0", email: "info@example.de", quelle: "https://example.de/bauen", sicherheit: "hoch", hinweis: "Blaustein hat keine eigene Baurechtsbehörde." },
      wasser: { name: "Stadtwerke", tel: "keine", email: "kaputt", quelle: "example.de", sicherheit: "sehr hoch" },
      abwasser: null,
      strom: { name: "" },
    })}\n\`\`\``;
    const v = antwortLesen(text)!;
    expect(v.bauamt).toEqual({ name: "Landratsamt Alb-Donau-Kreis, Baurechtsamt", anschrift: "Schillerstraße 30, 89077 Ulm", tel: "0731 185-0", email: "info@example.de", quelle: "https://example.de/bauen", sicherheit: "hoch", hinweis: "Blaustein hat keine eigene Baurechtsbehörde." });
    // ungültige Angaben werden leer statt übernommen, unbekannte Sicherheit gilt als niedrig
    expect(v.wasser).toEqual({ name: "Stadtwerke", anschrift: null, tel: null, email: null, quelle: null, sicherheit: "niedrig", hinweis: null, haerte: null });
    // die Härte gibt es nur beim Wasserversorger
    expect("haerte" in v.bauamt!).toBe(false);
    expect(v.abwasser).toBeUndefined();
    expect(v.strom).toBeUndefined();
  });
  it("Zwischenspeicher nur für vollständige Ergebnisse", () => {
    const demo = demoVersorger({ plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null }).vorschlaege;
    expect(speichern(demo)).toBe(true);
    expect(speichern({ bauamt: demo.bauamt })).toBe(false);
  });
  it("Zwischenspeicher von vor der Wasserhärte gilt nicht mehr; „gesucht, nichts gefunden“ schon", () => {
    const demo = demoVersorger({ plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null }).vorschlaege;
    expect(cacheAktuell(demo)).toBe(true);
    expect(cacheAktuell({ ...demo, wasser: { ...demo.wasser!, haerte: null } })).toBe(true);
    const { haerte: _weg, ...alt } = demo.wasser!;
    expect(cacheAktuell({ ...demo, wasser: alt })).toBe(false);
    expect(cacheAktuell({ bauamt: demo.bauamt })).toBe(false);
    expect(cacheAktuell(null)).toBe(false);
  });
  it("nicht lesbar: null", () => {
    expect(antwortLesen("Ich konnte nichts finden.")).toBeNull();
    expect(antwortLesen("{kaputt")).toBeNull();
    expect(antwortLesen("[1, 2]")).toBeNull();
  });
  it("Übernahme ins Formular und Demo-Antwort", () => {
    const demo = demoVersorger({ plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null });
    expect(Object.keys(demo.vorschlaege).sort()).toEqual(["abwasser", "bauamt", "strom", "wasser"]);
    expect(kontaktAusVorschlag(demo.vorschlaege.bauamt!)).toEqual({ name: "Stadt Blaustein, Bauordnungsamt (Demo)", address: "Rathausplatz 1, 89134 Blaustein", phone: "0731 0000000", mobile: "", email: "bauordnung@demo.example", fax: "" });
  });
});

describe("Wasserhärte", () => {
  it.each([
    [3, "weich"],
    [8.3, "weich"],
    [8.4, "mittel"],
    [14, "mittel"],
    [14.1, "hart"],
    [21.3, "hart"],
    [21.4, "sehr_hart"],
    [30, "sehr_hart"],
  ] as const)("%s °dH → %s (Grenzen wie in den Planungsprotokollen)", (dh, bereich) => expect(haerteBereich(dh)).toBe(bereich));

  it("ein Wert: Bereich aus den °dH, nicht aus der Angabe der Seite", () => {
    expect(haerteLesen({ dh_von: 15.23, dh_bis: 15.23, bereich: "mittel", quelle: "https://example.org/wasser", hinweis: "Zone Hochbehälter Nord" })).toEqual({
      dhVon: 15.2, dhBis: 15.2, bereich: "hart", sicher: false, quelle: "https://example.org/wasser", hinweis: "Zone Hochbehälter Nord",
    });
    // sicher nur mit ausdrücklichem true
    expect(haerteLesen({ dh_von: 15, dh_bis: 15, sicher: true })!.sicher).toBe(true);
    expect(haerteLesen({ dh_von: 15, dh_bis: 15, sicher: "ja" })!.sicher).toBe(false);
    expect(haerteLesen({ dh_von: 24, dh_bis: null, bereich: "hart" })).toMatchObject({ dhVon: 24, dhBis: 24, bereich: "sehr_hart", quelle: null });
  });

  it("Spanne in einem Bereich zählt, über eine Grenze bleibt der Bereich offen", () => {
    expect(haerteLesen({ dh_von: 16, dh_bis: 15 })).toMatchObject({ dhVon: 15, dhBis: 16, bereich: "hart", hinweis: null });
    const offen = haerteLesen({ dh_von: 12, dh_bis: 16, bereich: "hart" })!;
    expect(offen.bereich).toBeNull();
    expect(offen.hinweis).toMatch(/von „mittel“ bis „hart“/);
  });

  it("nur der Bereich: gilt, bei „hart“ mit Hinweis auf „sehr hart“", () => {
    expect(haerteLesen({ dh_von: null, dh_bis: null, bereich: "Mittel" })).toEqual({ dhVon: null, dhBis: null, bereich: "mittel", sicher: false, quelle: null, hinweis: null });
    expect(haerteLesen({ bereich: "hart" })!.hinweis).toMatch(/21,3 °dH/);
    expect(haerteLesen({ bereich: "sehr hart" })!.bereich).toBe("sehr_hart");
  });

  it("Unbrauchbares wird nicht gedeutet", () => {
    expect(haerteLesen(null)).toBeNull();
    expect(haerteLesen({ dh_von: "15", bereich: "kalkig" })).toBeNull();
    expect(haerteLesen({ dh_von: 0, dh_bis: 250 })).toBeNull();
    expect(haerteLesen({ dh_von: 15, dh_bis: 15, quelle: "example.org" })!.quelle).toBeNull();
  });

  it("aus der Antwort der KI: Härte hängt am Wasserversorger", () => {
    const v = antwortLesen(JSON.stringify({ wasser: { name: "Stadtwerke Musterstadt", sicherheit: "hoch", haerte: { dh_von: 7, dh_bis: 7, bereich: "weich", sicher: true, quelle: "https://example.org/h" } } }))!;
    expect(v.wasser?.haerte).toEqual({ dhVon: 7, dhBis: 7, bereich: "weich", sicher: true, quelle: "https://example.org/h", hinweis: null });
  });

  it("als Standortangabe: Klartext mit °dH, Quelle und ob von Hand geändert", () => {
    const h = haerteLesen({ dh_von: 15.2, dh_bis: 15.2, quelle: "https://example.org/h" })!;
    expect(haerteDh(h)).toBe("15,2 °dH");
    expect(haerteWert("hart", h, "2026-11-29T10:00:00.000Z")).toEqual({ wert: "hart", anzeige: "hart (15,2 °dH)", quelle: "https://example.org/h", abgerufenAm: "2026-11-29T10:00:00.000Z", geaendert: false });
    expect(haerteWert("sehr_hart", h, null)).toMatchObject({ wert: "sehr_hart", anzeige: "sehr hart (15,2 °dH)", geaendert: true });
    expect(haerteDh(haerteLesen({ dh_von: 12, dh_bis: 16 })!)).toBe("12 bis 16 °dH");
    // von Hand gewählt, ohne Fund
    expect(haerteWert("mittel", null, "2026-11-29T10:00:00.000Z")).toEqual({ wert: "mittel", anzeige: "mittel", quelle: null, abgerufenAm: null, geaendert: true });
  });
});
