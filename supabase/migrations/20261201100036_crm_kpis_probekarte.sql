-- KPI-Läufe: eine Probekarte zählt nicht (01.12.2026, aufgefallen bei der Prüfung mit echten Daten). Am 26.11. wurde eine
-- Karte angelegt, binnen einer Minute bis „Im Geschäft“ geschoben und wieder entfernt – im KPI-Reiter stand danach für
-- November ein Gespräch und ein Kunde, die es nie gab. Bisher galt „gerade erst angelegt und gleich wieder weg“ nur, wenn
-- die Karte noch in „Angeschrieben“ lag. Jetzt gilt es für jede Karte, die keine zehn Minuten nach dem Anlegen wieder vom
-- Board genommen wird: Ihr Lauf wird gelöscht, egal wie weit sie geschoben wurde. Sonst ändert sich nichts.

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
  if v_neu is not distinct from v_alt then return null; end if;

  select * into r from crm.board_laeufe where lead_id = new.id and beendet_am is null for update;
  v_offen := found;

  if v_neu is null then
    -- vom Board genommen: der Lauf endet, seine Zahlen bleiben (Aufräumen ändert keine Vergangenheit) …
    if v_offen then
      if r.angeschrieben_am > now() - interval '10 minutes' then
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
    else
      -- Neuanlage (auch dieselbe Person noch einmal): ein neuer Lauf
      insert into crm.board_laeufe (lead_id, angeschrieben_am) values (new.id, v_ts) returning * into r;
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
