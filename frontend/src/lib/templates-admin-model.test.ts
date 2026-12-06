// 관리 > 템플릿의 자기 점검 글자 - 점수와 빠진 항목 이름, General은 항목 없음

import { describe, expect, it } from "vitest";

import { interpolateMessage } from "./i18n";
import { MESSAGES } from "./i18n-messages";
import { formatSelfCheck, listMissingItems } from "./templates-admin-model";

const en = (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES.en[key] ?? key, vars);

describe("self-check text", () => {
  it("shows the score and names the missing items", () => {
    const template = { score: 60, checks: { summary_table: true, required_sections: false, scope_table: true, definition_tables: false, two_sets: true } };

    expect(listMissingItems(template, en)).toEqual(["The nine sections in order", "Term and Role tables"]);
    expect(formatSelfCheck(template, en)).toEqual({ score: "60", missing: "Missing: The nine sections in order, Term and Role tables" });
  });

  it("has nothing missing at 100 and no items for General", () => {
    expect(formatSelfCheck({ score: 100, checks: { summary_table: true } }, en)).toEqual({ score: "100", missing: null });
    expect(formatSelfCheck({ score: null, checks: {} }, en)).toEqual({ score: "No items", missing: null });
  });
});
