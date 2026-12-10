// Doppelt angelegte Projekte zusammenführen: überträgt alles, was nur im Duplikat steht (Felder, Bauherr-Angaben,
// Schritte, Beteiligte, Aufgaben, Dokumente samt Dateien, Entwürfe), und löscht danach das Duplikat.
//
// Die Paare stehen in einer lokalen, nicht eingecheckten Datei (echte Projekte):
//   duplikate.<ziel>.local.json  { "paare": [{ "name": "…", "behalten": "<uuid>", "loeschen": "<uuid>", "abm_nr"?: "…" }] }
//
// Ohne --ausfuehren ist es ein Probelauf: zeigt je Paar, was passieren würde, und ändert nichts.
// Vorher immer: npm run export:backup -- --ziel <ziel>
// Aufruf: npm run duplikate:zusammenfuehren -- --ziel development|production [--ausfuehren]
import { existsSync, readFileSync } from "node:fs";
import { beschreibe, planeZusammenfuehrung, type Paar } from "./lib/zusammenfuehren";
import { fuehreAus, ladeSeite, zaehleFremd } from "./lib/zusammenfuehrenDb";
import { adminClient, die, waehleZiel } from "./lib/server";

const ausfuehren = process.argv.includes("--ausfuehren");
const ziel = await waehleZiel(
  ausfuehren ? "Duplikate zusammenführen und LÖSCHEN" : "Duplikate prüfen (Probelauf, ändert nichts)",
  ["oeffentlich", "secret"],
);
const datei = `duplikate.${ziel}.local.json`;
if (!existsSync(datei)) die(`${datei} fehlt (Liste der Paare, siehe Kopf dieses Skripts).`);
const paare = (JSON.parse(readFileSync(datei, "utf8")) as { paare?: Paar[] }).paare ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
for (const p of paare) {
  if (!UUID.test(p.behalten) || !UUID.test(p.loeschen)) die(`${datei}: "${p.name}" braucht vollständige IDs bei behalten und loeschen.`);
}
const ids = paare.flatMap((p) => [p.behalten, p.loeschen]);
if (new Set(ids).size !== ids.length) die(`${datei}: ein Projekt steht in mehreren Paaren. Erst eins zusammenführen, dann das nächste.`);

const sb = adminClient();
const ergebnis: string[] = [];
console.log(ausfuehren ? "\nAUSFÜHREN\n" : "\nPROBELAUF, es wird nichts geändert\n");

for (const paar of paare) {
  const [keep, drop] = await Promise.all([ladeSeite(sb, paar.behalten), ladeSeite(sb, paar.loeschen)]);
  const kopf = (s: typeof keep) => (s ? `${String(s.project.abm_nr ?? "ohne Nr.")} ${String(s.project.bauherr_label)} (${String(s.project.created_at).slice(0, 10)})` : "–");
  console.log(`■ ${paar.name}\n  behalten: ${kopf(keep)}\n  löschen:  ${kopf(drop)}`);
  if (!drop) {
    console.log("  Duplikat gibt es nicht mehr, schon erledigt.\n");
    ergebnis.push(`${paar.name}: schon erledigt`);
    continue;
  }
  if (!keep) {
    console.log("  FEHLER: Das zu behaltende Projekt gibt es nicht. Übersprungen.\n");
    ergebnis.push(`${paar.name}: übersprungen (behalten fehlt)`);
    continue;
  }
  const plan = planeZusammenfuehrung(paar, keep, drop, await zaehleFremd(sb, paar.loeschen));
  const zeilen = beschreibe(plan);
  console.log(zeilen.length ? zeilen.map((z) => `  → ${z}`).join("\n") : "  → nichts zu übertragen");
  if (plan.dokumenteDoppelt.length) console.log(`  (schon vorhanden, geht mit dem Duplikat: ${plan.dokumenteDoppelt.join(", ")})`);
  for (const h of plan.hinweise) console.log(`  Hinweis: ${h}`);
  if (plan.sperren.length) {
    console.log(`  GESPERRT: ${plan.sperren.join("; ")}\n`);
    ergebnis.push(`${paar.name}: gesperrt`);
    continue;
  }
  if (!ausfuehren) {
    console.log("");
    ergebnis.push(`${paar.name}: bereit`);
    continue;
  }
  try {
    const { dateienUebrig } = await fuehreAus(sb, plan, keep, drop);
    console.log(`  ✓ zusammengeführt, Duplikat gelöscht${dateienUebrig ? ` (${dateienUebrig} Dateien blieben im Speicher)` : ""}\n`);
    ergebnis.push(`${paar.name}: erledigt`);
  } catch (e) {
    console.error(`  ✗ ${e instanceof Error ? e.message : String(e)}`);
    die("\nAbgebrochen. Nichts wurde gelöscht, was noch nicht übertragen war. Nach dem Beheben einfach erneut aufrufen.");
  }
}

console.log("Ergebnis:\n" + ergebnis.map((z) => `  ${z}`).join("\n"));
if (!ausfuehren) console.log(`\nZum Ausführen: npm run duplikate:zusammenfuehren -- --ziel ${ziel} --ausfuehren`);
