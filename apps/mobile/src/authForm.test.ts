import assert from "node:assert/strict";
import test from "node:test";
import { authScreen, createAuthSubmission, validateCredentials } from "./authForm";

const values = { email: " a+b@example.org ", password: " 123456 ", confirmation: " 123456 " };

test("session restoration blocks rendering while an unauthenticated session keeps the form mounted", () => {
  assert.equal(authScreen(true, false), "loading");
  assert.equal(authScreen(false, false), "form");
  assert.equal(authScreen(false, true), "main");
});

test("registration checks email, length and exact confirmation without trimming passwords", () => {
  for (const email of [" ", "bad", "x@@y", "a b@example.org"]) {
    assert.match(validateCredentials({ ...values, email }, false)!, /email/);
  }
  assert.match(validateCredentials({ ...values, password: "short" }, true)!, /8/);
  assert.match(validateCredentials({ ...values, confirmation: "123456" }, true)!, /match/);
  assert.equal(validateCredentials(values, true), null);
});

test("failed submission retains email, clears secrets and releases the lock for retry", async () => {
  const submit = createAuthSubmission();
  const progress: boolean[] = [];
  let calls = 0;
  const request = async (email: string, password: string) => {
    calls++;
    assert.equal(email, "a+b@example.org");
    assert.equal(password, values.password);
    if (calls === 1) throw { response: { status: 401 } };
  };
  const run = () => submit(values, request, busy => progress.push(busy), (fields, message) => {
    assert.deepEqual(fields, { email: values.email, password: "", confirmation: "" });
    assert.match(message, /password/);
  });
  await Promise.all([run(), run()]);
  assert.equal(calls, 1);
  await run();
  assert.equal(calls, 2);
  assert.deepEqual(progress, [true, false, true, false]);
});
