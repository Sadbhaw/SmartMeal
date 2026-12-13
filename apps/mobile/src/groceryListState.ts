export type GroceryListPresentation =
  | "loading"
  | "empty"
  | "initial-error"
  | "content"
  | "content-error";

/** Shares an active list request so repeated retry/refresh taps do not duplicate it. */
export class SingleFlightRequest {
  private active: Promise<unknown> | null = null;

  run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active) return this.active as Promise<T>;

    const request = operation();
    const tracked = request.finally(() => {
      if (this.active === tracked) this.active = null;
    });
    this.active = tracked;
    return tracked;
  }
}

export const getGroceryListPresentation = (state: {
  loading: boolean;
  hasItems: boolean;
  hasError: boolean;
}): GroceryListPresentation => {
  if (state.hasError) return state.hasItems ? "content-error" : "initial-error";
  if (state.loading && !state.hasItems) return "loading";
  if (state.hasItems) return "content";
  return "empty";
};
