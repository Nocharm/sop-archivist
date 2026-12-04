// 템플릿 점수 칸의 글자 - 칩 라벨 · 색, 툴팁의 항목 ✓ · ✗와 참고 값, 템플릿이 없으면 "–"(N5-AC4), 옛 꼴이면 경고색과 Old format? 칩

import { describe, expect, it } from "vitest";

import type { TemplateScore } from "./api-documents";
import { interpolateMessage } from "./i18n";
import { MESSAGES } from "./i18n-messages";
import { EMPTY_VALUE, formatShare, getTemplateChip } from "./template-model";

const inLang = (lang: "en" | "ko") => (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES[lang][key] ?? key, vars);

const WI_CHECKS = { summary_table: true, doc_info_table: true, toc_table: true, chapter_tables: false, two_sets: true, relationships_table: true };

function score(over: Partial<TemplateScore> = {}): TemplateScore {
  return { score: 83, checks: WI_CHECKS, style_share: 0.91, odd_icons: 2, old_format: false, ...over };
}

describe("getTemplateChip", () => {
  it("labels the score and lists every item with a mark and the references in the tip", () => {
    const chip = getTemplateChip(score(), "WI", inLang("en"));

    expect(chip?.label).toBe("Template 83");
    expect(chip?.tone).toBe("quiet");
    expect(chip?.isOld).toBe(false);
    expect(chip?.tip.split("\n")).toEqual([
      "WI · 5 / 6 template items",
      "✓ Summary of Changes table",
      "✓ Document Information table",
      "✓ Contents table (Language · Chapter)",
      "✗ Chapter table shape (step number · line letter)",
      "✓ Two language sets",
      "✓ Document Relationships table",
      "Template styles 91% · Icons outside the template 2",
    ]);
  });

  it("shows a dash for the references when no template is active", () => {
    const chip = getTemplateChip(score({ score: 100, style_share: null, odd_icons: null }), "WI", inLang("ko"));

    expect(chip?.tip.split("\n").at(-1)).toBe(`Template 스타일 ${EMPTY_VALUE} · Template 밖 아이콘 ${EMPTY_VALUE}`);
  });

  it("marks an old-format score with the warning tone and the Old format? chip, never a blocking colour", () => {
    const chip = getTemplateChip(score({ score: 20, old_format: true }), "SOP", inLang("en"));

    expect([chip?.label, chip?.tone, chip?.isOld]).toEqual(["Template 20", "warn", true]);
    expect(chip?.tip).toContain("blocks nothing");
  });

  it("draws other documents as a dash and nothing when there is no score", () => {
    expect(getTemplateChip(score({ score: null, checks: {} }), "other", inLang("en"))?.label).toBe(`Template ${EMPTY_VALUE}`);
    expect(getTemplateChip(null, "WI", inLang("en"))).toBeNull();
  });

  it("rounds the style share to a whole percent", () => {
    expect([formatShare(0.242), formatShare(1), formatShare(null)]).toEqual(["24%", "100%", EMPTY_VALUE]);
  });
});
