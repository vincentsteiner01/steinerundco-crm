// Navigation des einfachen CRM (Neustart 25.11.2026): eine Quelle, drei Darstellungen (Sidebar, Icon-Rail, Tab-Leiste) und die
// Aktiv-Logik – jede E-Mail-Seite markiert in Rail und Tab-Leiste denselben einen Punkt. 26.11.2026: KPIs ist zurück, Ziele
// (OKR) ist neu – nach KPIs, am Telefon unter „Mehr“. 01.12.2026: „Feedback geben“ ist zurück – ein Knopf nach „Hilfe“, keine Seite.
import { describe, expect, it } from 'vitest'
import {
  aktiverEintrag,
  aktiverRailPfad,
  aktiverTab,
  gruppeVon,
  istGruppe,
  MEHR_LEISTE,
  NAV,
  NAV_BAUM,
  NAV_FEEDBACK,
  NAV_SEITEN,
  TAB_LEISTE,
} from './nav'

const label = (k: (typeof NAV_BAUM)[number]) => (k === 'trenner' ? '—' : k.label)

describe('drei Darstellungen', () => {
  it('Sidebar: Leads · Leitfäden · E-Mail (vier Unterpunkte, aufgeklappt) · KPIs · Ziele · Trenner · Team · Einstellungen · Hilfe', () => {
    expect(NAV_BAUM.map(label)).toEqual([
      'Leads',
      'Leitfäden',
      'E-Mail',
      'KPIs',
      'Ziele',
      '—',
      'Team',
      'Einstellungen',
      'Hilfe',
    ])
    const email = NAV_BAUM.find((k) => k !== 'trenner' && istGruppe(k))
    if (!email || email === 'trenner' || !istGruppe(email)) throw new Error('Gruppe E-Mail fehlt')
    expect(email.offenStandard).toBe(true)
    expect(email.kinder.map((e) => [e.label, e.pfad])).toEqual([
      ['Kampagnen', '/email/kampagnen'],
      ['Antworten', '/email/antworten'],
      ['Postfächer', '/email/postfaecher'],
      ['Einzelmails', '/email'],
    ])
    expect(NAV_SEITEN.map((e) => e.pfad)).toEqual([
      '/leads',
      '/leitfaeden',
      '/email/kampagnen',
      '/email/antworten',
      '/email/postfaecher',
      '/email',
      '/kpis',
      '/ziele',
      '/team',
      '/einstellungen',
      '/hilfe',
    ])
  })

  it('Icon-Rail: acht Ikonen, E-Mail als eine Ikone zur ersten E-Mail-Seite, KPIs und Ziele vor dem Trenner', () => {
    const punkte = NAV.filter((n) => n !== 'trenner')
    expect(punkte.map((n) => [n.label, n.pfad])).toEqual([
      ['Leads', '/leads'],
      ['Leitfäden', '/leitfaeden'],
      ['E-Mail', '/email/kampagnen'],
      ['KPIs', '/kpis'],
      ['Ziele', '/ziele'],
      ['Team', '/team'],
      ['Einstellungen', '/einstellungen'],
      ['Hilfe', '/hilfe'],
    ])
    for (const n of punkte) expect(n.icon, n.label).toBeTruthy()
    expect(NAV.filter((n) => n === 'trenner')).toHaveLength(1)
    expect(NAV.indexOf('trenner')).toBe(5)
  })

  it('Tab-Leiste: Leads · Leitfäden · E-Mail · KPIs, unter „Mehr“ Ziele · Team · Einstellungen · Hilfe – zusammen dieselben acht Punkte', () => {
    expect(TAB_LEISTE.map((t) => t.label)).toEqual(['Leads', 'Leitfäden', 'E-Mail', 'KPIs'])
    expect(MEHR_LEISTE.map((t) => t.label)).toEqual(['Ziele', 'Team', 'Einstellungen', 'Hilfe'])
    for (const t of [...TAB_LEISTE, ...MEHR_LEISTE]) expect(t.icon, t.label).toBeTruthy()
    expect([...TAB_LEISTE, ...MEHR_LEISTE].map((t) => t.pfad)).toEqual(
      NAV.filter((n) => n !== 'trenner').map((n) => n.pfad),
    )
  })
})

describe('„Feedback geben“', () => {
  it('ist ein Knopf mit Namen und Ikone, kein Menüpunkt: keine der drei Listen führt eine Adresse dafür', () => {
    expect(NAV_FEEDBACK.label).toBe('Feedback geben')
    expect(NAV_FEEDBACK.icon).toBeTruthy()
    expect(NAV_FEEDBACK).not.toHaveProperty('pfad')
    const namen = [...NAV_SEITEN, ...NAV.filter((n) => n !== 'trenner'), ...TAB_LEISTE, ...MEHR_LEISTE].map(
      (e) => e.label,
    )
    expect(namen.filter((n) => /feedback/i.test(n))).toEqual([])
    // die Seite /feedback markiert deshalb keinen Punkt – auch nicht „Mehr“
    expect(aktiverEintrag('/feedback')).toBeNull()
    expect(aktiverRailPfad('/feedback')).toBeNull()
    expect(aktiverTab('/feedback')).toBeNull()
    expect(aktiverTab('/feedback', MEHR_LEISTE)).toBeNull()
  })
})

describe('Aktiv-Logik', () => {
  it('Sidebar: längster passender Pfad – /email/kampagnen/42 ist „Kampagnen“, /email „Einzelmails“', () => {
    expect(aktiverEintrag('/leads')?.label).toBe('Leads')
    expect(aktiverEintrag('/email')?.label).toBe('Einzelmails')
    expect(aktiverEintrag('/email/verfassen')?.label).toBe('Einzelmails')
    expect(aktiverEintrag('/email/kampagnen/42')?.label).toBe('Kampagnen')
    expect(aktiverEintrag('/email/antworten')?.label).toBe('Antworten')
    expect(aktiverEintrag('/einstellungen/profil')?.label).toBe('Einstellungen')
    expect(aktiverEintrag('/hilfe/leads')?.label).toBe('Hilfe')
    expect(aktiverEintrag('/kpis')?.label).toBe('KPIs')
    expect(aktiverEintrag('/ziele')?.label).toBe('Ziele')
    expect(aktiverEintrag('/zielex')).toBeNull()
    expect(aktiverEintrag('/leadsx')).toBeNull()
    expect(aktiverEintrag('/anmelden')).toBeNull()
  })

  it('Gruppe: nur E-Mail-Seiten liegen in der Gruppe E-Mail', () => {
    expect(gruppeVon(aktiverEintrag('/email/postfaecher'))?.gruppe).toBe('email')
    expect(gruppeVon(aktiverEintrag('/email'))?.gruppe).toBe('email')
    expect(gruppeVon(aktiverEintrag('/leads'))).toBeNull()
    expect(gruppeVon(aktiverEintrag('/kpis'))).toBeNull()
    expect(gruppeVon(aktiverEintrag('/ziele'))).toBeNull()
    expect(gruppeVon(null)).toBeNull()
  })

  it('Icon-Rail: jede E-Mail-Seite markiert die eine E-Mail-Ikone', () => {
    for (const p of ['/email', '/email/verfassen', '/email/kampagnen', '/email/kampagnen/42', '/email/antworten'])
      expect(aktiverRailPfad(p), p).toBe('/email/kampagnen')
    expect(aktiverRailPfad('/leads')).toBe('/leads')
    expect(aktiverRailPfad('/kpis')).toBe('/kpis')
    expect(aktiverRailPfad('/ziele')).toBe('/ziele')
    expect(aktiverRailPfad('/einstellungen/sperrliste')).toBe('/einstellungen')
    expect(aktiverRailPfad('/anmelden')).toBeNull()
  })

  it('Tab-Leiste: der E-Mail-Tab ist auf allen /email-Seiten aktiv, „Mehr“ auf Ziele · Team · Einstellungen · Hilfe', () => {
    for (const p of ['/email', '/email/verfassen', '/email/kampagnen/42', '/email/antworten', '/email/postfaecher'])
      expect(aktiverTab(p)?.label, p).toBe('E-Mail')
    expect(aktiverTab('/leads')?.label).toBe('Leads')
    expect(aktiverTab('/leitfaeden')?.label).toBe('Leitfäden')
    expect(aktiverTab('/kpis')?.label).toBe('KPIs')
    expect(aktiverTab('/kpis', MEHR_LEISTE)).toBeNull()
    // Ziele ist kein eigener Reiter der Leiste – es steht unter „Mehr“
    expect(aktiverTab('/ziele')).toBeNull()
    expect(aktiverTab('/ziele', MEHR_LEISTE)?.label).toBe('Ziele')
    expect(aktiverTab('/team')).toBeNull()
    expect(aktiverTab('/team', MEHR_LEISTE)?.label).toBe('Team')
    expect(aktiverTab('/einstellungen/export', MEHR_LEISTE)?.label).toBe('Einstellungen')
    expect(aktiverTab('/leads', MEHR_LEISTE)).toBeNull()
  })
})
