import { describe, expect, it } from "vitest";
import { computeAlerts } from "./alerts";
import { createDemoRepo } from "./demoRepo";
import { PermissionError } from "./repo";

const TODAY = "2026-10-09";
const admin = { name: "Mehmet Cetin", role: "admin" as const };
const freelancer = { name: "Frei", role: "freiberufler" as const };
const repo = () => createDemoRepo(TODAY, { delayMs: 0 });

describe("Projektanfragen", () => {
  it("Anfrage anlegen, annehmen und zurücknehmen; die Nachricht bleibt mehrzeilig", async () => {
    const r = repo();
    await r.load(admin);
    const base = { kind: "neubau", abmNr: null, hausbauNr: null, location: null, companyId: null, salespersonId: null, architectId: null, planerId: null, intakeMonth: null, createFolders: false } as const;
    const a = await r.createProject({ ...base, bauherrLabel: "Testanfrage", status: "anfrage", anfrageText: " Termine:\nMittwoch\nFreitag " });
    expect(a.status).toBe("anfrage");
    expect(a.anfrageText).toBe("Termine:\nMittwoch\nFreitag");
    expect((await r.createProject({ ...base, bauherrLabel: "Testprojekt" })).status).toBe("aktiv");

    await r.setProjectStatus(a.id, "aktiv");
    await r.setProjectStatus(a.id, "anfrage");
    await r.updateProject(a.id, { project: { anfrageText: "Zeile 1\nZeile 2" } });
    const d = await r.load(admin);
    expect(d.projects.find((p) => p.id === a.id)).toMatchObject({ status: "anfrage", anfrageText: "Zeile 1\nZeile 2" });
    const texts = d.activities.filter((x) => x.projectId === a.id).map((x) => x.text);
    for (const t of ["Anfrage angelegt", "Anfrage als Projekt angenommen", "Zurück zu den Anfragen"]) expect(texts).toContain(t);
  });

  it("zählen nicht als aktive Projekte: keine Warnungen", async () => {
    const d = await repo().load(admin);
    const anfragen = d.projects.filter((p) => p.status === "anfrage");
    expect(anfragen.length).toBeGreaterThan(0);
    const alerts = computeAlerts(d, TODAY);
    expect(alerts.some((x) => anfragen.some((p) => p.id === x.projectId))).toBe(false);
  });
});

describe("Baubegleitung", () => {
  it("wird beim Anlegen gespeichert, gilt ohne Angabe als ja und lässt sich ändern", async () => {
    const r = repo();
    await r.load(admin);
    const base = { kind: "neubau", abmNr: null, hausbauNr: null, location: null, companyId: null, salespersonId: null, architectId: null, planerId: null, intakeMonth: null, createFolders: false } as const;
    const ohne = await r.createProject({ ...base, bauherrLabel: "Ohnebegleitung", baubegleitung: false });
    const mit = await r.createProject({ ...base, bauherrLabel: "Mitbegleitung" });
    expect(ohne.baubegleitung).toBe(false);
    expect(mit.baubegleitung).toBe(true);

    await r.updateProject(ohne.id, { baubegleitung: false });
    let d = await r.load(admin);
    expect(d.activities.some((a) => a.projectId === ohne.id && a.text.includes("Baubegleitung"))).toBe(false);

    await r.updateProject(ohne.id, { baubegleitung: true });
    d = await r.load(admin);
    expect(d.projects.find((p) => p.id === ohne.id)?.baubegleitung).toBe(true);
    expect(d.activities.some((a) => a.projectId === ohne.id && a.text === "Projektdaten geändert: Baubegleitung")).toBe(true);
  });
});

describe("demoRepo: Projektverlauf (wie RLS, Migration 0016)", () => {
  it("neueste zuerst, höchstens so viele wie verlangt, nur dieses Projekt", async () => {
    const r = repo();
    const d = await r.load(admin);
    const p = d.projects.find((x) => d.activities.filter((a) => a.projectId === x.id).length > 2)!;
    const h = await r.projectHistory(p.id, 2);
    expect(h).toHaveLength(2);
    expect(h.every((a) => a.projectId === p.id)).toBe(true);
    expect(h[0].at >= h[1].at).toBe(true);
  });

  it("Freiberufler: nur zugewiesene Projekte, ohne Rechnungen und Aufgaben", async () => {
    const r = repo();
    const all = await r.load(admin);
    const d = await r.load(freelancer);
    const mine = new Set(d.projects.map((p) => p.id));
    expect(d.activities.length).toBeGreaterThan(0);
    expect(d.activities.every((a) => a.projectId && mine.has(a.projectId) && a.kind !== "rechnung" && a.kind !== "aufgabe")).toBe(true);
    const foreign = all.projects.find((p) => !mine.has(p.id) && all.activities.some((a) => a.projectId === p.id))!;
    expect(await r.projectHistory(foreign.id, 10)).toEqual([]);
  });
});

describe("demoRepo: Aktivitätsprotokoll", () => {
  it("über alle Projekte, gefiltert, mit Gesamtzahl; neue Einträge erscheinen oben", async () => {
    const r = repo();
    const d = await r.load(admin);
    const all = await r.activityLog({});
    expect(all.total).toBe(d.activities.length);
    expect(new Set(all.rows.map((a) => a.projectId)).size).toBeGreaterThan(1);

    const page = await r.activityLog({ kind: "datei", limit: 3 });
    expect(page.rows).toHaveLength(3);
    expect(page.rows.every((a) => a.kind === "datei")).toBe(true);
    expect(page.total).toBe(d.activities.filter((a) => a.kind === "datei").length);

    const p = d.projects.find((x) => x.status === "aktiv")!;
    await r.setProjectStatus(p.id, "abgeschlossen");
    const mine = await r.activityLog({ actor: admin.name, projectId: p.id, limit: 1 });
    expect(mine.rows[0]).toMatchObject({ projectId: p.id, actor: admin.name, kind: "projekt" });
  });

  it("Personenliste enthält die Handelnden und Agent/System", async () => {
    const r = repo();
    await r.load(admin);
    const names = await r.activityActors();
    expect(names).toContain("Agent");
    expect(names).toContain("System");
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "de")));
  });

  it("Freiberufler: dieselbe Sichtbarkeit wie im Projektverlauf", async () => {
    const r = repo();
    await r.load(freelancer);
    const res = await r.activityLog({});
    expect(res.rows.length).toBeGreaterThan(0);
    expect(res.rows.some((a) => a.kind === "rechnung" || a.kind === "aufgabe" || a.projectId === null)).toBe(false);
  });
});

describe("demoRepo: Sichtbarkeit wie RLS", () => {
  it("Admin sieht alles", async () => {
    const d = await repo().load(admin);
    expect(d.invoices.length).toBeGreaterThan(0);
    expect(d.bauherren.length).toBe(d.projects.length);
  });

  it("Freiberufler sieht nur zugewiesene Projekte, keine Rechnungen, keine Bauherren-Kontakte", async () => {
    const d = await repo().load(freelancer);
    expect(d.projects.length).toBeGreaterThan(0);
    expect(d.projects.every((p) => p.planerId === "t-sk")).toBe(true);
    expect(d.invoices).toEqual([]);
    expect(d.bauherren).toEqual([]);
    expect(d.companies).toEqual([]);
    const ids = new Set(d.projects.map((p) => p.id));
    expect(d.documents.every((x) => ids.has(x.projectId))).toBe(true);
    expect(d.stepDefinitions.length).toBeGreaterThan(5);
    expect(d.folderTemplates.length).toBeGreaterThan(100);
  });

  it("Freiberufler darf keine Schritte ändern, aber in eigenen Projekten hochladen", async () => {
    const r = repo();
    const d = await r.load(freelancer);
    const own = d.projects[0];
    await expect(r.setStepDate(own.id, "plangespraech", TODAY)).rejects.toBeInstanceOf(PermissionError);
    const doc = await r.uploadDocument({ projectId: own.id, folderPath: "08 Bauantrag/03 Wohnflächenberechnung", file: { name: "wfl.pdf", size: 1000, type: "application/pdf" } });
    expect(doc.uploadedBy).toBe("Frei");
    const all = await r.load(admin);
    const foreign = all.projects.find((p) => p.planerId !== "t-sk")!;
    await r.load(freelancer);
    await expect(r.uploadDocument({ projectId: foreign.id, folderPath: "08 Bauantrag/03 Wohnflächenberechnung", file: { name: "x.pdf", size: 1, type: "" } })).rejects.toBeInstanceOf(PermissionError);
  });
});

describe("demoRepo: Änderungen", () => {
  it("Datum setzen ändert das Projekt und protokolliert", async () => {
    const r = repo();
    const d = await r.load(admin);
    const p = d.projects.find((x) => !x.steps.plangespraech)!;
    await r.setStepDate(p.id, "plangespraech", TODAY);
    const after = await r.load(admin);
    expect(after.projects.find((x) => x.id === p.id)!.steps.plangespraech).toBe(TODAY);
    expect(after.activities[0]).toMatchObject({ projectId: p.id, kind: "schritt", actor: "Mehmet Cetin" });
  });

  it("Status ändern protokolliert und ist Freiberuflern verboten", async () => {
    const r = repo();
    const d = await r.load(admin);
    const p = d.projects.find((x) => x.status === "aktiv")!;
    await r.setProjectStatus(p.id, "abgeschlossen");
    const after = await r.load(admin);
    expect(after.projects.find((x) => x.id === p.id)!.status).toBe("abgeschlossen");
    expect(after.activities[0]).toMatchObject({ projectId: p.id, text: "Projekt abgeschlossen" });
    await r.load(freelancer);
    await expect(r.setProjectStatus(p.id, "aktiv")).rejects.toBeInstanceOf(PermissionError);
  });

  it("Demo zurücksetzen verwirft alle Änderungen, auch Agent-Läufe", async () => {
    const r = repo();
    const fresh = await r.load(admin);
    await r.setStepDate(fresh.projects[0].id, "baufreigabe", TODAY);
    await r.runAgent();
    await r.resetDemo!();
    const after = await r.load(admin);
    expect(JSON.stringify(after)).toBe(JSON.stringify(fresh));
    expect((await r.runAgent()).fetched).toBeGreaterThan(0); // Postfächer liefern wieder von vorn
  });

  it("geladene Daten sind Kopien (keine Mutation von außen)", async () => {
    const r = repo();
    const d = await r.load(admin);
    d.projects[0].bauherrLabel = "Manipuliert";
    expect((await r.load(admin)).projects[0].bauherrLabel).not.toBe("Manipuliert");
  });

  it("Rechnung als versendet markieren beseitigt die 10.000-€-Warnung", async () => {
    const r = repo();
    const d = await r.load(admin);
    const top = computeAlerts(d, TODAY)[0];
    await r.markInvoiceSent(top.invoiceId!, TODAY);
    const after = await r.load(admin);
    expect(computeAlerts(after, TODAY).some((a) => a.id === top.id)).toBe(false);
  });

  it("Upload nur in Vorlagenordner, Namenskonflikt bekommt Zähler", async () => {
    const r = repo();
    const d = await r.load(admin);
    const p = d.projects[0];
    const file = { name: "Plan.pdf", size: 10, type: "application/pdf" };
    const a = await r.uploadDocument({ projectId: p.id, folderPath: "05 Entwurf/01 Entwurf 1 Pläne", file });
    const b = await r.uploadDocument({ projectId: p.id, folderPath: "05 Entwurf/01 Entwurf 1 Pläne", file });
    expect(a.storagePath).not.toBe(b.storagePath);
    expect(b.storagePath).toMatch(/Plan \(2\)\.pdf$/);
    await expect(r.uploadDocument({ projectId: p.id, folderPath: "../geheim", file })).rejects.toThrow(/Vorlage/);
    await expect(r.uploadDocument({ projectId: p.id, folderPath: "10 Bodengutachten/Bodengutachten erhalten am {datum}", file })).rejects.toThrow(/Datum/);
    await expect(r.uploadDocument({ projectId: p.id, folderPath: "05 Entwurf/01 Entwurf 1 Pläne", file: { name: "Plan.dwg", size: 1, type: "" } })).rejects.toThrow(/Fileserver/);
    const dated = await r.uploadDocument({ projectId: p.id, folderPath: "10 Bodengutachten/Bodengutachten erhalten am 02.10.2026", file });
    expect(dated.folderPath).toBe("10 Bodengutachten/Bodengutachten erhalten am 02.10.2026");
  });

  it("Aufgabe mit gleicher Quelle wird nicht doppelt angelegt", async () => {
    const r = repo();
    await r.load(admin);
    const a = await r.createTask({ title: "Rechnung versenden", projectId: null, dueOn: TODAY, assigneeId: null, source: "warnung", sourceKey: "invoice_unsent:i-1" });
    const b = await r.createTask({ title: "Rechnung versenden", projectId: null, dueOn: TODAY, assigneeId: null, source: "warnung", sourceKey: "invoice_unsent:i-1" });
    expect(b.id).toBe(a.id);
  });

  it("Schwellen werden geprüft", async () => {
    const r = repo();
    await r.load(admin);
    await expect(r.saveAgentSettings({ autoFileThreshold: 0.5, suggestThreshold: 0.6 })).rejects.toThrow();
    await r.saveAgentSettings({ autoFileThreshold: 0.95, suggestThreshold: 0.6 });
    expect((await r.load(admin)).agentSettings.autoFileThreshold).toBe(0.95);
  });
});

describe("Projekt anlegen mit wenigen Angaben, Stammdaten ergänzen", () => {
  const base = { kind: "neubau" as const, abmNr: null, hausbauNr: null, companyId: null, salespersonId: null, location: null, architectId: null, planerId: null, intakeMonth: null, createFolders: false };

  it("nur mit Bauherr: Projekt entsteht, dazu genau eine Aufgabe zum Nachfragen", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    await repo.load({ name: "Test", role: "mitarbeiter" });
    const p = await repo.createProject({ ...base, bauherrLabel: "Neumann" });
    const d = await repo.load({ name: "Test", role: "mitarbeiter" });
    const tasks = d.tasks.filter((t) => t.projectId === p.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].title).toBe("Fehlende Angaben nachfragen: Telefon oder E-Mail des Bauherrn, Bauadresse, Hausbaufirma, Verkäufer, Vermesser");
    expect(tasks[0].status).toBe("offen");
    expect(tasks[0].sourceKey).toBe(`angaben:${p.id}`);
    // kein "source: warnung": sonst würde der Abgleich mit den Warnungen die Aufgabe sofort schließen
    expect(tasks[0].source).toBe("manuell");
  });

  it("vollständig und mit Vermesser: keine Aufgabe, Vermesser als Projektbeteiligter", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load({ name: "Test", role: "admin" });
    const company = d0.companies[0];
    const sales = d0.salespeople.find((x) => x.companyId === company.id)!;
    const p = await repo.createProject({
      ...base, bauherrLabel: "Vollmer", companyId: company.id, salespersonId: sales.id, vermesser: " Vermessung Neu ",
      bauherr: { phone: " 0731 1 ", email: null, address: null, buildingAddress: "Weg 1, Ulm" },
    });
    const d = await repo.load({ name: "Test", role: "admin" });
    expect(d.tasks.filter((t) => t.projectId === p.id)).toHaveLength(0);
    expect(d.parties.filter((x) => x.projectId === p.id)).toEqual([{ projectId: p.id, role: "vermesser", name: "Vermessung Neu", contact: null }]);
    expect(d.bauherren.find((b) => b.projectId === p.id)).toEqual({ projectId: p.id, name: "Vollmer", address: null, phone: "0731 1", email: null, buildingAddress: "Weg 1, Ulm", vorname: null, nachname: null, name2: null, vorname2: null, nachname2: null, phone2: null, email2: null, address2: null,
      name3: null, vorname3: null, nachname3: null, phone3: null, email3: null, name4: null, vorname4: null, nachname4: null, phone4: null, email4: null,
      street: null, postalCode: null, city: null, mobile: null, siteStreet: null, sitePostalCode: null, siteCity: null, siteDistrict: null, siteState: null });
  });

  it("Vorname und Nachname je Bauherr: der Name wird daraus gebildet, beim Bearbeiten ebenso", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const p = await repo.createProject({
      ...base, bauherrLabel: "Kaya",
      bauherr: { phone: null, email: null, address: null, buildingAddress: null, vorname: " Deniz ", nachname: "Kaya", vorname2: "Ela", nachname2: "Kaya", vorname3: null, nachname3: "Arslan" },
    });
    let b = (await repo.load({ name: "Test", role: "admin" })).bauherren.find((x) => x.projectId === p.id)!;
    expect([b.name, b.vorname, b.nachname, b.name2, b.name3, b.vorname3, b.nachname3]).toEqual(["Deniz Kaya", "Deniz", "Kaya", "Ela Kaya", "Arslan", null, "Arslan"]);
    await repo.updateProject(p.id, { bauherr: { phone: null, email: null, address: null, buildingAddress: null, vorname2: "Ela", nachname2: "Kaya-Arslan" } });
    b = (await repo.load({ name: "Test", role: "admin" })).bauherren.find((x) => x.projectId === p.id)!;
    expect([b.name, b.name2, b.nachname2, b.name3]).toEqual(["Deniz Kaya", "Ela Kaya-Arslan", "Kaya-Arslan", "Arslan"]);
  });

  it("Mitarbeiter legt Hausbaufirma, Verkäufer und Architekt an; Dubletten werden abgelehnt", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load({ name: "Test", role: "mitarbeiter" });
    const c = await repo.createCompany("  Fingerhaus ");
    expect(c.name).toBe("Fingerhaus");
    const s = await repo.createSalesperson(c.id, "Petra Neu");
    expect(s.companyId).toBe(c.id);
    const t = await repo.createTeamMember("Neue Architektin", "architekt");
    expect(t.role).toBe("architekt");
    await expect(repo.createCompany(d0.companies[0].name.toUpperCase())).rejects.toThrow("gibt es schon");
    await expect(repo.createSalesperson("gibt-es-nicht", "X Y")).rejects.toThrow("nicht gefunden");
    const d = await repo.load({ name: "Test", role: "mitarbeiter" });
    expect(d.companies).toHaveLength(d0.companies.length + 1);
    expect(d.team.some((x) => x.id === t.id)).toBe(true);
  });

  it("Nummernkreise der Hausbaufirmen: nur Admins setzen, ändern und legen Firmen damit an", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    await repo.load({ name: "Test", role: "mitarbeiter" });
    await expect(repo.setCompanyPrefix("c-bz", "8162")).rejects.toThrow(PermissionError);
    await expect(repo.createCompany("Testhaus Nord", "8300")).rejects.toThrow(PermissionError);
    await repo.load({ name: "Frei", role: "freiberufler" });
    await expect(repo.setCompanyPrefix("c-bz", "8162")).rejects.toThrow(PermissionError);

    let d = await repo.load({ name: "Chefin", role: "admin" });
    expect(d.companies.find((c) => c.id === "c-bz")?.numberPrefix).toBe("8161");
    await expect(repo.setCompanyPrefix("c-lh", "8161")).rejects.toThrow("schon Bien-Zenker zugeordnet");
    await expect(repo.setCompanyPrefix("c-lh", "82600")).rejects.toThrow("vier Ziffern");
    const f = await repo.createCompany("Testhaus Nord", "8300");
    expect(f.numberPrefix).toBe("8300");
    await repo.setCompanyPrefix("c-lh", null);
    d = await repo.load({ name: "Chefin", role: "admin" });
    expect(d.companies.find((c) => c.id === "c-lh")?.numberPrefix).toBeNull();
    expect(d.companies.find((c) => c.name === "Testhaus Nord")?.numberPrefix).toBe("8300");
  });

  it("ABM-Nr. ist eindeutig, auch beim Bearbeiten", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d = await repo.load({ name: "Test", role: "mitarbeiter" });
    const [a, b] = d.projects.filter((p) => p.abmNr && /^\d{4}-\d+$/.test(p.abmNr));
    await expect(repo.updateProject(b.id, { project: { abmNr: a.abmNr } })).rejects.toThrow("schon vergeben");
    // andere Felder lassen sich ändern, ohne dass die (unveränderte) Nummer erneut geprüft wird
    await repo.updateProject(b.id, { project: { location: "Neu-Ulm" } });
  });

  it("Freiberufler darf weder Stammdaten noch Projekte anlegen", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    await repo.load({ name: "Frei", role: "freiberufler" });
    await expect(repo.createCompany("Fingerhaus")).rejects.toThrow(PermissionError);
    await expect(repo.createSalesperson("c-bz", "X Y")).rejects.toThrow(PermissionError);
    await expect(repo.createTeamMember("X Y", "architekt")).rejects.toThrow(PermissionError);
    await expect(repo.createProject({ ...base, bauherrLabel: "Unzulässig" })).rejects.toThrow(PermissionError);
  });
});

describe("Projektdaten bearbeiten", () => {
  const staff = { name: "Mira", role: "mitarbeiter" as const };
  const base = { kind: "neubau" as const, abmNr: null, hausbauNr: null, companyId: null, salespersonId: null, location: null, architectId: null, planerId: null, intakeMonth: null, createFolders: false };
  const followup = (d: Awaited<ReturnType<ReturnType<typeof createDemoRepo>["load"]>>, id: string) => d.tasks.filter((t) => t.sourceKey === `angaben:${id}`);

  it("Angaben nachtragen: Aufgabe wird erst kürzer und schließt sich am Ende von selbst", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load(staff);
    const p = await repo.createProject({ ...base, bauherrLabel: "Hoffmann" });
    const company = d0.companies[0];
    const sales = d0.salespeople.find((x) => x.companyId === company.id)!;

    await repo.updateProject(p.id, { project: { companyId: company.id, salespersonId: sales.id, location: " Ulm " }, bauherr: { phone: "0731 5", email: null, address: null, buildingAddress: null } });
    let d = await repo.load(staff);
    expect(d.projects.find((x) => x.id === p.id)).toMatchObject({ companyId: company.id, salespersonId: sales.id, location: "Ulm" });
    expect(followup(d, p.id)).toHaveLength(1);
    expect(followup(d, p.id)[0]).toMatchObject({ status: "offen", title: "Fehlende Angaben nachfragen: Bauadresse, Vermesser" });
    expect(d.activities.find((a) => a.projectId === p.id && a.text.startsWith("Projektdaten geändert"))!.text).toBe("Projektdaten geändert: Hausbaufirma, Verkäufer, Bauort, Telefon");

    await repo.updateProject(p.id, { bauherr: { phone: "0731 5", email: null, address: null, buildingAddress: "Weg 1" }, parties: { vermesser: { name: "Vermessung X", contact: null } } });
    d = await repo.load(staff);
    expect(followup(d, p.id)).toHaveLength(1);
    expect(followup(d, p.id)[0].status).toBe("erledigt");
    expect(followup(d, p.id)[0].doneAt).not.toBeNull();

    // Später wieder etwas austragen: die erledigte Aufgabe bleibt erledigt, es entsteht keine zweite
    await repo.updateProject(p.id, { parties: { vermesser: null } });
    d = await repo.load(staff);
    expect(followup(d, p.id)).toHaveLength(1);
    expect(d.parties.filter((x) => x.projectId === p.id)).toEqual([]);
  });

  it("Projekt ohne Aufgabe bekommt sie, sobald beim Bearbeiten etwas fehlt; unveränderte Werte erzeugen keinen Protokolleintrag", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load(staff);
    const p = d0.projects.find((x) => x.status === "aktiv" && d0.parties.some((y) => y.projectId === x.id && y.role === "vermesser"))!;
    expect(followup(d0, p.id)).toHaveLength(0);
    const before = d0.activities.length;
    await repo.updateProject(p.id, { project: { location: p.location, abmNr: p.abmNr } });
    let d = await repo.load(staff);
    expect(d.activities.length).toBe(before);

    await repo.updateProject(p.id, { parties: { vermesser: null } });
    d = await repo.load(staff);
    expect(d.activities.length).toBe(before + 1);
    expect(followup(d, p.id)).toHaveLength(1);
    expect(followup(d, p.id)[0]).toMatchObject({ status: "offen", source: "manuell" });
    expect(followup(d, p.id)[0].title).toContain("Vermesser");
  });

  it("andere Hausbaufirma trägt den Verkäufer der alten aus", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load(staff);
    const p = d0.projects.find((x) => x.salespersonId && x.companyId)!;
    const other = d0.companies.find((c) => c.id !== p.companyId)!;
    await repo.updateProject(p.id, { project: { companyId: other.id } });
    const d = await repo.load(staff);
    expect(d.projects.find((x) => x.id === p.id)).toMatchObject({ companyId: other.id, salespersonId: null });
  });

  it("prüft wie beim Anlegen: leerer Bauherr, vergebene ABM-Nr., ungültige E-Mail", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d0 = await repo.load(staff);
    const [a, b] = d0.projects.filter((x) => x.status === "aktiv" && x.abmNr && x.kind === "neubau");
    await expect(repo.updateProject(a.id, { project: { bauherrLabel: " " } })).rejects.toThrow("Nachnamen");
    await expect(repo.updateProject(a.id, { project: { abmNr: b.abmNr } })).rejects.toThrow("schon vergeben");
    await expect(repo.updateProject(a.id, { bauherr: { phone: null, email: "kein-at", address: null, buildingAddress: null } })).rejects.toThrow("E-Mail");
    // die eigene ABM-Nr. unverändert zu speichern ist keine Dublette
    await expect(repo.updateProject(a.id, { project: { abmNr: a.abmNr, location: "Anderswo" } })).resolves.toBeUndefined();
  });

  it("Freiberufler darf nichts bearbeiten und sieht nie Kontaktdaten", async () => {
    const repo = createDemoRepo("2026-10-10", { delayMs: 0 });
    const d = await repo.load({ name: "Frei", role: "freiberufler" });
    expect(d.projects.length).toBeGreaterThan(0);
    expect(d.bauherren).toEqual([]);
    await expect(repo.updateProject(d.projects[0].id, { project: { location: "X" } })).rejects.toThrow(PermissionError);
    await expect(repo.updateProject(d.projects[0].id, { bauherr: { phone: "1", email: null, address: null, buildingAddress: null } })).rejects.toThrow(PermissionError);
  });
});

describe("Projekt löschen (nur Admin)", () => {
  const staff = { name: "Mitarbeiterin", role: "mitarbeiter" as const };

  it("entfernt das Projekt mit Schritten, Aufgaben, Rechnungen, Aktivitäten, Dokumenten, Beteiligten, Kontakt und Entwürfen", async () => {
    const r = repo();
    const before = await r.load(admin);
    const p = before.projects.find((x) => before.documents.some((d) => d.projectId === x.id) && before.invoices.some((i) => i.projectId === x.id) && before.tasks.some((t) => t.projectId === x.id))!;
    // ein Entwurf, der in dieses Projekt übernommen wurde, und einer zu einem anderen Projekt
    const file = { name: "scan.pdf", size: 10, type: "application/pdf" };
    const draft = { datei: file, textquelle: "ohne" as const, extractor: "mock" as const, gescannt: false, felder: {} as never, hinweise: [] };
    const form = { project: { bauherrLabel: "x" } as never, meta: {}, edited: [] };
    const mine = await r.saveProjectDraft({ draft, form, docType: "werkvertrag", file, blob: new Blob(["x"]) });
    await r.fileContract({ projectId: p.id, docType: "werkvertrag", meta: {}, file, draftId: mine.id });
    const other = await r.saveProjectDraft({ draft, form, docType: "werkvertrag", file, blob: new Blob(["y"]) });

    expect(await r.deleteProject(p.id)).toEqual({ filesLeft: 0 });
    const d = await r.load(admin);
    expect(d.projects.some((x) => x.id === p.id)).toBe(false);
    expect(d.projects).toHaveLength(before.projects.length - 1);
    for (const rows of [d.invoices, d.documents, d.tasks, d.activities, d.parties, d.bauherren, d.agentRules, d.projectDrafts]) {
      expect((rows as { projectId: string | null }[]).some((x) => x.projectId === p.id)).toBe(false);
    }
    // alles andere bleibt: fremde Rechnungen, Kontakte, der Entwurf ohne Projekt
    expect(d.invoices.length).toBe(before.invoices.filter((i) => i.projectId !== p.id).length);
    expect(d.bauherren.length).toBe(before.bauherren.filter((b) => b.projectId !== p.id).length);
    expect(d.projectDrafts.map((x) => x.id)).toEqual([other.id]);
    // Posteingang bleibt, ohne Verweis auf das gelöschte Projekt
    expect(d.inboxAttachments.length).toBe(before.inboxAttachments.length);
    expect(d.inboxAttachments.some((a) => a.projectId === p.id)).toBe(false);
    // Warnungen und Dashboard rechnen ohne Fehler weiter
    expect(() => computeAlerts(d, TODAY)).not.toThrow();
  });

  it("weist Mitarbeiter und Freiberufler ab und löscht dann nichts", async () => {
    const r = repo();
    const all = await r.load(admin);
    for (const u of [staff, freelancer]) {
      const d = await r.load(u);
      await expect(r.deleteProject(d.projects[0].id)).rejects.toBeInstanceOf(PermissionError);
    }
    expect((await r.load(admin)).projects).toHaveLength(all.projects.length);
  });

  it("meldet ein unbekanntes Projekt", async () => {
    const r = repo();
    await r.load(admin);
    await expect(r.deleteProject("gibt-es-nicht")).rejects.toThrow(/nicht gefunden/);
  });
});

describe("Bundesland am Projekt (Migration 0018)", () => {
  const base = { kind: "neubau" as const, abmNr: null, hausbauNr: null, companyId: null, salespersonId: null, location: null, architectId: null, planerId: null, intakeMonth: null, createFolders: false };
  it("Demo-Daten: aus der PLZ vorbelegt; anlegen und bearbeiten speichert das Kürzel und protokolliert", async () => {
    const r = createDemoRepo("2026-10-10", { delayMs: 0 });
    let d = await r.load({ name: "Mira", role: "mitarbeiter" });
    expect(d.projects.some((p) => p.bundesland === "BW")).toBe(true);
    expect(d.projects.some((p) => p.bundesland === "BY")).toBe(true); // Neu-Ulm, Senden
    const created = await r.createProject({ ...base, bauherrLabel: "Landtest", bundesland: "BY" });
    const p = d.projects.find((x) => x.id !== created.id && x.status === "aktiv")!;
    await r.updateProject(p.id, { project: { bundesland: "HE" } });
    d = await r.load({ name: "Mira", role: "mitarbeiter" });
    expect(d.projects.find((x) => x.id === created.id)?.bundesland).toBe("BY");
    expect(d.projects.find((x) => x.id === p.id)?.bundesland).toBe("HE");
    expect(d.activities.some((a) => a.projectId === p.id && a.text.includes("Bundesland"))).toBe(true);
    // Freiberufler sieht das Feld bei zugewiesenen Projekten (keine Kontaktdaten nötig)
    const f = await r.load({ name: "Frei", role: "freiberufler" });
    expect(f.projects.every((x) => "bundesland" in x)).toBe(true);
  });
});
