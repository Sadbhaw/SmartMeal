import type { GoalAssignment, PrimaryGoalCode } from "./personalizationClient";

export interface GoalManagementClient {
  assignPrimaryGoal(goal: PrimaryGoalCode): Promise<GoalAssignment>;
}

export const assignPrimaryGoalAndRefresh = async (
  goal: PrimaryGoalCode,
  client: GoalManagementClient,
  refresh: () => Promise<void>,
): Promise<GoalAssignment> => {
  const assignment = await client.assignPrimaryGoal(goal);
  await refresh();
  return assignment;
};
