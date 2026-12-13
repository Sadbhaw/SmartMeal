import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { Pool } from "pg";
import { ShoppingListService } from "./shoppingListService.js";
import { SmartShoppingListService, ShoppingPurchaseError, UnresolvedShoppingRequirementsError } from "./smartShoppingListService.js";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";

interface CreateShoppingListItemBody {
  name: string;
  quantity_value?: number | null;
  quantity_unit?: string | null;
  is_checked?: boolean;
}

interface UpdateShoppingListItemBody {
  name: string;
  quantity_value?: number | null;
  quantity_unit?: string | null;
  is_checked?: boolean;
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const validateShoppingListBody = (
  body: CreateShoppingListItemBody | UpdateShoppingListItemBody
): string | null => {
  if (!body.name || typeof body.name !== "string" || body.name.trim().length === 0) {
    return "name is required";
  }

  if (body.name.trim().length > 255) {
    return "name must be 255 characters or fewer";
  }

  if (body.quantity_value !== undefined && body.quantity_value !== null) {
    if (!isFiniteNumber(body.quantity_value) || body.quantity_value < 0) {
      return "quantity_value must be a finite number greater than or equal to 0";
    }
  }

  if (body.quantity_unit !== undefined && body.quantity_unit !== null) {
    if (typeof body.quantity_unit !== "string") {
      return "quantity_unit must be a string";
    }
    if (body.quantity_unit.length > 50) {
      return "quantity_unit must be 50 characters or fewer";
    }
  }

  if (body.is_checked !== undefined && typeof body.is_checked !== "boolean") {
    return "is_checked must be a boolean";
  }

  return null;
};

const parseItemId = (raw: string): number | null => {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
};

const isValidPlanDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

export const shoppingListRoutes = (fastify: FastifyInstance, pool: Pool) => {
  const shoppingListService = new ShoppingListService(pool);
  const smartShoppingListService = new SmartShoppingListService(pool);

  fastify.post<{ Body: { plan_date: string } }>(
    "/api/shopping-list/preview",
    { preHandler: authMiddleware },
    async (request, reply) => {
      const authRequest = request as AuthenticatedRequest;
      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }
      const body = request.body as unknown as { plan_date?: unknown };
      if (!isValidPlanDate(body?.plan_date)) {
        reply.code(400).send({ status: "error", message: "plan_date must be a valid YYYY-MM-DD date" });
        return;
      }
      try {
        const preview = await smartShoppingListService.preview(authRequest.user.userId, body.plan_date);
        reply.code(200).send({ status: "success", data: preview });
      } catch (err) {
        reply.code(500).send({ status: "error", message: "Failed to preview shopping requirements" });
      }
    }
  );

  fastify.post<{ Body: { plan_date: string } }>(
    "/api/shopping-list/generations",
    { preHandler: authMiddleware },
    async (request, reply) => {
      const authRequest = request as AuthenticatedRequest;
      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }
      const body = request.body as unknown as { plan_date?: unknown };
      if (!isValidPlanDate(body?.plan_date)) {
        reply.code(400).send({ status: "error", message: "plan_date must be a valid YYYY-MM-DD date" });
        return;
      }
      try {
        const generation = await smartShoppingListService.generate(authRequest.user.userId, body.plan_date);
        reply.code(201).send({ status: "success", data: generation });
      } catch (err) {
        if (err instanceof UnresolvedShoppingRequirementsError) {
          reply.code(409).send({ status: "error", message: err.message });
        } else {
          reply.code(500).send({ status: "error", message: "Failed to generate shopping list" });
        }
      }
    }
  );

  fastify.get(
    "/api/shopping-list/generations",
    { preHandler: authMiddleware },
    async (request, reply) => {
      const authRequest = request as AuthenticatedRequest;
      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }
      try {
        const generations = await smartShoppingListService.listGenerations(authRequest.user.userId);
        reply.code(200).send({ status: "success", data: generations });
      } catch {
        reply.code(500).send({ status: "error", message: "Failed to retrieve shopping-list generations" });
      }
    }
  );

  fastify.get<{ Params: { generationId: string } }>(
    "/api/shopping-list/generations/:generationId",
    { preHandler: authMiddleware },
    async (request, reply) => {
      const authRequest = request as AuthenticatedRequest;
      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }
      const generationId = parseItemId(request.params.generationId);
      if (generationId === null) {
        reply.code(400).send({ status: "error", message: "Invalid generation ID" });
        return;
      }
      try {
        const generation = await smartShoppingListService.getGeneration(authRequest.user.userId, generationId);
        if (!generation) {
          reply.code(404).send({ status: "error", message: "Shopping-list generation not found" });
          return;
        }
        reply.code(200).send({ status: "success", data: generation });
      } catch {
        reply.code(500).send({ status: "error", message: "Failed to retrieve shopping-list generation" });
      }
    }
  );

  fastify.post<{
    Params: { id: string };
    Body: { received_quantity: number; unit: string };
  }>(
    "/api/shopping-list/:id/purchase",
    { preHandler: authMiddleware },
    async (request, reply) => {
      const authRequest = request as AuthenticatedRequest;
      if (!authRequest.user) {
        reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
        return;
      }
      const itemId = parseItemId(request.params.id);
      if (itemId === null) {
        reply.code(400).send({ status: "error", message: "Invalid item ID" });
        return;
      }
      const body = request.body as unknown as { received_quantity?: unknown; unit?: unknown };
      if (typeof body?.received_quantity !== "number" || !Number.isFinite(body.received_quantity) ||
          typeof body.unit !== "string" || body.unit.trim().length === 0 || body.unit.length > 50) {
        reply.code(400).send({ status: "error", message: "received_quantity and unit are required" });
        return;
      }
      try {
        const result = await smartShoppingListService.purchase(
          authRequest.user.userId,
          itemId,
          body.received_quantity,
          body.unit
        );
        reply.code(200).send({ status: "success", data: result });
      } catch (err) {
        if (err instanceof ShoppingPurchaseError) {
          reply.code(err.statusCode).send({ status: "error", message: err.message });
        } else {
          reply.code(500).send({ status: "error", message: "Failed to confirm purchase" });
        }
      }
    }
  );

  // List all shopping list items for the authenticated user
  fastify.get(
    "/api/shopping-list",
    { preHandler: authMiddleware },
    async (request: AuthenticatedRequest, reply: FastifyReply) => {
      if (!request.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      try {
        const items = await shoppingListService.getItems(request.user.userId);
        reply.code(200).send({
          status: "success",
          data: items,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve shopping list items",
        });
      }
    }
  );

  // Create a shopping list item
  fastify.post<{ Body: CreateShoppingListItemBody }>(
    "/api/shopping-list",
    { preHandler: authMiddleware },
    async (
      request: FastifyRequest<{ Body: CreateShoppingListItemBody }>,
      reply: FastifyReply
    ) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const body = request.body as unknown as CreateShoppingListItemBody;
      const validationError = validateShoppingListBody(body);

      if (validationError) {
        reply.code(400).send({
          status: "error",
          message: validationError,
        });
        return;
      }

      try {
        const item = await shoppingListService.createItem(
          authRequest.user.userId,
          body.name.trim(),
          body.quantity_value ?? null,
          body.quantity_unit ?? null,
          body.is_checked ?? false
        );

        reply.code(201).send({
          status: "success",
          data: item,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to create shopping list item",
        });
      }
    }
  );

  // Update a shopping list item
  fastify.put<{ Params: { id: string }; Body: UpdateShoppingListItemBody }>(
    "/api/shopping-list/:id",
    { preHandler: authMiddleware },
    async (
      request: FastifyRequest<{ Params: { id: string }; Body: UpdateShoppingListItemBody }>,
      reply: FastifyReply
    ) => {
      const authRequest = request as AuthenticatedRequest;

      if (!authRequest.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const itemId = parseItemId(request.params.id);

      if (itemId === null) {
        reply.code(400).send({
          status: "error",
          message: "Invalid item ID",
        });
        return;
      }

      const body = request.body as unknown as UpdateShoppingListItemBody;
      const validationError = validateShoppingListBody(body);

      if (validationError) {
        reply.code(400).send({
          status: "error",
          message: validationError,
        });
        return;
      }

      try {
        const item = await shoppingListService.updateItem(
          authRequest.user.userId,
          itemId,
          body.name.trim(),
          body.quantity_value ?? null,
          body.quantity_unit ?? null,
          body.is_checked ?? false
        );

        reply.code(200).send({
          status: "success",
          data: item,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message.includes("not found")) {
          reply.code(404).send({
            status: "error",
            message,
          });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to update shopping list item",
            details: message,
          });
        }
      }
    }
  );

  // Delete a shopping list item
  fastify.delete<{ Params: { id: string } }>(
    "/api/shopping-list/:id",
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

      const itemId = parseItemId(request.params.id);

      if (itemId === null) {
        reply.code(400).send({
          status: "error",
          message: "Invalid item ID",
        });
        return;
      }

      try {
        await shoppingListService.deleteItem(authRequest.user.userId, itemId);

        reply.code(200).send({
          status: "success",
          message: "Shopping list item deleted",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message.includes("not found")) {
          reply.code(404).send({
            status: "error",
            message,
          });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to delete shopping list item",
            details: message,
          });
        }
      }
    }
  );
};
