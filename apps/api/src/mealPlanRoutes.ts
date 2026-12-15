import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { Pool } from "pg";
import { MealPlanService, MealPlanCategory, isValidPlannedServings } from "./mealPlanService.js";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";

interface AddPlannedItemBody {
  food_id: number;
  meal_type: string;
  servings: number;
}

interface UpdatePlannedItemBody {
  food_id?: number;
  meal_type?: string;
  servings?: number;
}

interface MealPlanParams {
  date: string;
}

interface MealPlanItemParams {
  date: string;
  itemId: string;
}

const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
const MAX_SERIAL_ID = 2_147_483_647;

const isRequestBody = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parsePositiveItemId = (value: string): number | null => {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= MAX_SERIAL_ID ? id : null;
};

const isValidDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

export const registerMealPlanRoutes = (fastify: FastifyInstance, pool: Pool) => {
  const mealPlanService = new MealPlanService(pool);

  // Get meal plan for a date
  fastify.get<{ Params: MealPlanParams }>(
    "/api/meal-plan/:date",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Params: MealPlanParams }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }

      const { date } = request.params;

      if (!isValidDate(date)) {
        reply.code(400).send({
          status: "error",
          message: "Invalid date format, expected YYYY-MM-DD",
        });
        return;
      }

      try {
        const plan = await mealPlanService.getPlanByDate(authRequest.user.userId, date);
        reply.code(200).send({ status: "success", data: plan });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve meal plan",
        });
      }
    }
  );
  // Add a planned item
  fastify.post<{ Params: MealPlanParams; Body: AddPlannedItemBody }>(
    "/api/meal-plan/:date/items",
    { preHandler: authMiddleware },
    async (
      request: FastifyRequest<{ Params: MealPlanParams; Body: AddPlannedItemBody }>,
      reply: FastifyReply
    ) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }

      const { date } = request.params;
      if (!isRequestBody(request.body)) {
        reply.code(400).send({ status: "error", message: "Invalid request: expected a JSON object" });
        return;
      }
      const body = request.body as unknown as AddPlannedItemBody;
      const { food_id, meal_type, servings } = body;

      if (!isValidDate(date)) {
        reply.code(400).send({
          status: "error",
          message: "Invalid date format, expected YYYY-MM-DD",
        });
        return;
      }

      if (
        food_id === undefined ||
        !Number.isInteger(food_id) ||
        food_id <= 0 ||
        !MEAL_TYPES.includes(meal_type) ||
        !isValidPlannedServings(servings)
      ) {
        reply.code(400).send({
          status: "error",
          message: "Invalid request: food_id, meal_type and servings are required",
        });
        return;
      }

      try {
        const plan = await mealPlanService.addPlannedFood(
          authRequest.user.userId,
          date,
          food_id,
          meal_type,
          servings
        );
        reply.code(201).send({ status: "success", data: plan });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Meal plan item not found" || message === "Food not found") {
          reply.code(404).send({ status: "error", message });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to add planned item",
          });
        }
      }
    }
  );

  // Update a planned item
  fastify.put<{ Params: MealPlanItemParams; Body: UpdatePlannedItemBody }>(
    "/api/meal-plan/:date/items/:itemId",
    { preHandler: authMiddleware },
    async (
      request: FastifyRequest<{ Params: MealPlanItemParams; Body: UpdatePlannedItemBody }>,
      reply: FastifyReply
    ) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }

      const { date, itemId } = request.params;
      if (!isRequestBody(request.body)) {
        reply.code(400).send({ status: "error", message: "Invalid request: expected a JSON object" });
        return;
      }
      const body = request.body as unknown as UpdatePlannedItemBody;
      const { food_id, meal_type, servings } = body;

      if (!isValidDate(date)) {
        reply.code(400).send({
          status: "error",
          message: "Invalid date format, expected YYYY-MM-DD",
        });
        return;
      }

      const itemIdNum = parsePositiveItemId(itemId);
      if (itemIdNum === null) {
        reply.code(400).send({ status: "error", message: "Invalid item ID" });
        return;
      }

      if (
        (food_id !== undefined && (!Number.isInteger(food_id) || food_id <= 0)) ||
        (meal_type !== undefined && !MEAL_TYPES.includes(meal_type)) ||
        (servings !== undefined && !isValidPlannedServings(servings))
      ) {
        reply.code(400).send({
          status: "error",
          message: "Invalid request: food_id, meal_type and servings are invalid",
        });
        return;
      }

      if (food_id === undefined && meal_type === undefined && servings === undefined) {
        reply.code(400).send({
          status: "error",
          message: "At least one of food_id, meal_type or servings is required",
        });
        return;
      }

      try {
        const plan = await mealPlanService.updatePlannedFood(
          authRequest.user.userId,
          date,
          itemIdNum,
          {
            foodId: food_id,
            mealType: meal_type as MealPlanCategory | undefined,
            servings,
          }
        );
        reply.code(200).send({ status: "success", data: plan });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Meal plan item not found" || message === "Food not found") {
          reply.code(404).send({ status: "error", message });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to update planned item",
          });
        }
      }
    }
  );

  // Remove a planned item
  fastify.delete<{ Params: MealPlanItemParams }>(
    "/api/meal-plan/:date/items/:itemId",
    { preHandler: authMiddleware },
    async (
      request: FastifyRequest<{ Params: MealPlanItemParams }>,
      reply: FastifyReply
    ) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }

      const { date, itemId } = request.params;

      if (!isValidDate(date)) {
        reply.code(400).send({
          status: "error",
          message: "Invalid date format, expected YYYY-MM-DD",
        });
        return;
      }

      const itemIdNum = parsePositiveItemId(itemId);
      if (itemIdNum === null) {
        reply.code(400).send({ status: "error", message: "Invalid item ID" });
        return;
      }

      try {
        const plan = await mealPlanService.removePlannedFood(
          authRequest.user.userId,
          date,
          itemIdNum
        );
        reply.code(200).send({ status: "success", data: plan });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Meal plan item not found" || message === "Food not found") {
          reply.code(404).send({ status: "error", message });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to remove planned item",
          });
        }
      }
    }
  );
};
