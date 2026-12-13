ALTER TABLE grocery_items
  ALTER COLUMN quantity_value TYPE NUMERIC(18, 6)
    USING quantity_value::NUMERIC(18, 6);

CREATE TABLE shopping_list_purchases (
  id SERIAL PRIMARY KEY,
  shopping_list_item_id INTEGER NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  received_quantity NUMERIC(18, 6) NOT NULL CHECK (received_quantity > 0),
  unit VARCHAR(50) NOT NULL CHECK (btrim(unit) <> ''),
  inventory_item_id INTEGER NULL REFERENCES grocery_items(id) ON DELETE SET NULL,
  purchased_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_shopping_list_purchases_item_user
    FOREIGN KEY (shopping_list_item_id, user_id)
    REFERENCES shopping_list_items(id, user_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_shopping_list_purchases_user_purchased
  ON shopping_list_purchases(user_id, purchased_at DESC);
