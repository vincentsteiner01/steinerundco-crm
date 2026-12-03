// Reine Helfer des Boards (25.11.2026): Name auf der Karte, Suche und Personen-Filter (beide filtern nur die Anzeige),
// Aufteilung auf die Listen. Die Reihenfolge kommt aus der Daten-Schicht (`board_seit desc`).
// 03.12.2026 (Mike: „Leads am besten nach Follow-up-Fälligkeit sortieren“, Vincent: in jeder Liste): Die Anzeige stellt Karten
// mit Follow-up nach vorn, das früheste zuerst (`nachFaelligkeit`) – gespeichert wird dafür nichts.
import type { BoardKarte } from '@/data/board'
import { PERSONEN } from '@/features/auth/personen'
import { anzeigeName, type NamensMitglied } from '@/lib/mitglied'
import { istTag } from '@/lib/zeit'
import { BOARD_LISTEN, type BoardListe } from './listen'

/** So viele Karten zeigt eine Liste zunächst; „Weitere anzeigen“ legt jeweils so viele nach. */
export const KARTEN_JE_SEITE = 50

/** Personen-Filter „Alle“. */
export const ALLE = 'alle'

export function kartenName(k: Pick<BoardKarte, 'full_name' | 'first_name' | 'last_name'>): string {
  return k.full_name?.trim() || [k.first_name, k.last_name].filter(Boolean).join(' ').trim() || 'Ohne Namen'
}

/** Für die Suche: klein und ohne Akzente/Umlautpunkte („muller“ findet „Müller“). */
const norm = (s: string | null | undefined): string =>
  (s ?? '').toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '')

export type BoardFilter = {
  suche: string
  /** Mitglieds-ID oder `ALLE`. */
  person: string
}

/** Suche über Name und Firma (jedes Wort muss vorkommen), dazu der Personen-Filter. */
export function filtereKarten(karten: readonly BoardKarte[], f: BoardFilter): BoardKarte[] {
  const worte = norm(f.suche).split(/\s+/).filter(Boolean)
  if (worte.length === 0 && f.person === ALLE) return [...karten]
  return karten.filter((k) => {
    if (f.person !== ALLE && k.owner_id !== f.person) return false
    if (worte.length === 0) return true
    const text = norm(`${kartenName(k)} ${k.company_name ?? ''}`)
    return worte.every((w) => text.includes(w))
  })
}

/**
 * Reihenfolge der Anzeige: zuerst die Karten mit Follow-up, das früheste oben (überfällig, dann heute, dann die kommenden),
 * danach die Karten ohne Follow-up. Bei gleichem Tag und unter den Karten ohne Follow-up bleibt die gelieferte Reihenfolge
 * (zuletzt hineingekommen oben).
 */
export function nachFaelligkeit(karten: readonly BoardKarte[]): BoardKarte[] {
  const tag = (k: BoardKarte): string | null => (istTag(k.board_followup_am) ? k.board_followup_am : null)
  // Array.prototype.sort ist stabil: gleiche Tage und die Karten ohne Follow-up behalten ihre Reihenfolge
  return [...karten].sort((a, b) => {
    const ta = tag(a)
    const tb = tag(b)
    if (ta === tb) return 0
    if (ta === null) return 1
    if (tb === null) return -1
    return ta < tb ? -1 : 1
  })
}

/** Aufteilung auf die Listen; die Reihenfolge der Karten bleibt. */
export function nachListen(karten: readonly BoardKarte[]): Record<BoardListe, BoardKarte[]> {
  const out = Object.fromEntries(BOARD_LISTEN.map((l) => [l.key, [] as BoardKarte[]])) as Record<
    BoardListe,
    BoardKarte[]
  >
  for (const k of karten) out[k.board_liste]?.push(k)
  return out
}

/** Mitglieder in der Reihenfolge des Auftrags (Vincent · Mike), Unbekannte dahinter nach Name. */
export function sortiereMitglieder<M extends NamensMitglied>(members: readonly M[] | null | undefined): M[] {
  const rang = (m: M): number => {
    const i = PERSONEN.findIndex((p) => p.name === anzeigeName(m))
    return i < 0 ? PERSONEN.length : i
  }
  return [...(members ?? [])].sort((a, b) => rang(a) - rang(b) || anzeigeName(a).localeCompare(anzeigeName(b), 'de'))
}
