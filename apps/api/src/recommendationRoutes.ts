import { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";
import { RecommendationService } from "./recommendationService.js";
import { PersonalizationError } from "./personalizationService.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function registerRecommendationRoutes(app: FastifyInstance, pool: Pool) {
  const service = new RecommendationService(pool);

  app.get("/api/recommendations", { preHandler: [authMiddleware] }, async (request, reply) => {
    const user = (request as AuthenticatedRequest).user;
    const date = (request.query as Record<string, string>).date;

    if (!date || !DATE_RE.test(date)) {
      return reply.status(400).send({
        success: false,
        error: "Invalid or missing date. Use YYYY-MM-DD format.",
      });
    }

    // Reject dates that are not real calendar dates (e.g. 2026-02-31).
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      return reply.status(400).send({
        success: false,
        error: "Invalid date.",
      });
    }

    try {
      if (!user) {
        return reply.status(401).send({ success: false, error: "Unauthorized" });
      }
      const result = await service.getRecommendations(user.userId, date);
      return {
        success: true,
        data: {
          date,
          remaining: result.remaining,
          recommendations: result.recommendations,
        },
      };
    } catch (error) {
      if (error instanceof PersonalizationError) {
        return reply.status(error.statusCode).send({ success: false, code: error.code, error: error.message });
      }
      return reply.status(500).send({
        success: false,
        error: "Failed to generate recommendations",
      });
    }
  });
}
