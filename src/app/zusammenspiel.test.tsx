// Zusammenspiel nach dem Neustart (25.11.2026): echter Router, echte Hülle, echtes Board, echtes Lead-Blatt und die echte
// Leitfäden-Seite – gemockt sind nur die Daten (@/data/board, supabase) und die Anmeldung. Geprüft werden die Verträge zwischen
// den Teilen: /leads → Board, /leitfaeden → Leitfäden, Klick auf eine Karte setzt `?lead=`, die Hülle öffnet darüber das
// Lead-Blatt (auf jeder Seite außer /email/verfassen), Schließen entfernt nur diesen Parameter. Nur erfundene Namen.
// 01.12.2026: Die Karte trägt statt der Knöpfe „Hat Interesse“/„Kein Interesse“ ihr Follow-up – eintragen auf der Karte (ohne das
// Blatt zu öffnen), bearbeiten im Blatt, „Heute fällig“ im Kopf des Boards. Die Uhr steht auf Dienstag, 01.12.2026.
// 03.12.2026: fünf Listen (mit „Wiedervorlage“), Karten nach Fälligkeit sortiert, „Angeschrieben am“ im Lead-Blatt.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardKarte } from '@/data/board'

const m = vi.hoisted(() => ({
  karten: [] as unknown[],
  lead: null as unknown,
  members: [] as unknown[],
  verschieben: vi.fn(),
  followup: vi.fn(),
  speichern: vi.fn(),
}))

vi.mock('@/data/supabase', async () =>
  (await import('@/test/supabaseMock')).supabaseMock((tabelle) =>
    tabelle === 'leads'
      ? { data: m.lead, error: null }
      : tabelle === 'members'
        ? { data: m.members, error: null }
        : { data: [], error: null },
  ),
)
vi.mock('@/data/board', () => ({
  useBoardKarten: () => ({ data: m.karten, isPending: false, isError: false, refetch: vi.fn() }),
  useKarteVerschieben: () => ({ mutateAsync: m.verschieben }),
  useFollowupSetzen: () => ({ mutate: m.followup }),
  useKarteAnlegen: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useKarteSpeichern: () => ({ mutate: m.speichern, isPending: false }),
}))
vi.mock('@/features/auth/authStore', () => ({
  useAuth: (
    sel: (s: {
      status: string
      member: { user_id: string; email: string; display_name: string }
      abmelden: () => Promise<void>
    }) => unknown,
  ) =>
    sel({
      status: 'mitglied',
      member: {
        user_id: '00000000-0000-4000-8000-000000000001',
        email: 'vincent@beispiel.test',
        display_name: 'Vincent',
      },
      abmelden: async () => {},
    }),
}))
// Der Composer ist ein eigenes Sheet mit eigenem `?lead=` – hier zählt nur, dass die Hülle dort KEIN Lead-Blatt öffnet
vi.mock('@/features/email/VerfassenSeite', () => ({ Component: () => <h1>Composer</h1> }))

import { useUiStore } from '@/app/uiStore'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { MEMBER_M, MEMBER_V, vollerLead } from '@/test/fixtures/leads'
import { PFADE, ROUTEN } from './router'

const LEAD = vollerLead(1, {
  first_name: 'Petra',
  last_name: 'Probelauf',
  full_name: 'Petra Probelauf',
  salutation: 'frau',
  company_id: null,
  company_name: 'Muster Solar GmbH',
  linkedin_url: 'https://www.linkedin.com/in/petra-probelauf/',
  owner_id: MEMBER_V,
  email: null,
  board_liste: 'angeschrieben',
  board_seit: '2026-11-25T09:00:00+00:00',
  board_followup_am: '2026-12-01',
  board_angeschrieben_am: '2026-11-25',
})

const KARTE: BoardKarte = {
  id: LEAD.id,
  salutation: 'frau',
  first_name: 'Petra',
  last_name: 'Probelauf',
  full_name: 'Petra Probelauf',
  company_name: 'Muster Solar GmbH',
  linkedin_url: 'https://www.linkedin.com/in/petra-probelauf/',
  owner_id: MEMBER_V,
  board_liste: 'angeschrieben',
  board_seit: '2026-11-25T09:00:00+00:00',
  board_followup_am: '2026-12-01',
}

function starten(start: string) {
  const router = createMemoryRouter(ROUTEN, { initialEntries: [start] })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return router
}

const ort = (router: ReturnType<typeof starten>) => router.state.location.pathname + router.state.location.search
const blatt = () => screen.findByRole('dialog', { name: 'Petra Probelauf' })
// jsdom kennt keine Breakpoints: Sidebar und Icon-Rail stehen beide im Dokument – die Sidebar zuerst
const hauptnavigation = () => within(screen.getAllByRole('navigation', { name: 'Hauptnavigation' })[0] as HTMLElement)

beforeEach(() => {
  // nur das Datum steht still – Zeitgeber (waitFor, Lazy-Importe) laufen echt
  vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00+01:00'), toFake: ['Date'] })
  m.karten = [KARTE]
  m.lead = LEAD
  m.members = [
    { id: MEMBER_M, display_name: 'Mike', short_name: 'Mike', email: 'mike@beispiel.test' },
    { id: MEMBER_V, display_name: 'Vincent', short_name: 'Vincent', email: 'vincent@beispiel.test' },
  ]
  m.verschieben.mockReset().mockResolvedValue(null)
  m.followup.mockReset()
  m.speichern.mockReset()
  useUiStore.setState({ hotkeyScope: 'global', scopeStack: [] })
  localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Zusammenspiel: Router, Hülle, Board, Lead-Blatt, Leitfäden', () => {
  it('Start → Board in der Hülle; Klick auf die Karte öffnet das Lead-Blatt über ?lead=, „Abbrechen“ entfernt den Parameter', async () => {
    const router = starten('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Leads' })).toBeInTheDocument()
    expect(ort(router)).toBe('/leads')
    expect(hauptnavigation().getByRole('link', { name: 'Leads' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('region').map((r) => within(r).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'Angeschrieben',
      'Gespräch vereinbart',
      'Im Geschäft',
      'Wiedervorlage',
      'Verloren',
    ])
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Petra Probelauf' }))
    expect(ort(router)).toBe(`/leads?lead=${LEAD.id}`)
    const dialog = await blatt()
    // das echte Blatt mit den Daten des Leads – nicht nur ein Rahmen
    expect(await within(dialog).findByLabelText('Vorname')).toHaveValue('Petra')
    expect(within(dialog).getByLabelText('Firma')).toHaveValue('Muster Solar GmbH')
    expect(within(dialog).getByRole('button', { name: 'Erlaubnis erfassen' })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'E-Mail schreiben' })).toHaveAttribute(
      'href',
      `/email/verfassen?lead=${LEAD.id}&zurueck=${encodeURIComponent(`/leads?lead=${LEAD.id}`)}`,
    )
    // solange das Blatt offen ist, ruhen die Tasten der Seite dahinter
    expect(useUiStore.getState().hotkeyScope).toBe('formular')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ort(router)).toBe('/leads')
    expect(useUiStore.getState().hotkeyScope).toBe('global')
    expect(m.speichern).not.toHaveBeenCalled()
  })

  it('PFADE.lead(id) und die alte Adresse /leads/:id öffnen dasselbe Blatt über dem Board; „Schließen“ führt aufs Board', async () => {
    expect(PFADE.lead(LEAD.id)).toBe(`/leads?lead=${LEAD.id}`)
    const router = starten(`/leads/${LEAD.id}`)
    const dialog = await blatt()
    expect(ort(router)).toBe(PFADE.lead(LEAD.id))
    fireEvent.click(within(dialog).getByRole('button', { name: /Schließen/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ort(router)).toBe('/leads')
    expect(screen.getByRole('heading', { level: 1, name: 'Leads' })).toBeInTheDocument()

    await act(() => router.navigate(PFADE.lead(LEAD.id)))
    expect(await blatt()).toBeInTheDocument()
  })

  it('auf der Karte stehen keine Knöpfe zum Verschieben mehr – dafür ihr Follow-up; „Erledigt“ leert es, ohne das Blatt zu öffnen', async () => {
    const router = starten('/leads')
    const followup = await screen.findByRole('button', { name: 'Follow-up heute fällig' })
    for (const name of ['Hat Interesse', 'Kein Interesse', 'Im Geschäft'])
      expect(screen.queryByRole('button', { name }), name).toBeNull()
    fireEvent.click(followup)
    const popover = within(await screen.findByRole('group', { name: 'Follow-up' }))
    fireEvent.click(popover.getByRole('button', { name: 'Erledigt' }))
    expect(m.followup).toHaveBeenCalledWith({ id: LEAD.id, am: null })
    expect(m.verschieben).not.toHaveBeenCalled()
    expect(ort(router)).toBe('/leads')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Follow-up' })).toBeNull()
  })

  it('Follow-up auf der Karte neu wählen: „In 1 Woche“ trägt den Tag ein', async () => {
    starten('/leads')
    fireEvent.click(await screen.findByRole('button', { name: 'Follow-up heute fällig' }))
    fireEvent.click(
      within(await screen.findByRole('group', { name: 'Follow-up' })).getByRole('button', { name: 'In 1 Woche' }),
    )
    expect(m.followup).toHaveBeenCalledWith({ id: LEAD.id, am: '2026-12-08' })
  })

  it('„Heute fällig“ im Kopf des Boards zeigt die Anzahl und nur die fälligen Karten', async () => {
    m.karten = [
      KARTE,
      {
        ...KARTE,
        id: 'spaeter',
        first_name: 'Max',
        last_name: 'Muster',
        full_name: 'Max Muster',
        board_followup_am: '2026-12-08',
      },
    ]
    starten('/leads')
    const umschalter = await screen.findByRole('button', { name: 'Heute fällig 1' })
    expect(screen.getByRole('button', { name: 'Max Muster' })).toBeInTheDocument()
    fireEvent.click(umschalter)
    expect(umschalter).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Max Muster' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Petra Probelauf' })).toBeInTheDocument()
  })

  it('Karte öffnen → im Lead-Blatt das Follow-up bearbeiten → „Speichern“ schreibt nur dieses Feld und schließt', async () => {
    m.speichern.mockImplementation((_v: unknown, o?: { onSuccess?: () => void }) => o?.onSuccess?.())
    const router = starten('/leads')
    fireEvent.click(await screen.findByRole('button', { name: 'Petra Probelauf' }))
    const dialog = await blatt()
    // das Blatt zeigt den Tag der Karte
    expect(await within(dialog).findByLabelText('Follow-up')).toHaveValue('2026-12-01')
    fireEvent.click(
      within(within(dialog).getByRole('group', { name: 'Follow-up wählen' })).getByRole('button', {
        name: 'In 2 Wochen',
      }),
    )
    expect(within(dialog).getByLabelText('Follow-up')).toHaveValue('2026-12-15')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    expect(m.speichern).toHaveBeenCalledTimes(1)
    expect(m.speichern.mock.calls[0]![0]).toEqual({ id: LEAD.id, patch: { board_followup_am: '2026-12-15' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ort(router)).toBe('/leads')
  })

  // 03.12.2026: in jeder Liste nach Fälligkeit – und „Wiedervorlage“ als fünfte Liste mit dem Tag in Monaten
  it('das Board zeigt die Karten nach Fälligkeit; in „Wiedervorlage“ lässt sich der Tag auf der Karte datumsgenau wählen', async () => {
    const weitere = (id: string, name: string, patch: Partial<BoardKarte>): BoardKarte => {
      const [first_name, last_name] = name.split(' ')
      return { ...KARTE, id, first_name: first_name!, last_name: last_name!, full_name: name, ...patch }
    }
    m.karten = [
      weitere('ohne', 'Kim Keins', { board_followup_am: null }),
      weitere('woche', 'Max Muster', { board_followup_am: '2026-12-08' }),
      KARTE,
      weitere('ueberfaellig', 'Uwe Ueberfaellig', { board_followup_am: '2026-11-27' }),
      weitere('wv', 'Jonas Schablone', { board_liste: 'wiedervorlage', board_followup_am: '2027-03-01' }),
    ]
    starten('/leads')
    const angeschrieben = await screen.findByRole('region', { name: 'Angeschrieben' })
    expect(
      within(angeschrieben)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Uwe Ueberfaellig', 'Petra Probelauf', 'Max Muster', 'Kim Keins'])
    const wiedervorlage = within(screen.getByRole('region', { name: 'Wiedervorlage' }))
    expect(wiedervorlage.getByRole('heading', { level: 3 })).toHaveTextContent('Jonas Schablone')
    fireEvent.click(wiedervorlage.getByRole('button', { name: 'Follow-up am 01.03.' }))
    const popover = within(await screen.findByRole('group', { name: 'Follow-up' }))
    expect(popover.getByRole('button', { name: 'In 3 Monaten' })).toBeInTheDocument()
    fireEvent.change(popover.getByLabelText('Datum'), { target: { value: '2027-04-15' } })
    expect(m.followup).toHaveBeenCalledWith({ id: 'wv', am: '2027-04-15' })
    expect(m.verschieben).not.toHaveBeenCalled()
  })

  it('Karte öffnen → im Lead-Blatt „Angeschrieben am“ ändern → „Speichern“ schreibt nur dieses Feld und schließt', async () => {
    m.speichern.mockImplementation((_v: unknown, o?: { onSuccess?: () => void }) => o?.onSuccess?.())
    const router = starten('/leads')
    fireEvent.click(await screen.findByRole('button', { name: 'Petra Probelauf' }))
    const dialog = await blatt()
    const feld = await within(dialog).findByLabelText('Angeschrieben am')
    expect(feld).toHaveValue('2026-11-25')
    // höchstens heute – die Uhr steht auf dem 01.12.2026
    expect(feld).toHaveAttribute('max', '2026-12-01')
    fireEvent.change(feld, { target: { value: '2026-11-23' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    expect(m.speichern).toHaveBeenCalledTimes(1)
    expect(m.speichern.mock.calls[0]![0]).toEqual({ id: LEAD.id, patch: { board_angeschrieben_am: '2026-11-23' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ort(router)).toBe('/leads')
  })

  it('im Lead-Blatt nach „Wiedervorlage“ legen: fünf Listen zur Wahl, das Follow-up zeigt den Tag in drei Monaten', async () => {
    m.speichern.mockImplementation((_v: unknown, o?: { onSuccess?: () => void }) => o?.onSuccess?.())
    starten('/leads')
    fireEvent.click(await screen.findByRole('button', { name: 'Petra Probelauf' }))
    const dialog = await blatt()
    const listen = within(await within(dialog).findByRole('group', { name: 'Liste' }))
    expect(listen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Angeschrieben',
      'Gespräch vereinbart',
      'Im Geschäft',
      'Wiedervorlage',
      'Verloren',
    ])
    fireEvent.click(listen.getByRole('button', { name: 'Wiedervorlage' }))
    // Dienstag 01.12.2026 + 3 Monate = Montag 01.03.2027 (das Follow-up von heute weicht ihm)
    expect(within(dialog).getByLabelText('Follow-up')).toHaveValue('2027-03-01')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    expect(m.speichern.mock.calls[0]![0]).toEqual({ id: LEAD.id, patch: { board_liste: 'wiedervorlage' } })
  })

  it('/leitfaeden zeigt die Leitfäden-Seite; ?lead= öffnet das Blatt auch dort und bleibt beim Schließen auf der Seite', async () => {
    const router = starten('/leads')
    await screen.findByRole('heading', { level: 1, name: 'Leads' })
    fireEvent.click(hauptnavigation().getByRole('link', { name: 'Leitfäden' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Leitfäden' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Leitfaden schreiben' })).toBeInTheDocument()
    expect(ort(router)).toBe('/leitfaeden')
    expect(hauptnavigation().getByRole('link', { name: 'Leitfäden' })).toHaveAttribute('aria-current', 'page')

    await act(() => router.navigate(`/leitfaeden?lead=${LEAD.id}`))
    const dialog = await blatt()
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ort(router)).toBe('/leitfaeden')
    expect(screen.getByRole('heading', { level: 1, name: 'Leitfäden' })).toBeInTheDocument()
  })

  it('/email/verfassen: ?lead= gehört dem Composer – die Hülle öffnet dort kein Lead-Blatt', async () => {
    const router = starten(`/email/verfassen?lead=${LEAD.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Composer' })).toBeInTheDocument()
    // dem Lazy-Import Zeit geben: es darf auch danach kein Blatt erscheinen
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(ort(router)).toBe(`/email/verfassen?lead=${LEAD.id}`)
    expect(useUiStore.getState().hotkeyScope).toBe('global')
  })
})
