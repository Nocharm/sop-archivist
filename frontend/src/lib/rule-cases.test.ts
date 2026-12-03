/**
 * Frontend copies of backend rules answer the same as the backend, case by case.
 * Cases and answers come from backend/scripts/dump_rule_cases.py (rule-cases.json, kept current by backend tests/test_rule_cases.py).
 * A screen draws what the server computed; a copy lives here only when the screen must judge before the answer arrives.
 */

import { describe, expect, it } from "vitest";

import { normalizeIdentity } from "./identity-text";
import cases from "./rule-cases.json";

describe("rule cases shared with the backend", () => {
  it("lists only the rules the frontend still copies", () => {
    expect(Object.keys(cases)).toEqual(["identity_text"]);
  });

  it.each(cases.identity_text.map((c, i) => ({ ...c, i })))("normalizeIdentity case $i matches identity_text.normalize_identity", ({ text, normalized }) => {
    expect(normalizeIdentity(text)).toBe(normalized);
  });
});
