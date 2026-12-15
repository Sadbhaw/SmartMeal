import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { AuthService } from "./authService.js";
import { createAccessToken, createRefreshToken, hashToken } from "./auth.js";
import { authMiddleware, AuthenticatedRequest } from "./middleware.js";

interface Credentials {
  email: string;
  password: string;
}

interface RefreshBody {
  refresh_token: string;
}

function validRefresh(body: unknown): body is RefreshBody {
  return !!body && typeof body === "object" && Object.keys(body).length === 1 &&
    "refresh_token" in body && typeof body.refresh_token === "string" && /^[a-f0-9]{64}$/.test(body.refresh_token);
}

export const authRoutes = (fastify: FastifyInstance, authService: AuthService) => {
  // Single-process budget. Keep both per-address state and concurrent Argon2 work bounded.
  const budgets = new Map<string, { until: number; count: number }>();
  let hashing = 0;
  const limited = (limit: number) => ({
    bodyLimit: 8192,
    onRequest: async (req: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "no-store");
      const key = req.ip + req.routeOptions.url;
      const now = Date.now();
      let bucket = budgets.get(key);
      if (!bucket || now >= bucket.until) {
        if (budgets.size >= 4096) {
          for (const [id, entry] of budgets) if (entry.until <= now) budgets.delete(id);
          if (budgets.size >= 4096) return reply.code(429).send({ message: "Try again later" });
        }
        bucket = { count: 0, until: now + 60000 };
        budgets.set(key, bucket);
      }
      if (++bucket.count > limit) {
        return reply.header("Retry-After", Math.ceil((bucket.until - now) / 1000))
          .code(429).send({ status: "error", message: "Try again later" });
      }
    },
  });

  for (const operation of ["register", "login"] as const) {
    const registering = operation === "register";
    fastify.post<{ Body: Credentials }>(`/api/auth/${operation}`, limited(registering ? 10 : 20),
      async (request, reply) => {
        const body = request.body;
        if (!body || typeof body.email !== "string" || typeof body.password !== "string" ||
            Object.keys(body).some(key => key !== "email" && key !== "password") ||
            body.email.length > 255 || !/^[^\s@]+@[^\s@]+$/.test(body.email.trim()) ||
            body.password.length < (registering ? 8 : 1) || body.password.length > 1024) {
          return reply.code(400).send({ status: "error", message: "Invalid email or password format" });
        }
        if (hashing >= 4) return reply.code(429).send({ status: "error", message: "Try again later" });
        hashing++;
        try {
          const userId = registering
            ? await authService.registerUser(body.email.trim(), body.password)
            : await authService.verifyLoginCredentials(body.email.trim(), body.password);
          const refresh = createRefreshToken();
          const access = createAccessToken(userId);
          await authService.createRefreshToken(userId, hashToken(refresh));
          return reply.code(registering ? 201 : 200).send({
            status: "success", access_token: access, refresh_token: refresh, token_type: "Bearer",
          });
        } catch (err) {
          if (err instanceof Error && err.message === "Email already registered") {
            return reply.code(409).send({ status: "error", message: "Registration unavailable" });
          }
          if (err instanceof Error && err.message === "Invalid email or password") {
            return reply.code(401).send({ status: "error", message: "Invalid email or password" });
          }
          return reply.code(500).send({ status: "error", message: "Authentication failed" });
        } finally {
          hashing--;
        }
      });
  }

  fastify.post("/api/auth/refresh", limited(60), async (request, reply) => {
    if (!validRefresh(request.body)) {
      return reply.code(400).send({ status: "error", message: "Invalid refresh request" });
    }
    const refresh = createRefreshToken();
    const userId = await authService.rotateRefreshToken(hashToken(request.body.refresh_token), hashToken(refresh));
    if (!userId) return reply.code(401).send({ status: "error", message: "Session expired" });
    return reply.send({
      status: "success", access_token: createAccessToken(userId), refresh_token: refresh, token_type: "Bearer",
    });
  });

  // Get current user info (protected)
  fastify.get(
    "/api/auth/me",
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
        const user = await authService.getUserById(request.user.userId);
        if (!user) {
          reply.code(404).send({
            status: "error",
            message: "User not found",
          });
          return;
        }

        reply.code(200).send({
          status: "success",
          data: {
            id: user.id,
            email: user.email,
          },
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Failed to retrieve user",
        });
      }
    }
  );

  // Logout endpoint (protected)
  fastify.post(
    "/api/auth/logout",
    { bodyLimit: 8192, preHandler: authMiddleware },
    async (request: AuthenticatedRequest, reply: FastifyReply) => {
      if (!request.user) {
        reply.code(401).send({
          status: "unauthorized",
          message: "Unauthorized",
        });
        return;
      }

      try {
        if (!validRefresh(request.body)) {
          return reply.code(400).send({ status: "error", message: "Invalid logout request" });
        }
        await authService.logout(request.user.userId, hashToken(request.body.refresh_token));

        reply.code(200).send({
          status: "success",
          message: "Logged out successfully",
        });
      } catch (err) {
        reply.code(500).send({
          status: "error",
          message: "Logout failed",
        });
      }
    }
  );
};
