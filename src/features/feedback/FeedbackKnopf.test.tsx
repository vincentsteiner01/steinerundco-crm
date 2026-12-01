import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { blobUrlsStubben, BODO, ICH, meldung, MEMBERS, ohneTastenhinweise, rendere, storageMock } from './_testHilfe'

let liste: unknown[] = []
vi.mock('@/data/supabase', async () =>
  (await import('@/test/supabaseMock')).supabaseMock((tabelle) =>
    tabelle === 'feedback'
      ? { data: liste, error: null }
      : tabelle === 'members'
        ? { data: MEMBERS, error: null }
        : { data: [], error: null },
  ),
)
vi.mock('./aufnahme', async (orig) => ({
  ...(await orig<typeof import('./aufnahme')>()),
  nimmAuf: vi.fn(),
}))
vi.mock('@/components/toast', async (orig) => {
  const echt = await orig<typeof import('@/components/toast')>()
  return { ...echt, toast: vi.fn(), sonnerToast: Object.assign(vi.fn(), { custom: vi.fn(() => 1), dismiss: vi.fn() }) }
})

const { supabase } = await import('@/data/supabase')
const { sonnerToast } = await import('@/components/toast')
const { useAuth } = await import('@/features/auth/authStore')
const { nimmAuf } = await import('./aufnahme')
const { FeedbackKnopf } = await import('./FeedbackKnopf')
const { feedbackOeffnen } = await import('./ereignis')
const { GESEHEN_KEY } = await import('@/data/feedback')

beforeEach(() => {
  vi.clearAllMocks()
  blobUrlsStubben()
  liste = []
  localStorage.removeItem(GESEHEN_KEY)
  ;(supabase as unknown as { storage: unknown }).storage = { from: storageMock().from }
  useAuth.setState({ status: 'mitglied', member: ICH })
})

/** Der zuletzt gezeigte sonner.custom-Toast, in ein eigenes Stück DOM gezeichnet. */
function letzterToast() {
  const aufrufe = vi.mocked(sonnerToast.custom).mock.calls
  const fabrik = aufrufe[aufrufe.length - 1]?.[0] as (() => React.ReactElement) | undefined
  if (!fabrik) throw new Error('kein Toast gezeigt')
  return render(fabrik())
}
function letzterToastText(): string {
  const { container, unmount } = letzterToast()
  const t = container.textContent ?? ''
  unmount()
  return t
}

describe('FeedbackKnopf', () => {
  it('selbst unsichtbar: kein schwebender Knopf über dem Inhalt – der Einstieg sitzt in der Navigation', () => {
    const { container } = rendere(<FeedbackKnopf />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('„Feedback geben“ (Ereignis crm:feedback) nimmt erst den Screenshot auf, dann erscheint der Dialog mit Vorschau', async () => {
    let fertig: (b: Blob | null) => void = () => {}
    let dialogWaehrendAufnahme: Element | null = document.body
    vi.mocked(nimmAuf).mockImplementation(() => {
      dialogWaehrendAufnahme = document.querySelector('[role="dialog"]')
      return new Promise((ok) => (fertig = ok))
    })
    rendere(<FeedbackKnopf />)
    act(() => feedbackOeffnen())
    expect(nimmAuf).toHaveBeenCalledTimes(1)
    expect(dialogWaehrendAufnahme).toBeNull()
    await act(async () => fertig(new Blob(['x'], { type: 'image/webp' })))
    expect(await screen.findByRole('dialog', { name: 'Feedback an Claude' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Screenshot der aktuellen Seite' })).toBeInTheDocument()
    ohneTastenhinweise()
    // offen: ein weiteres Ereignis nimmt nicht erneut auf
    act(() => void window.dispatchEvent(new CustomEvent('crm:feedback')))
    expect(nimmAuf).toHaveBeenCalledTimes(1)
  })

  it('ohne Screenshot (Aufnahme scheitert) öffnet der Dialog trotzdem – mit „Bild wählen“', async () => {
    vi.mocked(nimmAuf).mockResolvedValue(null)
    rendere(<FeedbackKnopf />)
    act(() => feedbackOeffnen())
    expect(await screen.findByText('Kein Screenshot.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bild wählen' })).toBeInTheDocument()
  })

  it('auf jeder Seite, auch über einem offenen Lead-Blatt (?lead=); nach „Abbrechen“ öffnet das Ereignis erneut', async () => {
    vi.mocked(nimmAuf).mockResolvedValue(null)
    rendere(<FeedbackKnopf />, '/email/kampagnen?lead=l1')
    act(() => feedbackOeffnen())
    expect(await screen.findByRole('dialog', { name: 'Feedback an Claude' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    act(() => feedbackOeffnen())
    expect(await screen.findByRole('dialog', { name: 'Feedback an Claude' })).toBeInTheDocument()
    expect(nimmAuf).toHaveBeenCalledTimes(2)
  })

  it('Start: ungesehene Antwort von Claude auf eine eigene Meldung → Toast mit „Ansehen“ (nur einmal)', async () => {
    localStorage.setItem(GESEHEN_KEY, JSON.stringify({}))
    liste = [
      meldung({
        id: 'a1',
        titel: 'Datum doppelt',
        antwort: 'Behoben.',
        antwort_at: '2026-10-15T11:00:00Z',
        status: 'erledigt',
      }),
      meldung({ id: 'm1', member_id: BODO, antwort: 'x', antwort_at: '2026-10-15T11:00:00Z' }),
    ]
    rendere(<FeedbackKnopf />)
    await waitFor(() => expect(sonnerToast.custom).toHaveBeenCalledTimes(1))
    expect(letzterToastText()).toBe('Claude hat geantwortet: „Datum doppelt“Ansehen')
    expect(JSON.parse(localStorage.getItem(GESEHEN_KEY) ?? '{}')).toEqual({ a1: '2026-10-15T11:00:00Z' })
  })

  it('„Ansehen“ im Toast führt zur Meldung auf der Seite /feedback – der Weg zur Seite ohne eigenen Menüpunkt', async () => {
    localStorage.setItem(GESEHEN_KEY, JSON.stringify({}))
    liste = [meldung({ id: 'a1', titel: 'Datum doppelt', antwort: 'Behoben.', antwort_at: '2026-10-15T11:00:00Z' })]
    const { router } = rendere(<FeedbackKnopf />, '/leads')
    await waitFor(() => expect(sonnerToast.custom).toHaveBeenCalledTimes(1))
    const toast = letzterToast()
    const ansehen = toast.getByRole('button', { name: 'Ansehen' })
    // so hoch wie „Rückgängig“ in den übrigen Toasts (40 px) – 28 px waren zum Treffen zu klein
    expect(ansehen.className.split(/\s+/)).toContain('h-10')
    fireEvent.click(ansehen)
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/feedback?id=a1'))
    expect(sonnerToast.dismiss).toHaveBeenCalled()
    toast.unmount()
  })

  it('mehrere ungesehene Antworten → ein Toast, „Ansehen“ führt zur Liste', async () => {
    localStorage.setItem(GESEHEN_KEY, JSON.stringify({}))
    liste = [
      meldung({ id: 'a1', antwort: 'Behoben.', antwort_at: '2026-10-15T11:00:00Z' }),
      meldung({ id: 'a2', antwort: 'Kommt.', antwort_at: '2026-10-15T11:05:00Z' }),
    ]
    const { router } = rendere(<FeedbackKnopf />, '/leads')
    await waitFor(() => expect(sonnerToast.custom).toHaveBeenCalledTimes(1))
    const toast = letzterToast()
    expect(toast.container.textContent).toBe('Claude hat auf 2 Meldungen geantwortet.Ansehen')
    fireEvent.click(toast.getByRole('button', { name: 'Ansehen' }))
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/feedback'))
    toast.unmount()
  })

  it('erster Start auf dem Gerät: vorhandene Antworten still merken, kein Toast-Schwall', async () => {
    liste = [meldung({ id: 'a1', antwort: 'Behoben.', antwort_at: '2026-10-15T11:00:00Z' })]
    rendere(<FeedbackKnopf />)
    await waitFor(() => expect(localStorage.getItem(GESEHEN_KEY)).toBe(JSON.stringify({ a1: '2026-10-15T11:00:00Z' })))
    expect(sonnerToast.custom).not.toHaveBeenCalled()
  })

  it('Realtime: eigener Kanal crm:feedback auf crm.feedback; neue Antwort → Toast', async () => {
    localStorage.setItem(GESEHEN_KEY, JSON.stringify({}))
    const kanaele = (
      supabase as unknown as { __kanaele: { name: string; handler: { filter: unknown; cb: (p: unknown) => void }[] }[] }
    ).__kanaele
    // der Mock sammelt die Kanäle aller Tests dieser Datei – gemeint ist der dieses Renderns
    const vorher = kanaele.length
    rendere(<FeedbackKnopf />)
    await waitFor(() => expect(kanaele.length).toBeGreaterThan(vorher))
    const kanal = kanaele.at(-1)!
    expect(kanal.name).toBe('crm:feedback')
    expect(kanal.handler[0]?.filter).toEqual({ event: '*', schema: 'crm', table: 'feedback' })
    act(() =>
      kanal.handler[0]!.cb({
        eventType: 'UPDATE',
        new: meldung({
          id: 'r1',
          beschreibung: 'Leitfäden überlappen',
          antwort: 'Ist behoben.',
          antwort_at: '2026-10-15T12:00:00Z',
        }),
        old: { id: 'r1' },
      }),
    )
    expect(letzterToastText()).toBe('Claude hat geantwortet: „Leitfäden überlappen“Ansehen')
  })
})
