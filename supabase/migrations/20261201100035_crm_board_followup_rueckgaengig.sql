-- Follow-up und „Rückgängig“ (01.12.2026, Fund beim Bau der Oberfläche): Eine Karte in „Verloren“ mit eingetragenem Follow-up,
-- vom Board genommen und per „Rückgängig“ zurückgelegt, verlor ihr Follow-up – der Wechsel nach „Verloren“ leerte es auch
-- dann, wenn derselbe Aufruf es ausdrücklich wieder mitgab. Jetzt gilt: Der Wechsel nach „Verloren“ leert das Follow-up nur,
-- wenn der Aufruf es nicht selbst setzt (es also unverändert geblieben wäre).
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
    if new.board_liste = 'verloren' and new.board_followup_am is not distinct from old.board_followup_am then
      new.board_followup_am := null;
    end if;
  end if;
  return new;
end;
$$;
