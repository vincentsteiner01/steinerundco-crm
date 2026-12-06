-- KPI „Angeschrieben“ folgt der Karte (06.12.2026; Rückmeldung von Mike, 03.12.2026: „Da stehen immer noch bei den KPIs 17
-- Angeschriebene, obwohl bei den Leads steht, dass diesen Monat 20 angeschrieben sind“).
--
-- Bisher (Migration 31) zählte eine Karte nicht als „Angeschrieben“, sobald es zu derselben Person IRGENDEINE frühere
-- Eröffnung aus dem alten CRM gab. Das stammt aus der Zeit, als die Karte noch keinen eigenen Tag hatte: Wer ein altes
-- Gespräch aufs Board holte, bekam den Tag des Anlegens – und hätte doppelt gezählt.
-- Seit Migration 37 trägt jede Karte ihren Tag „Angeschrieben am“ und die Inhaber stellen ihn selbst ein. Wer im Oktober
-- schon einmal angeschrieben wurde und im Dezember erneut, wurde im Dezember angeschrieben – und fehlte in der Zahl
-- (am 06.12.2026: sechs Karten).
--
-- Neue Regel: Die Karte zählt an ihrem Tag „Angeschrieben am“. Nicht noch einmal zählt sie nur, wenn das alte CRM dieselbe
-- Person an diesem Tag oder danach schon als angeschrieben führt – dann liegt der Tag der Karte in der Zeit, die die alten
-- Zahlen bereits abdecken (jemand stellt den Tag der Karte auf das ursprüngliche Anschreiben zurück).
-- Die alten Eröffnungen enden am 24.11.2026; für jeden Tag danach gilt also: KPI-Zahl = Karten mit diesem Tag.
--
-- „Gespräch vereinbart“ und „Im Geschäft“ bleiben, wie sie sind: Diese Tage stellt niemand von Hand ein, und ein Kunde aus
-- dem alten CRM, der nur der Vollständigkeit halber aufs Board kommt, ist kein neuer Kunde.

create or replace view crm.v_board_zaehlung with (security_invoker = true) as
select l.owner_id as member_id, crm.berlin_date(r.angeschrieben_am) as tag, 'angeschrieben'::text as kennzahl, r.lead_id
  from crm.board_laeufe r join crm.leads l on l.id = r.lead_id
 where l.deleted_at is null
   -- auch kpi_relevant = false: das heißt „steht schon in den Sheet-Zahlen“ (Tageszähler gespraeche_eroeffnet)
   and not exists (select 1 from crm.activities a
                    where a.lead_id = r.lead_id and a.type = 'gespraech_eroeffnet'
                      and crm.berlin_date(a.occurred_at) >= crm.berlin_date(r.angeschrieben_am))
union all
select l.owner_id, crm.berlin_date(r.gespraech_am), 'gespraech', r.lead_id
  from crm.board_laeufe r join crm.leads l on l.id = r.lead_id
 where l.deleted_at is null and r.gespraech_am is not null
   and not exists (select 1 from crm.meetings m
                    where m.lead_id = r.lead_id and m.type = 'erstgespraech' and m.status <> 'verschoben'
                      and m.booked_at < r.gespraech_am)
union all
select l.owner_id, crm.berlin_date(r.im_geschaeft_am), 'im_geschaeft', r.lead_id
  from crm.board_laeufe r join crm.leads l on l.id = r.lead_id
 where l.deleted_at is null and r.im_geschaeft_am is not null
   and not exists (select 1 from crm.activities a
                    where a.lead_id = r.lead_id and a.type = 'stage_wechsel' and a.metadata ->> 'to' = 'kunde'
                      and a.occurred_at < r.im_geschaeft_am)
union all
select l.owner_id, crm.berlin_date(r.verloren_am), 'verloren', r.lead_id
  from crm.board_laeufe r join crm.leads l on l.id = r.lead_id
 where l.deleted_at is null and r.verloren_am is not null;

comment on view crm.v_board_zaehlung is
  'Board-Zahlen als einzelne Ereignisse (Person = Zugehörigkeit der Karte, Tag in Berliner Zeit). Grundlage von v_kpi_tage. „Angeschrieben“ zählt am Tag „Angeschrieben am“ der Karte – außer das alte CRM führt dieselbe Person an diesem Tag oder danach schon als angeschrieben.';
