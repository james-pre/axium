CREATE INDEX IF NOT EXISTS "emails_references" ON emails USING gin ("references");
