// Die Karte nach der Skizze der Inhaber (25.11.2026): @Zugehörigkeit · Name · LinkedIn-Link – und seit 01.12.2026 darunter das
// Follow-up (Mike: „Hat Interesse“ und „Kein Interesse“ „komplett entfernen, weil das nimmt so viel Platz“). Verschoben wird die
// Karte durch Ziehen oder im Lead-Blatt (Feld „Liste“).
// Klick auf die Karte öffnet das Lead-Blatt: der Name ist der echte Knopf, seine Klickfläche (::after) liegt über der ganzen Karte;
// Link und Follow-up liegen darüber und tragen `data-kein-ziehen` (sie starten weder ein Ziehen noch öffnen sie das Blatt).
// Ist das Follow-up heute fällig oder überfällig, trägt die Karte links eine farbige Kante – beim Blick aufs Board sofort zu sehen.
import { useDraggable } from '@dnd-kit/core'
import { useCallback, useEffect, useRef } from 'react'
import { Avatar } from '@/components/ui/Avatar'
import { cn } from '@/components/ui/cn'
import type { BoardKarte } from '@/data/board'
import { anzeigeName } from '@/lib/mitglied'
import { linkedinHref } from '@/lib/url'
import type { Tag } from '@/lib/zeit'
import type { Member } from '@/types/domain'
import { followupStand, type FollowupStand } from './followup'
import { FollowupKnopf } from './FollowupKnopf'
import { kartenName } from './logik'

// Innen liegender Schatten statt eines Rahmens: er folgt der Rundung der Karte und verschiebt den Inhalt nicht
const KANTE: Partial<Record<FollowupStand, string>> = {
  heute: 'inset-shadow-[3px_0_0_0_var(--color-signal)]',
  ueberfaellig: 'inset-shadow-[3px_0_0_0_var(--color-overdue)]',
}

type FlaecheProps = {
  karte: BoardKarte
  member: Member | null | undefined
  /** Heutiger Berliner Kalendertag – daran misst sich das Follow-up. */
  heute: Tag
  onOeffnen?: (id: string) => void
  onFollowup?: (karte: BoardKarte, am: Tag | null) => void
  className?: string
}

/** Aussehen der Karte ohne Zieh-Logik – auch das Bild unter dem Zeiger beim Ziehen (dann ohne Funktionen). */
export function KartenFlaeche({ karte, member, heute, onOeffnen, onFollowup, className }: FlaecheProps) {
  const name = kartenName(karte)
  const href = linkedinHref(karte.linkedin_url)
  const stand = followupStand(karte.board_followup_am, heute)
  const faellig = stand === 'heute' || stand === 'ueberfaellig'
  return (
    <div
      data-faellig={faellig ? stand : undefined}
      className={cn(
        'bg-surface shadow-card relative touch-manipulation rounded-md p-3 select-none [-webkit-touch-callout:none]',
        KANTE[stand],
        className,
      )}
    >
      <div className="text-small text-ink-2 flex h-[22px] min-w-0 items-center gap-2">
        <span aria-hidden className="inline-flex">
          <Avatar member={member ?? null} groesse={22} />
        </span>
        {member ? <span className="truncate">@{anzeigeName(member)}</span> : null}
      </div>
      <h3 className="mt-2">
        <button
          type="button"
          // Nur der erste Klick zählt: Schließt eine Wahl das Follow-up-Popover, träfe der zweite Klick eines Doppelklicks
          // sonst die Karte darunter und öffnete ihr Blatt (ebenso beim Link und beim Follow-up-Knopf)
          onClick={(e) => {
            if (e.detail <= 1) onOeffnen?.(karte.id)
          }}
          className="text-ink-bright block w-full text-left text-[16px] leading-[1.35] font-semibold after:absolute after:inset-0 after:rounded-md"
        >
          {/* Lange Namen laufen in eine zweite Zeile statt mit „…“ zu enden – ohne Tooltip über der ganzen Karte. In schmalen
              Listen (fünf im Raster bei 1280 px: innen 171 px) dürfen es drei Zeilen sein. */}
          <span className="line-clamp-2 [overflow-wrap:anywhere] @max-[200px]:line-clamp-3">{name}</span>
        </button>
      </h3>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          data-kein-ziehen
          onClick={(e) => {
            if (e.detail > 1) e.preventDefault()
          }}
          // Sichtbar 36 px hoch; die Trefferfläche reicht je 4 px darüber und darunter (44 px), ohne die Karte höher zu machen
          className="text-signal text-ui relative z-[1] -mx-1 mt-0.5 inline-flex h-9 items-center rounded-xs px-1 font-medium before:absolute before:inset-x-0 before:-inset-y-1 hover:underline"
        >
          LinkedIn-Profil
        </a>
      ) : null}
      <FollowupKnopf
        am={karte.board_followup_am}
        heute={heute}
        onSetzen={onFollowup ? (am) => onFollowup(karte, am) : undefined}
      />
    </div>
  )
}

type KarteProps = Required<Pick<FlaecheProps, 'onOeffnen' | 'onFollowup'>> &
  Pick<FlaecheProps, 'karte' | 'member' | 'heute'> & {
    /** Kurz hervorheben (gerade hinzugefügt bzw. „liegt schon in …“) und in Sicht holen. */
    hervorgehoben?: boolean
  }

export function Karte({ karte, member, heute, hervorgehoben, onOeffnen, onFollowup }: KarteProps) {
  // Bewusst ohne dnd-kit-`attributes` (role="button", tabIndex): die Karte enthält selbst Knöpfe. Mit der Tastatur führt
  // „Liste“ im Lead-Blatt zum selben Ziel.
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: karte.id })
  const knoten = useRef<HTMLLIElement | null>(null)
  const ref = useCallback(
    (el: HTMLLIElement | null) => {
      knoten.current = el
      setNodeRef(el)
    },
    [setNodeRef],
  )
  useEffect(() => {
    if (hervorgehoben) knoten.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [hervorgehoben])
  return (
    <li ref={ref} data-karte={karte.id} data-hervorgehoben={hervorgehoben || undefined} {...listeners}>
      <KartenFlaeche
        karte={karte}
        member={member}
        heute={heute}
        onOeffnen={onOeffnen}
        onFollowup={onFollowup}
        className={cn(
          'ease-brand transition-[box-shadow,opacity] duration-[var(--t-2)]',
          hervorgehoben && 'ring-signal ring-2',
          isDragging && 'opacity-40',
        )}
      />
    </li>
  )
}
