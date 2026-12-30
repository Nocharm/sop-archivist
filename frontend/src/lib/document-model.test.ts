// 문서 줄의 칩 문구 - 변경 추적은 센 수를, 다른 언어만은 두 언어를 설명에 싣고, 까닭은 상태마다 다른 문구 묶음에서 고른다

import { describe, expect, it } from "vitest";

import type { SopDocument } from "./api-documents";
import { getReasonKey, getWarningChip, listRowActions, splitRowActions } from "./document-model";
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
    expect(getWarningChip(warning, inLang("ko"))?.tip).toBe("이 문서에는 한국어 줄이 없어 영어 줄로 보입니다");
  });

  it("draws nothing for a warning it does not know, such as the old To-be tree warnings", () => {
    for (const kind of ["later_module", "suspicious_section_number", "duplicate_path", "no_sections"]) {
      expect(getWarningChip({ kind, detail: { count: 1, paths: [] } } as never, inLang("en"))).toBeNull();
    }
  });
});

describe("listRowActions", () => {
  it("gives As-is and To-be rows the same buttons: reread, paragraph Excel, original and delete", () => {
    const asis: Pick<SopDocument, "status" | "side"> = { status: "ready", side: "asis" };
    const tobe: Pick<SopDocument, "status" | "side"> = { status: "ready", side: "tobe" };

    const asisActions = listRowActions(asis, true);

    expect(asisActions).toEqual(listRowActions(tobe, true));
    expect(asisActions).toEqual(expect.arrayContaining(["reread", "paragraph-excel", "original", "delete"]));
  });

  it("keeps the file and the writes to members, and only delete for a file that was not read", () => {
    expect(listRowActions({ status: "ready" }, false)).toEqual(["open-assign"]);
    // 읽기만 하는 사람(구성원이 아닌 bundle.view)은 원본 · 문단 Excel까지 - 다시 읽기 · 지우기는 없다
    expect(listRowActions({ status: "ready" }, false, true)).toEqual(["open-assign", "original", "paragraph-excel"]);
    expect(listRowActions({ status: "failed" }, false, true)).toEqual(["open-assign"]);
    expect(listRowActions({ status: "failed" }, true)).toEqual(["open-assign", "delete"]);
    expect(listRowActions({ status: "rejected" }, false)).toEqual(["open-assign"]);
  });
});

describe("splitRowActions", () => {
  it("keeps the two ways to open the document and gathers the rest, unless only one is left", () => {
    expect(splitRowActions(listRowActions({ status: "ready" }, true))).toEqual({ shown: ["open-assign", "original"], more: ["paragraph-excel", "reread", "replace", "delete"] });
    expect(splitRowActions(listRowActions({ status: "ready" }, false, true)).more).toEqual([]);
    expect(splitRowActions(listRowActions({ status: "failed" }, true)).shown).toEqual(["open-assign", "delete"]);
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
