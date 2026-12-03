// Formular-Logik des Lead-Blatts (blatt.ts): Prüfung und Patch rund um den LinkedIn-Link (26.11.2026 – ein Profil-Link mit
// Anhang wurde abgelehnt, die Prüfung lief erst auf dem Server), den Leitfaden und – seit 01.12.2026 – das Follow-up.
// 03.12.2026: dazu „Angeschrieben am“ (nie leer, nie in der Zukunft) und das Follow-up, das die Liste „Wiedervorlage“ mitbringt.
// Nur erfundene Namen.
import { describe, expect, it } from 'vitest'
import {
  blattPatch,
  blattWerte,
  followupMoeglich,
  followupNachSpeichern,
  KEIN_PROFIL_LINK,
  pruefeBlatt,
  type BlattWerte,
} from './blatt'

const SAUBER = 'https://www.linkedin.com/in/max-muster-demo'

function werte(patch: Partial<BlattWerte> = {}): BlattWerte {
  return {
    first_name: 'Max',
    last_name: 'Muster',
    salutation: 'herr',
    company_name: '',
    linkedin_url: '',
    owner_id: 'mitglied-a',
    board_liste: 'angeschrieben',
    board_leitfaden_id: null,
    board_followup_am: null,
    board_angeschrieben_am: '2026-11-25',
    notes: '',
    ...patch,
  }
}

describe('pruefeBlatt: LinkedIn-Link', () => {
  it.each([
    'https://www.linkedin.com/in/max-muster-demo',
    'https://www.linkedin.com/in/max-muster-demo/overlay/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/detail/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/recent-activity/all/',
    'linkedin.com/mwlite/in/max-muster-demo',
    'de.linkedin.com/in/max-muster-demo?trk=x',
  ])('%j ist ein Profil-Link', (link) => {
    expect(pruefeBlatt(werte(), werte({ linkedin_url: link }))).toEqual({})
  })

  it.each([
    'https://www.linkedin.com/company/muster-solar-demo',
    'https://www.linkedin.com/sales/lead/ACwAAABCDEF,NAME_SEARCH,abc',
    'https://www.linkedin.com/feed/',
    'https://www.linkedin.com/in/',
    'https://notlinkedin.com/in/x',
    'https://linkedin.com.evil.de/in/x',
  ])('%j ist keiner: Fehler am Link-Feld', (link) => {
    expect(pruefeBlatt(werte(), werte({ linkedin_url: link }))).toEqual({ link: KEIN_PROFIL_LINK })
  })

  it('der Link ist freiwillig: leer und nur Leerzeichen sind erlaubt', () => {
    expect(pruefeBlatt(werte(), werte({ linkedin_url: '' }))).toEqual({})
    expect(pruefeBlatt(werte({ linkedin_url: SAUBER }), werte({ linkedin_url: '   ' }))).toEqual({})
  })

  it('ein unveränderter alter Firmen-Link bleibt erlaubt', () => {
    const alt = werte({ linkedin_url: 'https://www.linkedin.com/company/muster-solar-demo' })
    expect(pruefeBlatt(alt, { ...alt, notes: 'Ruft Dienstag zurück' })).toEqual({})
  })

  it('ohne Namen und ohne Link fehlt der Name', () => {
    expect(pruefeBlatt(werte(), werte({ first_name: ' ', last_name: '' }))).toEqual({
      name: 'Bitte einen Namen eingeben',
    })
  })
})

describe('blattPatch: LinkedIn-Link', () => {
  it.each([
    'https://www.linkedin.com/in/max-muster-demo/overlay/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/detail/contact-info/',
    'https://www.linkedin.com/in/max-muster-demo/recent-activity/all/',
    'https://www.linkedin.com/mwlite/in/max-muster-demo',
    '  de.linkedin.com/in/max-muster-demo/?trk=x#top  ',
    'https://www.linkedin.com/in/max-muster-demo',
  ])('%j wird als sauberer Profil-Link gespeichert', (link) => {
    expect(blattPatch(werte(), werte({ linkedin_url: link }))).toEqual({ linkedin_url: SAUBER })
  })

  it('geleerter Link wird null; unveränderter Link steht nicht im Patch', () => {
    expect(blattPatch(werte({ linkedin_url: SAUBER }), werte({ linkedin_url: ' ' }))).toEqual({ linkedin_url: null })
    const alt = werte({ linkedin_url: 'https://www.linkedin.com/in/max-muster-demo/' })
    expect(blattPatch(alt, { ...alt, notes: 'Notiz' })).toEqual({ notes: 'Notiz' })
  })

  it('eine Eingabe, die kein Profil-Link ist, zählt weiter als ungespeicherte Änderung', () => {
    const firma = 'https://www.linkedin.com/company/muster-solar-demo'
    expect(blattPatch(werte(), werte({ linkedin_url: firma }))).toEqual({ linkedin_url: firma })
  })
})

describe('blattPatch: Leitfaden', () => {
  it('gewählt, gewechselt und geleert steht im Patch; unverändert nicht', () => {
    expect(blattPatch(werte(), werte({ board_leitfaden_id: 'lf-a' }))).toEqual({ board_leitfaden_id: 'lf-a' })
    expect(blattPatch(werte({ board_leitfaden_id: 'lf-a' }), werte({ board_leitfaden_id: 'lf-b' }))).toEqual({
      board_leitfaden_id: 'lf-b',
    })
    expect(blattPatch(werte({ board_leitfaden_id: 'lf-a' }), werte())).toEqual({ board_leitfaden_id: null })
    expect(blattPatch(werte({ board_leitfaden_id: 'lf-a' }), werte({ board_leitfaden_id: 'lf-a' }))).toEqual({})
  })
})

// 01.12.2026 (Mike: „die Möglichkeit geben, Follow-ups zu bearbeiten“): gespeichert wie die anderen Felder – nur wenn geändert
describe('blattPatch: Follow-up', () => {
  it('eingetragen, verschoben und geleert steht im Patch (als Kalendertag); unverändert nicht', () => {
    expect(blattPatch(werte(), werte({ board_followup_am: '2026-12-04' }))).toEqual({ board_followup_am: '2026-12-04' })
    expect(blattPatch(werte({ board_followup_am: '2026-12-04' }), werte({ board_followup_am: '2026-12-15' }))).toEqual({
      board_followup_am: '2026-12-15',
    })
    expect(blattPatch(werte({ board_followup_am: '2026-12-04' }), werte())).toEqual({ board_followup_am: null })
    expect(blattPatch(werte({ board_followup_am: '2026-12-04' }), werte({ board_followup_am: '2026-12-04' }))).toEqual(
      {},
    )
  })

  it('zusammen mit anderen Feldern: jedes geänderte Feld für sich', () => {
    expect(
      blattPatch(
        werte({ board_followup_am: '2026-12-04' }),
        werte({ board_followup_am: '2026-12-08', board_liste: 'gespraech', notes: 'Ruft Dienstag zurück' }),
      ),
    ).toEqual({ board_followup_am: '2026-12-08', board_liste: 'gespraech', notes: 'Ruft Dienstag zurück' })
  })

  it('ohne Liste gibt es kein Follow-up: es steht nie im Patch (der Server würde es ohnehin leeren)', () => {
    const ohne = werte({ board_liste: null })
    expect(followupMoeglich(ohne, ohne)).toBe(false)
    expect(blattPatch(ohne, { ...ohne, board_followup_am: '2026-12-04' })).toEqual({})
    // kommt der Lead mit diesem Speichern aufs Board, geht das Follow-up mit
    expect(blattPatch(ohne, { ...ohne, board_liste: 'angeschrieben', board_followup_am: '2026-12-04' })).toEqual({
      board_liste: 'angeschrieben',
      board_followup_am: '2026-12-04',
    })
  })

  it('wandert die Karte mit diesem Speichern nach „Verloren“, geht kein Follow-up mit – liegt sie schon dort, schon', () => {
    const mit = werte({ board_followup_am: '2026-12-04' })
    expect(followupMoeglich(mit, { ...mit, board_liste: 'verloren' })).toBe(false)
    expect(blattPatch(mit, { ...mit, board_liste: 'verloren', board_followup_am: '2026-12-15' })).toEqual({
      board_liste: 'verloren',
    })
    const verloren = werte({ board_liste: 'verloren' })
    expect(followupMoeglich(verloren, verloren)).toBe(true)
    expect(blattPatch(verloren, { ...verloren, board_followup_am: '2026-12-15' })).toEqual({
      board_followup_am: '2026-12-15',
    })
  })

  it('Startwert aus dem Lead: der Tag, sonst kein Follow-up – auch bei Leads, die das Feld noch nicht tragen', () => {
    const lead = {
      first_name: 'Max',
      last_name: 'Muster',
      salutation: 'herr' as const,
      company_name: null,
      linkedin_url: null,
      owner_id: 'mitglied-a',
      board_liste: 'angeschrieben',
      board_leitfaden_id: null,
      notes: null,
    }
    expect(blattWerte({ ...lead, board_followup_am: '2026-12-04' }).board_followup_am).toBe('2026-12-04')
    expect(blattWerte({ ...lead, board_followup_am: null }).board_followup_am).toBeNull()
    expect(blattWerte(lead as Parameters<typeof blattWerte>[0]).board_followup_am).toBeNull()
  })
})

// 03.12.2026 (Mike: „dass man eintragen kann, wann die Leads angeschrieben wurden … volle Kontrolle … was in den KPIs steht“;
// Vincent: „auch nachträglich änderbar“)
describe('„Angeschrieben am“', () => {
  /** Donnerstag, 3. Dezember 2026. */
  const HEUTE = '2026-12-03'

  it('Startwert aus dem Lead: der Tag – ohne Karte auf dem Board keiner', () => {
    const lead = {
      first_name: 'Max',
      last_name: 'Muster',
      salutation: 'herr' as const,
      company_name: null,
      linkedin_url: null,
      owner_id: 'mitglied-a',
      board_liste: 'angeschrieben',
      board_leitfaden_id: null,
      board_followup_am: null,
      notes: null,
    }
    expect(blattWerte({ ...lead, board_angeschrieben_am: '2026-11-25' }).board_angeschrieben_am).toBe('2026-11-25')
    expect(blattWerte({ ...lead, board_liste: null, board_angeschrieben_am: null }).board_angeschrieben_am).toBeNull()
    expect(blattWerte(lead as Parameters<typeof blattWerte>[0]).board_angeschrieben_am).toBeNull()
  })

  it('geändert steht nur dieses Feld im Patch; unverändert nicht', () => {
    expect(blattPatch(werte(), werte({ board_angeschrieben_am: '2026-11-20' }))).toEqual({
      board_angeschrieben_am: '2026-11-20',
    })
    expect(blattPatch(werte(), werte({ board_angeschrieben_am: '2026-11-25' }))).toEqual({})
    expect(blattPatch(werte(), werte({ notes: 'Notiz' }))).toEqual({ notes: 'Notiz' })
  })

  it('zusammen mit anderen Feldern: jedes geänderte Feld für sich – auch auf dem Weg nach „Verloren“', () => {
    expect(
      blattPatch(werte(), werte({ board_angeschrieben_am: '2026-11-20', board_followup_am: '2026-12-08', notes: 'x' })),
    ).toEqual({ board_angeschrieben_am: '2026-11-20', board_followup_am: '2026-12-08', notes: 'x' })
    expect(blattPatch(werte(), werte({ board_angeschrieben_am: '2026-11-20', board_liste: 'verloren' }))).toEqual({
      board_angeschrieben_am: '2026-11-20',
      board_liste: 'verloren',
    })
  })

  it('ohne Liste gibt es das Feld nicht: es steht nie im Patch; kommt der Lead aufs Board, geht ein gewählter Tag mit', () => {
    const ohne = werte({ board_liste: null, board_angeschrieben_am: null })
    expect(blattPatch(ohne, { ...ohne, board_angeschrieben_am: '2026-11-20' })).toEqual({})
    // ohne eigene Wahl setzt der Server heute – der Patch nennt nur die Liste
    expect(blattPatch(ohne, { ...ohne, board_liste: 'angeschrieben' })).toEqual({ board_liste: 'angeschrieben' })
    expect(blattPatch(ohne, { ...ohne, board_liste: 'angeschrieben', board_angeschrieben_am: '2026-11-20' })).toEqual({
      board_liste: 'angeschrieben',
      board_angeschrieben_am: '2026-11-20',
    })
  })

  it('leer ist nicht erlaubt: Fehler am Feld – als ungespeicherte Änderung zählt es trotzdem', () => {
    const leer = werte({ board_angeschrieben_am: null })
    expect(pruefeBlatt(werte(), leer, HEUTE)).toEqual({ angeschrieben: 'Bitte ein Datum wählen' })
    expect(pruefeBlatt(werte(), leer)).toEqual({ angeschrieben: 'Bitte ein Datum wählen' })
    expect(blattPatch(werte(), leer)).toEqual({ board_angeschrieben_am: null })
  })

  it('ein Tag in der Zukunft wird abgelehnt (Wortlaut der Datenbank); heute und früher gehen', () => {
    expect(pruefeBlatt(werte(), werte({ board_angeschrieben_am: '2026-12-04' }), HEUTE)).toEqual({
      angeschrieben: 'Der Tag des Anschreibens liegt in der Zukunft',
    })
    expect(pruefeBlatt(werte(), werte({ board_angeschrieben_am: '2027-01-01' }), HEUTE).angeschrieben).toMatch(
      /Zukunft/,
    )
    expect(pruefeBlatt(werte(), werte({ board_angeschrieben_am: '2026-12-03' }), HEUTE)).toEqual({})
    expect(pruefeBlatt(werte(), werte({ board_angeschrieben_am: '2026-10-01' }), HEUTE)).toEqual({})
  })

  it('nur ein geändertes Feld wird geprüft: eine alte Karte ohne Tag lässt sich weiter speichern', () => {
    const ohneTag = werte({ board_angeschrieben_am: null })
    expect(pruefeBlatt(ohneTag, { ...ohneTag, notes: 'Notiz' }, HEUTE)).toEqual({})
    // ohne Liste gibt es das Feld nicht – nichts zu prüfen
    const ohneListe = werte({ board_liste: null, board_angeschrieben_am: null })
    expect(pruefeBlatt(ohneListe, { ...ohneListe, notes: 'Notiz' }, HEUTE)).toEqual({})
  })
})

// 03.12.2026: Wer eine Karte nach „Wiedervorlage“ legt, bekommt vom Server ein Follow-up in drei Monaten – das Blatt zeigt es schon
describe('Follow-up nach dem Speichern (Liste „Wiedervorlage“)', () => {
  /** Donnerstag, 3. Dezember 2026 – in drei Monaten ist Mittwoch, der 3. März 2027. */
  const HEUTE = '2026-12-03'
  const nach = (basis: BlattWerte, patch: Partial<BlattWerte>) =>
    followupNachSpeichern(basis, { ...basis, ...patch }, HEUTE)

  it('in jeder anderen Liste: das Follow-up, das im Blatt steht', () => {
    expect(nach(werte(), {})).toBeNull()
    expect(nach(werte({ board_followup_am: '2026-12-08' }), {})).toBe('2026-12-08')
    expect(nach(werte(), { board_liste: 'gespraech', board_followup_am: '2026-12-10' })).toBe('2026-12-10')
  })

  it('wandert die Karte nach „Wiedervorlage“: der Tag in drei Monaten – ohne Follow-up und mit einem früheren', () => {
    expect(nach(werte(), { board_liste: 'wiedervorlage' })).toBe('2027-03-03')
    expect(nach(werte({ board_followup_am: '2026-12-08' }), { board_liste: 'wiedervorlage' })).toBe('2027-03-03')
    // alter Lead ohne Liste kommt direkt in die Wiedervorlage
    expect(nach(werte({ board_liste: null }), { board_liste: 'wiedervorlage' })).toBe('2027-03-03')
  })

  it('steht schon ein späterer Tag da, bleibt er', () => {
    expect(nach(werte({ board_followup_am: '2027-06-01' }), { board_liste: 'wiedervorlage' })).toBe('2027-06-01')
    expect(nach(werte({ board_followup_am: '2027-03-03' }), { board_liste: 'wiedervorlage' })).toBe('2027-03-03')
  })

  it('wer im Blatt selbst einen Tag wählt, bekommt genau den – er steht dann auch im Patch', () => {
    const basis = werte({ board_followup_am: '2026-12-08' })
    expect(nach(basis, { board_liste: 'wiedervorlage', board_followup_am: '2027-01-15' })).toBe('2027-01-15')
    expect(blattPatch(basis, { ...basis, board_liste: 'wiedervorlage', board_followup_am: '2027-01-15' })).toEqual({
      board_liste: 'wiedervorlage',
      board_followup_am: '2027-01-15',
    })
    // ohne eigene Wahl nennt der Patch nur die Liste – den Tag setzt der Server
    expect(blattPatch(basis, { ...basis, board_liste: 'wiedervorlage' })).toEqual({ board_liste: 'wiedervorlage' })
  })

  it('liegt die Karte schon in „Wiedervorlage“, gilt, was im Blatt steht – auch „keins“ und ein früher Tag', () => {
    const dort = werte({ board_liste: 'wiedervorlage', board_followup_am: '2027-02-01' })
    expect(nach(dort, {})).toBe('2027-02-01')
    expect(nach(dort, { board_followup_am: null })).toBeNull()
    expect(nach(dort, { board_followup_am: '2026-12-10' })).toBe('2026-12-10')
    expect(followupMoeglich(dort, dort)).toBe(true)
    expect(blattPatch(dort, { ...dort, board_followup_am: '2027-04-15' })).toEqual({ board_followup_am: '2027-04-15' })
  })
})
