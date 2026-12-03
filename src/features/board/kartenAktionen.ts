// Verschieben und Entfernen mit „Rückgängig“ (25.11.2026). Der Toast erscheint erst, wenn die Datenbank zugestimmt hat –
// scheitert der Zug, rollt die Daten-Schicht die Karte zurück und zeigt den Fehler. „Rückgängig“ stellt Liste UND Zeitstempel
// wieder her (`board_seit`), damit die Karte an ihrer alten Stelle liegt und nicht oben einsortiert wird.
// 01.12.2026: Ein Zug nach „Verloren“ oder vom Board leert das Follow-up (Server) – „Rückgängig“ gibt den alten Tag wieder mit.
// 03.12.2026: Dasselbe gilt für „Wiedervorlage“ (der Server setzt dort den Tag in drei Monaten). Die Regel allgemein: Hat der
// Zug das Follow-up verändert, stellt „Rückgängig“ den alten Stand wieder her – auch „keines“. Ebenso, wenn die Karte zurück
// nach „Wiedervorlage“ oder „Verloren“ geht: dort setzte der Server das Follow-up sonst neu. In allen anderen Fällen bleibt es
// beim Zurücknehmen unberührt – wer nach dem Zug ein neues eingetragen hat, behält es.
import { useCallback } from 'react'
import { toastUndo } from '@/components/toast'
import { useKarteVerschieben, type KarteVerschieben } from '@/data/board'
import { listenTitel, type BoardListe } from './listen'

// 26.11.2026: Züge zählen in der Reihenfolge der Klicks, nicht der Antworten. Überholt die Antwort des zweiten Zugs die des
// ersten, ersetzte der Toast des ersten sonst den des zweiten – „Rückgängig“ nähme dann den älteren Zug zurück. Für die ganze
// App gezählt (Board und Lead-Blatt teilen sich den einen Rückgängig-Toast).
let zugNr = 0
let gezeigterZug = 0

/** In diesen Listen setzt der Server das Follow-up selbst, wenn eine Karte hineinkommt. */
const serverSetztFollowup = (liste: BoardListe | null): boolean => liste === 'wiedervorlage' || liste === 'verloren'

/** Wo die Karte vor dem Zug lag und welches Follow-up sie trug – mehr braucht „Rückgängig“ nicht. */
export type KartenStand = {
  id: string
  board_liste: BoardListe | null
  board_seit: string | null
  board_followup_am?: string | null
}

export function useKartenAktionen() {
  const { mutateAsync } = useKarteVerschieben()

  const lege = useCallback(
    (karte: KartenStand, ziel: BoardListe | null, text: string) => {
      const alt: KarteVerschieben = { id: karte.id, liste: karte.board_liste, seit: karte.board_seit }
      const followupVorher = karte.board_followup_am ?? null
      const zurueck = () =>
        mutateAsync(alt).then(
          () => {},
          () => {},
        )
      const nr = ++zugNr
      void mutateAsync({ id: karte.id, liste: ziel }).then(
        (nachher) => {
          // Was der Zug aus dem Follow-up gemacht hat: „Verloren“ und das Entfernen leeren es, sonst steht es in der Zeile,
          // die der Server zurückgibt („Wiedervorlage“: der Tag in drei Monaten).
          const followupNachher =
            ziel === null || ziel === 'verloren' ? null : nachher ? nachher.board_followup_am : followupVorher
          if (followupNachher !== followupVorher || serverSetztFollowup(karte.board_liste)) {
            alt.followupAm = followupVorher
          }
          // Steht schon der Toast eines jüngeren Zugs, bleibt er stehen. Scheiterte der jüngere, erscheint dieser hier.
          if (nr < gezeigterZug) return
          gezeigterZug = nr
          toastUndo(text, zurueck)
        },
        () => {}, // Fehlermeldung und Zurückrollen: useKarteVerschieben
      )
    },
    [mutateAsync],
  )

  /** Karte in eine andere Liste legen (Ziehen). Gleiche Liste = nichts. */
  const verschiebe = useCallback(
    (karte: KartenStand, ziel: BoardListe) => {
      if (karte.board_liste === ziel) return
      // kurz genug für eine Zeile im Toast (360 px) neben „Rückgängig“ – auch beim längsten Titel „Gespräch vereinbart“
      lege(karte, ziel, `Jetzt in „${listenTitel(ziel)}“.`)
    },
    [lege],
  )

  /** Karte vom Board nehmen – der Lead bleibt gespeichert, nichts wird gelöscht. */
  const entferne = useCallback((karte: KartenStand) => lege(karte, null, 'Karte entfernt.'), [lege])

  return { verschiebe, entferne }
}
