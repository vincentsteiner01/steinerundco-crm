// Lead-Blatt (25.11.2026) mit gemockten Daten-Hooks: Felder, Speichern (nur Geändertes), alte Leads ohne Liste, „Karte entfernen“
// mit Rückgängig, E-Mail-Bereich (Adresse, Erlaubnis, Widerspruch, Einzelmail), Rückfrage vor dem Verwerfen ungespeicherter
// Änderungen (auch über die Zurück-Taste), ruhiger Kopf ohne Tastenhinweis. Nur erfundene Namen.
// 01.12.2026: Feld „Follow-up“ (Datum, schnelle Flächen, „Kein Follow-up“) – nur für Karten auf dem Board.
// 03.12.2026: fünf Listen (mit „Wiedervorlage“: das Follow-up-Feld zeigt gleich den Tag in drei Monaten), die Fläche
// „In 3 Monaten“ und das Feld „Angeschrieben am“ (höchstens heute, nie leer; gespeichert wird nur, was geändert ist).
// Das Blatt hält Navigationen über `useBlocker` an – das braucht einen Data-Router (createMemoryRouter), kein MemoryRouter.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BLATT_IM_VERLAUF } from '@/features/board/verlauf'
import { MEMBER_M, MEMBER_V, vollerLead } from '@/test/fixtures/leads'
import type { Lead } from '@/types/domain'

const SEIT = '2026-11-25T09:00:00+00:00'

const m = vi.hoisted(() => ({
  lead: null as unknown,
  /** Leitfäden für die Auswahl „Leitfaden“ (useTemplates). */
  vorlagen: [] as unknown[],
  fehler: false,
  /** Fehler der Datenbank beim Laden (`error` von useLead), z. B. `{ code: 'PGRST116' }`. */
  fehlerCode: null as string | null,
  /** Ist der Lead seit dem Öffnen des Blatts neu geladen? (`isFetchedAfterMount`) */
  frisch: true,
  /** Was das Blatt von `useLead` verlangt. */
  option: undefined as unknown,
  refetch: vi.fn(),
  /** Zeichnet das Blatt neu, nachdem ein Test `lead`/`fehler`/`frisch` umgestellt hat (wie ein Neuladen im Hintergrund). */
  neu: null as null | (() => void),
  speichern: vi.fn(),
  verschieben: vi.fn(),
  toast: vi.fn(),
  toastUndo: vi.fn(),
}))

vi.mock('@/data', async () => {
  const { useReducer } = await import('react')
  return {
    // wie TanStack: nach einem gescheiterten Neuladen bleibt der zuletzt geladene Lead stehen (`data` und `isError` zugleich)
    useLead: (_id: string, option?: unknown) => {
      const [, neu] = useReducer((n: number) => n + 1, 0)
      m.neu = neu
      m.option = option
      return {
        data: m.lead ?? undefined,
        isError: m.fehler,
        error: m.fehler && m.fehlerCode ? { code: m.fehlerCode } : m.fehler ? new Error('Netz') : null,
        isFetchedAfterMount: m.frisch,
        refetch: m.refetch,
      }
    },
    useMembers: () => ({
      data: [
        { id: '00000000-0000-4000-8000-000000000002', display_name: 'Mike', email: 'mike@beispiel.test' },
        { id: '00000000-0000-4000-8000-000000000001', display_name: 'Vincent', email: 'vincent@beispiel.test' },
      ],
    }),
  }
})
vi.mock('@/data/templates', () => ({ useTemplates: () => ({ data: m.vorlagen }) }))
vi.mock('@/data/board', () => ({
  useKarteSpeichern: () => ({ mutate: m.speichern, isPending: false }),
  useKarteVerschieben: () => ({ mutateAsync: m.verschieben }),
}))
// Der E-Mail-Bereich selbst ist nicht Teil des Boards – hier zählt nur, dass das Blatt ihn mit dem richtigen Lead einbindet
vi.mock('@/features/email/public', () => ({
  ErlaubnisBadge: ({ lead }: { lead: Lead }) => <span data-testid="erlaubnis">{lead.email_consent_basis}</span>,
  ErlaubnisErfassen: ({ leadId, trigger }: { leadId: string; trigger: ReactNode }) => (
    <span data-testid="erfassen" data-lead={leadId}>
      {trigger}
    </span>
  ),
}))
// Ebenso der Widerspruch-Dialog (components/aktionen): das Blatt reicht nur Lead und Auslöser hinein
vi.mock('@/components/aktionen/WiderspruchErfassen', () => ({
  WiderspruchErfassen: ({
    leadId,
    trigger,
    umfang,
    schlicht,
  }: {
    leadId: string
    trigger: ReactNode
    umfang?: string
    schlicht?: boolean
  }) => (
    <span
      data-testid="widerspruch"
      data-lead={leadId}
      data-umfang={umfang ?? 'alle'}
      data-schlicht={schlicht ? 'ja' : 'nein'}
    >
      {trigger}
    </span>
  ),
}))
vi.mock('@/components/toast', () => ({ toast: m.toast, toastUndo: m.toastUndo, toastFehler: vi.fn() }))

import { LeadBlatt } from './LeadBlatt'

function lead(patch: Partial<Lead> = {}): Lead {
  return vollerLead(1, {
    first_name: 'Petra',
    last_name: 'Probelauf',
    full_name: 'Petra Probelauf',
    salutation: 'frau',
    company_id: null,
    company_name: null,
    linkedin_url: 'https://www.linkedin.com/in/petra-probelauf/',
    owner_id: MEMBER_V,
    notes: null,
    email: null,
    board_liste: 'angeschrieben',
    board_seit: SEIT,
    board_angeschrieben_am: '2026-11-25',
    ...patch,
  })
}

function Ort() {
  const { pathname, search } = useLocation()
  return <output data-testid="ort">{pathname + search}</output>
}

type Eintrag = string | { pathname: string; search?: string; state?: unknown }

/** Rendert das Blatt in einem Data-Router. Ohne `eintraege` steht nur `<pfad>?lead=<id>` im Verlauf. */
function rendern(leadId: string, eintraege: Eintrag[]) {
  const onClose = vi.fn()
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            <LeadBlatt leadId={leadId} onClose={onClose} />
            <Ort />
          </>
        ),
      },
    ],
    { initialEntries: eintraege, initialIndex: eintraege.length - 1 },
  )
  render(<RouterProvider router={router} />)
  return { onClose, router }
}

function zeigen(l: Lead, pfad = '/leads', eintraege?: Eintrag[]) {
  m.lead = l
  const r = rendern(l.id, eintraege ?? [`${pfad}?lead=${l.id}`])
  return { ...r, blatt: within(screen.getByRole('dialog')) }
}

/** Stellt den Stand von `useLead` um und zeichnet neu – so sieht das Blatt ein Neuladen im Hintergrund. */
const neuladen = (stand: { lead?: Lead; fehler?: boolean; frisch?: boolean }) =>
  act(() => {
    if (stand.lead !== undefined) m.lead = stand.lead
    if (stand.fehler !== undefined) m.fehler = stand.fehler
    if (stand.frisch !== undefined) m.frisch = stand.frisch
    m.neu?.()
  })

const frage = () => screen.findByRole('dialog', { name: 'Änderungen verwerfen?' })
const keineFrage = () => expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull()

const gewaehlt = (gruppe: HTMLElement) =>
  within(gruppe)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)

beforeEach(() => {
  m.vorlagen = []
  m.fehler = false
  m.fehlerCode = null
  m.frisch = true
  m.refetch.mockClear()
  m.speichern.mockReset().mockImplementation((_v: unknown, o?: { onSuccess?: () => void }) => o?.onSuccess?.())
  m.verschieben.mockReset().mockResolvedValue(null)
  m.toast.mockClear()
  m.toastUndo.mockClear()
})

describe('Lead-Blatt', () => {
  it('zeigt die Felder des Leads: Name, Anrede, Firma, Link, Zugehörigkeit, Liste, Angeschrieben am, Follow-up, Notiz', () => {
    const { blatt } = zeigen(lead({ company_name: 'Muster Solar GmbH', notes: 'Ruft Dienstag zurück' }))
    expect(screen.getByRole('dialog', { name: 'Petra Probelauf' })).toBeInTheDocument()
    expect(blatt.getByLabelText('Vorname')).toHaveValue('Petra')
    expect(blatt.getByLabelText('Nachname')).toHaveValue('Probelauf')
    expect(blatt.getByLabelText('Firma')).toHaveValue('Muster Solar GmbH')
    expect(blatt.getByLabelText('Firma')).toBeEnabled()
    expect(blatt.getByLabelText('LinkedIn-Link')).toHaveValue('https://www.linkedin.com/in/petra-probelauf/')
    expect(blatt.getByLabelText('Notiz')).toHaveValue('Ruft Dienstag zurück')
    expect(gewaehlt(blatt.getByRole('group', { name: 'Anrede' }))).toEqual(['Frau'])
    expect(
      within(blatt.getByRole('group', { name: 'Zugehörigkeit' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Vincent', 'Mike'])
    expect(gewaehlt(blatt.getByRole('group', { name: 'Zugehörigkeit' }))).toEqual(['Vincent'])
    expect(
      within(blatt.getByRole('group', { name: 'Liste' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Angeschrieben', 'Gespräch vereinbart', 'Im Geschäft', 'Wiedervorlage', 'Verloren'])
    expect(gewaehlt(blatt.getByRole('group', { name: 'Liste' }))).toEqual(['Angeschrieben'])
    expect(blatt.getByLabelText('Angeschrieben am')).toHaveValue('2026-11-25')
    expect(blatt.getByLabelText('Follow-up')).toHaveValue('')
  })

  // Fünf Listentitel passen nicht in eine Zeile – auch nicht im 440 px breiten Blatt
  it('„Liste“: fünf Möglichkeiten in zwei Spalten, die fünfte reicht über beide – am Telefon wie am Schreibtisch', () => {
    const { blatt } = zeigen(lead())
    const gruppe = blatt.getByRole('group', { name: 'Liste' })
    expect(within(gruppe).getAllByRole('button')).toHaveLength(5)
    expect(gruppe).toHaveClass('grid!', 'grid-cols-2', 'w-full', 'h-auto!')
    expect(gruppe).toHaveClass('[&>button:last-child:nth-child(odd)]:col-span-2')
    // jede Fläche 40 px hoch, der Text mittig
    expect(gruppe).toHaveClass('[&>button]:h-10', '[&>button]:justify-center')
    expect(gruppe.lastElementChild).toHaveTextContent('Verloren')
  })

  // 26.11.2026: der benutzte Leitfaden lässt sich im Blatt nachtragen und ändern
  describe('Leitfaden', () => {
    const vorlage = (id: string, name: string, extra: object = {}) => ({
      id,
      name,
      channel: 'linkedin',
      archiviert_at: null,
      ...extra,
    })
    const VORLAGEN = [
      vorlage('lf-b', 'Probe-Eröffnung B'),
      vorlage('lf-a', 'Probe-Eröffnung A'),
      vorlage('lf-alt', 'Archivierte Eröffnung', { archiviert_at: '2026-11-25T08:00:00+00:00' }),
    ]
    const wahl = (blatt: ReturnType<typeof zeigen>['blatt']) => blatt.getByLabelText('Leitfaden') as HTMLSelectElement

    it('ohne Leitfäden gibt es das Feld nicht', () => {
      expect(zeigen(lead()).blatt.queryByLabelText('Leitfaden')).toBeNull()
    })

    it('zeigt den Leitfaden der Karte; ändern speichert nur dieses Feld', () => {
      m.vorlagen = VORLAGEN
      const l = lead({ board_leitfaden_id: 'lf-a' })
      const { blatt } = zeigen(l)
      expect(wahl(blatt).value).toBe('lf-a')
      expect(Array.from(wahl(blatt).options).map((o) => o.textContent)).toEqual([
        'Kein Leitfaden',
        'Probe-Eröffnung A',
        'Probe-Eröffnung B',
      ])
      fireEvent.change(wahl(blatt), { target: { value: 'lf-b' } })
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_leitfaden_id: 'lf-b' } })
    })

    it('ein inzwischen archivierter Leitfaden bleibt stehen und wählbar; „Kein Leitfaden“ leert das Feld', () => {
      m.vorlagen = VORLAGEN
      const l = lead({ board_leitfaden_id: 'lf-alt' })
      const { blatt } = zeigen(l)
      expect(wahl(blatt).value).toBe('lf-alt')
      expect(within(wahl(blatt)).getByRole('option', { name: 'Archivierte Eröffnung' })).toBeInTheDocument()
      fireEvent.change(wahl(blatt), { target: { value: '' } })
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_leitfaden_id: null } })
    })
  })

  // 01.12.2026 (Mike: „auf die Karte klicken … und da würde ich noch mal die Möglichkeit geben, Follow-ups zu bearbeiten“)
  describe('Follow-up', () => {
    // Dienstag, 1. Dezember 2026 – nur das Datum steht still
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00+01:00'), toFake: ['Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    type Blatt = ReturnType<typeof zeigen>['blatt']
    const datum = (blatt: Blatt) => blatt.getByLabelText('Follow-up')
    const flaechen = (blatt: Blatt) => blatt.getByRole('group', { name: 'Follow-up wählen' })
    const waehle = (blatt: Blatt, name: string) =>
      fireEvent.click(within(flaechen(blatt)).getByRole('button', { name }))
    const speichern = (blatt: Blatt) => fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))

    it('Datumsfeld ab heute, darunter vier schnelle Flächen und „Kein Follow-up“; ohne Eintrag ist „Kein Follow-up“ gewählt', () => {
      const { blatt } = zeigen(lead())
      expect(datum(blatt)).toHaveAttribute('type', 'date')
      expect(datum(blatt)).toHaveAttribute('min', '2026-12-01')
      expect(datum(blatt)).toHaveValue('')
      expect(
        within(flaechen(blatt))
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual(['In 3 Tagen', 'In 1 Woche', 'In 2 Wochen', 'In 3 Monaten', 'Kein Follow-up'])
      expect(gewaehlt(flaechen(blatt))).toEqual(['Kein Follow-up'])
      // zwei Spalten wie die Listen darüber: die vier Tage als 2 × 2, „Kein Follow-up“ darunter über beide Spalten
      expect(flaechen(blatt)).toHaveClass('grid-cols-2', '[&>button:last-child:nth-child(odd)]:col-span-2')
      // steht zwischen „Liste“ und „Notiz“
      const danach = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
      expect(danach(blatt.getByRole('group', { name: 'Liste' }), datum(blatt))).toBe(true)
      expect(danach(flaechen(blatt), blatt.getByLabelText('Notiz'))).toBe(true)
    })

    it('zeigt den Tag der Karte; eine schnelle Fläche setzt Datum und Auswahl, gespeichert wird nur dieses Feld', () => {
      const l = lead({ board_followup_am: '2026-12-20' })
      const { blatt, onClose } = zeigen(l)
      expect(datum(blatt)).toHaveValue('2026-12-20')
      // ein eigenes Datum: keine der Flächen ist gewählt
      expect(gewaehlt(flaechen(blatt))).toEqual([])
      waehle(blatt, 'In 1 Woche')
      expect(datum(blatt)).toHaveValue('2026-12-08')
      expect(gewaehlt(flaechen(blatt))).toEqual(['In 1 Woche'])
      speichern(blatt)
      expect(m.speichern).toHaveBeenCalledTimes(1)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2026-12-08' } })
      expect(m.toast).toHaveBeenCalledWith('Gespeichert.')
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['In 3 Tagen', '2026-12-04'],
      ['In 1 Woche', '2026-12-08'],
      ['In 2 Wochen', '2026-12-15'],
      // Dienstag 01.12.2026 + 3 Monate = Montag 01.03.2027
      ['In 3 Monaten', '2027-03-01'],
    ])('„%s“ ergibt den %s', (name, tag) => {
      const l = lead()
      const { blatt } = zeigen(l)
      waehle(blatt, name)
      expect(datum(blatt)).toHaveValue(tag)
      expect(gewaehlt(flaechen(blatt))).toEqual([name])
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: tag } })
    })

    it('fällt der Tag auf Wochenende oder Feiertag, gilt der nächste Werktag', () => {
      // Mittwoch, 02.12.2026: + 3 Tage ist ein Samstag → Montag, 07.12.
      vi.setSystemTime(new Date('2026-12-02T10:00:00+01:00'))
      const l = lead()
      const { blatt } = zeigen(l)
      waehle(blatt, 'In 3 Tagen')
      expect(datum(blatt)).toHaveValue('2026-12-07')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2026-12-07' } })
    })

    it('ein Datum von Hand wird als Kalendertag gespeichert', () => {
      const l = lead()
      const { blatt } = zeigen(l)
      fireEvent.change(datum(blatt), { target: { value: '2027-01-12' } })
      expect(gewaehlt(flaechen(blatt))).toEqual([])
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2027-01-12' } })
    })

    it('„Kein Follow-up“ leert es', () => {
      const l = lead({ board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      expect(gewaehlt(flaechen(blatt))).toEqual(['In 1 Woche'])
      waehle(blatt, 'Kein Follow-up')
      expect(datum(blatt)).toHaveValue('')
      expect(gewaehlt(flaechen(blatt))).toEqual(['Kein Follow-up'])
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: null } })
    })

    it('geleertes Datumsfeld: „Kein Follow-up“ ist gewählt, gespeichert wird null', () => {
      const l = lead({ board_followup_am: '2026-12-20' })
      const { blatt } = zeigen(l)
      fireEvent.change(datum(blatt), { target: { value: '' } })
      expect(gewaehlt(flaechen(blatt))).toEqual(['Kein Follow-up'])
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: null } })
    })

    it('wieder auf den alten Tag gestellt ist keine Änderung: Speichern schließt nur', () => {
      const { blatt, onClose } = zeigen(lead({ board_followup_am: '2026-12-08' }))
      waehle(blatt, 'In 2 Wochen')
      waehle(blatt, 'In 1 Woche')
      speichern(blatt)
      expect(m.speichern).not.toHaveBeenCalled()
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('ein geändertes Follow-up ist eine ungespeicherte Änderung: „Abbrechen“ fragt nach', async () => {
      const { blatt, onClose } = zeigen(lead())
      waehle(blatt, 'In 3 Tagen')
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      expect(await frage()).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('zusammen mit anderen Feldern: ein Speichern, jedes geänderte Feld im Patch', () => {
      const l = lead()
      const { blatt } = zeigen(l)
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      fireEvent.click(
        within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Gespräch vereinbart' }),
      )
      waehle(blatt, 'In 2 Wochen')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { notes: 'Ruft Dienstag zurück', board_liste: 'gespraech', board_followup_am: '2026-12-15' },
      })
    })

    it('Lead ohne Liste: kein Feld „Follow-up“; eine Liste wählen blendet es ein, beides wird zusammen gespeichert', () => {
      const l = lead({ board_liste: null, board_seit: null })
      const { blatt } = zeigen(l, '/email')
      expect(blatt.queryByLabelText('Follow-up')).toBeNull()
      expect(blatt.queryByRole('group', { name: 'Follow-up wählen' })).toBeNull()
      fireEvent.click(
        within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Angeschrieben' }),
      )
      waehle(blatt, 'In 3 Tagen')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { board_liste: 'angeschrieben', board_followup_am: '2026-12-04' },
      })
    })

    // Der Server leert das Follow-up, wenn die Karte nach „Verloren“ geht – das Blatt bietet es dann gar nicht erst an
    it('wandert die Karte nach „Verloren“, verschwindet das Feld und kein Follow-up geht mit; zurück gewählt ist es wieder da', () => {
      const l = lead({ board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      const liste = within(blatt.getByRole('group', { name: 'Liste' }))
      waehle(blatt, 'In 2 Wochen')
      fireEvent.click(liste.getByRole('button', { name: 'Verloren' }))
      expect(blatt.queryByLabelText('Follow-up')).toBeNull()
      fireEvent.click(liste.getByRole('button', { name: 'Angeschrieben' }))
      expect(datum(blatt)).toHaveValue('2026-12-15')
      fireEvent.click(liste.getByRole('button', { name: 'Verloren' }))
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'verloren' } })
    })

    it('liegt die Karte schon in „Verloren“, lässt sich dort ein Follow-up eintragen (doch noch einmal anschreiben)', () => {
      const l = lead({ board_liste: 'verloren' })
      const { blatt } = zeigen(l)
      waehle(blatt, 'In 1 Woche')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2026-12-08' } })
    })

    it('alter Lead mit Widerspruch, nicht auf dem Board: kein Feld „Follow-up“', () => {
      const { blatt } = zeigen(lead({ do_not_contact: true, board_liste: null, board_seit: null }), '/email')
      expect(blatt.queryByLabelText('Follow-up')).toBeNull()
    })

    it('ein überfälliges Follow-up bleibt im Feld stehen, auch wenn es vor heute liegt', () => {
      const { blatt } = zeigen(lead({ board_followup_am: '2026-11-20' }))
      expect(datum(blatt)).toHaveValue('2026-11-20')
      speichern(blatt)
      expect(m.speichern).not.toHaveBeenCalled()
    })

    it('„Karte entfernen“: Rückgängig legt die Karte mit board_seit und ihrem Follow-up zurück', async () => {
      const l = lead({ board_liste: 'gespraech', board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      fireEvent.click(blatt.getByRole('button', { name: 'Karte entfernen' }))
      expect(m.verschieben).toHaveBeenCalledWith({ id: l.id, liste: null })
      await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
      const [, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
      await act(async () => {
        await zurueck()
      })
      expect(m.verschieben).toHaveBeenLastCalledWith({
        id: l.id,
        liste: 'gespraech',
        seit: SEIT,
        followupAm: '2026-12-08',
      })
    })
  })

  // 03.12.2026 (Mike: „Für diejenigen, die einfach nicht geantwortet haben und denen wir Monate später nochmal schreiben
  // können“; Vincent: „3 Monate als Standard reichen; man sollte es aber auch flexibel selbst datumsgenau entscheiden können“)
  describe('Wiedervorlage', () => {
    // Dienstag, 1. Dezember 2026 – in drei Monaten ist Montag, der 1. März 2027. Nur das Datum steht still.
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00+01:00'), toFake: ['Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    type Blatt = ReturnType<typeof zeigen>['blatt']
    const datum = (blatt: Blatt) => blatt.getByLabelText('Follow-up')
    const flaechen = (blatt: Blatt) => blatt.getByRole('group', { name: 'Follow-up wählen' })
    const liste = (blatt: Blatt, name: string) =>
      fireEvent.click(within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name }))
    const speichern = (blatt: Blatt) => fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))

    it('„Wiedervorlage“ gewählt: das Follow-up zeigt gleich den Tag in drei Monaten; gespeichert wird nur die Liste – den Tag setzt der Server', () => {
      const l = lead()
      const { blatt, onClose } = zeigen(l)
      expect(datum(blatt)).toHaveValue('')
      liste(blatt, 'Wiedervorlage')
      expect(gewaehlt(blatt.getByRole('group', { name: 'Liste' }))).toEqual(['Wiedervorlage'])
      expect(datum(blatt)).toHaveValue('2027-03-01')
      expect(gewaehlt(flaechen(blatt))).toEqual(['In 3 Monaten'])
      speichern(blatt)
      expect(m.speichern).toHaveBeenCalledTimes(1)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'wiedervorlage' } })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('ein früheres Follow-up weicht dem Tag in drei Monaten, ein späteres bleibt stehen', () => {
      const frueh = zeigen(lead({ board_followup_am: '2026-12-08' }))
      liste(frueh.blatt, 'Wiedervorlage')
      expect(datum(frueh.blatt)).toHaveValue('2027-03-01')
      cleanup()
      const spaet = zeigen(lead({ board_followup_am: '2027-06-01' }))
      liste(spaet.blatt, 'Wiedervorlage')
      expect(datum(spaet.blatt)).toHaveValue('2027-06-01')
      expect(gewaehlt(flaechen(spaet.blatt))).toEqual([])
    })

    it('datumsgenau: ein eigener Tag im Blatt geht vor – er wird mit der Liste gespeichert', () => {
      const l = lead({ board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      liste(blatt, 'Wiedervorlage')
      fireEvent.change(datum(blatt), { target: { value: '2027-04-15' } })
      expect(datum(blatt)).toHaveValue('2027-04-15')
      expect(gewaehlt(flaechen(blatt))).toEqual([])
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { board_liste: 'wiedervorlage', board_followup_am: '2027-04-15' },
      })
    })

    it('auch ein früher Tag darf es sein, wenn man ihn selbst wählt', () => {
      const l = lead()
      const { blatt } = zeigen(l)
      liste(blatt, 'Wiedervorlage')
      fireEvent.click(within(flaechen(blatt)).getByRole('button', { name: 'In 2 Wochen' }))
      expect(datum(blatt)).toHaveValue('2026-12-15')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { board_liste: 'wiedervorlage', board_followup_am: '2026-12-15' },
      })
    })

    it('doch eine andere Liste gewählt: das Follow-up steht wieder da wie vorher', () => {
      const l = lead({ board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      liste(blatt, 'Wiedervorlage')
      expect(datum(blatt)).toHaveValue('2027-03-01')
      liste(blatt, 'Gespräch vereinbart')
      expect(datum(blatt)).toHaveValue('2026-12-08')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'gespraech' } })
    })

    it('alter Lead ohne Liste kommt direkt in die Wiedervorlage: Tag in drei Monaten, gespeichert wird nur die Liste', () => {
      const l = lead({ board_liste: null, board_seit: null, board_angeschrieben_am: null })
      const { blatt } = zeigen(l, '/email')
      expect(blatt.queryByLabelText('Follow-up')).toBeNull()
      liste(blatt, 'Wiedervorlage')
      expect(datum(blatt)).toHaveValue('2027-03-01')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'wiedervorlage' } })
    })

    it('liegt die Karte schon dort, zeigt das Feld ihren Tag; ändern speichert nur das Follow-up', () => {
      const l = lead({ board_liste: 'wiedervorlage', board_followup_am: '2027-02-01' })
      const { blatt } = zeigen(l)
      expect(gewaehlt(blatt.getByRole('group', { name: 'Liste' }))).toEqual(['Wiedervorlage'])
      expect(datum(blatt)).toHaveValue('2027-02-01')
      expect(gewaehlt(flaechen(blatt))).toEqual([])
      fireEvent.change(datum(blatt), { target: { value: '2027-05-03' } })
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2027-05-03' } })
    })

    it('liegt die Karte schon dort, lässt sich das Follow-up auch leeren oder neu auf „In 3 Monaten“ stellen', () => {
      const l = lead({ board_liste: 'wiedervorlage', board_followup_am: '2027-02-01' })
      const { blatt } = zeigen(l)
      fireEvent.click(within(flaechen(blatt)).getByRole('button', { name: 'Kein Follow-up' }))
      expect(datum(blatt)).toHaveValue('')
      expect(gewaehlt(flaechen(blatt))).toEqual(['Kein Follow-up'])
      fireEvent.click(within(flaechen(blatt)).getByRole('button', { name: 'In 3 Monaten' }))
      expect(datum(blatt)).toHaveValue('2027-03-01')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_followup_am: '2027-03-01' } })
    })

    it('aus der Wiedervorlage in eine andere Liste: das Follow-up bleibt, wie es ist', () => {
      const l = lead({ board_liste: 'wiedervorlage', board_followup_am: '2027-02-01' })
      const { blatt } = zeigen(l)
      liste(blatt, 'Gespräch vereinbart')
      expect(datum(blatt)).toHaveValue('2027-02-01')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'gespraech' } })
    })
  })

  // 03.12.2026 (Mike: „dass man eintragen kann, wann die Leads angeschrieben wurden … volle Kontrolle … was in den KPIs
  // steht“; Vincent: „Auch nachträglich änderbar.“)
  describe('Angeschrieben am', () => {
    // Dienstag, 1. Dezember 2026 – nur das Datum steht still
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00+01:00'), toFake: ['Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })
    type Blatt = ReturnType<typeof zeigen>['blatt']
    const feld = (blatt: Blatt) => blatt.getByLabelText('Angeschrieben am')
    const speichern = (blatt: Blatt) => fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    const danach = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    it('Datumsfeld mit dem Tag der Karte, höchstens heute; steht zwischen „Liste“ und „Follow-up“', () => {
      const { blatt } = zeigen(lead())
      expect(feld(blatt)).toHaveAttribute('type', 'date')
      expect(feld(blatt)).toHaveValue('2026-11-25')
      expect(feld(blatt)).toHaveAttribute('max', '2026-12-01')
      expect(feld(blatt)).not.toHaveAttribute('min')
      expect(feld(blatt).parentElement).toHaveClass('h-11')
      expect(danach(blatt.getByRole('group', { name: 'Liste' }), feld(blatt))).toBe(true)
      expect(danach(feld(blatt), blatt.getByLabelText('Follow-up'))).toBe(true)
      expect(blatt.queryByRole('alert')).toBeNull()
    })

    it('nachträglich ändern speichert nur dieses Feld', () => {
      const l = lead()
      const { blatt, onClose } = zeigen(l)
      fireEvent.change(feld(blatt), { target: { value: '2026-11-20' } })
      expect(feld(blatt)).toHaveValue('2026-11-20')
      speichern(blatt)
      expect(m.speichern).toHaveBeenCalledTimes(1)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_angeschrieben_am: '2026-11-20' } })
      expect(m.toast).toHaveBeenCalledWith('Gespeichert.')
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('heute geht; wieder auf den alten Tag gestellt ist keine Änderung', () => {
      const l = lead()
      const { blatt, onClose } = zeigen(l)
      fireEvent.change(feld(blatt), { target: { value: '2026-12-01' } })
      fireEvent.change(feld(blatt), { target: { value: '2026-11-25' } })
      speichern(blatt)
      expect(m.speichern).not.toHaveBeenCalled()
      expect(onClose).toHaveBeenCalledTimes(1)
      cleanup()
      const zweites = zeigen(l)
      fireEvent.change(feld(zweites.blatt), { target: { value: '2026-12-01' } })
      speichern(zweites.blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_angeschrieben_am: '2026-12-01' } })
    })

    it('leer wird abgelehnt: „Bitte ein Datum wählen“ steht am Feld, gespeichert wird nichts, das Blatt bleibt offen', () => {
      const { blatt, onClose } = zeigen(lead())
      fireEvent.change(feld(blatt), { target: { value: '' } })
      expect(feld(blatt)).toHaveValue('')
      // erst beim Speichern, nicht schon beim Leeren
      expect(blatt.queryByRole('alert')).toBeNull()
      speichern(blatt)
      expect(blatt.getByRole('alert')).toHaveTextContent(/^Bitte ein Datum wählen$/)
      expect(feld(blatt)).toHaveAttribute('aria-invalid', 'true')
      expect(feld(blatt)).toHaveAccessibleDescription('Bitte ein Datum wählen')
      expect(m.speichern).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      // ein Datum gewählt: der Fehler ist weg, es wird gespeichert
      fireEvent.change(feld(blatt), { target: { value: '2026-11-30' } })
      expect(blatt.queryByRole('alert')).toBeNull()
      speichern(blatt)
      expect(m.speichern).toHaveBeenCalledTimes(1)
    })

    it('leer auch zusammen mit anderen Änderungen: nichts davon wird gespeichert', () => {
      const { blatt } = zeigen(lead())
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      fireEvent.change(feld(blatt), { target: { value: '' } })
      speichern(blatt)
      expect(blatt.getByRole('alert')).toHaveTextContent('Bitte ein Datum wählen')
      expect(m.speichern).not.toHaveBeenCalled()
    })

    it('ein getippter Tag nach heute wird abgelehnt – mit dem Satz der Datenbank', () => {
      const { blatt } = zeigen(lead())
      fireEvent.change(feld(blatt), { target: { value: '2026-12-02' } })
      speichern(blatt)
      expect(blatt.getByRole('alert')).toHaveTextContent(/^Der Tag des Anschreibens liegt in der Zukunft$/)
      expect(feld(blatt)).toHaveAttribute('aria-invalid', 'true')
      expect(m.speichern).not.toHaveBeenCalled()
    })

    it('auch ein geleertes Feld ist eine ungespeicherte Änderung: „Abbrechen“ fragt nach', async () => {
      const { blatt, onClose } = zeigen(lead())
      fireEvent.change(feld(blatt), { target: { value: '' } })
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      expect(await frage()).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('zusammen mit anderen Feldern: ein Speichern, jedes geänderte Feld im Patch – auch auf dem Weg nach „Verloren“', () => {
      const l = lead({ board_followup_am: '2026-12-08' })
      const { blatt } = zeigen(l)
      fireEvent.change(feld(blatt), { target: { value: '2026-11-20' } })
      fireEvent.click(within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Verloren' }))
      // das Follow-up-Feld verschwindet auf dem Weg nach „Verloren“ – „Angeschrieben am“ bleibt
      expect(blatt.queryByLabelText('Follow-up')).toBeNull()
      expect(feld(blatt)).toHaveValue('2026-11-20')
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { board_liste: 'verloren', board_angeschrieben_am: '2026-11-20' },
      })
    })

    it('Lead ohne Liste: kein Feld; eine Liste wählen blendet es ein – vorbelegt mit heute, gespeichert wird nur die Liste', () => {
      const l = lead({ board_liste: null, board_seit: null, board_angeschrieben_am: null })
      const { blatt } = zeigen(l, '/email')
      expect(blatt.queryByLabelText('Angeschrieben am')).toBeNull()
      fireEvent.click(
        within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Angeschrieben' }),
      )
      expect(feld(blatt)).toHaveValue('2026-12-01')
      expect(feld(blatt)).toHaveAttribute('max', '2026-12-01')
      speichern(blatt)
      // heute setzt der Server selbst
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'angeschrieben' } })
    })

    it('Lead ohne Liste kommt aufs Board und wurde schon früher angeschrieben: der gewählte Tag geht mit', () => {
      const l = lead({ board_liste: null, board_seit: null, board_angeschrieben_am: null })
      const { blatt } = zeigen(l, '/email')
      fireEvent.click(
        within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Gespräch vereinbart' }),
      )
      fireEvent.change(feld(blatt), { target: { value: '2026-11-18' } })
      speichern(blatt)
      expect(m.speichern.mock.calls[0]![0]).toEqual({
        id: l.id,
        patch: { board_liste: 'gespraech', board_angeschrieben_am: '2026-11-18' },
      })
    })

    it('alter Lead mit Widerspruch, nicht auf dem Board: kein Feld „Angeschrieben am“', () => {
      const { blatt } = zeigen(
        lead({ do_not_contact: true, board_liste: null, board_seit: null, board_angeschrieben_am: null }),
        '/email',
      )
      expect(blatt.queryByLabelText('Angeschrieben am')).toBeNull()
    })

    it('eine alte Karte ohne Tag: das Feld ist leer, andere Felder lassen sich trotzdem speichern', () => {
      const l = lead({ board_angeschrieben_am: null })
      const { blatt } = zeigen(l)
      expect(feld(blatt)).toHaveValue('')
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      speichern(blatt)
      expect(blatt.queryByRole('alert')).toBeNull()
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { notes: 'Ruft Dienstag zurück' } })
    })
  })

  it('Speichern schickt nur die geänderten Felder, meldet „Gespeichert.“ und schließt', () => {
    const l = lead()
    const { blatt, onClose } = zeigen(l)
    fireEvent.change(blatt.getByLabelText('Nachname'), { target: { value: 'Probelauf-Muster' } })
    fireEvent.change(blatt.getByLabelText('Firma'), { target: { value: 'Muster Solar GmbH' } })
    fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
    fireEvent.click(within(blatt.getByRole('group', { name: 'Anrede' })).getByRole('button', { name: 'Herr' }))
    fireEvent.click(within(blatt.getByRole('group', { name: 'Zugehörigkeit' })).getByRole('button', { name: 'Mike' }))
    fireEvent.click(
      within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Gespräch vereinbart' }),
    )
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(m.speichern).toHaveBeenCalledTimes(1)
    expect(m.speichern.mock.calls[0]![0]).toEqual({
      id: l.id,
      patch: {
        last_name: 'Probelauf-Muster',
        company_name: 'Muster Solar GmbH',
        notes: 'Ruft Dienstag zurück',
        salutation: 'herr',
        owner_id: MEMBER_M,
        board_liste: 'gespraech',
      },
    })
    expect(m.toast).toHaveBeenCalledWith('Gespeichert.')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Speichern ohne Änderung schließt nur; Abbrechen ohne Änderung schließt sofort und speichert nichts', () => {
    const { blatt, onClose } = zeigen(lead())
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(m.speichern).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
    keineFrage()
    expect(m.speichern).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('schlägt das Speichern fehl, bleibt das Blatt mit den Eingaben offen', () => {
    m.speichern.mockImplementation(() => {})
    const { blatt, onClose } = zeigen(lead())
    fireEvent.change(blatt.getByLabelText('Nachname'), { target: { value: 'Anders' } })
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(m.speichern).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(blatt.getByLabelText('Nachname')).toHaveValue('Anders')
  })

  it('ein neuer Link, der kein Profil-Link ist, wird nicht gespeichert', () => {
    const { blatt, onClose } = zeigen(lead())
    fireEvent.change(blatt.getByLabelText('LinkedIn-Link'), {
      target: { value: 'https://www.linkedin.com/company/muster-solar' },
    })
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(blatt.getByRole('alert')).toHaveTextContent('Das ist kein LinkedIn-Profil-Link')
    expect(blatt.getByLabelText('LinkedIn-Link')).toHaveAttribute('aria-invalid', 'true')
    expect(m.speichern).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  // 26.11.2026: Mit offener „Kontaktinfo“ auf LinkedIn hängt /overlay/contact-info/ am Profil-Link – der wurde abgelehnt
  it.each([
    'https://www.linkedin.com/in/max-muster-demo/overlay/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/detail/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/recent-activity/all/',
    'linkedin.com/mwlite/in/max-muster-demo',
  ])('ein Profil-Link mit Anhang (%s) wird als sauberer Profil-Link gespeichert', (link) => {
    const l = lead()
    const { blatt, onClose } = zeigen(l)
    fireEvent.change(blatt.getByLabelText('LinkedIn-Link'), { target: { value: link } })
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(blatt.queryByRole('alert')).toBeNull()
    expect(m.speichern).toHaveBeenCalledTimes(1)
    expect(m.speichern.mock.calls[0]![0]).toEqual({
      id: l.id,
      patch: { linkedin_url: 'https://www.linkedin.com/in/max-muster-demo' },
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Anrede: noch einmal auf die gewählte tippen nimmt sie zurück (neutral)', () => {
    const l = lead()
    const { blatt } = zeigen(l)
    fireEvent.click(within(blatt.getByRole('group', { name: 'Anrede' })).getByRole('button', { name: 'Frau' }))
    expect(gewaehlt(blatt.getByRole('group', { name: 'Anrede' }))).toEqual([])
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { salutation: 'neutral' } })
  })

  it('alter Lead ohne Liste: bei „Liste“ ist nichts gewählt, kein „Karte entfernen“; eine Liste wählen legt ihn aufs Board', () => {
    const l = lead({ board_liste: null, board_seit: null })
    const { blatt } = zeigen(l, '/email')
    expect(gewaehlt(blatt.getByRole('group', { name: 'Liste' }))).toEqual([])
    expect(blatt.queryByRole('button', { name: 'Karte entfernen' })).toBeNull()
    fireEvent.click(within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Im Geschäft' }))
    fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
    expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'im_geschaeft' } })
  })

  it('Firma eines alten Leads mit verknüpftem Unternehmen ist nur Anzeige (die Datenbank schreibt sie selbst)', () => {
    const { blatt } = zeigen(lead({ company_id: 'firma-1', company_name: 'Muster Solar GmbH' }))
    expect(blatt.getByLabelText('Firma')).toHaveValue('Muster Solar GmbH')
    expect(blatt.getByLabelText('Firma')).toBeDisabled()
  })

  it('„Karte entfernen“ nimmt die Karte vom Board (nichts wird gelöscht); Rückgängig legt sie mit board_seit zurück', async () => {
    const l = lead({ board_liste: 'gespraech' })
    const { blatt, onClose } = zeigen(l)
    fireEvent.click(blatt.getByRole('button', { name: 'Karte entfernen' }))
    expect(m.verschieben).toHaveBeenCalledWith({ id: l.id, liste: null })
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(m.toastUndo).toHaveBeenCalledTimes(1))
    const [text, zurueck] = m.toastUndo.mock.calls[0] as [string, () => Promise<void>]
    expect(text).toBe('Karte entfernt.')
    await act(async () => {
      await zurueck()
    })
    expect(m.verschieben).toHaveBeenLastCalledWith({ id: l.id, liste: 'gespraech', seit: SEIT })
  })

  it('E-Mail-Bereich: Adresse oder „–“, Erlaubnis des Leads, „Erlaubnis erfassen“ und „E-Mail schreiben“ mit Rücksprung', () => {
    const l = lead({ email: 'petra@beispiel-solar.test', email_consent_basis: 'requested_linkedin' })
    const { blatt } = zeigen(l)
    const bereich = within(blatt.getByRole('region', { name: 'E-Mail' }))
    expect(bereich.getByText('petra@beispiel-solar.test')).toBeInTheDocument()
    expect(bereich.getByTestId('erlaubnis')).toHaveTextContent('requested_linkedin')
    expect(bereich.getByTestId('erfassen')).toHaveAttribute('data-lead', l.id)
    expect(bereich.getByRole('button', { name: 'Erlaubnis erfassen' })).toBeInTheDocument()
    const ziel = new URL(
      bereich.getByRole('link', { name: 'E-Mail schreiben' }).getAttribute('href')!,
      'https://x.test',
    )
    expect(ziel.pathname).toBe('/email/verfassen')
    expect(ziel.searchParams.get('lead')).toBe(l.id)
    expect(ziel.searchParams.get('zurueck')).toBe(`/leads?lead=${l.id}`)
    // ohne Änderungen ist „E-Mail schreiben“ ein gewöhnlicher Link: der Klick führt ohne Rückfrage in den Composer
    fireEvent.click(bereich.getByRole('link', { name: 'E-Mail schreiben' }))
    keineFrage()
    expect(screen.getByTestId('ort')).toHaveTextContent('/email/verfassen?lead=')
  })

  it('E-Mail-Bereich: leise „Widerspruch erfassen“ für alle Kanäle – darauf verweist E-Mail › Antworten', () => {
    const l = lead()
    const { blatt } = zeigen(l)
    const bereich = within(blatt.getByRole('region', { name: 'E-Mail' }))
    const huelle = bereich.getByTestId('widerspruch')
    expect(huelle).toHaveAttribute('data-lead', l.id)
    expect(huelle).toHaveAttribute('data-umfang', 'alle')
    const knopf = within(huelle).getByRole('button', { name: 'Widerspruch erfassen' })
    expect(knopf).toBeEnabled()
    // leise (keine Füllung, kein Rahmen), aber mit großer Fläche
    expect(knopf).toHaveClass('h-11', 'text-ink-2', 'border-transparent')
  })

  it('hat die Person schon widersprochen, ist „Widerspruch erfassen“ nicht mehr wählbar', () => {
    const { blatt } = zeigen(lead({ do_not_contact: true }))
    expect(blatt.getByRole('button', { name: 'Widerspruch erfassen' })).toBeDisabled()
  })

  it('ohne Adresse steht „–“', () => {
    const { blatt } = zeigen(lead())
    expect(within(blatt.getByRole('region', { name: 'E-Mail' })).getByText('–')).toBeInTheDocument()
  })

  // Fund 37: iOS zoomt beim Antippen in Felder unter 16 px
  it('Felder und Notiz sind am Telefon 16 px groß', () => {
    const { blatt } = zeigen(lead())
    for (const name of ['Vorname', 'Nachname', 'Firma', 'LinkedIn-Link', 'Angeschrieben am', 'Follow-up', 'Notiz'])
      expect(blatt.getByLabelText(name)).toHaveClass('text-[15px]', 'max-md:text-[16px]')
  })

  it('Kopf: kein Tastenhinweis, Schließen als × mit 44-px-Fläche', () => {
    const { blatt, onClose } = zeigen(lead())
    expect(screen.getByRole('dialog').querySelector('kbd')).toBeNull()
    const zu = blatt.getByRole('button', { name: 'Schließen' })
    expect(zu).toHaveClass('size-11')
    expect(zu).not.toHaveTextContent('Esc')
    fireEvent.click(zu)
    keineFrage()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  describe('ungespeicherte Änderungen', () => {
    const aendern = (blatt: ReturnType<typeof zeigen>['blatt']) =>
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })

    it('ohne Änderung schließt Esc sofort', () => {
      const { blatt, onClose } = zeigen(lead())
      fireEvent.keyDown(blatt.getByLabelText('Notiz'), { key: 'Escape' })
      keineFrage()
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('Leerzeichen am Rand sind keine Änderung', () => {
      const { blatt, onClose } = zeigen(lead())
      fireEvent.change(blatt.getByLabelText('Nachname'), { target: { value: 'Probelauf ' } })
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      keineFrage()
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('Esc in einem Feld fragt „Änderungen verwerfen?“ – „Weiter bearbeiten“ behält Eingabe und Cursor', async () => {
      const { blatt, onClose } = zeigen(lead())
      const notiz = blatt.getByLabelText('Notiz')
      notiz.focus()
      aendern(blatt)
      fireEvent.keyDown(notiz, { key: 'Escape' })
      const f = await frage()
      expect(onClose).not.toHaveBeenCalled()
      // Knöpfe der Rückfrage 44 px
      expect(within(f).getByRole('button', { name: 'Weiter bearbeiten' })).toHaveClass('h-11')
      expect(within(f).getByRole('button', { name: 'Verwerfen' })).toHaveClass('h-11')
      fireEvent.click(within(f).getByRole('button', { name: 'Weiter bearbeiten' }))
      await waitFor(() => keineFrage())
      expect(onClose).not.toHaveBeenCalled()
      expect(notiz).toHaveValue('Ruft Dienstag zurück')
      // der Fokus fällt nicht auf <body>, sondern zurück ins Feld
      await waitFor(() => expect(document.activeElement).toBe(notiz))
    })

    it('„Schließen“ (×) und „Abbrechen“ fragen ebenso; „Verwerfen“ schließt, gespeichert wird nichts', async () => {
      const { blatt, onClose } = zeigen(lead())
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Schließen' }))
      fireEvent.click(within(await frage()).getByRole('button', { name: 'Weiter bearbeiten' }))
      await waitFor(() => keineFrage())
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      fireEvent.click(within(await frage()).getByRole('button', { name: 'Verwerfen' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(m.speichern).not.toHaveBeenCalled()
    })

    it('Klick neben das Blatt fragt ebenso', async () => {
      const { blatt, onClose } = zeigen(lead())
      aendern(blatt)
      // Radix hört erst einen Moment nach dem Öffnen auf Klicks außerhalb
      await act(async () => {
        await new Promise((fertig) => setTimeout(fertig, 10))
      })
      // die abgedunkelte Fläche neben dem Blatt: Radix schließt beim Klick (Zeiger runter + Klick), nicht schon beim Drücken
      const daneben = document.querySelector('.bg-scrim') as HTMLElement
      fireEvent.pointerDown(daneben, { pointerType: 'mouse', button: 0 })
      fireEvent.click(daneben, { button: 0 })
      expect(await frage()).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('Esc in der Rückfrage schließt nur die Rückfrage – das Blatt bleibt mit der Eingabe offen', async () => {
      const { blatt, onClose } = zeigen(lead())
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      const f = await frage()
      fireEvent.keyDown(within(f).getByRole('button', { name: 'Weiter bearbeiten' }), { key: 'Escape' })
      await waitFor(() => keineFrage())
      expect(onClose).not.toHaveBeenCalled()
      expect(blatt.getByLabelText('Notiz')).toHaveValue('Ruft Dienstag zurück')
    })

    it('Speichern fragt nicht nach', () => {
      const { blatt, onClose } = zeigen(lead())
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      keineFrage()
      expect(m.speichern).toHaveBeenCalledTimes(1)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('„Karte entfernen“ mit Änderungen: erst die Rückfrage, dann entfernen', async () => {
      const l = lead()
      const { blatt, onClose } = zeigen(l)
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Karte entfernen' }))
      const f = await frage()
      expect(m.verschieben).not.toHaveBeenCalled()
      fireEvent.click(within(f).getByRole('button', { name: 'Verwerfen' }))
      expect(m.verschieben).toHaveBeenCalledWith({ id: l.id, liste: null })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('„E-Mail schreiben“ mit Änderungen: erst die Rückfrage, dann der Composer', async () => {
      const l = lead()
      const { blatt } = zeigen(l)
      aendern(blatt)
      fireEvent.click(blatt.getByRole('link', { name: 'E-Mail schreiben' }))
      const f = await frage()
      expect(screen.getByTestId('ort')).toHaveTextContent(`/leads?lead=${l.id}`)
      fireEvent.click(within(f).getByRole('button', { name: 'Verwerfen' }))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent('/email/verfassen?lead='))
    })
  })

  it('Ladefehler: ein Satz und ein großer Knopf ohne Tastenhinweis statt des Formulars', () => {
    m.fehler = true
    m.lead = null
    rendern('x', ['/leads?lead=x'])
    const zeile = screen.getByRole('alert')
    expect(zeile).toHaveTextContent(/^Der Lead konnte nicht geladen werden\.Erneut versuchen$/)
    expect(zeile.querySelector('kbd')).toBeNull()
    expect(screen.queryByLabelText('Vorname')).toBeNull()
    const nochmal = within(zeile).getByRole('button', { name: 'Erneut versuchen' })
    expect(nochmal).toHaveClass('h-11')
    fireEvent.click(nochmal)
    expect(m.refetch).toHaveBeenCalledTimes(1)
  })

  // Fund 28: eine Adresse mit unbekanntem oder kaputtem ?lead= endete in „Erneut versuchen“, das nie helfen kann
  it.each([
    ['unbekannte ID', 'PGRST116'],
    ['keine gültige ID', '22P02'],
  ])('%s in der Adresse: ein ruhiger Satz statt „Erneut versuchen“, das Blatt lässt sich schließen', (_name, code) => {
    m.fehler = true
    m.fehlerCode = code
    m.lead = null
    const { onClose } = rendern('x', ['/leads?lead=x'])
    expect(screen.getByText('Diesen Lead gibt es nicht mehr.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByLabelText('Vorname')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // Fund 36: Nach dem Schließen fiel der Fokus auf <body> – jetzt zurück auf das Element, von dem aus geöffnet wurde
  describe('Fokus nach dem Schließen', () => {
    /** Ein Board-Ersatz neben dem Blatt: die Karte des Leads (wie Karte.tsx: li[data-karte] > h3 > button) und <main>. */
    function mitKarte(l: Lead, karteDa: boolean) {
      m.lead = l
      function Seite() {
        const { search } = useLocation()
        const offen = new URLSearchParams(search).has('lead')
        return (
          <>
            <main id="main" tabIndex={-1}>
              {karteDa ? (
                <ul>
                  <li data-karte={l.id}>
                    <h3>
                      <button type="button">Petra Probelauf</button>
                    </h3>
                  </li>
                </ul>
              ) : null}
            </main>
            {offen ? <LeadBlatt leadId={l.id} onClose={() => void router.navigate('/leads')} /> : null}
          </>
        )
      }
      const router = createMemoryRouter([{ path: '*', element: <Seite /> }], { initialEntries: ['/leads'] })
      render(<RouterProvider router={router} />)
      return router
    }

    it('von der Karte geöffnet: nach „Schließen“ liegt der Fokus wieder auf der Karte', async () => {
      const l = lead()
      const router = mitKarte(l, true)
      const karte = screen.getByRole('button', { name: 'Petra Probelauf' })
      karte.focus()
      await act(() => router.navigate(`/leads?lead=${l.id}`))
      fireEvent.click(await screen.findByRole('button', { name: 'Schließen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(karte).toHaveFocus())
    })

    it('ohne Auslöser (Direktaufruf der Adresse): die Karte des Leads bekommt den Fokus', async () => {
      const l = lead()
      const router = mitKarte(l, true)
      await act(() => router.navigate(`/leads?lead=${l.id}`))
      fireEvent.click(await screen.findByRole('button', { name: 'Schließen' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Petra Probelauf' })).toHaveFocus())
    })

    it('liegt keine Karte (mehr) auf der Seite, geht der Fokus auf den Seiteninhalt – nicht auf <body>', async () => {
      const l = lead()
      const router = mitKarte(l, false)
      await act(() => router.navigate(`/leads?lead=${l.id}`))
      fireEvent.click(await screen.findByRole('button', { name: 'Schließen' }))
      await waitFor(() => expect(document.getElementById('main')).toHaveFocus())
    })
  })

  // 25.11.2026: Das Formular entstand aus dem Cache von vorhin – nach einem Zug stand die alte Liste da, und eine Notiz der
  // anderen Person wurde ungesehen überschrieben.
  describe('frischer Stand', () => {
    it('verlangt beim Öffnen immer ein Neuladen', () => {
      zeigen(lead())
      expect(m.option).toEqual({ frisch: true })
    })

    it('Lead aus dem Cache, aber noch nicht neu geladen: kein Formular – es entsteht erst aus dem neu geladenen Stand', () => {
      m.frisch = false
      const alt = lead({ notes: 'alter Stand' })
      const { blatt } = zeigen(alt)
      expect(blatt.queryByLabelText('Vorname')).toBeNull()
      expect(blatt.queryByRole('button', { name: 'Speichern' })).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
      // inzwischen: Karte verschoben, die andere Person hat die Notiz geändert
      neuladen({ frisch: true, lead: { ...alt, board_liste: 'gespraech', notes: 'WICHTIG – ruft Dienstag zurück' } })
      expect(blatt.getByLabelText('Notiz')).toHaveValue('WICHTIG – ruft Dienstag zurück')
      expect(gewaehlt(blatt.getByRole('group', { name: 'Liste' }))).toEqual(['Gespräch vereinbart'])
    })

    it('scheitert das Neuladen beim Öffnen, steht die Fehlerzeile – kein Formular aus dem alten Stand', () => {
      m.fehler = true
      const { blatt } = zeigen(lead({ notes: 'alter Stand' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Der Lead konnte nicht geladen werden.')
      expect(blatt.queryByLabelText('Notiz')).toBeNull()
      // „Erneut versuchen“ hat geklappt
      neuladen({ fehler: false })
      expect(blatt.getByLabelText('Notiz')).toHaveValue('alter Stand')
    })

    it('scheitert ein späteres Neuladen im Hintergrund, bleibt das Formular mit den Eingaben stehen', async () => {
      const { blatt, onClose } = zeigen(lead())
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      neuladen({ fehler: true })
      expect(screen.queryByRole('alert')).toBeNull()
      expect(blatt.getByLabelText('Vorname')).toHaveValue('Petra')
      expect(blatt.getByLabelText('Notiz')).toHaveValue('Ruft Dienstag zurück')
      // die Eingabe gilt weiter als ungespeichert
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      expect(await frage()).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('ein späteres Neuladen lässt begonnene Eingaben stehen', () => {
      const l = lead()
      const { blatt } = zeigen(l)
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      neuladen({ lead: { ...l, email: 'petra@beispiel-solar.test' } })
      expect(blatt.getByLabelText('Notiz')).toHaveValue('Ruft Dienstag zurück')
      expect(blatt.getByText('petra@beispiel-solar.test')).toBeInTheDocument()
    })
  })

  // 25.11.2026: Die Karte legt einen Verlaufseintrag an, damit „Zurück“ das Blatt schließt – ohne Rückfrage gingen Eingaben verloren
  describe('Zurück-Taste des Browsers', () => {
    const mitVerlauf = (l: Lead): Eintrag[] => [
      '/leads',
      { pathname: '/leads', search: `?lead=${l.id}`, state: BLATT_IM_VERLAUF },
    ]
    const aendern = (blatt: ReturnType<typeof zeigen>['blatt']) =>
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })

    it('ohne Änderung führt „Zurück“ sofort aufs Board', async () => {
      const l = lead()
      const { router } = zeigen(l, '/leads', mitVerlauf(l))
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
      keineFrage()
    })

    it('mit Änderung hält „Zurück“ an und fragt; „Weiter bearbeiten“ behält Ort und Eingabe, „Verwerfen“ geht zurück', async () => {
      const l = lead()
      const { router, blatt, onClose } = zeigen(l, '/leads', mitVerlauf(l))
      aendern(blatt)
      await act(() => router.navigate(-1))
      fireEvent.click(within(await frage()).getByRole('button', { name: 'Weiter bearbeiten' }))
      await waitFor(() => keineFrage())
      expect(screen.getByTestId('ort')).toHaveTextContent(`/leads?lead=${l.id}`)
      expect(blatt.getByLabelText('Notiz')).toHaveValue('Ruft Dienstag zurück')

      await act(() => router.navigate(-1))
      const f = await frage()
      expect(screen.getByTestId('ort')).toHaveTextContent(`/leads?lead=${l.id}`)
      fireEvent.click(within(f).getByRole('button', { name: 'Verwerfen' }))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
      // der Router ist schon zurückgegangen – das Blatt schließt nicht ein zweites Mal
      expect(onClose).not.toHaveBeenCalled()
      expect(m.speichern).not.toHaveBeenCalled()
    })

    it('nach dem Speichern hält nichts mehr an: der Schritt zurück der Hülle geht durch', async () => {
      const l = lead()
      const { router, blatt, onClose } = zeigen(l, '/leads', mitVerlauf(l))
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      // LeadOutlet schließt mit navigate(-1)
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
      keineFrage()
    })

    it('nach bestätigtem „Verwerfen“ (Abbrechen) geht der Schritt zurück der Hülle ebenfalls durch', async () => {
      const l = lead()
      const { router, blatt, onClose } = zeigen(l, '/leads', mitVerlauf(l))
      aendern(blatt)
      fireEvent.click(blatt.getByRole('button', { name: 'Abbrechen' }))
      fireEvent.click(within(await frage()).getByRole('button', { name: 'Verwerfen' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
      await waitFor(() => keineFrage())
    })
  })

  // 25.11.2026: Der Composer kehrt per `replace` zurück – der Karten-Eintrag mit offenem Blatt blieb sonst im Verlauf liegen
  describe('„E-Mail schreiben“ und der Verlauf', () => {
    it('hat eine Karte das Blatt geöffnet, ersetzt der Composer diesen Eintrag – ein Schritt zurück führt aufs Board', async () => {
      const l = lead()
      const { router, blatt } = zeigen(l, '/leads', [
        '/leads',
        { pathname: '/leads', search: `?lead=${l.id}`, state: BLATT_IM_VERLAUF },
      ])
      fireEvent.click(blatt.getByRole('link', { name: 'E-Mail schreiben' }))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent('/email/verfassen?lead='))
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
    })

    it('mit Änderungen und Rückfrage ebenso', async () => {
      const l = lead()
      const { router, blatt } = zeigen(l, '/leads', [
        '/leads',
        { pathname: '/leads', search: `?lead=${l.id}`, state: BLATT_IM_VERLAUF },
      ])
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Ruft Dienstag zurück' } })
      fireEvent.click(blatt.getByRole('link', { name: 'E-Mail schreiben' }))
      fireEvent.click(within(await frage()).getByRole('button', { name: 'Verwerfen' }))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent('/email/verfassen?lead='))
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^\/leads$/))
    })

    it('ohne Marke (E-Mail › Gesendet, Direktaufruf) bleibt es ein gewöhnlicher Link: zurück führt wieder ins Blatt', async () => {
      const l = lead()
      const { router, blatt } = zeigen(l, '/email', ['/email', `/email?lead=${l.id}`])
      fireEvent.click(blatt.getByRole('link', { name: 'E-Mail schreiben' }))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent('/email/verfassen?lead='))
      await act(() => router.navigate(-1))
      await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(`/email?lead=${l.id}`))
    })
  })

  // 25.11.2026: „Lead hinzufügen“ (crm.board_karte_anlegen) lehnt Personen mit Widerspruch ab – das Blatt ließ sie aufs Board
  describe('Widerspruch und „Liste“', () => {
    const listenKnoepfe = (blatt: ReturnType<typeof zeigen>['blatt']) =>
      within(blatt.getByRole('group', { name: 'Liste' })).getAllByRole('button')

    it('alter Lead mit Widerspruch, nicht auf dem Board: „Liste“ ist gesperrt, gespeichert wird keine Liste', () => {
      const l = lead({ do_not_contact: true, board_liste: null, board_seit: null })
      const { blatt, onClose } = zeigen(l, '/email')
      for (const knopf of listenKnoepfe(blatt)) expect(knopf).toBeDisabled()
      // Im Browser kommt ein Klick auf gesperrte Knöpfe gar nicht an; jsdom stellt ihn trotzdem zu – auch dann wird keine
      // Liste gespeichert. Die übrigen Felder bleiben speicherbar.
      fireEvent.click(listenKnoepfe(blatt)[0]!)
      fireEvent.change(blatt.getByLabelText('Notiz'), { target: { value: 'Hat widersprochen' } })
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { notes: 'Hat widersprochen' } })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('liegt die Karte schon auf dem Board, bleibt die Liste wählbar (verschieben und entfernen gehen weiter)', () => {
      const l = lead({ do_not_contact: true })
      const { blatt } = zeigen(l)
      for (const knopf of listenKnoepfe(blatt)) expect(knopf).toBeEnabled()
      expect(blatt.getByRole('button', { name: 'Karte entfernen' })).toBeEnabled()
      fireEvent.click(within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Verloren' }))
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(m.speichern.mock.calls[0]![0]).toEqual({ id: l.id, patch: { board_liste: 'verloren' } })
    })

    it('erst Liste gewählt, dann im offenen Blatt der Widerspruch erfasst: die Liste wird nicht gespeichert', () => {
      const l = lead({ board_liste: null, board_seit: null })
      const { blatt, onClose } = zeigen(l, '/email')
      fireEvent.click(
        within(blatt.getByRole('group', { name: 'Liste' })).getByRole('button', { name: 'Angeschrieben' }),
      )
      neuladen({ lead: { ...l, do_not_contact: true } })
      fireEvent.click(blatt.getByRole('button', { name: 'Speichern' }))
      expect(m.speichern).not.toHaveBeenCalled()
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  it('reicht dem Widerspruch-Dialog die schlichte Fassung durch (keine Tastenmarken, kurzer Text)', () => {
    const { blatt } = zeigen(lead())
    expect(blatt.getByTestId('widerspruch')).toHaveAttribute('data-schlicht', 'ja')
  })
})
