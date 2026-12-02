// Lärmkartierung als Nachweis: Ausschnitt, Adressen der Kartenbilder je Bundesland, Aufrufprüfung, Dateiname, Textzeilen.
// Das Zusammensetzen des Bildes (Canvas) läuft nur im Browser und wird dort geprüft.
import { describe, expect, it } from "vitest";
import { legendeLesen, mercator } from "../../../supabase/functions/standort-analyse/logic";
import { createDemoRepo } from "../demoRepo";
import { KARTE, kartenBbox, laermKarte, nachweisDateiname, nachweisZeilen, parseKarte } from "./laermNachweis";

describe("Kartenausschnitt", () => {
  it("Web-Mercator: Äquator und Nullmeridian im Ursprung, bekannte Stützwerte", () => {
    expect(mercator(0, 0).every((n) => Math.abs(n) < 1e-6)).toBe(true);
    const [x, y] = mercator(48.4, 9.98);
    expect(Math.round(x)).toBe(1110969);
    // unabhängig nachgerechnet: 6 173 660 m
    expect(Math.round(y)).toBe(6173660);
  });

  it("Der Punkt liegt in der Mitte, das Seitenverhältnis ist das des Bildes, die Breite etwa 1,2 km am Boden", () => {
    const [lat, lon] = [48.4, 9.98];
    const [x0, y0, x1, y1] = kartenBbox(lat, lon);
    const [x, y] = mercator(lat, lon);
    expect((x0 + x1) / 2).toBeCloseTo(x, 3);
    expect((y0 + y1) / 2).toBeCloseTo(y, 3);
    expect((x1 - x0) / (y1 - y0)).toBeCloseTo(KARTE.breite / KARTE.hoehe, 6);
    // Mercator streckt mit 1/cos(Breite): zurückgerechnet sind es 2 × 600 m
    expect((x1 - x0) * Math.cos((lat * Math.PI) / 180)).toBeCloseTo(2 * KARTE.halbeBreiteM, 3);
  });
});

describe("Adressen der Kartenbilder", () => {
  const teile = (url: string) => ({ host: new URL(url).host, q: new URL(url).searchParams });

  it("Grundkarte: TopPlusOpen des BKG als JPEG im selben Ausschnitt; an die Dienste gehen nur Koordinaten", () => {
    const k = laermKarte("BW", 48.4, 9.98);
    const { host, q } = teile(k.grundkarte);
    expect(host).toBe("sgx.geodatenzentrum.de");
    expect([q.get("SRS"), q.get("WIDTH"), q.get("HEIGHT"), q.get("FORMAT")]).toEqual(["EPSG:3857", "1000", "700", "image/jpeg"]);
    expect(q.get("BBOX")).toBe(kartenBbox(48.4, 9.98).map((n) => n.toFixed(2)).join(","));
    expect(k.grundkarteQuelle).toContain("Bundesamt für Kartographie und Geodäsie");
    for (const url of [k.grundkarte, ...k.ebenen]) expect([...new URL(url).searchParams.keys()].sort().join(",")).not.toMatch(/adresse|name|q\b/i);
  });

  it("BW: Straßenlärm der LUBW; BY: Hauptverkehrsstraßen des LfU; HE: vier LDEN-Ebenen in einem Bild", () => {
    const bw = laermKarte("BW", 48.4, 9.98);
    expect(bw.ebenen).toHaveLength(1);
    expect(bw.ebenen[0]).toContain("rips-gdi.lubw.baden-wuerttemberg.de/arcgis/rest/services/wfs/Umgebungslaermkartierung_Strassenenverkehrslaerm_24_Stunden/MapServer/export?");
    expect(teile(bw.ebenen[0]).q.get("bbox")).toBe(teile(bw.grundkarte).q.get("BBOX"));
    expect([teile(bw.ebenen[0]).q.get("size"), teile(bw.ebenen[0]).q.get("transparent"), teile(bw.ebenen[0]).q.get("f")]).toEqual(["1000,700", "true", "image"]);
    expect(bw.quelle).toContain("LUBW");

    const by = laermKarte("BY", 48.14, 11.6);
    expect(by.ebenen[0]).toContain("www.lfu.bayern.de/gdi/wms/laerm/hauptverkehrsstrassen?");
    expect([teile(by.ebenen[0]).q.get("LAYERS"), teile(by.ebenen[0]).q.get("TRANSPARENT"), teile(by.ebenen[0]).q.get("SRS")]).toEqual(["mroadbylden2022", "TRUE", "EPSG:3857"]);

    const he = laermKarte("HE", 50.11, 8.68);
    expect(he.ebenen[0]).toContain("umweltatlas.hessen.de/arcgis/rest/services/laerm/laerm_oden/MapServer/export?");
    expect(teile(he.ebenen[0]).q.get("layers")).toBe("show:0,2,4,6");
    expect(he.ebenenText).toBe("Straße, Schiene, Industrie und Großflughafen, LDEN");
  });
});

describe("Legende", () => {
  it("ArcGIS-Legende: Einträge der gewählten Ebene als Farbfeld mit Text; nicht lesbar oder andere Ebene: null", () => {
    const json = JSON.stringify({ layers: [{ layerId: 0, legend: [{ label: "55 - 59", contentType: "image/png", imageData: "AAAA" }, { label: "", imageData: "BBBB" }, { label: "ohne Bild" }] }, { layerId: 1, legend: [] }] });
    expect(legendeLesen(json, 0)).toEqual([{ text: "55 - 59", bild: "data:image/png;base64,AAAA" }, { text: "", bild: "data:image/png;base64,BBBB" }]);
    expect(legendeLesen(json, 1)).toEqual([]);
    expect(legendeLesen(json, 7)).toBeNull();
    expect(legendeLesen("<html>Fehler</html>", 0)).toBeNull();
  });

  it("je Bundesland ist eine Legende hinterlegt", () => {
    expect(laermKarte("BW", 48.4, 9.98).legende).toMatchObject({ art: "arcgis", ebene: 0 });
    expect(laermKarte("HE", 50.11, 8.68).legende).toMatchObject({ art: "arcgis", ebene: 0 });
    const by = laermKarte("BY", 48.14, 11.6).legende;
    expect(by.art === "bild" && by.url.includes("REQUEST=GetLegendGraphic") && by.url.includes("LAYER=mroadbylden2022")).toBe(true);
    expect(laermKarte("BW", 48.4, 9.98).legende.url.endsWith("/MapServer/legend?f=json")).toBe(true);
  });
});

describe("Kartenaufruf prüfen", () => {
  it("kein Kartenaufruf: undefined; gültig: Land und Koordinaten; alles andere: null", () => {
    expect(parseKarte({ projectId: "x" })).toBeUndefined();
    expect(parseKarte({ karte: { land: "BW", lat: 48.4, lon: 9.98 } })).toEqual({ land: "BW", lat: 48.4, lon: 9.98 });
    for (const karte of [null, {}, { land: "NW", lat: 51, lon: 7 }, { land: "BW", lat: "48.4", lon: 9.98 }, { land: "BW", lat: 40, lon: 9.98 }, { land: "BW", lat: 48.4, lon: 30 }, { land: "BW", lat: NaN, lon: 9.98 }]) {
      expect(parseKarte({ karte }), JSON.stringify(karte)).toBeNull();
    }
  });
});

describe("Nachweis: Dateiname und Text", () => {
  it("Dateiname mit Bauherr und Zeitstempel, ohne Sonderzeichen", () => {
    expect(nachweisDateiname("Müller / Weiß", new Date(2026, 11, 2, 9, 5))).toBe("Laermkartierung_Müller-Weiß_2026-12-02_0905.png");
    expect(nachweisDateiname("  ")).toMatch(/^Laermkartierung_Projekt_/);
  });

  it("Textzeilen: Adresse, Koordinaten, Darstellung, Wert, Quelle mit Datum, Grundkarte; Hinweis bei Straßenebene", () => {
    const k = { ebenenText: "Straßenverkehrslärm, LDEN (24 Stunden)", quelle: "LUBW, Umgebungslärmkartierung Straßenverkehr (2022)", grundkarteQuelle: "Grundkarte: Test", abgerufenAm: "2026-12-02T10:00:00.000Z" };
    const a = { adresse: "Musterstraße 3, 89000 Musterstadt", lat: 48.4, lon: 9.98, ergebnis: "Straße: LDEN 55 bis 60 dB(A)", ungenau: false };
    expect(nachweisZeilen(k, a)).toEqual([
      "Lärmkartierung am Standort: Musterstraße 3, 89000 Musterstadt",
      "Standortmarke in der Bildmitte (48,40000° N, 9,98000° O). Ausschnitt etwa 1.2 km breit.",
      "Dargestellt: Straßenverkehrslärm, LDEN (24 Stunden). Wert am Standort: Straße: LDEN 55 bis 60 dB(A).",
      "Quelle: LUBW, Umgebungslärmkartierung Straßenverkehr (2022). Abgerufen am 02.12.2026.",
      "Grundkarte: Test",
    ]);
    const ungenau = nachweisZeilen(k, { ...a, ergebnis: null, ungenau: true });
    expect(ungenau[1]).toContain("Adresse nur auf Straßenebene gefunden");
    expect(ungenau[2]).toContain("Wert am Standort: nicht ermittelt.");
  });

  it("Demo-Modus: Platzhalterbilder ohne Dienstabfrage, die Standortantwort nennt einen Punkt", async () => {
    const repo = createDemoRepo("2026-12-02", { delayMs: 0 });
    const k = await repo.laermKarte({ land: "BW", lat: 48.4, lon: 9.98 });
    expect(k.ok && k.grundkarte.startsWith("data:image/png;base64,") && k.ebenen.length === 1).toBe(true);
  });
});
