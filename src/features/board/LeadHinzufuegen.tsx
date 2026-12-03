// „Lead hinzufügen“ (25.11.2026): Vorname, Nachname, LinkedIn-Link, Zugehörigkeit (voreingestellt: ich). Die Datenbank
// entscheidet (crm.board_karte_anlegen): neu · übernommen (Person war schon gespeichert) · schon da. Ihre deutschen Fehlertexte
// stehen direkt am Formular. Die Anrede wird aus dem Vornamen geraten und lässt sich im Lead-Blatt korrigieren.
// Der Link wird schon hier geprüft und auf den Profil-Teil gekürzt (lib/url linkedinProfilLink).
// 26.11.2026: dazu der benutzte Leitfaden (freiwillig; der zuletzt gewählte ist vorgewählt – LeitfadenWahl).
// 01.12.2026: dazu das Follow-up (Keins · In 3 Tagen · In 1 Woche · In 2 Wochen); auch hier ist die letzte Wahl vorgewählt.
// 03.12.2026 (Mike: „dass man eintragen kann, wann die Leads angeschrieben wurden“): dazu „Angeschrieben am“ – vorbelegt mit
// heute, nie in der Zukunft. Nach diesem Tag zählen die KPIs; im Lead-Blatt lässt er sich später ändern.
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { Avatar } from '@/components/ui/Avatar'
import { Dialog } from '@/components/ui/Dialog'
import { Feld } from '@/components/ui/Feld'
import { Input } from '@/components/ui/Input'
import { useKarteAnlegen, type KarteAngelegt } from '@/data/board'
import { fehlerMeldung } from '@/data/errors'
import { useTemplates } from '@/data/templates'
import { anzeigeName } from '@/lib/mitglied'
import { linkedinProfilLink } from '@/lib/url'
import { useHeute } from '@/lib/useHeute'
import { useIstTelefon } from '@/lib/useMediaQuery'
import { anredeAusVorname } from '@/lib/vornamen'
import { istTag } from '@/lib/zeit'
import type { Member } from '@/types/domain'
import { ANGESCHRIEBEN_IN_ZUKUNFT, DATUM_FEHLT, KEIN_PROFIL_LINK } from './blatt'
import { FOLLOWUP_SCHNELL, followupAusWahl, letztesFollowup, merkeFollowup, type FollowupWahl } from './followup'
import { letzterLeitfaden, merkeLeitfaden, vorgewaehlterLeitfaden, waehlbareLeitfaeden } from './leitfaden'
import { LeitfadenWahl } from './LeitfadenWahl'
import { Wahl } from './Wahl'

const NAME_FEHLT = 'Bitte einen Namen eingeben'
const FOLLOWUPS: { key: FollowupWahl; label: string }[] = [
  { key: 'keins', label: 'Keins' },
  ...FOLLOWUP_SCHNELL.map((s) => ({ key: s.key, label: s.label })),
]

type Props = {
  offen: boolean
  onOpenChange: (offen: boolean) => void
  /** Mitglieder in Anzeige-Reihenfolge (Vincent · Mike). */
  members: readonly Member[]
  meId: string | null
  /** Antwort der Datenbank und der eingegebene Name (für „… liegt schon in …“). */
  onAngelegt: (ergebnis: KarteAngelegt, name: string) => void
}

export function LeadHinzufuegen({ offen, onOpenChange, members, meId, onAngelegt }: Props) {
  const id = useId()
  const anlegen = useKarteAnlegen()
  const [vorname, setVorname] = useState('')
  const [nachname, setNachname] = useState('')
  const [link, setLink] = useState('')
  const [owner, setOwner] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  const ownerWert = owner ?? meId
  // undefined = nicht angefasst → die Vorauswahl gilt (zuletzt benutzt, sonst der einzige); null = bewusst „Kein Leitfaden“
  const [leitfaden, setLeitfaden] = useState<string | null | undefined>(undefined)
  const { data: vorlagen } = useTemplates()
  const leitfaeden = useMemo(() => waehlbareLeitfaeden(vorlagen), [vorlagen])
  // `offen` gehört dazu: beim nächsten Öffnen zählt, was beim letzten Anlegen gemerkt wurde
  const vorgewaehlt = useMemo(
    () => (offen ? vorgewaehlterLeitfaden(leitfaeden, letzterLeitfaden()) : null),
    [leitfaeden, offen],
  )
  const leitfadenWert = leitfaden === undefined ? vorgewaehlt : leitfaden
  // ebenso das Follow-up: undefined = nicht angefasst → die Wahl vom letzten Anlegen
  const [followup, setFollowup] = useState<FollowupWahl | undefined>(undefined)
  const gemerktesFollowup = useMemo<FollowupWahl>(() => (offen ? letztesFollowup() : 'keins'), [offen])
  const followupWert = followup ?? gemerktesFollowup
  const heute = useHeute()
  const telefon = useIstTelefon()
  // undefined = nicht angefasst → heute (läuft über Mitternacht mit); ein geleertes Feld ist ''
  const [angeschrieben, setAngeschrieben] = useState<string | undefined>(undefined)
  const angeschriebenWert = angeschrieben ?? heute

  const schliessen = (o: boolean) => {
    onOpenChange(o)
    if (o) return
    setVorname('')
    setNachname('')
    setLink('')
    setOwner(null)
    setLeitfaden(undefined)
    setFollowup(undefined)
    setAngeschrieben(undefined)
    setFehler(null)
  }

  const hinzufuegen = async () => {
    if (anlegen.isPending) return
    if (!vorname.trim() && !nachname.trim()) return setFehler(NAME_FEHLT)
    // Der Link ist freiwillig. Steht einer da, geht nur der saubere Profil-Link an die Datenbank – ohne Anhang wie
    // /overlay/contact-info/ (LinkedIn mit offener „Kontaktinfo“). Alles andere steht sofort am Feld, ohne Anfrage.
    const profil = link.trim() ? linkedinProfilLink(link) : ''
    if (profil === null) return setFehler(KEIN_PROFIL_LINK)
    if (!istTag(angeschriebenWert)) return setFehler(DATUM_FEHLT)
    if (angeschriebenWert > heute) return setFehler(ANGESCHRIEBEN_IN_ZUKUNFT)
    setFehler(null)
    try {
      const ergebnis = await anlegen.mutateAsync({
        vorname,
        nachname,
        linkedinUrl: profil,
        ownerId: ownerWert,
        anrede: anredeAusVorname(vorname),
        leitfadenId: leitfadenWert ?? undefined,
        // der Tag zählt ab dem Augenblick des Anlegens
        followupAm: followupAusWahl(followupWert, heute) ?? undefined,
        angeschriebenAm: angeschriebenWert,
      })
      merkeLeitfaden(leitfadenWert)
      merkeFollowup(followupWert)
      onAngelegt(ergebnis, [vorname.trim(), nachname.trim()].filter(Boolean).join(' '))
      schliessen(false)
    } catch (e) {
      setFehler(fehlerMeldung(e).meldung)
    }
  }

  // Der Fehler steht an dem Feld, das er meint; alles andere (Sperrliste, Widerspruch, Netz) unter dem Formular
  const amNamen = fehler !== null && /Namen/.test(fehler)
  const amLink = fehler !== null && /LinkedIn/.test(fehler)
  const amDatum = fehler !== null && /Datum|Anschreibens/.test(fehler)
  const mitEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void hinzufuegen()
  }

  return (
    <Dialog
      gross
      offen={offen}
      onOpenChange={schliessen}
      titel="Lead hinzufügen"
      // auf kleinen Telefonen höher als der Bildschirm: dann scrollt der Dialog in sich
      className="max-h-[calc(100dvh-32px)] overflow-y-auto"
      primaer={{ label: 'Hinzufügen', onClick: () => void hinzufuegen(), busy: anlegen.isPending }}
      kinder={
        <>
          <div className="grid grid-cols-2 gap-3">
            <Feld label="Vorname" htmlFor={`${id}-vorname`}>
              <Input
                id={`${id}-vorname`}
                groesse="L"
                autoFocus
                autoComplete="off"
                value={vorname}
                onChange={(e) => setVorname(e.target.value)}
                onKeyDown={mitEnter}
                aria-invalid={amNamen || undefined}
              />
            </Feld>
            <Feld label="Nachname" htmlFor={`${id}-nachname`}>
              <Input
                id={`${id}-nachname`}
                groesse="L"
                autoComplete="off"
                value={nachname}
                onChange={(e) => setNachname(e.target.value)}
                onKeyDown={mitEnter}
                aria-invalid={amNamen || undefined}
              />
            </Feld>
            {amNamen ? (
              <p className="text-small text-danger col-span-2" role="alert">
                {fehler}
              </p>
            ) : null}
          </div>
          <Feld label="LinkedIn-Link" htmlFor={`${id}-link`}>
            <Input
              id={`${id}-link`}
              groesse="L"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="linkedin.com/in/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={mitEnter}
              fehler={amLink ? (fehler ?? undefined) : undefined}
            />
          </Feld>
          <Feld label="Zugehörigkeit">
            <Wahl
              ariaLabel="Zugehörigkeit"
              wert={ownerWert}
              onChange={setOwner}
              optionen={members
                .filter((m): m is Member & { id: string } => !!m.id)
                .map((m) => ({
                  key: m.id,
                  label: anzeigeName(m, m.id),
                  icon: (
                    <span aria-hidden className="inline-flex">
                      <Avatar member={m} groesse={22} />
                    </span>
                  ),
                }))}
            />
          </Feld>
          {/* Leitfaden und Datum teilen sich eine Zeile – der Dialog wird durch das neue Feld nicht länger. Am Telefon
              untereinander: nebeneinander wären beide zu schmal. */}
          <div
            className={leitfaeden.length > 0 ? 'grid grid-cols-2 gap-3 max-md:grid-cols-1 max-md:gap-3.5' : undefined}
          >
            {leitfaeden.length > 0 ? (
              <Feld label="Leitfaden" htmlFor={`${id}-leitfaden`}>
                <LeitfadenWahl
                  id={`${id}-leitfaden`}
                  leitfaeden={leitfaeden}
                  wert={leitfadenWert}
                  onChange={setLeitfaden}
                />
              </Feld>
            ) : null}
            <Feld label="Angeschrieben am" htmlFor={`${id}-angeschrieben`}>
              <Input
                id={`${id}-angeschrieben`}
                groesse="L"
                type="date"
                max={heute}
                value={angeschriebenWert}
                onChange={(e) => setAngeschrieben(e.target.value)}
                onKeyDown={mitEnter}
                fehler={amDatum ? (fehler ?? undefined) : undefined}
              />
            </Feld>
          </div>
          <Feld label="Follow-up">
            {/* Am Telefon passen die vier Flächen nicht in eine Zeile (295 px) – dort als 2 × 2 */}
            <Wahl
              raster={telefon}
              ariaLabel="Follow-up"
              optionen={FOLLOWUPS}
              wert={followupWert}
              onChange={setFollowup}
              className={telefon ? undefined : '[&>button]:px-1.5'}
            />
          </Feld>
          {fehler !== null && !amNamen && !amLink && !amDatum ? (
            <p className="text-small text-danger" role="alert">
              {fehler}
            </p>
          ) : null}
        </>
      }
    />
  )
}
