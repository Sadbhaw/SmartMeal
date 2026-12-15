import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { Pool } from "pg";
import { MealService } from "./mealService.js";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";

interface CreateMealEntryBody {
  food_id: number;
  meal_type_id: number;
  quantity_value: number;
  quantity_unit: string;
  logged_date: string;
  logged_time?: string;
}

interface UpdateMealEntryBody {
  food_id: number;
  meal_type_id: number;
  quantity_value: number;
  quantity_unit: string;
  logged_date: string;
  logged_time?: string;
}

interface MealQuerystring {
  date: string;
}

const isRealCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

function validEntry(body: CreateMealEntryBody | undefined): body is CreateMealEntryBody {
  return !!body && [body.food_id, body.meal_type_id].every(id =>
    Number.isInteger(id) && id > 0 && id <= 2147483647) &&
    Number.isFinite(body.quantity_value) && body.quantity_value >= 0.005 && body.quantity_value <= 99999999.99 &&
    typeof body.quantity_unit === "string" && !!body.quantity_unit.trim() && body.quantity_unit.length <= 50 &&
    typeof body.logged_date === "string" && isRealCalendarDate(body.logged_date) &&
    (body.logged_time == null || (typeof body.logged_time === "string" &&
      /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/.test(body.logged_time)));
}

export const mealRoutes = (fastify: FastifyInstance, pool: Pool) => {
  const mealService = new MealService(pool);

  // Get meal types
  fastify.get(
    "/api/meals/types",
    { preHandler: authMiddleware },
    async (request: AuthenticatedRequest, reply: FastifyReply) => {
      try {
        const types = await mealService.getMealTypes();
        reply.code(200).send({
          status: "success",
          data: types,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve meal types",
        });
      }
    }
  );

  // Create meal entry
  fastify.post<{ Body: CreateMealEntryBody }>(
    "/api/meals",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Body: CreateMealEntryBody }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      if (!validEntry(request.body)) {
        return reply.code(400).send({ status: "error", message: "Invalid meal entry" });
      }
      const { food_id, meal_type_id, quantity_value, quantity_unit, logged_date, logged_time } = request.body;

      try {
        const entry = await mealService.createMealEntry(
          authRequest.user.userId,
          food_id,
          meal_type_id,
          quantity_value,
          quantity_unit,
          logged_date,
          logged_time
        );

        reply.code(201).send({
          status: "success",
          data: entry,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Cannot log meals for future dates") {
          reply.code(400).send({
            status: "error",
            message,
          });
        } else if (message === "Meal entry not found" || message === "Food not found") {
          reply.code(404).send({
            status: "error",
            message,
          });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to create meal entry",
          });
        }
      }
    }
  );

  // Get meals for a date
  fastify.get<{ Querystring: MealQuerystring }>(
    "/api/meals",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Querystring: MealQuerystring }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const date = request.query.date;

      if (typeof date !== "string" || !isRealCalendarDate(date)) {
        reply.code(400).send({
          status: "error",
          message: "A valid date is required",
        });
        return;
      }

      try {
        const entries = await mealService.getMealEntriesForDate(authRequest.user.userId, date);

        reply.code(200).send({
          status: "success",
          data: entries,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve meals",
        });
      }
    }
  );

  // Get daily nutrition summary
  fastify.get<{ Querystring: MealQuerystring }>(
    "/api/meals/summary",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Querystring: MealQuerystring }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const date = request.query.date;

      if (!date) {
        reply.code(400).send({
          status: "error",
          message: "date query parameter is required",
        });
        return;
      }
      if (!isRealCalendarDate(date)) {
        reply.code(400).send({ status: "error", code: "invalid_date", message: "date must be a real YYYY-MM-DD calendar date" });
        return;
      }

      try {
        const summary = await mealService.getDailyNutritionSummary(authRequest.user.userId, date);

        reply.code(200).send({
          status: "success",
          data: summary,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve nutrition summary",
        });
      }
    }
  );

  // Get meal entry by ID
  fastify.get<{ Params: { id: string } }>(
    "/api/meals/:id",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const entryId = Number(request.params.id);

      if (!/^[1-9]\d*$/.test(request.params.id) || entryId > 2147483647) {
        reply.code(400).send({
          status: "error",
          message: "Invalid entry ID",
        });
        return;
      }

      try {
        const entry = await mealService.getMealEntryById(authRequest.user.userId, entryId);

        if (!entry) {
          reply.code(404).send({
            status: "error",
            message: "Meal entry not found",
          });
          return;
        }

        reply.code(200).send({
          status: "success",
          data: entry,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve meal entry",
        });
      }
    }
  );

  // Update meal entry
  fastify.put<{ Params: { id: string }; Body: UpdateMealEntryBody }>(
    "/api/meals/:id",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Params: { id: string }; Body: UpdateMealEntryBody }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const entryId = Number(request.params.id);

      if (!/^[1-9]\d*$/.test(request.params.id) || entryId > 2147483647) {
        reply.code(400).send({
          status: "error",
          message: "Invalid entry ID",
        });
        return;
      }

      if (!validEntry(request.body)) {
        return reply.code(400).send({ status: "error", message: "Invalid meal entry" });
      }
      const { food_id, meal_type_id, quantity_value, quantity_unit, logged_date, logged_time } = request.body;

      try {
        const entry = await mealService.updateMealEntry(
          authRequest.user.userId,
          entryId,
          food_id,
          meal_type_id,
          quantity_value,
          quantity_unit,
          logged_date,
          logged_time
        );

        reply.code(200).send({
          status: "success",
          data: entry,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Meal entry not found" || message === "Food not found") {
          reply.code(404).send({
            status: "error",
            message,
          });
        } else if (message === "Cannot log meals for future dates") {
          reply.code(400).send({
            status: "error",
            message,
          });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to update meal entry",
          });
        }
      }
    }
  );

  // Delete meal entry
  fastify.delete<{ Params: { id: string } }>(
    "/api/meals/:id",
    { preHandler: authMiddleware },
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const authRequest = request as AuthenticatedRequest;
      
      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const entryId = Number(request.params.id);

      if (!/^[1-9]\d*$/.test(request.params.id) || entryId > 2147483647) {
        reply.code(400).send({
          status: "error",
          message: "Invalid entry ID",
        });
        return;
      }

      try {
        await mealService.deleteMealEntry(authRequest.user.userId, entryId);

        reply.code(200).send({
          status: "success",
          message: "Meal entry deleted",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message === "Meal entry not found" || message === "Food not found") {
          reply.code(404).send({
            status: "error",
            message,
          });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to delete meal entry",
          });
        }
      }
    }
  );
};
