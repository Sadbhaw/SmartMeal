import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { Pool } from "pg";
import { ProfileNotFoundError, ProfileService, ProfileValidationError } from "./profileService.js";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";
import { validateProfile } from "./nutrition.js";

interface CreateProfileBody {
  age: number;
  gender: "male" | "female" | "other";
  height_cm: number;
  weight_kg: number;
  activity_level: "sedentary" | "lightly_active" | "moderately_active" | "very_active" | "extra_active";
  goal: "weight_loss" | "maintenance" | "muscle_gain";
}

const PROFILE_FIELDS = ["age", "gender", "height_cm", "weight_kg", "activity_level", "goal"] as const;
const NUMERIC_PROFILE_FIELDS = new Set(["age", "height_cm", "weight_kg"]);

const parseProfileBody = (
  body: unknown,
  partial: boolean
): { profile: Partial<CreateProfileBody>; errors: string[] } => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { profile: {}, errors: ["Request body must be an object"] };
  }

  const record = body as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(record)) {
    if (!PROFILE_FIELDS.includes(key as (typeof PROFILE_FIELDS)[number])) {
      errors.push(`${key} cannot be modified`);
    } else if (NUMERIC_PROFILE_FIELDS.has(key)) {
      if (typeof record[key] !== "number" || !Number.isFinite(record[key])) {
        errors.push(`${key} must be a finite number`);
      }
    } else if (typeof record[key] !== "string") {
      errors.push(`${key} must be a string`);
    }
  }
  if (partial && Object.keys(record).length === 0) {
    errors.push("At least one profile field is required");
  }

  const profile: Partial<CreateProfileBody> = {};
  for (const key of PROFILE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      (profile as Record<string, unknown>)[key] = record[key];
    }
  }
  return { profile, errors };
};

export const profileRoutes = (fastify: FastifyInstance, pool: Pool) => {
  const profileService = new ProfileService(pool);

  // Create profile (protected)
  fastify.post<{ Body: CreateProfileBody }>(
    "/api/profile",
    { preHandler: authMiddleware },
    async (request: AuthenticatedRequest, reply: FastifyReply) => {
      if (!request.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const parsed = parseProfileBody(request.body, false);
      if (parsed.errors.length > 0) {
        reply.code(400).send({ status: "error", message: "Validation failed", errors: parsed.errors });
        return;
      }
      const body = parsed.profile as CreateProfileBody;
      const { age, gender, height_cm, weight_kg, activity_level, goal } = body;

      // Validate input
      const validation = validateProfile({
        age,
        gender,
        height_cm,
        weight_kg,
        activity_level,
        goal,
      });

      if (!validation.valid) {
        reply.code(400).send({
          status: "error",
          message: "Validation failed",
          errors: validation.errors,
        });
        return;
      }

      try {
        // Check if profile already exists
        const exists = await profileService.profileExists(request.user.userId);
        if (exists) {
          reply.code(409).send({
            status: "error",
            message: "Profile already exists. Use PUT to update.",
          });
          return;
        }

        const profile = await profileService.createProfile(request.user.userId, {
          age,
          gender,
          height_cm,
          weight_kg,
          activity_level,
          goal,
        });

        reply.code(201).send({
          status: "success",
          data: profile,
        });
      } catch (err) {
        if (typeof err === "object" && err !== null && "code" in err && err.code === "23505") {
          reply.code(409).send({ status: "error", message: "Profile already exists. Use PUT to update." });
          return;
        }
        if (err instanceof ProfileValidationError) {
          reply.code(400).send({ status: "error", message: "Validation failed", errors: err.errors });
          return;
        }
        reply.code(500).send({
          status: "error",
          message: "Failed to create profile",
        });
      }
    }
  );

  // Get current user's profile (protected)
  fastify.get(
    "/api/profile",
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
        const profile = await profileService.getProfile(request.user.userId);

        if (!profile) {
          reply.code(404).send({
            status: "error",
            message: "Profile not found",
          });
          return;
        }

        reply.code(200).send({
          status: "success",
          data: profile,
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve profile",
        });
      }
    }
  );

  // Update current user's profile (protected)
  fastify.put<{ Body: Partial<CreateProfileBody> }>(
    "/api/profile",
    { preHandler: authMiddleware },
    async (request: AuthenticatedRequest, reply: FastifyReply) => {
      if (!request.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      const parsed = parseProfileBody(request.body, true);
      if (parsed.errors.length > 0) {
        reply.code(400).send({
          status: "error",
          message: "Validation failed",
          errors: parsed.errors,
        });
        return;
      }

      try {
        const profile = await profileService.updateProfile(request.user.userId, parsed.profile);

        reply.code(200).send({
          status: "success",
          data: profile,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (err instanceof ProfileNotFoundError || message === "Profile not found") {
          reply.code(404).send({
            status: "error",
            message: "Profile not found",
          });
        } else if (err instanceof ProfileValidationError) {
          reply.code(400).send({ status: "error", message: "Validation failed", errors: err.errors });
        } else {
          reply.code(500).send({
            status: "error",
            message: "Failed to update profile",
          });
        }
      }
    }
  );
};
