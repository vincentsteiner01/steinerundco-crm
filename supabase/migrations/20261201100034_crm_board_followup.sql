-- Board: Follow-ups an der Karte (01.12.2026, Sprachnachricht von Mike: „unter dem LinkedIn-Profil würde ich das Follow-up
-- hinschreiben, also Follow-up fällig in drei Tagen, eine Woche … Bei wem ist heute fällig? Den schreibe ich dann einfach noch
-- mal an. Ganz einfach und simpel.“). Die Knöpfe „Hat Interesse“/„Kein Interesse“ entfallen in der Oberfläche; Karten werden
-- gezogen oder im Lead-Blatt verschoben – an den Listen und an der Zählung (crm.board_laeufe) ändert das nichts.
--
-- crm.leads.board_followup_am: der Tag, an dem die Person noch einmal angeschrieben werden soll (null = kein Follow-up).
-- Verlässt die Karte das Board oder geht sie nach „Verloren“, ist das Follow-up erledigt und wird geleert. „Rückgängig“ gibt
-- den alten Tag wieder mit (wie board_seit). crm.board_karte_anlegen bekommt p_followup; die Fassung mit sechs Parametern muss
-- dafür weg (zwei Fassungen nebeneinander könnte die API nicht unterscheiden) – Aufrufe ohne p_followup treffen die neue.

alter table crm.leads add column if not exists board_followup_am date;
comment on column crm.leads.board_followup_am is
  'Board: Tag des nächsten Follow-ups (noch einmal anschreiben). null = keins. Wird geleert, wenn die Karte das Board verlässt oder nach „Verloren“ geht.';
create index if not exists leads_board_followup_idx on crm.leads (board_followup_am)
  where board_followup_am is not null and board_liste is not null and deleted_at is null;

-- Zeitstempel der Liste wie bisher (Migration 28) – dazu: Follow-up leeren, wenn die Karte vom Board oder nach „Verloren“ geht.
-- Gibt derselbe Aufruf ein Follow-up ausdrücklich mit (Rückgängig aus „Verloren“ heraus trifft diesen Zweig nicht), gilt es.
create or replace function crm.leads_board_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.board_seit := case when new.board_liste is null then null else coalesce(new.board_seit, now()) end;
    if new.board_liste is null or new.board_liste = 'verloren' then new.board_followup_am := null; end if;
  elsif new.board_liste is null then
    new.board_seit := null;
    new.board_followup_am := null;
  elsif new.board_liste is distinct from old.board_liste then
    if new.board_seit is null or new.board_seit is not distinct from old.board_seit then new.board_seit := now(); end if;
    if new.board_liste = 'verloren' then new.board_followup_am := null; end if;
  end if;
  return new;
end;
$$;

drop function if exists crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid);

create or replace function crm.board_karte_anlegen(
  p_vorname text, p_nachname text, p_linkedin_url text default null, p_owner uuid default null,
  p_anrede crm.salutation default 'neutral', p_leitfaden uuid default null, p_followup date default null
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
             board_followup_am = p_followup
       where id = l.id
      returning * into l;
      return jsonb_build_object('status', 'uebernommen', 'lead_id', l.id, 'liste', l.board_liste, 'owner_id', l.owner_id);
    end if;
  end if;

  insert into crm.leads (first_name, last_name, salutation, linkedin_url, owner_id, created_by, board_liste,
                         board_leitfaden_id, board_followup_am)
  values (v_vor, v_nach, v_anrede, v_url, v_owner, v_me, 'angeschrieben', p_leitfaden, p_followup)
  returning * into l;
  return jsonb_build_object('status', 'neu', 'lead_id', l.id, 'liste', l.board_liste, 'owner_id', l.owner_id);
end;
$$;
comment on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date) is
  'Board: neue Karte in „Angeschrieben“, auf Wunsch mit benutztem Leitfaden und Follow-up-Tag. Rückgabe {status: neu | uebernommen (Person war schon gespeichert) | schon_da (liegt schon auf dem Board), lead_id, liste, owner_id}.';
revoke all on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date) from public, anon;
grant execute on function crm.board_karte_anlegen(text, text, text, uuid, crm.salutation, uuid, date) to authenticated, service_role;
