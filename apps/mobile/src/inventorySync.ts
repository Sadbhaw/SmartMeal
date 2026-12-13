import type { InventoryItem } from "./groceryClient";
import type { ShoppingPurchaseResult } from "./shoppingListClient";
import { SingleFlightRequest } from "./groceryListState";
import { LatestRequestGate } from "./latestRequest";

export interface InventoryState {
  items: InventoryItem[];
  busy: boolean;
  failed: boolean;
  purchasePendingRefresh: boolean;
}

export const initialInventory: InventoryState = {
  items: [], busy: false, failed: false, purchasePendingRefresh: false,
};

// One coordinator per authenticated MainFlow, shared by both retained grocery screens.
export function createInventorySync(read: () => Promise<InventoryItem[]>, publish: (state: InventoryState) => void) {
  let state = initialInventory;
  const gate = new LatestRequestGate();
  let flight = new SingleFlightRequest();
  let session: symbol | null = null;

  function update(next: InventoryState) {
    // A retry from the completion notification must not join the finished GET.
    if (!next.busy) flight = new SingleFlightRequest();
    state = next;
    publish(next);
  }

  function refresh() {
    if (!session) return;
    return flight.run(async () => {
      const request = gate.begin();
      update({ ...state, busy: true, failed: state.purchasePendingRefresh && state.failed });
      try {
        const items = await read();
        if (gate.isCurrent(request)) update({ ...initialInventory, items });
      } catch {
        if (gate.isCurrent(request)) update({ ...state, busy: false, failed: true });
      }
    });
  }

  function afterMutation(purchased = false) {
    // A GET started before this write cannot confirm the resulting stock.
    if (purchased && !state.purchasePendingRefresh) {
      state = { ...state, purchasePendingRefresh: true, failed: false };
    }
    flight = new SingleFlightRequest();
    return refresh();
  }

  async function purchase(submit: () => Promise<ShoppingPurchaseResult>) {
    const owner = session;
    if (!owner) return;
    const result = await submit();
    if (owner !== session) return;
    void afterMutation(true);
    return result;
  }

  function startSession() {
    session = Symbol();
    update(initialInventory);
    return () => {
      session = null;
      gate.invalidate();
      flight = new SingleFlightRequest();
      state = initialInventory;
    };
  }

  return { refresh, afterMutation, purchase, startSession };
}

export type InventorySync = ReturnType<typeof createInventorySync>;
