-- Editable seed prices (USD per 1M tokens) for the built-in Anthropic defaults.
-- Admins change these in Admin → AI → Prices; existing rows are never overwritten.
INSERT INTO "model_prices" ("provider", "model", "input_per_mtok", "output_per_mtok") VALUES
  ('anthropic', 'claude-opus-5-5', 4, 20),
  ('anthropic', 'claude-sonnet-5-5', 2, 10),
  ('anthropic', 'claude-haiku-5-5', 0.1, 0.5)
ON CONFLICT ("provider", "model") DO NOTHING;
