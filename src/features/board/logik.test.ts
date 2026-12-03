// Board (25.11.2026): die Listen, Suche/Filter, Aufteilung, Ziehen, Lead-Blatt-Patch, Anrede aus dem Vornamen.
// 01.12.2026: Die Knöpfe je Liste sind entfallen (Karten werden gezogen oder im Lead-Blatt verschoben); neu ist das Follow-up im
// Lead-Blatt-Patch. Den Satz auf der Karte und die Fälligkeit prüft followup.test.ts. Nur erfundene Namen.
// 03.12.2026: fünfte Liste „Wiedervorlage“ und die Reihenfolge nach Fälligkeit des Follow-ups (`nachFaelligkeit`).
import { describe, expect, it } from 'vitest'
import type { BoardKarte } from '@/data/board'
import { anredeAusVorname } from '@/lib/vornamen'
import { blattPatch, blattWerte, followupMoeglich, pruefeBlatt } from './blatt'
import * as listen from './listen'
import { BOARD_LISTEN, istBoardListe, listenTitel, type BoardListe } from './listen'
import { ALLE, filtereKarten, kartenName, nachFaelligkeit, nachListen, sortiereMitglieder } from './logik'
import { darfZiehen, zielListe } from './ziehen'

const V = 'member-v'
const M = 'member-m'

function karte(id: string, liste: BoardListe, patch: Partial<BoardKarte> = {}): BoardKarte {
  return {
    id,
    salutation: 'neutral',
    first_name: 'Petra',
    last_name: 'Probelauf',
    full_name: 'Petra Probelauf',
    company_name: null,
    linkedin_url: null,
    owner_id: V,
    board_liste: liste,
    board_seit: '2026-11-25T09:00:00+00:00',
    board_followup_am: null,
    ...patch,
  }
}

describe('Listen', () => {
  it('fünf Listen in der Reihenfolge des Auftrags – „Wiedervorlage“ steht vor „Verloren“', () => {
    expect(BOARD_LISTEN.map((l) => l.titel)).toEqual([
      'Angeschrieben',
      'Gespräch vereinbart',
      'Im Geschäft',
      'Wiedervorlage',
      'Verloren',
    ])
    expect(BOARD_LISTEN.map((l) => l.key)).toEqual([
      'angeschrieben',
      'gespraech',
      'im_geschaeft',
      'wiedervorlage',
      'verloren',
    ])
    expect(listenTitel('gespraech')).toBe('Gespräch vereinbart')
    expect(listenTitel('wiedervorlage')).toBe('Wiedervorlage')
    expect(istBoardListe('im_geschaeft')).toBe(true)
    expect(istBoardListe('wiedervorlage')).toBe(true)
    expect(istBoardListe('kunde')).toBe(false)
    expect(istBoardListe(null)).toBe(false)
  })

  // 01.12.2026: „Hat Interesse“, „Kein Interesse“ und „Im Geschäft“ gibt es als Knöpfe nicht mehr – auch nicht als Vorrat
  it('zu den Listen gehören keine Karten-Knöpfe mehr', () => {
    expect(Object.keys(listen).sort()).toEqual(['BOARD_LISTEN', 'istBoardListe', 'listenTitel'])
    expect(JSON.stringify(BOARD_LISTEN)).not.toMatch(/Interesse/)
  })
})

describe('Suche und Personen-Filter', () => {
  const karten = [
    karte('a', 'angeschrieben'),
    karte('b', 'gespraech', {
      first_name: 'Max',
      last_name: 'Müller',
      full_name: 'Max Müller',
      company_name: 'Muster Solar GmbH',
      owner_id: M,
    }),
    karte('c', 'verloren', { first_name: 'Jana', last_name: 'Kurz', full_name: 'Jana Kurz', owner_id: M }),
  ]

  it('ohne Suche und mit „Alle“ bleibt alles stehen', () => {
    expect(filtereKarten(karten, { suche: '  ', person: ALLE }).map((k) => k.id)).toEqual(['a', 'b', 'c'])
  })

  it('Suche trifft Name und Firma, Groß/Klein und Umlautpunkte egal, jedes Wort muss vorkommen', () => {
    expect(filtereKarten(karten, { suche: 'probe', person: ALLE }).map((k) => k.id)).toEqual(['a'])
    expect(filtereKarten(karten, { suche: 'MULLER', person: ALLE }).map((k) => k.id)).toEqual(['b'])
    expect(filtereKarten(karten, { suche: 'solar max', person: ALLE }).map((k) => k.id)).toEqual(['b'])
    expect(filtereKarten(karten, { suche: 'solar jana', person: ALLE })).toEqual([])
  })

  it('Personen-Filter zeigt nur die Karten einer Person, zusammen mit der Suche', () => {
    expect(filtereKarten(karten, { suche: '', person: M }).map((k) => k.id)).toEqual(['b', 'c'])
    expect(filtereKarten(karten, { suche: 'kurz', person: M }).map((k) => k.id)).toEqual(['c'])
    expect(filtereKarten(karten, { suche: 'kurz', person: V })).toEqual([])
  })

  it('Aufteilung auf die Listen behält die gelieferte Reihenfolge', () => {
    const l = nachListen([karte('neu', 'angeschrieben'), karte('alt', 'angeschrieben'), karte('x', 'im_geschaeft')])
    expect(l.angeschrieben.map((k) => k.id)).toEqual(['neu', 'alt'])
    expect(l.gespraech).toEqual([])
    expect(l.im_geschaeft.map((k) => k.id)).toEqual(['x'])
    expect(l.wiedervorlage).toEqual([])
    expect(l.verloren).toEqual([])
    expect(Object.keys(l)).toEqual(['angeschrieben', 'gespraech', 'im_geschaeft', 'wiedervorlage', 'verloren'])
    expect(nachListen([karte('w', 'wiedervorlage')]).wiedervorlage.map((k) => k.id)).toEqual(['w'])
  })

  it('Name auf der Karte: full_name, sonst Vor- und Nachname, sonst „Ohne Namen“', () => {
    expect(kartenName(karte('a', 'angeschrieben'))).toBe('Petra Probelauf')
    expect(kartenName({ full_name: null, first_name: null, last_name: 'Probelauf' })).toBe('Probelauf')
    expect(kartenName({ full_name: null, first_name: null, last_name: null })).toBe('Ohne Namen')
  })

  it('Mitglieder stehen als Vincent · Mike, auch wenn die Datenbank alphabetisch liefert', () => {
    const sortiert = sortiereMitglieder([
      { id: M, display_name: 'Mike' },
      { id: V, display_name: 'Vincent' },
    ])
    expect(sortiert.map((m) => m.display_name)).toEqual(['Vincent', 'Mike'])
    expect(sortiereMitglieder(undefined)).toEqual([])
  })
})

// 03.12.2026 (Mike: „Leads am besten nach Follow-up-Fälligkeit sortieren“; Vincent: in jeder Liste)
describe('Reihenfolge nach Fälligkeit', () => {
  const mit = (id: string, am: string | null, liste: BoardListe = 'angeschrieben') =>
    karte(id, liste, { board_followup_am: am })
  const ids = (karten: BoardKarte[]) => nachFaelligkeit(karten).map((k) => k.id)

  it('zuerst die Karten mit Follow-up, das früheste oben: überfällig, heute, die kommenden – dann die ohne', () => {
    // geliefert wie aus der Daten-Schicht: zuletzt hineingekommen oben, ohne Blick aufs Follow-up
    expect(
      ids([
        mit('ohne-1', null),
        mit('in-2-wochen', '2026-12-15'),
        mit('heute', '2026-12-01'),
        mit('ohne-2', null),
        mit('ueberfaellig', '2026-11-20'),
        mit('morgen', '2026-12-02'),
        mit('in-3-monaten', '2027-03-01'),
        mit('gestern', '2026-11-30'),
      ]),
    ).toEqual(['ueberfaellig', 'gestern', 'heute', 'morgen', 'in-2-wochen', 'in-3-monaten', 'ohne-1', 'ohne-2'])
  })

  it('gleicher Tag: die gelieferte Reihenfolge bleibt', () => {
    expect(
      ids([mit('c', '2026-12-04'), mit('a', '2026-12-04'), mit('b', '2026-12-01'), mit('d', '2026-12-04')]),
    ).toEqual(['b', 'c', 'a', 'd'])
  })

  it('ohne Follow-up: alles bleibt, wie es geliefert wurde (zuletzt hineingekommen oben)', () => {
    expect(ids([mit('neu', null), mit('mittel', null), mit('alt', null)])).toEqual(['neu', 'mittel', 'alt'])
    expect(ids([])).toEqual([])
    expect(ids([mit('einzige', null)])).toEqual(['einzige'])
  })

  it('über den Jahreswechsel: 2026 steht vor 2027', () => {
    expect(ids([mit('januar', '2027-01-04'), mit('dezember', '2026-12-28')])).toEqual(['dezember', 'januar'])
  })

  it('was kein Kalendertag ist, zählt wie kein Follow-up', () => {
    expect(ids([mit('kaputt', 'bald'), mit('leer', ''), mit('tag', '2026-12-08'), mit('ohne', null)])).toEqual([
      'tag',
      'kaputt',
      'leer',
      'ohne',
    ])
  })

  it('verändert die gelieferte Liste nicht', () => {
    const karten = [mit('b', null), mit('a', '2026-12-01')]
    const vorher = [...karten]
    expect(nachFaelligkeit(karten)).not.toBe(karten)
    expect(karten).toEqual(vorher)
  })

  it('gilt in jeder Liste: erst sortieren, dann aufteilen', () => {
    const l = nachListen(
      nachFaelligkeit([
        mit('a-ohne', null, 'angeschrieben'),
        mit('w-spaet', '2027-03-03', 'wiedervorlage'),
        mit('g-ohne', null, 'gespraech'),
        mit('a-heute', '2026-12-01', 'angeschrieben'),
        mit('v-ohne', null, 'verloren'),
        mit('w-frueh', '2027-02-01', 'wiedervorlage'),
        mit('g-morgen', '2026-12-02', 'gespraech'),
        mit('i-ueberfaellig', '2026-11-27', 'im_geschaeft'),
        mit('v-woche', '2026-12-08', 'verloren'),
        mit('i-ohne', null, 'im_geschaeft'),
      ]),
    )
    expect(l.angeschrieben.map((k) => k.id)).toEqual(['a-heute', 'a-ohne'])
    expect(l.gespraech.map((k) => k.id)).toEqual(['g-morgen', 'g-ohne'])
    expect(l.im_geschaeft.map((k) => k.id)).toEqual(['i-ueberfaellig', 'i-ohne'])
    expect(l.wiedervorlage.map((k) => k.id)).toEqual(['w-frueh', 'w-spaet'])
    expect(l.verloren.map((k) => k.id)).toEqual(['v-woche', 'v-ohne'])
  })
})

describe('Ziehen', () => {
  it('Ziel ist nur eine der fünf Listen', () => {
    expect(zielListe({ over: { id: 'verloren' } } as Parameters<typeof zielListe>[0])).toBe('verloren')
    expect(zielListe({ over: { id: 'wiedervorlage' } } as Parameters<typeof zielListe>[0])).toBe('wiedervorlage')
    expect(zielListe({ over: { id: 'irgendwas' } } as Parameters<typeof zielListe>[0])).toBeNull()
    expect(zielListe({ over: null })).toBeNull()
  })

  it('Link und Follow-up-Knopf (data-kein-ziehen) starten kein Ziehen, die übrige Karte schon', () => {
    document.body.innerHTML =
      '<li><div id="flaeche"><a data-kein-ziehen><span id="im-link">x</span></a><button data-kein-ziehen id="knopf"></button></div></li>'
    expect(darfZiehen(document.getElementById('flaeche'))).toBe(true)
    expect(darfZiehen(document.getElementById('im-link'))).toBe(false)
    expect(darfZiehen(document.getElementById('knopf'))).toBe(false)
    expect(darfZiehen(null)).toBe(true)
    document.body.innerHTML = ''
  })

  // Das Follow-up-Popover liegt im Dokument neben der Karte (Portal), seine Ereignisse steigen in React aber bis zu ihr auf
  it('ein Druck außerhalb der Karte zieht sie nicht – auch wenn das Ereignis bei ihr ankommt', () => {
    document.body.innerHTML =
      '<ul><li id="karte"><div id="flaeche"><button data-kein-ziehen id="knopf"></button></div></li></ul><div id="popover"><button id="im-popover"></button></div>'
    const karte = document.getElementById('karte')
    expect(darfZiehen(document.getElementById('flaeche'), karte)).toBe(true)
    expect(darfZiehen(karte, karte)).toBe(true)
    expect(darfZiehen(document.getElementById('knopf'), karte)).toBe(false)
    expect(darfZiehen(document.getElementById('popover'), karte)).toBe(false)
    expect(darfZiehen(document.getElementById('im-popover'), karte)).toBe(false)
    expect(darfZiehen(null, karte)).toBe(false)
    document.body.innerHTML = ''
  })
})

describe('Lead-Blatt: Prüfung und Patch', () => {
  const lead = {
    first_name: 'Petra',
    last_name: 'Probelauf',
    salutation: 'frau' as const,
    company_name: null,
    linkedin_url: 'https://www.linkedin.com/in/petra-probelauf/',
    owner_id: V,
    board_liste: 'angeschrieben',
    board_leitfaden_id: null,
    board_followup_am: null,
    notes: null,
  }
  const basis = blattWerte(lead)

  it('ohne Änderung ist der Patch leer', () => {
    expect(blattPatch(basis, { ...basis })).toEqual({})
    expect(blattPatch(basis, { ...basis, first_name: ' Petra ', notes: '  ' })).toEqual({})
  })

  it('nur geänderte Felder, leere Texte werden null', () => {
    expect(
      blattPatch(basis, {
        ...basis,
        last_name: 'Probelauf-Muster',
        company_name: ' Muster Solar GmbH ',
        linkedin_url: '',
        owner_id: M,
        board_liste: 'gespraech',
        notes: 'Ruft Dienstag zurück',
        salutation: 'neutral',
      }),
    ).toEqual({
      last_name: 'Probelauf-Muster',
      company_name: 'Muster Solar GmbH',
      linkedin_url: null,
      owner_id: M,
      board_liste: 'gespraech',
      notes: 'Ruft Dienstag zurück',
      salutation: 'neutral',
    })
  })

  it('Follow-up: Startwert aus dem Lead; eingetragen, geändert und geleert steht es im Patch, unverändert nicht', () => {
    expect(basis.board_followup_am).toBeNull()
    const mit = blattWerte({ ...lead, board_followup_am: '2026-12-08' })
    expect(mit.board_followup_am).toBe('2026-12-08')
    expect(blattPatch(basis, { ...basis, board_followup_am: '2026-12-04' })).toEqual({
      board_followup_am: '2026-12-04',
    })
    expect(blattPatch(mit, { ...mit, board_followup_am: '2026-12-15' })).toEqual({ board_followup_am: '2026-12-15' })
    expect(blattPatch(mit, { ...mit, board_followup_am: null })).toEqual({ board_followup_am: null })
    expect(blattPatch(mit, { ...mit, notes: 'Notiz' })).toEqual({ notes: 'Notiz' })
  })

  it('Follow-up nur für Karten auf dem Board – und nicht, während die Karte nach „Verloren“ wandert (der Server leert es)', () => {
    const ohneListe = blattWerte({ ...lead, board_liste: null })
    const verloren = blattWerte({ ...lead, board_liste: 'verloren' })
    expect(followupMoeglich(basis, basis)).toBe(true)
    expect(followupMoeglich(basis, { ...basis, board_liste: 'gespraech' })).toBe(true)
    expect(followupMoeglich(ohneListe, ohneListe)).toBe(false)
    // alter Lead kommt mit diesem Speichern aufs Board: das Follow-up geht gleich mit
    expect(followupMoeglich(ohneListe, { ...ohneListe, board_liste: 'angeschrieben' })).toBe(true)
    expect(followupMoeglich(basis, { ...basis, board_liste: 'verloren' })).toBe(false)
    // liegt die Karte schon in „Verloren“, lässt sich dort eines eintragen (doch noch einmal anschreiben)
    expect(followupMoeglich(verloren, verloren)).toBe(true)

    expect(blattPatch(ohneListe, { ...ohneListe, board_followup_am: '2026-12-04' })).toEqual({})
    expect(
      blattPatch(ohneListe, { ...ohneListe, board_liste: 'angeschrieben', board_followup_am: '2026-12-04' }),
    ).toEqual({ board_liste: 'angeschrieben', board_followup_am: '2026-12-04' })
    expect(blattPatch(basis, { ...basis, board_liste: 'verloren', board_followup_am: '2026-12-04' })).toEqual({
      board_liste: 'verloren',
    })
    expect(blattPatch(verloren, { ...verloren, board_followup_am: '2026-12-04' })).toEqual({
      board_followup_am: '2026-12-04',
    })
  })

  it('alter Lead ohne Liste: nichts gewählt; unbekannte Werte zählen nicht als Liste', () => {
    expect(blattWerte({ ...lead, board_liste: null }).board_liste).toBeNull()
    expect(blattWerte({ ...lead, board_liste: 'kunde' }).board_liste).toBeNull()
  })

  it('ohne Namen und Link: Fehler; ein neuer Link muss ein Profil-Link sein, ein alter bleibt unbeanstandet', () => {
    expect(pruefeBlatt(basis, { ...basis, first_name: '', last_name: '', linkedin_url: '' }).name).toBe(
      'Bitte einen Namen eingeben',
    )
    expect(
      pruefeBlatt(basis, { ...basis, linkedin_url: 'https://www.linkedin.com/company/muster-solar' }).link,
    ).toMatch(/kein LinkedIn-Profil-Link/)
    expect(pruefeBlatt(basis, { ...basis, linkedin_url: 'linkedin.com/in/petra-neu' })).toEqual({})
    const firma = blattWerte({ ...lead, linkedin_url: 'https://www.linkedin.com/company/muster-solar' })
    expect(pruefeBlatt(firma, { ...firma, notes: 'x' })).toEqual({})
  })
})

describe('Anrede aus dem Vornamen', () => {
  it('bekannte Vornamen ergeben Herr/Frau, alles andere neutral', () => {
    expect(anredeAusVorname('Petra')).toBe('frau')
    expect(anredeAusVorname(' max ')).toBe('herr')
    expect(anredeAusVorname('Hans-Peter')).toBe('herr')
    expect(anredeAusVorname('Kim')).toBe('neutral')
    expect(anredeAusVorname('')).toBe('neutral')
  })
})
