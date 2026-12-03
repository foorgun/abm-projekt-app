import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  adressSchluessel,
  analysieren,
  anfrageAusProjekt,
  PhotonNoetig,
  ausnahmeTrifft,
  CACHE_TAGE,
  erdbebenZone,
  featureInfoLesen,
  featureInfoUrl,
  gemeindeFinden,
  gfzLesen,
  gfzUrl,
  GFZ_MAX_SEITEN,
  radonKlasse,
  verwaltungZu,
  laermBwLesen,
  laermBwUrl,
  nameGleich,
  parseProjektId,
  pegelLesen,
  photonLesen,
  plzAusTreffern,
  radonvorsorgegebiet,
  schneelastZone,
  strasseTeilen,
  tagesbeginn,
  trefferGuete,
  wasserschutzZone,
  type Anfrage,
  type Dienste,
  type Tabellen,
} from "../../../supabase/functions/standort-analyse/logic";
import { GEMEINDEN } from "../../../supabase/functions/standort-analyse/gemeinden";
import { VERWALTUNGEN, VERWALTUNGEN_STAND } from "../../../supabase/functions/standort-analyse/verwaltungen";
import { ERDBEBEN, ERDBEBEN_BY_KREISE, SCHNEELAST } from "../../../supabase/functions/standort-analyse/zonen";
import { angabeWert, demoStandort, gebaeudeklasseAus, gemeindeAusVerwaltung, LAERMPEGEL_GRENZEN_DB, laermpegelAus, ldenAus, uebernahme, zeilenAus, type Ergebnis } from "./standort";
import { ANKREUZ, ankreuzWerte, type Ankreuz } from "./zuordnung";

const TAB: Tabellen = { SCHNEELAST, ERDBEBEN, ERDBEBEN_BY_KREISE, GEMEINDEN, VERWALTUNGEN, VERWALTUNGEN_STAND };

// ---------------------------------------------------------------------------
// Zuordnung mit bekannten Orten (Werte aus den Tabellen des DIBt)
// ---------------------------------------------------------------------------

describe("Schneelastzone", () => {
  it.each([
    ["Dornstadt, Alb-Donau-Kreis: namentlich in Zone 1a", "BW", "08425031", "Dornstadt", "1a"],
    ["Laichingen, Alb-Donau-Kreis: namentlich in Zone 2", "BW", "08425072", "Laichingen", "2"],
    ["Ehingen, Alb-Donau-Kreis: Regelzone 1", "BW", "08425033", "Ehingen (Donau)", "1"],
    ["Stuttgart: Stadtkreis", "BW", "08111000", "Stuttgart", "2"],
    ["Heidelberg: Stadtkreis", "BW", "08221000", "Heidelberg", "1"],
    ["Isny: Kurzform der Tabelle", "BW", "08436049", "Isny im Allgäu", "3"],
    ["Altheim (Alb): namentlich in Zone 2", "BW", "08425005", "Altheim (Alb)", "2"],
    ["Altheim: Regelzone 1, nicht die Ausnahme „Altheim (Alb)“", "BW", "08425004", "Altheim", "1"],
    ["Kißlegg: in der Tabelle „Kißleg“ geschrieben", "BW", "08436052", "Kißlegg", "3"],
    ["Vogtsburg: letzter Name der Breisgau-Liste", "BW", "08315133", "Vogtsburg im Kaiserstuhl", "2"],
    ["Hinterzarten: Regelzone 2a im Breisgau-Hochschwarzwald", "BW", "08315052", "Hinterzarten", "2a"],
    ["Wangen: „i. Allgäu“ in der Tabelle", "BW", "08436081", "Wangen im Allgäu", "3"],
    ["München: eigene Zeile", "BY", "09162000", "München", "1a"],
    ["Wunsiedel: Kreis „alle“", "BY", "09479169", "Wunsiedel", "3"],
    ["Geiselhöring: Ausnahme im Kreis Straubing-Bogen", "BY", "09278129", "Geiselhöring", "1a"],
    ["Bogen: Regelzone im Kreis Straubing-Bogen", "BY", "09278118", "Bogen", "2"],
    ["Frankfurt am Main", "HE", "06412000", "Frankfurt am Main", "1"],
    ["Dillenburg: Ausnahme im Lahn-Dill-Kreis", "HE", "06532006", "Dillenburg", "2a"],
    ["Wetzlar: Regelzone im Lahn-Dill-Kreis", "HE", "06532023", "Wetzlar", "2"],
  ] as const)("%s", (_, land, ags, name, zone) => {
    expect(schneelastZone(TAB, land, ags, name)).toEqual({ zone });
  });

  it("nennt die Tabelle den Kreis nicht (Stadtkreis Ulm), wird nicht geraten", () => {
    const z = schneelastZone(TAB, "BW", "08421000", "Ulm");
    expect(z.zone).toBeNull();
    expect("grund" in z && z.grund).toMatch(/nennt diese Gemeinde/);
  });

  it("Gemeinde, die nur teilweise in einer Zone liegt, ist unsicher", () => {
    const z = schneelastZone(TAB, "BW", "08417045", "Meßstetten");
    expect(z.zone).toBe("1");
    expect("unsicher" in z && z.unsicher).toMatch(/nur für Teile/);
  });

  it("Namensvergleich: Schreibweisen ja, fremde Namen nein", () => {
    expect(nameGleich("Rot a. d. Rot", "Rot an der Rot")).toBe(true);
    expect(nameGleich("Lahr", "Lahr/Schwarzwald")).toBe(true);
    expect(nameGleich("Breisach a. Rhein", "Breisach am Rhein")).toBe(true);
    expect(nameGleich("Au", "Aulendorf")).toBe(false);
    expect(nameGleich("Lauf", "Lauffen am Neckar")).toBe(false);
  });
});

describe("Erdbebenzone", () => {
  it("Baden-Württemberg: keine Tabelle, nicht ermittelbar mit Grund", () => {
    const z = erdbebenZone(TAB, "BW", "08425031", null);
    expect(z.zone).toBeNull();
    expect("grund" in z && z.grund).toMatch(/1:350 000/);
  });

  it("München: Kreiszeile, außerhalb der Zonen", () => {
    expect(erdbebenZone(TAB, "BY", "09162000", null)).toEqual({ zone: "keine" });
  });

  it("Frankfurt: je Gemarkung verschieden, ohne Gemarkung wird nicht geraten", () => {
    const z = erdbebenZone(TAB, "HE", "06412000", null);
    expect(z.zone).toBeNull();
    expect("grund" in z && z.grund).toMatch(/Zone 0, Zone 1/);
    expect(erdbebenZone(TAB, "HE", "06412000", "Griesheim")).toEqual({ zone: "1" });
    expect(erdbebenZone(TAB, "HE", "06412000", "Bockenheim")).toEqual({ zone: "0" });
    expect(erdbebenZone(TAB, "HE", "06412000", "Gibtsnicht").zone).toBeNull();
  });

  it("Gemeinde, die nicht in der Tabelle steht, wird nicht als „keine Zone“ gedeutet", () => {
    expect(erdbebenZone(TAB, "HE", "06999999", null).zone).toBeNull();
    expect(erdbebenZone(TAB, "BY", "09999999", null).zone).toBeNull();
  });
});

describe("Gemeinde aus dem amtlichen Verzeichnis", () => {
  it.each([
    ["Ulm", "BW", 48.3985, 9.9925, "08421000"],
    ["Dornstadt", "BW", 48.463, 9.961, "08425031"],
    ["Ehingen (Donau)", "BW", 48.283, 9.725, "08425033"],
    ["München", "BY", 48.137, 11.575, "09162000"],
    ["Frankfurt am Main", "HE", 50.11, 8.68, "06412000"],
    ["Wunsiedel", "BY", 50.039, 11.999, "09479169"],
  ] as const)("%s", (name, land, lat, lon, ags) => {
    expect(gemeindeFinden(TAB, land, [name], lat, lon)?.ags).toBe(ags);
  });

  it("gleichnamige Gemeinden: die nächstgelegene; zu weit weg: keine", () => {
    // Mehrere Gemeinden namens Neustadt-… bzw. Burgau gibt es; Altheim dreimal in BW (Alb-Donau-Kreis, Biberach)
    const altheim = GEMEINDEN.BW.filter((g) => g[1] === "Altheim");
    expect(altheim.length).toBeGreaterThan(1);
    for (const g of altheim) expect(gemeindeFinden(TAB, "BW", ["Altheim"], g[2], g[3])?.ags).toBe(g[0]);
    expect(gemeindeFinden(TAB, "BW", ["Ulm"], 47.6, 7.8)).toBeNull();
  });

  it("unbekannter Name oder mehrdeutige Kurzform: kein Treffer, kein Raten", () => {
    expect(gemeindeFinden(TAB, "BW", ["Gibtsnichthausen"], 48.4, 10)).toBeNull();
    expect(gemeindeFinden(TAB, "BW", [null, ""], 48.4, 10)).toBeNull();
    // "Bad" wäre der Anfang vieler Gemeinden
    expect(gemeindeFinden(TAB, "BW", ["Bad"], 48.4, 10)).toBeNull();
  });

  it("zweiter Name greift, wenn der erste nicht im Verzeichnis steht (z. B. Ortsteil)", () => {
    expect(gemeindeFinden(TAB, "BW", ["Gibtsnichthausen", "Dornstadt"], 48.463, 9.961)?.ags).toBe("08425031");
  });

  it("jede namentliche Ausnahme der Schneelast-Tabelle trifft genau eine Gemeinde ihres Kreises (sonst fiele sie still auf die Regelzone)", () => {
    const fehlt: string[] = [];
    for (const land of ["BW", "BY", "HE"] as const) {
      for (const [kreis, k] of Object.entries(SCHNEELAST[land].kreise)) {
        // ohne gemeindefreie Gebiete (Schlüssel ab 9xx), die teils so heißen wie die Nachbargemeinde
        const gemeinden = GEMEINDEN[land].filter((g) => g[0].startsWith(kreis) && g[0][5] !== "9");
        for (const a of k.ausnahmen) if (gemeinden.filter((g) => ausnahmeTrifft(a.name, g[1])).length !== 1) fehlt.push(`${land} ${k.name}: ${a.name}`);
      }
    }
    expect(fehlt).toEqual([]);
  });

  it("jede Gemeinde bekommt eine Schneelastzone, außer Ulm und Kassel (fehlen in der Tabelle)", () => {
    const ohne = (["BW", "BY", "HE"] as const).flatMap((land) => GEMEINDEN[land].filter((g) => schneelastZone(TAB, land, g[0], g[1]).zone === null).map((g) => g[1]));
    expect(ohne.sort()).toEqual(["Kassel", "Ulm"]);
  });

  it("Hanau ist seit 2026 kreisfrei und steht unter dem alten Schlüssel in den Tabellen", () => {
    expect(schneelastZone(TAB, "HE", "06415000", "Hanau")).toEqual({ zone: "1" });
  });
});

describe("Adresssuche: Treffer prüfen", () => {
  const anfrage = (strasse: string): Anfrage => ({ land: "BW", strasse, plz: "88212", ort: "Ravensburg", gemarkung: null });
  const t = (strasse: string | null, hausnummer: string | null) => ({ lat: 47.78, lon: 9.61, strasse, hausnummer, plz: "88212", ort: "Ravensburg", land: "DE", bundesland: "Baden-Württemberg" });

  it("Straße und Nummer zerlegen", () => {
    expect(strasseTeilen("Hauptstr. 12 a")).toEqual({ strasse: "hauptstrasse", nummer: "12a" });
    expect(strasseTeilen("Am Bach 3/1")).toEqual({ strasse: "am bach", nummer: "3/1" });
    expect(strasseTeilen("Baugebiet Lerchenfeld")).toEqual({ strasse: "baugebiet lerchenfeld", nummer: null });
  });

  it("nur passende Treffer zählen (Photon sucht unscharf)", () => {
    expect(trefferGuete(t("Marktplatz", "1"), anfrage("Marktplatz 1"))).toBe("haus");
    expect(trefferGuete(t("Hauptstraße", "12a"), anfrage("Hauptstr. 12 a"))).toBe("haus");
    // Beides aus dem echten Test: andere Straße mit gleicher Nummer, gleiche Straße mit anderer Nummer
    expect(trefferGuete(t("Leonhardstraße", "1"), anfrage("Marktplatz 1"))).toBeNull();
    expect(trefferGuete(t("Hauptstraße", "50/1"), anfrage("Hauptstraße 1"))).toBe("strasse");
    expect(trefferGuete(t(null, null), anfrage("Marktplatz 1"))).toBeNull();
  });
});

describe("Gemeindeverwaltung aus dem Anschriftenverzeichnis", () => {
  it("Schlüssel ergibt Verwaltung, Anschrift in einer Zeile und Quelle mit Stand", () => {
    expect(verwaltungZu(TAB, "08421000")).toEqual({ name: "Stadtverwaltung Ulm", anschrift: "Marktplatz 1, 89073 Ulm", email: "info@ulm.de", quelle: expect.stringMatching(/Anschriften der Gemeinde- und Stadtverwaltungen \(Stand \d{2}\.\d{2}\.\d{4}\)/) });
  });
  it("Mitglied einer Verwaltungsgemeinschaft: die Verwaltung der Gemeinde selbst", () => {
    expect(verwaltungZu(TAB, "09171124")?.name).toBe("Gemeinde Mehring");
    expect(verwaltungZu(TAB, "08425004")?.name).toBe("Gemeindeverwaltung Altheim");
  });
  it("ohne Straße nur PLZ und Ort; unbekannt oder ohne Schlüssel: null", () => {
    const ohne = Object.entries(VERWALTUNGEN).find(([, v]) => !v[1])!;
    expect(verwaltungZu(TAB, ohne[0])?.anschrift).toBe(`${ohne[1][2]} ${ohne[1][3]}`);
    expect(verwaltungZu(TAB, "08999999")).toBeNull();
    expect(verwaltungZu(TAB, null)).toBeNull();
  });
  it("als Beteiligte „Gemeinde“: dieselbe Gemeinde behält Tel. und Fax, eine andere nicht", () => {
    const v = { name: "Stadtverwaltung Ulm", anschrift: "Marktplatz 1, 89073 Ulm", email: "info@ulm.de", quelle: "Q" };
    const bisher = { projectId: "p", role: "gemeinde" as const, name: "stadtverwaltung ulm", contact: null, phone: "0731 1", email: "alt@example.de" };
    expect(gemeindeAusVerwaltung(v, bisher)).toEqual({ name: "Stadtverwaltung Ulm", address: "Marktplatz 1, 89073 Ulm", email: "info@ulm.de" });
    expect(gemeindeAusVerwaltung({ ...v, email: null }, bisher).email).toBe("alt@example.de");
    expect(gemeindeAusVerwaltung(v, { ...bisher, name: "Gemeinde Dornstadt" })).toEqual({ name: "Stadtverwaltung Ulm", address: "Marktplatz 1, 89073 Ulm", email: "info@ulm.de", phone: null, mobile: null, fax: null });
    expect(gemeindeAusVerwaltung({ ...v, email: null }, undefined)).toMatchObject({ email: null, phone: null });
  });

  it("jede Gemeinde aus BW, BY und HE hat eine Verwaltung, nur gemeindefreie Gebiete nicht", () => {
    // Gemeindefreie Gebiete (Forste, Gutsbezirke): Kennziffer 4xx in BY, 2xx in HE, 9xx in BW
    const gemeindefrei = (ags: string) => (ags.startsWith("09") && ags[5] === "4") || (ags.startsWith("06") && ags[5] === "2") || (ags.startsWith("08") && ags[5] === "9");
    const fehlt = (["BW", "BY", "HE"] as const).flatMap((land) => GEMEINDEN[land].filter((g) => !VERWALTUNGEN[g[0]] && !gemeindefrei(g[0])).map((g) => g[1]));
    expect(fehlt).toEqual([]);
    expect(Object.keys(VERWALTUNGEN).some(gemeindefrei)).toBe(false);
  });
});

describe("Radon und Wasserschutzzonen", () => {
  it("Radonvorsorgegebiete nach Allgemeinverfügung", () => {
    expect(radonvorsorgegebiet("BW", "08336087")).toBe(true); // Todtnau
    expect(radonvorsorgegebiet("BW", "08421000")).toBe(false); // Ulm
    expect(radonvorsorgegebiet("BY", "09479169")).toBe(true); // Kreis Wunsiedel
    expect(radonvorsorgegebiet("BY", "09162000")).toBe(false);
    expect(radonvorsorgegebiet("HE", "06412000")).toBe(false);
  });

  it.each([
    [0, "unter 20 kBq/m³"],
    [19.9, "unter 20 kBq/m³"],
    [20, "20 bis 40 kBq/m³"],
    [30.9, "20 bis 40 kBq/m³"],
    [56.1, "40 bis 60 kBq/m³"],
    [100, "100 bis 150 kBq/m³"],
    [150, "über 150 kBq/m³"],
    [412, "über 150 kBq/m³"],
  ])("Bodenluft %s kBq/m³ → Klasse der BfS-Legende „%s“", (wert, klasse) => expect(radonKlasse(wert)).toBe(klasse));

  it.each([
    ["Schutzzone IIIA", "3"],
    ["Zone III und IIIA", "3"],
    ["Schutzzone II", "2"],
    ["Zone I", "1"],
    ["Zone I und II", null],
    ["", null],
  ])("%s → %s", (text, zone) => expect(wasserschutzZone(text)).toBe(zone));
});

// ---------------------------------------------------------------------------
// Antworten der Dienste lesen
// ---------------------------------------------------------------------------

describe("Dienste lesen", () => {
  it("Karten: Treffer, kein Treffer und Fehlerseite sind verschieden", () => {
    const xml = `<?xml version="1.0"?><FeatureInfoResponse xmlns="http://www.esri.com/wms"><FIELDS Gebietsname="Valley &amp; Co" Status="festgesetzt"></FIELDS></FeatureInfoResponse>`;
    expect(featureInfoLesen(xml)).toEqual([{ Gebietsname: "Valley & Co", Status: "festgesetzt" }]);
    expect(featureInfoLesen(`<FeatureInfoResponse xmlns="x"></FeatureInfoResponse>`)).toEqual([]);
    expect(featureInfoLesen("<html><h1>Error occurred while processing request</h1></html>")).toBeNull();
  });

  it("Umkreisabfrage: größerer Ausschnitt mit 3 × 3 Pixeln, wieder das mittlere", () => {
    const u = new URL(featureInfoUrl("https://example.org/wms", "0", 48.5, 10, "text/xml", true));
    expect(u.searchParams.get("BBOX")).toBe("9.998500,48.498500,10.001500,48.501500");
    expect([u.searchParams.get("WIDTH"), u.searchParams.get("HEIGHT"), u.searchParams.get("X"), u.searchParams.get("Y")]).toEqual(["3", "3", "1", "1"]);
  });

  it("Abfrage am Punkt: mittleres Pixel, Koordinaten in der richtigen Reihenfolge", () => {
    const u = new URL(featureInfoUrl("https://x.example/wms", "twsg", 47.86, 11.77));
    expect(u.searchParams.get("BBOX")).toBe("11.769500,47.859500,11.770500,47.860500");
    expect(u.searchParams.get("X")).toBe("50");
    expect(u.searchParams.get("QUERY_LAYERS")).toBe("twsg");
  });

  it("Lärmpegel: Rasterwert oder nichts", () => {
    expect(pegelLesen({ "Classify.PixelValue": "64.656998" })).toBeCloseTo(64.657);
    expect(pegelLesen({ "Classify.Pixelwert": "74.41" })).toBeCloseTo(74.41);
    expect(pegelLesen({ "Classify.PixelValue": "NoData" })).toBeNull();
    expect(pegelLesen(undefined)).toBeNull();
  });

  it("Lärm BW: höchste LDEN-Stufe am Punkt, keine Fläche, Fehlerseite", () => {
    const f = (...a: [number, number][]) => JSON.stringify({ features: a.map(([lo, hi]) => ({ attributes: { ART: "Lden", DB_LOW: lo, DB_HIGH: hi } })) });
    expect(laermBwLesen(f([55, 60]))).toEqual({ von: 55, bis: 60 });
    expect(laermBwLesen(f([55, 60], [65, 70]))).toEqual({ von: 65, bis: 70 });
    expect(laermBwLesen(f())).toBeNull();
    expect(laermBwLesen('{"error":{"code":400}}')).toBeUndefined();
    expect(laermBwLesen("<html>Fehler</html>")).toBeUndefined();
    const u = new URL(laermBwUrl(48.4, 9.99));
    expect(u.hostname).toBe("rips-gdi.lubw.baden-wuerttemberg.de");
    expect(u.searchParams.get("geometry")).toBe("9.99,48.4");
    expect(u.searchParams.get("inSR")).toBe("4326");
  });

  it("GFZ-Ortsabfrage: Ort mit Zone, ohne Zone, Liste, nichts gefunden und Fehlerseite sind verschieden", () => {
    expect(gfzLesen(gfzOrt("Musterstadt", "72000", "Baden-Württemberg", "3", 48.21, 9.02))).toEqual({
      art: "ort", ort: { name: "Musterstadt", plz: "72000", land: "Baden-Württemberg", lat: 48.21, lon: 9.02 }, zone: "3", untergrund: "R",
    });
    expect(gfzLesen(gfzOrt("Musterstadt", "72000", "Baden-Württemberg", "Keine", 48.8, 9.79))).toMatchObject({ art: "ort", zone: "keine", untergrund: null });
    expect(gfzLesen(gfzListe([["Ulm, Universitätsstadt", "Baden-Württemberg", "89073", 48.39, 9.98], ["Ulm", "Hessen", "35753", 50.58, 8.3]], 20))).toEqual({
      art: "liste", weiter: 20,
      orte: [{ name: "Ulm, Universitätsstadt", land: "Baden-Württemberg", plz: "89073", lat: 48.39, lon: 9.98 }, { name: "Ulm", land: "Hessen", plz: "35753", lat: 50.58, lon: 8.3 }],
    });
    // letzte Seite: nur der Link zurück
    expect(gfzLesen(gfzListe([["Ulm", "Hessen", "35753", 50.58, 8.3]]))).toMatchObject({ art: "liste", weiter: null });
    expect(gfzLesen(GFZ_LEER)).toEqual({ art: "leer" });
    expect(gfzLesen("<html>Wartung</html>")).toBeNull();
    // unbekannter Zonenwert wird nicht gedeutet
    expect(gfzLesen(gfzOrt("Musterstadt", "72000", "Baden-Württemberg", "4", 48.21, 9.02))).toBeNull();
    expect(gfzUrl("Schwäbisch Gmünd")).toBe("https://ebz.gfz-potsdam.de/index_ug_cms.php?ortsname=Schw%C3%A4bisch+Gm%C3%BCnd");
    expect(gfzUrl("Ulm", "89073")).toContain("plz=89073&ExactMatch=1");
  });

  it("Photon: Felder lesen, Unlesbares ist kein leeres Ergebnis", () => {
    const roh = JSON.stringify({ features: [{ geometry: { coordinates: [9.99, 48.39] }, properties: { housenumber: "1", street: "Münsterplatz", postcode: "89073", city: "Ulm", countrycode: "DE", state: "Baden-Württemberg" } }] });
    expect(photonLesen(roh)).toEqual([{ lat: 48.39, lon: 9.99, hausnummer: "1", strasse: "Münsterplatz", plz: "89073", ort: "Ulm", land: "DE", bundesland: "Baden-Württemberg" }]);
    expect(photonLesen('{"features":[]}')).toEqual([]);
    expect(photonLesen("<html>Fehler</html>")).toBeNull();
    expect(photonLesen("{}")).toBeNull();
  });

  it("Projekt-ID wird vor jeder Abfrage geprüft", () => {
    expect(parseProjektId({ projectId: "A0000000-0000-4000-8000-000000000001" })).toBe("a0000000-0000-4000-8000-000000000001");
    expect(parseProjektId({ projectId: "x" })).toBeNull();
    expect(parseProjektId(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Adresse aus dem Projekt
// ---------------------------------------------------------------------------

describe("Adresse aus dem Projekt", () => {
  it("nimmt den getrennten Bauort vor der Bauadresse und das Kürzel am Projekt", () => {
    const { anfrage } = anfrageAusProjekt({ bundesland: "bw", siteStreet: "Am Bach 3", sitePostalCode: "89073", siteCity: "Ulm", buildingAddress: "Andere Straße 1, 70173 Stuttgart" });
    expect(anfrage).toEqual({ land: "BW", strasse: "Am Bach 3", plz: "89073", ort: "Ulm", gemarkung: null });
  });

  it("teilt die einzeilige Bauadresse auf, nimmt sonst das Feld Bauort", () => {
    expect(anfrageAusProjekt({ bundesland: "BY", buildingAddress: "Hauptstr. 12a, 80331 München" }).anfrage).toMatchObject({ strasse: "Hauptstr. 12a", plz: "80331", ort: "München" });
    expect(anfrageAusProjekt({ bundesland: "BY", location: "80331 München" }).anfrage).toMatchObject({ strasse: null, plz: "80331", ort: "München" });
  });

  it("ein Flurstück ist keine Straße", () => {
    expect(anfrageAusProjekt({ bundesland: "BW", buildingAddress: "Flst. 123/4, 89073 Ulm" }).anfrage).toMatchObject({ strasse: null, plz: "89073" });
  });

  it("Bundesland aus dem Freitext beim Bauort", () => {
    expect(anfrageAusProjekt({ siteState: "Baden-Württemberg", siteCity: "Ulm" }).anfrage?.land).toBe("BW");
  });

  it("die Eingabe kennt keine Anschrift des Bauherrn", () => {
    // Bewusst kein Feld dafür: die Funktion liest nur site_* und building_address
    const { anfrage } = anfrageAusProjekt({ bundesland: "BW", siteCity: "Ulm", address: "Privatweg 9, 12345 Woanders" } as Parameters<typeof anfrageAusProjekt>[0]);
    expect(JSON.stringify(anfrage)).not.toMatch(/Privatweg|Woanders/);
  });

  it("nennt konkret, was fehlt", () => {
    const { fehler } = anfrageAusProjekt({});
    expect(fehler?.code).toBe("fehlende_angaben");
    expect(fehler?.fehlt).toHaveLength(2);
    expect(fehler?.fehlt?.[0]).toMatch(/Bundesland/);
    expect(fehler?.fehlt?.[1]).toMatch(/Bauort/);
    expect(anfrageAusProjekt({ bundesland: "BW" }).fehler?.fehlt).toEqual([expect.stringMatching(/Bauort/)]);
    expect(anfrageAusProjekt({ siteCity: "Ulm" }).fehler?.fehlt).toEqual([expect.stringMatching(/Bundesland/)]);
    expect(anfrageAusProjekt({ bundesland: "BW", sitePostalCode: "890", siteCity: "Ulm" }).fehler?.fehlt?.[0]).toMatch(/nicht fünfstellig/);
  });

  it("anderes Bundesland: klare Meldung", () => {
    const { fehler, anfrage } = anfrageAusProjekt({ bundesland: "NW", siteCity: "Köln" });
    expect(anfrage).toBeNull();
    expect(fehler?.code).toBe("bundesland_nicht_unterstuetzt");
    expect(fehler?.message).toMatch(/noch nicht verfügbar/);
  });
});

// ---------------------------------------------------------------------------
// Ablauf: Cache, Limit, Fehler
// ---------------------------------------------------------------------------

const JETZT = new Date("2026-11-01T10:00:00.000Z");
const WSG = `<FeatureInfoResponse xmlns="x"><FIELDS Gebietsname="Musterried" Status="festgesetzt"></FIELDS></FeatureInfoResponse>`;
const LEER = `<FeatureInfoResponse xmlns="x"></FeatureInfoResponse>`;
const photon = (p: Record<string, string>, lat = 48.137, lon = 11.575) => JSON.stringify({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { countrycode: "DE", state: "Bayern", city: "München", postcode: "80331", ...p } }] });
const ANTWORT_SUCHE = photon({ housenumber: "8", street: "Marienplatz" });

// Seiten der GFZ-Ortsabfrage (Aufbau wie am 28.11.2026 abgerufen, gekürzt)
const gfzRahmen = (inhalt: string) => `<body class="ebz-page">\n<main class="ebz-container" id="abfrage">\n<h1 class="ebz-heading">Abfrage zur Zuordnung von Orten zu Erdbebenzonen</h1>\n${inhalt}\n</main></body>`;
const gfzOrt = (name: string, plz: string, land: string, zone: string, lat: number, lon: number) =>
  gfzRahmen(`
    <h2 class="ebz-place">${name}</h2>

    <div class="ebz-meta">
        PLZ ${plz} &middot;
        ${land}    </div>
        <div class="ebz-classification">
            <div class="ebz-classification-item">
                <span class="ebz-label">Erdbebenzone</span>
                <span class="ebz-value">${zone}</span>
            </div>${
              zone === "Keine"
                ? ""
                : `
            <div class="ebz-classification-item">
                <span class="ebz-label">Untergrundklasse</span>
                <span class="ebz-value">
                    R                </span>
            </div>`
            }
        </div>
    <div class="ebz-coordinates">
        <span class="ebz-label">Koordinaten der Ortsmitte</span>
        ${lat.toFixed(2)}°N,
        ${lon.toFixed(2)}°E
    </div>`);
const gfzListe = (orte: [string, string, string, number, number][], weiter?: number) =>
  gfzRahmen(`
    <p><strong>Es wurden mehrere Orte gefunden, die Ihrer Suchanfrage entsprechen.</strong></p>
    <div class="ebz-table-wrapper"><table class="ebz-results-table"><tbody>${orte
      .map(
        ([name, land, plz, lat, lon]) => `
                <tr>
                    <td>
                        <a href="index_ug_cms.php?ortsname=${encodeURIComponent(name)}&amp;plz=${plz}&amp;ExactMatch=1#abfrage">
                            ${name}                        </a>
                    </td>

                    <td>${land}</td>

                    <td>${plz}</td>

                    <td>
                        ${lat.toFixed(2)}°N,
                        ${lon.toFixed(2)}°E
                    </td>
                </tr>`,
      )
      .join("")}</tbody></table></div>
    <nav class="ebz-pagination" aria-label="Ergebnisseiten">
            <a href="index_ug_cms.php?ortsname=x&amp;plz=&amp;ExactMatch=0&amp;resultPage=0#abfrage">
                &larr; Vorherige Ergebnisseite
            </a>${
              weiter
                ? `
            <a href="index_ug_cms.php?ortsname=x&amp;plz=&amp;ExactMatch=0&amp;resultPage=${weiter}#abfrage">
                Nächste Ergebnisseite &rarr;
            </a>`
                : ""
            }
    </nav>`);
const GFZ_LEER = gfzRahmen(`<p><strong>Es wurden keine Orte gefunden.</strong></p>`);

function antworten(url: string): string {
  if (url.includes("photon.komoot")) return ANTWORT_SUCHE;
  if (url.includes("opentopodata")) return JSON.stringify({ status: "OK", results: [{ elevation: 519.4 }] });
  if (url.includes("imis.bfs.de")) return JSON.stringify({ features: [{ properties: { rn_max: 93.5 } }] });
  if (url.includes("wasser/wsg")) return WSG;
  if (url.includes("mroadbylden2022")) return `<FeatureInfoResponse xmlns="x"><FIELDS Classify.PixelValue="64.6"></FIELDS></FeatureInfoResponse>`;
  return LEER;
}

function aufbau(holen: (url: string) => string | Promise<string> = antworten, limitFrei = true) {
  const cache = new Map<string, { wert: unknown; abgerufenAm: string; gueltigBis: string; thema: string }>();
  const hol = vi.fn(async (url: string) => holen(url));
  const limit = vi.fn(async () => limitFrei);
  const d: Dienste = {
    jetzt: () => JETZT,
    warten: async () => {},
    holen: hol,
    async cacheLesen(k, jetzt) {
      return new Map(k.filter((x) => cache.has(x) && new Date(cache.get(x)!.gueltigBis) > jetzt).map((x) => [x, cache.get(x)!]));
    },
    async cacheSchreiben(x) {
      cache.set(x.schluessel, x);
    },
    limitZaehlen: limit,
    tabellen: TAB,
  };
  return { d, cache, hol, limit };
}

const ANFRAGE: Anfrage = { land: "BY", strasse: "Marienplatz 8", plz: "80331", ort: "München", gemarkung: null };
const ergebnis = async (a: Anfrage, d: Dienste) => {
  const r = await analysieren(a, d);
  if (!r.ok) throw new Error(r.message);
  return { r, von: (t: string) => r.ergebnisse.find((e) => e.thema === t)! };
};

describe("Analyse", () => {
  it("liefert je Thema Wert, Quelle, Abrufdatum und Status", async () => {
    const { d } = aufbau();
    const { r, von } = await ergebnis(ANFRAGE, d);
    expect(r).toMatchObject({ gemeinde: "München", genauigkeit: "haus", bundesland: "BY" });
    expect(r.ergebnisse.map((e) => e.thema)).toEqual(["schneelast", "erdbeben", "hoehe", "radon", "wasserschutz", "hochwasser", "laerm", "kueste", "strom"]);
    expect(von("kueste")).toMatchObject({ status: "ermittelt", wert: "ueber30", anzeige: "Radius über 30 km", vorgewaehlt: true });
    expect(von("radon").anzeige).toBe("Kein Radonvorsorgegebiet, Bodenluft 80 bis 100 kBq/m³");
    expect(von("schneelast")).toMatchObject({ status: "ermittelt", wert: "1a", abgerufenAm: JETZT.toISOString() });
    expect(von("schneelast").quelle).toMatch(/DIBt/);
    expect(von("erdbeben")).toMatchObject({ wert: "keine" });
    expect(von("hoehe")).toMatchObject({ wert: "519 m" });
    expect(von("radon")).toMatchObject({ wert: "nein" });
    expect(von("radon").hinweis).toMatch(/93,5 kBq/);
    expect(von("wasserschutz")).toMatchObject({ wert: "gebiet", anzeige: "Wasserschutzgebiet Musterried" });
    expect(von("hochwasser")).toMatchObject({ wert: "nein" });
    expect(von("laerm").anzeige).toBe("Straße: LDEN 65 dB(A)");
    expect(von("strom")).toMatchObject({ status: "nicht_ermittelbar", wert: null, viewer: expect.stringContaining("marktstammdatenregister") });
  });

  it("zweite Analyse: nichts geht hinaus, Limit zählt nicht, Datum bleibt das erste", async () => {
    const { d, hol, limit } = aufbau();
    await ergebnis(ANFRAGE, d);
    expect(limit).toHaveBeenCalledTimes(1);
    const n = hol.mock.calls.length;
    const spaeter: Dienste = { ...d, jetzt: () => new Date(JETZT.getTime() + 24 * 3600 * 1000) };
    const { von } = await ergebnis(ANFRAGE, spaeter);
    expect(hol.mock.calls.length).toBe(n);
    expect(limit).toHaveBeenCalledTimes(1);
    expect(von("wasserschutz").abgerufenAm).toBe(JETZT.toISOString());
  });

  it("Fristen je Thema: Zonen lange, Karten Wochen; danach wird neu abgefragt", async () => {
    expect(CACHE_TAGE.schneelast).toBeGreaterThan(CACHE_TAGE.laerm);
    expect(CACHE_TAGE.wasserschutz).toBeLessThanOrEqual(30);
    const { d, cache, hol } = aufbau();
    await ergebnis(ANFRAGE, d);
    const eintrag = (t: string) => [...cache.values()].find((x) => x.thema === t)!;
    const tage = (t: string) => Math.round((new Date(eintrag(t).gueltigBis).getTime() - JETZT.getTime()) / 86400000);
    expect(tage("schneelast")).toBe(365);
    expect(tage("wasserschutz")).toBe(28);
    const n = hol.mock.calls.length;
    await ergebnis(ANFRAGE, { ...d, jetzt: () => new Date(JETZT.getTime() + 29 * 86400000) });
    const neu = hol.mock.calls.slice(n).map((c) => c[0]);
    expect(neu.some((u) => u.includes("wasser/wsg"))).toBe(true);
    expect(neu.some((u) => u.includes("photon"))).toBe(false);
  });

  it("Fehler eines Dienstes bleibt beim Thema und wird nie gespeichert", async () => {
    const { d, cache } = aufbau((u) => {
      if (u.includes("wasser/wsg")) throw new Error("HTTP 503");
      return antworten(u);
    });
    const { von } = await ergebnis(ANFRAGE, d);
    expect(von("wasserschutz")).toMatchObject({ status: "fehler", wert: null, vorgewaehlt: false });
    expect(von("wasserschutz").viewer).toBeTruthy();
    expect(von("hochwasser").status).toBe("ermittelt");
    expect([...cache.values()].some((x) => x.thema === "wasserschutz")).toBe(false);
    // beim nächsten Mal wird genau dieser Dienst erneut gefragt
    const zweiter = aufbau();
    const { von: von2 } = await ergebnis(ANFRAGE, { ...d, holen: zweiter.hol });
    expect(von2("wasserschutz").status).toBe("ermittelt");
  });

  it("Fehlerseite statt Kartenantwort zählt als Fehler, nicht als „kein Gebiet“", async () => {
    const { d } = aufbau((u) => (u.includes("wasser/wsg") ? "<html>Error</html>" : antworten(u)));
    const { von } = await ergebnis(ANFRAGE, d);
    expect(von("wasserschutz").status).toBe("fehler");
  });

  it("ohne Radon-Bodenluftwert steht das Vorsorgegebiet trotzdem fest", async () => {
    const { d } = aufbau((u) => {
      if (u.includes("imis.bfs.de")) throw new Error("Zeitüberschreitung");
      return antworten(u);
    });
    const { von } = await ergebnis(ANFRAGE, d);
    expect(von("radon")).toMatchObject({ status: "ermittelt", wert: "nein" });
    expect(von("radon").hinweis).toMatch(/nicht abrufbar/);
  });

  it("Tageslimit erreicht: keine Abfrage an die Dienste (die Adresssuche kommt vom Browser und zählt nicht)", async () => {
    const { d, hol } = aufbau(antworten, false);
    const r = await analysieren(ANFRAGE, d);
    expect(r).toMatchObject({ ok: false, code: "limit" });
    expect(hol.mock.calls.map(([u]) => u).every((u) => u.includes("photon.komoot"))).toBe(true);
  });

  it("Photon-Antwort fehlt: Aufruf nennt die Adresse für den Browser, zählt nicht gegen das Limit, speichert nichts", async () => {
    const a = aufbau((u) => {
      if (u.includes("photon.komoot")) throw new PhotonNoetig(u);
      return antworten(u);
    });
    const r = await analysieren(ANFRAGE, a.d);
    expect(r).toMatchObject({ ok: false, code: "photon_noetig" });
    expect(!r.ok && r.photonUrl).toMatch(/^https:\/\/photon\.komoot\.io\/api\/\?q=Marienplatz/);
    expect(a.limit).not.toHaveBeenCalled();
    expect(a.cache.size).toBe(0);
    // Mit der Antwort des Browsers läuft die Analyse wie zuvor
    const { r: voll } = await ergebnis(ANFRAGE, aufbau().d);
    expect(voll.genauigkeit).toBe("haus");
  });

  it("Tageslimit erreicht, aber alles im Cache: Antwort kommt trotzdem", async () => {
    const a = aufbau();
    await ergebnis(ANFRAGE, a.d);
    const r = await analysieren(ANFRAGE, { ...a.d, limitZaehlen: async () => false });
    expect(r.ok).toBe(true);
  });

  it("Adresse nicht gefunden und Adresssuche nicht erreichbar sind verschiedene Meldungen, nichts wird gespeichert", async () => {
    const nichts = aufbau((u) => (u.includes("photon") ? '{"features":[]}' : antworten(u)));
    expect(await analysieren(ANFRAGE, nichts.d)).toMatchObject({ ok: false, code: "adresse_nicht_gefunden" });
    expect(nichts.cache.size).toBe(0);
    const weg = aufbau((u) => {
      if (u.includes("photon")) throw new Error("HTTP 403");
      return antworten(u);
    });
    const antwort = await analysieren(ANFRAGE, weg.d);
    expect(antwort).toMatchObject({ ok: false, code: "error" });
    expect(!antwort.ok && antwort.message).toContain("HTTP 403");
    expect(weg.cache.size).toBe(0);
  });

  it("Adresse liegt in einem anderen Bundesland als am Projekt eingetragen", async () => {
    const { d } = aufbau();
    expect(await analysieren({ ...ANFRAGE, land: "BW" }, d)).toMatchObject({ ok: false, code: "bundesland_passt_nicht" });
  });

  it("andere Straße trotz gleicher Nummer: nur der Ort zählt, keine Karten an falscher Stelle", async () => {
    const { d, hol } = aufbau((u) => (u.includes("photon") ? photon({ housenumber: "8", street: "Leonhardstraße" }) : antworten(u)));
    const { r, von } = await ergebnis(ANFRAGE, d);
    expect(r.genauigkeit).toBe("ort");
    expect(von("wasserschutz").status).toBe("nicht_ermittelbar");
    expect(von("schneelast").wert).toBe("1a");
    expect(hol.mock.calls.some((c) => c[0].includes("wasser/wsg"))).toBe(false);
  });

  it("Treffer in einem fremden Ort wird nicht genommen", async () => {
    const { d } = aufbau((u) => (u.includes("photon") ? photon({ housenumber: "8", street: "Marienplatz", city: "Passau", postcode: "94032" }, 48.57, 13.46) : antworten(u)));
    expect(await analysieren(ANFRAGE, d)).toMatchObject({ ok: false, code: "adresse_nicht_gefunden" });
  });

  it("PLZ fehlt am Projekt: bei gefundener Hausnummer liefert die Analyse sie; steht sie am Projekt, bleibt das Feld null", async () => {
    const ohne = { ...ANFRAGE, plz: null };
    expect((await ergebnis(ohne, aufbau().d)).r.plz).toBe("80331");
    expect((await ergebnis(ANFRAGE, aufbau().d)).r.plz).toBeNull();
  });

  it("PLZ nur auf Straßenebene: übernommen, wenn alle Treffer der Straße dieselbe nennen; bei mehreren oder nur dem Ort nicht", async () => {
    const t = (plz: string | null, strasse = "Marienplatz", hausnummer: string | null = null) => ({ lat: 48, lon: 11, hausnummer, strasse, plz, ort: "München", land: "DE", bundesland: "Bayern" });
    expect(plzAusTreffern("haus", t("80331", "Marienplatz", "8"), [])).toBe("80331");
    expect(plzAusTreffern("strasse", t("80331"), [t("80331"), t("80331")])).toBe("80331");
    expect(plzAusTreffern("strasse", t("80331"), [t("80331"), t("80333")])).toBeNull();
    // ein Treffer ohne PLZ: nicht eindeutig
    expect(plzAusTreffern("strasse", t("80331"), [t("80331"), t(null)])).toBeNull();
    expect(plzAusTreffern("ort", t("80331"), [])).toBeNull();
    expect(plzAusTreffern("haus", t("8033"), [])).toBeNull();
    // im Ablauf: Hausnummer nicht gefunden, die Straße hat eine PLZ
    const { d } = aufbau((u) => (u.includes("photon") ? photon({ housenumber: "50", street: "Marienplatz" }) : antworten(u)));
    const { r } = await ergebnis({ ...ANFRAGE, plz: null }, d);
    expect([r.genauigkeit, r.plz]).toEqual(["strasse", "80331"]);
  });

  it("Zwischenspeicher: ein alter Eintrag ohne PLZ-Feld wird neu gesucht, wenn am Projekt keine PLZ steht", async () => {
    const ohne = { ...ANFRAGE, plz: null };
    const { d, cache, hol } = aufbau();
    await ergebnis(ohne, d);
    const key = adressSchluessel(ohne);
    const { plz: _plz, ...alt } = cache.get(key)!.wert as Record<string, unknown>;
    cache.set(key, { ...cache.get(key)!, wert: alt });
    hol.mockClear();
    expect((await ergebnis(ohne, d)).r.plz).toBe("80331");
    expect(hol.mock.calls.some((c) => c[0].includes("photon"))).toBe(true);
    // danach aus dem Zwischenspeicher
    hol.mockClear();
    expect((await ergebnis(ohne, d)).r.plz).toBe("80331");
    expect(hol.mock.calls.some((c) => c[0].includes("photon"))).toBe(false);
  });

  it("Gemeinde nicht im Verzeichnis: Zonen und Radon nicht ermittelbar, Karten trotzdem", async () => {
    const { d } = aufbau((u) => (u.includes("photon") ? photon({ housenumber: "8", street: "Marienplatz", city: "Gibtsnichthausen" }) : antworten(u)));
    const { von } = await ergebnis({ ...ANFRAGE, ort: "Gibtsnichthausen" }, d);
    expect(von("schneelast")).toMatchObject({ status: "nicht_ermittelbar", grund: expect.stringContaining("Gemeindeverzeichnis") });
    expect(von("radon").status).toBe("nicht_ermittelbar");
    expect(von("wasserschutz").status).toBe("ermittelt");
  });

  it("nur der Ort gefunden: Zonen ja, Abfragen am Punkt nein", async () => {
    const { d, hol } = aufbau();
    const { r, von } = await ergebnis({ ...ANFRAGE, strasse: null }, d);
    expect(r.genauigkeit).toBe("ort");
    expect(von("schneelast").status).toBe("ermittelt");
    expect(von("wasserschutz")).toMatchObject({ status: "nicht_ermittelbar" });
    expect(von("wasserschutz").grund).toMatch(/keine Straße/);
    expect(hol.mock.calls.some((c) => c[0].includes("wasser/wsg"))).toBe(false);
  });

  const STRASSE = photon({ housenumber: "50", street: "Marienplatz" });
  const umkreis = (u: string) => u.includes("WIDTH=3&");
  const WSG_ZONE = (zone: string) => `<FeatureInfoResponse xmlns="x"><FIELDS Gebietsname="Musterried" ZONE="${zone}"></FIELDS></FeatureInfoResponse>`;

  it("nur auf die Straße genau: Kartenwerte sind nicht vorausgewählt, wenn die Umgebung etwas anderes zeigt; Zonen schon", async () => {
    // am Punkt kein Gebiet, in der Umgebung schon; Hochwasser: Fläche in der Umgebung
    const { d } = aufbau((u) => (u.includes("photon") ? STRASSE : umkreis(u) ? WSG : u.includes("wasser/wsg") ? LEER : antworten(u)));
    const { r, von } = await ergebnis(ANFRAGE, d);
    expect(r.genauigkeit).toBe("strasse");
    expect(von("wasserschutz")).toMatchObject({ status: "ermittelt", wert: "keine", vorgewaehlt: false });
    expect(von("wasserschutz").hinweis).toMatch(/nur auf die Straße genau/);
    expect(von("wasserschutz").hinweis).not.toMatch(/Umgebung/);
    expect(von("hochwasser").vorgewaehlt).toBe(false);
    expect(von("hoehe").vorgewaehlt).toBe(false);
    expect(von("laerm").vorgewaehlt).toBe(false);
    expect(von("schneelast").vorgewaehlt).toBe(true);
  });

  it("nur auf die Straße genau, aber in der Umgebung überall derselbe Wert: Wasserschutz und Hochwasser sind vorausgewählt", async () => {
    const { d, hol, cache } = aufbau((u) => (u.includes("photon") ? STRASSE : u.includes("wasser/wsg") ? LEER : antworten(u)));
    const { von } = await ergebnis(ANFRAGE, d);
    expect(von("wasserschutz")).toMatchObject({ wert: "keine", vorgewaehlt: true });
    expect(von("wasserschutz").hinweis).toMatch(/nur auf die Straße genau\. In der Umgebung \(rund 150 m\) gilt überall derselbe Wert/);
    expect(von("hochwasser")).toMatchObject({ wert: "nein", vorgewaehlt: true });
    // Höhe und Lärm hängen am genauen Punkt
    expect(von("hoehe").vorgewaehlt).toBe(false);
    expect(von("laerm").vorgewaehlt).toBe(false);
    expect(hol.mock.calls.filter(([u]) => umkreis(u)).length).toBe(2);
    // aus dem Cache bleibt es dabei
    const n = hol.mock.calls.length;
    expect((await ergebnis(ANFRAGE, d)).von("wasserschutz").vorgewaehlt).toBe(true);
    expect(hol.mock.calls.length).toBe(n);
    expect([...cache.values()].find((x) => x.thema === "wasserschutz")!.wert).toMatchObject({ umkreisGleich: true });
  });

  it("Cache-Eintrag von vor der Umkreisprüfung: auf Straßenebene wird neu abgefragt (zählt zum Limit), auf das Haus genau nicht", async () => {
    const { d, cache, hol, limit } = aufbau((u) => (u.includes("photon") ? STRASSE : u.includes("wasser/wsg") ? LEER : antworten(u)));
    await ergebnis(ANFRAGE, d);
    for (const x of cache.values()) if (x.thema === "wasserschutz" || x.thema === "hochwasser") delete (x.wert as { umkreisGleich?: boolean }).umkreisGleich;
    const n = hol.mock.calls.length;
    const { von } = await ergebnis(ANFRAGE, d);
    expect(von("wasserschutz")).toMatchObject({ wert: "keine", vorgewaehlt: true });
    expect(hol.mock.calls.slice(n).filter(([u]) => umkreis(u)).length).toBe(2);
    expect(limit).toHaveBeenCalledTimes(2);
    // geprüft und verschieden ("nein") ist ein gültiger Eintrag: keine neue Abfrage
    for (const x of cache.values()) if (x.thema === "wasserschutz" || x.thema === "hochwasser") (x.wert as { umkreisGleich?: boolean }).umkreisGleich = false;
    const m = hol.mock.calls.length;
    expect((await ergebnis(ANFRAGE, d)).von("wasserschutz").vorgewaehlt).toBe(false);
    expect(hol.mock.calls.length).toBe(m);
  });

  it("Umkreis beim Wasserschutz: dieselbe Zone ringsum zählt, eine zweite Zone in der Nähe nicht; im HQ100-Gebiet wird nie vorausgewählt", async () => {
    const gleich = aufbau((u) => (u.includes("photon") ? STRASSE : u.includes("wasser/wsg") ? WSG_ZONE("Zone III und IIIA") : umkreis(u) ? LEER : antworten(u)));
    expect((await ergebnis(ANFRAGE, gleich.d)).von("wasserschutz")).toMatchObject({ wert: "3", vorgewaehlt: true });
    const grenze = aufbau((u) =>
      u.includes("photon") ? STRASSE : u.includes("wasser/wsg") ? (umkreis(u) ? WSG_ZONE("Zone III und IIIA").replace("</FIELDS>", `</FIELDS><FIELDS Gebietsname="Musterried" ZONE="Zone II"></FIELDS>`) : WSG_ZONE("Zone III und IIIA")) : antworten(u),
    );
    expect((await ergebnis(ANFRAGE, grenze.d)).von("wasserschutz")).toMatchObject({ wert: "3", vorgewaehlt: false });
    const hq = aufbau((u) => (u.includes("photon") ? STRASSE : u.includes("ueberschwemmungsgebiete") ? `<FeatureInfoResponse xmlns="x"><FIELDS GEWAESSER="Musterbach"></FIELDS></FeatureInfoResponse>` : antworten(u)));
    expect((await ergebnis(ANFRAGE, hq.d)).von("hochwasser")).toMatchObject({ wert: "ja", vorgewaehlt: false });
  });

  it("Umkreisabfrage fällt aus: der Wert am Punkt bleibt, nur nicht vorausgewählt; auf das Haus genau gibt es keine Umkreisabfrage", async () => {
    const { d } = aufbau((u) => {
      if (u.includes("photon")) return STRASSE;
      if (umkreis(u)) throw new Error("HTTP 500");
      return u.includes("wasser/wsg") ? LEER : antworten(u);
    });
    expect((await ergebnis(ANFRAGE, d)).von("wasserschutz")).toMatchObject({ status: "ermittelt", wert: "keine", vorgewaehlt: false });
    const haus = aufbau();
    await ergebnis(ANFRAGE, haus.d);
    expect(haus.hol.mock.calls.some(([u]) => umkreis(u))).toBe(false);
  });

  const DORNSTADT: Anfrage = { land: "BW", strasse: "Rathausgasse 1", plz: "89160", ort: "Dornstadt", gemarkung: null };
  const bw = (laerm: string, gfz: (u: string) => string = () => gfzOrt("Dornstadt", "89160", "Baden-Württemberg", "0", 48.47, 9.94)) => (u: string) =>
    u.includes("photon") ? photon({ housenumber: "1", street: "Rathausgasse", city: "Dornstadt", postcode: "89160", state: "Baden-Württemberg" }, 48.463, 9.961) : u.includes("Umgebungslaermkartierung") ? laerm : u.includes("gfz-potsdam") ? gfz(u) : antworten(u);
  const OHNE_LAERM = '{"features":[]}';

  it("BW: Erdbebenzone aus der Ortsabfrage des GFZ, Lärm aus der LUBW-Karte", async () => {
    const { d, cache, hol } = aufbau(bw(JSON.stringify({ features: [{ attributes: { ART: "Lden", DB_LOW: 60, DB_HIGH: 65 } }] })));
    const { r, von } = await ergebnis(DORNSTADT, d);
    expect(von("schneelast").wert).toBe("1a");
    expect(von("erdbeben")).toMatchObject({ status: "ermittelt", wert: "0", anzeige: "Zone 0", vorgewaehlt: true });
    expect(von("erdbeben").quelle).toMatch(/GFZ/);
    expect(von("erdbeben").hinweis).toMatch(/Ortsmitte von Dornstadt \(PLZ 89160\), Untergrundklasse R\. Informativ/);
    expect(von("laerm")).toMatchObject({ status: "ermittelt", anzeige: "Straße: LDEN 60 bis 65 dB(A)", vorgewaehlt: true });
    expect(von("laerm").quelle).toMatch(/LUBW/);
    expect(von("laerm").hinweis).toMatch(/DIN 4109/);
    expect([...cache.values()].some((x) => x.thema === "erdbeben")).toBe(true);
    expect([...cache.values()].some((x) => x.thema === "laerm")).toBe(true);
    expect(r.verwaltung).toMatchObject({ name: expect.stringContaining("Dornstadt"), anschrift: expect.stringContaining("89160") });
    // an das GFZ geht nur der Ortsname, keine Straße
    const gfz = hol.mock.calls.map(([u]) => u).filter((u) => u.includes("gfz-potsdam"));
    expect(gfz).toEqual([gfzUrl("Dornstadt")]);
    expect(gfz[0]).not.toMatch(/Rathausgasse/);
  });

  it("BW Erdbeben: aus gleichnamigen Orten zählt der in Baden-Württemberg nahe am Standort, abgefragt mit PLZ", async () => {
    const liste = gfzListe([
      ["Dornstadt", "Bayern", "86732", 48.96, 10.6],
      ["Dornstadt", "Baden-Württemberg", "89160", 48.47, 9.94],
      ["Dornstadt-Tomerdingen", "Baden-Württemberg", "89160", 48.48, 9.91],
    ]);
    const { d, hol } = aufbau(bw(OHNE_LAERM, (u) => (u.includes("ExactMatch=1") ? gfzOrt("Dornstadt", "89160", "Baden-Württemberg", "Keine", 48.47, 9.94) : liste)));
    const { von } = await ergebnis(DORNSTADT, d);
    expect(von("erdbeben")).toMatchObject({ status: "ermittelt", wert: "keine", anzeige: "Keine Erdbebenzone" });
    expect(hol.mock.calls.map(([u]) => u).filter((u) => u.includes("gfz-potsdam"))).toEqual([gfzUrl("Dornstadt"), gfzUrl("Dornstadt", "89160")]);
  });

  it("BW Erdbeben: Gemarkung und Ort werden vor der Gemeinde gesucht (nächste Ortsmitte)", async () => {
    const { d, hol } = aufbau(bw(OHNE_LAERM, (u) => (u.includes("Tomerdingen") ? gfzOrt("Tomerdingen", "89160", "Baden-Württemberg", "1", 48.48, 9.91) : gfzOrt("Dornstadt", "89160", "Baden-Württemberg", "0", 48.47, 9.94))));
    const { von } = await ergebnis({ ...DORNSTADT, gemarkung: "Tomerdingen" }, d);
    expect(von("erdbeben")).toMatchObject({ wert: "1" });
    expect(von("erdbeben").hinweis).toMatch(/Ortsmitte von Tomerdingen/);
    expect(hol.mock.calls.map(([u]) => u).filter((u) => u.includes("gfz-potsdam"))).toEqual([gfzUrl("Tomerdingen")]);
  });

  it("BW Erdbeben: Ort in einem anderen Land oder zu weit weg zählt nicht; unbekannt ist kein Fehler und wird nicht gespeichert", async () => {
    const fern = aufbau(bw(OHNE_LAERM, () => gfzOrt("Dornstadt", "86732", "Bayern", "0", 48.96, 10.6)));
    expect((await ergebnis(DORNSTADT, fern.d)).von("erdbeben")).toMatchObject({ status: "nicht_ermittelbar", wert: null, viewer: expect.stringContaining("gfz.de") });
    const weit = aufbau(bw(OHNE_LAERM, () => gfzOrt("Dornstadt", "79000", "Baden-Württemberg", "3", 47.6, 7.7)));
    expect((await ergebnis(DORNSTADT, weit.d)).von("erdbeben").status).toBe("nicht_ermittelbar");
    const { d, cache } = aufbau(bw(OHNE_LAERM, () => GFZ_LEER));
    const e = (await ergebnis(DORNSTADT, d)).von("erdbeben");
    expect(e.status).toBe("nicht_ermittelbar");
    expect(e.grund).toMatch(/„Dornstadt“/);
    expect([...cache.values()].some((x) => x.thema === "erdbeben")).toBe(false);
  });

  it("BW Erdbeben: lange Trefferlisten werden höchstens ein paar Seiten weit gelesen", async () => {
    const fremd = gfzListe([["Dornstadt", "Bayern", "86732", 48.96, 10.6]], 20);
    const { d, hol } = aufbau(bw(OHNE_LAERM, () => fremd));
    expect((await ergebnis(DORNSTADT, d)).von("erdbeben").status).toBe("nicht_ermittelbar");
    const gfz = hol.mock.calls.map(([u]) => u).filter((u) => u.includes("gfz-potsdam"));
    expect(gfz).toHaveLength(GFZ_MAX_SEITEN);
    expect(gfz[1]).toBe(gfzUrl("Dornstadt", undefined, 20));
  });

  it("BW Erdbeben: unlesbare Antwort oder Ausfall ist ein Fehler beim Thema, die übrigen Themen bleiben", async () => {
    for (const gfz of [() => "<html>Wartung</html>", () => { throw new Error("HTTP 503"); }]) {
      const { d, cache } = aufbau(bw(OHNE_LAERM, gfz));
      const { von } = await ergebnis(DORNSTADT, d);
      expect(von("erdbeben")).toMatchObject({ status: "fehler", wert: null, vorgewaehlt: false });
      expect(von("schneelast").status).toBe("ermittelt");
      expect([...cache.values()].some((x) => x.thema === "erdbeben")).toBe(false);
    }
  });

  it("BW Erdbeben: zweite Analyse fragt das GFZ nicht erneut", async () => {
    const { d, hol } = aufbau(bw(OHNE_LAERM));
    await ergebnis(DORNSTADT, d);
    const n = hol.mock.calls.length;
    expect((await ergebnis(DORNSTADT, d)).von("erdbeben").wert).toBe("0");
    expect(hol.mock.calls.length).toBe(n);
  });

  it("BW: Lärm ohne Fläche, höchste Stufe und Fehler des Dienstes", async () => {
    expect((await ergebnis(DORNSTADT, aufbau(bw('{"features":[]}')).d)).von("laerm").anzeige).toBe("Kein kartierter Straßenlärm am Standort");
    expect((await ergebnis(DORNSTADT, aufbau(bw(JSON.stringify({ features: [{ attributes: { ART: "Lden", DB_LOW: 75, DB_HIGH: 99 } }] }))).d)).von("laerm").anzeige).toBe("Straße: LDEN über 75 dB(A)");
    const { d, cache } = aufbau(bw("<html>Fehler</html>"));
    expect((await ergebnis(DORNSTADT, d)).von("laerm")).toMatchObject({ status: "fehler", viewer: expect.stringContaining("udo.lubw") });
    expect([...cache.values()].some((x) => x.thema === "laerm")).toBe(false);
  });

  it("an die Dienste gehen nur Adresse und Koordinaten", async () => {
    const { d, hol } = aufbau();
    await ergebnis(ANFRAGE, d);
    for (const [u] of hol.mock.calls) expect(u).not.toMatch(/projectId|bauherr/i);
    const adresse = hol.mock.calls.filter(([u]) => u.includes("Marienplatz")).map(([u]) => u);
    expect(adresse.length).toBeGreaterThan(0);
    expect(adresse.every((u) => u.includes("photon"))).toBe(true);
  });

  it("Schreibweise der Adresse ergibt denselben Cache-Schlüssel", () => {
    expect(adressSchluessel({ ...ANFRAGE, strasse: "Marienplatz  8" })).toBe(adressSchluessel({ ...ANFRAGE, strasse: "marienplatz 8" }));
  });

  it("Tagesbeginn für das Limit", () => {
    expect(tagesbeginn(new Date("2026-11-01T23:59:00Z"))).toBe("2026-11-01T00:00:00.000Z");
  });
});

// ---------------------------------------------------------------------------
// Auswahl "Alle übernehmen" und Kreuze im PDF
// ---------------------------------------------------------------------------

const e = (thema: Ergebnis["thema"], x: Partial<Ergebnis> = {}): Ergebnis => ({ thema, status: "ermittelt", wert: "2", anzeige: "Zone 2", quelle: "Q", abgerufenAm: "2026-11-01T10:00:00Z", grund: null, hinweis: null, viewer: null, vorgewaehlt: true, ...x });

describe("Alle übernehmen", () => {
  const liste = [
    e("schneelast"),
    e("wasserschutz", { wert: "gebiet", anzeige: "Wasserschutzgebiet Musterried" }),
    e("laerm", { wert: "Straße", anzeige: "Straße", vorgewaehlt: false }),
    e("strom", { status: "nicht_ermittelbar", wert: null, anzeige: null, quelle: null, abgerufenAm: null, grund: "G", vorgewaehlt: false }),
  ];

  it("Ausgangszustand: Sicheres angehakt, Unsicheres und Fehlendes nicht", () => {
    expect(zeilenAus(liste).map((z) => [z.thema, z.gewaehlt])).toEqual([["schneelast", true], ["wasserschutz", true], ["laerm", false], ["strom", false]]);
  });

  it("übernimmt nur Angehaktes, mit Wert, Quelle und Datum", () => {
    const u = uebernahme(liste, zeilenAus(liste));
    expect(Object.keys(u)).toEqual(["schneelast", "wasserschutz"]);
    expect(u.schneelast).toEqual({ wert: "2", anzeige: "Zone 2", quelle: "Q", abgerufenAm: "2026-11-01T10:00:00Z", geaendert: false });
  });

  it("abgewählte Werte bleiben draußen", () => {
    const z = zeilenAus(liste).map((x) => (x.thema === "schneelast" ? { ...x, gewaehlt: false } : x));
    expect(Object.keys(uebernahme(liste, z))).toEqual(["wasserschutz"]);
  });

  it("geänderte Werte werden gemerkt und im Klartext gezeigt", () => {
    const z = zeilenAus(liste).map((x) => (x.thema === "wasserschutz" ? { ...x, wert: "3" } : x));
    expect(uebernahme(liste, z).wasserschutz).toMatchObject({ wert: "3", anzeige: "Wasserschutzgebiet, Zone III", geaendert: true });
  });

  it("nicht Ermitteltes bekommt auch angehakt keinen Wert", () => {
    const z = zeilenAus(liste).map((x) => (x.thema === "strom" ? { ...x, gewaehlt: true, wert: "Stadtwerke" } : x));
    expect(uebernahme(liste, z).strom).toBeUndefined();
  });

  it("leerer Wert wird nicht übernommen, Bisheriges bleibt erhalten", () => {
    const bisher = { radon: { wert: "nein", anzeige: "Kein Radonvorsorgegebiet", quelle: "Q", abgerufenAm: null, geaendert: false } };
    const z = zeilenAus(liste).map((x) => (x.thema === "schneelast" ? { ...x, wert: "  " } : x));
    const u = uebernahme(liste, z, bisher);
    expect(u.schneelast).toBeUndefined();
    expect(u.radon).toEqual(bisher.radon);
  });
});

describe("Kreuze im PDF", () => {
  const w = (wert: string, anzeige = wert) => ({ wert, anzeige, quelle: null, abgerufenAm: null, geaendert: false });

  it("ohne übernommene Werte wird nichts angekreuzt (Vorschläge landen nie im PDF)", () => {
    expect(ankreuzWerte("schwabenhaus", undefined)).toEqual({ kreuze: [], offen: [] });
    expect(ankreuzWerte("living-haus", {})).toEqual({ kreuze: [], offen: [] });
  });

  it("Living Haus und Bien-Zenker: Kontrollkästchen", () => {
    const { kreuze } = ankreuzWerte("living-haus", { schneelast: w("1a"), erdbeben: w("keine"), wasserschutz: w("3") });
    expect(kreuze.map((k) => k.feld)).toEqual(["Kontrollkästchen 2.04", "Kontrollkästchen 2.11", "Kontrollkästchen 2.19"]);
    expect(ankreuzWerte("bien-zenker", { schneelast: w("2") }).kreuze).toEqual([{ feld: "Kontrollkästchen 2.05" }]);
    expect(ankreuzWerte("living-haus", { kueste: w("ueber30") }).kreuze).toEqual([{ feld: "Kontrollkästchen 2.28" }]);
    expect(ankreuzWerte("bien-zenker", { kueste: w("unter30") }).kreuze).toEqual([{ feld: "Kontrollkästchen 2.27" }]);
    expect(ankreuzWerte("living-haus", { wasserhaerte: w("sehr_hart") }).kreuze).toEqual([{ feld: "Kontrollkästchen 8.04" }]);
    expect(ankreuzWerte("bien-zenker", { wasserhaerte: w("weich") }).kreuze).toEqual([{ feld: "Kontrollkästchen 8.01" }]);
    // Schwabenhaus kennt nur „hart“: sehr hart kreuzt dasselbe an
    expect(ankreuzWerte("schwabenhaus", { wasserhaerte: w("sehr_hart") }).kreuze).toEqual([{ feld: "Trinkwasserbereich", widget: 2 }]);
    expect(ankreuzWerte("schwabenhaus", { wasserhaerte: w("mittel") }).kreuze).toEqual([{ feld: "Trinkwasserbereich", widget: 1 }]);
    // Schwabenhaus fragt die Küstenentfernung nicht ab: kein Kreuz, nichts zu vermerken
    expect(ankreuzWerte("schwabenhaus", { kueste: w("ueber30", "Radius über 30 km") })).toEqual({ kreuze: [], offen: [] });
  });

  it("Schwabenhaus: Radio-Gruppen und Radon", () => {
    const { kreuze } = ankreuzWerte("schwabenhaus", { schneelast: w("3"), erdbeben: w("0"), radon: w("nein"), wasserschutz: w("gebiet") });
    expect(kreuze).toEqual([
      { feld: "SLZ", widget: 14 },
      { feld: "Erdbebenzone", widget: 8 },
      { feld: "Radon", widget: 5 },
      { feld: "Wasserschutz", widget: 2 },
    ]);
  });

  it("was keine Entsprechung hat, wird nicht angekreuzt, sondern gemeldet", () => {
    expect(ankreuzWerte("living-haus", { schneelast: w("3a", "Zone 3a") })).toEqual({ kreuze: [], offen: ["Zone 3a"] });
    expect(ankreuzWerte("schwabenhaus", { erdbeben: w("keine", "Keine Erdbebenzone") })).toEqual({ kreuze: [], offen: ["Keine Erdbebenzone"] });
    // Zone offen: FB-22 fragt die Zone ab und bekommt kein geratenes Kreuz
    expect(ankreuzWerte("living-haus", { wasserschutz: w("gebiet", "Wasserschutzgebiet Musterried") })).toEqual({ kreuze: [], offen: ["Wasserschutzgebiet Musterried"] });
  });

  it("Schwabenhaus: kein Wasserschutzgebiet heißt leerer Kreis, nichts zu vermerken", () => {
    expect(ankreuzWerte("schwabenhaus", { wasserschutz: w("keine") })).toEqual({ kreuze: [], offen: [] });
  });

  it("Lärm, Hochwasser und Höhe kreuzen nie etwas an", () => {
    const { kreuze, offen } = ankreuzWerte("living-haus", { laerm: w("Straße LDEN 70 dB(A)"), hochwasser: w("ja"), hoehe: w("480 m") });
    expect(kreuze).toEqual([]);
    expect(offen).toEqual([]);
  });
});

// Das Feld-Inventar (docs/planungsprotokoll) stammt aus den echten Vorlagen: so prüft das auch die CI, wo die PDFs fehlen
describe("Kreuze passen zum Feld-Inventar der Vorlagen", () => {
  type Widget = { name: string; widget: number; seite: number; x: number; y: number; breite: number; hoehe: number; beschriftung: string | null; exportwert: string | null };
  // Die Härte-Felder heißen im Inventar alle „Härtebereich“; welche Zeile welcher Bereich ist, steht im Text der Vorlagen
  // (von oben nach unten: weich, mittel, hart, bei FB-22 dazu sehr hart), bei Schwabenhaus zusätzlich im Exportwert.
  const HAERTE_REIHE = ["weich", "mittel", "hart", "sehr_hart"];
  const inventar = (v: string): Widget[] => JSON.parse(readFileSync(`docs/planungsprotokoll/${v}.json`, "utf8")).felder;
  const gleicheBeschriftung: Record<string, string> = { gebiet: "Wasserschutzgebiet, Auflagen:", "1": "1", ja: "ja", nein: "nein" };

  const NEUE_ANGABEN = ["laermpegel", "bplan", "haustyp", "gebaeudeklasse"];
  const liste = (z: Ankreuz | Ankreuz[]) => (Array.isArray(z) ? z : [z]);

  it("Schwabenhaus: Haustyp und Gebäudeklasse treffen ihre Beschriftung auf Seite 5; Lärmpegel und B-Plan haben kein Ziel", () => {
    const felder = inventar("schwabenhaus");
    const text = (thema: string, wert: string) => {
      const ziel = liste(ANKREUZ.schwabenhaus[thema][wert])[0];
      const w = felder.find((f) => f.name === ziel.feld && f.widget === ziel.widget! + 1)!;
      expect(w.seite, `${thema}/${wert}`).toBe(5);
      return w.beschriftung;
    };
    expect(text("haustyp", "efh")).toBe("Einfamilienhaus");
    expect(text("haustyp", "zfh")).toMatch(/^Zweifamilienhaus \(auch Einfamilienhaus mit Einlieg/);
    expect(text("haustyp", "efh_einlieger")).toBe(text("haustyp", "zfh"));
    expect(text("haustyp", "mfh")).toMatch(/^Mehr als 2 Nutzungseinheiten/);
    expect(["1", "2", "3"].map((k) => text("gebaeudeklasse", k))).toEqual(["1", "2", "3"]);
    expect(ANKREUZ.schwabenhaus.laermpegel).toBeUndefined();
    expect(ANKREUZ.schwabenhaus.bplan).toBeUndefined();
  });

  for (const v of ["living-haus", "bien-zenker"] as const) {
    it(`${v}: B-Plan, Lärmpegelbereich, Haustyp und Gebäudeklasse treffen ihre Kästchen`, () => {
      const felder = inventar(v) as (Widget & { gruppe: string })[];
      const feld = (name: string) => felder.find((f) => f.name === name)!;
      const namen = (thema: string, wert: string) => liste(ANKREUZ[v][thema][wert]).map((z) => z.feld);
      // Die Zeile heißt im Inventar je nach Vorlage „B-Plan vorhanden?“ oder nur „B“ (Positions-Heuristik)
      const [ja, nein] = [feld(namen("bplan", "ja")[0]), feld(namen("bplan", "nein")[0])];
      expect([ja.beschriftung, nein.beschriftung]).toEqual(["Ja", "Nein"]);
      expect(ja.gruppe).toMatch(/^S\. 2, Zeile „B/);
      expect(nein.gruppe).toBe(ja.gruppe);
      expect(Math.abs(ja.y - nein.y)).toBeLessThan(3);
      const stufen = ["I (S =< 55 dB)", "II (S =< 60 dB)", "III (S =< 65 dB)", "IV (S =< 70 dB)", "V (S =< 75 dB)"];
      stufen.forEach((stufe, i) => {
        const [infolge, verkehr, bereich] = namen("laermpegel", String(i + 1)).map(feld);
        expect(infolge.beschriftung).toBe("Schallschutzanforderungen infolge");
        expect(verkehr.beschriftung).toMatch(/^Anforderungen infolge Straßen/);
        // Im Bien-Zenker-Inventar ist die Beschriftung abgeschnitten („II (“): der Anfang bis zur Klammer genügt
        expect((bereich.beschriftung ?? "").startsWith(`${stufe.split("(")[0]}(`), stufe).toBe(true);
        // die untere der beiden Reihen (unter „Anforderungen infolge …lärm“), nicht die der B-Plan-Auflage
        expect(bereich.y).toBeLessThan(verkehr.y);
        expect(bereich.seite).toBe(3);
      });
      expect(namen("haustyp", "efh").map((n) => feld(n).beschriftung)).toEqual(["Einfamilienhaus"]);
      expect(namen("haustyp", "efh_einlieger").map((n) => (feld(n).beschriftung ?? "").slice(0, 26))).toEqual(["Einfamilienhaus", "Weitere Wohneinheit im EFH"]);
      expect(feld(namen("haustyp", "zfh")[0]).beschriftung).toMatch(/^Zweifamilienhaus/);
      expect(feld(namen("haustyp", "mfh")[0]).beschriftung).toMatch(/^Wohnhaus mit mehr als 2 Wohneinheiten/);
      expect(["1", "2", "3"].map((k) => [feld(namen("gebaeudeklasse", k)[0]).beschriftung, feld(namen("gebaeudeklasse", k)[0]).gruppe])).toEqual(["1", "2", "3"].map((k) => [k, "S. 5, Zeile „Gebäudeklasse:“"]));
    });
  }

  it("Lärmpegelbereich aus der Lärmkartierung: Grenzen wie im Formular, höchster LDEN zählt, ohne Pegel nichts", () => {
    expect(LAERMPEGEL_GRENZEN_DB).toEqual([55, 60, 65, 70, 75]);
    expect(ldenAus("Straße LDEN 55 bis 60 dB(A)")).toBe(60);
    expect(ldenAus("Straße LDEN 58 dB(A), LNight 49 dB(A); Schiene LDEN 61 dB(A), LNight 70 dB(A)")).toBe(61);
    expect(ldenAus("Straße LDEN über 75 dB(A)")).toBe(Infinity);
    expect(ldenAus("Kein kartierter Pegel")).toBeNull();
    expect(ldenAus("Straße LNight 49 dB(A)")).toBeNull();
    expect([50, 55, 55.4, 56, 60, 61, 65, 66, 70, 71, 75].map((db) => laermpegelAus(`Straße LDEN ${String(db).replace(".", ",")} dB(A)`))).toEqual(["1", "1", "2", "2", "2", "3", "3", "4", "4", "5", "5"]);
    // über 75 dB hat das Formular kein Kästchen; kein kartierter Pegel: nichts ankreuzen (Besprechung 28.11.2026)
    expect(laermpegelAus("Straße LDEN 76 dB(A)")).toBeNull();
    expect(laermpegelAus("Straße LDEN über 75 dB(A)")).toBeNull();
    expect(laermpegelAus("Kein kartierter Pegel")).toBeNull();
    expect(laermpegelAus(null)).toBeNull();
  });

  it("Übernahme: Lärmpegelbereich wird aus der Lärmkartierung abgeleitet, auch wenn die Lärm-Zeile nicht angehakt ist; ein gewählter bleibt", () => {
    const e = (thema: Ergebnis["thema"], wert: string): Ergebnis => ({ thema, status: "ermittelt", wert, anzeige: wert, quelle: "Q", abgerufenAm: "2026-12-02", hinweis: null, vorgewaehlt: false }) as Ergebnis;
    const neu = uebernahme([e("laerm", "Straße LDEN 60 bis 65 dB(A)")], [{ thema: "laerm", gewaehlt: false, wert: "Straße LDEN 60 bis 65 dB(A)" }]);
    expect(Object.keys(neu)).toEqual(["laermpegel"]);
    expect(neu.laermpegel).toMatchObject({ wert: "3", quelle: "Q", geaendert: false });
    expect(neu.laermpegel?.anzeige).toBe("III (bis 65 dB), aus der Lärmkartierung: Straße LDEN 60 bis 65 dB(A)");
    const bleibt = uebernahme([e("laerm", "Straße LDEN 60 bis 65 dB(A)")], [], { laermpegel: { ...neu.laermpegel, wert: "1" } });
    expect(bleibt.laermpegel?.wert).toBe("1");
    expect(uebernahme([e("laerm", "Kein kartierter Pegel")], [])).toEqual({});
  });

  it("Kreuze: Lärmpegelbereich setzt drei Kästchen, Einfamilienhaus mit weiterer Wohneinheit zwei; Gebäudeklasse aus dem Haustyp", () => {
    const w = (wert: string) => ({ wert, anzeige: wert, quelle: null, abgerufenAm: null, geaendert: true });
    const { kreuze, offen } = ankreuzWerte("living-haus", { laermpegel: w("2"), haustyp: w("efh_einlieger"), gebaeudeklasse: w("1"), bplan: w("ja") });
    expect(kreuze.map((x) => x.feld).sort()).toEqual(["2.29", "3.02", "3.09", "3.11", "5.01", "5.02", "5.05"].map((n) => `Kontrollkästchen ${n}`));
    expect(offen).toEqual([]);
    expect(["efh", "efh_einlieger", "zfh", "mfh", "", null].map(gebaeudeklasseAus)).toEqual(["1", "1", "1", "3", null, null]);
    expect(angabeWert("haustyp", "zfh")).toEqual({ wert: "zfh", anzeige: "Zweifamilienhaus", quelle: null, abgerufenAm: null, geaendert: true });
  });

  it("Schwabenhaus: jede Auswahl trifft ihre Beschriftung und liegt zuoberst (kein leeres Kästchen darüber)", () => {
    const felder = inventar("schwabenhaus");
    for (const [thema, ziele] of Object.entries(ANKREUZ.schwabenhaus)) {
      if (NEUE_ANGABEN.includes(thema)) continue; // eigener Test oben
      for (const [wert, z] of Object.entries(ziele)) {
        const ziel = z as Ankreuz;
        // Das Inventar ist nach Lage sortiert; "widget" ist die Position in der Datei, ab 1
        const widgets = felder.filter((f) => f.name === ziel.feld);
        const w = widgets.find((x) => x.widget === ziel.widget! + 1)!;
        expect(w, `${thema}/${wert}`).toBeDefined();
        if (thema === "wasserhaerte") {
          expect(w.exportwert, wert).toBe(`TWB${wert === "sehr_hart" ? "hart" : wert}`);
          expect(w.seite).toBe(9);
          continue;
        }
        const erwartet = thema === "wasserschutz" ? "Wasserschutzgebiet, Auflagen:" : (gleicheBeschriftung[wert] ?? wert);
        expect(w.beschriftung, `${thema}/${wert}`).toBe(erwartet);
        // Später gezeichnete Widgets derselben Gruppe an derselben Stelle würden das Kreuz überdecken
        const darueber = widgets.filter((x) => x.widget > w.widget && x.seite === w.seite && Math.abs(x.x - w.x) < 3 && Math.abs(x.y - w.y) < 3);
        expect(darueber, `${thema}/${wert}`).toEqual([]);
      }
    }
  });

  for (const v of ["living-haus", "bien-zenker"] as const) {
    it(`${v}: jedes Kästchen trifft seine Beschriftung und Zeile`, () => {
      const felder = inventar(v);
      const zeile: Record<string, string> = { schneelast: "Schneelastzone", erdbeben: "Erdbebenzone", wasserschutz: "Wasserschutzzone", kueste: "Entfernung zu Nord" };
      const beschriftung: Record<string, string> = { unter30: "Radius < 30km", ueber30: "Radius > 30km" };
      for (const [thema, ziele] of Object.entries(ANKREUZ[v])) {
        if (NEUE_ANGABEN.includes(thema)) continue; // eigener Test oben
        for (const [wert, z] of Object.entries(ziele)) {
          const ziel = z as Ankreuz;
          const w = felder.find((f) => f.name === ziel.feld) as Widget & { gruppe: string; abschnitt: string };
          if (thema === "wasserhaerte") {
            const reihe = felder.filter((f) => /^Kontrollkästchen 8\.0[1-4]$/.test(f.name)).sort((a, b) => b.y - a.y);
            expect(reihe.map((f) => f.beschriftung)).toEqual(["Härtebereich", "Härtebereich", "Härtebereich", "Härtebereich"]);
            expect(reihe[HAERTE_REIHE.indexOf(wert)].name, wert).toBe(ziel.feld);
            expect(w.abschnitt).toContain("Wasserhärtebereich");
            continue;
          }
          if (thema === "radon") {
            // Die Radon-Zeile hat im Inventar keine Zeilenbeschriftung: Ja und Nein stehen untereinander, auf Seite 2 zwischen
            // der Wasserschutzzone und „Retentionsflächen“ (2.25, 2.26), über der Zeile zur Küste
            const y = (name: string) => felder.find((f) => f.name === `Kontrollkästchen ${name}`)!.y;
            expect([w.beschriftung, w.seite], wert).toEqual([wert === "ja" ? "Ja" : "Nein", 2]);
            expect(ziel.feld).toBe(wert === "ja" ? "Kontrollkästchen 2.23" : "Kontrollkästchen 2.24");
            expect(y("2.16") > y("2.23") && y("2.23") > y("2.24") && y("2.24") > y("2.25") && y("2.26") > y("2.28")).toBe(true);
            continue;
          }
          expect(w.beschriftung, `${thema}/${wert}`).toBe(beschriftung[wert] ?? wert);
          expect(w.gruppe, `${thema}/${wert}`).toContain(zeile[thema]);
        }
      }
    });
  }
});

describe("Demo-Modus", () => {
  it("prüft wie der Echtbetrieb und fragt keinen Dienst", () => {
    const f = vi.spyOn(globalThis, "fetch");
    expect(demoStandort({ bundesland: "NW", siteCity: "Köln" })).toMatchObject({ ok: false, code: "bundesland_nicht_unterstuetzt" });
    expect(demoStandort({})).toMatchObject({ ok: false, code: "fehlende_angaben" });
    const r = demoStandort({ bundesland: "BW", siteStreet: "Musterweg 1", sitePostalCode: "89000", siteCity: "Musterstadt" });
    expect(r.ok && r.ergebnisse).toHaveLength(9);
    expect(r.ok && r.ergebnisse.find((x) => x.thema === "strom")?.status).toBe("nicht_ermittelbar");
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
});

