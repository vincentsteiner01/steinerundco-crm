-- Drei Wünsche aus dem Feedback (Mike, 01./02.12.2026; Vincents Notizen vom 03.12.2026):
--
-- 1) Liste „Wiedervorlage“ („für diejenigen, die einfach nicht geantwortet haben und denen wir Monate später nochmal schreiben
--    können“; „3 Monate als Standard reichen; man sollte es aber auch flexibel selbst datumsgenau entscheiden können“):
--    fünfter Wert für crm.leads.board_liste. Wer eine Karte dorthin legt, bekommt ein Follow-up in drei Monaten – außer der
--    Aufruf gibt selbst einen Tag mit oder es steht schon ein späterer da. Für die KPI-Zählung ist die Liste neutral: was die
--    Karte erreicht hat, bleibt gezählt; „Verloren“ wird wie bei jeder anderen Liste aufgehoben.
-- 2) „Angeschrieben am“ („dass man eintragen kann, wann die Leads angeschrieben wurden … volle Kontrolle, was in den KPIs
--    steht“; „auch nachträglich änderbar“): crm.leads.board_angeschrieben_am. Beim Anlegen vorbelegt mit heute, jederzeit
--    änderbar; der Lauf der Karte (crm.board_laeufe.angeschrieben_am) folgt diesem Tag, und damit die Zahl „Angeschrieben“.
--    crm.board_karte_anlegen bekommt p_angeschrieben.
-- 3) (Sortierung nach Fälligkeit ist reine Anzeige – keine Datenbank-Änderung.)

-- -----------------------------------------------------------------------------------------------------
-- 1. Fünfte Liste
-- -----------------------------------------------------------------------------------------------------
alter table crm.leads drop constraint if exists leads_board_liste_check;
alter table crm.leads add constraint leads_board_liste_check
  check (board_liste is null or board_liste in ('angeschrieben', 'gespraech', 'im_geschaeft', 'wiedervorlage', 'verloren'));
comment on column crm.leads.board_liste is
  'Liste auf dem Board: angeschrieben · gespraech (Gespräch vereinbart) · im_geschaeft · wiedervorlage (in Monaten noch einmal anschreiben) · verloren. null = nicht auf dem Board.';

-- -----------------------------------------------------------------------------------------------------
-- 2. „Angeschrieben am“
-- -----------------------------------------------------------------------------------------------------
alter table crm.leads add column if not exists board_angeschrieben_am date;
comment on column crm.leads.board_angeschrieben_am is
  'Board: der Tag, an dem die Person angeschrieben wurde (vorbelegt mit dem Tag des Anlegens, änderbar). Danach zählt „Angeschrieben“ in den KPIs. null, solange der Lead nicht auf dem Board liegt.';

-- Karten, die schon auf dem Board liegen: der Tag ihres Laufs (läuft, bevor der Trigger auf diese Spalte hört)
update crm.leads l
   set board_angeschrieben_am = crm.berlin_date(r.angeschrieben_am)
  from crm.board_laeufe r
 where r.lead_id = l.id and r.beendet_am is null and l.board_liste is not null and l.board_angeschrieben_am is null;

/** Zeitstempel für einen Tag: liegt der bisherige Stempel schon an diesem (Berliner) Tag, bleibt er – sonst 12 Uhr mittags. */
create or replace function crm.board_tag_zeit(p_tag date, p_bisher timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case when p_tag is null then p_bisher
              when p_bisher is not null and crm.berlin_date(p_bisher) = p_tag then p_bisher
              else (p_tag::timestamp + interval '12 hours') at time zone 'Europe/Berlin' end;
$$;
revoke all on function crm.board_tag_zeit(date, timestamptz) from public, anon;
grant execute on function crm.board_tag_zeit(date, timestamptz) to authenticated, service_role;

/** Tag der Wiedervorlage: heute in drei Monaten, am Wochenende der nächste Werktag. */
create or replace function crm.board_wiedervorlage_tag() returns date
language sql stable set search_path = '' as $$
  select crm.roll_to_weekday((crm.today() + interval '3 months')::date);
$$;
revoke all on function crm.board_wiedervorlage_tag() from public, anon;
grant execute on function crm.board_wiedervorlage_tag() to authenticated, service_role;

-- Vor dem Schreiben: Zeitstempel der Liste (Migration 28), Follow-up (34/35) – dazu „Angeschrieben am“ und die Wiedervorlage
create or replace function crm.leads_board_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.board_seit := case when new.board_liste is null then null else coalesce(new.board_seit, now()) end;
    if new.board_liste is null then
      new.board_followup_am := null;
      new.board_angeschrieben_am := null;
    else
      new.board_angeschrieben_am := coalesce(new.board_angeschrieben_am, crm.today());
      if new.board_liste = 'verloren' then new.board_followup_am := null; end if;
      if new.board_liste = 'wiedervorlage' and new.board_followup_am is null then
        new.board_followup_am := crm.board_wiedervorlage_tag();
      end if;
    end if;
  elsif new.board_liste is null then
    new.board_seit := null;
    new.board_followup_am := null;
    new.board_angeschrieben_am := null;
  elsif new.board_liste is distinct from old.board_liste then
    if new.board_seit is null or new.board_seit is not distinct from old.board_seit then new.board_seit := now(); end if;
    -- (wieder) aufs Board: ohne Angabe gilt heute als Tag des Anschreibens
    if old.board_liste is null then new.board_angeschrieben_am := coalesce(new.board_angeschrieben_am, crm.today()); end if;
    if new.board_liste = 'verloren' and new.board_followup_am is not distinct from old.board_followup_am then
      new.board_followup_am := null;
    end if;
    -- Wiedervorlage: in drei Monaten noch einmal anschreiben – außer der Aufruf setzt selbst einen Tag oder es steht schon
    -- ein späterer da
    if new.board_liste = 'wiedervorlage' and new.board_followup_am is not distinct from old.board_followup_am
       and (old.board_followup_am is null or old.board_followup_am < crm.board_wiedervorlage_tag()) then
      new.board_followup_am := crm.board_wiedervorlage_tag();
    end if;
  end if;
  return new;
end;
$$;

-- Nach dem Schreiben: der Lauf der Karte (Migrationen 29–31, 36). Neu: hört auch auf „Angeschrieben am“; die Probekarten-
-- Regel misst am Alter des Laufs (created_at), weil der Tag des Anschreibens jetzt frei wählbar ist.
create or replace function crm.leads_board_lauf() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_alt text := case when tg_op = 'UPDATE' then old.board_liste end;
  v_neu text := new.board_liste;
  -- Zeitpunkt des Zugs – nie in der Zukunft (board_seit kann kurz von der Uhr des Rechners stammen)
  v_ts timestamptz := least(coalesce(new.board_seit, now()), now());
  -- „Rückgängig“ gibt den alten Zeitstempel der Liste mit; einem gewöhnlichen Zug setzt leads_board_before_write genau „jetzt“
  v_rueck boolean := new.board_seit is not null and new.board_seit <> now();
  -- die Karte lag keine zehn Minuten in ihrer Liste: geht sie in die Liste von davor zurück, war der Zug ein Fehlgriff
  v_kurz boolean := case when tg_op = 'UPDATE' then coalesce(old.board_seit > now() - interval '10 minutes', false) else false end;
  v_offen boolean;
  r crm.board_laeufe;
begin
  if v_neu is not distinct from v_alt then
    -- kein Listenwechsel: wurde „Angeschrieben am“ geändert, zählt der offene Lauf ab jetzt an diesem Tag
    if tg_op = 'UPDATE' and v_neu is not null and new.board_angeschrieben_am is not null
       and new.board_angeschrieben_am is distinct from old.board_angeschrieben_am then
      update crm.board_laeufe
         set angeschrieben_am = crm.board_tag_zeit(new.board_angeschrieben_am, angeschrieben_am)
       where lead_id = new.id and beendet_am is null;
    end if;
    return null;
  end if;

  select * into r from crm.board_laeufe where lead_id = new.id and beendet_am is null for update;
  v_offen := found;

  if v_neu is null then
    -- vom Board genommen: der Lauf endet, seine Zahlen bleiben (Aufräumen ändert keine Vergangenheit) …
    if v_offen then
      if r.created_at > now() - interval '10 minutes' then
        -- … außer die Karte war ein Versehen oder eine Probe: keine zehn Minuten alt und schon wieder weg – egal, wie weit
        -- sie in der Zeit geschoben wurde
        delete from crm.board_laeufe where id = r.id;
      else
        update crm.board_laeufe set beendet_am = now() where id = r.id;
      end if;
    end if;
    return null;
  end if;

  if not v_offen then
    if v_rueck then
      -- „Rückgängig“ nach „Karte entfernt“: der Lauf, den genau dieses Entfernen beendet hat – er endete, nachdem die Karte in
      -- ihre Liste kam (board_seit). Ein Lauf, der davor endete, gehört zu einem früheren Leben der Karte und bleibt, wie er ist.
      select * into r from crm.board_laeufe
       where lead_id = new.id and beendet_am is not null
         and (beendet_am >= new.board_seit or new.board_seit > now())
       order by beendet_am desc limit 1 for update;
      v_offen := found;
    elsif tg_op = 'UPDATE' and v_neu <> 'angeschrieben' then
      -- Zug von einem Bildschirm, der das Entfernen noch nicht kennt: der letzte Lauf geht weiter
      select * into r from crm.board_laeufe
       where lead_id = new.id and beendet_am is not null
       order by beendet_am desc limit 1 for update;
      v_offen := found;
    end if;
    if v_offen then
      update crm.board_laeufe set beendet_am = null where id = r.id;
      -- der Lauf geht weiter – die Karte zeigt wieder seinen Tag (beim Entfernen wurde „Angeschrieben am“ geleert)
      if new.board_angeschrieben_am is distinct from crm.berlin_date(r.angeschrieben_am) then
        update crm.leads set board_angeschrieben_am = crm.berlin_date(r.angeschrieben_am) where id = new.id;
      end if;
    else
      -- Neuanlage (auch dieselbe Person noch einmal): ein neuer Lauf, er zählt am Tag „Angeschrieben am“ der Karte
      insert into crm.board_laeufe (lead_id, angeschrieben_am)
      values (new.id, crm.board_tag_zeit(coalesce(new.board_angeschrieben_am, crm.berlin_date(v_ts)), v_ts))
      returning * into r;
    end if;
  end if;

  if (v_rueck or v_kurz) and r.vorher is not null and r.vorher ->> 'liste' is not distinct from v_neu then
    -- „Rückgängig“ oder ein von Hand zurückgenommener Fehlgriff: genau der Stand vor dem letzten Zug
    update crm.board_laeufe
       set gespraech_am = (r.vorher ->> 'gespraech_am')::timestamptz,
           im_geschaeft_am = (r.vorher ->> 'im_geschaeft_am')::timestamptz,
           verloren_am = (r.vorher ->> 'verloren_am')::timestamptz,
           vorher = null
     where id = r.id;
    return null;
  end if;

  -- Stand nach dem Zug: was vor der neuen Liste liegt, gilt als erreicht; was dahinter liegt, gilt nicht mehr.
  -- „Verloren“ behält die erreichten Stufen (das Gespräch gab es) – jede andere Liste hebt „Verloren“ wieder auf.
  -- Rechts vom Gleichheitszeichen stehen die Werte VOR dem Zug – so landet der alte Stand in vorher.
  update crm.board_laeufe
     set vorher = jsonb_build_object('liste', v_alt, 'gespraech_am', gespraech_am,
                                     'im_geschaeft_am', im_geschaeft_am, 'verloren_am', verloren_am),
         gespraech_am = case when v_neu in ('gespraech', 'im_geschaeft') then coalesce(gespraech_am, v_ts)
                             when v_neu = 'angeschrieben' then null
                             else gespraech_am end,
         im_geschaeft_am = case when v_neu = 'im_geschaeft' then coalesce(im_geschaeft_am, v_ts)
                                when v_neu in ('angeschrieben', 'gespraech') then null
                                else im_geschaeft_am end,
         verloren_am = case when v_neu = 'verloren' then coalesce(verloren_am, v_ts) else null end
   where id = r.id;
  return null;
exception when others then
  raise warning 'crm.leads_board_lauf: % (%)', sqlerrm, sqlstate;
  return null;
end;
$$;
revoke all on function crm.leads_board_lauf() from public, anon, authenticated;

drop trigger if exists leads_board_lauf on crm.leads;
create trigger leads_board_lauf after insert or update of board_liste, board_angeschrieben_am on crm.leads
  for each row execute function crm.leads_board_lauf();

-- -----------------------------------------------------------------------------------------------------
-- 3. Karte anlegen: p_angeschrieben (die Fassung mit sieben Parametern muss dafür weg – Aufrufe ohne den neuen treffen die neue)
-- -----------------------------------------------------------------------------------------------------
drop function if exists crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date);

create or replace function crm.board_karte_anlegen(
  p_vorname text, p_nachname text, p_linkedin_url text default null, p_owner uuid default null,
  p_anrede crm.salutation default 'neutral', p_leitfaden uuid default null, p_followup date default null,
  p_angeschrieben date default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_vor text := nullif(btrim(coalesce(p_vorname, '')), '');
  v_nach text := nullif(btrim(coalesce(p_nachname, '')), '');
  v_url text := nullif(btrim(coalesce(p_linkedin_url, '')), '');
  v_norm text;
  v_owner uuid;
  v_anrede crm.salutation := coalesce(p_anrede, 'neutral');
  l crm.leads;
begin
  if v_me is null or not private.is_member() then raise exception 'Nur für angemeldete Mitglieder'; end if;
  if v_vor is null and v_nach is null then raise exception 'Bitte einen Namen eingeben'; end if;
  v_norm := crm.normalize_linkedin_url(v_url);
  if v_url is not null and v_norm is null then
    raise exception 'Das ist kein LinkedIn-Profil-Link – er muss linkedin.com/in/… enthalten';
  end if;
  v_owner := coalesce(p_owner, v_me);
  if not exists (select 1 from public.members m where m.user_id = v_owner) then raise exception 'Unbekannte Person'; end if;
  if p_leitfaden is not null and not exists (select 1 from crm.templates t where t.id = p_leitfaden) then
    raise exception 'Diesen Leitfaden gibt es nicht mehr';
  end if;
  if p_angeschrieben is not null and p_angeschrieben > crm.today() then
    raise exception 'Der Tag des Anschreibens liegt in der Zukunft';
  end if;
  if v_norm is not null and crm.is_blocked(v_norm, null, null) then
    raise exception 'Diese Person steht auf der Sperrliste';
  end if;

  if v_norm is not null then
    select * into l from crm.leads where linkedin_url_norm = v_norm for update;
    if found then
      if l.do_not_contact then raise exception 'Diese Person hat der Kontaktaufnahme widersprochen'; end if;
      if l.board_liste is not null and l.deleted_at is null then
        return jsonb_build_object('status', 'schon_da', 'lead_id', l.id, 'liste', l.board_liste, 'owner_id', l.owner_id);
      end if;
      -- schon gespeichert (alter Lead oder entfernte Karte): kommt aufs Board, Verlauf und alte Felder bleiben
      update crm.leads
         set board_liste = 'angeschrieben', deleted_at = null, owner_id = v_owner,
             first_name = coalesce(v_vor, first_name), last_name = coalesce(v_nach, last_name),
             salutation = case when v_anrede <> 'neutral' then v_anrede else salutation end,
             board_leitfaden_id = coalesce(p_leitfaden, board_leitfaden_id),
             board_followup_am = p_followup,
             board_angeschrieben_am = coalesce(p_angeschrieben, crm.today())
       where id = l.id
      returning * into l;
      return jsonb_build_object('status', 'uebernommen', 'lead_id', l.id, 'liste', l.board_liste, 'owner_id', l.owner_id);
    end if;
  end if;

  insert into crm.leads (first_name, last_name, salutation, linkedin_url, owner_id, created_by, board_liste,
                         board_leitfaden_id, board_followup_am, board_angeschrieben_am)
  values (v_vor, v_nach, v_anrede, v_url, v_owner, v_me, 'angeschrieben', p_leitfaden, p_followup, p_angeschrieben)
  returning * into l;
  return jsonb_build_object('status', 'neu', 'lead_id', l.id, 'liste', l.board_liste, 'owner_id', l.owner_id);
end;
$$;
comment on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date, date) is
  'Board: neue Karte in „Angeschrieben“, auf Wunsch mit benutztem Leitfaden, Follow-up-Tag und dem Tag des Anschreibens (sonst heute). Rückgabe {status: neu | uebernommen (Person war schon gespeichert) | schon_da (liegt schon auf dem Board), lead_id, liste, owner_id}.';
revoke all on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date, date) from public, anon;
grant execute on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date, date) to authenticated, service_role;
