// Wird eine Datenbankfunktion in einer neuen Migration erneut definiert, muss sie von der *neuesten* vorhandenen Fassung
// ausgehen. Sonst dreht die neue Datei stillschweigend zurück, was eine Migration dazwischen ergänzt hat
// (passiert bei set_project_bauherr: 0033 baute zuerst auf 0024 statt auf 0026 auf und verlor „Bauherr noch offen“).
// Der Test vergleicht die beiden jüngsten Fassungen jeder Funktion: Wörter und Texte der älteren müssen noch vorkommen.
// Fällt absichtlich etwas weg, erzählt die Meldung, was fehlt — dann hier nachsehen, ob es wirklich weg soll.
import { describe, expect, it } from "vitest";

const dateien = import.meta.glob("../../../supabase/migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const name = (pfad: string) => pfad.split("/").pop()!;

/** Alle Funktionsfassungen je Name, in der Reihenfolge der Migrationen. */
export function funktionsFassungen(quellen: Record<string, string>): Map<string, { datei: string; text: string }[]> {
  const out = new Map<string, { datei: string; text: string }[]>();
  for (const pfad of Object.keys(quellen).sort()) {
    for (const m of quellen[pfad].matchAll(/create or replace function public\.([a-z_0-9]+)\s*\([\s\S]*?\n(?:end )?\$\$;/g)) {
      const liste = out.get(m[1]) ?? [];
      liste.push({ datei: name(pfad), text: m[0] });
      out.set(m[1], liste);
    }
  }
  return out;
}

/** Bezeichner (ab drei Zeichen) und Texte in einfachen Anführungszeichen, ohne Kommentare. */
export function woerter(sql: string): Set<string> {
  const ohneKommentar = sql.replace(/--[^\n]*/g, "").toLowerCase();
  return new Set(ohneKommentar.match(/'[^']*'|[a-z_][a-z_0-9]{2,}/g) ?? []);
}

describe("Migrationen: neu definierte Funktionen bauen auf der neuesten Fassung auf", () => {
  const fassungen = funktionsFassungen(dateien);

  it("findet die mehrfach definierten Funktionen", () => {
    expect(fassungen.get("set_project_bauherr")?.length).toBeGreaterThan(1);
  });

  for (const [funktion, liste] of funktionsFassungen(dateien)) {
    if (liste.length < 2) continue;
    const davor = liste[liste.length - 2];
    const jetzt = liste[liste.length - 1];
    it(`${funktion}: ${jetzt.datei} lässt nichts aus ${davor.datei} weg`, () => {
      const fehlt = [...woerter(davor.text)].filter((w) => !woerter(jetzt.text).has(w));
      expect(fehlt, `${jetzt.datei} kennt diese Stellen aus ${davor.datei} nicht mehr`).toEqual([]);
    });
  }
});
