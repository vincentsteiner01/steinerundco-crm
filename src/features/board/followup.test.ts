// Follow-up an der Karte (followup.ts, 01.12.2026): der Satz auf der Karte je Abstand, die Fälligkeit, die drei schnellen Tage
// (Kalendertage ab heute; Wochenende und Feiertag rollen auf den nächsten Werktag) und das Merken der letzten Wahl.
// 03.12.2026: dazu „In 3 Monaten“ – der Tag der Liste „Wiedervorlage“, wie der Server ihn rechnet.
// „Heute“ wird jedem Aufruf mitgegeben – die Uhr spielt hier keine Rolle.
import { beforeEach, describe, expect, it } from 'vitest'
import {
  FOLLOWUP_FLAECHEN,
  FOLLOWUP_SCHNELL,
  followupAusWahl,
  followupStand,
  followupTag,
  followupText,
  istFaellig,
  letztesFollowup,
  merkeFollowup,
  schnellwahlVon,
  wiedervorlageTag,
} from './followup'

/** Dienstag, 1. Dezember 2026. */
const HEUTE = '2026-12-01'

describe('followupText: der Satz auf der Karte', () => {
  it.each([
    [null, 'Follow-up eintragen'],
    [undefined, 'Follow-up eintragen'],
    ['', 'Follow-up eintragen'],
    ['2026-11-30', 'Follow-up überfällig seit gestern'],
    ['2026-11-29', 'Follow-up überfällig seit 2 Tagen'],
    ['2026-11-28', 'Follow-up überfällig seit 3 Tagen'],
    ['2026-10-01', 'Follow-up überfällig seit 61 Tagen'],
    ['2026-12-01', 'Follow-up heute fällig'],
    ['2026-12-02', 'Follow-up morgen fällig'],
    ['2026-12-03', 'Follow-up fällig in 2 Tagen'],
    ['2026-12-04', 'Follow-up fällig in 3 Tagen'],
    ['2026-12-07', 'Follow-up fällig in 6 Tagen'],
    ['2026-12-08', 'Follow-up fällig in 1 Woche'],
    ['2026-12-09', 'Follow-up fällig in 8 Tagen'],
    ['2026-12-14', 'Follow-up fällig in 13 Tagen'],
    ['2026-12-15', 'Follow-up fällig in 2 Wochen'],
    ['2026-12-16', 'Follow-up am 16.12.'],
    ['2027-01-12', 'Follow-up am 12.01.'],
    // ab einem Jahr Abstand mit Jahr – „am 01.12.“ läse sich sonst wie heute
    ['2027-11-30', 'Follow-up am 30.11.'],
    ['2027-12-01', 'Follow-up am 01.12.2027'],
  ])('%s → %s', (am, text) => {
    expect(followupText(am, HEUTE)).toBe(text)
  })

  it('zählt Kalendertage über Monats-, Jahres- und Zeitumstellungsgrenzen', () => {
    expect(followupText('2027-01-01', '2026-12-31')).toBe('Follow-up morgen fällig')
    expect(followupText('2026-12-31', '2027-01-01')).toBe('Follow-up überfällig seit gestern')
    // 25.10.2026: die Nacht der Zeitumstellung hat 25 Stunden
    expect(followupText('2026-10-26', '2026-10-24')).toBe('Follow-up fällig in 2 Tagen')
    expect(followupText('2027-03-29', '2027-03-27')).toBe('Follow-up fällig in 2 Tagen')
  })
})

describe('Fälligkeit', () => {
  it('Stand: keins · überfällig · heute · offen', () => {
    expect(followupStand(null, HEUTE)).toBe('keins')
    expect(followupStand('kein Datum', HEUTE)).toBe('keins')
    expect(followupStand('2026-11-30', HEUTE)).toBe('ueberfaellig')
    expect(followupStand('2026-12-01', HEUTE)).toBe('heute')
    expect(followupStand('2026-12-02', HEUTE)).toBe('offen')
  })

  it('fällig ist, was heute oder früher dran ist – nichts ohne Follow-up, nichts von morgen', () => {
    expect(istFaellig('2026-12-01', HEUTE)).toBe(true)
    expect(istFaellig('2026-11-30', HEUTE)).toBe(true)
    expect(istFaellig('2025-01-01', HEUTE)).toBe(true)
    expect(istFaellig('2026-12-02', HEUTE)).toBe(false)
    expect(istFaellig(null, HEUTE)).toBe(false)
    expect(istFaellig(undefined, HEUTE)).toBe(false)
  })

  it('über Mitternacht: was gestern „morgen fällig“ war, ist heute fällig', () => {
    expect(followupText('2026-12-02', HEUTE)).toBe('Follow-up morgen fällig')
    expect(istFaellig('2026-12-02', HEUTE)).toBe(false)
    expect(followupText('2026-12-02', '2026-12-02')).toBe('Follow-up heute fällig')
    expect(istFaellig('2026-12-02', '2026-12-02')).toBe(true)
  })
})

describe('die drei schnellen Tage', () => {
  it('heißen „In 3 Tagen“, „In 1 Woche“, „In 2 Wochen“', () => {
    expect(FOLLOWUP_SCHNELL.map((s) => `${s.key}: ${s.label}`)).toEqual([
      '3: In 3 Tagen',
      '7: In 1 Woche',
      '14: In 2 Wochen',
    ])
  })

  it('Kalendertage ab heute, wenn der Tag ein Werktag ist', () => {
    // Dienstag → Freitag, Dienstag, Dienstag
    expect(followupTag(HEUTE, 3)).toBe('2026-12-04')
    expect(followupTag(HEUTE, 7)).toBe('2026-12-08')
    expect(followupTag(HEUTE, 14)).toBe('2026-12-15')
  })

  it('fällt der Tag auf Samstag oder Sonntag, gilt der Montag danach', () => {
    // Mittwoch + 3 = Samstag, Donnerstag + 3 = Sonntag
    expect(followupTag('2026-12-02', 3)).toBe('2026-12-07')
    expect(followupTag('2026-12-03', 3)).toBe('2026-12-07')
    // Samstag + 7 und + 14 bleiben Samstage
    expect(followupTag('2026-12-05', 7)).toBe('2026-12-14')
    expect(followupTag('2026-12-05', 14)).toBe('2026-12-21')
  })

  it('fällt der Tag auf einen Feiertag, gilt der nächste Werktag', () => {
    // Dienstag 22.12. + 3 = 1. Weihnachtstag (Freitag) → 2. Weihnachtstag, Sonntag → Montag 28.12.
    expect(followupTag('2026-12-22', 3)).toBe('2026-12-28')
    // Freitag 25.12. + 7 = Neujahr (Freitag) → Montag 04.01.
    expect(followupTag('2026-12-25', 7)).toBe('2027-01-04')
    // Karfreitag 26.03.2027 und Ostermontag 29.03.2027: Dienstag + 3 → Dienstag 30.03.
    expect(followupTag('2027-03-23', 3)).toBe('2027-03-30')
  })

  it('Auswahl → Tag: „Keins“ ergibt kein Follow-up', () => {
    expect(followupAusWahl('keins', HEUTE)).toBeNull()
    expect(followupAusWahl('3', HEUTE)).toBe('2026-12-04')
    expect(followupAusWahl('7', HEUTE)).toBe('2026-12-08')
    expect(followupAusWahl('14', HEUTE)).toBe('2026-12-15')
  })

  it('Tag → Auswahl: nur, wenn eine schnelle Fläche genau diesen Tag ergibt', () => {
    expect(schnellwahlVon('2026-12-04', HEUTE)).toBe('3')
    expect(schnellwahlVon('2026-12-08', HEUTE)).toBe('7')
    expect(schnellwahlVon('2026-12-15', HEUTE)).toBe('14')
    expect(schnellwahlVon('2026-12-05', HEUTE)).toBeNull()
    expect(schnellwahlVon(null, HEUTE)).toBeNull()
    // gerollt: Mittwoch + 3 Tage ist der Montag
    expect(schnellwahlVon('2026-12-07', '2026-12-02')).toBe('3')
  })
})

// 03.12.2026 (Vincent: „3 Monate als Standard reichen; man sollte es aber auch flexibel selbst datumsgenau entscheiden können“)
describe('„In 3 Monaten“ – der Tag der Wiedervorlage', () => {
  it('auf der Karte und im Lead-Blatt steht die Fläche nach „In 2 Wochen“; bei „Lead hinzufügen“ gibt es sie nicht', () => {
    expect(FOLLOWUP_FLAECHEN.map((f) => `${f.key}: ${f.label}`)).toEqual([
      '3: In 3 Tagen',
      '7: In 1 Woche',
      '14: In 2 Wochen',
      '3m: In 3 Monaten',
    ])
    expect(FOLLOWUP_SCHNELL.map((s) => s.label)).not.toContain('In 3 Monaten')
    // jede Fläche rechnet ihren Tag ab heute
    expect(FOLLOWUP_FLAECHEN.map((f) => f.tag(HEUTE))).toEqual(['2026-12-04', '2026-12-08', '2026-12-15', '2027-03-01'])
  })

  it('heute in drei Monaten, derselbe Tag im Monat', () => {
    // Dienstag 01.12.2026 → Montag 01.03.2027
    expect(wiedervorlageTag(HEUTE)).toBe('2027-03-01')
    // Donnerstag 03.12.2026 → Mittwoch 03.03.2027
    expect(wiedervorlageTag('2026-12-03')).toBe('2027-03-03')
    expect(wiedervorlageTag('2027-01-15')).toBe('2027-04-15')
  })

  it('gibt es den Tag im Zielmonat nicht, gilt der Monatsletzte (wie date + interval in Postgres)', () => {
    // 30.11. + 3 Monate = 28.02.2027 (Sonntag) → Montag 01.03.
    expect(wiedervorlageTag('2026-11-30')).toBe('2027-03-01')
    // 31.01. + 3 Monate = 30.04.2027 (Freitag)
    expect(wiedervorlageTag('2027-01-31')).toBe('2027-04-30')
    // Schaltjahr: 30.11.2027 + 3 Monate = 29.02.2028 (Dienstag)
    expect(wiedervorlageTag('2027-11-30')).toBe('2028-02-29')
  })

  it('fällt der Tag auf Wochenende oder Feiertag, gilt der nächste Werktag', () => {
    // 05.12.2026 + 3 Monate = Freitag 05.03.2027 bleibt; 06.12. → Samstag 06.03. → Montag 08.03.
    expect(wiedervorlageTag('2026-12-05')).toBe('2027-03-05')
    expect(wiedervorlageTag('2026-12-06')).toBe('2027-03-08')
    // 26.12.2026 + 3 Monate = Karfreitag 26.03.2027 → Samstag, Sonntag, Ostermontag → Dienstag 30.03.
    expect(wiedervorlageTag('2026-12-26')).toBe('2027-03-30')
    // 01.10.2026 + 3 Monate = Neujahr 2027 (Freitag) → Montag 04.01.
    expect(wiedervorlageTag('2026-10-01')).toBe('2027-01-04')
  })

  it('Auswahl → Tag und Tag → Auswahl', () => {
    expect(followupAusWahl('3m', HEUTE)).toBe('2027-03-01')
    expect(schnellwahlVon('2027-03-01', HEUTE)).toBe('3m')
    // einen Tag später ist derselbe Tag nicht mehr „in 3 Monaten“
    expect(schnellwahlVon('2027-03-01', '2026-12-02')).toBeNull()
    expect(schnellwahlVon('2027-03-02', '2026-12-02')).toBe('3m')
  })
})

describe('letzte Wahl bei „Lead hinzufügen“', () => {
  beforeEach(() => window.localStorage.clear())

  it('ohne Merken ist „Keins“ vorgewählt', () => {
    expect(letztesFollowup()).toBe('keins')
  })

  it('merkt die Wahl auf diesem Gerät; „Keins“ löscht sie wieder', () => {
    merkeFollowup('7')
    expect(window.localStorage.getItem('crm:board:followup')).toBe('7')
    expect(letztesFollowup()).toBe('7')
    merkeFollowup('keins')
    expect(window.localStorage.getItem('crm:board:followup')).toBeNull()
    expect(letztesFollowup()).toBe('keins')
  })

  it('ein unbekannter gemerkter Wert zählt als „Keins“ – auch „In 3 Monaten“, das es beim Anlegen nicht gibt', () => {
    window.localStorage.setItem('crm:board:followup', '30')
    expect(letztesFollowup()).toBe('keins')
    window.localStorage.setItem('crm:board:followup', '3m')
    expect(letztesFollowup()).toBe('keins')
  })
})
