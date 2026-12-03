-- Per-task AI model overrides: a JSON object mapping a task key to a model
-- name. A task without an override uses the single configured model. Additive
-- and disposable: deleting the value costs a slower or costlier request, never
-- correctness.

ALTER TABLE ai_settings
ADD COLUMN task_models TEXT;
