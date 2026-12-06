import assert from "node:assert/strict";
import test from "node:test";
import { checkBudget, recordRequest, resetBudgetsForTests } from "./budget";
import { resetOrsEnvForTests } from "./env";
import { OrsError } from "./errors";

test("daily budget guard fails fast once exhausted", () => {
  const previousLimit = process.env.ORS_DAILY_BUDGET;
  process.env.ORS_DAILY_BUDGET = "1";
  resetOrsEnvForTests();
  resetBudgetsForTests();
  try {
    checkBudget("directions");
    recordRequest("directions");
    assert.throws(
      () => checkBudget("directions"),
      (error: unknown) =>
        error instanceof OrsError && error.code === "quota_exceeded",
    );
  } finally {
    if (previousLimit === undefined) delete process.env.ORS_DAILY_BUDGET;
    else process.env.ORS_DAILY_BUDGET = previousLimit;
    resetOrsEnvForTests();
    resetBudgetsForTests();
  }
});
