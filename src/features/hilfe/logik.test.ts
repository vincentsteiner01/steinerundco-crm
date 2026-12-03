// Reine Logik der Hilfe nach dem Neustart (25.11.2026): Themenliste, Suche, Wortlaut-Regeln, Auszeichnung.
// 26.11.2026: Thema „KPIs“ ist zurück (neuer Schlüssel `kpis`; das alte `kpis-team` bleibt entfernt). Thema „Ziele“ ist neu
// (Reiter für OKR, Schlüssel `ziele`).
// 01.12.2026: Die Knöpfe „Hat Interesse“/„Kein Interesse“ sind von den Karten verschwunden – kein Thema nennt sie mehr.
// „Leads“ erklärt stattdessen Ziehen, das Feld „Liste“ im Lead-Blatt und das Follow-up („Heute fällig“, „Erledigt“).
// 03.12.2026: „Leads“ nennt fünf Listen (mit „Wiedervorlage“: Follow-up in drei Monaten, änderbar), die Reihenfolge nach
// Fälligkeit und „Angeschrieben am“; „KPIs“ sagt, dass „Angeschrieben“ nach diesem Tag zählt. Das Thema ist dafür an anderer
// Stelle gestrafft (höchstens 180 Wörter, weiter eine Bildschirmseite): drei Schritte, ein Absatz zum Verschieben, die Felder
// der Karte nicht mehr einzeln aufgezählt, „Suchen“ nur noch als Stichwort.
// Die Links der Themen prüft links.test.ts gegen die Routentabelle.
import { describe, expect, it } from 'vitest'
import { klartext, linkZiele } from './markup'
import {
  bloeckeVon,
  HAEUFIGE_FRAGEN,
  sucheThemen,
  THEMEN,
  themaRohtexte,
  themaText,
  themaVon,
  type Thema,
} from './themen'

/** Neu geschriebene Themen – „E-Mail“ und „E-Mail-Kampagnen“ sind übernommen und dürfen länger sein. */
const NEU = ['erste-schritte', 'leads', 'leitfaeden', 'kpis', 'ziele', 'team-einstellungen', 'archiv']

const woerter = (t: Thema) => klartext(themaRohtexte(t).join(' ')).split(/\s+/).filter(Boolean).length

describe('Themen', () => {
  it('genau die neun Themen des einfachen CRM, in dieser Reihenfolge', () => {
    expect(THEMEN.map((t) => t.key)).toEqual([
      'erste-schritte',
      'leads',
      'leitfaeden',
      'email',
      'kampagnen',
      'kpis',
      'ziele',
      'team-einstellungen',
      'archiv',
    ])
    expect(THEMEN).toHaveLength(9)
    for (const t of THEMEN) {
      expect(t.titel.trim(), t.key).not.toBe('')
      expect(t.kurz.trim(), t.key).not.toBe('')
      expect(bloeckeVon(t, null).length, t.key).toBeGreaterThan(0)
    }
  })

  it('entfernte Themen gibt es nicht mehr', () => {
    for (const alt of [
      'dein-tag',
      'heute',
      'linkedin',
      'verbindungen',
      'recherche',
      'telefon',
      'kpis-team',
      'import',
      'tastenkuerzel',
      'feedback',
      'noch-nicht',
    ])
      expect(themaVon(alt), alt).toBeUndefined()
  })

  it('häufige Fragen: höchstens drei, kurz, jede zeigt auf ein Thema, ohne Auszeichnung', () => {
    expect(HAEUFIGE_FRAGEN.length).toBeGreaterThan(0)
    expect(HAEUFIGE_FRAGEN.length).toBeLessThanOrEqual(3)
    for (const f of HAEUFIGE_FRAGEN) {
      expect(themaVon(f.thema), f.frage).toBeDefined()
      // die Übersicht zeigt die Antwort als reinen Text
      expect(klartext(f.antwort), f.frage).toBe(f.antwort)
      expect(f.antwort.split(/\s+/).length, f.frage).toBeLessThanOrEqual(30)
    }
    expect(HAEUFIGE_FRAGEN.map((f) => f.thema)).toContain('archiv')
  })

  it('neue Themen bleiben kurz – höchstens eine Bildschirmseite', () => {
    // Gemessen bei 1440 × 900: „Leads“ (damals 178 Wörter) endet bei 884 px. Wer hier anstößt, kürzt den Text, nicht die Grenze.
    // 03.12.2026: Mit „Wiedervorlage“, Sortierung und „Angeschrieben am“ sind es 165 Wörter und 887 px – die Höhe machen auch
    // die Blöcke: jeder Schritt, Absatz und Punkt kostet eine Zeile mit Abstand.
    for (const key of NEU) expect(woerter(themaVon(key)!), key).toBeLessThanOrEqual(180)
  })

  it('Leads: fünf Listen, verschieben durch Ziehen oder in der Karte, Karte öffnen und ändern, Entfernen löscht nichts', () => {
    const thema = themaVon('leads')!
    const text = themaText(thema)
    expect(klartext(thema.kurz)).toBe('Dein Board: fünf Listen, jede Person eine Karte.')
    expect(text).toContain('angeschrieben, gespräch vereinbart, im geschäft, wiedervorlage, verloren.')
    expect(text).not.toMatch(/vier listen/)
    // verschieben: ziehen – oder die Liste in der Karte wählen
    expect(text).toContain('zieh die karte in eine andere liste oder wähl die liste in der karte')
    expect(text).toMatch(/verklickt\? unten erscheint kurz „rückgängig“/)
    for (const wort of ['lead hinzufügen', 'ziehen', 'rückgängig', 'zugehörigkeit', 'linkedin-link', 'follow-up'])
      expect(text, wort).toContain(wort)
    // die Suche auf dem Board erklärt sich selbst – das Thema bleibt über das Stichwort auffindbar
    expect(sucheThemen('suchen').map((t) => t.key)).toContain('leads')
    // öffnen: in der Karte lässt sich alles ändern, gespeichert wird mit „Speichern“
    expect(text).toContain(
      'ein klick öffnet die karte. dort änderst du alles, auch „angeschrieben am“. dann „speichern“',
    )
    expect(text).toMatch(/„karte entfernen“ .*nur vom board\. gelöscht wird nichts/)
  })

  it('Leads: „Wiedervorlage“ – Follow-up in drei Monaten, änderbar', () => {
    const text = themaText(themaVon('leads')!)
    expect(text).toContain('keine antwort? in „wiedervorlage“ bekommt die karte ein follow-up in drei monaten')
    expect(text).toContain('den tag kannst du ändern')
    // die Suche findet das Thema unter dem Namen der Liste
    expect(sucheThemen('wiedervorlage').map((t) => t.key)).toEqual(['leads'])
  })

  it('Leads: „Angeschrieben am“ beim Hinzufügen und in der Karte', () => {
    const thema = themaVon('leads')!
    const schritte = bloeckeVon(thema, null).find((b) => b.art === 'schritte')!
    expect(schritte.art === 'schritte' && schritte.punkte.map(klartext)).toEqual([
      'Klick auf Leads und oben rechts auf „Lead hinzufügen“.',
      'Namen und LinkedIn-Link eintragen. Zugehörigkeit und Follow-up wählen.',
      'Früher geschrieben? Trag bei „Angeschrieben am“ den Tag ein. Dann „Hinzufügen“.',
    ])
    expect(themaText(thema)).toContain('dort änderst du alles, auch „angeschrieben am“')
  })

  it('Leads: Follow-up eintragen, „Heute fällig“, „Erledigt“', () => {
    const thema = themaVon('leads')!
    expect(
      bloeckeVon(thema, null)
        .filter((b) => b.art === 'zwischentitel')
        .map((b) => b.text),
    ).toEqual(['Karte hinzufügen', 'Karte verschieben', 'Follow-up', 'Karte öffnen'])
    const text = themaText(thema)
    // was es ist und wo es steht
    expect(text).toContain('das follow-up unter dem linkedin-link ist der tag, an dem du noch einmal schreibst')
    // eintragen: die drei schnellen Tage, „in 3 Monaten“ oder ein Datum – auch gleich beim Anlegen
    expect(text).toContain('klick darauf und wähl: in 3 tagen, 1 woche, 2 wochen, 3 monaten oder ein datum')
    expect(text).toContain('zugehörigkeit und follow-up wählen')
    // sortiert nach Fälligkeit, in jeder Liste
    expect(text).toContain('jede liste zeigt oben, wer zuerst dran ist')
    // „Bei wem ist heute fällig?“ – und der Klick danach
    expect(text).toContain('„heute fällig“ zeigt, wer heute dran ist')
    expect(text).toMatch(/angeschrieben\? wähl im follow-up „erledigt“ oder den nächsten tag/)
  })

  it('kein Thema und keine häufige Frage nennt noch die entfernten Knöpfe', () => {
    const texte = [
      ...THEMEN.map((t) => themaText(t)),
      ...HAEUFIGE_FRAGEN.map((f) => `${f.frage} ${f.antwort}`.toLowerCase()),
    ]
    for (const t of texte) expect(t).not.toMatch(/hat interesse|kein interesse|grüne[rn]? knopf|rote[rn]? knopf/)
    // „Erste Schritte“ schickt stattdessen zum Ziehen
    expect(themaText(themaVon('erste-schritte')!)).toContain(
      'hat die person geantwortet? zieh die karte in die passende liste',
    )
    // die häufige Frage zum Verklicken stimmt weiter: „Rückgängig“, später zurückziehen
    const verklickt = HAEUFIGE_FRAGEN.find((f) => f.thema === 'leads')!
    expect(verklickt.antwort).toContain('„Rückgängig“')
    expect(verklickt.antwort).toContain('ziehst du die Karte einfach zurück')
  })

  it('Leitfäden: blauer Knopf, Platzhalter-Knöpfe, Text kopieren, „Löschen“ archiviert nur', () => {
    const text = themaText(themaVon('leitfaeden')!)
    expect(text).toContain('großen blauen knopf „leitfaden schreiben“')
    for (const chip of ['anrede', 'vorname', 'nachname', 'unternehmen', 'absender vorname'])
      expect(text).toContain(chip)
    expect(text).toContain('[vorname]')
    expect(text).toContain('„text kopieren“')
    expect(text).toMatch(/„löschen“\. er verschwindet aus deiner liste, bleibt aber gespeichert/)
  })

  it('KPIs: acht Zahlen, vier Zeiträume, zwei Zahlen von Hand – alles andere zählt das Board', () => {
    const thema = themaVon('kpis')!
    expect(thema.titel).toBe('KPIs')
    expect(themaRohtexte(thema).flatMap(linkZiele)).toEqual(['/kpis'])
    const text = themaText(thema)
    for (const zahl of [
      'vernetzungen versendet und angenommen',
      'angeschrieben',
      'gespräch vereinbart',
      'im geschäft',
      'verloren',
      'e-mails gesendet und antworten',
    ])
      expect(text, zahl).toContain(zahl)
    expect(text).toContain('monat, woche, 7 oder 30 tage')
    expect(text).toContain('vergleich zum zeitraum davor')
    expect(text).toContain('die kleine prozentzahl daneben ist der anteil an der stufe davor')
    expect(text).toContain('deine zahlen oder die des teams')
    // von Hand: einmal am Tag, die Zahl des ganzen Tages, neu eintragen ersetzt, „Gestern“ zum Nachtragen
    expect(text).toMatch(/„meine vernetzungen“\. dort trägst du einmal am tag ein/)
    expect(text).toContain('die zahl des ganzen tages')
    expect(text).toContain('neu eintragen ersetzt die alte zahl')
    expect(text).toContain('mit „gestern“ trägst du nach')
    // von Hand, kurz gesagt: versendet und angenommen
    expect(text).toContain('dort trägst du einmal am tag ein: versendet und angenommen')
    // von selbst: jede Karte zählt als Angeschrieben – am Tag „Angeschrieben am“, der sich in der Karte ändern lässt
    expect(text).toContain('jede karte zählt als angeschrieben – am tag „angeschrieben am“')
    expect(text).toContain('den änderst du in der karte')
    // … und in der Liste, in die sie gelegt wird; zurück nimmt die Zahl heraus, vom Board nehmen ändert nichts
    expect(text).toContain(
      'eine karte in „gespräch vereinbart“, „im geschäft“ oder „verloren“ zählt dort – am tag, an dem du sie hinlegst',
    )
    expect(text).toMatch(/karte zurück oder klickst auf „rückgängig“, ist die zahl wieder weg/)
    expect(text).toContain('„karte entfernen“ ändert keine zahlen – außer direkt nach dem anlegen')
    expect(text).toContain('die zahl gehört der person, der die karte gehört')
    expect(text).toContain('zahlen bis 24.11.2026 stammen aus dem alten crm')
  })

  it('Ziele: große Ziele und Monat, Key Results mit Zielwert, was von selbst zählt, Balken und Ampel, neuer Monat', () => {
    const thema = themaVon('ziele')!
    expect(thema.titel).toBe('Ziele')
    expect(THEMEN.indexOf(thema)).toBe(THEMEN.indexOf(themaVon('kpis')!) + 1)
    expect(themaRohtexte(thema).flatMap(linkZiele)).toEqual(['/ziele'])
    const text = themaText(thema)
    // Aufbau der Seite
    expect(text).toContain('oben stehen die großen ziele für jahr und quartal')
    expect(text).toContain('darunter stehen die ziele des monats mit ihren key results')
    expect(text).toContain('mit den pfeilen blätterst du den monat')
    // Zielwert: drei Takte, Team oder Person
    expect(text).toContain(
      'ein key result hat einen zielwert: für den ganzen zeitraum, je woche oder je tag – fürs team oder für jede person',
    )
    // von selbst gezählt – und der Rest von Hand
    expect(text).toContain('die meisten zählen von selbst')
    expect(text).toContain('dms sind karten in „angeschrieben“')
    expect(text).toContain('vernetzungen kommen aus „meine vernetzungen“ im kpi-reiter')
    expect(text).toContain('dazu e-mails und neukunden (karten in „im geschäft“)')
    expect(text).toContain('zum beispiel linkedin-posts, hakst du von hand ab')
    expect(text).toContain('to-dos hängen am key result')
    // Balken, Strich, Ampel – die vier Stände, die im Alltag vorkommen
    expect(text).toContain('der balken zeigt, wie weit ihr seid')
    expect(text).toContain('der kleine strich darauf zeigt, wo ihr heute stehen müsstet')
    expect(text).toContain('im plan, knapp, hinten oder geschafft')
    // Woche und Tag rechnet die Seite
    expect(text).toContain('„heute“ und „diese woche“ rechnet die seite aus dem zielwert')
    expect(text).toContain('es zählen werktage ohne feiertage, bei e-mails alle tage')
    expect(text).toContain('übernimmt ein knopf ziele und key results aus dem vormonat')
  })

  it('Erste Schritte zählt die fünf Teile auf – mit Ziele', () => {
    const text = themaText(themaVon('erste-schritte')!)
    expect(text).toContain('das crm hat fünf teile')
    for (const teil of ['leads –', 'leitfäden –', 'e-mail –', 'kpis –', 'ziele –']) expect(text, teil).toContain(teil)
  })

  it('Team & Einstellungen nennt die fünf Bereiche, Archiv den gesicherten Stand', () => {
    const team = themaText(themaVon('team-einstellungen')!)
    // je Person fünf Zahlen – eine je Liste des Boards
    expect(team).toContain('eine karte mit fünf zahlen: so viele karten hat sie in jeder liste des boards')
    expect(team).not.toMatch(/vier zahlen/)
    for (const b of ['profil', 'passcode', 'sperrliste', 'feiertage', 'export & backup']) expect(team).toContain(b)
    const archiv = themaText(themaVon('archiv')!)
    expect(themaVon('archiv')!.titel).toBe('Wo ist das alte CRM?')
    expect(archiv).toContain('nichts gelöscht')
    expect(archiv).toContain('25.11.2026')
    expect(archiv).toContain('vollständig gesichert')
    expect(archiv).toMatch(/mit ihrem linkedin-link neu als karte hinzu, bekommst du denselben lead zurück/)
    expect(archiv).toContain('die alten leitfäden sind archiviert')
    // 26.11.2026: KPIs stehen nicht mehr unter den entfallenen Seiten
    expect(archiv).toContain('heute, pipeline, telefon und import gibt es nicht mehr')
    expect(archiv).toContain('die kpis sind zurück')
  })

  it('übernommene Themen ohne Verweise auf Entferntes: Erlaubnis in der Lead-Karte, nichts „unter Heute“', () => {
    const email = themaText(themaVon('email')!)
    expect(email).toContain('„erlaubnis erfassen“ und „widerspruch erfassen“ stehen in der lead-karte')
    expect(email).not.toMatch(/palette|verbindungen einrichten|linkedin-benachrichtigungen/)
    const kampagnen = themaText(themaVon('kampagnen')!)
    expect(kampagnen).toContain('in der lead-karte „erlaubnis erfassen“')
    expect(kampagnen).not.toMatch(/unter heute/)
  })

  it('Suche findet die neuen Themen; mehrere Wörter = alle müssen passen', () => {
    expect(sucheThemen('').length).toBe(THEMEN.length)
    expect(sucheThemen('xyzzy')).toEqual([])
    const erstes = (q: string) => sucheThemen(q)[0]?.key
    expect(erstes('board')).toBe('leads')
    expect(erstes('karte hinzufügen')).toBe('leads')
    // die entfernten Knöpfe findet die Suche nirgends mehr
    expect(sucheThemen('kein interesse')).toEqual([])
    expect(sucheThemen('hat interesse')).toEqual([])
    // Follow-up: nur das Board-Thema – auch ohne Bindestrich und mit den Wörtern, die auf der Karte stehen
    expect(sucheThemen('follow-up').map((t) => t.key)).toEqual(['leads'])
    expect(sucheThemen('followup').map((t) => t.key)).toEqual(['leads'])
    expect(erstes('heute fällig')).toBe('leads')
    expect(erstes('erledigt')).toBe('leads')
    expect(erstes('ziehen')).toBe('leads')
    // „verschieben“ ist Stichwort des Board-Themas; „Erste Schritte“ und „KPIs“ sprechen vom Legen und Ziehen
    expect(erstes('karte verschieben')).toBe('leads')
    expect(sucheThemen('rückgängig').map((t) => t.key)).toEqual(['leads', 'kpis'])
    expect(erstes('karte entfernen')).toBe('leads')
    expect(erstes('platzhalter')).toBe('leitfaeden')
    expect(erstes('text kopieren')).toBe('leitfaeden')
    expect(sucheThemen('passcode').map((t) => t.key)).toEqual(['team-einstellungen'])
    expect(erstes('backup')).toBe('team-einstellungen')
    // „Feiertage“ und „Sperrliste“ stehen auch bei den Kampagnen – die Einstellungen stehen oben
    expect(erstes('feiertage')).toBe('team-einstellungen')
    expect(erstes('sperrliste')).toBe('team-einstellungen')
    expect(erstes('kpis')).toBe('kpis')
    expect(erstes('vernetzungen')).toBe('kpis')
    expect(erstes('heute eintragen')).toBe('kpis')
    expect(erstes('nachtragen')).toBe('kpis')
    expect(erstes('kennzahlen')).toBe('kpis')
    // „Ziele“ steht auch in „Erste Schritte“ – der Titel holt das Thema nach oben
    expect(sucheThemen('ziele').map((t) => t.key)).toEqual(['ziele', 'erste-schritte'])
    expect(sucheThemen('okr').map((t) => t.key)).toEqual(['ziele'])
    expect(sucheThemen('key results').map((t) => t.key)).toEqual(['ziele'])
    expect(erstes('zielwert')).toBe('ziele')
    // die „Ampel“ der DNS-Prüfung steht bei den Kampagnen – das Stichwort holt die Ziele nach oben
    expect(sucheThemen('ampel').map((t) => t.key)).toEqual(['ziele', 'kampagnen'])
    expect(erstes('to-dos')).toBe('ziele')
    expect(erstes('vormonat übernehmen')).toBe('ziele')
    expect(erstes('linkedin-posts')).toBe('ziele')
    expect(erstes('altes crm')).toBe('archiv')
    expect(erstes('pipeline')).toBe('archiv')
    expect(erstes('erste schritte')).toBe('erste-schritte')
    // Ranking: Titel vor Kurztext/Stichworten vor Fließtext
    expect(erstes('gmail')).toBe('email')
    expect(erstes('erlaubnis')).toBe('email')
    expect(erstes('postfach verbinden')).toBe('email')
    expect(sucheThemen('postfach verbinden').map((t) => t.key)).toEqual(['email', 'kampagnen'])
    expect(erstes('dkim')).toBe('kampagnen')
  })

  it('keine Tastenhinweise, keine Touren, kein Feedback', () => {
    const texte = [...THEMEN.flatMap((t) => themaRohtexte(t)), ...HAEUFIGE_FRAGEN.flatMap((f) => [f.frage, f.antwort])]
    for (const t of texte) {
      // geschweifte Klammern waren die Tasten-Auszeichnung – übrig ist nur {{geplant}}
      expect(t.replaceAll('{{geplant}}', ''), t).not.toMatch(/[{}]/)
      expect(t, t).not.toMatch(/[⌘⌥⇧⌃↵⎋]/)
      expect(t, t).not.toMatch(/tastenk|\btaste\b|palette|\btour\b|feedback|zeig’s mir/i)
    }
  })

  it('Wortlaut: deutsche Typografie (keine geraden Anführungszeichen, kein „...“, kein Ausrufezeichen, kein „erfolgreich“)', () => {
    const texte = [
      ...THEMEN.map((t) => themaText(t, 'vincent') + themaText(t, 'mike')),
      ...HAEUFIGE_FRAGEN.map((f) => `${f.frage} ${f.antwort}`),
    ]
    for (const t of texte) {
      expect(t).not.toMatch(/["']/)
      expect(t).not.toContain('...')
      expect(t).not.toContain('!')
      expect(t).not.toMatch(/erfolgreich/i)
      expect(t).not.toMatch(/\s-\s/)
      expect(t).not.toMatch(/\bok\b/i)
    }
  })

  it('Blöcke dürfen von der angemeldeten Person abhängen (Themen-Modell)', () => {
    const thema: Thema = {
      key: 'probe',
      titel: 'Probe',
      kurz: 'Nur für diesen Test.',
      bloecke: (person) => [{ art: 'absatz', text: person === 'mike' ? 'Für Mike' : 'Für alle anderen' }],
    }
    expect(bloeckeVon(thema, 'mike')).toEqual([{ art: 'absatz', text: 'Für Mike' }])
    expect(themaText(thema, 'vincent')).toContain('für alle anderen')
  })

  it('Auszeichnung: Klartext für die Suche, Link-Ziele für die Routen-Prüfung', () => {
    expect(klartext('**Erst** auf [Leads](/leads) klicken {{geplant}}')).toBe('Erst auf Leads klicken geplant')
    expect(linkZiele('Auf [Leads](/leads) oder [Profil](/einstellungen/profil), nicht [Vorname].')).toEqual([
      '/leads',
      '/einstellungen/profil',
    ])
    // ein Platzhalter in eckigen Klammern ist kein Link
    expect(klartext('Platzhalter wie [Vorname] bleiben stehen.')).toBe('Platzhalter wie [Vorname] bleiben stehen.')
  })
})
