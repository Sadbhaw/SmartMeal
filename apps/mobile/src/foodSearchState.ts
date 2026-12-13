import type { Food, SearchResult } from "./foodSearchClientCore";
import { LatestRequestGate } from "./latestRequest";

const pageSize = 50;
type Search = (query: string, category: number | undefined, limit: number, offset: number) => Promise<SearchResult>;

export interface FoodSearchState {
  query: string;
  category?: number;
  foods: Food[];
  status: "idle" | "loading" | "empty" | "results" | "loading-more" | "error" | "page-error";
  nextOffset?: number;
  error?: string;
}

export const idleFoodSearch: FoodSearchState = { query: "", foods: [], status: "idle" };

export function createFoodSearchState(search: Search, publish: (state: FoodSearchState) => void) {
  const gate = new LatestRequestGate();
  let current = idleFoodSearch;

  function update(state: FoodSearchState) {
    // FlatList can fire onEndReached twice before React renders the loading state.
    current = state;
    publish(state);
  }

  async function load(query: string, category: number | undefined, offset: number) {
    const request = gate.begin();
    const foods = offset === 0 ? [] : current.foods;
    update({ query, category, foods, status: offset ? "loading-more" : "loading" });
    try {
      const page = await search(query, category, pageSize, offset);
      if (!gate.isCurrent(request)) return;
      const combined = offset ? foods.concat(page.foods) : page.foods;
      update({
        query, category, foods: combined,
        status: combined.length ? "results" : "empty",
        nextOffset: page.pagination.hasMore ? offset + pageSize : undefined,
      });
    } catch (error) {
      if (!gate.isCurrent(request)) return;
      update({
        query, category, foods, status: offset ? "page-error" : "error", nextOffset: offset,
        error: error instanceof Error ? error.message : "Unable to load foods.",
      });
    }
  }

  function change(query: string, category?: number) {
    if (query === current.query && category === current.category) return;
    if (!query && category === undefined) {
      gate.invalidate();
      update(idleFoodSearch);
      return;
    }
    return load(query, category, 0);
  }

  return {
    setQuery: (query: string) => change(query, current.category),
    setCategory: (category?: number) => change(current.query, category),
    loadMore: () => {
      if (current.status === "results" && current.nextOffset !== undefined) {
        return load(current.query, current.category, current.nextOffset);
      }
    },
    retry: () => {
      if (current.status === "error" || current.status === "page-error") {
        return load(current.query, current.category, current.nextOffset ?? 0);
      }
    },
    invalidate: () => gate.invalidate(),
  };
}
