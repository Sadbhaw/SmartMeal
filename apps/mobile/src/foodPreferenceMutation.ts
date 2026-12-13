/** Immediate in-memory guard for overlapping preference mutations in one Profile section. */
export const createFoodPreferenceMutationGate = () => {
  let active = false;
  return {
    acquire: () => { if (active) return false; active = true; return true; },
    release: () => { active = false; },
  };
};
