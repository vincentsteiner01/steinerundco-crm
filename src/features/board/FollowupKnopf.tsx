// Follow-up-Zeile der Karte (01.12.2026, Mike: „Unter dem LinkedIn-Profil würde ich das Follow-up hinschreiben … und einfach die
// Möglichkeit geben, Follow-ups einzutragen“). Ein Knopf über die Kartenbreite: leise „Follow-up eintragen“, sonst der Satz mit
// dem Tag – heute fällig in der Signalfarbe, überfällig in Orange. Ein Klick öffnet ein kleines Popover mit großen Flächen:
// drei schnelle Tage, ein Datum und – wenn eines eingetragen ist – „Erledigt“. Jede Wahl schließt das Popover.
import { Check } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '@/components/ui/cn'
import { Input } from '@/components/ui/Input'
import { Popover } from '@/components/ui/Popover'
import { istTag, type Tag } from '@/lib/zeit'
import { FOLLOWUP_SCHNELL, followupStand, followupTag, followupText, type FollowupStand } from './followup'

const AUSSEHEN: Record<FollowupStand, string> = {
  keins: 'text-ink-3 hover:bg-surface-hover hover:text-ink',
  offen: 'text-ink-2 hover:bg-surface-hover hover:text-ink',
  heute: 'bg-signal-tint text-signal font-semibold',
  ueberfaellig: 'bg-overdue-tint text-overdue font-semibold',
}

// Ohne Textfarbe: die setzt jede Fläche selbst (zwei Farbklassen am selben Knopf – welche gewinnt, entscheidet das Stylesheet)
const FLAECHE =
  'hover:bg-surface-hover ease-brand flex h-11 w-full items-center gap-2 rounded-sm px-3 text-left text-[15px] font-medium transition-[background] duration-[var(--t-1)]'

type Props = {
  /** Tag des Follow-ups (`YYYY-MM-DD`) oder `null`. */
  am: string | null
  heute: Tag
  /** Ohne Funktion (Bild der Karte beim Ziehen) bleibt es bei der Zeile. */
  onSetzen?: (am: Tag | null) => void
}

export function FollowupKnopf({ am, heute, onSetzen }: Props) {
  const titelId = useId()
  const [offen, setOffen] = useState(false)
  // Aus dem Kalender gewählt, gilt ein Datum sofort. Mit der Tastatur getippt, entsteht es Ziffer für Ziffer („1“ ist schon der
  // 01.) – dann gilt es erst mit Enter oder wenn das Popover zugeht (Klick daneben, Tab hinaus), wie in jedem Formular.
  // Esc und die Wahl einer anderen Fläche verwerfen es.
  const feld = useRef<HTMLInputElement | null>(null)
  const getippt = useRef(false)
  const stand = followupStand(am, heute)

  const waehle = (neu: Tag | null) => {
    getippt.current = false
    setOffen(false)
    if (neu !== am) onSetzen?.(neu)
  }
  const uebernimm = (wert: string | undefined) => {
    if (istTag(wert) && wert >= heute) waehle(wert)
  }
  const taste = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      uebernimm(e.currentTarget.value)
    } else if (e.key !== 'Tab' && e.key !== 'Escape') getippt.current = true
  }
  // Am Fenster und in der Einfangphase: Das Popover schließt sich auf Esc über einen eigenen Zuhörer am Dokument – dieser hier
  // ist vorher an der Reihe, sonst gälte das getippte Datum auch nach Esc.
  useEffect(() => {
    if (!offen) return
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') getippt.current = false
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [offen])

  const knopf = (
    <button
      type="button"
      data-kein-ziehen
      data-followup={stand}
      // Der zweite Klick eines Doppelklicks schließt das Popover nicht gleich wieder
      onClick={(e) => {
        if (e.detail > 1) e.preventDefault()
      }}
      className={cn(
        // Text bündig mit Name und Link; die Fläche reicht je 6 px darüber hinaus. Sichtbar mindestens 32 px hoch – die
        // Trefferfläche (::before) reicht bis zur Unterkante der Karte: 44 px, ohne die Karte höher zu machen.
        'text-small relative z-[1] -mx-1.5 mt-1 flex min-h-8 w-[calc(100%+12px)] items-center rounded-sm px-1.5 py-1.5 text-left leading-[1.3] [overflow-wrap:anywhere]',
        'ease-brand transition-[background,color] duration-[var(--t-1)] before:absolute before:inset-x-0 before:top-0 before:-bottom-3',
        AUSSEHEN[stand],
      )}
    >
      {followupText(am, heute)}
    </button>
  )
  if (!onSetzen) return knopf

  return (
    <Popover
      offen={offen}
      onOpenChange={(o) => {
        if (!o && getippt.current) uebernimm(feld.current?.value)
        getippt.current = false
        setOffen(o)
      }}
      trigger={knopf}
      className="w-[232px]"
    >
      <div role="group" aria-labelledby={titelId} className="grid gap-0.5">
        <p id={titelId} className="text-small text-ink-2 px-3 pt-1.5 pb-1 font-medium">
          Follow-up
        </p>
        {FOLLOWUP_SCHNELL.map((s) => (
          <button
            key={s.key}
            type="button"
            className={cn(FLAECHE, 'text-ink')}
            onClick={() => waehle(followupTag(heute, s.tage))}
          >
            {s.label}
          </button>
        ))}
        <div className="px-1 py-1">
          <Input
            ref={feld}
            type="date"
            groesse="L"
            aria-label="Datum"
            min={heute}
            defaultValue={am ?? ''}
            onKeyDown={taste}
            onChange={(e) => {
              if (!getippt.current) uebernimm(e.target.value)
            }}
          />
        </div>
        {am ? (
          <div className="border-line mt-0.5 border-t pt-1">
            <button type="button" className={cn(FLAECHE, 'text-done')} onClick={() => waehle(null)}>
              <Check size={18} strokeWidth={2} aria-hidden />
              Erledigt
            </button>
          </div>
        ) : null}
      </div>
    </Popover>
  )
}
