// 문서 줄의 칩 문구 - 변경 추적은 센 수를, 다른 언어만은 두 언어를 설명에 싣고, 까닭은 상태마다 다른 문구 묶음에서 고른다

import { describe, expect, it } from "vitest";

import type { DocumentWarning } from "./api-documents";
import { getReasonKey, getWarningChip } from "./document-model";
import { interpolateMessage } from "./i18n";
import { MESSAGES } from "./i18n-messages";

const inLang = (lang: "en" | "ko") => (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES[lang][key] ?? key, vars);

describe("getWarningChip", () => {
  it("labels accepted tracked changes with their total and lists each kind in the tip", () => {
    const warning = {
      kind: "tracked_changes_accepted",
      detail: { insertions: 2, deletions: 3, moves: 1, format_changes: 1, total: 7 },
    } as const;

    const chip = getWarningChip(warning, inLang("en"));

    expect([chip?.label, chip?.count].join(" · ")).toBe("Tracked changes accepted · 7 changes");
    expect(chip?.tip).toBe("Read as if all changes were accepted: 2 insertions, 3 deletions, 1 moves, 1 format changes.");
  });

  it("labels a document without the output language as Other language only", () => {
    const warning = { kind: "no_output_language_lines", detail: { output_lang: "ko", shown_lang: "en" } } as const;

    expect(getWarningChip(warning, inLang("en"))?.label).toBe("Other language only");
    expect(getWarningChip(warning, inLang("ko"))?.tip).toBe("이 문서에는 한글 줄이 없어 영어 줄로 보입니다");
  });

  it("labels the section tree warnings of a To-be document", () => {
    const duplicate: DocumentWarning = { kind: "duplicate_path", detail: { count: 2, paths: ["ch1#2", "ch1#2/1.1"] } };
    const flat: DocumentWarning = { kind: "no_sections", detail: {} };

    const chip = getWarningChip(duplicate, inLang("en"));

    expect([chip?.label, chip?.count].join(" · ")).toBe("Duplicate sections · 2");
    expect(chip?.tip).toBe("The same section number appears more than once in one language. The later ones are kept apart with #2: ch1#2, ch1#2/1.1");
    expect(getWarningChip(duplicate, inLang("ko"))?.label).toBe("겹친 섹션 번호");
    expect(getWarningChip(flat, inLang("en"))).toEqual({
      label: "No sections found",
      count: null,
      tip: "No numbered headings or Chapter tables were found, so the whole document is read as one section.",
    });
    expect(getWarningChip(flat, inLang("ko"))?.tip).toBe("번호 제목이나 Chapter 표를 찾지 못해 문서 전체를 섹션 하나로 읽었습니다");
  });

  it("asks to check section numbers that may be ordinary text", () => {
    const warning: DocumentWarning = { kind: "suspicious_section_number", detail: { count: 2, paths: ["ch1/2.5", "0.5"] } };

    const chip = getWarningChip(warning, inLang("en"));

    expect([chip?.label, chip?.count].join(" · ")).toBe("Check section numbers · 2");
    expect(chip?.tip).toContain(": ch1/2.5, 0.5");
    expect(getWarningChip(warning, inLang("ko"))?.label).toBe("섹션 번호 확인");
    expect(getWarningChip(warning, inLang("ko"))?.tip).toContain("문장 앞의 0.5 같은 숫자): ch1/2.5, 0.5");
  });

  it("draws nothing for a warning it does not know", () => {
    expect(getWarningChip({ kind: "later_module", detail: {} } as never, inLang("en"))).toBeNull();
  });
});

describe("getReasonKey", () => {
  it("uses the rule message for a refused file and the failure message for a failed one", () => {
    expect(getReasonKey({ status: "rejected", reject_code: "unsupported_file_type" })).toBe("rule.unsupported_file_type");
    expect(getReasonKey({ status: "failed", reject_code: "timeout" })).toBe("documents.failed.timeout");
    expect(getReasonKey({ status: "ready", reject_code: null })).toBeNull();
  });

  it("has a message in both languages for every reason the server can give", () => {
    const rejected = ["unsupported_file_type", "too_large", "not_a_zip_or_encrypted", "drm_protected", "unsafe_zip", "invalid_format", "alt_chunk", "too_many_chars", "empty_document"];
    const failed = ["timeout", "crashed", "parse_error"];
    const keys = [
      ...rejected.map((code) => getReasonKey({ status: "rejected", reject_code: code })),
      ...failed.map((code) => getReasonKey({ status: "failed", reject_code: code })),
    ];

    for (const lang of ["en", "ko"] as const) {
      expect(keys.filter((key) => key === null || !(key in MESSAGES[lang]))).toEqual([]);
    }
  });
});
