import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  blobUrlsStubben,
  BODO,
  ICH,
  meldung,
  MEMBERS,
  ohneTastenhinweise,
  rendere,
  setzeBreite,
  storageMock,
} from './_testHilfe'

let liste: unknown[] = []
let ladeFehler: unknown = null
vi.mock('@/data/supabase', async () =>
  (await import('@/test/supabaseMock')).supabaseMock((tabelle) =>
    tabelle === 'feedback'
      ? { data: ladeFehler ? null : liste, error: ladeFehler }
      : tabelle === 'members'
        ? { data: MEMBERS, error: null }
        : { data: [], error: null },
  ),
)

const { supabase } = await import('@/data/supabase')
const { useAuth } = await import('@/features/auth/authStore')
const { Component: FeedbackSeite } = await import('./FeedbackSeite')

const NEU = meldung({
  id: 'a0000000-0000-4000-8000-000000000001',
  titel: 'Datum doppelt',
  created_at: '2026-10-15T10:00:00Z',
})
const ERLEDIGT = meldung({
  id: 'a0000000-0000-4000-8000-000000000002',
  member_id: BODO,
  art: 'wunsch',
  beschreibung: 'Gmail verbinden\nwäre super',
  status: 'erledigt',
  antwort: 'Kommt in v1.1 – Make-Szenario Gmail → Webhook.',
  antwort_at: '2026-10-15T11:30:00Z',
  screenshot_path: 'a0000000-0000-4000-8000-000000000002.webp',
  created_at: '2026-10-15T09:00:00Z',
})
const ARBEIT = meldung({
  id: 'a0000000-0000-4000-8000-000000000003',
  status: 'in_arbeit',
  art: 'frage',
  beschreibung: 'Wie synchronisiert LinkedIn?',
  route: null,
  created_at: '2026-10-14T09:00:00Z',
})

let storage: ReturnType<typeof storageMock>
beforeEach(() => {
  vi.clearAllMocks()
  blobUrlsStubben()
  storage = storageMock()
  ;(supabase as unknown as { storage: unknown }).storage = { from: storage.from }
  globalThis.fetch = vi.fn(async () => new Response(new Blob(['bild'], { type: 'image/webp' }))) as typeof fetch
  liste = [NEU, ERLEDIGT, ARBEIT]
  ladeFehler = null
  useAuth.setState({ status: 'mitglied', member: ICH })
  setzeBreite(true)
})

const zeilen = () => within(screen.getByRole('region', { name: 'Meldungen' })).getAllByRole('button')
const updateAufrufe = () =>
  vi
    .mocked(supabase.from)
    .mock.results.flatMap((r) => (r.value as { update: ReturnType<typeof vi.fn> }).update.mock.calls)

describe('FeedbackSeite', () => {
  it('listet alle Meldungen (neueste zuerst) mit Status-Chip, Art, Seite und Datum; der Filter zählt je Status', async () => {
    rendere(<FeedbackSeite />, '/feedback')
    await screen.findByText('Datum doppelt', { selector: 'span' })
    const z = zeilen()
    expect(z).toHaveLength(3)
    expect(z[0]).toHaveTextContent('neu')
    expect(z[0]).toHaveTextContent('Datum doppelt')
    expect(z[0]).toHaveTextContent('Fehler')
    expect(z[0]).toHaveTextContent('/leads')
    expect(z[0]).toHaveTextContent('Do 15.10. 12:00')
    expect(z[1]).toHaveTextContent('erledigt')
    expect(z[1]).toHaveTextContent('Gmail verbinden')
    expect(z[1]).toHaveTextContent('Antwort')
    expect(z[2]).toHaveTextContent('in Arbeit')
    const filter = within(screen.getByRole('group', { name: 'Nach Status filtern' }))
    expect(filter.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Alle3',
      'Offen2',
      'Neu1',
      'In Arbeit1',
      'Erledigt1',
      'Abgelehnt0',
    ])
  })

  it('Kopf wie auf den übrigen Seiten: Titel „Feedback“ und der Knopf „Feedback geben“ – keine Tastenmarken, J/K tun nichts', async () => {
    const { router } = rendere(<FeedbackSeite />, '/feedback')
    expect(await screen.findByRole('heading', { level: 1, name: 'Feedback' })).toBeInTheDocument()
    const kopf = screen.getByRole('banner')
    const geben = await within(kopf).findByRole('button', { name: 'Feedback geben' })
    const h = vi.fn()
    window.addEventListener('crm:feedback', h)
    fireEvent.click(geben)
    expect(h).toHaveBeenCalledTimes(1)
    window.removeEventListener('crm:feedback', h)
    await waitFor(() => expect(router.state.location.search).toBe(`?id=${NEU.id}`))
    ohneTastenhinweise()
    fireEvent.keyDown(document.body, { key: 'j', code: 'KeyJ' })
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK' })
    expect(router.state.location.search).toBe(`?id=${NEU.id}`)
  })

  it('breit: Detail neben der Liste – neueste Meldung vorgewählt; Klick auf eine Zeile wählt sie', async () => {
    const { router } = rendere(<FeedbackSeite />, '/feedback')
    const detail = await screen.findByRole('complementary', { name: 'Meldung' })
    await waitFor(() => expect(router.state.location.search).toBe(`?id=${NEU.id}`))
    expect(await within(detail).findByRole('heading', { name: 'Datum doppelt' })).toBeInTheDocument()
    expect(within(detail).getByText('Karla Kennzahl')).toBeInTheDocument()
    expect(within(detail).getByText('Chrome 141 · macOS')).toBeInTheDocument()
    expect(
      within(detail).getByText('Noch keine Antwort – Claude sieht die Meldung beim nächsten Durchgang.'),
    ).toBeInTheDocument()
    expect(zeilen()[0]).toHaveAttribute('aria-current', 'true')
    fireEvent.click(zeilen()[1]!)
    await waitFor(() => expect(router.state.location.search).toBe(`?id=${ERLEDIGT.id}`))
    expect(await within(detail).findByRole('heading', { name: 'Gmail verbinden' })).toBeInTheDocument()
    expect(within(detail).getByText('Bodo Beispiel')).toBeInTheDocument()
  })

  it('Detail: Antwort von Claude mit Zeit, Screenshot über Signed URL (2 min) als blob:-Bild', async () => {
    rendere(<FeedbackSeite />, `/feedback?id=${ERLEDIGT.id}`)
    const detail = await screen.findByRole('complementary', { name: 'Meldung' })
    expect(within(detail).getByText('Kommt in v1.1 – Make-Szenario Gmail → Webhook.')).toBeInTheDocument()
    expect(within(detail).getByText('15.10.2026, 13:30')).toBeInTheDocument()
    expect(storage.from).toHaveBeenCalledWith('crm-feedback')
    expect(storage.createSignedUrl).toHaveBeenCalledWith(ERLEDIGT.screenshot_path, 120)
    expect(await within(detail).findByRole('img', { name: 'Screenshot von /leads' })).toHaveAttribute(
      'src',
      expect.stringMatching(/^blob:/),
    )
  })

  it('Filter „Erledigt“ zeigt nur erledigte Meldungen (URL ?status=erledigt)', async () => {
    const { router } = rendere(<FeedbackSeite />, '/feedback')
    await screen.findByText('Datum doppelt', { selector: 'span' })
    fireEvent.click(screen.getByRole('button', { name: /^Erledigt/ }))
    await waitFor(() => expect(router.state.location.search).toContain('status=erledigt'))
    expect(zeilen()).toHaveLength(1)
    expect(zeilen()[0]).toHaveTextContent('Gmail verbinden')
  })

  it('Status ändern schreibt sofort (optimistisch); Notiz speichern schreibt die Notiz', async () => {
    rendere(<FeedbackSeite />, `/feedback?id=${NEU.id}`)
    const detail = await screen.findByRole('complementary', { name: 'Meldung' })
    fireEvent.click(
      within(within(detail).getByRole('group', { name: 'Status ändern' })).getByRole('button', { name: 'erledigt' }),
    )
    await waitFor(() => expect(updateAufrufe()).toContainEqual([{ status: 'erledigt' }]))
    const notiz = within(detail).getByLabelText('Notiz')
    expect(within(detail).getByRole('button', { name: 'Notiz speichern' })).toBeDisabled()
    fireEvent.change(notiz, { target: { value: 'Passiert nur bei 184 Leads in einer Liste' } })
    fireEvent.click(within(detail).getByRole('button', { name: 'Notiz speichern' }))
    await waitFor(() =>
      expect(updateAufrufe()).toContainEqual([{ notiz: 'Passiert nur bei 184 Leads in einer Liste' }]),
    )
  })

  it('schmal: Klick auf eine Meldung öffnet das Detail als Blatt (ruhiger Kopf mit ×, ohne Tastenmarke)', async () => {
    setzeBreite(false)
    const { router } = rendere(<FeedbackSeite />, '/feedback')
    await screen.findByText('Datum doppelt', { selector: 'span' })
    expect(screen.queryByRole('complementary', { name: 'Meldung' })).toBeNull()
    fireEvent.click(zeilen()[2]!)
    const blatt = await screen.findByRole('dialog', { name: 'Frage · in Arbeit' })
    expect(within(blatt).getByText('Wie synchronisiert LinkedIn?', { selector: 'p.text-body' })).toBeInTheDocument()
    expect(within(blatt).getByText('Ohne Screenshot.')).toBeInTheDocument()
    ohneTastenhinweise(blatt)
    fireEvent.click(within(blatt).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.search).toBe('')
  })

  it('leer: „Noch keine Meldungen.“ mit dem einen Knopf „Feedback geben“ (öffnet den Dialog über crm:feedback)', async () => {
    liste = []
    rendere(<FeedbackSeite />, '/feedback')
    expect(await screen.findByRole('heading', { name: 'Noch keine Meldungen.' })).toBeInTheDocument()
    const h = vi.fn()
    window.addEventListener('crm:feedback', h)
    // Runde 3: leer nur EIN Knopf – der Kopf-Knopf fällt weg, der leere Zustand trägt die Primäraktion
    expect(screen.getAllByRole('button', { name: 'Feedback geben' })).toHaveLength(1)
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Feedback geben' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Feedback geben' }))
    expect(h).toHaveBeenCalled()
    window.removeEventListener('crm:feedback', h)
    ohneTastenhinweise()
  })

  it('Laden scheitert: Hinweis mit „Erneut versuchen“ – kein falscher Leerzustand; danach steht die Liste', async () => {
    ladeFehler = { message: 'Verbindung unterbrochen', code: 'XX000' }
    rendere(<FeedbackSeite />, '/feedback')
    const hinweis = await screen.findByRole('alert')
    expect(hinweis).toHaveTextContent('Die Meldungen konnten nicht geladen werden.')
    expect(screen.queryByRole('heading', { name: 'Noch keine Meldungen.' })).toBeNull()
    ohneTastenhinweise()
    ladeFehler = null
    fireEvent.click(within(hinweis).getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByText('Datum doppelt', { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
