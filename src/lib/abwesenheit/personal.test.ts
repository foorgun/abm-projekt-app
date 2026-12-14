// Regeln der Personalverwaltung (Migration 0034, Vorgaben der Übergabe "Urlaub und Krankheit 2026").
// Erfundene Personen; die Fälle bilden die Vorgaben nach (4-Tage-Woche, Dienstag bis Samstag, Halbtagsregel, Übertrag).
import { describe, expect, it } from "vitest";
import type { Abwesenheit, ArbeitszeitModell, PersonalProtokollEintrag, UrlaubsAnspruch } from "../types";
import { anspruchVorschlag, arbeitstageImZeitraum, arbeitstageText, HALBE_TAGE, istArbeitstag, modellAm, tagesWert, urlaubstage } from "./arbeitszeit";
import { EXPORT_SPALTEN, jahresuebersichtCsv, jahresuebersichtZeilen, letzteFreigabe } from "./export";
import { protokollText } from "./protokoll";
import { darfEntscheiden, darfNachtragen, darfStornieren, freigabeStand, pruefeUrlaub, standGeaendert, ueberschneidungen, urlaubsStand } from "./urlaub";

const HEUTE = "2026-12-11";
let n = 0;
const e = (patch: Partial<Abwesenheit>): Abwesenheit => ({
  id: `e${++n}`,
  userId: "voll",
  art: "urlaub",
  von: "2026-08-03",
  bis: "2026-08-07",
  werktage: null,
  status: "genehmigt",
  notiz: null,
  entscheidungVon: null,
  entscheidungAm: null,
  ablehnGrund: null,
  createdAt: "2026-07-01T08:00:00",
  ...patch,
});
const modell = (userId: string, gueltigAb: string, arbeitstage: number[], urlaubVertrag = 30, wochenstunden: number | null = null): ArbeitszeitModell => ({
  userId,
  gueltigAb,
  arbeitstage,
  wochenstunden,
  urlaubVertrag,
  notiz: null,
  geaendertVon: null,
  geaendertAm: "2026-01-01T08:00:00",
});

// "teil": Montag bis Donnerstag, 30 Std.; "disa": Dienstag bis Samstag; "wechsel": ab Juli 4 statt 5 Tage
const MODELLE: ArbeitszeitModell[] = [
  modell("teil", "2026-01-01", [1, 2, 3, 4], 30, 30),
  modell("disa", "2026-01-01", [2, 3, 4, 5, 6], 28),
  modell("wechsel", "2026-01-01", [1, 2, 3, 4, 5], 30),
  modell("wechsel", "2026-07-01", [1, 2, 3, 4], 30),
];

describe("Arbeitszeitmodell", () => {
  it("nimmt das zuletzt gültige Modell, ohne Modell Montag bis Freitag", () => {
    expect(modellAm("wechsel", "2026-06-30", MODELLE)?.arbeitstage).toEqual([1, 2, 3, 4, 5]);
    expect(modellAm("wechsel", "2026-07-01", MODELLE)?.arbeitstage).toEqual([1, 2, 3, 4]);
    expect(modellAm("niemand", "2026-07-01", MODELLE)).toBeNull();
    expect(istArbeitstag("niemand", "2026-10-16", MODELLE)).toBe(true); // Freitag
    expect(istArbeitstag("teil", "2026-10-16", MODELLE)).toBe(false);
    expect(istArbeitstag("disa", "2026-10-17", MODELLE)).toBe(true); // Samstag
    expect(istArbeitstag("disa", "2026-10-12", MODELLE)).toBe(false); // Montag frei
  });

  it("zählt nur Arbeitstage der Person; arbeitsfreie Tage und Feiertage nicht", () => {
    expect(urlaubstage("teil", "2026-10-12", "2026-10-16", MODELLE)).toBe(4);
    expect(urlaubstage("disa", "2026-10-12", "2026-10-18", MODELLE)).toBe(5);
    // Woche mit Fronleichnam (Do, 04.06.2026): 4 Tage bei Mo–Fr, 3 bei Mo–Do
    expect(urlaubstage("niemand", "2026-06-01", "2026-06-05", MODELLE)).toBe(4);
    expect(urlaubstage("teil", "2026-06-01", "2026-06-05", MODELLE)).toBe(3);
    // Überstundenabbau am 02. und 05.01.2027 bei Di–Sa: Samstag und Dienstag, beides Arbeitstage
    expect(urlaubstage("disa", "2027-01-02", "2027-01-02", MODELLE)).toBe(1);
  });

  it("24.12. und 31.12. zählen halb, wenn sie Arbeitstage sind", () => {
    expect(HALBE_TAGE).toEqual(["12-24", "12-31"]);
    expect(tagesWert("niemand", "2026-12-24", MODELLE)).toBe(0.5); // Donnerstag
    expect(tagesWert("niemand", "2026-12-31", MODELLE)).toBe(0.5);
    expect(tagesWert("niemand", "2027-12-24", MODELLE)).toBe(0.5); // Freitag
    expect(tagesWert("teil", "2027-12-24", MODELLE)).toBe(0); // Freitag ist für Mo–Do frei
    expect(tagesWert("niemand", "2028-12-24", MODELLE)).toBe(0); // Sonntag
    // 21.–31.12.2026 Mo–Fr: 21.–23. (3) + 24. (0,5) + 28.–30. (3) + 31. (0,5); 25./26. Feiertage
    expect(urlaubstage("niemand", "2026-12-21", "2026-12-31", MODELLE)).toBe(7);
  });

  it("halbe Urlaubstage: höchstens 0,5, an freien Tagen 0", () => {
    expect(urlaubstage("niemand", "2026-10-12", "2026-10-12", MODELLE, { halberTag: true })).toBe(0.5);
    expect(urlaubstage("niemand", "2026-12-24", "2026-12-24", MODELLE, { halberTag: true })).toBe(0.5);
    expect(urlaubstage("teil", "2026-10-16", "2026-10-16", MODELLE, { halberTag: true })).toBe(0);
  });

  it("Krankheitstage zählen ganze Arbeitstage", () => {
    expect(arbeitstageImZeitraum("teil", "2026-10-12", "2026-10-18", MODELLE)).toBe(4);
    expect(arbeitstageImZeitraum("niemand", "2026-12-24", "2026-12-24", MODELLE)).toBe(1);
  });

  it("Anspruch: Vertragsurlaub × Arbeitstage / 5, bei einem Wechsel anteilig", () => {
    expect(anspruchVorschlag("teil", 2026, MODELLE)).toBe(24); // 30 → 24 bei 4 Tagen
    expect(anspruchVorschlag("disa", 2026, MODELLE)).toBe(28); // 5 Tage, auch wenn es nicht Mo–Fr sind
    expect(anspruchVorschlag("wechsel", 2026, MODELLE)).toBe(27); // 181 Tage zu 30, 184 Tage zu 24
    expect(anspruchVorschlag("niemand", 2026, MODELLE)).toBeNull();
    expect(anspruchVorschlag("teil", 2025, MODELLE)).toBeNull();
  });

  it("beschreibt Arbeitstage kurz", () => {
    expect(arbeitstageText([1, 2, 3, 4, 5])).toBe("Mo–Fr");
    expect(arbeitstageText([2, 3, 4, 5, 6])).toBe("Di–Sa");
    expect(arbeitstageText([1, 3, 5])).toBe("Mo, Mi, Fr");
    expect(arbeitstageText([1, 2])).toBe("Mo, Di");
  });
});

describe("Urlaubsstand nach den Vorgaben", () => {
  const anspruch: UrlaubsAnspruch[] = [
    { userId: "voll", jahr: 2026, tage: 30, uebertrag: 3 },
    { userId: "voll", jahr: 2027, tage: 30, uebertrag: 5 },
    { userId: "teil", jahr: 2026, tage: 24, uebertrag: 0, uebernommenUrlaub: 20, uebernommenKrank: 1 },
  ];

  it("trennt genommen (bis heute), geplant (genehmigt, danach) und beantragt (offen)", () => {
    const rows = [e({}), e({ von: "2026-12-14", bis: "2026-12-18" }), e({ von: "2026-12-28", bis: "2026-12-30", status: "offen" })];
    const s = urlaubsStand("voll", 2026, rows, anspruch, { heute: HEUTE });
    expect(s).toMatchObject({ genommen: 5, geplant: 5, beantragt: 3, saldo: 23, rest: 20 });
    // ein Urlaub über den Stichtag teilt sich auf
    const quer = urlaubsStand("voll", 2026, [e({ von: "2026-12-09", bis: "2026-12-15" })], anspruch, { heute: HEUTE });
    expect(quer).toMatchObject({ genommen: 3, geplant: 2 });
  });

  it("Übernahme aus der bisherigen Liste zählt als genommen, getrennt ausgewiesen; Krankheit getrennt", () => {
    const rows = [e({ userId: "teil", von: "2026-12-14", bis: "2026-12-17" }), e({ userId: "teil", art: "krank", von: "2026-12-01", bis: "2026-12-04" })];
    const s = urlaubsStand("teil", 2026, rows, anspruch, { modelle: MODELLE, heute: HEUTE });
    expect(s).toMatchObject({ anspruch: 24, genommen: 20, uebernommen: 20, geplant: 4, saldo: 0, krank: 1 + 3, krankNichtGemeldet: 1 }); // 01.–04.12. ist Di–Fr, Freitag frei
  });

  it("Überstundenabbau zählt nicht gegen das Urlaubskonto, sondern getrennt in Tagen und Stunden", () => {
    const rows = [
      e({ art: "ueberstunden", von: "2026-12-21", bis: "2026-12-23", stunden: 24 }),
      e({ art: "ueberstunden", von: "2026-12-28", bis: "2026-12-28", status: "offen" }),
    ];
    const s = urlaubsStand("voll", 2026, rows, anspruch, { heute: HEUTE });
    expect(s).toMatchObject({ genommen: 0, geplant: 0, beantragt: 0, saldo: 33, ueberstundenTage: 3, ueberstundenStunden: 24, ueberstundenBeantragt: 1 });
  });

  it("stornierte Einträge zählen nicht und blockieren keinen Zeitraum", () => {
    const rows = [e({ status: "storniert" }), e({ art: "krank", status: "storniert", von: "2026-09-01", bis: "2026-09-02" })];
    expect(urlaubsStand("voll", 2026, rows, anspruch, { heute: HEUTE })).toMatchObject({ genommen: 0, krank: 0 });
    expect(ueberschneidungen("voll", "2026-08-03", "2026-08-07", rows, HEUTE)).toEqual([]);
  });

  it("Übertrag wird zuerst verbraucht: 5 Resttage, 2 davon im Januar, danach 30 + 3", () => {
    const rows = [e({ von: "2027-01-04", bis: "2027-01-05" })];
    const s = urlaubsStand("voll", 2027, rows, anspruch, { heute: "2026-12-11" });
    expect(s).toMatchObject({ anspruch: 30, uebertrag: 5, geplant: 2, ausUebertrag: 2, saldo: 33 });
  });

  it("negativer Saldo bleibt negativ und wird nicht vom nächsten Jahr abgezogen", () => {
    const voll = [e({ von: "2026-01-12", bis: "2026-02-27" })]; // 35 Tage
    expect(urlaubsStand("voll", 2026, voll, anspruch, { heute: HEUTE }).saldo).toBe(-2);
    expect(urlaubsStand("voll", 2027, voll, anspruch, { heute: HEUTE }).saldo).toBe(35);
  });
});

describe("Antrag, Entscheidung, Storno, Nachtrag", () => {
  it("Überstundenabbau warnt nie wegen Resttagen; halber Tag nur einzeln", () => {
    const voll = [e({ von: "2026-01-12", bis: "2026-02-20" })];
    const anspruch: UrlaubsAnspruch[] = [{ userId: "voll", jahr: 2026, tage: 30, uebertrag: 0 }];
    expect(pruefeUrlaub({ userId: "voll", von: "2026-10-19", bis: "2026-10-19", art: "ueberstunden" }, voll, anspruch, HEUTE).warnungen).toEqual([]);
    expect(pruefeUrlaub({ userId: "voll", von: "2026-10-19", bis: "2026-10-19" }, voll, anspruch, HEUTE).warnungen).toHaveLength(1);
    expect(pruefeUrlaub({ userId: "voll", von: "2026-10-19", bis: "2026-10-20", halberTag: true }, [], anspruch, HEUTE).fehler).toEqual(["Ein halber Tag geht nur für einen einzelnen Tag."]);
    expect(pruefeUrlaub({ userId: "voll", von: "2026-10-19", bis: "2026-10-19", halberTag: true }, [], anspruch, HEUTE).werktage).toBe(0.5);
    expect(pruefeUrlaub({ userId: "teil", von: "2026-10-16", bis: "2026-10-16" }, [], anspruch, HEUTE, MODELLE).fehler).toEqual(["Im gewählten Zeitraum liegt kein Arbeitstag."]);
  });

  it("Überstundenabbau wird entschieden wie Urlaub; nie der eigene", () => {
    const antrag = { userId: "voll", art: "ueberstunden" as const, status: "offen" as const };
    expect(darfEntscheiden({ id: "admin", role: "admin" }, antrag)).toBe(true);
    expect(darfEntscheiden({ id: "voll", role: "admin" }, antrag)).toBe(false);
  });

  it("stornieren: nur Admins, nur Genehmigtes, nie Eigenes; nachtragen: nie für sich selbst", () => {
    expect(darfStornieren({ id: "admin", role: "admin" }, { userId: "voll", status: "genehmigt" })).toBe(true);
    expect(darfStornieren({ id: "admin", role: "admin" }, { userId: "voll", status: "offen" })).toBe(false);
    expect(darfStornieren({ id: "admin", role: "admin" }, { userId: "admin", status: "genehmigt" })).toBe(false);
    expect(darfStornieren({ id: "voll", role: "mitarbeiter" }, { userId: "teil", status: "genehmigt" })).toBe(false);
    expect(darfNachtragen({ id: "admin", role: "admin" }, "voll")).toBe(true);
    expect(darfNachtragen({ id: "admin", role: "admin" }, "admin")).toBe(false);
    expect(darfNachtragen({ id: "voll", role: "mitarbeiter" }, "teil")).toBe(false);
  });
});

describe("Bestätigung der Jahresübersicht", () => {
  it("merkt, wenn sich die Zahlen seit der Bestätigung geändert haben", () => {
    const s = urlaubsStand("voll", 2026, [e({})], [{ userId: "voll", jahr: 2026, tage: 30, uebertrag: 3 }], { heute: HEUTE });
    const stand = freigabeStand(s);
    expect(standGeaendert(stand, stand)).toBe(false);
    expect(standGeaendert({ ...stand, saldo: stand.saldo + 1 }, stand)).toBe(true);
    const f = [
      { id: "1", userId: "voll", jahr: 2026, stand, bestaetigtAm: "2026-12-01T10:00:00" },
      { id: "2", userId: "voll", jahr: 2026, stand, bestaetigtAm: "2026-12-05T10:00:00" },
      { id: "3", userId: "teil", jahr: 2026, stand, bestaetigtAm: "2026-12-09T10:00:00" },
    ];
    expect(letzteFreigabe("voll", 2026, f)?.id).toBe("2");
    expect(letzteFreigabe("voll", 2025, f)).toBeNull();
  });
});

describe("Export der Jahresübersicht", () => {
  const daten = {
    mitarbeiter: [
      { id: "teil", name: "Zora Teilzeit", role: "mitarbeiter" as const },
      { id: "voll", name: "Anton Vollzeit", role: "mitarbeiter" as const },
    ],
    abwesenheiten: [e({ von: "2026-12-14", bis: "2026-12-18" }), e({ userId: "teil", art: "krank", von: "2026-12-01", bis: "2026-12-02" })],
    urlaubsAnspruch: [
      { userId: "voll", jahr: 2026, tage: 30, uebertrag: 3, notiz: "Übertrag vereinbart; Rest für Januar" },
      { userId: "teil", jahr: 2026, tage: 24, uebertrag: 0, uebernommenUrlaub: 20 },
    ],
    arbeitszeitModelle: MODELLE,
    urlaubFreigaben: [],
  };

  it("ohne Urlaubskonto keine Zeile (0035)", () => {
    const mitInhaber = { ...daten, mitarbeiter: [...daten.mitarbeiter, { id: "inh", name: "Ines Inhaberin", role: "admin" as const, urlaubskonto: false }] };
    expect(jahresuebersichtZeilen(mitInhaber, 2026, HEUTE).map((z) => z[0])).toEqual(["Anton Vollzeit", "Zora Teilzeit"]);
  });

  it("eine Zeile je Person, alphabetisch, mit allen Spalten", () => {
    const zeilen = jahresuebersichtZeilen(daten, 2026, HEUTE);
    expect(zeilen.map((z) => z[0])).toEqual(["Anton Vollzeit", "Zora Teilzeit"]);
    expect(zeilen.every((z) => z.length === EXPORT_SPALTEN.length)).toBe(true);
    const spalte = (name: (typeof EXPORT_SPALTEN)[number]) => EXPORT_SPALTEN.indexOf(name);
    expect(zeilen[0][spalte("Gesamtanspruch")]).toBe("33");
    expect(zeilen[0][spalte("Geplant (genehmigt)")]).toBe("5");
    expect(zeilen[0][spalte("Saldo")]).toBe("28");
    expect(zeilen[1][spalte("Arbeitstage")]).toBe("Mo–Do");
    expect(zeilen[1][spalte("Wochenstunden")]).toBe("30");
    expect(zeilen[1][spalte("Krankheitstage")]).toBe("2");
    expect(zeilen[1][spalte("Krankmeldungen nicht gemeldet")]).toBe("1");
  });

  it("CSV mit BOM, Semikolon und Anführungszeichen nur wo nötig", () => {
    const csv = jahresuebersichtCsv(daten, 2026, HEUTE);
    expect(csv.startsWith("﻿Mitarbeiter;Arbeitstage;")).toBe(true);
    expect(csv).toContain('"Übertrag vereinbart; Rest für Januar"');
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(3);
  });
});

describe("Protokoll lesbar", () => {
  const p = (patch: Partial<PersonalProtokollEintrag>): PersonalProtokollEintrag => ({ id: "1", at: "2026-12-11T10:00:00", actor: "Admin", userId: "voll", bereich: "abwesenheit", aktion: "angelegt", ref: null, alt: null, neu: {}, ...patch });

  it("beschreibt angelegte Einträge, Storno, Meldestatus und Arbeitszeit", () => {
    expect(protokollText(p({ neu: { art: "urlaub", von: "2026-02-02", bis: "2026-02-06", werktage: 5, status: "genehmigt", erfasst_von: "x" } }))).toBe("Urlaub 02.02.2026 bis 06.02.2026, 5 Tage angelegt, genehmigt (nachgetragen)");
    expect(protokollText(p({ aktion: "geaendert", alt: { status: "genehmigt", storno_grund: null }, neu: { status: "storniert", storno_grund: "falsches Datum", storniert_am: "x" } }))).toBe(
      "Eintrag geändert: Status: genehmigt → storniert, Storno-Grund: – → falsches Datum",
    );
    expect(protokollText(p({ aktion: "geaendert", alt: { gemeldet_am: null }, neu: { gemeldet_am: "2026-12-11" } }))).toBe("Eintrag geändert: gemeldet am: – → 11.12.2026");
    expect(protokollText(p({ bereich: "arbeitszeit", ref: "2027-01-01", neu: { arbeitstage: [2, 3, 4, 5, 6], urlaub_vertrag: 28 } }))).toBe("Arbeitszeitmodell ab 01.01.2027: Di–Sa, Vertragsurlaub 28");
    expect(protokollText(p({ bereich: "anspruch", aktion: "geaendert", ref: "2026", alt: { uebertrag: "0.0" }, neu: { uebertrag: "3.0" } }))).toBe("Urlaubskonto 2026 geändert: Übertrag: 0 → 3");
    expect(protokollText(p({ bereich: "freigabe", neu: { jahr: 2026 } }))).toBe("Jahresübersicht 2026 bestätigt");
  });

  it("Urlaubskonto heraus und wieder hinein (0035)", () => {
    expect(protokollText(p({ bereich: "konto", aktion: "geaendert", alt: { urlaubskonto: true }, neu: { urlaubskonto: false } }))).toBe("Aus dem Urlaubsbereich genommen (kein Urlaubskonto)");
    expect(protokollText(p({ bereich: "konto", aktion: "geaendert", alt: { urlaubskonto: false }, neu: { urlaubskonto: true } }))).toBe("In den Urlaubsbereich aufgenommen");
  });
});
