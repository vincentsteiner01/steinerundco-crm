// Formular-Logik des Lead-Blatts (25.11.2026): Startwerte aus dem Lead, Prüfung und der Patch fürs Speichern.
// Gespeichert wird nur, was die Person geändert hat (Vergleich mit dem Stand beim Öffnen) – ändert die andere Person
// inzwischen die Notiz, überschreibt ein Speichern der Zugehörigkeit sie nicht.
// 03.12.2026: dazu „Angeschrieben am“ (Mike: „volle Kontrolle … was in den KPIs steht“; Vincent: „auch nachträglich änderbar“)
// und die Liste „Wiedervorlage“, in der der Server das Follow-up auf den Tag in drei Monaten setzt.
import type { KartePatch } from '@/data/board'
import { linkedinProfilLink } from '@/lib/url'
import type { Tag } from '@/lib/zeit'
import type { Lead, Salutation } from '@/types/domain'
import { wiedervorlageTag } from './followup'
import { istBoardListe, type BoardListe } from './listen'

export type BlattWerte = {
  first_name: string
  last_name: string
  salutation: Salutation
  company_name: string
  linkedin_url: string
  owner_id: string | null
  /** `null` = liegt nicht auf dem Board (alle Leads von vor dem Neustart). */
  board_liste: BoardListe | null
  /** Der benutzte Leitfaden; `null` = nicht angegeben. */
  board_leitfaden_id: string | null
  /** Tag des Follow-ups (`YYYY-MM-DD`); `null` = keins. */
  board_followup_am: string | null
  /** Der Tag, an dem die Person angeschrieben wurde (`YYYY-MM-DD`); `null` = nicht auf dem Board oder Feld geleert. */
  board_angeschrieben_am: string | null
  notes: string
}

type BlattLead = Pick<
  Lead,
  | 'first_name'
  | 'last_name'
  | 'salutation'
  | 'company_name'
  | 'linkedin_url'
  | 'owner_id'
  | 'board_liste'
  | 'board_leitfaden_id'
  | 'board_followup_am'
  | 'board_angeschrieben_am'
  | 'notes'
>

export function blattWerte(lead: BlattLead): BlattWerte {
  return {
    first_name: lead.first_name ?? '',
    last_name: lead.last_name ?? '',
    salutation: lead.salutation,
    company_name: lead.company_name ?? '',
    linkedin_url: lead.linkedin_url ?? '',
    owner_id: lead.owner_id,
    board_liste: istBoardListe(lead.board_liste) ? lead.board_liste : null,
    board_leitfaden_id: lead.board_leitfaden_id ?? null,
    board_followup_am: lead.board_followup_am ?? null,
    board_angeschrieben_am: lead.board_angeschrieben_am ?? null,
    notes: lead.notes ?? '',
  }
}

const text = (s: string): string | null => s.trim() || null

export type BlattFehler = { name?: string; link?: string; angeschrieben?: string }

/** Derselbe Satz in „Lead hinzufügen“ und im Lead-Blatt. */
export const KEIN_PROFIL_LINK = 'Das ist kein LinkedIn-Profil-Link – er muss linkedin.com/in/… enthalten'
/** Ebenso: „Angeschrieben am“ ohne Datum und mit einem Tag nach heute (Wortlaut der Datenbank). */
export const DATUM_FEHLT = 'Bitte ein Datum wählen'
export const ANGESCHRIEBEN_IN_ZUKUNFT = 'Der Tag des Anschreibens liegt in der Zukunft'

/**
 * Wortlaut wie in der Datenbank (crm.board_karte_anlegen), damit Anlegen und Bearbeiten gleich klingen. Mit `heute` wird auch
 * geprüft, dass „Angeschrieben am“ nicht in der Zukunft liegt.
 */
export function pruefeBlatt(basis: BlattWerte, w: BlattWerte, heute?: Tag): BlattFehler {
  const fehler: BlattFehler = {}
  if (!text(w.first_name) && !text(w.last_name) && !text(w.linkedin_url)) fehler.name = 'Bitte einen Namen eingeben'
  const link = text(w.linkedin_url)
  // Nur ein geänderter Link wird geprüft: alte Leads tragen teils Firmen- oder Sales-Navigator-Links, die bleiben dürfen.
  // Geprüft wird hier, vor dem Speichern – ein Link mit Anhang (/overlay/contact-info/) ist ein Profil-Link (blattPatch).
  if (link && link !== text(basis.linkedin_url) && !linkedinProfilLink(link)) fehler.link = KEIN_PROFIL_LINK
  // Ebenso „Angeschrieben am“: nur ein geändertes Feld wird geprüft – leer darf es nicht werden
  const am = w.board_angeschrieben_am
  if (w.board_liste !== null && am !== basis.board_angeschrieben_am) {
    if (!am) fehler.angeschrieben = DATUM_FEHLT
    else if (heute && am > heute) fehler.angeschrieben = ANGESCHRIEBEN_IN_ZUKUNFT
  }
  return fehler
}

/**
 * Kann die Karte nach dem Speichern ein Follow-up tragen? Nicht ohne Liste – und nicht, wenn sie mit diesem Speichern nach
 * „Verloren“ wandert: der Server leert es dabei (Migration 34). Das Blatt blendet das Feld dann aus.
 */
export function followupMoeglich(basis: BlattWerte, w: BlattWerte): boolean {
  if (w.board_liste === null) return false
  return w.board_liste !== 'verloren' || basis.board_liste === 'verloren'
}

/**
 * Das Follow-up, das die Karte nach dem Speichern trägt – so zeigt es das Blatt. Wandert die Karte mit diesem Speichern nach
 * „Wiedervorlage“ und hat niemand das Follow-up angefasst, setzt der Server den Tag in drei Monaten (außer es steht schon ein
 * späterer da). Wer im Blatt selbst einen Tag wählt, bekommt genau den.
 */
export function followupNachSpeichern(basis: BlattWerte, w: BlattWerte, heute: Tag): string | null {
  const am = w.board_followup_am
  if (w.board_liste !== 'wiedervorlage' || basis.board_liste === 'wiedervorlage') return am
  if (am !== basis.board_followup_am) return am
  const inDreiMonaten = wiedervorlageTag(heute)
  return am === null || am < inDreiMonaten ? inDreiMonaten : am
}

/** Nur die geänderten Felder. Leere Texte werden `null`. Ein Listenwechsel setzt `board_seit` auf dem Server neu. */
export function blattPatch(basis: BlattWerte, w: BlattWerte): KartePatch {
  const p: KartePatch = {}
  if (text(w.first_name) !== text(basis.first_name)) p.first_name = text(w.first_name)
  if (text(w.last_name) !== text(basis.last_name)) p.last_name = text(w.last_name)
  if (w.salutation !== basis.salutation) p.salutation = w.salutation
  if (text(w.company_name) !== text(basis.company_name)) p.company_name = text(w.company_name)
  // Gespeichert wird nur der saubere Profil-Link, ohne Anhang hinter dem Namen – alles andere lehnt die Datenbank ab.
  // (Kein Profil-Link: pruefeBlatt hält das Speichern auf; als ungespeicherte Änderung zählt die Eingabe trotzdem.)
  const link = text(w.linkedin_url)
  if (link !== text(basis.linkedin_url)) p.linkedin_url = link ? (linkedinProfilLink(link) ?? link) : null
  if (w.owner_id !== basis.owner_id) p.owner_id = w.owner_id
  if (w.board_liste !== basis.board_liste) p.board_liste = w.board_liste
  if (w.board_leitfaden_id !== basis.board_leitfaden_id) p.board_leitfaden_id = w.board_leitfaden_id
  if (followupMoeglich(basis, w) && w.board_followup_am !== basis.board_followup_am) {
    p.board_followup_am = w.board_followup_am
  }
  // „Angeschrieben am“ gibt es nur auf dem Board. (Geleert: pruefeBlatt hält das Speichern auf; als Änderung zählt es trotzdem.)
  if (w.board_liste !== null && w.board_angeschrieben_am !== basis.board_angeschrieben_am) {
    p.board_angeschrieben_am = w.board_angeschrieben_am
  }
  if (text(w.notes) !== text(basis.notes)) p.notes = text(w.notes)
  return p
}
