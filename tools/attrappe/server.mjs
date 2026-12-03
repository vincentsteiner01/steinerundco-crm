#!/usr/bin/env node
// Supabase-Attrappe für das CRM (siehe LIESMICH.md): ein Node-Skript ohne Abhängigkeiten, das Auth, PostgREST, Storage und
// ein paar Funktionen so weit nachstellt, dass die Oberfläche ohne echte Anmeldung und ohne echte Daten läuft.
// Alles liegt im Speicher dieses Prozesses; jeder Neustart beginnt mit denselben erfundenen Daten (relativ zum heutigen Tag).
// Start:  node tools/attrappe/server.mjs          (127.0.0.1:54399, anderer Port über ATTRAPPE_PORT; ATTRAPPE_LOG=1 = jede Anfrage)
import http from 'node:http'

const PORT = Number(process.env.ATTRAPPE_PORT) || 54399
const HOST = '127.0.0.1'
const LAUT = process.env.ATTRAPPE_LOG === '1'

// ══ Zeit (Kalendertage in Europe/Berlin) ═══════════════════════════════════════════════════════════════════════
const TAG_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const berlinTag = (d = new Date()) => TAG_FORMAT.format(d)
const jetzt = () => new Date().toISOString()
const alsDatum = (tag) => new Date(`${tag}T00:00:00Z`)
function tagPlus(tag, tage) {
  const d = alsDatum(tag)
  d.setUTCDate(d.getUTCDate() + tage)
  return d.toISOString().slice(0, 10)
}
/** Monatserster, `monate` Monate vor (−) oder nach (+) dem Monat von `tag`. */
function monatsErster(tag, monate = 0) {
  const d = alsDatum(tag)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + monate, 1)).toISOString().slice(0, 10)
}
const monatsLetzter = (tag, monate = 0) => tagPlus(monatsErster(tag, monate + 1), -1)
const wochentag = (tag) => alsDatum(tag).getUTCDay() // 0 = Sonntag … 6 = Samstag
/** Tag + `monate` Monate, höchstens der Monatsletzte (30.11. + 3 = 28.02.) – wie `date + interval` in Postgres. */
function monatePlus(tag, monate) {
  const tagImMonat = alsDatum(tag).getUTCDate()
  const letzter = alsDatum(monatsLetzter(tag, monate)).getUTCDate()
  return `${monatsErster(tag, monate).slice(0, 8)}${String(Math.min(tagImMonat, letzter)).padStart(2, '0')}`
}
/** crm.roll_to_weekday: Samstag, Sonntag oder Feiertag → der nächste Werktag (höchstens zehn Schritte). */
function aufWerktag(tag) {
  let t = tag
  for (let i = 0; i < 10 && ([0, 6].includes(wochentag(t)) || feiertage(Number(t.slice(0, 4))).includes(t)); i++)
    t = tagPlus(t, 1)
  return t
}
/** crm.board_wiedervorlage_tag: heute in drei Monaten, auf den nächsten Werktag gerollt. */
const wiedervorlageTag = () => aufWerktag(monatePlus(berlinTag(), 3))
const vorStunden = (h) => new Date(Date.now() - h * 3_600_000).toISOString()

/** Gesetzliche Feiertage in Hamburg für ein Jahr (bewegliche über das Osterdatum). */
function feiertage(jahr) {
  const a = jahr % 19
  const b = Math.floor(jahr / 100)
  const c = jahr % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const monat = Math.floor((h + l - 7 * m + 114) / 31)
  const tag = ((h + l - 7 * m + 114) % 31) + 1
  const ostern = `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`
  return [
    `${jahr}-01-01`,
    tagPlus(ostern, -2),
    tagPlus(ostern, 1),
    `${jahr}-05-01`,
    tagPlus(ostern, 39),
    tagPlus(ostern, 50),
    `${jahr}-10-03`,
    `${jahr}-10-31`,
    `${jahr}-12-25`,
    `${jahr}-12-26`,
  ]
}

// ══ Zufall mit festem Seed (nie Math.random) ═══════════════════════════════════════════════════════════════════
function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
/** Zufallsfolge zu einem Text – derselbe Text liefert immer dieselbe Folge (mulberry32). */
function zufall(seed) {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const zwischen = (r, von, bis) => von + Math.floor(r() * (bis - von + 1))

// ══ IDs ════════════════════════════════════════════════════════════════════════════════════════════════════════
const feste = (praefix, n) => `${praefix}-0000-4000-8000-${String(n).padStart(12, '0')}`
let laufendeNr = 0
/** ID für Zeilen, die zur Laufzeit entstehen: fortlaufend statt zufällig. */
const neueId = () => `00000000-0000-4000-9000-${String(++laufendeNr).padStart(12, '0')}`

const MITGLIED_1 = '11111111-1111-4111-8111-111111111111'
const MITGLIED_2 = '22222222-2222-4222-8222-222222222222'

// ══ Fehler in PostgREST-Form ═══════════════════════════════════════════════════════════════════════════════════
class ApiFehler extends Error {
  constructor(status, koerper) {
    super(koerper.message ?? koerper.msg ?? 'Fehler')
    this.status = status
    this.koerper = koerper
  }
}
/** `raise exception '…'` einer Datenbank-Funktion: HTTP 400, code P0001, deutscher Text. */
const ausnahme = (message) => new ApiFehler(400, { code: 'P0001', details: null, hint: null, message })

// ══ Datenbestand ═══════════════════════════════════════════════════════════════════════════════════════════════
/** db[schema][tabelle] = Zeilen. Sichten stehen in SICHTEN und werden bei jedem Lesen berechnet. */
const db = { public: { members: [] }, crm: {} }

/** Tabellen, die die App kennt und die hier leer bleiben dürfen (keine Meldung auf der Konsole). */
const LEERE_TABELLEN = [
  'activities',
  'board_laeufe',
  'call_outcome_defs',
  'calls',
  'companies',
  'contracts',
  'emails',
  'enrollments',
  'import_batches',
  'lead_tags',
  'linkedin_connections',
  'mail_empfaenger',
  'mail_kampagne_postfaecher',
  'mail_kampagnen',
  'mail_platzierung',
  'mail_schritte',
  'mail_sperrdomains',
  'mail_varianten',
  'meetings',
  'payments',
  'saved_views',
  'sequence_steps',
  'sequences',
  'sperrliste',
  'tags',
  'tasks',
]
for (const t of LEERE_TABELLEN) db.crm[t] = []

/**
 * Board-Züge dieser Sitzung (Karte angelegt oder in eine andere Liste gelegt) – zählen in v_kpi_tage mit. „Angeschrieben“
 * zählt am Tag `board_angeschrieben_am` der Karte; wird der Tag geändert, wandert die Zahl mit (`anzahl` −1 und +1).
 */
const boardZuege = new Map()
function zaehleBoardZug(memberId, liste, tag = berlinTag(), anzahl = 1) {
  if (!memberId || !liste || !tag) return
  const key = `${memberId}|${tag}|${liste}`
  boardZuege.set(key, (boardZuege.get(key) ?? 0) + anzahl)
}
/** „Angeschrieben am“ von Karten, die das Board verlassen haben – „Rückgängig“ stellt den Tag wieder her. */
const angeschriebenVorEntfernen = new Map()

const leerZuNull = (v) => (typeof v === 'string' ? v.trim() || null : (v ?? null))

/** Wie crm.normalize_linkedin_url: `linkedin.com/in/<name>` oder null. */
function normLinkedin(url) {
  if (typeof url !== 'string' || !url.trim()) return null
  let u = url.trim().toLowerCase()
  u = u.replace(/^https?:\/\//, '').replace(/^([a-z]{2,3}\.)?linkedin\.com/, 'linkedin.com')
  u = u.split('?')[0].split('#')[0].replace(/\/+$/, '')
  try {
    u = decodeURIComponent(u)
  } catch {
    /* bleibt, wie es ist */
  }
  return /^linkedin\.com\/in\/[^/]+$/.test(u) ? u : null
}

const BOARD_LISTEN = ['angeschrieben', 'gespraech', 'im_geschaeft', 'wiedervorlage', 'verloren']

// ── Tabellen-Regeln: Schlüssel, Standardwerte (neu), Trigger (schreiben), Kaskaden (geloescht) ─────────────────
const leadStandard = () => ({
  id: neueId(),
  salutation: 'neutral',
  title: null,
  first_name: null,
  last_name: null,
  full_name: '',
  role: 'unbekannt',
  role_title: null,
  company_id: null,
  company_name: null,
  city: null,
  website: null,
  email: null,
  email_consent_basis: 'none',
  email_consent_at: null,
  email_consent_note: null,
  email_consent_ref: null,
  phone_e164: null,
  phone_numbers: [],
  phone_type: 'unbekannt',
  phone_source: 'unbekannt',
  phone_source_url: null,
  phone_collected_at: null,
  call_basis: null,
  call_basis_note: null,
  call_basis_url: null,
  linkedin_url: null,
  linkedin_url_norm: null,
  sales_nav_url: null,
  url_verified: false,
  owner_id: null,
  sales_owner_id: null,
  opened_by_id: null,
  created_by: null,
  released: false,
  released_at: null,
  released_reason: null,
  stage: 'neu',
  stage_changed_at: jetzt(),
  priority: 0,
  notes: null,
  custom: {},
  qualification: {},
  source: 'app',
  source_batch_id: null,
  legacy_id: null,
  legacy_system_id: null,
  legacy_system_id_2: null,
  do_not_contact: false,
  do_not_contact_channels: null,
  objection_at: null,
  objection_note: null,
  privacy_notice_sent_at: null,
  privacy_notice_version: null,
  follow_up_count: 0,
  last_activity_at: null,
  last_activity_type: null,
  last_inbound_at: null,
  last_inbound_channel: null,
  last_outbound_at: null,
  inbound_unanswered_since: null,
  next_action_at: null,
  next_action_kind: null,
  next_action_label: null,
  next_action_ref: null,
  ended_at: null,
  ended_note: null,
  ended_reason: null,
  board_liste: null,
  board_seit: null,
  board_leitfaden_id: null,
  board_followup_am: null,
  board_angeschrieben_am: null,
  search: null,
  deleted_at: null,
  created_at: jetzt(),
  updated_at: jetzt(),
})

/**
 * crm.leads_before_write (gekürzt) + crm.leads_board_before_write (Migration 20261203100037) + updated_at: Zeitstempel der
 * Liste, Follow-up („Verloren“ leert es, „Wiedervorlage“ setzt den Tag in drei Monaten – außer der Aufruf gibt selbst einen
 * Tag mit oder es steht schon ein späterer da) und „Angeschrieben am“ (auf dem Board nie leer, daneben immer).
 */
function leadSchreiben(neu, alt, ctx) {
  neu.first_name = leerZuNull(neu.first_name)
  neu.last_name = leerZuNull(neu.last_name)
  neu.company_name = leerZuNull(neu.company_name)
  neu.linkedin_url = leerZuNull(neu.linkedin_url)
  neu.email = typeof neu.email === 'string' ? neu.email.trim().toLowerCase() || null : null
  neu.full_name = `${neu.first_name ?? ''} ${neu.last_name ?? ''}`.trim()
  neu.linkedin_url_norm = normLinkedin(neu.linkedin_url)
  if (neu.board_liste != null && !BOARD_LISTEN.includes(neu.board_liste))
    throw new ApiFehler(400, {
      code: '23514',
      details: null,
      hint: null,
      message: 'new row for relation "leads" violates check constraint "leads_board_liste_check"',
    })
  /** Die Karte kommt (wieder) aufs Board: „Angeschrieben“ zählt an ihrem Tag, jede andere Liste heute. */
  const zaehleAufsBoard = () => {
    zaehleBoardZug(neu.owner_id, 'angeschrieben', neu.board_angeschrieben_am)
    if (neu.board_liste !== 'angeschrieben') zaehleBoardZug(neu.owner_id, neu.board_liste)
  }
  if (!alt) {
    neu.created_by ??= ctx.uid
    neu.board_seit = neu.board_liste == null ? null : (neu.board_seit ?? jetzt())
    if (neu.board_liste == null) {
      neu.board_followup_am = null
      neu.board_angeschrieben_am = null
      return
    }
    neu.board_angeschrieben_am ??= berlinTag()
    if (neu.board_liste === 'verloren') neu.board_followup_am = null
    if (neu.board_liste === 'wiedervorlage') neu.board_followup_am ??= wiedervorlageTag()
    zaehleAufsBoard()
    return
  }
  if (neu.board_liste == null) {
    if (alt.board_liste != null) angeschriebenVorEntfernen.set(neu.id, alt.board_angeschrieben_am)
    neu.board_seit = null
    neu.board_followup_am = null
    neu.board_angeschrieben_am = null
  } else if (neu.board_liste !== alt.board_liste) {
    // „Rückgängig“ gibt den alten Zeitstempel der Liste mit – dann kommt auch der alte Tag des Anschreibens zurück
    const rueckgaengig = neu.board_seit != null && neu.board_seit !== alt.board_seit
    if (!rueckgaengig) neu.board_seit = jetzt()
    const unveraendert = (neu.board_followup_am ?? null) === (alt.board_followup_am ?? null)
    if (neu.board_liste === 'verloren' && unveraendert) neu.board_followup_am = null
    if (neu.board_liste === 'wiedervorlage' && unveraendert) {
      const inDreiMonaten = wiedervorlageTag()
      if (alt.board_followup_am == null || alt.board_followup_am < inDreiMonaten) neu.board_followup_am = inDreiMonaten
    }
    if (alt.board_liste == null) {
      if (rueckgaengig) neu.board_angeschrieben_am ??= angeschriebenVorEntfernen.get(neu.id) ?? null
      const zurueck = rueckgaengig && neu.board_angeschrieben_am != null
      neu.board_angeschrieben_am ??= berlinTag()
      // eine zurückgeholte Karte ist schon gezählt (Entfernen ändert keine Zahlen)
      if (!zurueck) zaehleAufsBoard()
    } else if (neu.board_liste !== 'angeschrieben') {
      zaehleBoardZug(neu.owner_id, neu.board_liste)
    }
  } else if ((neu.board_angeschrieben_am ?? null) !== (alt.board_angeschrieben_am ?? null)) {
    // „Angeschrieben am“ geändert: die Zahl „Angeschrieben“ wandert auf den neuen Tag
    zaehleBoardZug(alt.owner_id, 'angeschrieben', alt.board_angeschrieben_am, -1)
    zaehleBoardZug(neu.owner_id, 'angeschrieben', neu.board_angeschrieben_am)
  }
  neu.updated_at = jetzt()
}

/** crm.templates_before_write: die Platzhalter `[Name]` aus Betreff und Text. */
function vorlageSchreiben(neu, alt) {
  const text = `${neu.subject ?? ''}\n${neu.body ?? ''}`
  neu.variables = [...new Set([...text.matchAll(/\[([^[\]]+)\]/g)].map((m) => m[1]))].sort()
  if (alt && neu.updated_at === alt.updated_at) neu.updated_at = jetzt()
}

/** crm.feedback_before_write: anlegende Person, antwort_at, notiz_at/notiz_von. */
function feedbackSchreiben(neu, alt, ctx) {
  const leer = (v) => typeof v !== 'string' || !v.trim()
  if (!alt) {
    neu.member_id ??= ctx.uid
    if (neu.antwort != null) neu.antwort_at ??= jetzt()
    if (neu.notiz != null) {
      neu.notiz_at ??= jetzt()
      neu.notiz_von ??= ctx.uid
    }
    return
  }
  neu.member_id = alt.member_id
  neu.created_at = alt.created_at
  if (neu.antwort !== alt.antwort) neu.antwort_at = leer(neu.antwort) ? null : jetzt()
  if (neu.notiz !== alt.notiz) {
    neu.notiz_at = leer(neu.notiz) ? null : jetzt()
    neu.notiz_von = ctx.uid
  }
  neu.updated_at = jetzt()
}

const mitUpdatedAt = (neu, alt) => {
  if (alt) neu.updated_at = jetzt()
}

const REGELN = {
  'public.members': { pk: ['user_id'], neu: () => ({ created_at: jetzt() }) },
  leads: { pk: ['id'], neu: leadStandard, schreiben: leadSchreiben },
  templates: {
    pk: ['id'],
    neu: () => ({
      id: neueId(),
      key: `vorlage_${laufendeNr}`,
      channel: 'sonstiges',
      phase: 'erstgespraech',
      name: '',
      subject: null,
      body: '',
      when_to_use: null,
      notes: null,
      form_of_address: null,
      active: true,
      archiviert_at: null,
      rating: null,
      required_consent: null,
      sort_order: 0,
      variables: [],
      variant_of: null,
      legacy_order: null,
      legacy_phase: null,
      created_by: null,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: vorlageSchreiben,
  },
  settings: {
    pk: ['key'],
    neu: () => ({ description: null, updated_at: jetzt(), updated_by: null }),
    schreiben: (neu, _alt, ctx) => {
      neu.updated_by = ctx.uid
    },
  },
  member_profiles: {
    pk: ['member_id'],
    neu: () => ({
      short_name: null,
      linkedin_plan: 'basic',
      linkedin_url: null,
      weekly_budget: 100,
      daily_target: 20,
      caller_number_e164: null,
      email_address: null,
      signature: null,
      calendly_url: null,
      preferences: {},
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
  },
  daily_counters: {
    pk: ['member_id', 'date', 'metric', 'period'],
    neu: () => ({ period: 'tag', value: 0, note: null, source: 'manuell', updated_at: jetzt(), updated_by: null }),
    schreiben: mitUpdatedAt,
  },
  okr_ziele: {
    pk: ['id'],
    neu: (ctx) => ({ id: neueId(), position: 0, created_by: ctx.uid, created_at: jetzt(), updated_at: jetzt() }),
    schreiben: mitUpdatedAt,
    geloescht: (alt, ctx) => loesche('okr_ergebnisse', (e) => e.ziel_id === alt.id, ctx),
  },
  okr_ergebnisse: {
    pk: ['id'],
    neu: () => ({
      id: neueId(),
      takt: 'zeitraum',
      je_person: false,
      quelle: 'manuell',
      faktor: 1,
      einheit: null,
      position: 0,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: mitUpdatedAt,
    geloescht: (alt, ctx) => {
      loesche('okr_eintraege', (x) => x.ergebnis_id === alt.id, ctx)
      loesche('okr_todos', (x) => x.ergebnis_id === alt.id, ctx)
    },
  },
  okr_eintraege: {
    pk: ['ergebnis_id', 'member_id', 'tag'],
    neu: (ctx) => ({ updated_at: jetzt(), updated_by: ctx.uid }),
    schreiben: mitUpdatedAt,
  },
  okr_todos: {
    pk: ['id'],
    neu: (ctx) => ({
      id: neueId(),
      member_id: null,
      erledigt_at: null,
      position: 0,
      created_by: ctx.uid,
      created_at: jetzt(),
    }),
  },
  feedback: {
    pk: ['id'],
    neu: () => ({
      id: neueId(),
      member_id: null,
      art: 'fehler',
      titel: null,
      beschreibung: '',
      route: null,
      url: null,
      viewport: null,
      user_agent: null,
      app_version: null,
      konsole: [],
      screenshot_path: null,
      status: 'neu',
      antwort: null,
      antwort_at: null,
      notiz: null,
      notiz_at: null,
      notiz_von: null,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: feedbackSchreiben,
  },
  mail_domains: {
    pk: ['id'],
    neu: (ctx) => ({
      id: neueId(),
      anbieter: 'google',
      zweck: 'versand',
      dns: {},
      dns_geprueft_at: null,
      registriert_am: null,
      website: null,
      notiz: null,
      created_by: ctx.uid,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: mitUpdatedAt,
  },
  mail_postfaecher: {
    pk: ['id'],
    neu: (ctx) => ({
      id: neueId(),
      adresse: '',
      absender_name: '',
      member_id: ctx.uid,
      anbieter: 'google',
      rolle: 'versand',
      smtp_host: null,
      smtp_port: null,
      smtp_sicherheit: null,
      imap_host: '',
      imap_port: 993,
      benutzer: '',
      signatur: null,
      tageslimit: 30,
      hochlauf: true,
      hochlauf_start: null,
      mindestabstand_min: 4,
      status: 'neu',
      status_at: jetzt(),
      status_text: null,
      test_ergebnis: null,
      gesperrt_bis: null,
      abruf_at: null,
      abruf_ok_at: null,
      abruf_stand: {},
      fehler_folge: 0,
      geheimnis_id: null,
      naechster_versand_at: null,
      domain: null,
      created_by: ctx.uid,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: (neu, alt) => {
      neu.domain = typeof neu.adresse === 'string' && neu.adresse.includes('@') ? neu.adresse.split('@')[1] : null
      if (alt && neu.status !== alt.status) neu.status_at = jetzt()
      if (alt) neu.updated_at = jetzt()
    },
  },
  mail_kampagnen: {
    pk: ['id'],
    neu: (ctx) => ({
      id: neueId(),
      name: '',
      member_id: ctx.uid,
      status: 'entwurf',
      status_text: null,
      zeitplan: { tage: [1, 2, 3, 4, 5], von: '09:00', bis: '17:00' },
      tageslimit: 30,
      neue_pro_tag: 10,
      stopp_firma: true,
      abmelde_satz: true,
      abmelde_kopf: true,
      datenschutz_satz: true,
      bounce_schutz: true,
      notiz: null,
      gestartet_at: null,
      beendet_at: null,
      created_at: jetzt(),
      updated_at: jetzt(),
    }),
    schreiben: mitUpdatedAt,
    geloescht: (alt, ctx) => {
      loesche('mail_schritte', (s) => s.kampagne_id === alt.id, ctx)
      loesche('mail_empfaenger', (e) => e.kampagne_id === alt.id, ctx)
      loesche('mail_kampagne_postfaecher', (p) => p.kampagne_id === alt.id, ctx)
    },
  },
  mail_schritte: {
    pk: ['id'],
    neu: () => ({ id: neueId(), wartetage: 3, im_thread: true, created_at: jetzt(), updated_at: jetzt() }),
    geloescht: (alt, ctx) => loesche('mail_varianten', (v) => v.schritt_id === alt.id, ctx),
  },
  mail_varianten: {
    pk: ['id'],
    neu: () => ({ id: neueId(), betreff: '', text: '', aktiv: true, created_at: jetzt(), updated_at: jetzt() }),
  },
  mail_kampagne_postfaecher: { pk: ['kampagne_id', 'postfach_id'], neu: () => ({}) },
  mail_sperrdomains: { pk: ['domain'], neu: (ctx) => ({ grund: null, created_by: ctx.uid, created_at: jetzt() }) },
  lead_tags: { pk: ['lead_id', 'tag_id'], neu: () => ({}) },
  sperrliste: {
    pk: ['id'],
    neu: (ctx) => ({
      id: neueId(),
      linkedin_url_norm: null,
      email: null,
      phone_e164: null,
      name: null,
      company: null,
      reason: 'manuell',
      channels: ['linkedin', 'telefon', 'email'],
      note: null,
      lead_id: null,
      created_by: ctx.uid,
      created_at: jetzt(),
    }),
  },
}
/** Alle übrigen Tabellen: Schlüssel `id`, Zeitstempel. */
const ALLGEMEIN = { pk: ['id'], neu: () => ({ id: neueId(), created_at: jetzt(), updated_at: jetzt() }) }
for (const t of Object.keys(REGELN)) if (!t.includes('.')) db.crm[t] ??= []
const regelVon = (schema, tabelle) => REGELN[schema === 'public' ? `public.${tabelle}` : tabelle] ?? ALLGEMEIN

// ── Sichten ────────────────────────────────────────────────────────────────────────────────────────────────────
const KENNZAHLEN = [
  'vernetzungen_versendet',
  'vernetzungen_angenommen',
  'angeschrieben',
  'gespraech',
  'im_geschaeft',
  'verloren',
  'emails_gesendet',
  'email_antworten',
]
const KPI_TAGE = 75
const MAIL_TAGE = 10

/** Erzeugte Tageswerte einer Person: werktags volle Zahlen, am Wochenende und an Feiertagen fast nichts. */
function kpiTag(memberId, tag, heute, frei) {
  const r = zufall(`kpi|${memberId}|${tag}`)
  const z = { member_id: memberId, tag, period: 'tag' }
  for (const k of KENNZAHLEN) z[k] = 0
  const wt = wochentag(tag)
  if (wt === 0 || wt === 6 || frei.has(tag)) {
    if (r() < 0.15) z.vernetzungen_versendet = zwischen(r, 1, 4)
    if (r() < 0.2) z.vernetzungen_angenommen = zwischen(r, 1, 2)
    if (r() < 0.1) z.angeschrieben = 1
    return z
  }
  z.vernetzungen_versendet = zwischen(r, 15, 25)
  z.vernetzungen_angenommen = zwischen(r, 4, 9)
  z.angeschrieben = zwischen(r, 3, 8)
  z.gespraech = r() < 0.35 ? 1 : 0
  z.im_geschaeft = r() < 0.06 ? 1 : 0
  z.verloren = zwischen(r, 0, 2)
  const alter = Math.round((alsDatum(heute) - alsDatum(tag)) / 86_400_000)
  if (alter < MAIL_TAGE) {
    z.emails_gesendet = zwischen(r, 20, 45)
    z.email_antworten = zwischen(r, 0, 3)
  }
  return z
}

/** crm.v_kpi_tage: je Person die letzten 75 Tage, dazu ein alter Monatszähler am Ersten des Vor-Vormonats. */
function sichtKpiTage() {
  const heute = berlinTag()
  const jahr = Number(heute.slice(0, 4))
  const frei = new Set([...feiertage(jahr - 1), ...feiertage(jahr)])
  const gespeichert = new Map()
  for (const c of db.crm.daily_counters)
    if (c.period === 'tag') gespeichert.set(`${c.member_id}|${c.date}|${c.metric}`, c.value)
  const zeilen = []
  for (const m of db.public.members) {
    const r = zufall(`kpi-monat|${m.user_id}`)
    const monat = { member_id: m.user_id, tag: monatsErster(heute, -2), period: 'monat' }
    for (const k of KENNZAHLEN) monat[k] = 0
    monat.vernetzungen_versendet = zwischen(r, 260, 340)
    monat.vernetzungen_angenommen = zwischen(r, 70, 110)
    zeilen.push(monat)
    for (let i = KPI_TAGE - 1; i >= 0; i--) {
      const tag = tagPlus(heute, -i)
      const z = kpiTag(m.user_id, tag, heute, frei)
      for (const k of KENNZAHLEN) {
        // ein gespeicherter Tageszähler ersetzt den erzeugten Wert, Board-Züge dieser Sitzung kommen dazu
        const fest = gespeichert.get(`${m.user_id}|${tag}|${k}`)
        if (fest !== undefined) z[k] = fest
        z[k] = Math.max(0, z[k] + (boardZuege.get(`${m.user_id}|${tag}|${k}`) ?? 0))
      }
      if (KENNZAHLEN.some((k) => z[k] > 0)) zeilen.push(z)
    }
  }
  return zeilen
}

/** crm.members: public.members mit dem CRM-Profil. */
function sichtMembers() {
  return db.public.members.map((m) => {
    const p = db.crm.member_profiles.find((x) => x.member_id === m.user_id)
    return {
      id: m.user_id,
      email: m.email,
      display_name: m.display_name,
      short_name: p?.short_name ?? m.display_name.split(' ')[0],
      initial: (p?.short_name ?? m.display_name).slice(0, 1).toUpperCase(),
      linkedin_plan: p?.linkedin_plan ?? null,
      linkedin_url: p?.linkedin_url ?? null,
      weekly_budget: p?.weekly_budget ?? null,
      daily_target: p?.daily_target ?? null,
      caller_number_e164: p?.caller_number_e164 ?? null,
      email_address: p?.email_address ?? null,
      signature: p?.signature ?? null,
      calendly_url: p?.calendly_url ?? null,
      preferences: p?.preferences ?? null,
      created_at: m.created_at,
    }
  })
}

/** crm.v_mail_postfaecher: Postfach ohne Geheimnis, mit Hochlauf-Lage (hier fest: nichts gesendet). */
function sichtPostfaecher() {
  return db.crm.mail_postfaecher.map((p) => {
    const saat = p.rolle === 'saat'
    const bereit = p.status === 'bereit'
    return {
      id: p.id,
      adresse: p.adresse,
      absender_name: p.absender_name,
      member_id: p.member_id,
      anbieter: p.anbieter,
      rolle: p.rolle,
      domain: p.domain,
      smtp_host: p.smtp_host,
      imap_host: p.imap_host,
      benutzer: p.benutzer,
      signatur: p.signatur,
      tageslimit: p.tageslimit,
      hochlauf: p.hochlauf,
      hochlauf_start: p.hochlauf_start,
      mindestabstand_min: p.mindestabstand_min,
      status: p.status,
      status_at: p.status_at,
      status_text: p.status_text,
      test_ergebnis: p.test_ergebnis,
      gesperrt_bis: p.gesperrt_bis,
      abruf_ok_at: p.abruf_ok_at,
      monat_antworten: 0,
      created_at: p.created_at,
      hochlauf_lage: {
        stufe: saat ? 'saat' : bereit ? 'stufe_2' : 'vorbereitung',
        woche: saat || !bereit ? 0 : 3,
        limit: saat || !bereit ? 0 : 15,
        heute: 0,
        gruende: saat || bereit ? [] : ['Das Postfach ist noch nicht getestet'],
        sends_14: 0,
        bounces_14: 0,
        bounce_quote: null,
        abgelehnt_7: 0,
        platzierung: null,
      },
    }
  })
}

/** crm.v_mail_kampagnen: Kampagne mit Zahlen (in der Attrappe wird nichts versendet – nur die Empfänger zählen). */
function sichtKampagnen() {
  return db.crm.mail_kampagnen.map((k) => {
    const empfaenger = db.crm.mail_empfaenger.filter((e) => e.kampagne_id === k.id).length
    return {
      ...k,
      empfaenger,
      wartend: empfaenger,
      laufend: 0,
      fertig: 0,
      gestoppt: 0,
      gesendet: 0,
      heute: 0,
      antworten: 0,
      beantwortet: 0,
      interessiert: 0,
      bounces: 0,
      abgemeldet: 0,
    }
  })
}

const SICHTEN = {
  members: sichtMembers,
  v_kpi_tage: sichtKpiTage,
  v_mail_postfaecher: sichtPostfaecher,
  v_mail_kampagnen: sichtKampagnen,
  v_mail_tests: () => [],
  v_mail_varianten: () => [],
  v_mail_anbieter: () => [],
  v_today_queue: () => [],
  v_template_performance: () => [],
  v_board_zaehlung: () => [],
  v_pipeline_counts: () => [],
  v_leads_ohne_bewegung: () => [],
  v_funnel_monthly: () => [],
  v_daily_activity: () => [],
  v_antwortzeit: () => [],
  v_metric_events: () => [],
}

/** Die Anfrage, die gerade bearbeitet wird („GET /rest/v1/leads“) – für die Meldungen auf der Konsole. */
let anfrage = 'Start'
const gemeldet = new Set()
/** Hinweis, der nur einmal erscheint (Realtime, unbekannter Operator …). */
function melde(text) {
  if (gemeldet.has(text)) return
  gemeldet.add(text)
  console.warn(`[attrappe] ${text}`)
}
/** Etwas, das die Attrappe nicht kennt: jedes Mal mit Methode und Pfad melden, damit Lücken auffallen. */
const unbekannt = (was) => console.warn(`[attrappe] UNBEKANNT ${anfrage} – ${was}`)

/** Zeilen einer Tabelle oder Sicht; unbekannte Namen: leere Liste und eine Meldung auf der Konsole. */
function zeilenVon(schema, tabelle) {
  if (schema === 'crm' && SICHTEN[tabelle]) return SICHTEN[tabelle]()
  const zeilen = db[schema]?.[tabelle]
  if (zeilen) return zeilen
  unbekannt(`Tabelle ${schema}.${tabelle}, leere Liste geliefert`)
  return []
}

// ══ PostgREST-Maschine ═════════════════════════════════════════════════════════════════════════════════════════
/** An `trenner` teilen – aber nicht innerhalb von Klammern oder Anführungszeichen. */
function teileOben(text, trenner = ',') {
  const teile = []
  let tiefe = 0
  let inAnf = false
  let akt = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inAnf) {
      akt += c
      if (c === '\\' && i + 1 < text.length) akt += text[++i]
      else if (c === '"') inAnf = false
      continue
    }
    if (c === '"') inAnf = true
    else if (c === '(') tiefe++
    else if (c === ')') tiefe--
    if (c === trenner && tiefe === 0) {
      teile.push(akt)
      akt = ''
    } else akt += c
  }
  if (akt !== '' || teile.length) teile.push(akt)
  return teile
}

/** `select=a, b:c, rel!inner(x, y(z))` → Baum aus Spalten, Stern und Bezügen. */
function parseSelect(text) {
  return teileOben(text ?? '*')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((teil) => {
      const bezug = /^(?:(\w+):)?(\w+)((?:!\w+)*)\((.*)\)$/s.exec(teil)
      if (bezug)
        return {
          art: 'bezug',
          alias: bezug[1] ?? bezug[2],
          name: bezug[2],
          inner: bezug[3].split('!').includes('inner'),
          felder: parseSelect(bezug[4]),
        }
      if (teil === '*') return { art: 'stern' }
      const spalte = /^(?:(\w+):(?!:))?(\w+)(?:::\w+)?$/.exec(teil)
      return spalte
        ? { art: 'spalte', alias: spalte[1] ?? spalte[2], name: spalte[2] }
        : { art: 'spalte', alias: teil, name: teil }
    })
}

/** Fremdschlüssel-Spalte, die auf eine Tabelle zeigt. */
const FK = {
  leads: 'lead_id',
  companies: 'company_id',
  sequences: 'sequence_id',
  sequence_steps: 'step_id',
  templates: 'template_id',
  tags: 'tag_id',
  mail_kampagnen: 'kampagne_id',
  mail_postfaecher: 'postfach_id',
  mail_schritte: 'schritt_id',
  okr_ziele: 'ziel_id',
  okr_ergebnisse: 'ergebnis_id',
}
/** Bezüge „zu einem“ (Kind trägt den Fremdschlüssel); alles andere ist „zu vielen“ über FK[Eltern]. */
const ZU_EINEM = new Set([
  'leads>companies',
  'activities>leads',
  'calls>leads',
  'emails>leads',
  'enrollments>leads',
  'enrollments>sequences',
  'linkedin_connections>leads',
  'mail_empfaenger>leads',
  'meetings>leads',
  'tasks>leads',
  'sequence_steps>templates',
])

function bezugWert(schema, eltern, zeile, feld, bedingungen, pfad) {
  const eins = ZU_EINEM.has(`${eltern}>${feld.name}`)
  let kinder = zeilenVon(schema, feld.name)
  if (eins) kinder = kinder.filter((k) => k.id === zeile[FK[feld.name]])
  else {
    const fk = FK[eltern]
    if (!fk) unbekannt(`Bezug ${eltern} → ${feld.name}, leer geliefert`)
    kinder = fk ? kinder.filter((k) => k[fk] === zeile.id) : []
  }
  const eigene = bedingungen.filter((b) => b.pfad === pfad)
  kinder = kinder.filter((k) => eigene.every((b) => pruefe(b.bedingung, k) === true))
  const fertig = []
  for (const k of kinder) {
    const p = projiziere(schema, feld.name, k, feld.felder, bedingungen, pfad)
    if (p) fertig.push(p)
  }
  return eins ? (fertig[0] ?? null) : fertig
}

/** Zeile → Antwort-Objekt nach `select`; `null`, wenn ein `!inner`-Bezug leer ist (die Zeile fällt dann weg). */
function projiziere(schema, tabelle, zeile, felder, bedingungen = [], pfad = '') {
  const aus = {}
  for (const f of felder) {
    if (f.art === 'stern') Object.assign(aus, zeile)
    else if (f.art === 'spalte') aus[f.alias] = zeile[f.name] ?? null
    else {
      const wert = bezugWert(schema, tabelle, zeile, f, bedingungen, pfad ? `${pfad}.${f.name}` : f.name)
      if (f.inner && (wert === null || (Array.isArray(wert) && wert.length === 0))) return null
      aus[f.alias] = wert
    }
  }
  return aus
}

function parseBedingung(spalte, ausdruck) {
  let rest = ausdruck
  let nicht = false
  if (rest.startsWith('not.')) {
    nicht = true
    rest = rest.slice(4)
  }
  const p = rest.indexOf('.')
  const op = (p < 0 ? rest : rest.slice(0, p)).replace(/\(.*\)$/, '')
  return { art: 'bed', spalte, op, wert: p < 0 ? '' : rest.slice(p + 1), nicht }
}

/** `or=(a.eq.1,and(b.gt.2,c.is.null))` → Baum. */
function parseLogik(art, inhalt, nicht) {
  const innen = inhalt.trim().replace(/^\(/, '').replace(/\)$/, '')
  const teile = teileOben(innen).map((roh) => {
    const t = roh.trim()
    const verschachtelt = /^(not\.)?(and|or)(\(.*\))$/s.exec(t)
    if (verschachtelt) return parseLogik(verschachtelt[2], verschachtelt[3], !!verschachtelt[1])
    const p = t.indexOf('.')
    return parseBedingung(t.slice(0, p), t.slice(p + 1))
  })
  return { art, teile, nicht }
}

const ZEIT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/
const zeitWert = (s) => (typeof s === 'string' && ZEIT.test(s) && !Number.isNaN(Date.parse(s)) ? Date.parse(s) : null)
const ohneAnf = (s) => (/^".*"$/s.test(s) ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s)

/** Vergleich zweier Werte gleichen Typs (für Filter und Sortierung). */
function vergleiche(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  const za = zeitWert(a)
  const zb = zeitWert(b)
  if (za !== null && zb !== null) return za - zb
  const sa = typeof a === 'string' ? a : JSON.stringify(a)
  const sb = typeof b === 'string' ? b : JSON.stringify(b)
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

/** Filterwert (Text aus der Adresse) in den Typ des Zeilenwerts bringen. */
function alsTyp(vorbild, text) {
  if (typeof vorbild === 'number') return Number(text)
  if (typeof vorbild === 'boolean') return text === 'true'
  return ohneAnf(text)
}

const liste = (text) =>
  teileOben(text.trim().replace(/^[({]/, '').replace(/[)}]$/, ''))
    .map((x) => ohneAnf(x.trim()))
    .filter((x) => x !== '')

function wieMuster(muster, ohneGross) {
  const re = ohneAnf(muster)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[*%]/g, '.*')
    .replace(/_/g, '.')
  return new RegExp(`^${re}$`, ohneGross ? 'is' : 's')
}

/** Ein Operator auf einem Wert: true, false oder null (= unbekannt, wie SQL bei NULL). */
function operator(wert, op, text, zeile) {
  if (op === 'is') {
    if (text === 'null') return wert == null
    if (text === 'true' || text === 'false') return wert === (text === 'true')
    return null
  }
  if (['fts', 'plfts', 'phfts', 'wfts'].includes(op)) {
    // Volltextsuche: hier schlicht „alle Wörter kommen irgendwo in den Textfeldern der Zeile vor“
    const heu = Object.values(zeile)
      .filter((v) => typeof v === 'string')
      .join(' ')
      .toLowerCase()
    return ohneAnf(text)
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((w) => heu.includes(w))
  }
  if (wert == null) return null
  switch (op) {
    case 'eq':
      return vergleiche(wert, alsTyp(wert, text)) === 0
    case 'neq':
      return vergleiche(wert, alsTyp(wert, text)) !== 0
    case 'gt':
      return vergleiche(wert, alsTyp(wert, text)) > 0
    case 'gte':
      return vergleiche(wert, alsTyp(wert, text)) >= 0
    case 'lt':
      return vergleiche(wert, alsTyp(wert, text)) < 0
    case 'lte':
      return vergleiche(wert, alsTyp(wert, text)) <= 0
    case 'in':
      return liste(text).some((x) => vergleiche(wert, alsTyp(wert, x)) === 0)
    case 'like':
      return wieMuster(text, false).test(String(wert))
    case 'ilike':
      return wieMuster(text, true).test(String(wert))
    case 'match':
      return new RegExp(ohneAnf(text)).test(String(wert))
    case 'imatch':
      return new RegExp(ohneAnf(text), 'i').test(String(wert))
    case 'cs':
      return Array.isArray(wert) && liste(text).every((x) => wert.map(String).includes(x))
    case 'cd':
      return Array.isArray(wert) && wert.every((x) => liste(text).includes(String(x)))
    case 'ov':
      return Array.isArray(wert) && liste(text).some((x) => wert.map(String).includes(x))
    default:
      unbekannt(`Filter-Operator „${op}“, als erfüllt gewertet`)
      return true
  }
}

function pruefe(b, zeile) {
  let r
  if (b.art === 'bed') r = operator(zeile[b.spalte], b.op, b.wert, zeile)
  else {
    const werte = b.teile.map((t) => pruefe(t, zeile))
    if (b.art === 'and') r = werte.includes(false) ? false : werte.includes(null) ? null : true
    else r = werte.includes(true) ? true : werte.includes(null) ? null : false
  }
  return b.nicht && r !== null ? !r : r
}

const KEIN_FILTER = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

/** Query-Parameter → Bedingungen der Tabelle selbst (pfad '') und der eingebetteten Bezüge (pfad 'rel' / 'rel.rel'). */
function parseFilter(params) {
  const bedingungen = []
  for (const [key, wert] of params) {
    if (KEIN_FILTER.has(key)) continue
    const teile = key.split('.')
    const letzter = teile.pop()
    if (['order', 'limit', 'offset'].includes(letzter) && teile.length) continue
    let pfad = teile.join('.')
    let bedingung
    if (letzter === 'and' || letzter === 'or') {
      let nicht = false
      if (teile[teile.length - 1] === 'not') {
        nicht = true
        teile.pop()
        pfad = teile.join('.')
      }
      bedingung = parseLogik(letzter, wert, nicht)
    } else bedingung = parseBedingung(letzter, wert)
    bedingungen.push({ pfad, bedingung })
  }
  return bedingungen
}

function parseOrder(text) {
  if (!text) return []
  return teileOben(text).map((t) => {
    const [spalte, ...rest] = t.trim().split('.')
    return {
      spalte,
      ab: rest.includes('desc'),
      nulls: rest.includes('nullsfirst') ? 'first' : rest.includes('nullslast') ? 'last' : null,
    }
  })
}

/** Sortierung wie Postgres: NULL zuletzt bei aufsteigend, zuerst bei absteigend – außer es steht anders da. */
function sortiere(zeilen, ordnung) {
  if (!ordnung.length) return zeilen
  return zeilen
    .map((z, i) => [z, i])
    .sort(([a, i], [b, j]) => {
      for (const o of ordnung) {
        const x = a[o.spalte]
        const y = b[o.spalte]
        if (x == null || y == null) {
          if (x == null && y == null) continue
          const nullZuerst = o.nulls ? o.nulls === 'first' : o.ab
          return (x == null ? -1 : 1) * (nullZuerst ? 1 : -1)
        }
        const c =
          typeof x === 'string' && typeof y === 'string' && zeitWert(x) === null
            ? x.localeCompare(y, 'de')
            : vergleiche(x, y)
        if (c !== 0) return o.ab ? -c : c
      }
      return i - j
    })
    .map(([z]) => z)
}

/** Ausschnitt aus `offset`/`limit` oder dem Range-Header. */
function ausschnitt(params, kopf) {
  const off = params.get('offset')
  const lim = params.get('limit')
  if (off !== null || lim !== null) {
    const von = Number(off ?? 0)
    return { von, bis: lim === null ? Infinity : von + Number(lim) - 1 }
  }
  const m = /^(\d+)-(\d*)$/.exec(kopf.range ?? '')
  if (m) return { von: Number(m[1]), bis: m[2] === '' ? Infinity : Number(m[2]) }
  return { von: 0, bis: Infinity }
}

const klon = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

/** Die Zeilen, auf die die Filter der Adresse zutreffen (ohne Bezüge). */
function gefiltert(schema, tabelle, bedingungen) {
  const eigene = bedingungen.filter((b) => b.pfad === '')
  return zeilenVon(schema, tabelle).filter((z) => eigene.every((b) => pruefe(b.bedingung, z) === true))
}

function nurLesbar(schema, tabelle) {
  if (schema === 'crm' && SICHTEN[tabelle])
    throw new ApiFehler(405, {
      code: '42809',
      details: null,
      hint: null,
      message: `Die Attrappe schreibt nicht in die Sicht ${tabelle}`,
    })
  if (!db[schema]) db[schema] = {}
  if (!db[schema][tabelle]) {
    unbekannt(`Tabelle ${schema}.${tabelle}, für das Schreiben angelegt`)
    db[schema][tabelle] = []
  }
  return db[schema][tabelle]
}

function fuegeEin(schema, tabelle, eingabe, ctx, konflikt) {
  const zeilen = nurLesbar(schema, tabelle)
  const regel = regelVon(schema, tabelle)
  const schluessel = konflikt?.spalten ?? regel.pk
  const neu = { ...regel.neu(ctx), ...klon(eingabe) }
  const alt = schluessel.every((s) => neu[s] != null)
    ? zeilen.find((z) => schluessel.every((s) => z[s] === neu[s]))
    : undefined
  if (alt) {
    if (konflikt?.art === 'ignore') return null
    if (konflikt?.art === 'merge') return aendere(schema, tabelle, alt, eingabe, ctx)
    throw new ApiFehler(409, {
      code: '23505',
      details: `Key (${schluessel.join(', ')}) already exists.`,
      hint: null,
      message: `duplicate key value violates unique constraint "${tabelle}_pkey"`,
    })
  }
  regel.schreiben?.(neu, null, ctx)
  zeilen.push(neu)
  return neu
}

function aendere(schema, tabelle, alt, patch, ctx) {
  const regel = regelVon(schema, tabelle)
  const neu = { ...alt, ...klon(patch) }
  regel.schreiben?.(neu, alt, ctx)
  for (const k of Object.keys(alt)) if (!(k in neu)) delete alt[k]
  Object.assign(alt, neu)
  return alt
}

function loesche(tabelle, passt, ctx, schema = 'crm') {
  const zeilen = db[schema]?.[tabelle]
  if (!zeilen) return []
  const weg = zeilen.filter(passt)
  if (!weg.length) return weg
  db[schema][tabelle] = zeilen.filter((z) => !weg.includes(z))
  const regel = regelVon(schema, tabelle)
  for (const z of weg) regel.geloescht?.(z, ctx)
  return weg
}

/** Wünsche aus dem Prefer-Header. */
function wuensche(kopf) {
  const p = String(kopf.prefer ?? '')
  return {
    zurueck: /return=representation/.test(p),
    zaehlen: /count=(exact|planned|estimated)/.test(p),
    konflikt: /resolution=merge-duplicates/.test(p)
      ? 'merge'
      : /resolution=ignore-duplicates/.test(p)
        ? 'ignore'
        : null,
  }
}

const EIN_OBJEKT = 'application/vnd.pgrst.object+json'
const nichtEine = (n) =>
  new ApiFehler(406, {
    code: 'PGRST116',
    details: `The result contains ${n} rows`,
    hint: null,
    message: 'Cannot coerce the result to a single JSON object',
  })

/** /rest/v1/<tabelle> – GET, HEAD, POST, PATCH, DELETE. */
function rest(req, tabelle, params, koerper, ctx) {
  const schema = ctx.schema
  const w = wuensche(req.headers)
  const einObjekt = String(req.headers.accept ?? '').includes(EIN_OBJEKT)
  const felder = parseSelect(params.get('select'))
  const bedingungen = parseFilter(params)
  const zeigen = (zeilen) => zeilen.map((z) => projiziere(schema, tabelle, z, felder, bedingungen)).filter(Boolean)

  if (req.method === 'GET' || req.method === 'HEAD') {
    // erst sortieren (auch nach Spalten, die nicht im select stehen), dann auf die gewünschten Felder abbilden
    const alle = zeigen(sortiere(gefiltert(schema, tabelle, bedingungen), parseOrder(params.get('order'))))
    const { von, bis } = ausschnitt(params, req.headers)
    const seite = alle.slice(von, bis === Infinity ? undefined : bis + 1)
    const gesamt = w.zaehlen ? alle.length : '*'
    const kopf = { 'Content-Range': seite.length ? `${von}-${von + seite.length - 1}/${gesamt}` : `*/${gesamt}` }
    if (einObjekt) {
      if (seite.length !== 1) throw nichtEine(seite.length)
      return { status: 200, kopf, daten: seite[0] }
    }
    return { status: 200, kopf, daten: req.method === 'HEAD' ? undefined : seite }
  }

  let betroffen
  let status = 200
  if (req.method === 'POST') {
    const eingaben = Array.isArray(koerper) ? koerper : [koerper ?? {}]
    const konflikt = w.konflikt
      ? {
          art: w.konflikt,
          spalten: params
            .get('on_conflict')
            ?.split(',')
            .map((s) => s.trim()),
        }
      : null
    betroffen = eingaben.map((e) => fuegeEin(schema, tabelle, e, ctx, konflikt)).filter(Boolean)
    status = 201
  } else if (req.method === 'PATCH') {
    nurLesbar(schema, tabelle)
    const treffer = gefiltert(schema, tabelle, bedingungen)
    if (einObjekt && treffer.length !== 1) throw nichtEine(treffer.length)
    betroffen = treffer.map((z) => aendere(schema, tabelle, z, koerper ?? {}, ctx))
  } else if (req.method === 'DELETE') {
    nurLesbar(schema, tabelle)
    const treffer = gefiltert(schema, tabelle, bedingungen)
    if (einObjekt && treffer.length !== 1) throw nichtEine(treffer.length)
    betroffen = loesche(tabelle, (z) => treffer.includes(z), ctx, schema)
  } else throw new ApiFehler(405, { code: 'PGRST117', details: null, hint: null, message: 'Unsupported HTTP method' })

  if (!w.zurueck) return { status: req.method === 'POST' ? 201 : 204 }
  const zeilen = zeigen(betroffen)
  const kopf = { 'Content-Range': zeilen.length ? `0-${zeilen.length - 1}/*` : '*/*' }
  if (einObjekt) {
    if (zeilen.length !== 1) throw nichtEine(zeilen.length)
    return { status, kopf, daten: zeilen[0] }
  }
  return { status, kopf, daten: zeilen }
}

// ══ Funktionen (RPC) ═══════════════════════════════════════════════════════════════════════════════════════════
const gekuerzt = (v) => (typeof v === 'string' ? v.trim() : '')

const RPC = {
  ping: () => 'pong',

  /** Migration 20261203100037: neue Karte in „Angeschrieben“; gleiche Fehlertexte wie die Datenbank. */
  board_karte_anlegen(p, ctx) {
    const vor = gekuerzt(p.p_vorname) || null
    const nach = gekuerzt(p.p_nachname) || null
    const url = gekuerzt(p.p_linkedin_url) || null
    if (!vor && !nach) throw ausnahme('Bitte einen Namen eingeben')
    const norm = normLinkedin(url)
    if (url && !norm) throw ausnahme('Das ist kein LinkedIn-Profil-Link – er muss linkedin.com/in/… enthalten')
    const owner = p.p_owner ?? ctx.uid
    if (!db.public.members.some((m) => m.user_id === owner)) throw ausnahme('Unbekannte Person')
    const leitfaden = p.p_leitfaden ?? null
    if (leitfaden && !db.crm.templates.some((t) => t.id === leitfaden))
      throw ausnahme('Diesen Leitfaden gibt es nicht mehr')
    const angeschrieben = p.p_angeschrieben ?? null
    if (angeschrieben && angeschrieben > berlinTag()) throw ausnahme('Der Tag des Anschreibens liegt in der Zukunft')
    if (norm && db.crm.sperrliste.some((s) => s.linkedin_url_norm === norm))
      throw ausnahme('Diese Person steht auf der Sperrliste')
    const anrede = p.p_anrede ?? 'neutral'
    const followup = p.p_followup ?? null
    const antwort = (status, l) => ({ status, lead_id: l.id, liste: l.board_liste, owner_id: l.owner_id })

    const da = norm ? db.crm.leads.find((l) => l.linkedin_url_norm === norm) : null
    if (da) {
      if (da.do_not_contact) throw ausnahme('Diese Person hat der Kontaktaufnahme widersprochen')
      if (da.board_liste != null && da.deleted_at == null) return antwort('schon_da', da)
      // schon gespeichert (alter Lead oder entfernte Karte): kommt aufs Board, alte Felder bleiben
      const patch = {
        board_liste: 'angeschrieben',
        deleted_at: null,
        owner_id: owner,
        first_name: vor ?? da.first_name,
        last_name: nach ?? da.last_name,
        salutation: anrede !== 'neutral' ? anrede : da.salutation,
        board_leitfaden_id: leitfaden ?? da.board_leitfaden_id,
        board_followup_am: followup,
        board_angeschrieben_am: angeschrieben ?? berlinTag(),
      }
      return antwort('uebernommen', aendere('crm', 'leads', da, patch, ctx))
    }
    const neu = fuegeEin(
      'crm',
      'leads',
      {
        first_name: vor,
        last_name: nach,
        salutation: anrede,
        linkedin_url: url,
        owner_id: owner,
        created_by: ctx.uid,
        board_liste: 'angeschrieben',
        board_leitfaden_id: leitfaden,
        board_followup_am: followup,
        board_angeschrieben_am: angeschrieben,
      },
      ctx,
    )
    return antwort('neu', neu)
  },

  /** crm.set_counter: Tageszähler setzen (oder mit p_delta dazuzählen), nie unter 0. */
  set_counter(p, ctx) {
    const schluessel = {
      member_id: p.p_member_id ?? ctx.uid,
      date: p.p_date ?? berlinTag(),
      metric: p.p_metric,
      period: 'tag',
    }
    const wert = Math.trunc(Number(p.p_value) || 0)
    const alt = db.crm.daily_counters.find((c) => Object.entries(schluessel).every(([k, v]) => c[k] === v))
    if (alt)
      return aendere(
        'crm',
        'daily_counters',
        alt,
        { value: Math.max(p.p_delta ? alt.value + wert : wert, 0), updated_by: ctx.uid },
        ctx,
      )
    return fuegeEin(
      'crm',
      'daily_counters',
      { ...schluessel, value: Math.max(wert, 0), source: 'manuell', updated_by: ctx.uid },
      ctx,
    )
  },

  /** Migration 20261126100032: +n bucht auf heute, −n nimmt vom jüngsten Eintrag weg; Rückgabe = Summe der Person. */
  okr_zaehlen(p, ctx) {
    const member = p.p_member ?? ctx.uid
    const delta = Math.trunc(Number(p.p_delta ?? 1))
    if (!member) throw ausnahme('Unbekannte Person')
    if (!db.crm.okr_ergebnisse.some((e) => e.id === p.p_ergebnis))
      throw ausnahme('Dieses Key Result gibt es nicht mehr')
    const meine = () => db.crm.okr_eintraege.filter((e) => e.ergebnis_id === p.p_ergebnis && e.member_id === member)
    if (delta > 0) {
      const heute = berlinTag()
      const da = meine().find((e) => e.tag === heute)
      if (da) aendere('crm', 'okr_eintraege', da, { wert: da.wert + delta, updated_by: ctx.uid }, ctx)
      else
        fuegeEin('crm', 'okr_eintraege', { ergebnis_id: p.p_ergebnis, member_id: member, tag: heute, wert: delta }, ctx)
    } else if (delta < 0) {
      let rest = -delta
      for (const e of meine().sort((a, b) => (a.tag < b.tag ? 1 : -1))) {
        if (rest <= 0) break
        if (e.wert <= rest) {
          rest -= e.wert
          loesche('okr_eintraege', (x) => x === e, ctx)
        } else {
          aendere('crm', 'okr_eintraege', e, { wert: e.wert - rest, updated_by: ctx.uid }, ctx)
          rest = 0
        }
      }
    }
    return meine().reduce((s, e) => s + e.wert, 0)
  },

  /** Migration 20261126100032: Monatsziele samt Key Results kopieren (ohne Fortschritt, ohne To-dos). */
  okr_monat_uebernehmen(p, ctx) {
    const von = monatsErster(p.p_von)
    const nach = monatsErster(p.p_nach)
    if (von === nach) throw ausnahme('Das ist derselbe Monat')
    if (db.crm.okr_ziele.some((z) => z.ebene === 'monat' && z.von === nach))
      throw ausnahme('In diesem Monat gibt es schon Ziele')
    const quelle = db.crm.okr_ziele
      .filter((z) => z.ebene === 'monat' && z.von === von)
      .sort((a, b) => a.position - b.position || vergleiche(a.created_at, b.created_at))
    for (const z of quelle) {
      const neu = fuegeEin(
        'crm',
        'okr_ziele',
        { titel: z.titel, ebene: 'monat', von: nach, bis: monatsLetzter(nach), position: z.position },
        ctx,
      )
      for (const e of db.crm.okr_ergebnisse.filter((x) => x.ziel_id === z.id)) {
        const { titel, zielwert, takt, je_person, quelle: q, faktor, einheit, position } = e
        fuegeEin(
          'crm',
          'okr_ergebnisse',
          { ziel_id: neu.id, titel, zielwert, takt, je_person, quelle: q, faktor, einheit, position },
          ctx,
        )
      }
    }
    return quelle.length
  },

  /** Einstellungen › Export: alle Tabellen als ein Dokument. */
  export_backup: () => ({
    exported_at: jetzt(),
    version: 1,
    tables: { ...klon(db.crm), members: klon(db.public.members) },
  }),

  // ── E-Mail-Bereich: gerade so viel, dass Anlegen und Ansehen klappt – versendet wird nichts ──────────────────
  mail_kampagne_pruefen: () => [],
  mail_abmelden: () => true,
  mail_antworten: () => null,
  mail_platzierung_starten: () => null,

  mail_kampagne_speichern(p0, ctx) {
    const p = p0.p ?? {}
    let k = p.id
      ? db.crm.mail_kampagnen.find((x) => x.id === p.id)
      : fuegeEin('crm', 'mail_kampagnen', { name: gekuerzt(p.name) }, ctx)
    if (!k) throw ausnahme('Kampagne nicht gefunden')
    const patch = {}
    if (gekuerzt(p.name)) patch.name = gekuerzt(p.name)
    for (const f of [
      'zeitplan',
      'tageslimit',
      'neue_pro_tag',
      'stopp_firma',
      'abmelde_satz',
      'abmelde_kopf',
      'datenschutz_satz',
      'bounce_schutz',
    ])
      if (p[f] != null) patch[f] = p[f]
    if ('notiz' in p) patch.notiz = gekuerzt(p.notiz) || null
    k = aendere('crm', 'mail_kampagnen', k, patch, ctx)
    if (Array.isArray(p.postfaecher)) {
      loesche('mail_kampagne_postfaecher', (x) => x.kampagne_id === k.id, ctx)
      for (const postfach_id of p.postfaecher)
        fuegeEin('crm', 'mail_kampagne_postfaecher', { kampagne_id: k.id, postfach_id }, ctx)
    }
    if (Array.isArray(p.schritte)) {
      loesche('mail_schritte', (s) => s.kampagne_id === k.id, ctx)
      p.schritte.forEach((s, position) => {
        const schritt = fuegeEin(
          'crm',
          'mail_schritte',
          { kampagne_id: k.id, position, wartetage: s.wartetage ?? 3, im_thread: s.im_thread ?? true },
          ctx,
        )
        for (const v of s.varianten ?? [])
          fuegeEin(
            'crm',
            'mail_varianten',
            {
              schritt_id: schritt.id,
              kennung: v.kennung,
              betreff: v.betreff ?? '',
              text: v.text ?? '',
              aktiv: v.aktiv ?? true,
            },
            ctx,
          )
      })
    }
    return k.id
  },

  mail_kampagne_status(p, ctx) {
    const k = db.crm.mail_kampagnen.find((x) => x.id === p.p_kampagne)
    if (!k) throw ausnahme('Kampagne nicht gefunden')
    const patch = { status: p.p_status }
    if (p.p_status === 'aktiv') patch.gestartet_at = k.gestartet_at ?? jetzt()
    if (p.p_status === 'beendet') patch.beendet_at = jetzt()
    return aendere('crm', 'mail_kampagnen', k, patch, ctx)
  },

  mail_empfaenger_hinzufuegen(p, ctx) {
    const ergebnis = { neu: 0, ohne_adresse: 0, gesperrt: 0 }
    const schon = db.crm.mail_empfaenger.filter((e) => e.kampagne_id === p.p_kampagne)
    let nr = schon.reduce((m, e) => Math.max(m, e.nr), 0)
    for (const leadId of p.p_leads ?? []) {
      const l = db.crm.leads.find((x) => x.id === leadId)
      if (!l?.email) ergebnis.ohne_adresse++
      else if (l.do_not_contact) ergebnis.gesperrt++
      else if (!schon.some((e) => e.lead_id === leadId)) {
        fuegeEin(
          'crm',
          'mail_empfaenger',
          {
            kampagne_id: p.p_kampagne,
            lead_id: leadId,
            email: l.email,
            nr: ++nr,
            status: 'wartend',
            schritt: 0,
            versuche: 0,
            variablen: {},
            abmelde_token: neueId(),
            hinzugefuegt_von: ctx.uid,
            postfach_id: null,
            stopp_grund: null,
            gestartet_at: null,
            beantwortet_at: null,
            letzter_versand_at: null,
            naechster_versand_at: null,
          },
          ctx,
        )
        ergebnis.neu++
      }
    }
    return ergebnis
  },

  mail_postfach_speichern(p0, ctx) {
    const p = p0.p ?? {}
    const alt = p.id ? db.crm.mail_postfaecher.find((x) => x.id === p.id) : null
    const zeile = alt ? aendere('crm', 'mail_postfaecher', alt, p, ctx) : fuegeEin('crm', 'mail_postfaecher', p, ctx)
    return { id: zeile.id }
  },
}

/** Funktionen des alten CRM, die es in der Attrappe nicht gibt: deutsche Fehlermeldung statt „nicht gefunden“. */
const RPC_OHNE = new Set([
  'complete_step',
  'snooze_step',
  'snooze_task',
  'complete_task',
  'log_reply',
  'log_call',
  'log_request',
  'mark_accepted',
  'transfer_lead',
  'release_lead',
  'enroll',
  'import_leads',
  'undo_import',
  'import_sheet_kpis',
  'import_sheet_leads',
  'undo_activity',
  'set_wiedervorlage',
  'import_templates',
  'log_outbound',
  'set_reply_label',
])

function rpc(req, name, params, koerper, ctx) {
  const fn = RPC[name]
  if (!fn) {
    if (RPC_OHNE.has(name)) {
      unbekannt('Funktion des alten CRM ohne Nachbau')
      throw ausnahme('Das kann die Attrappe nicht – diese Funktion gibt es nur in der echten Datenbank')
    }
    unbekannt('diese Funktion gibt es hier nicht')
    throw new ApiFehler(404, {
      code: 'PGRST202',
      details: null,
      hint: null,
      message: `Could not find the function ${ctx.schema}.${name} in the schema cache`,
    })
  }
  const argumente = req.method === 'GET' || req.method === 'HEAD' ? Object.fromEntries(params) : (koerper ?? {})
  const daten = fn(argumente, ctx)
  return { status: 200, daten: daten === undefined ? null : daten }
}

// ══ Auth ═══════════════════════════════════════════════════════════════════════════════════════════════════════
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN_SEKUNDEN = 3600
let sitzungNr = 0

const authFehler = (status, error_code, msg) => new ApiFehler(status, { code: status, error_code, msg })

function benutzer(m) {
  return {
    id: m.user_id,
    aud: 'authenticated',
    role: 'authenticated',
    email: m.email,
    email_confirmed_at: m.created_at,
    confirmed_at: m.created_at,
    last_sign_in_at: jetzt(),
    phone: '',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { display_name: m.display_name },
    identities: [],
    created_at: m.created_at,
    updated_at: m.created_at,
    is_anonymous: false,
  }
}

/** Sitzung wie von GoTrue: JWT-förmiges Token (sub, exp, role) – die Signatur ist ein fester Text, niemand prüft sie. */
function sitzung(m) {
  const iat = Math.floor(Date.now() / 1000)
  const nr = ++sitzungNr
  const payload = {
    iss: `http://${HOST}:${PORT}/auth/v1`,
    sub: m.user_id,
    aud: 'authenticated',
    exp: iat + TOKEN_SEKUNDEN,
    iat,
    email: m.email,
    phone: '',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { display_name: m.display_name },
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: 'password', timestamp: iat }],
    session_id: feste('5e550000', nr),
    is_anonymous: false,
  }
  const signatur = Buffer.from('attrappe-ohne-echte-signatur').toString('base64url')
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.${signatur}`,
    token_type: 'bearer',
    expires_in: TOKEN_SEKUNDEN,
    expires_at: iat + TOKEN_SEKUNDEN,
    refresh_token: `attrappe.${db.public.members.indexOf(m)}.${nr}`,
    user: benutzer(m),
  }
}

/** Mitglied aus dem Bearer-Token (`sub`); der Publishable Key ist kein JWT → null. */
function mitgliedAus(req) {
  const m = /^Bearer\s+[\w-]+\.([\w-]+)\.[\w-]*$/.exec(String(req.headers.authorization ?? ''))
  if (!m) return null
  try {
    const { sub } = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
    return db.public.members.find((x) => x.user_id === sub) ?? null
  } catch {
    return null
  }
}

function auth(req, pfad, params, koerper) {
  if (pfad === 'token' && req.method === 'POST') {
    const art = params.get('grant_type')
    if (art === 'password') {
      // Jeder Passcode ab 10 Zeichen meldet an. Wer: der Teil vor dem @ entscheidet (mike… → Mike), sonst die erste Person.
      if (String(koerper?.password ?? '').length < 10)
        throw authFehler(400, 'invalid_credentials', 'Invalid login credentials')
      const lokal = String(koerper?.email ?? '')
        .split('@')[0]
        .toLowerCase()
      const m = db.public.members.find((x) => x.email.split('@')[0] === lokal) ?? db.public.members[0]
      return { status: 200, daten: sitzung(m) }
    }
    if (art === 'refresh_token') {
      const treffer = /^attrappe\.(\d+)\.\d+$/.exec(String(koerper?.refresh_token ?? ''))
      const m = treffer ? db.public.members[Number(treffer[1])] : null
      if (!m) throw authFehler(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
      return { status: 200, daten: sitzung(m) }
    }
    throw authFehler(400, 'invalid_request', `unsupported_grant_type: ${art}`)
  }
  if (pfad === 'user' && (req.method === 'GET' || req.method === 'PUT')) {
    const m = mitgliedAus(req)
    if (!m) throw authFehler(401, 'no_authorization', 'This endpoint requires a valid Bearer token')
    // PUT (Passcode ändern): nichts zu speichern – jeder Passcode ab 10 Zeichen gilt ohnehin
    return { status: 200, daten: benutzer(m) }
  }
  if (pfad === 'logout' && req.method === 'POST') return { status: 204 }
  if (pfad === 'health' || pfad === 'settings')
    return { status: 200, daten: { name: 'Attrappe', external: { email: true }, disable_signup: true } }
  return null
}

// ══ Storage und Edge Functions ═════════════════════════════════════════════════════════════════════════════════
/** Durchsichtiges 1×1-PNG – jede signierte Adresse zeigt darauf (hochgeladene Bilder werden nicht aufbewahrt). */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

function storage(req, pfad) {
  const sign = /^object\/sign\/(.+)$/.exec(pfad)
  if (sign && req.method === 'POST')
    return { status: 200, daten: { signedURL: `/object/sign/${sign[1]}?token=attrappe` } }
  if (/^object\//.test(pfad)) {
    if (req.method === 'GET' || req.method === 'HEAD') return { status: 200, roh: PNG_1X1, typ: 'image/png' }
    const ziel = pfad.replace(/^object\//, '')
    if (req.method === 'POST' || req.method === 'PUT') return { status: 200, daten: { Id: neueId(), Key: ziel } }
    if (req.method === 'DELETE') return { status: 200, daten: { message: 'Successfully deleted' } }
  }
  return null
}

function funktionen(req, pfad) {
  if (req.method !== 'POST') return null
  if (pfad === 'mail-motor/test')
    return {
      status: 200,
      daten: { ok: true, fehler: null, imap: { ok: true, spam: 'Spam', gesendet: 'Gesendet' }, smtp: { ok: true } },
    }
  if (pfad === 'mail-motor/testmail') return { status: 200, daten: { ok: true } }
  return null
}

// ══ Startdaten (alles erfunden) ════════════════════════════════════════════════════════════════════════════════
function saeen() {
  const ctx = { uid: MITGLIED_1, schema: 'crm' }
  const heute = berlinTag()
  const jahr = Number(heute.slice(0, 4))
  const lege = (tabelle, zeile, schema = 'crm') => {
    if (!db[schema][tabelle]) db[schema][tabelle] = []
    return fuegeEin(schema, tabelle, zeile, ctx)
  }

  // ── zwei Mitglieder ──────────────────────────────────────────────────────────────────────────────────────────
  const angelegt = vorStunden(24 * 400)
  lege(
    'members',
    { user_id: MITGLIED_1, email: 'vincent@beispiel.test', display_name: 'Vincent', created_at: angelegt },
    'public',
  )
  lege(
    'members',
    { user_id: MITGLIED_2, email: 'mike@beispiel.test', display_name: 'Mike', created_at: angelegt },
    'public',
  )
  const profil = (member_id, name, plan, budget) =>
    lege('member_profiles', {
      member_id,
      short_name: `${name[0]}B`,
      linkedin_plan: plan,
      weekly_budget: budget,
      daily_target: 20,
      email_address: `${name.toLowerCase()}@beispiel.test`,
      linkedin_url: `https://www.linkedin.com/in/${name.toLowerCase()}-beispiel-attrappe`,
      signature: `Viele Grüße\n${name}\nBeispiel & Co.`,
      // die Profil-Seite nimmt nur Links, die mit https://calendly.com/ beginnen
      calendly_url: `https://calendly.com/beispiel-attrappe/${name.toLowerCase()}`,
      preferences: { kanaele: { linkedin: true, telefon: true, email: true }, realtime_toasts: true },
    })
  profil(MITGLIED_1, 'Vincent', 'sales_navigator', 150)
  profil(MITGLIED_2, 'Mike', 'premium', 100)

  // ── Einstellungen ────────────────────────────────────────────────────────────────────────────────────────────
  const einstellungen = {
    zeitzone: 'Europe/Berlin',
    linkedin: {
      weekly_budget_default: { basic: 100, premium: 150, sales_navigator: 150 },
      daily_target_default: 20,
      warn_at_pct: 90,
      pending_withdraw_days: 21,
      pending_expire_days: 180,
      acceptance_warn_below: 0.2,
      auto_enroll_on_accept: false,
      default_sequence: 'linkedin_standard',
      note_sequence: 'linkedin_vernetzt_ohne_antwort',
      note_variant_share_max: 0.2,
    },
    queue: {
      due_time: '09:00',
      weekdays_only: true,
      snooze_options: ['+1', '+3', 'montag', '+7', 'datum', '+60'],
      snooze_warn_after: 3,
      withdraw_weekday: 5,
      kommend_days: 7,
      sections: ['antworten', 'ueberfaellig', 'heute', 'annahme_pruefen', 'neue_anfragen', 'zurueckziehen', 'kommend'],
    },
    telefon: {
      max_attempts: 5,
      auto_enroll_on_no_answer: false,
      default_sequence: 'telefon_standard',
      busy_retry_minutes: 45,
      callback_default_time: '10:00',
      slots: { A: '09:30-11:30', B: '14:00-16:00', C: '16:00-17:30', D: '08:00-09:30' },
      require_call_basis: true,
    },
    email: {
      sending_enabled: false,
      provider: 'gmail_api',
      max_followups_per_consent: 3,
      consent_max_age_months: 12,
      auto_enroll_after_erstgespraech: false,
      auto_enroll_after_strategiegespraech: false,
      privacy_notice_version: '1.0',
      privacy_url: 'https://beispiel.test/datenschutz',
      objection_sentence:
        'Wenn Sie keine weiteren E-Mails von mir möchten, genügt eine kurze Antwort – dann melde ich mich nicht mehr.',
      send_window: { days: [1, 2, 3, 4, 5], from: '08:00', to: '18:00' },
    },
    langfristig: { default_days: 90, hat_partner_days: 180, nicht_erreicht_days: 30, kein_bedarf_days: 180 },
    kpi_targets: {
      annahme_quote: 0.3,
      antwort_quote: 0.25,
      pitch_quote: 0.3,
      erstgespraech_quote: 0.2,
      connect_rate: 0.25,
      entscheider_quote: 0.5,
      termine_pro_100_anrufe: 3,
      antwortzeit_werktage: 1,
    },
    feiertage: [...feiertage(jahr), ...feiertage(jahr + 1)],
    retention: { anonymize_no_reaction_months: 12, anonymize_contact_months: 36, calls_keep_years: 3 },
  }
  for (const [key, value] of Object.entries(einstellungen)) lege('settings', { key, value })

  // ── Leitfäden: drei sichtbare, ein archivierter, zwei E-Mail-Vorlagen ────────────────────────────────────────
  const vorlage = (n, v, tageAlt) =>
    lege('templates', {
      id: feste('7e3f0000', n),
      created_by: MITGLIED_1,
      created_at: vorStunden(24 * (tageAlt + 20)),
      updated_at: vorStunden(24 * tageAlt),
      ...v,
    })
  const lfErst = vorlage(
    1,
    {
      key: 'li_erstnachricht_solarbetrieb',
      channel: 'linkedin',
      phase: 'eroeffnung',
      name: 'Erstnachricht Solarbetrieb',
      when_to_use: 'Direkt nach der angenommenen Vernetzung.',
      body: 'Hallo [Vorname],\n\ndanke fürs Vernetzen! Ich sehe, dass ihr bei [Firma] viele Anfragen für Photovoltaik bekommt.\n\nWie organisiert ihr im Moment die Nachverfolgung – läuft das noch über Excel und Zettel?\n\nViele Grüße',
    },
    2,
  )
  const lfFollow = vorlage(
    2,
    {
      key: 'li_follow_up_nach_drei_tagen',
      channel: 'linkedin',
      phase: 'follow_up',
      name: 'Follow-up nach drei Tagen',
      when_to_use: 'Wenn auf die Erstnachricht keine Antwort kam.',
      body: 'Hallo [Vorname],\n\nkurze Nachfrage zu meiner Nachricht von neulich: Ist das Thema Angebotsnachverfolgung bei euch gerade aktuell?\n\nWenn nicht, ist das völlig in Ordnung – dann melde ich mich nicht weiter.',
    },
    5,
  )
  const lfGespraech = vorlage(
    3,
    {
      key: 'li_gespraech_vereinbaren',
      channel: 'linkedin',
      phase: 'pitch',
      name: 'Gespräch vereinbaren',
      when_to_use: 'Sobald Interesse da ist.',
      body: 'Hallo [Vorname],\n\ndas klingt, als würde ein kurzer Austausch lohnen. Ich zeige dir in 20 Minuten, wie andere Solar- und Elektrobetriebe mehr Aufträge schaffen – ohne mehr Personal.\n\nPasst dir Dienstag oder Donnerstag am Vormittag?',
    },
    9,
  )
  vorlage(
    4,
    {
      key: 'li_alte_erstnachricht',
      channel: 'linkedin',
      phase: 'eroeffnung',
      name: 'Alte Erstnachricht (nicht mehr benutzt)',
      body: 'Hallo [Vorname],\n\nvielen Dank für die Vernetzung. Darf ich Ihnen kurz vorstellen, was wir tun?',
      archiviert_at: vorStunden(24 * 30),
    },
    30,
  )
  vorlage(
    5,
    {
      key: 'em_nach_erstgespraech',
      channel: 'email',
      phase: 'zusammenfassung',
      name: 'E-Mail nach dem Erstgespräch',
      subject: 'Unser Gespräch – die nächsten Schritte',
      active: true,
      form_of_address: 'sie',
      body: 'Guten Tag [Anrede] [Nachname],\n\nvielen Dank für das Gespräch. Wie besprochen fasse ich die nächsten Schritte kurz zusammen …\n\nViele Grüße',
    },
    12,
  )
  vorlage(
    6,
    {
      key: 'em_angebot_nachfassen',
      channel: 'email',
      phase: 'nachfassen',
      name: 'E-Mail Angebot nachfassen',
      subject: 'Kurze Nachfrage zu unserem Angebot',
      active: true,
      form_of_address: 'sie',
      body: 'Guten Tag [Anrede] [Nachname],\n\nich wollte kurz nachfragen, ob zu unserem Angebot für [Firma] noch Fragen offen sind.\n\nViele Grüße',
    },
    14,
  )
  const leitfaeden = [lfErst.id, lfFollow.id, lfGespraech.id]

  // ── Leads: 34 Karten in fünf Listen, vier Leads ohne Karte ───────────────────────────────────────────────────
  const VORNAMEN = [
    ['Max', 'herr'],
    ['Lena', 'frau'],
    ['Jonas', 'herr'],
    ['Mia', 'frau'],
    ['Paul', 'herr'],
    ['Emma', 'frau'],
    ['Felix', 'herr'],
    ['Hanna', 'frau'],
    ['Tim', 'herr'],
    ['Lea', 'frau'],
    ['Noah', 'herr'],
    ['Clara', 'frau'],
    ['Ben', 'herr'],
    ['Ida', 'frau'],
    ['Jan', 'herr'],
    ['Nora', 'frau'],
    ['Tom', 'herr'],
    ['Eva', 'frau'],
    ['Kai', 'neutral'],
    ['Pia', 'frau'],
  ]
  const NACHNAMEN = [
    'Demo',
    'Testmann',
    'Muster',
    'Beispiel',
    'Probe',
    'Platzhalter',
    'Erfunden',
    'Exempel',
    'Vorlage',
    'Attrappe',
  ]
  const FIRMEN = [
    'Muster Solar GmbH',
    'Beispiel Elektro GmbH',
    'Demo Photovoltaik AG',
    'Testdach Solartechnik GmbH',
    'Probe Energie GmbH',
    'Platzhalter Elektrotechnik',
    'Erfunden Solarbau GmbH',
    'Exempel Dach & Solar',
    'Vorlage Elektroanlagen KG',
    'Attrappe Energiesysteme GmbH',
  ]
  const ORTE = ['Musterstadt', 'Beispielhausen', 'Demodorf', 'Testingen', 'Probstedt']
  const ROLLEN = [
    ['geschaeftsfuehrer', 'Geschäftsführung'],
    ['inhaber', 'Inhaber'],
    ['vertrieb', 'Vertriebsleitung'],
    ['innendienst', 'Büroleitung'],
  ]
  const NOTIZEN = [
    'Hat auf die Erstnachricht freundlich reagiert, möchte erst nach der Messe sprechen.',
    'Zwei Monteurteams, Angebote laufen noch über Excel.',
    'Sucht dringend Entlastung im Büro, Rückruf am Vormittag.',
    'Arbeitet schon mit einem anderen Anbieter, in drei Monaten noch einmal fragen.',
  ]
  const LISTEN = [
    ...Array(14).fill('angeschrieben'),
    ...Array(7).fill('gespraech'),
    ...Array(4).fill('im_geschaeft'),
    ...Array(5).fill('verloren'),
    ...Array(4).fill(null),
    // hinten angehängt, damit die übrigen Karten ihre Namen und IDs behalten
    ...Array(4).fill('wiedervorlage'),
  ]
  // Follow-up-Tag je Karte (Tage ab heute): überfällig, heute, morgen, in 3 Tagen, in 1 Woche – die meisten ohne.
  // „Wiedervorlage“ (ab 34): in rund zwei Monaten; die letzte Karte bekommt den Tag in drei Monaten vom Trigger.
  const FOLLOWUP = { 0: -5, 2: -2, 3: 0, 5: 0, 6: 1, 8: 3, 15: 3, 17: 7, 34: 61, 35: 63, 36: 75 }
  // die nahen Tage genau (überfällig, heute, morgen …), die fernen der Wiedervorlage auf einem Werktag
  const followupAm = (i) => (FOLLOWUP[i] > 14 ? aufWerktag(tagPlus(heute, FOLLOWUP[i])) : tagPlus(heute, FOLLOWUP[i]))
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  LISTEN.forEach((board_liste, i) => {
    const [first_name, salutation] = VORNAMEN[i % VORNAMEN.length]
    const last_name = NACHNAMEN[(i * 3 + Math.floor(i / VORNAMEN.length)) % NACHNAMEN.length]
    const r = zufall(`lead|${i}`)
    const [role, role_title] = ROLLEN[zwischen(r, 0, ROLLEN.length - 1)]
    const stunden = 2 + i * 19 + zwischen(r, 0, 9)
    lege('leads', {
      id: feste('1ead0000', i + 1),
      first_name,
      last_name,
      salutation,
      role,
      role_title,
      company_name: FIRMEN[(i * 7) % FIRMEN.length],
      city: ORTE[i % ORTE.length],
      linkedin_url: `https://www.linkedin.com/in/${slug(first_name)}-${slug(last_name)}-attrappe-${String(i + 1).padStart(2, '0')}`,
      email: i % 3 === 0 ? `${slug(first_name)}.${slug(last_name)}${i + 1}@beispiel.test` : null,
      email_consent_basis: i % 6 === 0 ? 'requested_linkedin' : 'none',
      email_consent_at: i % 6 === 0 ? vorStunden(stunden + 24) : null,
      notes: i % 4 === 1 ? NOTIZEN[Math.floor(i / 4) % NOTIZEN.length] : null,
      // beide Personen, Vincent etwas öfter
      owner_id: i % 2 === 0 || i % 5 === 4 ? MITGLIED_1 : MITGLIED_2,
      created_by: MITGLIED_1,
      board_liste,
      board_seit: board_liste ? vorStunden(stunden) : null,
      board_leitfaden_id: board_liste && i % 4 !== 3 ? leitfaeden[i % leitfaeden.length] : null,
      board_followup_am: i in FOLLOWUP ? followupAm(i) : null,
      // angeschrieben am Tag, an dem die Karte in ihre Liste kam
      board_angeschrieben_am: board_liste ? berlinTag(new Date(Date.now() - stunden * 3_600_000)) : null,
      created_at: vorStunden(stunden + 24 * (3 + (i % 5))),
      updated_at: vorStunden(stunden),
    })
  })
  boardZuege.clear() // die Startkarten sind keine Züge von heute

  // ── Ziele (OKR): Jahr und Quartal ab dem laufenden Monat, zwei Monatsziele; der Folgemonat bleibt leer ───────
  const m0 = monatsErster(heute)
  const ziel = (n, titel, ebene, bis, position) =>
    lege('okr_ziele', { id: feste('0b1e0000', n), titel, ebene, von: m0, bis, position, created_by: MITGLIED_1 }).id
  const ergebnis = (n, ziel_id, titel, zielwert, rest = {}) =>
    lege('okr_ergebnisse', { id: feste('e59e0000', n), ziel_id, titel, zielwert, position: n, ...rest }).id
  const zJahr = ziel(1, '24 zahlende Neukunden in zwölf Monaten', 'jahr', monatsLetzter(heute, 11), 0)
  ergebnis(1, zJahr, 'Zahlende Neukunden', 24, { quelle: 'im_geschaeft' })
  ergebnis(2, zJahr, 'Umsatz', 120000, { quelle: 'im_geschaeft', faktor: 5000, einheit: '€' })
  const zQuartal = ziel(2, 'Sechs Neukunden im Quartal', 'quartal', monatsLetzter(heute, 2), 0)
  ergebnis(3, zQuartal, 'Zahlende Neukunden', 6, { quelle: 'im_geschaeft' })
  ergebnis(4, zQuartal, 'Umsatz', 30000, { quelle: 'im_geschaeft', faktor: 5000, einheit: '€' })
  const zSales = ziel(3, 'Sales', 'monat', monatsLetzter(heute), 0)
  ergebnis(5, zSales, 'DMs senden', 100, { je_person: true, quelle: 'angeschrieben' })
  ergebnis(6, zSales, 'Vernetzungen versenden', 20, { takt: 'tag', je_person: true, quelle: 'vernetzungen_versendet' })
  ergebnis(7, zSales, 'Mails versenden', 3000, { quelle: 'emails_gesendet' })
  const zSelbst = ziel(4, 'Selbstdarstellung', 'monat', monatsLetzter(heute), 1)
  const ePosts = ergebnis(8, zSelbst, 'LinkedIn-Posts', 4, { je_person: true })
  const eArtikel = ergebnis(9, zSelbst, 'Fachartikel', 2, { je_person: true })
  const eVideos = ergebnis(10, zSelbst, 'Referenz-Videos', 2, { je_person: true })
  // ein paar von Hand gezählte Einträge – nie vor dem Monatsersten (am Ersten fallen sie auf heute zusammen)
  const eintrag = (ergebnis_id, member_id, tageHer, wert) => {
    const tag = tagPlus(heute, -tageHer) < m0 ? m0 : tagPlus(heute, -tageHer)
    const da = db.crm.okr_eintraege.find(
      (e) => e.ergebnis_id === ergebnis_id && e.member_id === member_id && e.tag === tag,
    )
    if (da) da.wert += wert
    else lege('okr_eintraege', { ergebnis_id, member_id, tag, wert })
  }
  eintrag(ePosts, MITGLIED_1, 4, 1)
  eintrag(ePosts, MITGLIED_1, 0, 1)
  eintrag(ePosts, MITGLIED_2, 2, 1)
  eintrag(eArtikel, MITGLIED_1, 1, 1)
  eintrag(eVideos, MITGLIED_2, 0, 1)
  const todo = (n, ergebnis_id, text, member_id, erledigt) =>
    lege('okr_todos', {
      id: feste('70d00000', n),
      ergebnis_id,
      text,
      member_id,
      position: n,
      erledigt_at: erledigt ? vorStunden(5) : null,
      created_at: vorStunden(30 - n),
    })
  todo(1, ePosts, 'Drei Themen für die nächsten Posts sammeln', MITGLIED_1, true)
  todo(2, ePosts, 'Beitrag über die Baustelle in Musterstadt schreiben', MITGLIED_2, false)
  todo(3, eArtikel, 'Gliederung für den Fachartikel abstimmen', MITGLIED_1, false)
  todo(4, eVideos, 'Bei der Muster Solar GmbH nach einem Referenz-Video fragen', null, false)

  // ── Feedback: zwei Meldungen, eine mit Antwort ───────────────────────────────────────────────────────────────
  lege('feedback', {
    id: feste('feedbac0', 1),
    member_id: MITGLIED_1,
    art: 'fehler',
    titel: 'Karte springt nach dem Ziehen kurz zurück',
    beschreibung:
      'Wenn ich zwei Karten schnell hintereinander nach „Gespräch vereinbart“ ziehe, springt die erste für einen Moment zurück in „Angeschrieben“.',
    route: '/leads',
    url: 'http://127.0.0.1/leads',
    viewport: '1440×900 @2x',
    user_agent: 'Mozilla/5.0 (Attrappe)',
    app_version: 'dev',
    konsole: [],
    screenshot_path: `${feste('feedbac0', 1)}.png`,
    status: 'erledigt',
    antwort: 'Behoben: Das Board lädt erst neu, wenn kein weiterer Zug mehr unterwegs ist.',
    antwort_at: vorStunden(20),
    created_at: vorStunden(50),
    updated_at: vorStunden(20),
  })
  lege('feedback', {
    id: feste('feedbac0', 2),
    member_id: MITGLIED_2,
    art: 'wunsch',
    titel: 'Follow-up direkt an der Karte ändern',
    beschreibung: 'Ich möchte den Follow-up-Tag direkt an der Karte verschieben können, ohne das Lead-Blatt zu öffnen.',
    route: '/leads',
    url: 'http://127.0.0.1/leads',
    viewport: '390×844 @3x',
    user_agent: 'Mozilla/5.0 (Attrappe)',
    app_version: 'dev',
    konsole: [{ zeit: vorStunden(6), art: 'warn', text: 'Beispielwarnung aus der Attrappe' }],
    status: 'neu',
    created_at: vorStunden(6),
    updated_at: vorStunden(6),
  })

  // ── E-Mail: eine Versand-Domain, zwei Postfächer (Versand und Prüf-Postfach); keine Kampagnen, keine Mails ───
  const geprueft = vorStunden(26)
  const teilOk = { ok: true, wert: null, hinweis: null }
  lege('mail_domains', {
    id: feste('d0a10000', 1),
    domain: 'beispiel-team.test',
    anbieter: 'google',
    zweck: 'versand',
    registriert_am: tagPlus(heute, -75),
    website: 'https://beispiel-team.test',
    dns_geprueft_at: geprueft,
    dns: {
      ok: true,
      geprueft_at: geprueft,
      website_ok: true,
      selector: 'google',
      mx: { ...teilOk, hosts: ['smtp.beispiel-team.test'] },
      spf: teilOk,
      dkim: { ...teilOk, selector: 'google', bits: 2048 },
      dmarc: { ...teilOk, policy: 'quarantine', rua: true },
    },
    created_by: MITGLIED_1,
    created_at: vorStunden(24 * 70),
  })
  lege('mail_postfaecher', {
    id: feste('90570000', 1),
    adresse: 'vincent@beispiel-team.test',
    absender_name: 'Vincent Beispiel',
    member_id: MITGLIED_1,
    anbieter: 'google',
    rolle: 'versand',
    smtp_host: 'smtp.beispiel-team.test',
    smtp_port: 465,
    smtp_sicherheit: 'ssl',
    imap_host: 'imap.beispiel-team.test',
    benutzer: 'vincent@beispiel-team.test',
    signatur: 'Viele Grüße\nVincent',
    tageslimit: 30,
    hochlauf_start: tagPlus(heute, -18),
    status: 'bereit',
    status_at: geprueft,
    abruf_ok_at: vorStunden(1),
    test_ergebnis: { ok: true },
    created_at: vorStunden(24 * 20),
  })
  lege('mail_postfaecher', {
    id: feste('90570000', 2),
    adresse: 'pruefpostfach@beispiel.test',
    absender_name: 'Prüf-Postfach',
    member_id: MITGLIED_2,
    anbieter: 'gmx',
    rolle: 'saat',
    imap_host: 'imap.beispiel.test',
    benutzer: 'pruefpostfach@beispiel.test',
    hochlauf: false,
    status: 'bereit',
    status_at: geprueft,
    abruf_ok_at: vorStunden(1),
    created_at: vorStunden(24 * 20),
  })
}

// ══ HTTP ═══════════════════════════════════════════════════════════════════════════════════════════════════════
function cors(req) {
  return {
    'Access-Control-Allow-Origin': req.headers.origin ?? '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Profile, Content-Location, X-Total-Count',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function lesen(req) {
  return new Promise((fertig, fehler) => {
    const teile = []
    req.on('data', (t) => teile.push(t))
    req.on('end', () => fertig(Buffer.concat(teile)))
    req.on('error', fehler)
  })
}

function verteile(req, url, koerper) {
  const pfad = decodeURIComponent(url.pathname)
  const params = url.searchParams
  let m
  if ((m = /^\/rest\/v1\/rpc\/(\w+)\/?$/.exec(pfad))) return rpc(req, m[1], params, koerper, kontext(req))
  if ((m = /^\/rest\/v1\/(\w+)\/?$/.exec(pfad))) return rest(req, m[1], params, koerper, kontext(req))
  if ((m = /^\/auth\/v1\/(.+?)\/?$/.exec(pfad))) return auth(req, m[1], params, koerper)
  if ((m = /^\/storage\/v1\/(.+)$/.exec(pfad))) return storage(req, m[1])
  if ((m = /^\/functions\/v1\/(.+?)\/?$/.exec(pfad))) return funktionen(req, m[1])
  if (pfad === '/' || pfad === '/rest/v1/' || pfad === '/rest/v1')
    return { status: 200, daten: { name: 'Supabase-Attrappe', hinweis: 'siehe tools/attrappe/LIESMICH.md' } }
  return null
}

/** Wer fragt (aus dem Token; ohne Token die erste Person) und in welchem Schema. */
function kontext(req) {
  const schreibt = !['GET', 'HEAD'].includes(req.method)
  const profil = (schreibt && req.headers['content-profile']) || req.headers['accept-profile'] || 'public'
  return { uid: mitgliedAus(req)?.user_id ?? MITGLIED_1, schema: String(profil) }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`)
  const kopf = cors(req)
  const sende = (status, extra = {}, inhalt) => {
    res.writeHead(status, { ...kopf, ...extra })
    res.end(req.method === 'HEAD' ? undefined : inhalt)
  }
  if (req.method === 'OPTIONS') return sende(204)
  try {
    const roh = await lesen(req)
    let koerper
    if (roh.length && String(req.headers['content-type'] ?? '').includes('json')) {
      try {
        koerper = JSON.parse(roh.toString('utf8'))
      } catch {
        throw new ApiFehler(400, { code: 'PGRST102', details: null, hint: null, message: 'Kein gültiges JSON' })
      }
    }
    anfrage = `${req.method} ${url.pathname}`
    if (LAUT) console.log(`[attrappe] ${req.method} ${url.pathname}${url.search}`)
    const antwort = verteile(req, url, koerper)
    if (!antwort) {
      unbekannt('kein solcher Pfad')
      return sende(
        404,
        { 'Content-Type': 'application/json; charset=utf-8' },
        JSON.stringify({ message: 'Das kennt die Attrappe nicht' }),
      )
    }
    if (antwort.roh)
      return sende(antwort.status, { 'Content-Type': antwort.typ, 'Cache-Control': 'no-store' }, antwort.roh)
    if (antwort.daten === undefined) return sende(antwort.status, antwort.kopf)
    return sende(
      antwort.status,
      { 'Content-Type': 'application/json; charset=utf-8', ...antwort.kopf },
      JSON.stringify(antwort.daten),
    )
  } catch (e) {
    if (e instanceof ApiFehler)
      return sende(e.status, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(e.koerper))
    console.error(`[attrappe] FEHLER ${req.method} ${url.pathname}${url.search}\n`, e)
    return sende(
      500,
      { 'Content-Type': 'application/json; charset=utf-8' },
      JSON.stringify({
        code: 'ATTRAPPE',
        details: null,
        hint: null,
        message: `Fehler in der Attrappe: ${e?.message ?? e}`,
      }),
    )
  }
})

// Realtime: kein WebSocket. Die App meldet den Verbindungsfehler in ihrer Konsole und läuft ohne Live-Abgleich weiter.
server.on('upgrade', (req, socket) => {
  melde(`KEIN REALTIME: WebSocket ${String(req.url).split('?')[0]} abgelehnt (so gewollt)`)
  socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
})

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE')
    console.error(`[attrappe] Port ${PORT} ist belegt – mit ATTRAPPE_PORT=<frei> einen anderen wählen.`)
  else console.error('[attrappe]', e)
  process.exit(1)
})

saeen()
server.listen(PORT, HOST, () => {
  console.log(`[attrappe] Supabase-Attrappe läuft auf http://${HOST}:${PORT} – nur erfundene Daten, alles im Speicher.`)
  console.log(
    `[attrappe] Mitglieder: Vincent ${MITGLIED_1} · Mike ${MITGLIED_2}; jeder Passcode ab 10 Zeichen meldet an.`,
  )
})
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    console.log(`[attrappe] beendet (${signal})`)
    process.exit(0)
  })
