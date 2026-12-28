-- Indexes are assigned while committing, one transaction at a time, so a lower index never appears after a higher one
CREATE OR REPLACE FUNCTION order_sync_event()
RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('axium_sync'));

    UPDATE sync_events
    SET "index" = nextval(pg_get_serial_sequence('sync_events', 'index'))
    WHERE "index" = NEW."index";

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
