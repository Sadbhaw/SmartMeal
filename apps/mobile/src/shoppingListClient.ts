import { authClient } from "./authClient";

const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000";

export interface ShoppingListItem {
  id: number;
  user_id: number;
  name: string;
  quantity_value: number | null;
  quantity_unit: string | null;
  is_checked: boolean;
  created_at: string;
  updated_at: string;
  food_id: number | null;
  generation_id: number | null;
  origin: "manual" | "generated";
  plan_date: string | null;
  is_purchased?: boolean;
  purchased_at?: string | null;
  received_quantity?: number | null;
  received_unit?: string | null;
}

export interface ShoppingPreviewRow {
  food_id: number;
  food_name: string;
  required_quantity: number;
  available_quantity: number | null;
  known_compatible_quantity: number;
  missing_quantity: number | null;
  unit: string;
  status: "missing" | "partially_available" | "fully_available" | "unresolved";
  unresolved_reasons: string[];
}

export interface ShoppingPreview {
  plan_date: string;
  rows: ShoppingPreviewRow[];
  summary: {
    requirement_count: number;
    purchase_required_count: number;
    fully_available_count: number;
    unresolved_count: number;
    unlinked_inventory_count: number;
  };
}

export interface ShoppingListGeneration {
  id: number;
  user_id: number;
  plan_date: string;
  created_at: string;
  items: ShoppingListItem[];
}

export interface ShoppingPurchaseResult {
  already_purchased: boolean;
  id: number;
  shopping_list_item_id: number;
  received_quantity: number;
  unit: string;
  inventory_item_id: number | null;
  purchased_at: string;
}

export interface ShoppingListItemInput {
  name: string;
  quantity_value?: number | null;
  quantity_unit?: string | null;
  is_checked?: boolean;
}

class ShoppingListClient {
  private normalizeItem(item: any): ShoppingListItem {
    return {
      ...item,
      quantity_value: item.quantity_value === null ? null : Number(item.quantity_value),
      food_id: item.food_id === null || item.food_id === undefined ? null : Number(item.food_id),
      generation_id: item.generation_id === null || item.generation_id === undefined ? null : Number(item.generation_id),
      origin: item.origin === "generated" ? "generated" : "manual",
      plan_date: item.plan_date ?? null,
      received_quantity: item.received_quantity === null || item.received_quantity === undefined
        ? null : Number(item.received_quantity),
    };
  }

  async getItems(): Promise<ShoppingListItem[]> {
    const token = await authClient.getAccessToken();
    if (!token) {
      throw new Error("No access token available");
    }

    const response = await fetch(`${API_URL}/api/shopping-list`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error("Failed to fetch shopping list");
    }

    const data = await response.json();
    return data.data.map((item: any) => this.normalizeItem(item));
  }

  async preview(planDate: string): Promise<ShoppingPreview> {
    const token = await authClient.getAccessToken();
    if (!token) throw new Error("No access token available");
    const response = await fetch(`${API_URL}/api/shopping-list/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ plan_date: planDate }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to preview shopping list");
    return data.data;
  }

  async generate(planDate: string): Promise<ShoppingListGeneration> {
    const token = await authClient.getAccessToken();
    if (!token) throw new Error("No access token available");
    const response = await fetch(`${API_URL}/api/shopping-list/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ plan_date: planDate }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to generate shopping list");
    return { ...data.data, items: data.data.items.map((item: any) => this.normalizeItem(item)) };
  }

  async purchase(id: number, receivedQuantity: number, unit: string): Promise<ShoppingPurchaseResult> {
    const token = await authClient.getAccessToken();
    if (!token) throw new Error("No access token available");
    const response = await fetch(`${API_URL}/api/shopping-list/${id}/purchase`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ received_quantity: receivedQuantity, unit }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to confirm purchase");
    return {
      ...data.data,
      received_quantity: Number(data.data.received_quantity),
    };
  }

  async createItem(input: ShoppingListItemInput): Promise<ShoppingListItem> {
    const token = await authClient.getAccessToken();
    if (!token) {
      throw new Error("No access token available");
    }

    const response = await fetch(`${API_URL}/api/shopping-list`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: input.name,
        quantity_value: input.quantity_value ?? null,
        quantity_unit: input.quantity_unit ?? null,
        is_checked: input.is_checked ?? false,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to create shopping list item");
    }

    const data = await response.json();
    return this.normalizeItem(data.data);
  }

  async updateItem(id: number, input: ShoppingListItemInput): Promise<ShoppingListItem> {
    const token = await authClient.getAccessToken();
    if (!token) {
      throw new Error("No access token available");
    }

    const response = await fetch(`${API_URL}/api/shopping-list/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: input.name,
        quantity_value: input.quantity_value ?? null,
        quantity_unit: input.quantity_unit ?? null,
        is_checked: input.is_checked ?? false,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update shopping list item");
    }

    const data = await response.json();
    return this.normalizeItem(data.data);
  }

  async deleteItem(id: number): Promise<void> {
    const token = await authClient.getAccessToken();
    if (!token) {
      throw new Error("No access token available");
    }

    const response = await fetch(`${API_URL}/api/shopping-list/${id}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to delete shopping list item");
    }
  }
}

export const shoppingListClient = new ShoppingListClient();

export const getShoppingListItems = () => shoppingListClient.getItems();
export const createShoppingListItem = (input: ShoppingListItemInput) =>
  shoppingListClient.createItem(input);
export const updateShoppingListItem = (id: number, input: ShoppingListItemInput) =>
  shoppingListClient.updateItem(id, input);
export const deleteShoppingListItem = (id: number) =>
  shoppingListClient.deleteItem(id);
export const previewShoppingList = (planDate: string) => shoppingListClient.preview(planDate);
export const generateShoppingList = (planDate: string) => shoppingListClient.generate(planDate);
export const purchaseShoppingListItem = (id: number, receivedQuantity: number, unit: string) =>
  shoppingListClient.purchase(id, receivedQuantity, unit);
