import { test } from "node:test";
import * as assert from "node:assert";
import { createAccessToken, verifyAccessToken, createRefreshToken, hashToken, hashPassword, verifyPassword } from "./auth.js";

test("Authentication - Password hashing", async (t) => {
  const password = "TestPassword123!";
  const hashedPassword = await hashPassword(password);

  assert.ok(hashedPassword.length > 20, "Hashed password should be long");
  assert.notStrictEqual(hashedPassword, password, "Hash should not equal plaintext");

  const isValid = await verifyPassword(password, hashedPassword);
  assert.strictEqual(isValid, true, "Valid password should verify");

  const isInvalid = await verifyPassword("WrongPassword", hashedPassword);
  assert.strictEqual(isInvalid, false, "Invalid password should not verify");
});

test("Authentication - Access token creation and verification", (t) => {
  const userId = 123;
  const token = createAccessToken(userId);

  assert.ok(typeof token === "string", "Token should be a string");
  assert.ok(token.length > 0, "Token should not be empty");

  const decoded = verifyAccessToken(token);
  assert.strictEqual(decoded.sub, userId.toString(), "Token should contain correct user ID");
  assert.strictEqual(decoded.type, "access", "Token type should be access");
});

test("Authentication - Refresh token generation", (t) => {
  const token1 = createRefreshToken();
  const token2 = createRefreshToken();

  assert.ok(typeof token1 === "string", "Refresh token should be a string");
  assert.ok(token1.length > 0, "Refresh token should not be empty");
  assert.notStrictEqual(token1, token2, "Refresh tokens should be unique");
});

test("Authentication - Token hashing", (t) => {
  const token = "secret-token-123";
  const hash1 = hashToken(token);
  const hash2 = hashToken(token);

  assert.strictEqual(hash1, hash2, "Same token should produce same hash");
  assert.notStrictEqual(hash1, token, "Hash should differ from token");
});

test("Authentication - Expired token rejection", (t) => {
  // Create token that''s already expired by manipulating time
  const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJ0eXBlIjoiYWNjZXNzIiwiaWF0IjoxNTE2MjM5MDIyLCJleHAiOjE1MTYyMzgwMjJ9.test";

  assert.throws(
    () => verifyAccessToken(expiredToken),
    { message: /Invalid or expired/ },
    "Expired token should throw error"
  );
});

import Fastify from "fastify";
import { randomBytes } from "node:crypto";
import { signingKey } from "./auth.js";
import { authRoutes } from "./authRoutes.js";
import type { AuthService } from "./authService.js";

test("production requires a configured strong key, local development can use an ephemeral key", () => {
  for (const JWT_SECRET of [undefined, "", "short", "a".repeat(40), "placeholder".repeat(5)]) {
    assert.throws(() => signingKey({ NODE_ENV: "production", JWT_SECRET }));
  }
  assert.ok(signingKey({ NODE_ENV: "production", JWT_SECRET: randomBytes(32).toString("hex") }));
  assert.ok(signingKey({ NODE_ENV: "development" }));
});

test("access tokens enforce signature, real expiration and positive serial identity", (t) => {
  const token = createAccessToken(7);
  for (const id of [0, -1, 1.5, 2147483648]) {
    assert.throws(() => verifyAccessToken(createAccessToken(id)));
  }
  assert.throws(() => verifyAccessToken(token + "x"));
  t.mock.method(Date, "now", () => 4102444800000);
  assert.throws(() => verifyAccessToken(token));
});

test("auth routes reject invalid credentials, oversized bodies and malformed bearer headers before work", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  authRoutes(app, {} as AuthService);
  for (const authorization of ["", "Basic invalid", "Bearer invalid"]) {
    assert.equal((await app.inject({ url: "/api/auth/me", headers: { authorization } })).statusCode, 401);
  }
  for (const payload of [{}, {email: 7}, { email: "a@b", password: "a".repeat(1025) },
    {email: "a@b", password: "short"}, {email: "x".repeat(255) + "@a", password: "valid-length"}]) {
    assert.equal((await app.inject({ method: "POST", url: "/api/auth/register", payload })).statusCode, 400);
  }
  assert.equal((await app.inject({ method: "POST", url: "/api/auth/login",
    payload: {email: "a@b", password: "x".repeat(9000)} })).statusCode, 413);
  for (const [path, limit] of [["register",10],["login",20],["refresh",60]] as const) {
    const send = () => app.inject({method: "POST", url: "/api/auth/" + path, remoteAddress: "127.0.0.2", payload: {}});
    for (let i = 0; i < limit; i++) assert.equal((await send()).statusCode, 400);
    assert.equal((await send()).statusCode, 429);
  }
});
