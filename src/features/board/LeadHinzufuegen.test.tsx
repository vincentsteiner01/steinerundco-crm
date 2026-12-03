// „Lead hinzufügen“ gegen einen gemockten Supabase-Client (26.11.2026): Der LinkedIn-Link wird im Formular geprüft und auf den
// Profil-Teil gekürzt, bevor das RPC crm.board_karte_anlegen gerufen wird. Was kein Profil-Link ist, steht sofort am Feld –
// ohne Anfrage (vorher: „400 (Bad Request)“ in der Konsole). Nur erfundene Namen.
// 01.12.2026: dazu das Follow-up – die Auswahl geht als Kalendertag (`p_followup`) an das RPC; „Keins“ schickt den Parameter nicht.
// 03.12.2026: dazu „Angeschrieben am“ – der Tag im Feld geht als `p_angeschrieben` an das RPC (vorbelegt mit heute).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Member } from '@/types/domain'

vi.mock('@/data/supabase', async () => (await import('@/test/supabaseMock')).supabaseMock())
vi.mock('@/components/toast', () => ({ toast: vi.fn(), toastUndo: vi.fn(), toastFehler: vi.fn() }))

import { supabase } from '@/data/supabase'
import { LeadHinzufuegen } from './LeadHinzufuegen'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const MITGLIEDER = [
  { id: A, display_name: 'Anna', email: 'anna@beispiel.test' },
  { id: B, display_name: 'Ben', email: 'ben@beispiel.test' },
] as Member[]
const SAUBER = 'https://www.linkedin.com/in/max-muster-demo'
const KEIN_PROFIL = 'Das ist kein LinkedIn-Profil-Link – er muss linkedin.com/in/… enthalten'

function zeigen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const onAngelegt = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <LeadHinzufuegen offen onOpenChange={vi.fn()} members={MITGLIEDER} meId={A} onAngelegt={onAngelegt} />
    </QueryClientProvider>,
  )
  return { d: within(screen.getByRole('dialog', { name: 'Lead hinzufügen' })), onAngelegt }
}

type Dialog = ReturnType<typeof zeigen>['d']
const ausfuellen = (d: Dialog, link: string) => {
  fireEvent.change(d.getByLabelText('Vorname'), { target: { value: 'Max' } })
  fireEvent.change(d.getByLabelText('Nachname'), { target: { value: 'Muster' } })
  fireEvent.change(d.getByLabelText('LinkedIn-Link'), { target: { value: link } })
}
const hinzufuegen = (d: Dialog) => fireEvent.click(d.getByRole('button', { name: 'Hinzufügen' }))
/** Was als `p_linkedin_url` beim RPC ankam. */
const gesendeterLink = () => {
  const [name, args] = vi.mocked(supabase.rpc).mock.calls[0] as unknown as [string, { p_linkedin_url: unknown }]
  expect(name).toBe('board_karte_anlegen')
  return args.p_linkedin_url
}

beforeEach(() => {
  vi.mocked(supabase.rpc)
    .mockReset()
    .mockResolvedValue({
      data: { status: 'neu', lead_id: 'neu', liste: 'angeschrieben', owner_id: A },
      error: null,
    } as never)
})

describe('Lead hinzufügen: LinkedIn-Link', () => {
  it.each([
    'https://www.linkedin.com/in/max-muster-demo/overlay/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/detail/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/recent-activity/all/',
    'linkedin.com/mwlite/in/max-muster-demo',
    'https://de.linkedin.com/in/max-muster-demo/?originalSubdomain=de',
  ])('%j geht als sauberer Profil-Link an die Datenbank', async (link) => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, link)
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(gesendeterLink()).toBe(SAUBER)
    expect(vi.mocked(supabase.rpc).mock.calls[0]![1]).toMatchObject({
      p_vorname: 'Max',
      p_nachname: 'Muster',
      p_owner: A,
    })
    expect(d.queryByRole('alert')).toBeNull()
  })

  it.each([
    'https://www.linkedin.com/company/muster-solar-demo',
    'https://www.linkedin.com/sales/lead/ACwAAABCDEF,NAME_SEARCH,abc',
    'https://notlinkedin.com/in/max-muster-demo',
  ])('%j: der Fehler steht sofort am Feld, die Datenbank wird nicht gefragt', (link) => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, link)
    hinzufuegen(d)
    expect(d.getByRole('alert')).toHaveTextContent(KEIN_PROFIL)
    expect(d.getByLabelText('LinkedIn-Link')).toHaveAttribute('aria-invalid', 'true')
    expect(d.getByLabelText('LinkedIn-Link')).toHaveValue(link)
    expect(supabase.rpc).not.toHaveBeenCalled()
    expect(onAngelegt).not.toHaveBeenCalled()
  })

  it('Enter im Link-Feld prüft genauso; nach der Korrektur verschwindet der Fehler und der Lead wird angelegt', async () => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, 'https://www.linkedin.com/feed/')
    fireEvent.keyDown(d.getByLabelText('LinkedIn-Link'), { key: 'Enter' })
    expect(d.getByRole('alert')).toHaveTextContent(KEIN_PROFIL)
    expect(supabase.rpc).not.toHaveBeenCalled()
    fireEvent.change(d.getByLabelText('LinkedIn-Link'), {
      target: { value: 'https://www.linkedin.com/in/max-muster-demo/overlay/contact-info/' },
    })
    fireEvent.keyDown(d.getByLabelText('LinkedIn-Link'), { key: 'Enter' })
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(gesendeterLink()).toBe(SAUBER)
    expect(d.getByLabelText('LinkedIn-Link')).not.toHaveAttribute('aria-invalid')
  })

  it('der Link ist freiwillig: ohne Link wird der Lead angelegt', async () => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '   ')
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(gesendeterLink()).toBeNull()
  })

  it('lehnt die Datenbank trotzdem ab, steht ihr Text weiter am Feld', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { code: 'P0001', message: KEIN_PROFIL } } as never)
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, 'linkedin.com/in/max-muster-demo')
    hinzufuegen(d)
    expect(await d.findByRole('alert')).toHaveTextContent(KEIN_PROFIL)
    expect(d.getByLabelText('LinkedIn-Link')).toHaveAttribute('aria-invalid', 'true')
    expect(onAngelegt).not.toHaveBeenCalled()
  })
})

// 01.12.2026 (Mike: „einfach die Möglichkeit geben, Follow-ups einzutragen“)
describe('Lead hinzufügen: Follow-up', () => {
  // Donnerstag, 3. Dezember 2026 – nur das Datum steht still
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers({ now: new Date('2026-12-03T10:00:00+01:00'), toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const wahl = (d: Dialog) => d.getByRole('group', { name: 'Follow-up' })
  /** Was beim RPC ankam – so, wie es über die Leitung geht (undefined fällt weg). */
  const gesendet = () =>
    JSON.parse(JSON.stringify(vi.mocked(supabase.rpc).mock.calls[0]![1])) as Record<string, unknown>

  it('ohne Wahl („Keins“) geht kein p_followup an die Datenbank', async () => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '')
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(gesendet()).not.toHaveProperty('p_followup')
    expect(gesendet()).toMatchObject({ p_vorname: 'Max', p_nachname: 'Muster' })
  })

  it.each([
    // Donnerstag + 3 = Sonntag → Montag
    ['In 3 Tagen', '2026-12-07'],
    ['In 1 Woche', '2026-12-10'],
    ['In 2 Wochen', '2026-12-17'],
  ])('„%s“ geht als p_followup %s mit (Wochenende → nächster Werktag)', async (name, tag) => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '')
    fireEvent.click(within(wahl(d)).getByRole('button', { name }))
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(gesendet()).toMatchObject({ p_vorname: 'Max', p_followup: tag })
  })

  it('scheitert das Anlegen, wird die Wahl nicht gemerkt', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Diese Person steht auf der Sperrliste' },
    } as never)
    const { d } = zeigen()
    ausfuellen(d, '')
    fireEvent.click(within(wahl(d)).getByRole('button', { name: 'In 1 Woche' }))
    hinzufuegen(d)
    expect(await d.findByRole('alert')).toHaveTextContent('Diese Person steht auf der Sperrliste')
    expect(window.localStorage.getItem('crm:board:followup')).toBeNull()
    // die Wahl bleibt im offenen Dialog stehen
    expect(within(wahl(d)).getByRole('button', { name: 'In 1 Woche' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('eine Zeile mit vier gleich breiten Flächen; am Telefon als 2 × 2-Raster', () => {
    const { d } = zeigen()
    expect(wahl(d)).toHaveClass('h-11!', 'w-full')
    expect(wahl(d)).not.toHaveClass('grid-cols-2')
    cleanup()
    vi.stubGlobal('matchMedia', (abfrage: string) => ({
      matches: abfrage === '(max-width: 767px)',
      media: abfrage,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const telefon = zeigen()
    expect(wahl(telefon.d)).toHaveClass('grid!', 'grid-cols-2', 'w-full')
    expect(within(wahl(telefon.d)).getAllByRole('button')).toHaveLength(4)
  })
})

// 03.12.2026 (Mike: „dass man eintragen kann, wann die Leads angeschrieben wurden“; danach zählen die KPIs)
describe('Lead hinzufügen: Angeschrieben am', () => {
  // Donnerstag, 3. Dezember 2026 – nur das Datum steht still
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers({ now: new Date('2026-12-03T10:00:00+01:00'), toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const feld = (d: Dialog) => d.getByLabelText('Angeschrieben am')
  /** Was beim RPC ankam – so, wie es über die Leitung geht (undefined fällt weg). */
  const gesendet = () =>
    JSON.parse(JSON.stringify(vi.mocked(supabase.rpc).mock.calls[0]![1])) as Record<string, unknown>

  it('vorbelegt mit heute und höchstens heute; unverändert geht heute als p_angeschrieben mit', async () => {
    const { d, onAngelegt } = zeigen()
    expect(feld(d)).toHaveAttribute('type', 'date')
    expect(feld(d)).toHaveValue('2026-12-03')
    expect(feld(d)).toHaveAttribute('max', '2026-12-03')
    ausfuellen(d, '')
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(vi.mocked(supabase.rpc).mock.calls[0]![0]).toBe('board_karte_anlegen')
    expect(gesendet()).toMatchObject({ p_vorname: 'Max', p_nachname: 'Muster', p_angeschrieben: '2026-12-03' })
  })

  it.each(['2026-12-02', '2026-11-27', '2026-10-01'])(
    'der Tag %s geht als p_angeschrieben an die Datenbank',
    async (tag) => {
      const { d, onAngelegt } = zeigen()
      ausfuellen(d, '')
      fireEvent.change(feld(d), { target: { value: tag } })
      expect(feld(d)).toHaveValue(tag)
      hinzufuegen(d)
      await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
      expect(gesendet()).toMatchObject({ p_angeschrieben: tag })
      // das Follow-up hat damit nichts zu tun
      expect(gesendet()).not.toHaveProperty('p_followup')
      expect(d.queryByRole('alert')).toBeNull()
    },
  )

  it('zusammen mit einem Follow-up: beide Tage gehen mit, das Follow-up zählt ab heute – nicht ab dem Tag des Anschreibens', async () => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '')
    fireEvent.change(feld(d), { target: { value: '2026-11-27' } })
    fireEvent.click(within(d.getByRole('group', { name: 'Follow-up' })).getByRole('button', { name: 'In 1 Woche' }))
    hinzufuegen(d)
    await waitFor(() => expect(onAngelegt).toHaveBeenCalledTimes(1))
    expect(gesendet()).toMatchObject({ p_angeschrieben: '2026-11-27', p_followup: '2026-12-10' })
  })

  it.each([
    ['', 'Bitte ein Datum wählen'],
    ['2026-12-04', 'Der Tag des Anschreibens liegt in der Zukunft'],
  ])('%j: der Fehler steht am Feld, die Datenbank wird nicht gefragt', (wert, text) => {
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '')
    fireEvent.change(feld(d), { target: { value: wert } })
    hinzufuegen(d)
    expect(d.getByRole('alert')).toHaveTextContent(text)
    expect(feld(d)).toHaveAttribute('aria-invalid', 'true')
    expect(supabase.rpc).not.toHaveBeenCalled()
    expect(onAngelegt).not.toHaveBeenCalled()
  })

  it('lehnt die Datenbank den Tag ab (ihre Uhr gilt), steht ihr Satz am Feld und der Dialog bleibt offen', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Der Tag des Anschreibens liegt in der Zukunft' },
    } as never)
    const { d, onAngelegt } = zeigen()
    ausfuellen(d, '')
    hinzufuegen(d)
    expect(await d.findByRole('alert')).toHaveTextContent('Der Tag des Anschreibens liegt in der Zukunft')
    expect(feld(d)).toHaveAttribute('aria-invalid', 'true')
    expect(feld(d)).toHaveValue('2026-12-03')
    expect(onAngelegt).not.toHaveBeenCalled()
  })

  it('der Dialog scrollt in sich, wenn er auf einem kleinen Telefon höher ist als der Bildschirm', () => {
    zeigen()
    expect(screen.getByRole('dialog', { name: 'Lead hinzufügen' })).toHaveClass(
      'max-h-[calc(100dvh-32px)]',
      'overflow-y-auto',
    )
  })
})
