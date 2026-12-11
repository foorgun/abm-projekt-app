import { describe, expect, it } from "vitest";
import { actorOptions, filterActivities, ilikePattern, matchesActivityFilter, periodStart } from "./activityLog";
import type { Activity } from "./types";

const TODAY = "2026-10-09";
const a = (id: string, at: string, over: Partial<Activity> = {}): Activity => ({ id, projectId: "p1", kind: "datei", text: `Eintrag ${id}`, actor: "Anna Muster", at, ...over });

describe("periodStart", () => {
  it("Jederzeit ohne Grenze, sonst erster Tag einschließlich heute", () => {
    expect(periodStart(undefined, TODAY)).toBeNull();
    expect(periodStart("alle", TODAY)).toBeNull();
    expect(periodStart("heute", TODAY)).toBe(TODAY);
    expect(periodStart("7", TODAY)).toBe("2026-10-03");
    expect(periodStart("30", TODAY)).toBe("2026-09-10");
  });
});

describe("matchesActivityFilter", () => {
  const e = a("1", "2026-10-05T09:00:00", { kind: "schritt", text: "Bauantrag eingereicht", actor: "Agent", projectId: null });

  it("jedes Feld filtert für sich", () => {
    expect(matchesActivityFilter(e, {}, TODAY)).toBe(true);
    expect(matchesActivityFilter(e, { actor: "Agent" }, TODAY)).toBe(true);
    expect(matchesActivityFilter(e, { actor: "Anna Muster" }, TODAY)).toBe(false);
    expect(matchesActivityFilter(e, { kind: "schritt" }, TODAY)).toBe(true);
    expect(matchesActivityFilter(e, { kind: "datei" }, TODAY)).toBe(false);
    expect(matchesActivityFilter(e, { projectId: "p1" }, TODAY)).toBe(false);
  });

  it("Zeitraum zählt ganze Tage, der erste Tag gehört dazu", () => {
    expect(matchesActivityFilter(e, { period: "7" }, TODAY)).toBe(true);
    expect(matchesActivityFilter(a("2", "2026-10-03T00:00:00"), { period: "7" }, TODAY)).toBe(true);
    expect(matchesActivityFilter(a("3", "2026-10-02T23:59:59"), { period: "7" }, TODAY)).toBe(false);
    expect(matchesActivityFilter(e, { period: "heute" }, TODAY)).toBe(false);
  });

  it("Textsuche ohne Groß-/Kleinschreibung, Leerzeichen am Rand egal", () => {
    expect(matchesActivityFilter(e, { q: "  bauANTRAG " }, TODAY)).toBe(true);
    expect(matchesActivityFilter(e, { q: "Rechnung" }, TODAY)).toBe(false);
    expect(matchesActivityFilter(e, { q: "   " }, TODAY)).toBe(true);
  });
});

describe("filterActivities", () => {
  it("neueste zuerst, gleicher Zeitpunkt nach ID, limit kürzt, total zählt alle Treffer", () => {
    const rows = [a("a", "2026-10-01T10:00:00"), a("c", "2026-10-08T10:00:00"), a("b", "2026-10-08T10:00:00"), a("d", "2026-10-02T10:00:00", { actor: "Agent" })];
    const all = filterActivities(rows, {}, TODAY);
    expect(all.rows.map((r) => r.id)).toEqual(["c", "b", "d", "a"]);
    expect(all.total).toBe(4);
    const page = filterActivities(rows, { actor: "Anna Muster", limit: 2 }, TODAY);
    expect(page.rows.map((r) => r.id)).toEqual(["c", "b"]);
    expect(page.total).toBe(3);
  });

  it("verändert die Eingabe nicht", () => {
    const rows = [a("a", "2026-10-01T10:00:00"), a("b", "2026-10-08T10:00:00")];
    filterActivities(rows, {}, TODAY);
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("actorOptions", () => {
  it("Benutzer plus Agent und System, alphabetisch, ohne Doppelte und Leere", () => {
    expect(actorOptions(["Zoe Beispiel", "Anna Muster", "Agent", " ", "Anna Muster "])).toEqual(["Agent", "Anna Muster", "System", "Zoe Beispiel"]);
  });
});

describe("ilikePattern", () => {
  it("Platzhalter im Suchtext gelten wörtlich", () => {
    expect(ilikePattern(" Plan ")).toBe("%Plan%");
    expect(ilikePattern("100%_a\\b")).toBe("%100\\%\\_a\\\\b%");
  });
});
