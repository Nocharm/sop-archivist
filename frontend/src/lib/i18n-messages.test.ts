// i18n 사전 단위 테스트 - en/ko 키 일치, 빈 문구 금지, 권한 라벨 7종 존재, 코드에 글자 그대로 쓴 t("…") 키가 사전에 있는지를 확인한다.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { STATE_FILTERS } from "./assign-model";
import { MESSAGES } from "./i18n-messages";

describe("MESSAGES", () => {
  it("en and ko message keys match", () => {
    expect(Object.keys(MESSAGES.ko).sort()).toEqual(Object.keys(MESSAGES.en).sort());
  });

  it("has no empty sentence in either language", () => {
    for (const lang of ["en", "ko"] as const) {
      for (const [key, text] of Object.entries(MESSAGES[lang])) {
        expect(text.trim(), `${lang} ${key}`).not.toBe("");
      }
    }
  });

  it("keeps the words that stay English out of ko messages", () => {
    // 사용자 결정 2026-12-04(U-b · U-h): 영어가 자연스러운 말은 ko 화면에서도 영어로 둔다
    const banned: [RegExp, string][] = [
      [/템플릿/, "Template"],
      [/공장/, "Plant"],
      [/(?<![가-힣])기기/, "Instrument"],
      [/공통/, "Common"],
      [/씨앗/, "Seed"],
      [/정답표/, "참고 매핑표"],
      // 사용자 결정 2026-12-13(UI 문구 정리): Bundle · Justification · Tree와 상태 이름은 ko에서도 영어, 낯선 말은 흔한 말로
      [/(?<!권한 )묶음/, "Bundle"],
      [/사유/, "Justification"],
      [/나무/, "Tree"],
      [/미배정/, "Unassigned"],
      [/배정/, "Assigned · Send · 매핑"],
      [/거름/, "필터"],
      [/갈래/, "보기 · 그룹"],
      [/문서째/, "문서 전체"],
      [/옛 꼴/, "옛 양식"],
      [/견주|견줄/, "비교"],
      [/번호 튐/, "번호 건너뜀"],
    ];
    for (const [key, text] of Object.entries(MESSAGES.ko)) {
      for (const [pattern, use] of banned) {
        expect(pattern.test(text), `ko ${key}: "${use}"로 쓴다 (사용자 결정 2026-12-04) — ${text}`).toBe(false);
      }
    }
  });

  it("uses the short dash, never the long one", () => {
    // 사용자 결정 2026-12-16(연습 글) · 2026-12-23(화면 문구 모두): 긴 대시(—) 대신 짧은 " - ". 범위 표시(줄 4–5)는 그대로다
    for (const lang of ["en", "ko"] as const) for (const [key, text] of Object.entries(MESSAGES[lang])) expect(text, `${lang} ${key}`).not.toContain("—");
  });

  it("ends ko sentences in the 합니다 style, not 해요", () => {
    // 사용자 결정 2026-12-13: 앱의 ko 문구는 합니다체 하나 - 원본 보기 문구만 해요체로 섞여 있었다. 고치려면 "-습니다"로 끝낸다
    for (const [key, text] of Object.entries(MESSAGES.ko)) {
      expect(/(어요|아요|에요|예요|해요)[.!?]?$/.test(text), `ko ${key}: 합니다체로 — ${text}`).toBe(false);
    }
  });

  it("translates every ko message except the words that stay English", () => {
    // 2026-12-13 - "New bundle" · "Write the texts →" 같은 문장이 ko 화면에 영어로 남았다. 칩(assign.chip.*) · 탭 · 단계 · 도메인 용어 · 숫자 꼴만 같아도 된다.
    // 새 문구가 걸리면 ko를 번역하고, 정말 영어로 둘 말(화면 이름 · 상태 이름)이면 이 목록에 키를 더한다
    const sameAllowed = new Set([
      "account.ai", "admin.tab.ai", "ai.kind.change_summary", "aiJobs.progress", "stage.documents", "stage.assign", "assign.newView.template", "role.owner", "role.editor", "stage.export", "assign.search.exact", "assign.search.inOrder", "assign.search.similar", "assign.search.meaning", "assign.search.scope.both", "assign.search.scope.asis", "assign.search.scope.tobe", "assign.gate.side.asis", "assign.gate.side.tobe", "assign.gate.send", "assign.assign", "assign.deleted", "assign.clear", "tree.asis.title", "tree.tobe.title", "tree.meta.filteredShort", "tree.similar", "tree.meaning", "assign.recommend.basis.ai", "assign.recommend.deletedHint", "assign.panel.title", "assign.tab.send", "assign.tab.preview", "assign.tab.batch", "assign.tab.new", "assign.batch.send", "assign.batch.mode.justification", "assign.batch.mode.exact", "assign.batch.tag.score", "assign.preview.label", "assign.preview.asis", "assign.preview.tobe", "assign.inspector.notSent", "assign.compare.open", "assign.card.summary", "assign.card.pickList", "assign.suggest.wording.listed", "assign.extra.title", "assign.progress.assigned", "assign.progress.split", "assign.progress.partial", "assign.progress.unassigned", "assign.sheet.tabResult", "assign.sheet.tabMatch", "assign.sheet.matchAsis", "admin.tab.picklists", "export.remaining.assign", "export.card.unassignedParagraphs", "export.card.partialParagraphs", "export.card.orderBreaks", "export.kind.unassignedParagraphs", "export.kind.partialParagraphs", "bundles.docCounts", "bundles.colAssigned", "documents.side.asis", "documents.side.tobe", "documents.template.label", "documents.axis.plant", "documents.axis.instrument", "documents.axis.addPlant", "documents.axis.addInstrument", "documents.axis.commonShort", "assign.edit.readName.paragraphs", "assign.edit.readName.rows", "assign.edit.readName.heading", "admin.icons.origin.template", "admin.tab.templates", "admin.templates.kind.SOP", "admin.templates.kind.WI", "documents.kind.SOP", "documents.kind.WI", "original.pageChip", "usage.bundle", "usage.bundles.column.bundle", "usage.bundles.column.progress", "usage.bundles.progress", "usage.bundles.progressTip", "usage.logs.column.bundle", "usage.logs.bundleHidden",
    ]);
    const untranslated = Object.keys(MESSAGES.en).filter(
      (key) => !key.startsWith("assign.chip.") && !key.startsWith("assign.filter.") && !sameAllowed.has(key) && MESSAGES.ko[key] === MESSAGES.en[key],
    );
    expect(untranslated).toEqual([]);
  });

  it("keeps the state filter labels English in ko too", () => {
    // 사용자 결정 2026-12-15 - Assign 상태 거름 이름은 화면 언어와 상관없이 영어(전부 · 바뀜 · 번호 건너뜀이 영어 이름과 섞여 있었다). 풀이 툴팁(assign.filter.tip.*)만 번역한다
    for (const filter of STATE_FILTERS) {
      const key = `assign.filter.${filter}`;
      expect(MESSAGES.en[key], key).toBeTruthy();
      expect(MESSAGES.ko[key], `ko ${key}: en과 같은 영어로`).toBe(MESSAGES.en[key]);
    }
  });

  it("labels every permission under permission.<key>", () => {
    // 권한 키 자체가 `permission.manage`라 라벨 키는 `permission.permission.manage`가 된다
    const labels: Record<string, [string, string]> = {
      "permission.permission.manage": ["Manage permissions", "권한 관리"],
      "permission.directory.sync": ["Run directory sync", "직원 동기화 실행"],
      "permission.ai.admin": ["Manage AI", "AI 관리"],
      "permission.system.view": ["View system status", "시스템 상태 보기"],
      "permission.bundle.create": ["Create bundles", "Bundle 만들기"],
      "permission.bundle.admin": ["Manage all bundles", "전체 Bundle 관리"],
      "permission.reference.manage": ["Manage reference data", "참조 자료 관리"],
    };
    for (const [key, [en, ko]] of Object.entries(labels)) {
      expect(MESSAGES.en[key], key).toBe(en);
      expect(MESSAGES.ko[key], key).toBe(ko);
    }
  });
});

describe("message keys written in the code", () => {
  it("has every literal t(\"…\") key in both languages", () => {
    // 2026-12-08 - 사전에 없는 키를 t("…")로 쓰면 화면(툴팁)에 키 이름이 그대로 떴다. 고치려면 그 키를 i18n-messages.ts의 en · ko에 더한다
    const root = resolve(__dirname, "..");
    const listSources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return listSources(path);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
      });
    const missing = listSources(root).flatMap((path) =>
      Array.from(readFileSync(path, "utf8").matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g), (match) => match[1])
        .filter((key) => !(key in MESSAGES.en) || !(key in MESSAGES.ko))
        .map((key) => `${relative(root, path)}: ${key}`),
    );

    expect(missing).toEqual([]);
  });
});
