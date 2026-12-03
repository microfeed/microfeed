-- Daily request budget: one counter per deployment. `budget_day` is the UTC
-- date the count belongs to; a stored day that is no longer today means the
-- count restarts from zero on the next request, so no scheduler is required.
-- Additive and disposable: clearing both columns costs nothing but a fresh
-- count.

ALTER TABLE ai_settings
ADD COLUMN budget_day TEXT;

ALTER TABLE ai_settings
ADD COLUMN budget_count INTEGER NOT NULL DEFAULT 0;
