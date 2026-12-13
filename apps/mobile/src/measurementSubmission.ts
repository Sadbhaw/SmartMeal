import { ApiRequestError } from "./authenticatedRequest";

export const createMeasurementSubmitGate = () => {
  let active = false;
  return {
    acquire: () => { if (active) return false; active = true; return true; },
    release: () => { active = false; },
  };
};

export type MeasurementSubmissionOutcome = "saved" | "unknown_not_found" | "unknown_unreconciled";

/** Sends once. Unknown network outcomes trigger one history refresh, never an automatic resubmit. */
export async function submitMeasurementWithReconciliation(
  send: () => Promise<unknown>,
  refreshAndFind: () => Promise<boolean>,
): Promise<MeasurementSubmissionOutcome> {
  try { await send(); return "saved"; }
  catch (error) {
    if (!(error instanceof ApiRequestError) || (error.status !== 0 && error.code !== "network_error")) throw error;
    try { return await refreshAndFind() ? "saved" : "unknown_not_found"; }
    catch { return "unknown_unreconciled"; }
  }
}
