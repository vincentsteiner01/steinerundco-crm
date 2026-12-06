// Ansicht des Boards (06.12.2026, Wunsch von Mike: „Ich möchte als Standard nur meine sehen“): Das Board merkt sich auf diesem
// Gerät, welche Zugehörigkeit zuletzt gewählt war – wer einmal auf seinen Namen klickt, sieht beim nächsten Öffnen wieder
// seine Karten. „Alle“ wird nicht gemerkt (das ist der Stand ohne Merkzettel).
const SCHLUESSEL = 'crm:board:person'

/** Die zuletzt gewählte Zugehörigkeit (Mitglieds-ID, dieses Gerät); `null`, wenn „Alle“ gilt. */
export function gemerktePerson(): string | null {
  try {
    return window.localStorage.getItem(SCHLUESSEL)
  } catch {
    return null
  }
}

export function merkePerson(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(SCHLUESSEL, id)
    else window.localStorage.removeItem(SCHLUESSEL)
  } catch {
    // privates Fenster o. Ä.: dann wird eben nichts gemerkt
  }
}
