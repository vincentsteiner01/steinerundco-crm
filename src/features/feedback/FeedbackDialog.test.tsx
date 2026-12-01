import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { blobUrlsStubben, ohneTastenhinweise, rendere, storageMock } from './_testHilfe'

vi.mock('@/data/supabase', async () => (await import('@/test/supabaseMock')).supabaseMock())
vi.mock('@/components/toast', async (orig) => ({
  ...(await orig<typeof import('@/components/toast')>()),
  toast: vi.fn(),
  toastFehler: vi.fn(),
}))

const { supabase } = await import('@/data/supabase')
const { toast } = await import('@/components/toast')
const { FeedbackDialog } = await import('./FeedbackDialog')
type FeedbackKontext = import('./kontext').FeedbackKontext

const KONTEXT: FeedbackKontext = {
  route: '/leads?lead=abc',
  url: 'http://localhost:8768/leads?lead=abc',
  viewport: '1440×900 @2x',
  breite: 1440,
  user_agent: 'UA',
  app_version: 'test',
  konsole: [
    { zeit: '2026-10-15T10:00:00.000Z', art: 'error', text: 'a' },
    { zeit: '2026-10-15T10:00:01.000Z', art: 'warn', text: 'b' },
  ],
}

let storage: ReturnType<typeof storageMock>
beforeEach(() => {
  vi.clearAllMocks()
  blobUrlsStubben()
  storage = storageMock()
  ;(supabase as unknown as { storage: unknown }).storage = { from: storage.from }
})

function oeffne(bild: Blob | null = new Blob(['bild'], { type: 'image/webp' }), pfad = '/leads') {
  const onSchliessen = vi.fn()
  const r = rendere(<FeedbackDialog bild={bild} kontext={KONTEXT} onSchliessen={onSchliessen} />, pfad)
  return { ...r, onSchliessen }
}
const feld = () => screen.getByLabelText('Beschreibung') as HTMLTextAreaElement
const artKnopf = (name: string) => screen.getByRole('button', { name })
const senden = () => screen.getByRole('button', { name: 'Senden' })
const insertAufrufe = () =>
  vi
    .mocked(supabase.from)
    .mock.results.flatMap((r) => (r.value as { insert: ReturnType<typeof vi.fn> }).insert.mock.calls)

describe('FeedbackDialog', () => {
  it('Vorschau bleibt im StrictMode gültig: die angezeigte blob:-URL ist nicht widerrufen (Runde 2: kaputtes Bild)', async () => {
    rendere(
      <StrictMode>
        <FeedbackDialog bild={new Blob(['bild'], { type: 'image/webp' })} kontext={KONTEXT} onSchliessen={vi.fn()} />
      </StrictMode>,
    )
    const img = await screen.findByRole('img', { name: 'Screenshot der aktuellen Seite' })
    const src = img.getAttribute('src')
    expect(src).toMatch(/^blob:test\//)
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.map((c) => c[0])).not.toContain(src)
  })

  it('zeigt Titel, Art-Segment, Screenshot-Vorschau und die Kontextzeile; Fokus liegt in der Beschreibung', async () => {
    oeffne()
    expect(await screen.findByRole('dialog', { name: 'Feedback an Claude' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Screenshot der aktuellen Seite' })).toHaveAttribute(
      'src',
      expect.stringMatching(/^blob:test\//),
    )
    expect(screen.getByText('Automatisch aufgenommen')).toBeInTheDocument()
    expect(screen.getByText('Seite /leads · Breite 1440 px · Version test · 2 Konsolen-Einträge')).toBeInTheDocument()
    expect(artKnopf('Fehler')).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(feld()).toHaveFocus())
  })

  it('Neustart: keine Tastenmarken und keine Kürzel-Hinweise – mit und ohne Screenshot', async () => {
    const { unmount } = oeffne()
    ohneTastenhinweise(await screen.findByRole('dialog'))
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toHaveTextContent(/^Abbrechen$/)
    expect(senden()).toHaveTextContent(/^Senden$/)
    unmount()
    oeffne(null)
    ohneTastenhinweise(await screen.findByRole('dialog'))
  })

  it('Art per Klick: Fehler · Wunsch · Frage, der Platzhalter folgt; Ziffern wechseln die Art nicht mehr', async () => {
    oeffne()
    await screen.findByRole('dialog')
    expect(['Fehler', 'Wunsch', 'Frage'].map((a) => artKnopf(a).textContent)).toEqual(['Fehler', 'Wunsch', 'Frage'])
    fireEvent.click(artKnopf('Wunsch'))
    expect(artKnopf('Wunsch')).toHaveAttribute('aria-pressed', 'true')
    expect(feld().placeholder).toBe('Was soll das CRM können – und wofür brauchst du es?')
    fireEvent.keyDown(artKnopf('Wunsch'), { key: '3', code: 'Digit3' })
    fireEvent.keyDown(feld(), { key: '¡', code: 'Digit1', altKey: true })
    expect(artKnopf('Wunsch')).toHaveAttribute('aria-pressed', 'true')
  })

  it('Senden ohne Beschreibung: Hinweis, nichts wird gesendet', async () => {
    oeffne()
    await screen.findByRole('dialog')
    fireEvent.click(senden())
    expect(await screen.findByText('Beschreib kurz, worum es geht.')).toBeInTheDocument()
    expect(storage.upload).not.toHaveBeenCalled()
    expect(supabase.from).not.toHaveBeenCalledWith('feedback')
  })

  it('Senden: Screenshot in crm-feedback (<id>.webp), Zeile mit Kontext, Toast „Danke – Claude sieht es sich an.“, Dialog zu', async () => {
    const { onSchliessen } = oeffne()
    await screen.findByRole('dialog')
    fireEvent.change(feld(), { target: { value: 'Datum steht doppelt' } })
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Karte auf dem Board' } })
    fireEvent.click(senden())
    await waitFor(() => expect(onSchliessen).toHaveBeenCalled())
    expect(storage.from).toHaveBeenCalledWith('crm-feedback')
    const [pfad, blob, optionen] = storage.upload.mock.calls[0] as unknown as [string, Blob, { upsert: boolean }]
    expect(pfad).toMatch(/^[0-9a-f-]{36}\.webp$/)
    expect(blob.type).toBe('image/webp')
    expect(optionen.upsert).toBe(false)
    expect(insertAufrufe()[0]?.[0]).toMatchObject({
      id: pfad.replace('.webp', ''),
      art: 'fehler',
      titel: 'Karte auf dem Board',
      beschreibung: 'Datum steht doppelt',
      route: '/leads?lead=abc',
      viewport: '1440×900 @2x',
      app_version: 'test',
      screenshot_path: pfad,
      konsole: KONTEXT.konsole,
    })
    expect(toast).toHaveBeenCalledWith('Danke – Claude sieht es sich an.')
  })

  it('Bild entfernen → ohne Upload senden', async () => {
    oeffne()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Screenshot entfernen' }))
    expect(screen.getByText('Kein Screenshot.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bild wählen' })).toBeInTheDocument()
    fireEvent.change(feld(), { target: { value: 'Frage zum Board' } })
    fireEvent.click(senden())
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Danke – Claude sieht es sich an.'))
    expect(storage.upload).not.toHaveBeenCalled()
    expect(insertAufrufe()[0]?.[0]).toMatchObject({ screenshot_path: null })
  })

  it('ein eingefügtes Bild ersetzt den Screenshot; Text einfügen bleibt normal', async () => {
    oeffne(null)
    const dialog = await screen.findByRole('dialog')
    const datei = new File(['png'], 'bild.png', { type: 'image/png' })
    await act(async () => {
      fireEvent.paste(dialog, {
        clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => datei }], types: ['Files'] },
      })
    })
    expect(await screen.findByText('Eigenes Bild')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Screenshot der aktuellen Seite' })).toBeInTheDocument()
  })

  it('„Bild wählen“ (Telefon: Foto/Screenshot aus der Mediathek) übernimmt ein eigenes Bild', async () => {
    oeffne(null)
    const dialog = await screen.findByRole('dialog')
    expect(screen.getByText('Kein Screenshot.')).toBeInTheDocument()
    const eingabe = dialog.querySelector('input[type="file"]') as HTMLInputElement
    const datei = new File(['jpg'], 'foto.jpg', { type: 'image/jpeg' })
    await act(async () => {
      fireEvent.change(eingabe, { target: { files: [datei] } })
    })
    expect(await screen.findByText('Eigenes Bild')).toBeInTheDocument()
  })

  it('Abbrechen schließt ohne zu senden; Tasten wie Z bleiben im Dialog (kein globales Rückgängig dahinter)', async () => {
    const { onSchliessen } = oeffne()
    await screen.findByRole('dialog')
    const global = vi.fn()
    document.addEventListener('keydown', global)
    fireEvent.keyDown(artKnopf('Wunsch'), { key: 'z', code: 'KeyZ' })
    expect(global).not.toHaveBeenCalled()
    document.removeEventListener('keydown', global)
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(onSchliessen).toHaveBeenCalled()
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('nach dem Schließen liegt der Fokus wieder auf dem Knopf, von dem aus geöffnet wurde', async () => {
    const ausloeser = document.createElement('button')
    document.body.append(ausloeser)
    ausloeser.focus()
    oeffne()
    await screen.findByRole('dialog')
    await waitFor(() => expect(feld()).toHaveFocus())
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(ausloeser).toHaveFocus())
    ausloeser.remove()
  })

  it('„Alle Meldungen“ führt zur Seite /feedback und schließt den Dialog; auf der Seite selbst fehlt der Link', async () => {
    const { onSchliessen, router, unmount } = oeffne()
    await screen.findByRole('dialog')
    const link = screen.getByRole('link', { name: 'Alle Meldungen' })
    expect(link).toHaveAttribute('href', '/feedback')
    fireEvent.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/feedback'))
    expect(onSchliessen).toHaveBeenCalled()
    expect(storage.upload).not.toHaveBeenCalled()
    unmount()
    oeffne(null, '/feedback')
    await screen.findByRole('dialog')
    expect(screen.queryByRole('link', { name: 'Alle Meldungen' })).toBeNull()
  })

  it('scheitert der Upload, geht die Meldung trotzdem raus – Toast sagt es (Strg/⌘ + Enter sendet wie in jedem Formular)', async () => {
    storage.upload.mockResolvedValueOnce({ data: null as never, error: { message: 'zu groß' } })
    oeffne()
    await screen.findByRole('dialog')
    fireEvent.change(feld(), { target: { value: 'x' } })
    fireEvent.keyDown(feld(), { key: 'Enter', ctrlKey: true })
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Danke – Claude sieht es sich an. Der Screenshot ließ sich nicht hochladen.'),
    )
  })
})
