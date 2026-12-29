// 설명서에 묻기에 함께 보내는 지금 화면 - 무엇을 싣고(번호 · 제목 · 상태, 본문 없음) 무엇을 안 싣나, 상한, 부호와 질문, 서버와 같은 값인가.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { ParagraphState, RowCard } from "./api-assign";
import type { SopDocument } from "./api-documents";
import type { ExportPreview } from "./api-export";
import { MESSAGES } from "./i18n-messages";
import { buildAssignSituation, buildDocumentsSituation, buildExportSituation, cleanText, CODE_QUESTIONS, narrowToSubject, SITUATION_LIMITS, type AssignSituationInput } from "./manual-situation";
import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";

const t = (key: string, vars: Record<string, string | number> = {}) => {
  const text = (MESSAGES.ko as Record<string, string>)[key];
  if (text === undefined) throw new Error(`no message: ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]));
};

const asis = makeDocument(1, "asis", "SOP-QA-1001", [
  { id: 1, level: 1, label: "7.2", title: "설치 환경" },
  { id: 2, level: 1, label: "7.3", title: "수평", lines: [20, 21, 22] },
  { id: 3, level: 1, label: "7.35", title: "숨은 문단", extra: { hidden: true } },
  { id: 4, level: 1, label: "7.4", title: "영점" },
]);
const tobe = makeDocument(2, "tobe", "WI-QA-2101", [
  { id: 11, level: 1, label: "Chapter 1", title: "저울" },
  { id: 12, level: 2, label: "1.3", title: "수평 맞추기" },
]);
const asisIndex = buildParagraphIndex([asis]);
const tobeIndex = buildParagraphIndex([tobe]);

function makeCard(patch: Partial<RowCard>): RowCard {
  return {
    id: 1, row_id: 1, mapping_ids: [1], line_ids: [21], target_kind: "paragraph", target_paragraph_id: 12, target_line_ids: [], editable: true, state: "changed", matched: 0, total: 1, override: null,
    justification: "", no_justification: false, change_summary: null, no_change_summary: false, ...patch,
  };
}

function makeState(id: number, patch: Partial<ParagraphState>): ParagraphState {
  return { id, document_id: 1, state: "unassigned", hidden: false, targets: [], line_targets: null, cards: [], ...patch };
}

function build(patch: Partial<AssignSituationInput>) {
  return buildAssignSituation(
    { tab: "send", canWrite: true, filterName: "", findText: "", nAsis: 0, nTobe: 0, nAsisLines: 0, nTobeLines: 0, asis: undefined, tobe: undefined, states: new Map(), asisIndex, tobeIndex, candidates: [], ...patch },
    t,
  );
}

const read = (situation: ReturnType<typeof build>) => Object.fromEntries(situation.lines.map((line) => [line.label, line.text]));

describe("assign situation", () => {
  it("names the picked paragraph, its neighbours and where it went, without any document text", () => {
    const states = new Map([[2, makeState(2, { state: "partial", cards: [makeCard({ no_justification: true, no_change_summary: true }), makeCard({ id: 2, state: "same" })] })]]);

    const situation = build({ nAsis: 1, asis: asisIndex.get(2), states, candidates: [{ paragraph_id: 12, basis: [] }] });

    expect(situation.summary).toBe("7.3 수평 · Partial");
    expect(read(situation)).toEqual({
      화면: "Assign · Send 탭",
      문단: "SOP-QA-1001 › 7.3 수평 - Partial",
      "위 · 아래": "7.2 설치 환경 (Unassigned) · 7.4 영점 (Unassigned)", // 숨은 7.35는 건너뛴다
      "보낸 곳": "WI-QA-2101 › 1.3 수평 맞추기 (바뀜, Change summary · Justification 빔) · WI-QA-2101 › 1.3 수평 맞추기 (같은 글)",
      추천: "WI-QA-2101 › 1.3 수평 맞추기",
    });
    expect(situation.codes).toEqual(["partial", "texts_to_write"]);
    expect(situation.questions).toEqual(["이 문단은 왜 Partial인가요?", "남은 줄은 어떻게 보내나요?", "주황 점은 무슨 뜻인가요?"]);
    expect(JSON.stringify(situation)).not.toContain("Synthetic line"); // 줄 글은 싣지 않는다
  });

  it("tells a To-be pick without an As-is from nothing picked at all", () => {
    const onlyTobe = build({ nTobe: 1, tobe: tobeIndex.get(12) });
    expect(onlyTobe.codes).toEqual(["tobe_picked"]);
    expect(read(onlyTobe)).toMatchObject({ 문단: "고른 As-is 문단 없음", "To-be 섹션": "WI-QA-2101 › 1.3 수평 맞추기" });

    expect(build({}).codes).toEqual(["nothing_picked"]);
    expect(build({}).summary).toBe("Assign · 고른 것 없음");
  });

  it("counts a multiple pick and says which filter and find are on", () => {
    const situation = build({ nAsis: 3, nTobe: 2, asis: asisIndex.get(1), filterName: "Texts to write", findText: " 저울\n" });

    expect(situation.summary).toBe("As-is 3 · To-be 2");
    expect(read(situation)).toMatchObject({ "고른 것": "As-is 3 · To-be 2", 필터: "Texts to write", 찾기: "저울" });
    expect(situation.codes).toEqual(["many_picked", "filtered"]);
  });

  it("asks how to undo Deleted, not how to add a section to it", () => {
    const states = new Map([[1, makeState(1, { state: "assigned", cards: [makeCard({ target_kind: "deleted", target_paragraph_id: null, state: null })] })]]);

    const situation = build({ nAsis: 1, asis: asisIndex.get(1), states });

    expect(situation.summary).toBe("7.2 설치 환경 · Deleted");
    expect(situation.codes).toEqual(["deleted"]);
    expect(situation.questions).toEqual(["Deleted를 풀어 Unassigned로 되돌리려면 어떻게 하나요?"]);
  });

  it("asks a read-only viewer nothing about sending", () => {
    const situation = build({ canWrite: false, nAsis: 1, asis: asisIndex.get(1) });

    expect(situation.codes[0]).toBe("read_only");
    expect(read(situation)["권한"]).toContain("읽기 전용");
    expect(situation.questions).toEqual(["왜 여기서는 보낼 수 없나요?"]);
  });

  it("stays inside the server limits with long titles and many sent places", () => {
    const long = "가나다 ".repeat(200);
    const document = makeDocument(3, "asis", "SOP-QA-9", [1, 2, 3].map((n) => ({ id: 30 + n, level: 1, label: `9.${n}`, title: long })));
    const wide = makeDocument(4, "tobe", "WI-QA-9", [1, 2, 3, 4, 5].map((n) => ({ id: 40 + n, level: 1, label: `${n}`, title: long })));
    const index = buildParagraphIndex([document]);
    const wideIndex = buildParagraphIndex([wide]);
    const cards = [1, 2, 3, 4, 5].map((n) => makeCard({ id: n, target_paragraph_id: 40 + n }));

    const situation = build({
      nAsis: 1, asis: index.get(32), asisIndex: index, tobeIndex: wideIndex, tobe: wideIndex.get(41), filterName: "Changed", findText: long,
      states: new Map([[32, makeState(32, { state: "split", cards })]]), candidates: [41, 42, 43, 44].map((id) => ({ paragraph_id: id, basis: [] })),
    });

    expect(situation.lines.length).toBeLessThanOrEqual(SITUATION_LIMITS.lines);
    expect(situation.lines.every((line) => line.text.length <= SITUATION_LIMITS.text && line.label.length <= SITUATION_LIMITS.label)).toBe(true);
    expect(situation.lines.reduce((sum, line) => sum + line.label.length + line.text.length, 0)).toBeLessThanOrEqual(SITUATION_LIMITS.total);
    expect(read(situation)["보낸 곳"]).toContain("외 2곳");
  });

  it("keeps the paragraph's state when several of its lines are picked", () => {
    const states = new Map([[2, makeState(2, { state: "partial", cards: [makeCard({})] })]]);

    const situation = build({ nAsis: 1, nAsisLines: 2, nTobe: 1, nTobeLines: 3, asis: asisIndex.get(2), tobe: tobeIndex.get(12), states });

    expect(situation.summary).toBe("7.3 수평 · Partial");
    expect(situation.codes[0]).toBe("partial");
    expect(read(situation)["고른 것"]).toBe("As-is 한 문단 안 줄 2개 · To-be 한 문단 안 줄 3개");
  });

  it("narrows to the paragraph the menu was opened on, even inside a pick of several", () => {
    const states = new Map([[2, makeState(2, { state: "assigned", line_targets: { 21: [{ kind: "paragraph", paragraph_id: 12, via: "line", mapping_id: 1 }] } })]]); // 줄만 보냈다 - Tree의 ←1과 같게 센다
    const input: AssignSituationInput = { tab: "send", canWrite: true, filterName: "", findText: "", nAsis: 2, nTobe: 2, nAsisLines: 0, nTobeLines: 0, asis: asisIndex.get(1), tobe: tobeIndex.get(11), states, asisIndex, tobeIndex, candidates: [{ paragraph_id: 12, basis: [] }] };

    const asAsis = buildAssignSituation(narrowToSubject(input, { side: "asis", paragraphId: 2, nLines: 0 }), t);
    const asTobe = buildAssignSituation(narrowToSubject(input, { side: "tobe", paragraphId: 12, nLines: 0 }), t);

    expect(asAsis.summary).toBe("7.3 수평 · 보냄");
    expect(asAsis.codes).toEqual(["assigned"]);
    expect(read(asAsis)["추천"]).toBeUndefined(); // 추천은 커서 문단(7.2)의 것이다
    expect(asTobe.summary).toBe("To-be 1.3 수평 맞추기");
    expect(asTobe.codes).toEqual(["tobe_picked"]);
    expect(read(asTobe)).toMatchObject({ "위 · 아래": "Chapter 1 저울", "보내온 As-is": "SOP-QA-1001 › 7.3 수평" });
    expect(read(asTobe)["문단"]).toBeUndefined();
  });

  it("puts the notice first and into the question, so the manual can be searched with its words", () => {
    const situation = build({ notice: "To-be Tree에서 섹션을 먼저 고르세요." });

    expect(situation.codes[0]).toBe("notice");
    expect(read(situation)["알림"]).toBe("To-be Tree에서 섹션을 먼저 고르세요.");
    expect(situation.questions[0]).toBe("왜 이 알림이 나왔나요? “To-be Tree에서 섹션을 먼저 고르세요.”");
  });

  it("turns line breaks and control characters into one space", () => {
    expect(cleanText(" a\r\n\tb\x07c ", 10)).toBe("a b c");
    expect(cleanText("abcdef", 4)).toBe("abc…");
    expect(cleanText("ab😀😀", 4)).toBe("ab😀😀"); // 글자로 센다 - 짝 글자를 반으로 자르면 서버가 요청째 거절한다
    expect(cleanText("ab😀😀c", 4)).toBe("ab😀…");
  });
});

describe("documents and export situation", () => {
  const makeDoc = (patch: object) => ({ side: "asis", status: "ready", axis: null, template: null, ...patch }) as unknown as SopDocument;

  it("counts what to look at on Documents from the server's verdicts", () => {
    const documents = [makeDoc({ axis: { plant_undecided: true } }), makeDoc({ status: "failed" }), makeDoc({ side: "tobe", template: { old_format: true } })];

    const situation = buildDocumentsSituation(documents, true, t);

    expect(read(situation)).toEqual({ 화면: "Documents", 문서: "As-is 2 · To-be 1", "볼 것": "거절되거나 실패한 문서 1 · Plant 없는 As-is 문서 1 · 옛 양식? 1" });
    expect(situation.codes).toEqual(["documents", "failed_documents", "no_plant", "old_format"]);
    expect(buildDocumentsSituation([], true, t).codes).toEqual(["no_documents", "documents"]);
  });

  it("lists what is left on Export", () => {
    const preview = { remaining: 4, unresolved: [{ key: "partialParagraphs", count: 1 }, { key: "tobeOnly", count: 3 }, { key: "orderBreaks", count: 0 }] } as unknown as ExportPreview;

    const situation = buildExportSituation(preview, t);

    expect(situation.summary).toBe("Export · 남은 일 4");
    expect(read(situation)["남은 일"]).toBe("Partial 문단 1 · To-be에만 있고 아직 정하지 않은 내용 3");
    expect(situation.codes).toEqual(["remaining", "tobe_only", "export"]);
  });
});

describe("the server's side of the situation", () => {
  const source = readFileSync(resolve(process.cwd(), "../backend/app/manual_chat.py"), "utf-8");

  it("knows every code the screens send and cuts at the same limits", () => {
    const mapped = source.slice(source.indexOf("SITUATION_SECTIONS: dict"), source.indexOf("MANUAL_CHAT_PROMPT_FILE"));
    for (const code of Object.keys(CODE_QUESTIONS)) expect(mapped).toContain(`"${code}": (`);
    const readLimit = (name: string) => Number(new RegExp(`^${name} = (\\d+)`, "m").exec(source)?.[1]);
    expect({ lines: readLimit("MAX_SITUATION_LINES"), label: readLimit("MAX_SITUATION_LABEL_CHARS"), text: readLimit("MAX_SITUATION_LINE_CHARS"), total: readLimit("MAX_SITUATION_CHARS") }).toEqual(SITUATION_LIMITS);
  });

  it("has a message for every question in both languages", () => {
    for (const key of new Set(Object.values(CODE_QUESTIONS).flat())) for (const lang of ["en", "ko"] as const) expect((MESSAGES[lang] as Record<string, string>)[`manualChat.q.${key}`]).toBeTruthy();
  });
});
