/**
 * Pure orchestration for the "Add to Meal Plan" confirm action.
 *
 * The add (POST) and the subsequent plan refresh (GET) are separate concerns
 * with separate failure modes. Keeping them apart means a successful add is
 * never reported as a failure just because the refresh failed, and a refresh
 * retry can be offered without re-submitting the item (D2).
 */

export type AddFlowResult =
  | { status: "added"; refreshError: string | null }
  | { status: "add_failed"; message: string };

/**
 * Runs the add-then-refresh flow.
 *
 * - `addPlannedItem` failing  -> `{ status: "add_failed", message }`
 * - `addPlannedItem` succeeding and `loadPlan` failing
 *   -> `{ status: "added", refreshError }` (the item WAS added)
 * - both succeeding -> `{ status: "added", refreshError: null }`
 */
export const runAddFlow = async (
  addPlannedItem: () => Promise<void>,
  loadPlan: () => Promise<void>
): Promise<AddFlowResult> => {
  let addError: string;
  try {
    await addPlannedItem();
  } catch (err) {
    addError = err instanceof Error ? err.message : "Failed to add food";
    return { status: "add_failed", message: addError };
  }
  let refreshError: string | null = null;
  try {
    await loadPlan();
  } catch (err) {
    refreshError = err instanceof Error ? err.message : "Failed to refresh meal plan";
  }
  return { status: "added", refreshError };
};