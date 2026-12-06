// Board-Seite (25.11.2026) mit gemockten Daten-Hooks: Listen und Karte nach der Skizze der Inhaber, Verschieben durch Ziehen
// mit „Rückgängig“ (Liste, board_seit und – nach „Verloren“ – das Follow-up), Suche/Filter, „Weitere anzeigen“, Lead hinzufügen
// (neu · übernommen · schon da · Fehler), Klick auf die Karte setzt ?lead= als neuen Verlaufseintrag.
// 01.12.2026: keine Knöpfe „Hat Interesse“/„Kein Interesse“/„Im Geschäft“ mehr auf den Karten; dafür die Follow-up-Zeile mit
// Popover (setzen, ändern, „Erledigt“), die farbige Kante bei fälligen Karten und der Umschalter „Heute fällig“ mit Anzahl.
// 03.12.2026: fünfte Liste „Wiedervorlage“ (Zug dorthin, „Rückgängig“ mit altem Follow-up, „In 3 Monaten“), Karten nach
// Fälligkeit sortiert, „Angeschrieben am“ bei „Lead hinzufügen“.
// Die Uhr steht auf Dienstag, 01.12.2026. Nur erfundene Namen. Die Daten-Schicht selbst prüft daten.test.tsx.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardKarte } from '@/data/board'
import type { BoardListe } from './listen'

const V = 'member-v'
const M = 'member-m'
const SEIT = '2026-11-25T09:00:00+00:00'
/** Dienstag, 1. Dezember 2026, 10 Uhr in Berlin. */
const JETZT = new Date('2026-12-01T10:00:00+01:00')

const m = vi.hoisted(() => ({
  karten: [] as unknown[],
  vorlagen: [] as unknown[],
  laedt: false,
  fehler: false,
  refetch: vi.fn(),
  verschieben: vi.fn(),
  followup: vi.fn(),
  anlegen: vi.fn(),
  toast: vi.fn(),
  toastUndo: vi.fn(),
}))

vi.mock('@/data/board', () => ({
  useBoardKarten: () => ({
    data: m.laedt || m.fehler ? undefined : m.karten,
    isPending: m.laedt,
    isError: m.fehler,
    refetch: m.refetch,
  }),
  useKarteVerschieben: () => ({ mutateAsync: m.verschieben }),
  useFollowupSetzen: () => ({ mutate: m.followup }),
  useKarteAnlegen: () => ({ mutateAsync: m.anlegen, isPending: false }),
}))
vi.mock('@/data/templates', () => ({ useTemplates: () => ({ data: m.vorlagen }) }))
vi.mock('@/data/members', () => ({
  // absichtlich alphabetisch wie aus der Datenbank – die Seite zeigt Vincent · Mike
  useMembers: () => ({
    data: [
      { id: 'member-m', display_name: 'Mike', short_name: 'Mike', email: 'mike@beispiel.test' },
      { id: 'member-v', display_name: 'Vincent', short_name: 'VS', email: 'vincent@beispiel.test' },
    ],
  }),
  useMeId: () => 'member-v',
}))
vi.mock('@/components/toast', () => ({ toast: m.toast, toastUndo: m.toastUndo, toastFehler: vi.fn() }))

import { Component as BoardSeite } from './BoardSeite'
import { Liste } from './Liste'
import { blattImVerlauf } from './verlauf'

function karte(id: string, liste: BoardListe, name = 'Petra Probelauf', patch: Partial<BoardKarte> = {}): BoardKarte {
  const [vor, ...rest] = name.split(' ')
  return {
    id,
    salutation: 'neutral',
    first_name: vor ?? null,
    last_name: rest.join(' ') || null,
    full_name: name,
    company_name: null,
    linkedin_url: `https://www.linkedin.com/in/${id}/`,
    owner_id: V,
    board_liste: liste,
    board_seit: SEIT,
    board_followup_am: null,
    ...patch,
  }
}

function Ort() {
  const { pathname, search, state } = useLocation()
  const art = useNavigationType()
  const navigate = useNavigate()
  return (
    <>
      <output data-testid="ort">{pathname + search}</output>
      {/* wie der Eintrag entstand (PUSH = neuer Verlaufseintrag) und ob er als „Blatt geöffnet“ markiert ist */}
      <output data-testid="verlauf">{`${art}${blattImVerlauf(state) ? ' Blatt' : ''}`}</output>
      <button type="button" onClick={() => void navigate(-1)}>
        Browser zurück
      </button>
    </>
  )
}

const baum = (start = '/leads') => (
  <MemoryRouter initialEntries={[start]}>
    <Routes>
      <Route
        path="/leads"
        element={
          <>
            <BoardSeite />
            <Ort />
          </>
        }
      />
    </Routes>
  </MemoryRouter>
)

function zeigen(karten: BoardKarte[] = [], start = '/leads') {
  m.karten = karten
  return render(baum(start))
}

const liste = (titel: string) => screen.getByRole('region', { name: titel })
const kartenIn = (titel: string) => Array.from(liste(titel).querySelectorAll<HTMLElement>('[data-karte]'))
/** Listenkopf als Text: „Angeschrieben2 Karten“ (die Zahl sichtbar, „Karten“ nur für Screenreader). */
const kopf = (titel: string) => liste(titel).querySelector('header')
const karteVon = (id: string) => document.querySelector<HTMLElement>(`[data-karte="${id}"]`)!
/** Der Follow-up-Knopf der Karte – sein Name ist der Satz, der auf der Karte steht. */
const followupVon = (id: string) => karteVon(id).querySelector<HTMLButtonElement>('button[data-followup]')!
/** Öffnet das Follow-up-Popover der Karte. */
const followupOeffnen = (id: string) => {
  fireEvent.click(followupVon(id))
  return within(screen.getByRole('group', { name: 'Follow-up' }))
}
const keinPopover = () => expect(screen.queryByRole('group', { name: 'Follow-up' })).toBeNull()

// jsdom kennt kein Layout: fürs Ziehen bekommen die Listen feste Rechtecke nebeneinander, die Karte liegt in ihrer Liste
const BREITE = 250
const SPALTE: Record<string, number> = {
  angeschrieben: 0,
  gespraech: 1,
  im_geschaeft: 2,
  wiedervorlage: 3,
  verloren: 4,
}
const rechteck = (x: number, y: number, w: number, h: number) =>
  ({ x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect
function layoutFuersZiehen() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const l = this.closest('[data-liste]')?.getAttribute('data-liste')
    if (!l) return rechteck(0, 0, 0, 0)
    const x = (SPALTE[l] ?? 0) * (BREITE + 10)
    return this.matches('[data-liste]') ? rechteck(x, 0, BREITE, 600) : rechteck(x + 10, 50, BREITE - 20, 150)
  })
}
const ZEIGER = { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse' }
/** Zieht mit der Maus von `griff` in die Liste `ziel` und lässt dort los. */
async function zieheVon(griff: Element, ziel: BoardListe) {
  const x = (SPALTE[ziel] ?? 0) * (BREITE + 10) + 40
  fireEvent.pointerDown(griff, { ...ZEIGER, clientX: 50, clientY: 100 })
  await act(async () => {
    fireEvent.pointerMove(document, { ...ZEIGER, clientX: 150, clientY: 110 })
  })
  await act(async () => {
    fireEvent.pointerMove(document, { ...ZEIGER, clientX: x, clientY: 120 })
  })
  await act(async () => {
    fireEvent.pointerUp(document, { ...ZEIGER, clientX: x, clientY: 120 })
  })
}
/** Zieht die Karte an ihrem Namen in eine andere Liste. */
const ziehe = (id: string, ziel: BoardListe) => zieheVon(karteVon(id).querySelector('h3 button')!, ziel)
/** dnd-kit schluckt nach dem Loslassen 50 ms lang Klicks (damit das Ablegen kein Klick wird) – abwarten, sonst trifft es den nächsten Test. */
const nachDemZiehen = () => new Promise((fertig) => setTimeout(fertig, 80))

beforeEach(() => {
  // nur das Datum steht still – Zeitgeber (waitFor, dnd-kit) laufen echt
  vi.useFakeTimers({ now: JETZT, toFake: ['Date'] })
  m.vorlagen = []
  window.localStorage.clear()
  m.laedt = false
  m.fehler = false
  m.refetch.mockClear()
  m.verschieben.mockReset().mockResolvedValue(null)
  m.followup.mockReset()
  m.anlegen.mockReset()
  m.toast.mockClear()
  m.toastUndo.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Board: Listen und Karten', () => {
  it('fünf Listen mit Titel und Kartenzahl, Karten in ihrer Liste – ohne Follow-up in der gelieferten Reihenfolge', () => {
    zeigen([
      karte('neu', 'angeschrieben', 'Petra Probelauf'),
      karte('alt', 'angeschrieben', 'Max Muster'),
      karte('g', 'gespraech', 'Jana Kurz'),
      karte('w', 'wiedervorlage', 'Jonas Schablone', { board_followup_am: '2027-03-01' }),
    ])
    expect(screen.getByRole('heading', { level: 1, name: 'Leads' })).toBeInTheDocument()
    // „Wiedervorlage“ steht zwischen „Im Geschäft“ und „Verloren“
    expect(screen.getAllByRole('region').map((r) => within(r).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'Angeschrieben',
      'Gespräch vereinbart',
      'Im Geschäft',
      'Wiedervorlage',
      'Verloren',
    ])
    expect(Array.from(document.querySelectorAll<HTMLElement>('[data-liste]')).map((l) => l.dataset['liste'])).toEqual([
      'angeschrieben',
      'gespraech',
      'im_geschaeft',
      'wiedervorlage',
      'verloren',
    ])
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['neu', 'alt'])
    expect(kopf('Angeschrieben')).toHaveTextContent(/^Angeschrieben2 Karten$/)
    expect(kartenIn('Gespräch vereinbart')).toHaveLength(1)
    expect(kopf('Gespräch vereinbart')).toHaveTextContent(/^Gespräch vereinbart1 Karten$/)
    expect(kopf('Im Geschäft')).toHaveTextContent(/^Im Geschäft0 Karten$/)
    expect(kartenIn('Wiedervorlage').map((k) => k.dataset['karte'])).toEqual(['w'])
    expect(kopf('Wiedervorlage')).toHaveTextContent(/^Wiedervorlage1 Karten$/)
    expect(followupVon('w')).toHaveTextContent('Follow-up am 01.03.')
    // leere Liste: ruhige Leerfläche statt Karten
    expect(within(liste('Im Geschäft')).getByText('Leer')).toBeInTheDocument()
    expect(within(liste('Verloren')).getByText('Leer')).toBeInTheDocument()
  })

  it('das Board startet leer: fünf Leerflächen und der Knopf „Lead hinzufügen“', () => {
    zeigen([])
    expect(screen.getAllByText('Leer')).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'Lead hinzufügen' })).toBeInTheDocument()
  })

  it('während des Ladens steht in keiner Liste „Leer“', () => {
    m.laedt = true
    zeigen([])
    expect(screen.queryByText('Leer')).toBeNull()
    expect(screen.getAllByRole('region')).toHaveLength(5)
  })

  // jsdom rechnet kein Layout: geprüft wird die Bauart. Gemessen im Browser: 218 px je Liste bei 1440, 187 px bei 1280.
  it('ab 1280 px stehen die fünf Listen im Raster, darunter als Reihe, die in sich quer scrollt – nie die ganze Seite', () => {
    zeigen([karte('a', 'angeschrieben')])
    const board = document.querySelector('[data-liste]')!.parentElement!
    expect(board).toHaveClass('flex', 'overflow-x-auto', 'xl:grid', 'xl:grid-cols-5', 'xl:overflow-visible')
    expect(board.className).not.toContain('grid-cols-4')
    expect(board.children).toHaveLength(5)
    // im Raster teilen sich die Listen die Breite und dürfen schmaler werden; in der Reihe sind sie fest breit
    for (const l of Array.from(board.children))
      expect(l).toHaveClass('xl:w-auto', 'xl:min-w-0', 'shrink-0', 'md:w-[272px]')
    // lange Namen brechen um: zwei Zeilen, in schmalen Listen (unter 200 px innen) drei – erst danach endet der Name mit „…“
    const name = within(karteVon('a')).getByRole('button', { name: 'Petra Probelauf' }).firstElementChild
    expect(name).toHaveClass('line-clamp-2', '@max-[200px]:line-clamp-3', '[overflow-wrap:anywhere]')
    expect(liste('Angeschrieben')).toHaveClass('@container')
  })

  it('Listenkopf: ein langer Titel bricht um, statt abgeschnitten zu werden – die Zahl bleibt am letzten Wort', () => {
    zeigen([karte('g', 'gespraech', 'Jana Kurz')])
    const titel = screen.getByRole('heading', { level: 2, name: 'Gespräch vereinbart' })
    expect(titel.className).not.toMatch(/truncate|whitespace-nowrap|overflow-hidden/)
    // Titel und Zahl fließen als eine Zeile Text: zwischen beiden steht nichts, woran die Zeile brechen könnte
    expect(titel).toHaveClass('inline')
    expect(titel.nextSibling).toBe(titel.nextElementSibling)
    expect(titel.nextElementSibling).toHaveTextContent(/^1 Karten$/)
    expect(titel.parentElement).toHaveClass('min-w-0', '[overflow-wrap:anywhere]')
    // der Kopf wächst nur, wenn zwei Zeilen nicht reichen
    expect(kopf('Gespräch vereinbart')).toHaveClass('min-h-10')
  })

  it('Laden gescheitert: Fehlerzeile mit „Erneut versuchen“, keine Liste behauptet „Leer“', () => {
    m.fehler = true
    zeigen([])
    expect(screen.getByRole('alert')).toHaveTextContent('Die Leads konnten nicht geladen werden')
    expect(screen.queryByText('Leer')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(m.refetch).toHaveBeenCalledTimes(1)
  })

  it('Fehlerzeile wie auf Leitfäden und Team: ein Satz, großer Knopf, kein Tastenhinweis', () => {
    m.fehler = true
    zeigen([])
    const zeile = screen.getByRole('alert')
    expect(zeile).toHaveTextContent(/^Die Leads konnten nicht geladen werden\.Erneut versuchen$/)
    expect(zeile.querySelector('kbd')).toBeNull()
    expect(within(zeile).getByRole('button', { name: 'Erneut versuchen' })).toHaveClass('h-11')
  })

  it('Karte nach Skizze: @Zugehörigkeit, Name, LinkedIn-Link in neuem Tab, darunter das Follow-up', () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf'), karte('b', 'angeschrieben', 'Max Muster', { owner_id: M })])
    const a = within(karteVon('a'))
    expect(a.getByText('@Vincent')).toBeInTheDocument()
    expect(a.getByRole('heading', { level: 3, name: 'Petra Probelauf' })).toBeInTheDocument()
    const link = a.getByRole('link', { name: 'LinkedIn-Profil' })
    expect(link).toHaveAttribute('href', 'https://www.linkedin.com/in/a/')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    // direkt unter dem Link, als Knopf
    const followup = a.getByRole('button', { name: 'Follow-up eintragen' })
    expect(link.nextElementSibling).toBe(followup)
    expect(within(karteVon('b')).getByText('@Mike')).toBeInTheDocument()
  })

  it('in keiner Liste gibt es noch „Hat Interesse“, „Kein Interesse“ oder „Im Geschäft“ als Knopf – jede Karte hat Name und Follow-up', () => {
    zeigen([
      karte('a', 'angeschrieben'),
      karte('g', 'gespraech'),
      karte('i', 'im_geschaeft'),
      karte('w', 'wiedervorlage'),
      karte('v', 'verloren'),
    ])
    for (const name of ['Hat Interesse', 'Kein Interesse', 'Im Geschäft', 'Wiedervorlage'])
      expect(screen.queryByRole('button', { name }), name).toBeNull()
    expect(document.querySelector('.bg-done, .bg-danger')).toBeNull()
    for (const id of ['a', 'g', 'i', 'w', 'v'])
      expect(
        within(karteVon(id))
          .getAllByRole('button')
          .map((b) => b.textContent),
        id,
      ).toEqual(['Petra Probelauf', 'Follow-up eintragen'])
  })

  it('die Follow-up-Zeile ist ein Knopf über die Kartenbreite; ihre Trefferfläche reicht bis zur Unterkante der Karte (44 px)', () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-11-20' })])
    const knopf = followupVon('a')
    // jsdom rechnet kein Layout: geprüft wird die Bauart. Sichtbar mindestens 32 px, je 6 px über den Text hinaus; die
    // Trefferfläche (::before) reicht 12 px darunter bis an den Kartenrand – zusammen 44 px, ohne die Karte höher zu machen
    expect(knopf).toHaveClass('min-h-8', 'w-[calc(100%+12px)]', '-mx-1.5', 'px-1.5')
    expect(knopf).toHaveClass('before:absolute', 'before:inset-x-0', 'before:top-0', 'before:-bottom-3')
    // 4 px Abstand zum Link darüber: dessen Trefferfläche reicht 4 px nach unten, die zwei überlappen sich nicht
    expect(knopf).toHaveClass('mt-1')
    // kleinste Schrift 13 px; ein langer Satz bricht um, statt abgeschnitten zu werden
    expect(knopf).toHaveClass('text-small', 'text-left')
    expect(knopf.className).not.toMatch(/truncate|overflow-hidden|whitespace-nowrap/)
  })

  it('Karte ohne LinkedIn-Link kommt ohne Link aus; fremde Adressen werden nie verlinkt', () => {
    zeigen([
      karte('a', 'angeschrieben', 'Petra Probelauf', { linkedin_url: null }),
      karte('b', 'angeschrieben', 'Max Muster', { linkedin_url: 'javascript:alert(1)' }),
    ])
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('Board: Verschieben durch Ziehen, mit Rückgängig', () => {
  beforeEach(layoutFuersZiehen)
  afterEach(nachDemZiehen)

  it('Karte mit der Maus nach „Gespräch vereinbart“ ziehen; Rückgängig stellt Liste und board_seit wieder her', async () => {
    zeigen([karte('a', 'angeschrieben')])
    await ziehe('a', 'gespraech')
    expect(m.verschieben).toHaveBeenCalledWith({ id: 'a', liste: 'gespraech' })
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
    const [text, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
    // kurz: bleibt im Toast neben „Rückgängig“ einzeilig
    expect(text).toBe('Jetzt in „Gespräch vereinbart“.')
    await act(async () => {
      await zurueck()
    })
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'angeschrieben', seit: SEIT })
    // das Ziehen war kein Klick: das Lead-Blatt bleibt zu
    expect(screen.getByTestId('ort')).not.toHaveTextContent('lead=')
  })

  it('nach „Verloren“ und nach „Im Geschäft“ ziehen', async () => {
    zeigen([karte('a', 'angeschrieben'), karte('g', 'gespraech')])
    await ziehe('a', 'verloren')
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'verloren' })
    await ziehe('g', 'im_geschaeft')
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'g', liste: 'im_geschaeft' })
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(2))
    expect(m.toastUndo.mock.calls.map((c) => c[0])).toEqual(['Jetzt in „Verloren“.', 'Jetzt in „Im Geschäft“.'])
  })

  it('in der eigenen Liste losgelassen: nichts geschieht', async () => {
    zeigen([karte('a', 'angeschrieben')])
    await ziehe('a', 'angeschrieben')
    expect(m.verschieben).not.toHaveBeenCalled()
    expect(m.toastUndo).not.toHaveBeenCalled()
  })

  // Der Server leert das Follow-up, wenn die Karte nach „Verloren“ geht – „Rückgängig“ bringt den alten Tag wieder mit
  it('nach „Verloren“ gezogen: Rückgängig gibt neben board_seit auch das Follow-up wieder mit', async () => {
    zeigen([karte('a', 'gespraech', 'Petra Probelauf', { board_followup_am: '2026-12-08' })])
    await ziehe('a', 'verloren')
    expect(m.verschieben).toHaveBeenCalledWith({ id: 'a', liste: 'verloren' })
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
    const [, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
    await act(async () => {
      await zurueck()
    })
    expect(m.verschieben).toHaveBeenLastCalledWith({
      id: 'a',
      liste: 'gespraech',
      seit: SEIT,
      followupAm: '2026-12-08',
    })
  })

  // Bei jedem anderen Zug bleibt das Follow-up stehen – wer danach ein neues einträgt, behält es auch nach „Rückgängig“
  it('in eine andere Liste als „Verloren“ gezogen: Rückgängig fasst das Follow-up nicht an', async () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-08' })])
    await ziehe('a', 'gespraech')
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
    const [, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
    await act(async () => {
      await zurueck()
    })
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'angeschrieben', seit: SEIT })
  })

  // 03.12.2026 (Mike: „Für diejenigen, die einfach nicht geantwortet haben und denen wir Monate später nochmal schreiben können“)
  describe('nach „Wiedervorlage“', () => {
    /** Der Server antwortet mit der Karte in ihrer neuen Liste – in „Wiedervorlage“ mit dem Tag in drei Monaten. */
    const serverAntwortet = (karten: BoardKarte[], inDreiMonaten = '2027-03-01') =>
      m.verschieben.mockImplementation(
        async ({ id, liste, followupAm }: { id: string; liste: BoardListe | null; followupAm?: string | null }) => {
          const k = karten.find((x) => x.id === id)
          if (!k || !liste) return null
          const followup =
            followupAm !== undefined
              ? followupAm
              : liste === 'wiedervorlage' && (k.board_followup_am ?? '') < inDreiMonaten
                ? inDreiMonaten
                : k.board_followup_am
          return { ...k, board_liste: liste, board_followup_am: followup }
        },
      )
    const rueckgaengig = async () => {
      await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
      const [text, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
      await act(async () => {
        await zurueck()
      })
      return text
    }

    it('ziehen schreibt nur die Liste – den Tag in drei Monaten setzt der Server; der Toast nennt die Liste', async () => {
      const karten = [karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-08' })]
      serverAntwortet(karten)
      zeigen(karten)
      await ziehe('a', 'wiedervorlage')
      expect(m.verschieben).toHaveBeenCalledTimes(1)
      expect(m.verschieben).toHaveBeenCalledWith({ id: 'a', liste: 'wiedervorlage' })
      await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
      expect(m.toastUndo.mock.calls[0]![0]).toBe('Jetzt in „Wiedervorlage“.')
    })

    it('Rückgängig stellt Liste, board_seit und das Follow-up von vorher wieder her', async () => {
      const karten = [karte('a', 'gespraech', 'Petra Probelauf', { board_followup_am: '2026-12-08' })]
      serverAntwortet(karten)
      zeigen(karten)
      await ziehe('a', 'wiedervorlage')
      expect(await rueckgaengig()).toBe('Jetzt in „Wiedervorlage“.')
      expect(m.verschieben).toHaveBeenLastCalledWith({
        id: 'a',
        liste: 'gespraech',
        seit: SEIT,
        followupAm: '2026-12-08',
      })
    })

    it('hatte die Karte kein Follow-up, leert Rückgängig den Tag wieder, den der Server gesetzt hat', async () => {
      const karten = [karte('a', 'angeschrieben')]
      serverAntwortet(karten)
      zeigen(karten)
      await ziehe('a', 'wiedervorlage')
      await rueckgaengig()
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'angeschrieben', seit: SEIT, followupAm: null })
    })

    it('stand schon ein späteres Follow-up da, hat der Zug nichts verändert – Rückgängig fasst es nicht an', async () => {
      const karten = [karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2027-06-01' })]
      serverAntwortet(karten)
      zeigen(karten)
      await ziehe('a', 'wiedervorlage')
      await rueckgaengig()
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'angeschrieben', seit: SEIT })
      expect(m.verschieben.mock.calls.at(-1)![0]).not.toHaveProperty('followupAm')
    })

    // Zurück in die Liste setzte der Server sonst einen neuen Tag in drei Monaten – der selbst gewählte wäre weg
    it('aus „Wiedervorlage“ herausgezogen: Rückgängig gibt das Follow-up von vorher immer mit – auch „keines“', async () => {
      const karten = [
        karte('a', 'wiedervorlage', 'Petra Probelauf', { board_followup_am: '2027-01-15' }),
        karte('b', 'wiedervorlage', 'Max Muster'),
      ]
      serverAntwortet(karten)
      zeigen(karten)
      await ziehe('a', 'gespraech')
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'gespraech' })
      await rueckgaengig()
      expect(m.verschieben).toHaveBeenLastCalledWith({
        id: 'a',
        liste: 'wiedervorlage',
        seit: SEIT,
        followupAm: '2027-01-15',
      })
      m.toastUndo.mockClear()
      await ziehe('b', 'angeschrieben')
      await rueckgaengig()
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'b', liste: 'wiedervorlage', seit: SEIT, followupAm: null })
    })
  })

  // Auch dort setzt der Server das Follow-up beim Hineinlegen selbst (er leert es)
  it('aus „Verloren“ herausgezogen: Rückgängig gibt das Follow-up von vorher mit', async () => {
    zeigen([karte('a', 'verloren', 'Petra Probelauf', { board_followup_am: '2026-12-08' })])
    await ziehe('a', 'angeschrieben')
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
    const [, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
    await act(async () => {
      await zurueck()
    })
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'verloren', seit: SEIT, followupAm: '2026-12-08' })
  })

  it('scheitert der Zug, gibt es keinen Rückgängig-Toast (den Fehler meldet die Daten-Schicht)', async () => {
    m.verschieben.mockRejectedValue(new Error('nein'))
    zeigen([karte('a', 'angeschrieben')])
    await ziehe('a', 'gespraech')
    await act(async () => {})
    expect(m.verschieben).toHaveBeenCalledTimes(1)
    expect(m.toastUndo).not.toHaveBeenCalled()
  })

  // Abnahme 26.11.2026: Antwort des ersten Zugs nach 1200 ms, die des zweiten nach 200 ms – der Toast des ersten ersetzte
  // den des zweiten, „Rückgängig“ nahm den ersten Zug zurück.
  describe('zwei Züge, die Antworten überholen sich', () => {
    const zweiZuege = async (zweiterScheitert = false) => {
      let ersteAntwort!: () => void
      m.verschieben.mockReturnValueOnce(
        new Promise<null>((fertig) => {
          ersteAntwort = () => fertig(null)
        }),
      )
      if (zweiterScheitert) m.verschieben.mockRejectedValueOnce(new Error('nein'))
      zeigen([karte('a', 'angeschrieben', 'Jonas Schablone'), karte('b', 'angeschrieben', 'Lukas Attrappe')])
      await ziehe('a', 'gespraech')
      await ziehe('b', 'verloren')
      expect(m.verschieben).toHaveBeenCalledTimes(2)
      return { ersteAntwort }
    }

    it('erste Antwort spät, zweite früh: es bleibt bei einem Toast, „Rückgängig“ nimmt den zweiten Zug zurück', async () => {
      const { ersteAntwort } = await zweiZuege()
      await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
      await act(async () => {
        ersteAntwort()
      })
      expect(m.toastUndo).toHaveBeenCalledTimes(1)
      const [text, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
      expect(text).toBe('Jetzt in „Verloren“.')
      await act(async () => {
        await zurueck()
      })
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'b', liste: 'angeschrieben', seit: SEIT })
    })

    it('scheitert der zweite Zug, bekommt der erste sein „Rückgängig“, sobald seine Antwort da ist', async () => {
      const { ersteAntwort } = await zweiZuege(true)
      await act(async () => {})
      expect(m.toastUndo).not.toHaveBeenCalled()
      await act(async () => {
        ersteAntwort()
      })
      expect(m.toastUndo).toHaveBeenCalledTimes(1)
      const [text, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
      expect(text).toBe('Jetzt in „Gespräch vereinbart“.')
      await act(async () => {
        await zurueck()
      })
      expect(m.verschieben).toHaveBeenLastCalledWith({ id: 'a', liste: 'angeschrieben', seit: SEIT })
    })
  })

  it('Ziehen am Follow-up-Knopf oder am LinkedIn-Link startet nicht', async () => {
    zeigen([karte('a', 'angeschrieben')])
    await zieheVon(followupVon('a'), 'verloren')
    await zieheVon(within(karteVon('a')).getByRole('link', { name: 'LinkedIn-Profil' }), 'verloren')
    expect(m.verschieben).not.toHaveBeenCalled()
  })

  // Das Popover liegt im Dokument außerhalb der Karte, gehört in React aber zu ihr – seine Ereignisse steigen bis zur Karte auf
  it('Ziehen im offenen Follow-up-Popover zieht die Karte nicht mit', async () => {
    zeigen([karte('a', 'angeschrieben')])
    const popover = followupOeffnen('a')
    await zieheVon(popover.getByText('Follow-up'), 'verloren')
    await zieheVon(popover.getByRole('button', { name: 'In 1 Woche' }), 'verloren')
    expect(m.verschieben).not.toHaveBeenCalled()
  })
})

describe('Board: Follow-up auf der Karte', () => {
  it.each([
    [null, 'keins', 'Follow-up eintragen'],
    ['2026-11-28', 'ueberfaellig', 'Follow-up überfällig seit 3 Tagen'],
    ['2026-11-30', 'ueberfaellig', 'Follow-up überfällig seit gestern'],
    ['2026-12-01', 'heute', 'Follow-up heute fällig'],
    ['2026-12-02', 'offen', 'Follow-up morgen fällig'],
    ['2026-12-04', 'offen', 'Follow-up fällig in 3 Tagen'],
    ['2026-12-08', 'offen', 'Follow-up fällig in 1 Woche'],
    ['2026-12-15', 'offen', 'Follow-up fällig in 2 Wochen'],
    ['2027-01-12', 'offen', 'Follow-up am 12.01.'],
  ])('Follow-up %s: die Zeile sagt „%s“ → „%s“', (am, stand, text) => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: am })])
    expect(within(karteVon('a')).getByRole('button', { name: text })).toBe(followupVon('a'))
    expect(followupVon('a')).toHaveAttribute('data-followup', stand)
  })

  it('Farben: keins leise, offen ruhig, heute in der Signalfarbe, überfällig in Orange – beides deutlich', () => {
    zeigen([
      karte('k', 'angeschrieben', 'Kim Keins'),
      karte('o', 'angeschrieben', 'Olaf Offen', { board_followup_am: '2026-12-04' }),
      karte('h', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
      karte('u', 'angeschrieben', 'Uwe Ueberfaellig', { board_followup_am: '2026-11-20' }),
    ])
    expect(followupVon('k')).toHaveClass('text-ink-3')
    expect(followupVon('o')).toHaveClass('text-ink-2')
    expect(followupVon('h')).toHaveClass('text-signal', 'bg-signal-tint', 'font-semibold')
    expect(followupVon('u')).toHaveClass('text-overdue', 'bg-overdue-tint', 'font-semibold')
  })

  it('fällige und überfällige Karten tragen links eine farbige Kante, alle anderen nicht', () => {
    zeigen([
      karte('k', 'angeschrieben', 'Kim Keins'),
      karte('o', 'angeschrieben', 'Olaf Offen', { board_followup_am: '2026-12-02' }),
      karte('h', 'gespraech', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
      karte('u', 'im_geschaeft', 'Uwe Ueberfaellig', { board_followup_am: '2026-11-20' }),
    ])
    const flaeche = (id: string) => karteVon(id).firstElementChild as HTMLElement
    expect(flaeche('h')).toHaveAttribute('data-faellig', 'heute')
    expect(flaeche('h')).toHaveClass('inset-shadow-[3px_0_0_0_var(--color-signal)]')
    expect(flaeche('u')).toHaveAttribute('data-faellig', 'ueberfaellig')
    expect(flaeche('u')).toHaveClass('inset-shadow-[3px_0_0_0_var(--color-overdue)]')
    for (const id of ['k', 'o']) {
      expect(flaeche(id)).not.toHaveAttribute('data-faellig')
      expect(flaeche(id).className).not.toContain('inset-shadow')
    }
    expect(document.querySelectorAll('[data-faellig]')).toHaveLength(2)
  })

  it('über Mitternacht: aus „morgen fällig“ wird „heute fällig“, ohne neu zu laden', () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-02' })])
    expect(followupVon('a')).toHaveTextContent('Follow-up morgen fällig')
    expect(document.querySelector('[data-faellig]')).toBeNull()
    vi.setSystemTime(new Date('2026-12-02T00:00:30+01:00'))
    // das Fenster bekommt den Fokus zurück – useHeute liest den Tag neu
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(followupVon('a')).toHaveTextContent('Follow-up heute fällig')
    expect(karteVon('a').firstElementChild).toHaveAttribute('data-faellig', 'heute')
    expect(screen.getByRole('button', { name: 'Heute fällig 1' })).toBeInTheDocument()
  })

  it('Popover „Follow-up“: vier große Flächen und ein Datumsfeld ab heute; „Erledigt“ nur, wenn eines eingetragen ist', () => {
    zeigen([
      karte('a', 'angeschrieben'),
      karte('b', 'angeschrieben', 'Max Muster', { board_followup_am: '2026-12-08' }),
    ])
    keinPopover()
    let popover = followupOeffnen('a')
    expect(popover.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'In 3 Tagen',
      'In 1 Woche',
      'In 2 Wochen',
      'In 3 Monaten',
    ])
    for (const knopf of popover.getAllByRole('button')) expect(knopf).toHaveClass('h-11', 'w-full')
    const datum = popover.getByLabelText('Datum')
    expect(datum).toHaveAttribute('type', 'date')
    expect(datum).toHaveAttribute('min', '2026-12-01')
    expect(datum).toHaveValue('')
    // am Telefon 16 px – iOS zoomt sonst beim Antippen hinein
    expect(datum).toHaveClass('max-md:text-[16px]')
    // ohne Hinweistext, ohne Tastenmarken
    expect(document.querySelector('kbd')).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    keinPopover()

    popover = followupOeffnen('b')
    expect(popover.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'In 3 Tagen',
      'In 1 Woche',
      'In 2 Wochen',
      'In 3 Monaten',
      'Erledigt',
    ])
    expect(popover.getByLabelText('Datum')).toHaveValue('2026-12-08')
  })

  it.each([
    ['In 3 Tagen', '2026-12-04'],
    ['In 1 Woche', '2026-12-08'],
    ['In 2 Wochen', '2026-12-15'],
    // Dienstag 01.12.2026 + 3 Monate = Montag 01.03.2027
    ['In 3 Monaten', '2027-03-01'],
  ])('„%s“ trägt den %s ein und schließt das Popover', (flaeche, tag) => {
    zeigen([karte('a', 'angeschrieben')])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: flaeche }))
    expect(m.followup).toHaveBeenCalledTimes(1)
    expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: tag })
    keinPopover()
  })

  it('fällt der Tag auf Wochenende oder Feiertag, gilt der nächste Werktag', () => {
    // Dienstag, 22.12.2026: + 3 Tage ist der 1. Weihnachtstag (Freitag) → Montag, 28.12.
    vi.setSystemTime(new Date('2026-12-22T10:00:00+01:00'))
    zeigen([karte('a', 'angeschrieben')])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 3 Tagen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'a', am: '2026-12-28' })
    // + 14 Tage ist der Dienstag, 05.01.2027 – ein Werktag bleibt, wie er ist
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 2 Wochen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'a', am: '2027-01-05' })
    // + 3 Monate ist Montag, der 22.03.2027; vom 26.12. aus wäre es Karfreitag → Dienstag nach Ostern
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 3 Monaten' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'a', am: '2027-03-22' })
    vi.setSystemTime(new Date('2026-12-26T10:00:00+01:00'))
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 3 Monaten' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'a', am: '2027-03-30' })
  })

  // 03.12.2026 (Vincent: „3 Monate als Standard reichen; man sollte es aber auch flexibel selbst datumsgenau entscheiden können“)
  it('in „Wiedervorlage“ lässt sich der Tag datumsgenau wählen – und wie überall verschieben oder erledigen', () => {
    zeigen([karte('w', 'wiedervorlage', 'Jonas Schablone', { board_followup_am: '2027-03-01' })])
    let popover = followupOeffnen('w')
    expect(popover.getByLabelText('Datum')).toHaveValue('2027-03-01')
    fireEvent.change(popover.getByLabelText('Datum'), { target: { value: '2027-04-15' } })
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'w', am: '2027-04-15' })
    keinPopover()
    // der Tag in drei Monaten steht schon da: noch einmal gewählt schreibt nichts
    fireEvent.click(followupOeffnen('w').getByRole('button', { name: 'In 3 Monaten' }))
    expect(m.followup).toHaveBeenCalledTimes(1)
    fireEvent.click(followupOeffnen('w').getByRole('button', { name: 'In 2 Wochen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'w', am: '2026-12-15' })
    popover = followupOeffnen('w')
    fireEvent.click(popover.getByRole('button', { name: 'Erledigt' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'w', am: null })
    expect(m.verschieben).not.toHaveBeenCalled()
  })

  it('ein Datum aus dem Kalender gilt sofort und schließt das Popover; ein Tag vor heute wird nicht angenommen', () => {
    zeigen([karte('a', 'angeschrieben')])
    let popover = followupOeffnen('a')
    fireEvent.change(popover.getByLabelText('Datum'), { target: { value: '2026-11-30' } })
    expect(m.followup).not.toHaveBeenCalled()
    expect(screen.getByRole('group', { name: 'Follow-up' })).toBeInTheDocument()
    fireEvent.change(popover.getByLabelText('Datum'), { target: { value: '2026-12-18' } })
    expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: '2026-12-18' })
    keinPopover()
    // heute selbst geht
    popover = followupOeffnen('a')
    fireEvent.change(popover.getByLabelText('Datum'), { target: { value: '2026-12-01' } })
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'a', am: '2026-12-01' })
  })

  // Getippt entsteht das Datum Ziffer für Ziffer („1“ → der 01., dann „15“) – jeder Zwischenstand wäre sonst eine Wahl
  describe('ein getipptes Datum', () => {
    const tippe = (datum: HTMLElement, taste: string, wert: string) => {
      fireEvent.keyDown(datum, { key: taste })
      fireEvent.change(datum, { target: { value: wert } })
    }

    it('gilt mit Enter – die Zwischenstände nicht', () => {
      zeigen([karte('a', 'angeschrieben')])
      const datum = followupOeffnen('a').getByLabelText('Datum')
      tippe(datum, '1', '2026-12-10')
      tippe(datum, '5', '2026-12-15')
      expect(m.followup).not.toHaveBeenCalled()
      expect(screen.getByRole('group', { name: 'Follow-up' })).toBeInTheDocument()
      fireEvent.keyDown(datum, { key: 'Enter' })
      expect(m.followup).toHaveBeenCalledTimes(1)
      expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: '2026-12-15' })
      keinPopover()
    })

    it('gilt auch, wenn das Popover zugeht (Klick daneben, Tab hinaus) – wie in jedem Formular', () => {
      zeigen([karte('a', 'angeschrieben')])
      tippe(followupOeffnen('a').getByLabelText('Datum'), '2', '2026-12-22')
      // noch einmal auf den Follow-up-Knopf: das Popover geht zu
      fireEvent.click(followupVon('a'))
      keinPopover()
      expect(m.followup).toHaveBeenCalledTimes(1)
      expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: '2026-12-22' })
    })

    it('Esc verwirft es', () => {
      zeigen([karte('a', 'angeschrieben')])
      const datum = followupOeffnen('a').getByLabelText('Datum')
      tippe(datum, '2', '2026-12-22')
      fireEvent.keyDown(datum, { key: 'Escape' })
      keinPopover()
      expect(m.followup).not.toHaveBeenCalled()
    })

    it('wer danach doch eine Fläche wählt, bekommt die Fläche', () => {
      zeigen([karte('a', 'angeschrieben')])
      const popover = followupOeffnen('a')
      tippe(popover.getByLabelText('Datum'), '2', '2026-12-22')
      fireEvent.click(popover.getByRole('button', { name: 'In 3 Tagen' }))
      expect(m.followup).toHaveBeenCalledTimes(1)
      expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: '2026-12-04' })
    })

    it('ein Tag vor heute oder ein halbes Datum gilt nie: Enter lässt das Popover offen, Schließen verwirft', () => {
      zeigen([karte('a', 'angeschrieben')])
      const datum = followupOeffnen('a').getByLabelText('Datum')
      tippe(datum, '2', '0002-12-22')
      fireEvent.keyDown(datum, { key: 'Enter' })
      expect(screen.getByRole('group', { name: 'Follow-up' })).toBeInTheDocument()
      tippe(datum, '0', '')
      fireEvent.click(followupVon('a'))
      keinPopover()
      expect(m.followup).not.toHaveBeenCalled()
    })
  })

  it('„Erledigt“ leert das Follow-up – der Klick, nachdem die Person noch einmal angeschrieben wurde', () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-01' })])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'Erledigt' }))
    expect(m.followup).toHaveBeenCalledTimes(1)
    expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: null })
    keinPopover()
  })

  it('ein eingetragenes Follow-up lässt sich ändern; derselbe Tag noch einmal gewählt schreibt nichts', () => {
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-08' })])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 1 Woche' }))
    expect(m.followup).not.toHaveBeenCalled()
    keinPopover()
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 2 Wochen' }))
    expect(m.followup).toHaveBeenCalledWith({ id: 'a', am: '2026-12-15' })
  })

  it('auch in „Im Geschäft“, „Wiedervorlage“ und „Verloren“ lässt sich ein Follow-up eintragen', () => {
    zeigen([karte('i', 'im_geschaeft'), karte('v', 'verloren', 'Max Muster'), karte('w', 'wiedervorlage', 'Jana Kurz')])
    fireEvent.click(followupOeffnen('w').getByRole('button', { name: 'In 3 Monaten' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'w', am: '2027-03-01' })
    fireEvent.click(followupOeffnen('i').getByRole('button', { name: 'In 2 Wochen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'i', am: '2026-12-15' })
    fireEvent.click(followupOeffnen('v').getByRole('button', { name: 'In 3 Tagen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'v', am: '2026-12-04' })
  })

  it('der Follow-up-Knopf öffnet nicht das Lead-Blatt; der Klick auf den Namen setzt ?lead=', () => {
    zeigen([karte('a', 'angeschrieben')])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 3 Tagen' }))
    expect(screen.getByTestId('ort')).toHaveTextContent('/leads')
    expect(screen.getByTestId('ort')).not.toHaveTextContent('lead=')
    expect(m.verschieben).not.toHaveBeenCalled()
    fireEvent.click(within(karteVon('a')).getByRole('button', { name: 'Petra Probelauf' }))
    expect(screen.getByTestId('ort')).toHaveTextContent('/leads?lead=a')
  })

  // Eine Wahl schließt das Popover – der zweite Klick eines Doppelklicks träfe sonst, was darunter liegt
  it('nur der erste Klick zählt: ein Doppelklick auf eine Fläche öffnet weder ein Blatt noch LinkedIn noch ein zweites Popover', () => {
    zeigen([karte('a', 'angeschrieben'), karte('b', 'angeschrieben', 'Max Muster')])
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 3 Tagen' }), { detail: 1 })
    // der zweite Klick landet auf der Karte darunter: auf ihrem Namen, ihrem Link, ihrem Follow-up-Knopf
    fireEvent.click(within(karteVon('b')).getByRole('button', { name: 'Max Muster' }), { detail: 2 })
    expect(screen.getByTestId('ort')).not.toHaveTextContent('lead=')
    const link = within(karteVon('b')).getByRole('link', { name: 'LinkedIn-Profil' })
    expect(fireEvent.click(link, { detail: 2 })).toBe(false)
    expect(fireEvent.click(link, { detail: 1 })).toBe(true)
    fireEvent.click(followupVon('b'), { detail: 2 })
    keinPopover()
    expect(m.followup).toHaveBeenCalledTimes(1)
  })
})

describe('Board: „Heute fällig“', () => {
  const karten = [
    karte('h', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
    karte('u', 'gespraech', 'Uwe Ueberfaellig', { board_followup_am: '2026-11-27', owner_id: M }),
    karte('g', 'im_geschaeft', 'Gerd Gestern', { board_followup_am: '2026-11-30', company_name: 'Muster Solar GmbH' }),
    karte('o', 'angeschrieben', 'Olaf Offen', { board_followup_am: '2026-12-02' }),
    karte('k', 'angeschrieben', 'Kim Keins'),
  ]
  const umschalter = () => screen.getByRole('button', { name: /^Heute fällig/ })
  const sichtbar = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-karte]')).map((k) => k.dataset['karte'])

  it('steht neben dem Zugehörigkeits-Filter; ist etwas fällig, steht die Anzahl dahinter', () => {
    zeigen(karten)
    expect(umschalter()).toHaveAccessibleName('Heute fällig 3')
    expect(umschalter()).toHaveTextContent(/^Heute fällig3$/)
    expect(umschalter()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('group', { name: 'Zugehörigkeit' }).nextElementSibling).toBe(umschalter())
    // so hoch wie der Filter daneben, am Telefon 44 px; die Zahl in 13 px
    expect(umschalter()).toHaveClass('h-[34px]', 'max-md:h-11')
    expect(within(umschalter()).getByText('3')).toHaveClass('text-[13px]')
  })

  it('ist nichts fällig, steht keine Zahl da', () => {
    zeigen([karten[3]!, karten[4]!])
    expect(umschalter()).toHaveAccessibleName('Heute fällig')
    expect(umschalter()).toHaveTextContent(/^Heute fällig$/)
  })

  it('an: zeigt nur Karten, deren Follow-up heute oder früher fällig ist – in ihren Listen; aus: wieder alle', () => {
    zeigen(karten)
    expect(sichtbar()).toHaveLength(5)
    fireEvent.click(umschalter())
    expect(umschalter()).toHaveAttribute('aria-pressed', 'true')
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['h'])
    expect(kartenIn('Gespräch vereinbart').map((k) => k.dataset['karte'])).toEqual(['u'])
    expect(kartenIn('Im Geschäft').map((k) => k.dataset['karte'])).toEqual(['g'])
    // die Kartenzahl im Listenkopf zählt mit; eine Liste ohne Fällige heißt „Keine Treffer“, nicht „Leer“
    expect(kopf('Angeschrieben')).toHaveTextContent(/^Angeschrieben1 Karten$/)
    expect(within(liste('Verloren')).getByText('Keine Treffer')).toBeInTheDocument()
    expect(screen.queryByText('Leer')).toBeNull()
    fireEvent.click(umschalter())
    expect(umschalter()).toHaveAttribute('aria-pressed', 'false')
    expect(sichtbar()).toHaveLength(5)
  })

  it('gilt zusammen mit Zugehörigkeit und Suche – die Anzahl zählt, was der Umschalter dann zeigt', () => {
    zeigen(karten)
    fireEvent.click(umschalter())
    fireEvent.click(within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Mike' }))
    expect(sichtbar()).toEqual(['u'])
    expect(umschalter()).toHaveAccessibleName('Heute fällig 1')
    fireEvent.click(within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Alle' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'solar' } })
    expect(sichtbar()).toEqual(['g'])
    expect(umschalter()).toHaveAccessibleName('Heute fällig 1')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'kim' } })
    expect(sichtbar()).toEqual([])
    expect(umschalter()).toHaveAccessibleName('Heute fällig')
    // der Umschalter bleibt an, bis er wieder gedrückt wird
    expect(umschalter()).toHaveAttribute('aria-pressed', 'true')
  })

  it('am Telefon steht die Suche in voller Breite, die zwei Filter rutschen darunter – nichts ragt aus 375 px heraus', () => {
    zeigen(karten)
    const zeile = screen.getByRole('searchbox', { name: 'Suchen' }).closest('header > div')!
    expect(zeile).toHaveClass('flex-wrap', 'min-w-0', 'max-xl:w-full')
    expect(zeile.firstElementChild).toHaveClass('max-md:w-full', 'min-w-0')
    // der Zugehörigkeits-Filter darf schrumpfen (er scrollt dann in sich), der Umschalter bleibt ganz
    expect(screen.getByRole('group', { name: 'Zugehörigkeit' })).toHaveClass('min-w-0', 'max-md:h-11!')
    expect(umschalter()).toHaveClass('flex-none', 'whitespace-nowrap')
  })
})

// Fund 36 (25.11.2026): Verschwand eine Karte nach einem Klick auf ihr, fiel der Fokus auf <body>. Seit 01.12.2026 geschieht
// das nur noch, wenn „Heute fällig“ an ist und ein Follow-up erledigt oder verschoben wird.
describe('Board: Fokus, wenn eine Karte nach einer Follow-up-Wahl aus der Ansicht verschwindet', () => {
  const zeichne = (karten: BoardKarte[], onFollowup = vi.fn()) => (
    <Liste
      liste="angeschrieben"
      titel="Angeschrieben"
      karten={karten}
      members={[]}
      heute="2026-12-01"
      onOeffnen={vi.fn()}
      onFollowup={onFollowup}
    />
  )
  const a = karte('a', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-01' })
  const b = karte('b', 'angeschrieben', 'Max Muster', { board_followup_am: '2026-12-01' })
  const c = karte('c', 'angeschrieben', 'Jonas Beispiel', { board_followup_am: '2026-11-30' })
  const erledige = (id: string) => fireEvent.click(followupOeffnen(id).getByRole('button', { name: 'Erledigt' }))
  const nameVon = (id: string) => karteVon(id).querySelector('h3 button')

  it('die nachrückende Karte bekommt den Fokus – auf ihrem Namen, nicht auf ihrem Follow-up-Knopf', () => {
    const onFollowup = vi.fn()
    const { rerender } = render(zeichne([a, b, c], onFollowup))
    erledige('a')
    expect(onFollowup).toHaveBeenCalledWith(a, null)
    rerender(zeichne([b, c], onFollowup))
    expect(nameVon('b')).toHaveFocus()
    expect(nameVon('b')).toHaveTextContent('Max Muster')
  })

  it('war es die letzte Karte der Liste, bekommt die Karte davor den Fokus', () => {
    const { rerender } = render(zeichne([a, b, c]))
    erledige('c')
    rerender(zeichne([a, b]))
    expect(nameVon('b')).toHaveFocus()
  })

  it('ist die Liste danach leer, bekommt ihr Titel den Fokus', () => {
    const { rerender } = render(zeichne([a]))
    erledige('a')
    rerender(zeichne([]))
    expect(screen.getByRole('heading', { level: 2, name: 'Angeschrieben' })).toHaveFocus()
  })

  it('hat inzwischen etwas anderes den Fokus, bleibt er dort', () => {
    const { rerender } = render(
      <>
        <input aria-label="Suchen" />
        {zeichne([a, b])}
      </>,
    )
    erledige('a')
    screen.getByLabelText('Suchen').focus()
    rerender(
      <>
        <input aria-label="Suchen" />
        {zeichne([b])}
      </>,
    )
    expect(screen.getByLabelText('Suchen')).toHaveFocus()
  })

  it('bleibt die Karte stehen (kein Filter), wird kein Fokus versetzt – auch nicht, wenn sie später aus anderem Grund geht', () => {
    const { rerender } = render(zeichne([a, b]))
    erledige('a')
    const ohne = { ...a, board_followup_am: null }
    rerender(zeichne([ohne, b]))
    expect(nameVon('b')).not.toHaveFocus()
    // später zieht jemand die Karte in eine andere Liste: mit der Wahl von vorhin hat das nichts mehr zu tun
    ;(document.activeElement as HTMLElement | null)?.blur()
    rerender(zeichne([b]))
    expect(nameVon('b')).not.toHaveFocus()
    expect(document.body).toHaveFocus()
  })

  // 03.12.2026: Die Karten stehen nach Fälligkeit – ein neues Follow-up rückt die Karte an eine andere Stelle der Liste
  it('rückt die Karte nach der Wahl nur an eine andere Stelle, bleibt der Fokus bei ihr – auf ihrem Follow-up-Knopf', async () => {
    const { rerender } = render(zeichne([a, b, c]))
    fireEvent.click(followupOeffnen('a').getByRole('button', { name: 'In 2 Wochen' }))
    // so reicht das Board die Liste danach herein: die Karte steht jetzt hinter den beiden fälligen
    rerender(zeichne([b, c, { ...a, board_followup_am: '2026-12-15' }]))
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['b', 'c', 'a'])
    await waitFor(() => expect(followupVon('a')).toHaveFocus())
    expect(followupVon('a')).toHaveTextContent('Follow-up fällig in 2 Wochen')
    expect(nameVon('b')).not.toHaveFocus()
  })

  it('auch wenn die Karte nach oben rückt (die anderen werden umgehängt), bleibt der Fokus bei ihr', async () => {
    const ohne = karte('o', 'angeschrieben', 'Otto Ohnelink')
    const { rerender } = render(zeichne([a, b, ohne]))
    fireEvent.click(followupOeffnen('o').getByRole('button', { name: 'In 3 Tagen' }))
    await waitFor(() => expect(followupVon('o')).toHaveFocus())
    // eine überfällige Karte der anderen Person kommt dazu und ein Follow-up wird früher: die Reihenfolge dreht sich
    rerender(zeichne([{ ...ohne, board_followup_am: '2026-11-20' }, a, b]))
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['o', 'a', 'b'])
    expect(followupVon('o')).toHaveFocus()
  })

  // Lange Liste: Die Karte ist noch in der Liste, steht aber hinter „Weitere anzeigen“ – ihr Knopf ist aus dem Dokument
  it('rutscht die Karte hinter „Weitere anzeigen“, bekommt die nachrückende Karte den Fokus', () => {
    const viele = Array.from({ length: 52 }, (_, i) =>
      karte(`k${i}`, 'angeschrieben', `Test Person ${i}`, { board_followup_am: i === 0 ? '2026-12-01' : '2026-12-02' }),
    )
    const { rerender } = render(zeichne(viele))
    expect(karteVon('k0')).not.toBeNull()
    fireEvent.click(followupOeffnen('k0').getByRole('button', { name: 'In 3 Monaten' }))
    rerender(zeichne([...viele.slice(1), { ...viele[0]!, board_followup_am: '2027-03-01' }]))
    expect(karteVon('k0')).toBeNull()
    expect(kopf('Angeschrieben')).toHaveTextContent(/^Angeschrieben52 Karten$/)
    expect(nameVon('k1')).toHaveFocus()
  })
})

// 03.12.2026 (Mike: „Leads am besten nach Follow-up-Fälligkeit sortieren“; Vincent: „für alle 4!“ – seit „Wiedervorlage“ fünf)
describe('Board: Karten nach Fälligkeit des Follow-ups', () => {
  const ids = (titel: string) => kartenIn(titel).map((k) => k.dataset['karte'])
  // geliefert wie aus der Daten-Schicht: zuletzt hineingekommen oben, ohne Blick aufs Follow-up
  const karten = [
    karte('a-ohne-neu', 'angeschrieben', 'Petra Probelauf'),
    karte('a-woche', 'angeschrieben', 'Max Muster', { board_followup_am: '2026-12-08' }),
    karte('a-heute', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
    karte('a-ohne-alt', 'angeschrieben', 'Kim Keins'),
    karte('a-ueberfaellig', 'angeschrieben', 'Uwe Ueberfaellig', { board_followup_am: '2026-11-20', owner_id: M }),
    karte('a-morgen', 'angeschrieben', 'Olaf Offen', { board_followup_am: '2026-12-02' }),
    karte('g-ohne', 'gespraech', 'Jana Kurz'),
    karte('g-morgen', 'gespraech', 'Gerd Gestern', { board_followup_am: '2026-12-02' }),
    karte('g-gestern', 'gespraech', 'Jonas Schablone', { board_followup_am: '2026-11-30' }),
    karte('i-ohne', 'im_geschaeft', 'Lukas Attrappe'),
    karte('i-heute', 'im_geschaeft', 'Otto Ohnelink', { board_followup_am: '2026-12-01' }),
    karte('w-maerz', 'wiedervorlage', 'Test Person 1', { board_followup_am: '2027-03-01' }),
    karte('w-februar', 'wiedervorlage', 'Test Person 2', { board_followup_am: '2027-02-01' }),
    karte('w-ohne', 'wiedervorlage', 'Test Person 3'),
    karte('w-heute', 'wiedervorlage', 'Test Person 4', { board_followup_am: '2026-12-01' }),
    karte('v-ohne', 'verloren', 'Test Person 5'),
    karte('v-woche', 'verloren', 'Test Person 6', { board_followup_am: '2026-12-08' }),
  ]

  it('in jeder der fünf Listen: überfällig, heute, die kommenden – danach die Karten ohne Follow-up, zuletzt hineingekommen oben', () => {
    zeigen(karten)
    expect(ids('Angeschrieben')).toEqual([
      'a-ueberfaellig',
      'a-heute',
      'a-morgen',
      'a-woche',
      'a-ohne-neu',
      'a-ohne-alt',
    ])
    expect(ids('Gespräch vereinbart')).toEqual(['g-gestern', 'g-morgen', 'g-ohne'])
    expect(ids('Im Geschäft')).toEqual(['i-heute', 'i-ohne'])
    expect(ids('Wiedervorlage')).toEqual(['w-heute', 'w-februar', 'w-maerz', 'w-ohne'])
    expect(ids('Verloren')).toEqual(['v-woche', 'v-ohne'])
  })

  it('gleicher Tag: die gelieferte Reihenfolge bleibt', () => {
    zeigen([
      karte('c', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-04' }),
      karte('a', 'angeschrieben', 'Max Muster', { board_followup_am: '2026-12-04' }),
      karte('b', 'angeschrieben', 'Jana Kurz', { board_followup_am: '2026-12-04' }),
    ])
    expect(ids('Angeschrieben')).toEqual(['c', 'a', 'b'])
  })

  it('Suche, Zugehörigkeit und „Heute fällig“ ändern die Reihenfolge nicht', () => {
    zeigen(karten)
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Vincent' }),
    )
    expect(ids('Angeschrieben')).toEqual(['a-heute', 'a-morgen', 'a-woche', 'a-ohne-neu', 'a-ohne-alt'])
    fireEvent.click(within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Alle' }))
    fireEvent.click(screen.getByRole('button', { name: /^Heute fällig/ }))
    expect(ids('Angeschrieben')).toEqual(['a-ueberfaellig', 'a-heute'])
    expect(ids('Wiedervorlage')).toEqual(['w-heute'])
    fireEvent.click(screen.getByRole('button', { name: /^Heute fällig/ }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'test person' } })
    expect(ids('Wiedervorlage')).toEqual(['w-heute', 'w-februar', 'w-maerz', 'w-ohne'])
  })

  it('ein neues Follow-up rückt die Karte sofort an ihre Stelle, „Erledigt“ stellt sie zu den Karten ohne', () => {
    const start = [
      karte('neu', 'angeschrieben', 'Petra Probelauf'),
      karte('heute', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
      karte('woche', 'angeschrieben', 'Max Muster', { board_followup_am: '2026-12-08' }),
      karte('alt', 'angeschrieben', 'Kim Keins'),
    ]
    const { rerender } = zeigen(start)
    expect(ids('Angeschrieben')).toEqual(['heute', 'woche', 'neu', 'alt'])
    // so sieht der Board-Cache nach der Wahl aus (optimistisch, noch vor der Antwort): nur das eine Feld ist anders
    const mitFollowup = (id: string, am: string | null) =>
      (m.karten as BoardKarte[]).map((k) => (k.id === id ? { ...k, board_followup_am: am } : k))
    fireEvent.click(followupOeffnen('alt').getByRole('button', { name: 'In 3 Tagen' }))
    expect(m.followup).toHaveBeenLastCalledWith({ id: 'alt', am: '2026-12-04' })
    m.karten = mitFollowup('alt', '2026-12-04')
    rerender(baum())
    expect(ids('Angeschrieben')).toEqual(['heute', 'alt', 'woche', 'neu'])
    fireEvent.click(followupOeffnen('heute').getByRole('button', { name: 'Erledigt' }))
    m.karten = mitFollowup('heute', null)
    rerender(baum())
    // ohne Follow-up steht sie wieder bei den Karten ohne – dort in der gelieferten Reihenfolge, also hinter „neu“
    expect(ids('Angeschrieben')).toEqual(['alt', 'woche', 'neu', 'heute'])
    fireEvent.click(followupOeffnen('woche').getByRole('button', { name: 'In 3 Monaten' }))
    m.karten = mitFollowup('woche', '2027-03-01')
    rerender(baum())
    expect(ids('Angeschrieben')).toEqual(['alt', 'woche', 'neu', 'heute'])
    expect(followupVon('woche')).toHaveTextContent('Follow-up am 01.03.')
  })

  it('eine Karte, die in eine andere Liste gezogen wurde, steht dort nach ihrem Follow-up – nicht einfach oben', () => {
    const start = [
      karte('gezogen', 'gespraech', 'Petra Probelauf', {
        board_followup_am: '2026-12-08',
        board_seit: '2026-12-01T08:00:00+00:00',
      }),
      karte('g-heute', 'gespraech', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
      karte('g-ohne', 'gespraech', 'Kim Keins'),
    ]
    zeigen(start)
    // zuletzt hineingekommen – und trotzdem hinter der Karte, die heute fällig ist
    expect(ids('Gespräch vereinbart')).toEqual(['g-heute', 'gezogen', 'g-ohne'])
  })

  it('lange Liste: „Weitere anzeigen“ legt in derselben Reihenfolge nach – die fälligen stehen unter den ersten 50', () => {
    zeigen([
      ...Array.from({ length: 55 }, (_, i) => karte(`k${i}`, 'angeschrieben', `Test Person ${i}`)),
      karte('faellig', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
    ])
    expect(ids('Angeschrieben').slice(0, 3)).toEqual(['faellig', 'k0', 'k1'])
    expect(ids('Angeschrieben')).toHaveLength(50)
    fireEvent.click(within(liste('Angeschrieben')).getByRole('button', { name: 'Weitere anzeigen' }))
    expect(ids('Angeschrieben')).toHaveLength(56)
    expect(ids('Angeschrieben').at(-1)).toBe('k54')
  })
})

describe('Board: Karte öffnen und die Zurück-Taste', () => {
  it('Öffnen legt einen markierten Verlaufseintrag an; „Zurück“ des Browsers schließt und bleibt auf dem Board', () => {
    zeigen([karte('a', 'angeschrieben')])
    expect(screen.getByTestId('verlauf')).toHaveTextContent(/^POP$/)
    fireEvent.click(within(karteVon('a')).getByRole('button', { name: 'Petra Probelauf' }))
    expect(screen.getByTestId('ort')).toHaveTextContent('/leads?lead=a')
    // PUSH (nicht REPLACE) und die Marke, an der die Hülle erkennt: „Schließen“ darf einen Schritt zurück
    expect(screen.getByTestId('verlauf')).toHaveTextContent(/^PUSH Blatt$/)
    fireEvent.click(screen.getByRole('button', { name: 'Browser zurück' }))
    expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/)
    expect(screen.getByRole('heading', { level: 1, name: 'Leads' })).toBeInTheDocument()
  })

  it('steht schon ein Lead in der Adresse (Direktaufruf), ersetzt eine Karte ihn – kein zweiter Eintrag, keine Marke', () => {
    zeigen([karte('a', 'angeschrieben')], '/leads?lead=x')
    fireEvent.click(within(karteVon('a')).getByRole('button', { name: 'Petra Probelauf' }))
    expect(screen.getByTestId('ort')).toHaveTextContent('/leads?lead=a')
    expect(screen.getByTestId('verlauf')).toHaveTextContent(/^REPLACE$/)
  })
})

describe('Board: Suche, Filter, lange Listen', () => {
  const karten = [
    karte('a', 'angeschrieben', 'Petra Probelauf'),
    karte('b', 'angeschrieben', 'Max Muster', { owner_id: M, company_name: 'Muster Solar GmbH' }),
    karte('c', 'gespraech', 'Jana Kurz', { owner_id: M }),
  ]

  it('Suche filtert die Anzeige über Name und Firma; leere Listen heißen dann „Keine Treffer“', () => {
    zeigen(karten)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'solar' } })
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['b'])
    expect(kartenIn('Gespräch vereinbart')).toHaveLength(0)
    expect(within(liste('Gespräch vereinbart')).getByText('Keine Treffer')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: '' } })
    expect(kartenIn('Angeschrieben')).toHaveLength(2)
  })

  it('Personen-Filter Alle · Vincent · Mike', () => {
    zeigen(karten)
    const filter = within(screen.getByRole('group', { name: 'Zugehörigkeit' }))
    expect(filter.getAllByRole('button').map((b) => b.textContent)).toEqual(['Alle', 'Vincent', 'Mike'])
    expect(filter.getByRole('button', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(filter.getByRole('button', { name: 'Mike' }))
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['b'])
    expect(kartenIn('Gespräch vereinbart').map((k) => k.dataset['karte'])).toEqual(['c'])
    fireEvent.click(filter.getByRole('button', { name: 'Vincent' }))
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['a'])
    fireEvent.click(filter.getByRole('button', { name: 'Alle' }))
    expect(kartenIn('Angeschrieben')).toHaveLength(2)
  })

  it('merkt sich die gewählte Zugehörigkeit auf diesem Gerät: beim nächsten Öffnen gilt sie wieder', () => {
    const erstes = zeigen(karten)
    fireEvent.click(within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Mike' }))
    expect(window.localStorage.getItem('crm:board:person')).toBe(M)
    erstes.unmount()
    zeigen(karten)
    const filter = within(screen.getByRole('group', { name: 'Zugehörigkeit' }))
    expect(filter.getByRole('button', { name: 'Mike' })).toHaveAttribute('aria-pressed', 'true')
    expect(kartenIn('Angeschrieben').map((k) => k.dataset['karte'])).toEqual(['b'])
    // „Alle“ löscht den Merkzettel wieder
    fireEvent.click(filter.getByRole('button', { name: 'Alle' }))
    expect(window.localStorage.getItem('crm:board:person')).toBeNull()
    expect(kartenIn('Angeschrieben')).toHaveLength(2)
  })

  it('eine gemerkte Person, die es nicht mehr gibt, zeigt „Alle“ statt eines leeren Boards', () => {
    window.localStorage.setItem('crm:board:person', 'member-weg')
    zeigen(karten)
    const filter = within(screen.getByRole('group', { name: 'Zugehörigkeit' }))
    expect(filter.getByRole('button', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'true')
    expect(kartenIn('Angeschrieben')).toHaveLength(2)
  })

  it('lange Liste: zunächst 50 Karten, „Weitere anzeigen“ legt nach', () => {
    zeigen(Array.from({ length: 60 }, (_, i) => karte(`k${i}`, 'angeschrieben', `Test Person ${i}`)))
    expect(kopf('Angeschrieben')).toHaveTextContent(/^Angeschrieben60 Karten$/)
    expect(kartenIn('Angeschrieben')).toHaveLength(50)
    fireEvent.click(within(liste('Angeschrieben')).getByRole('button', { name: 'Weitere anzeigen' }))
    expect(kartenIn('Angeschrieben')).toHaveLength(60)
    expect(screen.queryByRole('button', { name: 'Weitere anzeigen' })).toBeNull()
  })

  // Der Knopf entfernt sich mit dem letzten Nachlegen selbst – der Fokus fiel auf <body>
  it('lange Liste: nach „Weitere anzeigen“ bekommt die erste neu gezeigte Karte den Fokus – auf ihrem Namen', () => {
    zeigen(Array.from({ length: 110 }, (_, i) => karte(`k${i}`, 'angeschrieben', `Test Person ${i}`)))
    const weitere = () => within(liste('Angeschrieben')).getByRole('button', { name: 'Weitere anzeigen' })
    const nameVon = (id: string) => karteVon(id).querySelector('h3 button')
    // wie mit der Tastatur: der Knopf hat den Fokus und wird ausgelöst
    weitere().focus()
    fireEvent.click(weitere())
    expect(kartenIn('Angeschrieben')).toHaveLength(100)
    expect(nameVon('k50')).toHaveFocus()
    expect(nameVon('k50')).toHaveTextContent('Test Person 50')
    // beim letzten Nachlegen verschwindet der Knopf: der Fokus landet trotzdem auf einer Karte, nicht auf <body>
    weitere().focus()
    fireEvent.click(weitere())
    expect(screen.queryByRole('button', { name: 'Weitere anzeigen' })).toBeNull()
    expect(nameVon('k100')).toHaveFocus()
  })

  it('lange Liste: lag der Fokus nicht auf „Weitere anzeigen“ (Mausklick in Safari), wird er nicht versetzt', () => {
    zeigen(Array.from({ length: 60 }, (_, i) => karte(`k${i}`, 'angeschrieben', `Test Person ${i}`)))
    fireEvent.click(within(liste('Angeschrieben')).getByRole('button', { name: 'Weitere anzeigen' }))
    expect(kartenIn('Angeschrieben')).toHaveLength(60)
    expect(document.body).toHaveFocus()
  })

  // 25.11.2026: „… liegt schon in …“ für eine Karte jenseits der ersten 50 – nach 2,5 s klappte die Liste zurück
  it('lange Liste: eine hervorgehobene Karte weiter unten bleibt zu sehen, auch wenn das Hervorheben endet', () => {
    const karten = Array.from({ length: 64 }, (_, i) => karte(`k${i}`, 'angeschrieben', `Test Person ${i}`))
    const zeichne = (hervorgehoben: string | null) => (
      <Liste
        liste="angeschrieben"
        titel="Angeschrieben"
        karten={karten}
        members={[]}
        hervorgehoben={hervorgehoben}
        heute="2026-12-01"
        onOeffnen={vi.fn()}
        onFollowup={vi.fn()}
      />
    )
    const { rerender } = render(zeichne(null))
    expect(kartenIn('Angeschrieben')).toHaveLength(50)
    rerender(zeichne('k58'))
    expect(kartenIn('Angeschrieben')).toHaveLength(59)
    expect(karteVon('k58')).toHaveAttribute('data-hervorgehoben')
    rerender(zeichne(null))
    expect(kartenIn('Angeschrieben')).toHaveLength(59)
    expect(karteVon('k58')).not.toHaveAttribute('data-hervorgehoben')
    // „Weitere anzeigen“ legt von dort aus nach
    fireEvent.click(within(liste('Angeschrieben')).getByRole('button', { name: 'Weitere anzeigen' }))
    expect(kartenIn('Angeschrieben')).toHaveLength(64)
  })
})

describe('Board: Lead hinzufügen', () => {
  const oeffnen = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Lead hinzufügen' }))
    return within(screen.getByRole('dialog', { name: 'Lead hinzufügen' }))
  }
  const ausfuellen = (d: ReturnType<typeof oeffnen>, vor: string, nach: string, link = '') => {
    fireEvent.change(d.getByLabelText('Vorname'), { target: { value: vor } })
    fireEvent.change(d.getByLabelText('Nachname'), { target: { value: nach } })
    fireEvent.change(d.getByLabelText('LinkedIn-Link'), { target: { value: link } })
  }

  it('neu: schickt Name, Link, Zugehörigkeit (voreingestellt: ich) und die geratene Anrede; die Karte wird hervorgehoben', async () => {
    m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'neu', liste: 'angeschrieben', owner_id: V })
    zeigen([karte('neu', 'angeschrieben', 'Petra Probelauf')])
    const d = oeffnen()
    expect(
      within(d.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Vincent' }),
    ).toHaveAttribute('aria-pressed', 'true')
    ausfuellen(d, 'Petra', 'Probelauf', 'https://www.linkedin.com/in/petra-probelauf')
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(m.anlegen).toHaveBeenCalledWith({
      vorname: 'Petra',
      nachname: 'Probelauf',
      linkedinUrl: 'https://www.linkedin.com/in/petra-probelauf',
      ownerId: V,
      anrede: 'frau',
      // vorbelegt mit heute (die Uhr steht auf dem 01.12.2026)
      angeschriebenAm: '2026-12-01',
    })
    expect(karteVon('neu')).toHaveAttribute('data-hervorgehoben')
    expect(m.toast).not.toHaveBeenCalled()
  })

  // 26.11.2026 (Vincent: „beim Anlegen einer Karte anklicken können, welchen Leitfaden wir benutzt haben“)
  describe('Leitfaden', () => {
    const vorlage = (id: string, name: string, extra: object = {}) => ({
      id,
      name,
      channel: 'linkedin',
      archiviert_at: null,
      ...extra,
    })
    const ZWEI = [
      vorlage('lf-b', 'Probe-Eröffnung B'),
      vorlage('lf-a', 'Probe-Eröffnung A'),
      vorlage('lf-alt', 'Archivierte Eröffnung', { archiviert_at: '2026-11-25T08:00:00+00:00' }),
      vorlage('lf-mail', 'E-Mail-Vorlage', { channel: 'email' }),
    ]
    const wahl = (d: ReturnType<typeof oeffnen>) => d.getByLabelText('Leitfaden') as HTMLSelectElement
    const namen = (d: ReturnType<typeof oeffnen>) => Array.from(wahl(d).options).map((o) => o.textContent)

    it('ohne Leitfäden gibt es das Feld nicht', () => {
      zeigen([])
      expect(oeffnen().queryByLabelText('Leitfaden')).toBeNull()
    })

    it('bietet die Leitfäden der Leitfäden-Seite an (nach Namen), keiner ist vorgewählt; die Wahl geht mit', async () => {
      m.vorlagen = ZWEI
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: V })
      zeigen([])
      const d = oeffnen()
      expect(namen(d)).toEqual(['Kein Leitfaden', 'Probe-Eröffnung A', 'Probe-Eröffnung B'])
      expect(wahl(d).value).toBe('')
      fireEvent.change(wahl(d), { target: { value: 'lf-b' } })
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(m.anlegen).toHaveBeenCalledWith(expect.objectContaining({ vorname: 'Petra', leitfadenId: 'lf-b' }))
    })

    it('merkt sich die letzte Wahl: beim nächsten Anlegen ist derselbe Leitfaden vorgewählt', async () => {
      m.vorlagen = ZWEI
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: V })
      zeigen([])
      let d = oeffnen()
      fireEvent.change(wahl(d), { target: { value: 'lf-a' } })
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      d = oeffnen()
      expect(wahl(d).value).toBe('lf-a')
      ausfuellen(d, 'Otto', 'Ohnelink')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(m.anlegen).toHaveBeenCalledTimes(2))
      expect(m.anlegen).toHaveBeenLastCalledWith(expect.objectContaining({ vorname: 'Otto', leitfadenId: 'lf-a' }))
    })

    it('„Kein Leitfaden“ bewusst gewählt: es geht keiner mit, und gemerkt ist danach auch keiner', async () => {
      m.vorlagen = ZWEI
      window.localStorage.setItem('crm:board:leitfaden', 'lf-a')
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: V })
      zeigen([])
      const d = oeffnen()
      expect(wahl(d).value).toBe('lf-a')
      fireEvent.change(wahl(d), { target: { value: '' } })
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(m.anlegen.mock.calls[0]?.[0].leitfadenId).toBeUndefined()
      expect(window.localStorage.getItem('crm:board:leitfaden')).toBeNull()
    })

    it('gibt es nur einen Leitfaden, ist er vorgewählt; ein gemerkter, den es nicht mehr gibt, zählt nicht', () => {
      m.vorlagen = [ZWEI[0], ZWEI[2]]
      window.localStorage.setItem('crm:board:leitfaden', 'lf-alt')
      zeigen([])
      expect(wahl(oeffnen()).value).toBe('lf-b')
    })
  })

  // 01.12.2026: beim Anlegen gleich sagen, wann die Person noch einmal angeschrieben wird
  describe('Follow-up', () => {
    const wahl = (d: ReturnType<typeof oeffnen>) => d.getByRole('group', { name: 'Follow-up' })
    const gewaehlt = (d: ReturnType<typeof oeffnen>) =>
      within(wahl(d))
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent)
    const hinzufuegen = async (d: ReturnType<typeof oeffnen>, vor: string, nach: string) => {
      ausfuellen(d, vor, nach)
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    beforeEach(() => {
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: V })
    })

    it('Auswahl „Keins · In 3 Tagen · In 1 Woche · In 2 Wochen“ mit großen Flächen; ohne Merken ist „Keins“ gewählt und es geht keins mit', async () => {
      zeigen([])
      const d = oeffnen()
      expect(
        within(wahl(d))
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual(['Keins', 'In 3 Tagen', 'In 1 Woche', 'In 2 Wochen'])
      expect(gewaehlt(d)).toEqual(['Keins'])
      expect(wahl(d)).toHaveClass('h-11!', 'w-full')
      await hinzufuegen(d, 'Petra', 'Probelauf')
      expect(m.anlegen.mock.calls[0]?.[0].followupAm).toBeUndefined()
      expect(window.localStorage.getItem('crm:board:followup')).toBeNull()
    })

    it.each([
      ['In 3 Tagen', '2026-12-04'],
      ['In 1 Woche', '2026-12-08'],
      ['In 2 Wochen', '2026-12-15'],
    ])('„%s“ geht als Datum %s an useKarteAnlegen', async (name, tag) => {
      zeigen([])
      const d = oeffnen()
      fireEvent.click(within(wahl(d)).getByRole('button', { name }))
      expect(gewaehlt(d)).toEqual([name])
      await hinzufuegen(d, 'Petra', 'Probelauf')
      expect(m.anlegen).toHaveBeenCalledWith(expect.objectContaining({ vorname: 'Petra', followupAm: tag }))
    })

    it('merkt sich die letzte Wahl: beim nächsten Anlegen ist sie vorgewählt – der Tag zählt dann ab dem neuen Heute', async () => {
      zeigen([])
      let d = oeffnen()
      fireEvent.click(within(wahl(d)).getByRole('button', { name: 'In 1 Woche' }))
      await hinzufuegen(d, 'Petra', 'Probelauf')
      expect(window.localStorage.getItem('crm:board:followup')).toBe('7')
      // am nächsten Morgen (Mittwoch, 02.12.)
      vi.setSystemTime(new Date('2026-12-02T08:00:00+01:00'))
      act(() => {
        window.dispatchEvent(new Event('focus'))
      })
      d = oeffnen()
      expect(gewaehlt(d)).toEqual(['In 1 Woche'])
      await hinzufuegen(d, 'Otto', 'Ohnelink')
      expect(m.anlegen).toHaveBeenLastCalledWith(expect.objectContaining({ vorname: 'Otto', followupAm: '2026-12-09' }))
    })

    it('„Keins“ bewusst gewählt: es geht keines mit, und gemerkt ist danach auch keines', async () => {
      window.localStorage.setItem('crm:board:followup', '14')
      zeigen([])
      const d = oeffnen()
      expect(gewaehlt(d)).toEqual(['In 2 Wochen'])
      fireEvent.click(within(wahl(d)).getByRole('button', { name: 'Keins' }))
      await hinzufuegen(d, 'Petra', 'Probelauf')
      expect(m.anlegen.mock.calls[0]?.[0].followupAm).toBeUndefined()
      expect(window.localStorage.getItem('crm:board:followup')).toBeNull()
    })

    it('abgebrochen: die Wahl im Dialog wird nicht gemerkt', () => {
      zeigen([])
      let d = oeffnen()
      fireEvent.click(within(wahl(d)).getByRole('button', { name: 'In 2 Wochen' }))
      fireEvent.click(d.getByRole('button', { name: 'Abbrechen' }))
      d = oeffnen()
      expect(gewaehlt(d)).toEqual(['Keins'])
      expect(window.localStorage.getItem('crm:board:followup')).toBeNull()
    })

    it('ist „Heute fällig“ an, geht es nach dem Anlegen aus – die neue Karte ist nie schon fällig und soll zu sehen sein', async () => {
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'neu', liste: 'angeschrieben', owner_id: V })
      zeigen([
        karte('neu', 'angeschrieben', 'Petra Probelauf', { board_followup_am: '2026-12-04' }),
        karte('h', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' }),
      ])
      fireEvent.click(screen.getByRole('button', { name: 'Heute fällig 1' }))
      expect(karteVon('neu')).toBeNull()
      await hinzufuegen(oeffnen(), 'Petra', 'Probelauf')
      expect(screen.getByRole('button', { name: 'Heute fällig 1' })).toHaveAttribute('aria-pressed', 'false')
      expect(karteVon('neu')).toHaveAttribute('data-hervorgehoben')
    })

    it('„schon da“ mit fälligem Follow-up: „Heute fällig“ bleibt an, die Karte steht ja dort', async () => {
      m.anlegen.mockResolvedValue({ status: 'schon_da', lead_id: 'h', liste: 'angeschrieben', owner_id: V })
      zeigen([karte('h', 'angeschrieben', 'Hanna Heute', { board_followup_am: '2026-12-01' })])
      fireEvent.click(screen.getByRole('button', { name: 'Heute fällig 1' }))
      await hinzufuegen(oeffnen(), 'Hanna', 'Heute')
      expect(screen.getByRole('button', { name: 'Heute fällig 1' })).toHaveAttribute('aria-pressed', 'true')
      expect(karteVon('h')).toHaveAttribute('data-hervorgehoben')
    })
  })

  // 03.12.2026 (Mike: „dass man eintragen kann, wann die Leads angeschrieben wurden … volle Kontrolle … was in den KPIs steht“)
  describe('Angeschrieben am', () => {
    const feld = (d: ReturnType<typeof oeffnen>) => d.getByLabelText('Angeschrieben am') as HTMLInputElement
    const danach = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    beforeEach(() => {
      m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: V })
    })

    it('Datumsfeld, vorbelegt mit heute, höchstens heute; groß wie die anderen Felder, am Telefon 16 px', () => {
      zeigen([])
      const d = oeffnen()
      expect(feld(d)).toHaveAttribute('type', 'date')
      expect(feld(d)).toHaveValue('2026-12-01')
      expect(feld(d)).toHaveAttribute('max', '2026-12-01')
      expect(feld(d)).not.toHaveAttribute('min')
      // 44 px hoch (der Rahmen), 16 px Schrift am Telefon – iOS zoomt sonst beim Antippen hinein
      expect(feld(d).parentElement).toHaveClass('h-11')
      expect(feld(d)).toHaveClass('text-[15px]', 'max-md:text-[16px]')
      // ohne Hinweistext, ohne Tastenmarken
      expect(screen.getByRole('dialog').querySelector('kbd')).toBeNull()
      expect(d.queryByRole('alert')).toBeNull()
    })

    it('steht vor dem Follow-up; mit Leitfäden teilt es sich eine Zeile mit „Leitfaden“, am Telefon untereinander', () => {
      m.vorlagen = [{ id: 'lf-a', name: 'Probe-Eröffnung A', channel: 'linkedin', archiviert_at: null }]
      zeigen([])
      const d = oeffnen()
      expect(danach(d.getByRole('group', { name: 'Zugehörigkeit' }), feld(d))).toBe(true)
      expect(danach(d.getByLabelText('Leitfaden'), feld(d))).toBe(true)
      expect(danach(feld(d), d.getByRole('group', { name: 'Follow-up' }))).toBe(true)
      const zeile = feld(d).closest('.grid-cols-2')!
      expect(zeile).toContainElement(d.getByLabelText('Leitfaden'))
      expect(zeile).toHaveClass('max-md:grid-cols-1')
    })

    it('ohne Leitfäden steht es allein in seiner Zeile, in voller Breite', () => {
      zeigen([])
      const d = oeffnen()
      expect(d.queryByLabelText('Leitfaden')).toBeNull()
      expect(feld(d).closest('.grid-cols-2')).toBeNull()
      expect(danach(d.getByRole('group', { name: 'Zugehörigkeit' }), feld(d))).toBe(true)
    })

    it('ein anderer Tag geht als angeschriebenAm an useKarteAnlegen', async () => {
      zeigen([])
      const d = oeffnen()
      fireEvent.change(feld(d), { target: { value: '2026-11-27' } })
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(m.anlegen).toHaveBeenCalledTimes(1)
      expect(m.anlegen).toHaveBeenCalledWith(
        expect.objectContaining({ vorname: 'Petra', angeschriebenAm: '2026-11-27' }),
      )
    })

    it('nicht gemerkt: beim nächsten Öffnen steht wieder heute da – auch nach „Abbrechen“', async () => {
      zeigen([])
      let d = oeffnen()
      fireEvent.change(feld(d), { target: { value: '2026-11-27' } })
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      d = oeffnen()
      expect(feld(d)).toHaveValue('2026-12-01')
      fireEvent.change(feld(d), { target: { value: '2026-11-20' } })
      fireEvent.click(d.getByRole('button', { name: 'Abbrechen' }))
      expect(feld(oeffnen())).toHaveValue('2026-12-01')
    })

    it('über Mitternacht: unangefasst folgt das Feld dem neuen Heute', async () => {
      zeigen([])
      const d = oeffnen()
      vi.setSystemTime(new Date('2026-12-02T00:00:30+01:00'))
      act(() => {
        window.dispatchEvent(new Event('focus'))
      })
      expect(feld(d)).toHaveValue('2026-12-02')
      expect(feld(d)).toHaveAttribute('max', '2026-12-02')
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      await waitFor(() => expect(m.anlegen).toHaveBeenCalledTimes(1))
      expect(m.anlegen.mock.calls[0]![0].angeschriebenAm).toBe('2026-12-02')
    })

    it('leer ist nicht erlaubt: „Bitte ein Datum wählen“ steht am Feld, die Datenbank wird nicht gefragt', () => {
      zeigen([])
      const d = oeffnen()
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.change(feld(d), { target: { value: '' } })
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      expect(d.getByRole('alert')).toHaveTextContent(/^Bitte ein Datum wählen$/)
      expect(feld(d)).toHaveAttribute('aria-invalid', 'true')
      expect(feld(d)).toHaveAccessibleDescription('Bitte ein Datum wählen')
      expect(m.anlegen).not.toHaveBeenCalled()
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('ein getippter Tag nach heute wird abgelehnt – mit dem Satz der Datenbank, ohne Anfrage; korrigiert geht er durch', async () => {
      zeigen([])
      const d = oeffnen()
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.change(feld(d), { target: { value: '2026-12-02' } })
      fireEvent.keyDown(feld(d), { key: 'Enter' })
      expect(d.getByRole('alert')).toHaveTextContent(/^Der Tag des Anschreibens liegt in der Zukunft$/)
      expect(feld(d)).toHaveAttribute('aria-invalid', 'true')
      expect(m.anlegen).not.toHaveBeenCalled()
      fireEvent.change(feld(d), { target: { value: '2026-11-30' } })
      // Enter im Feld schickt ab wie in den Feldern darüber
      fireEvent.keyDown(feld(d), { key: 'Enter' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(m.anlegen.mock.calls[0]![0].angeschriebenAm).toBe('2026-11-30')
    })

    it('lehnt die Datenbank den Tag ab, steht ihr Satz am Feld – nicht unter dem Formular', async () => {
      m.anlegen.mockRejectedValue({ code: 'P0001', message: 'Der Tag des Anschreibens liegt in der Zukunft' })
      zeigen([])
      const d = oeffnen()
      ausfuellen(d, 'Petra', 'Probelauf')
      fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
      expect(await d.findByRole('alert')).toHaveTextContent('Der Tag des Anschreibens liegt in der Zukunft')
      expect(d.getAllByRole('alert')).toHaveLength(1)
      expect(feld(d)).toHaveAttribute('aria-invalid', 'true')
      expect(d.getByLabelText('LinkedIn-Link')).not.toHaveAttribute('aria-invalid')
    })
  })

  it('andere Zugehörigkeit wählbar; Enter im Feld schickt ab; unbekannter Vorname bleibt neutral', async () => {
    m.anlegen.mockResolvedValue({ status: 'neu', lead_id: 'x', liste: 'angeschrieben', owner_id: M })
    zeigen([])
    const d = oeffnen()
    ausfuellen(d, 'Kim', 'Muster')
    fireEvent.click(within(d.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Mike' }))
    fireEvent.keyDown(d.getByLabelText('Nachname'), { key: 'Enter' })
    await waitFor(() => expect(m.anlegen).toHaveBeenCalledTimes(1))
    expect(m.anlegen.mock.calls[0]![0]).toMatchObject({ vorname: 'Kim', ownerId: M, anrede: 'neutral' })
  })

  it('übernommen (Person war schon gespeichert): wie neu – Dialog zu, Karte hervorgehoben, keine Meldung', async () => {
    m.anlegen.mockResolvedValue({ status: 'uebernommen', lead_id: 'alt', liste: 'angeschrieben', owner_id: V })
    zeigen([karte('alt', 'angeschrieben', 'Max Muster')])
    const d = oeffnen()
    ausfuellen(d, 'Max', 'Muster', 'linkedin.com/in/max-muster')
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(karteVon('alt')).toHaveAttribute('data-hervorgehoben')
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('schon da: ruhige Meldung mit der Liste, die Karte wird hervorgehoben – auch wenn Suche und Filter sie verstecken würden', async () => {
    m.anlegen.mockResolvedValue({ status: 'schon_da', lead_id: 'c', liste: 'gespraech', owner_id: M })
    zeigen([karte('a', 'angeschrieben', 'Petra Probelauf'), karte('c', 'gespraech', 'Jana Kurz', { owner_id: M })])
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Vincent' }),
    )
    fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'petra' } })
    expect(karteVon('c')).toBeNull()
    const d = oeffnen()
    ausfuellen(d, 'Jana', 'Kurz', 'linkedin.com/in/jana-kurz')
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith('Jana Kurz liegt schon in „Gespräch vereinbart“.'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(karteVon('c')).toHaveAttribute('data-hervorgehoben')
    expect(
      within(screen.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Alle' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('searchbox', { name: 'Suchen' })).toHaveValue('')
  })

  it('Fehlertext der Datenbank steht direkt im Dialog, der Dialog bleibt offen', async () => {
    m.anlegen.mockRejectedValue({ code: 'P0001', message: 'Diese Person steht auf der Sperrliste' })
    zeigen([])
    const d = oeffnen()
    ausfuellen(d, 'Petra', 'Probelauf', 'linkedin.com/in/petra-probelauf')
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    expect(await d.findByRole('alert')).toHaveTextContent('Diese Person steht auf der Sperrliste')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(d.getByLabelText('Vorname')).toHaveValue('Petra')
  })

  it('kein LinkedIn-Profil-Link: der Text der Datenbank steht am Link-Feld', async () => {
    const text = 'Das ist kein LinkedIn-Profil-Link – er muss linkedin.com/in/… enthalten'
    m.anlegen.mockRejectedValue({ code: 'P0001', message: text })
    zeigen([])
    const d = oeffnen()
    ausfuellen(d, 'Petra', 'Probelauf', 'https://www.linkedin.com/company/muster-solar')
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    expect(await d.findByRole('alert')).toHaveTextContent(text)
    expect(d.getByLabelText('LinkedIn-Link')).toHaveAttribute('aria-invalid', 'true')
  })

  it('ohne Namen fragt der Dialog gar nicht erst die Datenbank', () => {
    zeigen([])
    const d = oeffnen()
    fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
    expect(d.getByRole('alert')).toHaveTextContent('Bitte einen Namen eingeben')
    expect(m.anlegen).not.toHaveBeenCalled()
  })
})
