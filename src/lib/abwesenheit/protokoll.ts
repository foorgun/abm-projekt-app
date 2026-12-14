// Personalprotokoll (Migration 0034) lesbar machen: aus den gespeicherten Feldern (alt/neu, Spaltennamen der Datenbank
// oder der Demo) einen kurzen deutschen Satz. Reine Funktionen.

import { formatDate } from "../format";
import type { PersonalProtokollEintrag } from "../types";
import { arbeitstageText } from "./arbeitszeit";
import { ART_LABEL, STATUS_LABEL, zahl } from "./urlaub";

const FELD: Record<string, string> = {
  status: "Status",
  bis: "Ende",
  werktage: "Tage",
  ablehn_grund: "Ablehngrund",
  storno_grund: "Storno-Grund",
  gemeldet_am: "gemeldet am",
  tage: "Anspruch",
  uebertrag: "Übertrag",
  uebernommen_urlaub: "übernommener Urlaub",
  uebernommenUrlaub: "übernommener Urlaub",
  uebernommen_krank: "übernommene Krankheitstage",
  uebernommenKrank: "übernommene Krankheitstage",
  notiz: "Notiz",
  arbeitstage: "Arbeitstage",
  wochenstunden: "Wochenstunden",
  urlaub_vertrag: "Vertragsurlaub",
  urlaubVertrag: "Vertragsurlaub",
};

/** Felder, die im Satz nichts erklären (technisch oder doppelt) */
const STILL = new Set([
  "id", "user_id", "userId", "created_at", "createdAt", "is_demo", "entscheidung_von", "entscheidungVon", "entscheidung_am", "entscheidungAm",
  "storniert_von", "storniertVon", "storniert_am", "storniertAm", "gemeldet_von", "gemeldetVon", "erfasst_von", "erfasstVon", "geaendert_von", "geaendertVon",
  "geaendert_am", "geaendertAm", "gueltig_ab", "gueltigAb", "jahr",
]);

function wert(feld: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  if (feld === "status" && typeof v === "string" && v in STATUS_LABEL) return STATUS_LABEL[v as keyof typeof STATUS_LABEL];
  if (feld === "arbeitstage" && Array.isArray(v)) return arbeitstageText(v.map(Number));
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
  if (typeof v === "number") return zahl(v);
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && feld !== "notiz") return zahl(Number(v));
  return String(v);
}

function zeitraum(n: Record<string, unknown>): string {
  const von = typeof n.von === "string" ? formatDate(n.von) : "";
  const bis = typeof n.bis === "string" ? formatDate(n.bis) : null;
  return bis && bis !== von ? `${von} bis ${bis}` : bis ? von : `ab ${von}`;
}

/** Kurzer Satz zu einem Protokolleintrag, ohne Person und Zeitpunkt (die stehen daneben). */
export function protokollText(e: PersonalProtokollEintrag): string {
  const n = e.neu ?? {};
  if (e.aktion === "angelegt") {
    if (e.bereich === "abwesenheit") {
      const art = ART_LABEL[n.art as keyof typeof ART_LABEL] ?? "Eintrag";
      const tage = n.werktage != null ? `, ${wert("werktage", n.werktage)} Tage` : "";
      const nachtrag = n.erfasst_von || n.erfasstVon ? " (nachgetragen)" : "";
      return `${art} ${zeitraum(n)}${tage} angelegt, ${wert("status", n.status)}${nachtrag}`;
    }
    if (e.bereich === "anspruch") return `Urlaubskonto ${e.ref ?? ""} angelegt: Anspruch ${wert("tage", n.tage)}, Übertrag ${wert("uebertrag", n.uebertrag)}`.replace("  ", " ");
    if (e.bereich === "arbeitszeit") {
      const ab = e.ref ? ` ab ${formatDate(e.ref)}` : "";
      return `Arbeitszeitmodell${ab}: ${wert("arbeitstage", n.arbeitstage)}, Vertragsurlaub ${wert("urlaub_vertrag", n.urlaub_vertrag ?? n.urlaubVertrag)}`;
    }
    return `Jahresübersicht ${n.jahr ?? ""} bestätigt`.trim();
  }
  if (e.bereich === "konto") return n.urlaubskonto === false ? "Aus dem Urlaubsbereich genommen (kein Urlaubskonto)" : "In den Urlaubsbereich aufgenommen";
  const alt = e.alt ?? {};
  const teile = Object.keys(n)
    .filter((k) => !STILL.has(k))
    .map((k) => `${FELD[k] ?? k}: ${wert(k, alt[k])} → ${wert(k, n[k])}`);
  const was = { abwesenheit: "Eintrag", anspruch: `Urlaubskonto ${e.ref ?? ""}`.trim(), arbeitszeit: e.ref ? `Arbeitszeitmodell ab ${formatDate(e.ref)}` : "Arbeitszeitmodell", freigabe: "Bestätigung", konto: "Urlaubskonto" }[e.bereich];
  return teile.length ? `${was} geändert: ${teile.join(", ")}` : `${was} geändert`;
}
