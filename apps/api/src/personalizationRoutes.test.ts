import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool } from "pg";
import { registerPersonalizationRoutes } from "./personalizationRoutes.js";

test("profile routes retain goals and targets without retired tracking endpoints", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  registerPersonalizationRoutes(app, {} as Pool);
  for (const method of ["GET", "POST"] as const) {
    assert.ok(app.hasRoute({ method, url: "/api/profile/goals" }));
    for (const url of ["/api/profile/measurements", "/api/profile/preferences"]) {
      assert.equal(app.hasRoute({ method, url }), false);
    }
  }
  for (const url of ["/api/profile/targets/current", "/api/profile/targets/history"]) {
    assert.ok(app.hasRoute({ method: "GET", url }));
  }
  assert.equal(app.hasRoute({ method: "POST", url: "/api/profile/measurements/:id/corrections" }), false);
  assert.equal(app.hasRoute({ method: "DELETE", url: "/api/profile/preferences/:id" }), false);
});
