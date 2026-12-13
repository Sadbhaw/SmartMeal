CREATE TABLE shopping_list_generations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_shopping_list_generations_id_user UNIQUE (id, user_id)
);

CREATE INDEX idx_shopping_list_generations_user_created
  ON shopping_list_generations(user_id, created_at DESC, id DESC);

ALTER TABLE shopping_list_items
  ALTER COLUMN quantity_value TYPE NUMERIC(18, 6)
    USING quantity_value::NUMERIC(18, 6),
  ADD COLUMN food_id INTEGER NULL REFERENCES foods(id) ON DELETE SET NULL,
  ADD COLUMN generation_id INTEGER NULL,
  ADD CONSTRAINT uq_shopping_list_items_id_user UNIQUE (id, user_id),
  ADD CONSTRAINT fk_shopping_list_items_generation_user
    FOREIGN KEY (generation_id, user_id)
    REFERENCES shopping_list_generations(id, user_id)
    ON DELETE RESTRICT;

CREATE INDEX idx_shopping_list_items_user_generation
  ON shopping_list_items(user_id, generation_id);
