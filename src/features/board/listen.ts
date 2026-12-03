// Die Listen des Boards (25.11.2026, Neustart als einfaches CRM). Reihenfolge = Reihenfolge auf dem Bildschirm.
// Gespeichert in crm.leads.board_liste; null heißt „nicht auf dem Board“ (alle Leads von vor dem Neustart).
// 03.12.2026 (Mike: „eine Spalte mit ‚Wiedervorlage‘ … für diejenigen, die einfach nicht geantwortet haben und denen wir Monate
// später nochmal schreiben können“): fünfte Liste. Wer eine Karte dorthin legt, bekommt vom Server ein Follow-up in drei Monaten.
export type BoardListe = 'angeschrieben' | 'gespraech' | 'im_geschaeft' | 'wiedervorlage' | 'verloren'

export const BOARD_LISTEN: readonly { key: BoardListe; titel: string }[] = [
  { key: 'angeschrieben', titel: 'Angeschrieben' },
  { key: 'gespraech', titel: 'Gespräch vereinbart' },
  { key: 'im_geschaeft', titel: 'Im Geschäft' },
  { key: 'wiedervorlage', titel: 'Wiedervorlage' },
  { key: 'verloren', titel: 'Verloren' },
]

const TITEL = new Map<string, string>(BOARD_LISTEN.map((l) => [l.key, l.titel]))

export function istBoardListe(wert: unknown): wert is BoardListe {
  return typeof wert === 'string' && TITEL.has(wert)
}

/** Titel einer Liste („Gespräch vereinbart“); unbekannte Werte kommen unverändert zurück. */
export function listenTitel(liste: string): string {
  return TITEL.get(liste) ?? liste
}
