// Follow-up an der Karte (01.12.2026, Mike: „Follow-up fällig in drei Tagen, eine Woche … Bei wem ist heute fällig? Den schreibe
// ich dann einfach noch mal an.“). Reine Helfer: der Satz auf der Karte, die Fälligkeit, die drei schnellen Tage und das Merken
// der letzten Wahl bei „Lead hinzufügen“. Ein Follow-up ist ein Berliner Kalendertag (`crm.leads.board_followup_am`, null = keins).
import { fmtDatum } from '@/lib/format'
import { rollToWeekday } from '@/lib/werktage'
import { istTag, tageDifferenz, tagPlus, type Tag } from '@/lib/zeit'

/** `keins` · `ueberfaellig` (vor heute) · `heute` · `offen` (liegt noch vor uns). */
export type FollowupStand = 'keins' | 'ueberfaellig' | 'heute' | 'offen'

export function followupStand(am: string | null | undefined, heute: Tag): FollowupStand {
  if (!istTag(am)) return 'keins'
  const tage = tageDifferenz(heute, am)
  return tage < 0 ? 'ueberfaellig' : tage === 0 ? 'heute' : 'offen'
}

/** Heute oder früher fällig – diese Karten zeigt „Heute fällig“. */
export function istFaellig(am: string | null | undefined, heute: Tag): boolean {
  const stand = followupStand(am, heute)
  return stand === 'heute' || stand === 'ueberfaellig'
}

/** Der Satz auf der Karte. Ab einem Jahr Abstand steht das Jahr dabei – „am 12.01.“ wäre sonst zweideutig. */
export function followupText(am: string | null | undefined, heute: Tag): string {
  if (!istTag(am)) return 'Follow-up eintragen'
  const tage = tageDifferenz(heute, am)
  if (tage === -1) return 'Follow-up überfällig seit gestern'
  if (tage < 0) return `Follow-up überfällig seit ${-tage} Tagen`
  if (tage === 0) return 'Follow-up heute fällig'
  if (tage === 1) return 'Follow-up morgen fällig'
  if (tage === 7) return 'Follow-up fällig in 1 Woche'
  if (tage === 14) return 'Follow-up fällig in 2 Wochen'
  if (tage < 14) return `Follow-up fällig in ${tage} Tagen`
  const datum = fmtDatum(am)
  return `Follow-up am ${tage < 365 ? datum.slice(0, 6) : datum}`
}

/** Die Auswahl bei „Lead hinzufügen“; die Zahl ist der Abstand in Kalendertagen. */
export type FollowupWahl = 'keins' | '3' | '7' | '14'

/** Die drei schnellen Flächen – auf der Karte, im Lead-Blatt und bei „Lead hinzufügen“. */
export const FOLLOWUP_SCHNELL: readonly { key: Exclude<FollowupWahl, 'keins'>; tage: number; label: string }[] = [
  { key: '3', tage: 3, label: 'In 3 Tagen' },
  { key: '7', tage: 7, label: 'In 1 Woche' },
  { key: '14', tage: 14, label: 'In 2 Wochen' },
]

/** Heute + `tage` Kalendertage; fällt der Tag auf Wochenende oder Feiertag, der nächste Werktag. */
export function followupTag(heute: Tag, tage: number): Tag {
  return rollToWeekday(tagPlus(heute, tage))
}

/** Der Tag zu einer Auswahl; `null` für „Keins“. */
export function followupAusWahl(wahl: FollowupWahl, heute: Tag): Tag | null {
  const schnell = FOLLOWUP_SCHNELL.find((s) => s.key === wahl)
  return schnell ? followupTag(heute, schnell.tage) : null
}

/** Welche schnelle Fläche ergibt genau diesen Tag? Sonst `null` (eigenes Datum oder schon ein paar Tage alt). */
export function schnellwahlVon(am: string | null, heute: Tag): Exclude<FollowupWahl, 'keins'> | null {
  return FOLLOWUP_SCHNELL.find((s) => followupTag(heute, s.tage) === am)?.key ?? null
}

const SCHLUESSEL = 'crm:board:followup'

/** Die beim letzten Anlegen gewählte Auswahl (dieses Gerät); „Keins“, wenn nichts gemerkt ist. */
export function letztesFollowup(): FollowupWahl {
  try {
    const gemerkt = window.localStorage.getItem(SCHLUESSEL)
    return FOLLOWUP_SCHNELL.find((s) => s.key === gemerkt)?.key ?? 'keins'
  } catch {
    return 'keins'
  }
}

export function merkeFollowup(wahl: FollowupWahl): void {
  try {
    if (wahl === 'keins') window.localStorage.removeItem(SCHLUESSEL)
    else window.localStorage.setItem(SCHLUESSEL, wahl)
  } catch {
    // privates Fenster o. Ä.: dann wird eben nichts gemerkt
  }
}
