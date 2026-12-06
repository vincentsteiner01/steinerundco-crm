// Leads als Board wie Trello (25.11.2026, Neustart als einfaches CRM): die Listen nebeneinander, jede Karte ein Lead.
// Karten wechseln die Liste durch Ziehen (oder im Lead-Blatt); nach jedem Zug ein Toast mit „Rückgängig“.
// 01.12.2026 (Mike: „Bei wem ist heute fällig? Den schreibe ich dann einfach noch mal an.“): Jede Karte trägt ihr Follow-up, und
// „Heute fällig“ im Kopf zeigt nur die Karten, deren Follow-up heute oder früher fällig ist – zusammen mit Suche und Zugehörigkeit.
// 03.12.2026 (Mike): fünfte Liste „Wiedervorlage“, und in jeder Liste stehen die Karten nach Fälligkeit ihres Follow-ups
// (`nachFaelligkeit` – reine Anzeige; ein neues Follow-up oder ein Zug rückt die Karte sofort an ihre Stelle).
// Ab 1280 px stehen die fünf Listen im Raster, darunter als quer scrollende Reihe, die einrastet (Telefon: eine Liste je Wisch).
// Klick auf eine Karte setzt `?lead=<id>` als neuen Verlaufseintrag (Zurück schließt das Blatt) – das Lead-Blatt rendert die
// Hülle (LeadOutlet), nicht diese Seite.
import { DndContext, DragOverlay, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { toast } from '@/components/toast'
import { Button } from '@/components/ui/Button'
import { cn } from '@/components/ui/cn'
import { Input } from '@/components/ui/Input'
import { Segment } from '@/components/ui/Segment'
import { useBoardKarten, useFollowupSetzen, type BoardKarte, type KarteAngelegt } from '@/data/board'
import { useMeId, useMembers } from '@/data/members'
import { anzeigeName } from '@/lib/mitglied'
import { useHeute } from '@/lib/useHeute'
import { useIstTelefon } from '@/lib/useMediaQuery'
import type { Tag } from '@/lib/zeit'
import type { Member } from '@/types/domain'
import { istFaellig } from './followup'
import { KartenFlaeche } from './Karte'
import { useKartenAktionen } from './kartenAktionen'
import { LeadHinzufuegen } from './LeadHinzufuegen'
import { gemerktePerson, merkePerson } from './ansicht'
import { Liste } from './Liste'
import { BOARD_LISTEN, listenTitel } from './listen'
import { ALLE, filtereKarten, kartenName, nachFaelligkeit, nachListen, sortiereMitglieder } from './logik'
import { useBoardHoehe } from './useBoardHoehe'
import { BLATT_IM_VERLAUF } from './verlauf'
import { kollision, useZiehSensoren, zielListe } from './ziehen'

/** So lange bleibt eine Karte hervorgehoben (gerade hinzugefügt bzw. „liegt schon in …“). */
const HERVORHEBEN_MS = 2500
const BOARD_AUTOSCROLL = { acceleration: 2, threshold: { x: 0.08, y: 0.2 } }

export function Component() {
  const { data: karten, isPending, isError, refetch } = useBoardKarten()
  const { data: alleMitglieder } = useMembers()
  const meId = useMeId()
  const telefon = useIstTelefon()
  const [params, setParams] = useSearchParams()
  const { state: verlaufState } = useLocation()
  const [suche, setSuche] = useState('')
  // Die zuletzt gewählte Zugehörigkeit gilt beim nächsten Öffnen wieder (dieses Gerät) – siehe ansicht.ts
  const [gewaehlt, setPerson] = useState<string>(() => gemerktePerson() ?? ALLE)
  const [nurFaellig, setNurFaellig] = useState(false)
  const [dialog, setDialog] = useState(false)
  const [hervorgehoben, setHervorgehoben] = useState<string | null>(null)
  const [gezogen, setGezogen] = useState<BoardKarte | null>(null)
  const { verschiebe } = useKartenAktionen()
  const { mutate: setzeFollowup } = useFollowupSetzen()
  // läuft über Mitternacht mit: was gestern „morgen fällig“ war, ist heute fällig
  const heute = useHeute()
  const sensoren = useZiehSensoren()
  const board = useRef<HTMLDivElement | null>(null)
  const hoehe = useBoardHoehe(board, isError)

  const members = useMemo(
    () => sortiereMitglieder(alleMitglieder).filter((m): m is Member & { id: string } => !!m.id),
    [alleMitglieder],
  )
  // Eine gemerkte Person, die es nicht mehr gibt, würde das Board leer zeigen – dann gilt „Alle“
  const person = gewaehlt !== ALLE && members.length > 0 && !members.some((m) => m.id === gewaehlt) ? ALLE : gewaehlt
  const waehlePerson = (p: string) => {
    setPerson(p)
    merkePerson(p === ALLE ? null : p)
  }
  const passend = useMemo(() => filtereKarten(karten ?? [], { suche, person }), [karten, suche, person])
  // Die Zahl am Umschalter ist genau das, was er zeigt: fällige Karten nach Suche und Zugehörigkeit
  const faellige = useMemo(() => passend.filter((k) => istFaellig(k.board_followup_am, heute)), [passend, heute])
  const listen = useMemo(
    () => nachListen(nachFaelligkeit(nurFaellig ? faellige : passend)),
    [nurFaellig, faellige, passend],
  )
  const gefiltert = suche.trim() !== '' || person !== ALLE || nurFaellig

  const oeffne = useCallback(
    (id: string) => {
      const p = new URLSearchParams(params)
      const schonOffen = p.has('lead')
      p.set('lead', id)
      // Neuer Verlaufseintrag, damit „Zurück“ das Blatt schließt. Steht schon ein Lead in der Adresse, wird er nur ersetzt –
      // sonst lägen zwei Blätter übereinander im Verlauf.
      setParams(p, schonOffen ? { replace: true, state: verlaufState } : { state: BLATT_IM_VERLAUF })
    },
    [params, setParams, verlaufState],
  )

  useEffect(() => {
    if (!hervorgehoben) return
    const t = window.setTimeout(() => setHervorgehoben(null), HERVORHEBEN_MS)
    return () => window.clearTimeout(t)
  }, [hervorgehoben])

  const angelegt = (ergebnis: KarteAngelegt, name: string) => {
    // Die Karte soll zu sehen sein: Suche leeren, Personen-Filter nur lösen, wenn er sie verstecken würde (nur für jetzt –
    // die gemerkte Ansicht bleibt)
    setSuche('')
    if (person !== ALLE && ergebnis.owner_id !== person) setPerson(ALLE)
    const karte = karten?.find((k) => k.id === ergebnis.lead_id)
    // „Heute fällig“ bleibt nur an, wenn die Karte dort auch steht (eine neue Karte ist nie schon fällig)
    if (ergebnis.status !== 'schon_da' || !istFaellig(karte?.board_followup_am, heute)) setNurFaellig(false)
    setHervorgehoben(ergebnis.lead_id)
    if (ergebnis.status !== 'schon_da') return
    toast(`${karte ? kartenName(karte) : name} liegt schon in „${listenTitel(ergebnis.liste)}“.`)
  }

  const followup = useCallback(
    (karte: BoardKarte, am: Tag | null) => setzeFollowup({ id: karte.id, am }),
    [setzeFollowup],
  )

  const ziehStart = (e: DragStartEvent) => setGezogen(karten?.find((k) => k.id === e.active.id) ?? null)
  const ziehEnde = (e: DragEndEvent) => {
    const ziel = zielListe(e)
    if (gezogen && ziel) verschiebe(gezogen, ziel)
    setGezogen(null)
  }

  return (
    <div className="flex min-w-0 flex-col">
      {/* Unter 1280 px rutschen Suche und Filter in eine zweite Zeile – der blaue Knopf bleibt immer oben rechts. Am Telefon
          steht die Suche in voller Breite, die zwei Filter darunter: nebeneinander hätten die drei in 343 px keinen Platz. */}
      <header className="flex flex-wrap items-center gap-3 pt-7 pb-5 max-md:pt-5 max-md:pb-4">
        <h1 className="headline mr-auto">Leads</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-3 max-xl:order-last max-xl:w-full">
          <div className="min-w-0 max-md:w-full md:w-52">
            <Input
              type="search"
              groesse={telefon ? 'L' : 'M'}
              aria-label="Suchen"
              placeholder="Suchen"
              autoComplete="off"
              value={suche}
              onChange={(e) => setSuche(e.target.value)}
            />
          </div>
          <Segment
            ariaLabel="Zugehörigkeit"
            className="min-w-0 max-md:h-11!"
            wert={person}
            onChange={waehlePerson}
            optionen={[
              { key: ALLE, label: 'Alle' },
              ...members.map((m) => ({ key: m.id, label: anzeigeName(m, m.id) })),
            ]}
          />
          <button
            type="button"
            aria-pressed={nurFaellig}
            // vorgelesen mit Abstand zwischen Wort und Zahl („Heute fällig 3“)
            aria-label={faellige.length > 0 ? `Heute fällig ${faellige.length}` : undefined}
            onClick={() => setNurFaellig((an) => !an)}
            className={cn(
              // so hoch wie der Filter daneben (34 px, am Telefon 44 px)
              'flex h-[34px] flex-none items-center gap-1.5 rounded-sm border px-3 text-[13px] font-medium whitespace-nowrap max-md:h-11',
              'ease-brand transition-[background,border-color,color] duration-[var(--t-1)]',
              nurFaellig
                ? 'border-signal bg-signal-tint text-signal'
                : 'bg-surface-hover text-ink-2 hover:text-ink border-transparent',
            )}
          >
            Heute fällig
            {faellige.length > 0 ? (
              <span className="bg-signal text-signal-ink tnum inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[13px] leading-none font-semibold">
                {faellige.length}
              </span>
            ) : null}
          </button>
        </div>
        <Button variante="primary" groesse="L" icon={Plus} onClick={() => setDialog(true)}>
          Lead hinzufügen
        </Button>
      </header>
      {/* Derselbe Baustein wie auf Leitfäden und Team: ein Satz, ein großer Knopf, kein Tastenhinweis */}
      {isError ? (
        <div role="alert" className="grid justify-items-start gap-5 pb-5">
          <p className="text-body text-ink-2">Die Leads konnten nicht geladen werden.</p>
          <Button groesse="L" onClick={() => void refetch()}>
            Erneut versuchen
          </Button>
        </div>
      ) : null}
      <DndContext
        sensors={sensoren}
        collisionDetection={kollision}
        // Weiterscrollen am Rand gedrosselt (schmale Zone, langsam): Mit den dnd-kit-Vorgaben rutschte unter 1280 px beim
        // Verweilen eine andere Liste unter den Zeiger. Nicht abgeschaltet – am Telefon sind die hinteren Listen beim Ziehen
        // nur darüber erreichbar.
        autoScroll={BOARD_AUTOSCROLL}
        onDragStart={ziehStart}
        onDragEnd={ziehEnde}
        onDragCancel={() => setGezogen(null)}
      >
        <div
          ref={board}
          style={hoehe ? { height: hoehe } : undefined}
          className={cn(
            // Reihe bis an den Bildschirmrand (Seitenrand als Innenabstand), damit Karten beim Wischen nicht am Rand abgeschnitten wirken
            'flex gap-3 overflow-x-auto py-1',
            'max-xl:-mx-gutter max-xl:px-gutter max-xl:scroll-px-gutter max-xl:pb-3',
            // Beim Ziehen kein Einrasten: es kämpft sonst mit dem automatischen Weiterscrollen am Rand
            gezogen ? 'snap-none' : 'snap-x max-md:snap-mandatory',
            // 12 px zwischen den Listen auch im Raster: bei 1280 px Fensterbreite zählt für die Karten jeder Pixel
            'xl:grid xl:grid-cols-5 xl:grid-rows-[minmax(0,1fr)] xl:overflow-visible',
          )}
        >
          {BOARD_LISTEN.map((l) => (
            <Liste
              key={l.key}
              liste={l.key}
              titel={l.titel}
              karten={listen[l.key]}
              members={members}
              laedt={isPending}
              fehler={isError && !karten}
              gefiltert={gefiltert}
              hervorgehoben={hervorgehoben}
              heute={heute}
              onOeffnen={oeffne}
              onFollowup={followup}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {gezogen ? (
            <div inert className="shadow-float rotate-1 cursor-grabbing rounded-md">
              <KartenFlaeche karte={gezogen} member={members.find((m) => m.id === gezogen.owner_id)} heute={heute} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <LeadHinzufuegen offen={dialog} onOpenChange={setDialog} members={members} meId={meId} onAngelegt={angelegt} />
    </div>
  )
}
