// Hilfe-Seite nach dem Neustart (25.11.2026): Übersicht mit höchstens drei Fragen, neun kurze Themen aus themen.ts (seit
// 26.11.2026 mit KPIs und Ziele), Suche (Enter öffnet den ersten Treffer), unbekanntes oder entferntes Thema → /hilfe. Keine
// Touren, kein Feedback, keine Tastenhinweise.
// 01.12.2026: Thema „Leads“ mit dem Abschnitt „Follow-up“; die Knöpfe „Hat Interesse“/„Kein Interesse“ kommen nicht mehr vor.
// 03.12.2026: fünf Listen (mit „Wiedervorlage“), Reihenfolge nach Fälligkeit, „Angeschrieben am“ – in „Leads“ und „KPIs“.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router'

vi.mock('@/data/supabase', async () => (await import('@/test/supabaseMock')).supabaseMock())

import { TooltipProvider } from '@/components/ui/Tooltip'
import { useAuth } from '@/features/auth/authStore'
import { Component as HilfeSeite } from './HilfeSeite'
import { HAEUFIGE_FRAGEN, THEMEN } from './themen'

function rendern(start: string) {
  const router = createMemoryRouter(
    [
      { path: '/hilfe', element: <HilfeSeite /> },
      { path: '/hilfe/:thema', element: <HilfeSeite /> },
      { path: '*', element: <p>andere Seite</p> },
    ],
    { initialEntries: [start] },
  )
  const { unmount } = render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  )
  return { router, unmount }
}

/** Der Lesetext rechts – die Themenliste links trägt seit dem Wegfall der Nummern dieselben Link-Namen. */
const text = () => within(screen.getByRole('article'))

const themenLinks = () =>
  within(screen.getByRole('navigation', { name: 'Hilfe-Themen' }))
    .getAllByRole('link')
    .map((a) => a.textContent)

beforeEach(() => {
  useAuth.setState({
    status: 'mitglied',
    member: { user_id: 'u1', email: 'vincent@steinerundco.de', display_name: 'Vincent' },
  } as never)
})

describe('Hilfe', () => {
  it('Übersicht: Titel, drei häufige Fragen mit Link zum Thema, Themenliste mit den neun Themen', () => {
    rendern('/hilfe')
    expect(screen.getByRole('heading', { level: 1, name: 'Hilfe' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'So funktioniert das CRM.' })).toBeInTheDocument()
    expect(HAEUFIGE_FRAGEN).toHaveLength(3)
    for (const f of HAEUFIGE_FRAGEN) expect(screen.getByText(f.frage, { selector: 'dt' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Weiterlesen' }).map((a) => a.getAttribute('href'))).toEqual([
      '/hilfe/archiv',
      '/hilfe/leads',
      '/hilfe/email',
    ])
    // am Telefon steht das Themenverzeichnis unter Einleitung und Fragen
    expect(screen.getByRole('complementary', { name: 'Themen' })).toHaveClass('max-md:order-last')
    // ohne Nummern davor
    expect(themenLinks()).toEqual([
      'Erste Schritte',
      'Leads',
      'Leitfäden',
      'E-Mail',
      'E-Mail-Kampagnen',
      'KPIs',
      'Ziele',
      'Team & Einstellungen',
      'Wo ist das alte CRM?',
    ])
    expect(THEMEN).toHaveLength(9)
    const liste = screen.getByRole('navigation', { name: 'Hilfe-Themen' })
    expect(within(liste).getByRole('link', { name: /Wo ist das alte CRM/ })).toHaveAttribute('href', '/hilfe/archiv')
  })

  it('Kopf wie auf den anderen Seiten: nur der Titel – keine Datumszeile, keine Themen-Nummern, kein „02 / 07“', () => {
    const { unmount } = rendern('/hilfe')
    expect(screen.getByRole('heading', { level: 1, name: 'Hilfe' })).toHaveClass('headline', 'min-h-11')
    expect(document.body).not.toHaveTextContent(/KW \d|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag/)
    unmount()
    rendern('/hilfe/leads')
    expect(screen.getByRole('heading', { level: 1, name: 'Hilfe' })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/\d\d \/ \d\d/)
    expect(themenLinks()).toContain('Leads')
  })

  it('keine Touren, kein Feedback, keine Tastenhinweise – auf der Übersicht und in jedem Thema', () => {
    for (const start of ['/hilfe', ...THEMEN.map((t) => `/hilfe/${t.key}`)]) {
      const { unmount } = rendern(start)
      expect(screen.queryByRole('button', { name: /Tour erneut starten|Zeig’s mir/ }), start).toBeNull()
      expect(document.querySelector('a[href="/feedback"]'), start).toBeNull()
      expect(document.querySelector('kbd'), start).toBeNull()
      expect(document.body.textContent, start).not.toMatch(/[⌘⌥⇧↵]|Tastenk|Feedback geben/)
      unmount()
    }
  })

  it('jedes Thema zeigt Titel, Kurztext und nur interne Links', () => {
    for (const t of THEMEN) {
      const { unmount } = rendern(`/hilfe/${t.key}`)
      expect(screen.getByRole('heading', { level: 2, name: t.titel })).toBeInTheDocument()
      const text = screen.getByRole('article')
      for (const a of within(text).getAllByRole('link')) expect(a.getAttribute('href'), t.key).toMatch(/^\/[a-z]/)
      // Auszeichnung ist aufgelöst: keine Sternchen, keine Link-Klammern im Lesetext
      expect(text.textContent, t.key).not.toMatch(/\*\*|\]\(/)
      unmount()
    }
  })

  it('Thema Leads: Listen fett, Schritte zum Hinzufügen, Verschieben, Follow-up, Link aufs Board, Weiter zu den Leitfäden', () => {
    rendern('/hilfe/leads')
    expect(screen.getByRole('heading', { level: 2, name: 'Leads' })).toBeInTheDocument()
    for (const liste of ['Angeschrieben', 'Gespräch vereinbart', 'Im Geschäft', 'Wiedervorlage', 'Verloren'])
      expect(screen.getByText(liste, { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getAllByText(/./, { selector: 'strong' }).map((s) => s.textContent)).toEqual([
      'Angeschrieben',
      'Gespräch vereinbart',
      'Im Geschäft',
      'Wiedervorlage',
      'Verloren',
    ])
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Karte hinzufügen',
      'Karte verschieben',
      'Follow-up',
      'Karte öffnen',
    ])
    expect(screen.getByText(/oben rechts auf „Lead hinzufügen“/)).toBeInTheDocument()
    // beim Hinzufügen: der Tag, an dem geschrieben wurde
    expect(
      screen.getByText('Früher geschrieben? Trag bei „Angeschrieben am“ den Tag ein. Dann „Hinzufügen“.'),
    ).toBeInTheDocument()
    // verschieben: ziehen oder in der Karte – die Knöpfe auf der Karte gibt es nicht mehr
    expect(
      screen.getByText(/Zieh die Karte in eine andere Liste oder wähl die Liste in der Karte\./),
    ).toBeInTheDocument()
    // Wiedervorlage: Follow-up in drei Monaten, änderbar
    expect(
      screen.getByText(
        /Keine Antwort\? In „Wiedervorlage“ bekommt die Karte ein Follow-up in drei Monaten\. Den Tag kannst du ändern\./,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('article')).not.toHaveTextContent(/Hat Interesse|Kein Interesse|grüne Knopf|rote Knopf/)
    // Follow-up: eintragen, „Heute fällig“, „Erledigt“
    expect(
      screen.getByText('Das Follow-up unter dem LinkedIn-Link ist der Tag, an dem du noch einmal schreibst.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/in 3 Tagen, 1 Woche, 2 Wochen, 3 Monaten oder ein Datum/)).toBeInTheDocument()
    // sortiert nach Fälligkeit
    expect(screen.getByText('Jede Liste zeigt oben, wer zuerst dran ist.')).toBeInTheDocument()
    expect(screen.getByText(/„Heute fällig“ zeigt, wer heute dran ist/)).toBeInTheDocument()
    expect(screen.getByText(/Wähl im Follow-up „Erledigt“ oder den nächsten Tag/)).toBeInTheDocument()
    // in der Karte lässt sich alles ändern – auch der Tag des Anschreibens
    expect(screen.getByText(/Dort änderst du alles, auch „Angeschrieben am“\. Dann „Speichern“\./)).toBeInTheDocument()
    expect(text().getByRole('link', { name: 'Leads' })).toHaveAttribute('href', '/leads')
    const weiter = screen.getByRole('navigation', { name: 'Weitere Themen' })
    expect(weiter).toHaveTextContent('Erste Schritte')
    expect(weiter).toHaveTextContent('Leitfäden')
  })

  it('Thema Leitfäden: der Platzhalter [Vorname] bleibt als Text stehen', () => {
    rendern('/hilfe/leitfaeden')
    expect(screen.getByText(/Ein Klick setzt einen Platzhalter wie \[Vorname\] an die Stelle/)).toBeInTheDocument()
    expect(text().getByRole('link', { name: 'Leitfäden' })).toHaveAttribute('href', '/leitfaeden')
  })

  it('Thema KPIs: Link auf den Reiter, zwei Abschnitte, zwischen Kampagnen und Ziele', () => {
    rendern('/hilfe/kpis')
    expect(screen.getByRole('heading', { level: 2, name: 'KPIs' })).toBeInTheDocument()
    expect(text().getByRole('link', { name: 'KPIs' })).toHaveAttribute('href', '/kpis')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Vernetzungen eintragen',
      'Alles andere zählt von selbst',
    ])
    expect(screen.getByText(/Oben steht „Meine Vernetzungen“/)).toBeInTheDocument()
    expect(screen.getByText(/Die kleine Prozentzahl daneben ist der Anteil an der Stufe davor/)).toBeInTheDocument()
    expect(screen.getByText('Zahlen bis 24.11.2026 stammen aus dem alten CRM.')).toBeInTheDocument()
    // gezählt wird, wohin die Karte gelegt wird – nicht mehr der Klick auf einen Knopf
    expect(
      screen.getByText(/Eine Karte in „Gespräch vereinbart“, „Im Geschäft“ oder „Verloren“ zählt dort/),
    ).toBeInTheDocument()
    // „Angeschrieben“ zählt am Tag, der in der Karte steht – und folgt ihm, wenn er geändert wird
    expect(
      screen.getByText('Jede Karte zählt als Angeschrieben – am Tag „Angeschrieben am“. Den änderst du in der Karte.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('article')).not.toHaveTextContent(/Hat Interesse|Kein Interesse/)
    const weiter = screen.getByRole('navigation', { name: 'Weitere Themen' })
    expect(weiter).toHaveTextContent('E-Mail-Kampagnen')
    expect(weiter).toHaveTextContent('Ziele')
    expect(weiter).not.toHaveTextContent('Team & Einstellungen')
  })

  it('Thema Ziele: Link auf den Reiter, drei Abschnitte, zwischen KPIs und Team & Einstellungen', () => {
    rendern('/hilfe/ziele')
    expect(screen.getByRole('heading', { level: 2, name: 'Ziele' })).toBeInTheDocument()
    expect(text().getByRole('link', { name: 'Ziele' })).toHaveAttribute('href', '/ziele')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Key Results',
      'Wie weit ihr seid',
      'Neuer Monat',
    ])
    expect(screen.getByText(/Oben stehen die großen Ziele für Jahr und Quartal/)).toBeInTheDocument()
    expect(screen.getByText(/Der kleine Strich darauf zeigt, wo ihr heute stehen müsstet/)).toBeInTheDocument()
    expect(screen.getByText('Die Ampel sagt: Im Plan, Knapp, Hinten oder Geschafft.')).toBeInTheDocument()
    expect(
      screen.getByText('Hat ein Monat noch keine Ziele, übernimmt ein Knopf Ziele und Key Results aus dem Vormonat.'),
    ).toBeInTheDocument()
    const weiter = screen.getByRole('navigation', { name: 'Weitere Themen' })
    expect(weiter).toHaveTextContent('KPIs')
    expect(weiter).toHaveTextContent('Team & Einstellungen')
  })

  it('Thema Team & Einstellungen verlinkt die fünf Bereiche', () => {
    rendern('/hilfe/team-einstellungen')
    expect(screen.getByRole('link', { name: 'Team' })).toHaveAttribute('href', '/team')
    for (const [name, bereich] of [
      ['Profil', 'profil'],
      ['Passcode', 'passcode'],
      ['Sperrliste', 'sperrliste'],
      ['Feiertage', 'feiertage'],
      ['Export & Backup', 'export'],
    ] as const)
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/einstellungen/${bereich}`)
  })

  it('Thema „Wo ist das alte CRM?“: nichts gelöscht, Stand vom 25.11.2026', () => {
    rendern('/hilfe/archiv')
    expect(screen.getByRole('heading', { level: 2, name: 'Wo ist das alte CRM?' })).toBeInTheDocument()
    expect(screen.getByText('nichts gelöscht', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByText(/Am 25\.11\.2026 wurde das CRM neu und einfach aufgebaut/)).toBeInTheDocument()
    // 26.11.2026: die KPIs sind zurück – der Absatz „Die alten Seiten“ verweist darauf
    expect(text().getByRole('link', { name: 'KPIs' })).toHaveAttribute('href', '/kpis')
    // letztes Thema: nur „Zurück“
    const weiter = screen.getByRole('navigation', { name: 'Weitere Themen' })
    expect(weiter).toHaveTextContent('Team & Einstellungen')
    expect(weiter).not.toHaveTextContent('Weiter')
  })

  it('Thema E-Mail: Erlaubnis und Widerspruch stehen in der Lead-Karte, Verweis auf die Kampagnen', () => {
    rendern('/hilfe/email')
    expect(
      screen.getByText(/„Erlaubnis erfassen“ und „Widerspruch erfassen“ stehen in der Lead-Karte/),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Einzelmails' })).toHaveAttribute('href', '/email')
    expect(text().getByRole('link', { name: 'E-Mail-Kampagnen' })).toHaveAttribute('href', '/hilfe/kampagnen')
  })

  it('Suche filtert über den ganzen Text, Enter öffnet den ersten Treffer, nichts gefunden → Hinweis', () => {
    const { router } = rendern('/hilfe')
    const feld = screen.getByRole('searchbox', { name: 'Hilfe durchsuchen' })
    fireEvent.change(feld, { target: { value: 'postfach verbinden' } })
    expect(themenLinks()).toEqual(['E-Mail', 'E-Mail-Kampagnen'])
    // Zähler ohne Tastenhinweis
    expect(screen.getByText('2 Themen')).toBeInTheDocument()
    fireEvent.change(feld, { target: { value: 'passcode' } })
    expect(themenLinks()).toEqual(['Team & Einstellungen'])
    expect(screen.getByText('1 Thema')).toBeInTheDocument()
    fireEvent.keyDown(feld, { key: 'Enter' })
    expect(router.state.location.pathname).toBe('/hilfe/team-einstellungen')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Hilfe durchsuchen' }), { target: { value: 'xyzzy' } })
    expect(screen.getByText(/Nichts gefunden/)).toBeInTheDocument()
  })

  it('Erste Schritte: der zweite Handgriff ist das Ziehen in die passende Liste', () => {
    rendern('/hilfe/erste-schritte')
    expect(screen.getByText(/Hat die Person geantwortet\? Zieh die Karte in die passende Liste/)).toBeInTheDocument()
    expect(screen.getByRole('article')).not.toHaveTextContent(/Hat Interesse|Kein Interesse/)
  })

  it('unbekanntes oder entferntes Thema → Übersicht', () => {
    for (const alt of ['gibt-es-nicht', 'dein-tag', 'feedback', 'noch-nicht', 'verbindungen', 'kpis-team']) {
      const { router, unmount } = rendern(`/hilfe/${alt}`)
      expect(router.state.location.pathname, alt).toBe('/hilfe')
      unmount()
    }
  })
})
