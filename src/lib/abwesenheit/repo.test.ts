import { describe, expect, it } from "vitest";
import { DEMO_ME } from "../../data/demoAbwesenheit";
import { createDemoRepo } from "../demoRepo";
import { PermissionError } from "../repo";
import { urlaubsStand } from "./urlaub";

const TODAY = "2026-10-13";
const admin = { name: "Mehmet Cetin", role: "admin" as const };
const staff = { name: "Mehmet Cetin", role: "mitarbeiter" as const };
const freelancer = { name: "Frei", role: "freiberufler" as const };
const repo = () => createDemoRepo(TODAY, { delayMs: 0 });

describe("Abwesenheit im Repo: Sichtbarkeit wie RLS", () => {
  it("Admin sieht alle, Mitarbeiter nur eigene Zeilen und nur sich im Team, Freiberufler nichts", async () => {
    const r = repo();
    const a = await r.load(admin);
    expect(a.meId).toBe(DEMO_ME.admin);
    expect(new Set(a.abwesenheiten.map((x) => x.userId)).size).toBeGreaterThanOrEqual(3);
    expect(a.mitarbeiter.length).toBe(4);
    const m = await r.load(staff);
    expect(m.meId).toBe(DEMO_ME.mitarbeiter);
    expect(m.abwesenheiten.length).toBeGreaterThan(0);
    expect(m.abwesenheiten.every((x) => x.userId === m.meId)).toBe(true);
    expect(m.abwesenheiten.some((x) => x.art === "krank" && x.bis === null)).toBe(false); // die offene Krankmeldung gehört einem Kollegen
    expect(m.urlaubsAnspruch.every((x) => x.userId === m.meId)).toBe(true);
    // Arbeitszeitmodelle und Bestätigungen: auch nur die eigenen (Migration 0034)
    expect(a.arbeitszeitModelle!.some((x) => x.userId !== DEMO_ME.mitarbeiter)).toBe(true);
    expect(m.arbeitszeitModelle!.every((x) => x.userId === m.meId)).toBe(true);
    expect(m.urlaubFreigaben!.every((x) => x.userId === m.meId)).toBe(true);
    expect(m.mitarbeiter.map((x) => x.id)).toEqual([m.meId]);
    const f = await r.load(freelancer);
    expect(f).toMatchObject({ meId: null, abwesenheiten: [], urlaubsAnspruch: [], mitarbeiter: [], arbeitszeitModelle: [], urlaubFreigaben: [] });
  });

  it("Freiberufler können nichts beantragen, melden, entscheiden oder im Kalender sehen", async () => {
    const r = repo();
    await r.load(freelancer);
    await expect(r.requestUrlaub({ von: "2026-11-23", bis: "2026-11-27" })).rejects.toBeInstanceOf(PermissionError);
    await expect(r.reportKrank({ von: TODAY, bis: null })).rejects.toBeInstanceOf(PermissionError);
    await expect(r.kalenderAbwesenheiten("2026-10-01", "2026-10-31")).rejects.toBeInstanceOf(PermissionError);
    await expect(r.setUrlaubsAnspruch("u-ma", 2026, { tage: 99, uebertrag: 0 })).rejects.toBeInstanceOf(PermissionError);
  });
});

describe("Urlaub beantragen, zurückziehen, entscheiden", () => {
  it("legt einen offenen Antrag mit berechneten Werktagen an; die Resttage sinken", async () => {
    const r = repo();
    const before = await r.load(staff);
    const me = before.meId!;
    const rest = urlaubsStand(me, 2026, before.abwesenheiten, before.urlaubsAnspruch).rest;
    const row = await r.requestUrlaub({ von: "2026-12-21", bis: "2026-12-25", notiz: "  Weihnachten " });
    // 21.–23.12. ganz, Heiligabend halb, 25.12. Feiertag
    expect(row).toMatchObject({ userId: me, art: "urlaub", status: "offen", werktage: 3.5, notiz: "Weihnachten", entscheidungVon: null });
    const after = await r.load(staff);
    expect(urlaubsStand(me, 2026, after.abwesenheiten, after.urlaubsAnspruch).rest).toBe(rest - 3.5);
  });

  it("lehnt Überschneidungen, Ende vor Beginn und Zeiträume ohne Werktag ab", async () => {
    const r = repo();
    const d = await r.load(staff);
    const own = d.abwesenheiten.find((a) => a.status === "offen")!;
    await expect(r.requestUrlaub({ von: own.von, bis: own.von })).rejects.toThrow(/überschneidet/);
    await expect(r.requestUrlaub({ von: "2026-12-10", bis: "2026-12-09" })).rejects.toThrow(/Ende liegt vor/);
    await expect(r.requestUrlaub({ von: "2026-12-12", bis: "2026-12-13" })).rejects.toThrow(/kein Arbeitstag/);
  });

  it("offene eigene Anträge lassen sich zurückziehen, entschiedene nicht", async () => {
    const r = repo();
    const d = await r.load(staff);
    const offen = d.abwesenheiten.find((a) => a.status === "offen")!;
    const genehmigt = d.abwesenheiten.find((a) => a.status === "genehmigt")!;
    await r.withdrawUrlaub(offen.id);
    expect((await r.load(staff)).abwesenheiten.find((a) => a.id === offen.id)!.status).toBe("zurueckgezogen");
    await expect(r.withdrawUrlaub(genehmigt.id)).rejects.toThrow(/nicht mehr offen/);
    // danach ist der Zeitraum wieder frei
    await expect(r.requestUrlaub({ von: offen.von, bis: offen.bis! })).resolves.toMatchObject({ status: "offen" });
  });

  it("Selbst-Genehmigung verboten: weder Mitarbeiter noch Admin entscheiden den eigenen Antrag", async () => {
    const r = repo();
    const m = await r.load(staff);
    const mine = m.abwesenheiten.find((a) => a.status === "offen")!;
    await expect(r.decideUrlaub(mine.id, "genehmigt")).rejects.toBeInstanceOf(PermissionError);
    const a = await r.load(admin);
    const own = a.abwesenheiten.find((x) => x.userId === a.meId && x.status === "offen")!;
    await expect(r.decideUrlaub(own.id, "genehmigt")).rejects.toThrow(/anderer Admin/);
    await expect(r.decideUrlaub(own.id, "abgelehnt", "nein")).rejects.toThrow(/anderer Admin/);
    expect((await r.load(admin)).abwesenheiten.find((x) => x.id === own.id)!.status).toBe("offen");
  });

  it("ein Admin genehmigt oder lehnt den Antrag einer anderen Person ab, mit Vermerk und optionaler Begründung", async () => {
    const r = repo();
    const a = await r.load(admin);
    const [first, second] = a.abwesenheiten.filter((x) => x.userId !== a.meId && x.art === "urlaub" && x.status === "offen");
    await r.decideUrlaub(first.id, "genehmigt", "wird ignoriert");
    await r.decideUrlaub(second.id, "abgelehnt", "  Abnahme in der Woche ");
    const after = (await r.load(admin)).abwesenheiten;
    expect(after.find((x) => x.id === first.id)).toMatchObject({ status: "genehmigt", entscheidungVon: "Mehmet Cetin", ablehnGrund: null });
    expect(after.find((x) => x.id === second.id)).toMatchObject({ status: "abgelehnt", ablehnGrund: "Abnahme in der Woche" });
    await expect(r.decideUrlaub(first.id, "abgelehnt")).rejects.toThrow(/nicht mehr offen/);
  });

  it("Mitarbeiter kommen an fremde Anträge nicht heran", async () => {
    const r = repo();
    const a = await r.load(admin);
    const foreign = a.abwesenheiten.find((x) => x.userId === "u-ma2" && x.status === "offen")!;
    await r.load(staff);
    await expect(r.withdrawUrlaub(foreign.id)).rejects.toThrow(/nicht gefunden/);
    await expect(r.decideUrlaub(foreign.id, "genehmigt")).rejects.toThrow();
  });

  it("nur Admins setzen den Anspruch", async () => {
    const r = repo();
    await r.load(staff);
    await expect(r.setUrlaubsAnspruch("u-ma", 2026, { tage: 99, uebertrag: 0 })).rejects.toBeInstanceOf(PermissionError);
    await r.load(admin);
    await r.setUrlaubsAnspruch("u-ma", 2026, { tage: 28, uebertrag: 2.5 });
    await r.setUrlaubsAnspruch("u-ma", 2030, { tage: 31, uebertrag: 0 });
    await expect(r.setUrlaubsAnspruch("u-ma", 2026, { tage: -1, uebertrag: 0 })).rejects.toThrow();
    const d = await r.load(admin);
    expect(d.urlaubsAnspruch.find((x) => x.userId === "u-ma" && x.jahr === 2026)).toMatchObject({ tage: 28, uebertrag: 2.5 });
    expect(d.urlaubsAnspruch.find((x) => x.userId === "u-ma" && x.jahr === 2030)?.tage).toBe(31);
  });
});

describe("Krankmeldung", () => {
  it("ist sofort wirksam und hat nie eine Notiz: die Schnittstelle nimmt keine an", async () => {
    const r = repo();
    await r.load(staff);
    // ein mitgeschickter Freitext (z. B. eine Diagnose) wird nicht gespeichert
    const row = await r.reportKrank({ von: TODAY, bis: null, notiz: "Grippe" } as never);
    expect(row).toMatchObject({ art: "krank", status: "genehmigt", notiz: null, bis: null, werktage: null, entscheidungVon: null });
    expect(JSON.stringify((await r.load(admin)).abwesenheiten)).not.toContain("Grippe");
  });

  it("das Ende lässt sich nachtragen, aber nicht vor den Beginn", async () => {
    const r = repo();
    await r.load(staff);
    const row = await r.reportKrank({ von: "2026-10-12", bis: null });
    await expect(r.setKrankBis(row.id, "2026-10-09")).rejects.toThrow(/Ende liegt vor/);
    await r.setKrankBis(row.id, TODAY);
    expect((await r.load(staff)).abwesenheiten.find((a) => a.id === row.id)!.bis).toBe(TODAY);
  });

  it("überschneidet sich nicht mit eigenem Urlaub", async () => {
    const r = repo();
    const d = await r.load(staff);
    const urlaub = d.abwesenheiten.find((a) => a.status === "genehmigt")!;
    await expect(r.reportKrank({ von: urlaub.von, bis: urlaub.von })).rejects.toThrow(/überschneidet/);
  });
});

describe("Kalender", () => {
  it("zeigt Admins den Grund, Mitarbeitern nur 'abwesend' (art null), ohne offene Enden", async () => {
    const r = repo();
    await r.load(admin);
    const forAdmin = await r.kalenderAbwesenheiten("2026-10-01", "2026-11-30");
    expect(new Set(forAdmin.map((e) => e.art))).toEqual(new Set(["urlaub", "krank"]));
    await r.load(staff);
    const forStaff = await r.kalenderAbwesenheiten("2026-10-01", "2026-11-30");
    expect(forStaff.length).toBe(forAdmin.length);
    expect(forStaff.every((e) => e.art === null)).toBe(true);
    // die offene Krankmeldung des Kollegen endet in der Anzeige heute und verrät sich nicht durch ein fehlendes Ende
    expect(forStaff.every((e) => typeof e.bis === "string")).toBe(true);
    expect(forStaff.find((e) => e.name === "Timo Brandl" && e.von === "2026-10-12")?.bis).toBe(TODAY);
  });

  it("enthält nur genehmigten Urlaub und Krankmeldungen im Zeitraum", async () => {
    const r = repo();
    const d = await r.load(admin);
    const rows = await r.kalenderAbwesenheiten("2026-10-01", "2026-12-31");
    const ok = d.abwesenheiten.filter((a) => a.status === "genehmigt" && a.von <= "2026-12-31" && (a.bis ?? TODAY) >= "2026-10-01");
    expect(rows).toHaveLength(ok.length);
    expect(await r.kalenderAbwesenheiten("2030-01-01", "2030-01-31")).toEqual([]);
  });
});

describe("Personalverwaltung (Migration 0034)", () => {
  const kollegin = DEMO_ME.mitarbeiter!;

  it("Überstundenabbau: offener Antrag mit Stunden, zählt nicht gegen den Urlaub, ein Admin genehmigt", async () => {
    const r = repo();
    const before = await r.load(staff);
    const rest = urlaubsStand(kollegin, 2026, before.abwesenheiten, before.urlaubsAnspruch).rest;
    const row = await r.requestUrlaub({ art: "ueberstunden", von: "2026-12-21", bis: "2026-12-23", stunden: 24 });
    expect(row).toMatchObject({ art: "ueberstunden", status: "offen", werktage: 3, stunden: 24 });
    await expect(r.requestUrlaub({ art: "urlaub", von: "2026-12-28", bis: "2026-12-28", stunden: 8 })).rejects.toThrow(/Stunden nur/);
    const after = await r.load(staff);
    expect(urlaubsStand(kollegin, 2026, after.abwesenheiten, after.urlaubsAnspruch).rest).toBe(rest);
    await r.load(admin);
    await r.decideUrlaub(row.id, "genehmigt");
    const d = await r.load(admin);
    expect(d.abwesenheiten.find((a) => a.id === row.id)?.status).toBe("genehmigt");
  });

  it("halber Urlaubstag nur für einen einzelnen Tag", async () => {
    const r = repo();
    await r.load(staff);
    expect((await r.requestUrlaub({ von: "2026-12-28", bis: "2026-12-28", halberTag: true })).werktage).toBe(0.5);
    await expect(r.requestUrlaub({ von: "2026-12-29", bis: "2026-12-30", halberTag: true })).rejects.toThrow(/halber Tag/);
  });

  it("nur Admins tragen nach, nie für sich selbst; Nachträge sind sofort genehmigt", async () => {
    const r = repo();
    await r.load(staff);
    await expect(r.nachtragen({ userId: "u-ma2", art: "urlaub", von: "2026-02-02", bis: "2026-02-06" })).rejects.toBeInstanceOf(PermissionError);
    await r.load(admin);
    await expect(r.nachtragen({ userId: DEMO_ME.admin!, art: "urlaub", von: "2026-02-02", bis: "2026-02-06" })).rejects.toThrow(/anderer Admin/);
    const u = await r.nachtragen({ userId: kollegin, art: "urlaub", von: "2026-02-02", bis: "2026-02-06", notiz: "aus der bisherigen Liste" });
    expect(u).toMatchObject({ status: "genehmigt", werktage: 5, erfasstVon: "Mehmet Cetin", entscheidungVon: "Mehmet Cetin" });
    const k = await r.nachtragen({ userId: kollegin, art: "krank", von: "2026-07-15", bis: "2026-07-15", gemeldetAm: "2026-07-15", notiz: "Grippe" });
    expect(k).toMatchObject({ status: "genehmigt", notiz: null, gemeldetAm: "2026-07-15", entscheidungVon: null });
    // Teilzeit (Mo–Do): eine ganze Woche kostet 4 Tage
    expect((await r.nachtragen({ userId: "u-ma2", art: "urlaub", von: "2026-03-02", bis: "2026-03-06" })).werktage).toBe(4);
  });

  it("Storno: nur Admins, nur Genehmigtes, nie Eigenes; der Zeitraum ist danach wieder frei", async () => {
    const r = repo();
    const d = await r.load(admin);
    const fremd = d.abwesenheiten.find((a) => a.userId === kollegin && a.status === "genehmigt" && a.art === "urlaub")!;
    const offen = d.abwesenheiten.find((a) => a.userId === kollegin && a.status === "offen")!;
    const eigen = d.abwesenheiten.find((a) => a.userId === DEMO_ME.admin && a.status === "genehmigt")!;
    await expect(r.stornieren(offen.id, null)).rejects.toThrow(/Nur genehmigte/);
    await expect(r.stornieren(eigen.id, null)).rejects.toThrow(/anderer Admin/);
    await r.stornieren(fremd.id, " falsches Datum ");
    const after = await r.load(admin);
    expect(after.abwesenheiten.find((a) => a.id === fremd.id)).toMatchObject({ status: "storniert", stornoGrund: "falsches Datum", storniertVon: "Mehmet Cetin" });
    await expect(r.nachtragen({ userId: kollegin, art: "urlaub", von: fremd.von, bis: fremd.bis })).resolves.toMatchObject({ status: "genehmigt" });
    await r.load(staff);
    await expect(r.stornieren(fremd.id, null)).rejects.toBeInstanceOf(PermissionError);
  });

  it("Meldestatus der Krankmeldung setzen nur Admins", async () => {
    const r = repo();
    const d = await r.load(admin);
    const krank = d.abwesenheiten.find((a) => a.art === "krank" && !a.gemeldetAm)!;
    await r.setKrankGemeldet(krank.id, TODAY);
    expect((await r.load(admin)).abwesenheiten.find((a) => a.id === krank.id)).toMatchObject({ gemeldetAm: TODAY, gemeldetVon: "Mehmet Cetin" });
    const urlaub = d.abwesenheiten.find((a) => a.art === "urlaub")!;
    await expect(r.setKrankGemeldet(urlaub.id, TODAY)).rejects.toThrow(/nur bei Krankmeldungen/);
    await r.load(staff);
    await expect(r.setKrankGemeldet(krank.id, null)).rejects.toBeInstanceOf(PermissionError);
  });

  it("Arbeitszeitmodell: nur Admins; rechnet betroffene Einträge neu", async () => {
    const r = repo();
    const d = await r.load(admin);
    const zukunft = d.abwesenheiten.find((a) => a.userId === kollegin && a.status === "offen" && a.art === "urlaub")!;
    expect(zukunft.werktage).toBe(5);
    await r.setArbeitszeitModell({ userId: kollegin, gueltigAb: "2026-10-01", arbeitstage: [4, 1, 2, 3], wochenstunden: 30, urlaubVertrag: 30 });
    const after = await r.load(admin);
    expect(after.abwesenheiten.find((a) => a.id === zukunft.id)?.werktage).toBe(4);
    expect(after.arbeitszeitModelle!.find((m) => m.userId === kollegin && m.gueltigAb === "2026-10-01")?.arbeitstage).toEqual([1, 2, 3, 4]);
    await expect(r.setArbeitszeitModell({ userId: kollegin, gueltigAb: "2026-10-01", arbeitstage: [], wochenstunden: null, urlaubVertrag: 30 })).rejects.toThrow(/Arbeitstag/);
    await r.load(staff);
    await expect(r.setArbeitszeitModell({ userId: kollegin, gueltigAb: "2027-01-01", arbeitstage: [1, 2, 3, 4, 5], wochenstunden: null, urlaubVertrag: 30 })).rejects.toBeInstanceOf(PermissionError);
  });

  it("Konto mit Übernahme aus der bisherigen Liste; Mitarbeiter sieht nur das eigene", async () => {
    const r = repo();
    await r.load(admin);
    await r.setUrlaubsAnspruch(kollegin, 2026, { tage: 30, uebertrag: 3, uebernommenUrlaub: 20, uebernommenKrank: 2, notiz: "Stand 11.12." });
    await expect(r.setUrlaubsAnspruch(kollegin, 2026, { tage: 30, uebertrag: 0, uebernommenUrlaub: -1 })).rejects.toThrow(/zwischen 0 und 366/);
    const m = await r.load(staff);
    expect(m.urlaubsAnspruch.find((a) => a.jahr === 2026)).toMatchObject({ uebernommenUrlaub: 20, uebernommenKrank: 2, notiz: "Stand 11.12." });
    expect(m.urlaubsAnspruch.every((a) => a.userId === kollegin)).toBe(true);
  });

  it("Bestätigung: jede Person für sich; Protokoll nur für Admins und vollständig", async () => {
    const r = repo();
    await r.load(staff);
    await r.bestaetigeJahr(2026, { anspruch: 30, uebertrag: 2, genommen: 10, geplant: 0, beantragt: 5, saldo: 22, krank: 2, ueberstunden: 0 });
    const m = await r.load(staff);
    expect(m.urlaubFreigaben).toHaveLength(1);
    await expect(r.personalProtokoll()).rejects.toBeInstanceOf(PermissionError);
    await r.load(admin);
    const log = await r.personalProtokoll(kollegin);
    expect(log.map((e) => e.bereich)).toContain("freigabe");
    expect(log.every((e) => e.userId === kollegin)).toBe(true);
    const f = await r.load(freelancer);
    expect(f.urlaubFreigaben).toEqual([]);
    await expect(r.bestaetigeJahr(2026, { anspruch: 0, uebertrag: 0, genommen: 0, geplant: 0, beantragt: 0, saldo: 0, krank: 0, ueberstunden: 0 })).rejects.toBeInstanceOf(PermissionError);
  });

  it("Kalender: Überstundenabbau sehen andere nur als 'abwesend'", async () => {
    const r = repo();
    await r.load(admin);
    const admins = await r.kalenderAbwesenheiten("2026-09-01", "2026-09-30");
    expect(admins.some((e) => e.art === "ueberstunden")).toBe(true);
    await r.load(staff);
    const staffs = await r.kalenderAbwesenheiten("2026-09-01", "2026-09-30");
    expect(staffs.length).toBe(admins.length);
    expect(staffs.every((e) => e.art === null)).toBe(true);
  });
});

describe("Konten ohne Urlaubskonto (Migration 0035)", () => {
  it("nur Admins nehmen jemanden heraus und wieder auf; beides steht im Protokoll", async () => {
    const r = repo();
    await r.load(staff);
    await expect(r.setUrlaubskonto(DEMO_ME.admin!, false)).rejects.toBeInstanceOf(PermissionError);
    await r.load(admin);
    await r.setUrlaubskonto(DEMO_ME.admin!, false);
    let d = await r.load(admin);
    expect(d.mitarbeiter.find((m) => m.id === DEMO_ME.admin)?.urlaubskonto).toBe(false);
    // dasselbe noch einmal: kein zweiter Protokolleintrag
    await r.setUrlaubskonto(DEMO_ME.admin!, false);
    await r.setUrlaubskonto(DEMO_ME.admin!, true);
    d = await r.load(admin);
    expect(d.mitarbeiter.find((m) => m.id === DEMO_ME.admin)?.urlaubskonto).toBe(true);
    const log = (await r.personalProtokoll(DEMO_ME.admin!)).filter((e) => e.bereich === "konto");
    expect(log.map((e) => e.neu)).toEqual([{ urlaubskonto: true }, { urlaubskonto: false }]);
    await expect(r.setUrlaubskonto("gibt-es-nicht", false)).rejects.toThrow(/nicht gefunden/);
  });
});
