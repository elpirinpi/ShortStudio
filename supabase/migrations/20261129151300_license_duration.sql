-- Earlier admin-panel.sql versions insert a paid license without duration.
-- Derive it only for already dated grants; never give a default trial length.
create or replace function studio_private.fill_paid_duration() returns trigger language plpgsql set search_path='' as $$ begin
 if new.kind='paid' and new.duration is null and new.expires_at>new.started_at then new.duration:=new.expires_at-new.started_at; end if;
 return new; end $$;
create or replace trigger fill_paid_duration before insert on studio_private.licenses for each row execute function studio_private.fill_paid_duration();
