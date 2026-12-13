import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { authMiddleware, type AuthenticatedRequest } from "./middleware.js";
import {
  ContractValidationError,
  parseBodyMeasurementCreateRequest,
  parseBodyMeasurementRequest,
  parseConsentEventRequest,
  parseFoodPreferenceRequest,
  parseGoalAssignmentRequest,
  parseGoalLifecycleRequest,
  parseIdempotencyKey,
  parseLifestylePreferencesRequest,
  parseOnboardingProgressRequest,
  parseRecommendationFeedbackRequest,
  parseTargetHistoryQuery,
} from "./personalizationContracts.js";
import { PersonalizationError, PersonalizationService } from "./personalizationService.js";

const positiveId = (value: string): number | null => {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const sendError = (reply: FastifyReply, error: unknown) => {
  if (error instanceof ContractValidationError) {
    return reply.code(400).send({ status: "error", code: "validation_error", message: "Validation failed", errors: error.issues });
  }
  if (error instanceof PersonalizationError) {
    return reply.code(error.statusCode).send({ status: "error", code: error.code, message: error.message });
  }
  if (typeof error === "object" && error !== null && "code" in error) {
    if (error.code === "23505") return reply.code(409).send({ status: "error", code: "conflict", message: "The requested change conflicts with existing data" });
    if (error.code === "23503" || error.code === "23514") return reply.code(400).send({ status: "error", code: "constraint_violation", message: "The request violates a supported data constraint" });
  }
  return reply.code(500).send({ status: "error", code: "internal_error", message: "The request could not be completed" });
};

export function registerPersonalizationRoutes(app: FastifyInstance, pool: Pool): void {
  const service = new PersonalizationService(pool);
  const protectedRoute = { preHandler: [authMiddleware] };

  app.get("/api/profile/measurements", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const query = request.query as Record<string, unknown>;
      const allowed = new Set(["measurement_type", "from", "to"]);
      if (Object.keys(query).some((key) => !allowed.has(key))) throw new ContractValidationError(["Query contains unsupported fields"]);
      const { from, to } = parseTargetHistoryQuery({ ...(query.from !== undefined ? { from: query.from } : {}), ...(query.to !== undefined ? { to: query.to } : {}) });
      if (query.measurement_type !== undefined && !["age", "height", "weight"].includes(String(query.measurement_type))) {
        throw new ContractValidationError(["measurement_type is unsupported"]);
      }
      return reply.send({ status: "success", data: await service.listMeasurements(user.userId, { measurement_type: query.measurement_type as string | undefined, from, to }) });
    } catch (error) { return sendError(reply, error); }
  });

  app.post("/api/profile/measurements", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.code(201).send({ status: "success", data: await service.createMeasurement(user.userId, parseBodyMeasurementCreateRequest(request.body)) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post<{ Params: { id: string } }>("/api/profile/measurements/:id/corrections", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    const id = positiveId(request.params.id);
    if (!id) return reply.code(400).send({ status: "error", code: "invalid_id", message: "Measurement ID is invalid" });
    try {
      const body = parseBodyMeasurementRequest(request.body);
      if (body.corrects_measurement_id !== undefined && body.corrects_measurement_id !== id) throw new ContractValidationError(["Correction ID must match the route resource"]);
      return reply.code(201).send({ status: "success", data: await service.createMeasurement(user.userId, body, id) });
    } catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/goals", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: await service.listGoals(user.userId) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post("/api/profile/goals", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.code(201).send({ status: "success", data: await service.createGoalAssignment(user.userId, parseGoalAssignmentRequest(request.body)) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.patch<{ Params: { id: string } }>("/api/profile/goals/:id/status", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    const id = positiveId(request.params.id);
    if (!id) return reply.code(400).send({ status: "error", code: "invalid_id", message: "Goal ID is invalid" });
    try { return reply.send({ status: "success", data: await service.setGoalStatus(user.userId, id, parseGoalLifecycleRequest(request.body)) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post<{ Params: { id: string } }>("/api/profile/goals/:id/make-primary", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    const id = positiveId(request.params.id);
    if (!id) return reply.code(400).send({ status: "error", code: "invalid_id", message: "Goal ID is invalid" });
    try { return reply.send({ status: "success", data: await service.makePrimary(user.userId, id) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/targets/current", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const target = await service.currentTarget(user.userId);
      return reply.send({ status: "success", data: { target, availability: target ? (target.legacy_unverified ? "unverified_legacy" : "available") : "setup_required" } });
    } catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/targets/history", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const query = parseTargetHistoryQuery(request.query);
      return reply.send({ status: "success", data: await service.targetHistory(user.userId, query.from, query.to) });
    } catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/preferences", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: await service.listPreferences(user.userId) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post("/api/profile/preferences", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.code(201).send({ status: "success", data: await service.addPreference(user.userId, parseFoodPreferenceRequest(request.body)) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.delete<{ Params: { id: string } }>("/api/profile/preferences/:id", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    const id = positiveId(request.params.id);
    if (!id) return reply.code(400).send({ status: "error", code: "invalid_id", message: "Preference ID is invalid" });
    try { await service.removePreference(user.userId, id); return reply.send({ status: "success" }); }
    catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/lifestyle", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: await service.getLifestyle(user.userId) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.put("/api/profile/lifestyle", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const body = parseLifestylePreferencesRequest(request.body);
      await service.setLifestyle(user.userId, body.preferences);
      return reply.send({ status: "success", data: await service.getLifestyle(user.userId) });
    } catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/consents", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: { purposes: await service.consentStatus(user.userId) } }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post("/api/profile/consents/events", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const event = parseConsentEventRequest(request.body);
      const key = parseIdempotencyKey(request.headers["idempotency-key"]);
      const result = await service.recordConsent(user.userId, event, key);
      return reply.code(result.replayed ? 200 : 201).send({ status: "success", data: result });
    } catch (error) { return sendError(reply, error); }
  });

  app.get("/api/profile/onboarding", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: await service.onboardingStatus(user.userId) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.put("/api/profile/onboarding", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try { return reply.send({ status: "success", data: await service.updateOnboarding(user.userId, parseOnboardingProgressRequest(request.body)) }); }
    catch (error) { return sendError(reply, error); }
  });

  app.post("/api/recommendation-feedback", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    try {
      const body = parseRecommendationFeedbackRequest(request.body);
      const key = parseIdempotencyKey(request.headers["idempotency-key"]);
      const result = await service.recordFeedback(user.userId, body, key);
      return reply.code(result.replayed ? 200 : 201).send({ status: "success", data: result });
    } catch (error) { return sendError(reply, error); }
  });

  app.post<{ Params: { id: string } }>("/api/recommendation-feedback/:id/withdraw", protectedRoute, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) return reply.code(401).send({ status: "unauthorized", message: "Unauthorized" });
    const id = positiveId(request.params.id);
    if (!id) return reply.code(400).send({ status: "error", code: "invalid_id", message: "Feedback ID is invalid" });
    try {
      const key = parseIdempotencyKey(request.headers["idempotency-key"]);
      const result = await service.withdrawFeedback(user.userId, id, key);
      return reply.code(result.replayed ? 200 : 201).send({ status: "success", data: result });
    } catch (error) { return sendError(reply, error); }
  });
}
