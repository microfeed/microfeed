-- Per-task switches: a JSON array of task keys the author has turned off.
-- Additive and disposable: a missing or malformed value enables every task,
-- so corrupt configuration never locks the author out of a capability it
-- cannot explain.

ALTER TABLE ai_settings
ADD COLUMN disabled_tasks TEXT;
