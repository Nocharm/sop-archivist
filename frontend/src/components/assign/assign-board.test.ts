// 배정 화면을 jsdom에 그려 가짜 API로 흐름을 본다 - 두 Tree가 같은 문단 나무 하나(As-is 문단 · To-be 문단, 한 문단 모델)다.
// 보낸 것만 화면이 먼저(K2), 거절은 그 칩만 되돌리고 뒤의 명령은 이어 간다, revision 어긋남은 세 읽기를 다시 하고 이어 보낸다(K1 · N9-R12),
// 여러 개 D는 요청 하나, 입력 칸에서는 글쇠가 듣지 않는다, 문단 조작(메뉴)은 같은 쓰기 줄에 서고 지울 매핑이 있으면 확인 창을 거친다.
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssignBoard } from "@/components/assign/assign-board";
import { dismissToast, listToasts } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { setRightFolded } from "@/lib/assign-layout";
import { setPreviewDock, setPreviewSplit } from "@/lib/preview-layout";
import type { Coverage, MappingOp, MappingRow, Mappings, MappingWrite, ParagraphState, Recommendations, ResolvedTarget, RowCard } from "@/lib/api-assign";
import type { AddedItem, RemainingItem, ToBeOnly } from "@/lib/api-tobe-only";
import type { Bundle } from "@/lib/api-bundles";
import type { ParagraphEditInput, ParagraphEditResult, ParagraphLine, Side, SideDocument } from "@/lib/api-paragraphs";
import { clearBundleStore, putBundle, readBundleRevision } from "@/lib/bundle-store";
import { LangProvider } from "@/lib/i18n";
import type { RecentAiJobs } from "@/lib/api-ai";
import { makeCard, makeDocument, makeLine, type ParagraphSpec } from "@/lib/paragraph-test-data";
import { AI_RANK_WAIT_MS } from "@/lib/suggest-model";
import { pokeAiJobs, useAiJobsPolling } from "@/lib/use-ai-jobs";
import { FOCUS_TELL_DELAY_MS } from "@/lib/use-recommendations";

// 보낸 뒤 넘어가기(사용자 요청 2026-12-06)의 머묾 - 시험에서는 짧게 두고 waitAdvance로 지나 보낸다(시간 · 글쇠 판정 자체는 lib/advance-motion.test.ts)
const dwell = vi.hoisted(() => ({ ms: 1 }));
vi.mock("@/lib/advance-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/advance-motion")>();
  // 넘어온 뒤 잠깐(arrive)도 길게 - 붐빌 때 180ms가 단언 전에 지나 버렸다
  return { ...actual, ADVANCE_ARRIVE_MS: 60_000, readAdvanceDwell: (input: Parameters<typeof actual.readAdvanceDwell>[0]) => (actual.readAdvanceDwell(input) === null ? null : dwell.ms) };
});

const api = vi.hoisted(() => ({
  getBundleMappings: vi.fn(),
  saveMappings: vi.fn(),
  undoMappings: vi.fn(),
  getPickLists: vi.fn(),
  getSummaryState: vi.fn(),
  requestSummary: vi.fn(),
  listBundleJustifications: vi.fn(),
  replaceJustifications: vi.fn(),
  getRecommendations: vi.fn(),
  getMappingCompare: vi.fn(),
}));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));
// 두 쪽 문단 읽기(?side=asis · tobe)와 문단 조작 · 되돌리기 - 줄은 문단 응답에 모두 실려 온다(따로 받는 To-be 줄 · 자리 읽기는 없다)
const paraApi = vi.hoisted(() => ({
  getSideParagraphs: vi.fn(),
  postParagraphEdit: vi.fn(),
  undoParagraphEdit: vi.fn(),
  postObjectGate: vi.fn(),
  postObjectSend: vi.fn(),
}));
vi.mock("@/lib/api-paragraphs", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-paragraphs")>()), ...paraApi }));
// New 탭의 훑기(GET /to-be-only)
const tobeOnlyApi = vi.hoisted(() => ({ getToBeOnly: vi.fn(), getAsisCandidates: vi.fn() }));
vi.mock("@/lib/api-tobe-only", () => tobeOnlyApi);
const exportApi = vi.hoisted(() => ({ getExportPreview: vi.fn() })); // 바닥 시트의 결과 행 - 여는 시험만 답을 준다
vi.mock("@/lib/api-export", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-export")>()), ...exportApi }));
// 상단 바 AI 작업 목록 - AI 순위 도착은 이 목록의 묶음 지문이 바뀌어 추천을 다시 묻는 것으로 온다(폴러를 켠 시험에서만 불린다)
const aiApi = vi.hoisted(() => ({ getRecentAiJobs: vi.fn(), getUserAiModels: vi.fn() }));
vi.mock("@/lib/api-ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-ai")>()), ...aiApi }));
vi.mock("@/lib/api-bundles", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-bundles")>()), getBundle: vi.fn(() => new Promise(() => {})) }));
// 원본 그리기(그림자 뿌리 · 그리개)는 가짜로 - 화면이 어느 문서의 어느 줄을 따라가라고 넘기는지만 본다(그리기는 lib/use-original-render.test.ts · components/original/original-render.test.ts)
// 판 머리(renderHead)는 진짜 부품처럼 원본 앞에 그린다 - To-be 판은 머리를 원본 부품에 맡긴다(못 찾음 표시가 머리에 선다, U7)
vi.mock("@/components/original/original-view", () => ({
  OriginalView: ({ docId, follow, renderHead, testId }: { docId: number; follow?: { places: { id: number }[]; numbers: Map<number, string | null>; pickedIds: number[]; softIds?: number[]; leadId?: number; repeating: boolean }; renderHead?: (state: { isMissed: boolean }) => ReactNode; testId: string }) =>
    createElement(
      Fragment,
      null,
      renderHead?.({ isMissed: false }),
      createElement("div", {
        "data-testid": testId,
        "data-doc": docId,
        "data-picked": follow?.pickedIds.join(","),
        "data-soft": follow?.softIds?.join(","),
        "data-lead": follow?.leadId,
        "data-places": follow?.places.map((place) => place.id).join(","),
        "data-numbers": follow === undefined ? undefined : [...follow.numbers].filter(([, number]) => number !== null).map(([id, number]) => `${id}=${number}`).join(","),
        "data-repeating": follow?.repeating ? "" : undefined,
      }),
    ),
}));

const BUNDLE_ID = 7;
const BUNDLE: Bundle = {
  id: BUNDLE_ID, code: "BND-0007", title: "SYNTHETIC", output_lang: "en", my_role: "owner", n_asis_docs: 1, n_tobe_docs: 1, member_names: [],
  progress: { paragraphs: 6, assigned: 0 }, updated_at: "2026-12-04T09:00:00+09:00", default_justification: "Restructured into WI by task.", members: [], revision: 5, can_manage_members: true, can_delete: true, can_read: true, n_documents: 0, n_mappings: 0,
};

/** 문서의 줄 글 · 번호 · 자리를 정한다 - makeDocument는 줄 글이 모두 같은 꼴이라, 찾기 · 원본 시험이 읽는 글은 여기서 박는다 */
function withLines(document: SideDocument, patch: (line: ParagraphLine) => Partial<ParagraphLine>): SideDocument {
  return { ...document, lines: document.lines.map((line) => ({ ...line, ...patch(line) })) };
}

/** As-is: 문단 101~106(7.1~7.6, 모두 level 1)마다 대표 줄 하나와 "Second line." 하나. 대표 줄 글은 "7.k Synthetic step."(번호 7.k는 서버가 읽은 값) */
function buildAsis(levels: readonly number[] = [1, 1, 1, 1, 1, 1], labels: readonly string[] = ["7.1", "7.2", "7.3", "7.4", "7.5", "7.6"]): SideDocument[] {
  const specs: ParagraphSpec[] = levels.map((level, index) => ({ id: 101 + index, level, label: labels[index], title: `Synthetic step ${index + 1}`, lines: [(101 + index) * 10, (101 + index) * 10 + 1] }));
  const document = makeDocument(1, "asis", "SOP-QA-0101", specs);
  return [withLines(document, (line) => (line.is_head ? { text: `${labels[line.paragraph_id - 101]} Synthetic step.`, number: labels[line.paragraph_id - 101] } : { text: "Second line." }))];
}
const ASIS: SideDocument[] = buildAsis();

/** To-be(WI-QA-0201): Chapter 2(1) › 2.1(2), Chapter 3(4). 2.1은 줄 셋(대표 · "Record the weight." · "Write it in the logbook."), 줄 자리(xml_path)는 원본에서 찾을 줄에만 */
const TOBE: SideDocument[] = [
  withLines(
    makeDocument(50, "tobe", "WI-QA-0201", [
      { id: 1, level: 1, label: "Chapter 2", title: "Weighing", lines: [10, 11] },
      { id: 2, level: 2, label: "2.1", title: "Record", lines: [20, 21, 22], extra: { label_kind: "step" } },
      { id: 4, level: 1, label: "Chapter 3", title: "Cleanup", lines: [40, 41] },
    ]),
    (line) =>
      (
        ({
          10: { text: "Chapter 2 Weighing" },
          11: { text: "Weigh the sample." },
          20: { text: "2.1 Record", number: "2.1.", xml_path: "document/body/tbl[2]/tr[4]/tc[1]" },
          21: { text: "Record the weight.", xml_path: "document/body/tbl[2]/tr[5]/tc[1]" },
          22: { text: "Write it in the logbook." },
          40: { text: "Chapter 3 Cleanup", xml_path: "document/body/tbl[3]/tr[3]/tc[1]" },
          41: { text: "Remove the waste." },
        }) as Record<number, Partial<ParagraphLine>>
      )[line.id] ?? {},
  ),
];
const NO_COVERAGE: Coverage = { documents: [], marks: [] };
const PARA_IDS = ASIS[0].paragraphs.map((paragraph) => paragraph.id);

/** 보낸 문단의 카드 - 판정 전(state null)이라 두 칸의 빈 표시가 없다 */
const cardOf = (id: number, target: Pick<ResolvedTarget, "kind" | "paragraph_id">, over: Partial<RowCard> = {}): RowCard =>
  makeCard(id * 2, { line_ids: [id * 10, id * 10 + 1], target_kind: target.kind, target_paragraph_id: target.paragraph_id, state: null, ...over });
const unassigned = (id: number): ParagraphState => ({ id, document_id: 1, state: "unassigned", hidden: false, targets: [], line_targets: null, cards: [] });
const sentTo = (id: number, target: Omit<ResolvedTarget, "via" | "mapping_id">): ParagraphState => ({ id, document_id: 1, state: "assigned", hidden: false, targets: [{ ...target, via: "paragraph", mapping_id: id * 2 }], line_targets: null, cards: [cardOf(id, target)] });
const mappings = (revision: number, paragraphs: ParagraphState[] = PARA_IDS.map(unassigned)): Mappings => ({
  revision, rows: [], documents: [{ id: 1, targets: [] }], paragraphs, axis_undecided_asis: 0, unnamed_icons: 0, coverage: NO_COVERAGE,
  progress: { paragraphs: paragraphs.length, assigned: paragraphs.filter((paragraph) => paragraph.state === "assigned").length, split: 0, partial: 0, unassigned: paragraphs.filter((paragraph) => paragraph.state === "unassigned").length },
});
const row = (paragraphId: number, targetId: number | null): MappingRow => ({
  id: paragraphId * 2, source_kind: "paragraph", source_id: paragraphId, target_kind: targetId === null ? "deleted" : "paragraph", target_paragraph_id: targetId, position: 0, justification_extra: "",
  unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: null,
});
/** 저장 요청 하나에 서버가 줄 법한 응답 - 보낸 문단마다 그 대상으로 */
function answer(revision: number, ops: MappingOp[]): MappingWrite {
  const op = ops[0];
  if (op.op === "restore") {
    const kept = sentTo(102, { kind: "paragraph", paragraph_id: 4 });
    return { revision: revision + 1, changed: true, rows_deleted: [], documents: [], unchanged: {}, coverage: NO_COVERAGE, marks_removed: 0, rows_changed: [row(102, 4)], paragraphs: [kept] };
  }
  if (op.op !== "set") throw new Error("the fake server only answers set");
  const target = op.targets[0];
  const targetId = target.kind === "paragraph" ? target.id : null;
  return {
    revision: revision + 1, changed: true, rows_deleted: [], documents: [], unchanged: {}, coverage: NO_COVERAGE, marks_removed: 0,
    rows_changed: op.sources.map((source) => row(source.id, targetId)),
    paragraphs: op.sources.map((source) => sentTo(source.id, { kind: target.kind, paragraph_id: targetId })),
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}
function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function ruleError(status: number, code: string): ApiError {
  const error = new ApiError(status, code);
  error.rule = { code };
  return error;
}

/** 문단마다 같은 후보 목록(To-be 문단 id 차례)을 주는 추천 응답 */
const suggest = (targetIds: number[]): Recommendations => ({
  items: PARA_IDS.map((paragraph_id) => ({ paragraph_id, candidates: targetIds.map((id) => ({ paragraph_id: id, basis: ["text" as const] })), line_ids: [], deleted_hint: false, ai_pending: false, ai_model: "", ai_switched_from: "" })),
  axis_relaxed: false,
  ai: { state: "off" },
});

/** AI 순위를 기다리는 추천 응답 - 글 후보는 왔고, waiting의 문단은 서버가 AI 작업이 대기 · 실행 중이라고 한다(items[].ai_pending, P4) */
const waitForAi = (targetIds: number[], waiting: number[]): Recommendations => ({
  ...suggest(targetIds),
  items: suggest(targetIds).items.map((item) => ({ ...item, ai_pending: waiting.includes(item.paragraph_id) })),
  ai: { state: "pending" },
});
/** AI 순위가 온 뒤의 응답 - AI 꼬리표 후보(2)가 앞 */
const rankedByAi = (): Recommendations => ({
  items: PARA_IDS.map((paragraph_id) => ({ paragraph_id, candidates: [{ paragraph_id: 2, basis: ["ai", "text"] }, { paragraph_id: 4, basis: ["text"] }], line_ids: [], deleted_hint: false, ai_pending: false, ai_model: "main::glm", ai_switched_from: "" })),
  axis_relaxed: false,
  ai: { state: "ready" },
});
/** 상단 바 AI 작업 목록 - 이 묶음의 섹션 순위 요청 하나 */
const aiJobs = ({ queued, done }: { queued: number; done: number }): RecentAiJobs => ({
  server_time: "2026-12-05T09:00:00+09:00",
  requests: [
    {
      request_id: "r1", bundle_id: BUNDLE_ID, bundle_code: "BND-0007", bundle_title: "SYNTHETIC", kind: "section_rank", bundles: 1, total: 1, paragraphs: 1,
      jobs: { queued, running: 0, done, failed: 0, stale: 0, cancelled: 0 }, error_counts: {}, background: false, ahead: null, requested_by_me: true,
      created_at: "2026-12-05T09:00:00+09:00", started_at: null, finished_at: done > 0 ? "2026-12-05T09:00:05+09:00" : null, model: "glm", switched_from: "", tried_models: [], retryable: false,
    },
  ],
});

let root: Root;
let host: HTMLElement;
// 플라이아웃 · 창은 body에 붙는다(포털) - 문서 전체에서 찾는다
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const chip = (paragraphId: number) => {
  const el = find(`assign-para-${paragraphId}-chip`);
  // 미배정 문단은 칩을 그리지 않는다(D7, 사용자 결정 2026-12-05) - 줄의 서버 상태로 읽는다
  if (el === null) return { tone: find(`assign-para-${paragraphId}`)?.dataset.state === "unassigned" ? "unassigned" : undefined, text: "", isPending: false };
  return { tone: el.dataset.tone, text: el.textContent?.trim(), isPending: el.dataset.pending !== undefined };
};
const cursor = () => Number(host.querySelector<HTMLElement>("[data-cursor]")?.dataset.testid?.replace("assign-para-", ""));
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});
const click = (testId: string, init: MouseEventInit = {}) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })));
/** 브라우저가 두 번 누르기에 내는 차례 그대로 - click · click · dblclick */
const doubleClick = async (testId: string) => {
  await click(testId);
  await click(testId);
  await act(async () => find(testId)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
};
const press = (code: string, key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }));
  });
const saveCalls = () => api.saveMappings.mock.calls.map(([, body]) => body as { revision: number; ops: MappingOp[] });
/** 문단 조작으로 나간 요청 본문 - 확인 창 전후의 다시 보내기까지 차례대로 */
const editCalls = () => paraApi.postParagraphEdit.mock.calls.map(([, body]) => body as ParagraphEditInput & { base_revision: number });
/** 한 쪽의 문단 읽기가 몇 번 나갔나 */
const sideReads = (side: Side) => paraApi.getSideParagraphs.mock.calls.filter(([, which]) => which === side).length;
/** 글쇠로 보낸 뒤 머묾이 지나 다음 미배정으로 넘어가기를 기다린다(사용자 요청 2026-12-06 - 전에는 보내는 즉시 옮겼다) */
const waitAdvance = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, dwell.ms + 5));
  });

async function mount(paragraph: string | null = null, doc: string | null = null, more: { tobe?: string; tab?: string } = {}) {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AssignBoard, { bundleId: BUNDLE_ID, start: { paragraph, doc, tobe: null, tab: null, ...more } })));
  });
  await flush();
}

/** 상단 바처럼 AI 작업 폴러를 켠 채 그린다 - AI 순위 도착(묶음 지문이 바뀜)을 pokeAiJobs로 부른다 */
function AiJobsPoller() {
  useAiJobsPolling("qa.ai-wait");
  return null;
}

async function mountWithAiJobs() {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AiJobsPoller), createElement(AssignBoard, { bundleId: BUNDLE_ID, start: { paragraph: null, doc: null, tobe: null, tab: null } })));
  });
  await flush();
}

/** 두 쪽 읽기를 이 문서들로 답하게 한다 - 문단 조작 뒤의 다시 읽기도 같은 답이다 */
function serveSides(asis: SideDocument[], tobe: SideDocument[] = TOBE) {
  paraApi.getSideParagraphs.mockImplementation(async (_bundleId: number, side: Side) => ({ revision: 5, documents: side === "asis" ? asis : tobe }));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  dwell.ms = 1;
  for (const mock of [...Object.values(api), ...Object.values(paraApi), ...Object.values(tobeOnlyApi)]) mock.mockReset();
  serveSides(ASIS);
  api.getBundleMappings.mockResolvedValue(mappings(5));
  api.getPickLists.mockResolvedValue({ change_summary: [], justification: [] });
  tobeOnlyApi.getToBeOnly.mockResolvedValue({ revision: 5, undecided_asis: 0, scanned: 0, remaining: [], added: [], dropped: [] });
  api.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [] });
  api.getSummaryState.mockResolvedValue({ state: "none", ahead: null, error: "", suggestion: null });
  api.listBundleJustifications.mockResolvedValue({ items: [], revision: 5 });
  api.getRecommendations.mockResolvedValue(suggest([])); // 기본은 추천 없음 - 나무에서 고르는 길
  aiApi.getUserAiModels.mockResolvedValue({ enabled: true, models: [{ selector: "glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" }], features: { section_rank: "glm", change_summary: "glm" } }); // 기본은 모델 하나 - 칩은 이름만
  sessionStorage.clear();
  api.saveMappings.mockImplementation(async (_bundleId: number, body: { revision: number; ops: MappingOp[] }) => answer(body.revision, body.ops));
  clearBundleStore();
  putBundle(BUNDLE);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  // 오른쪽 칸의 접힘 · Preview 자리는 이 브라우저에 남는다 - 다음 시험은 펼친 칸 · 탭의 Preview에서 시작한다
  setRightFolded(false);
  setPreviewDock("tab");
  setPreviewSplit(null);
  setWindowWidth(1024);
});

/** 창 폭을 바꾸고 resize를 알린다 - jsdom의 기본 폭은 1024px */
function setWindowWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
  window.dispatchEvent(new Event("resize"));
}

describe("AssignBoard paragraphs to check again after a file was replaced", () => {
  const RECHECK: ParagraphState = {
    ...unassigned(102),
    recheck: {
      ids: [31], side: "asis", document_name: "SOP-QA-0101", at: "2026-12-29T14:20:00+09:00", actor: "qa.member",
      segments: [{ kind: "same", text: "Second " }, { kind: "del", text: "line." }, { kind: "add", text: "line, edited." }],
      targets: [{ kind: "paragraph", paragraph_id: 4, line_id: null, justification: "Moved to the WI.", change_summary: "" }],
    },
  };
  beforeEach(() => {
    api.getBundleMappings.mockResolvedValue(mappings(5, PARA_IDS.map((id) => (id === 102 ? RECHECK : unassigned(id)))));
    api.getRecommendations.mockResolvedValue(suggest([2]));
  });

  it("shows what changed and the previous target, and Enter sends it as before instead of the first suggestion", async () => {
    await mount("102");

    expect(chip(102).tone).toBe("recheck");
    expect(find("assign-filter-recheck")?.textContent).toContain("1");
    expect(find("assign-recheck-diff")?.textContent).toContain("line, edited.");
    expect(find("assign-recheck-card")?.textContent).toContain("Moved to the WI.");

    await press("Enter", "Enter");
    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "restore", recheck_ids: [31] }] }]);
    await flush();
    expect(chip(102).tone).toBe("node");
    expect(find("assign-recheck-card")).toBeNull();
    await waitAdvance();
    expect(cursor()).toBe(103);
  });

  it("sends to the suggestion or the tree section a person points at, and needs a second 0 to restore", async () => {
    await mount("102");

    await press("Digit0", "0");
    expect(saveCalls()).toEqual([]);
    await press("Digit1", "1");
    expect(find("assign-recheck-card")?.dataset.pointed).toBeUndefined();
    await press("ArrowUp", "ArrowUp");
    expect(find("assign-recheck-card")?.dataset.pointed).toBe("");
    await press("ArrowDown", "ArrowDown");
    await press("Enter", "Enter");
    expect(saveCalls().map(({ ops }) => ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" }]);
  });

  it("restores on the second 0", async () => {
    await mount("102");
    await press("Digit0", "0");
    await press("Digit0", "0");
    expect(saveCalls().map(({ ops }) => ops[0].op)).toEqual(["restore"]);
  });
});

describe("AssignBoard", () => {
  it("paints from the three reads sent side by side and draws every visible To-be paragraph", async () => {
    await mount();

    expect([sideReads("asis"), sideReads("tobe"), api.getBundleMappings.mock.calls.length]).toEqual([1, 1, 1]);
    expect(paraApi.getSideParagraphs.mock.calls.map(([id, side]) => [id, side]).sort()).toEqual([[BUNDLE_ID, "asis"], [BUNDLE_ID, "tobe"]]);
    expect(PARA_IDS.map((id) => chip(id).tone)).toEqual(Array(6).fill("unassigned"));
    expect(find("assign-progress-unassigned")?.textContent).toContain("6");
    expect(find("assign-doc-1-progress")?.textContent).toBe("0 / 6");
    expect([1, 2, 4].map((id) => find(`assign-para-${id}`) !== null)).toEqual([true, true, true]); // To-be 문단은 줄 노드 없이 문단 셋이 그대로
    expect(find("assign-panel-empty")).not.toBeNull();
    expect(find("assign-recommend-empty")).toBeNull(); // 고른 문단이 없으면 판 전체가 빈 화면이다
  });
  it("opens with the paragraph named in the address picked and scrolled to (Go from the export screen)", async () => {
    await mount("102");

    expect(cursor()).toBe(102);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("opens an As-is document from the address on its first paragraph, its head scrolled to the top (Documents row)", async () => {
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);

    await mount(null, "1");

    expect(cursor()).toBe(101);
    expect(scrolled.mock.contexts.at(-1)).toBe(find("assign-doc-1"));
    expect(scrolled.mock.calls.at(-1)).toEqual([{ block: "start" }]);
  });

  it("opens a To-be document from the address in the right tree and leaves the pick empty", async () => {
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);

    await mount(null, "50");

    expect(host.querySelector("[data-cursor]")).toBeNull();
    expect(find("assign-doc-50-fold")?.getAttribute("aria-expanded")).toBe("true");
    expect(scrolled.mock.contexts.at(-1)).toBe(find("assign-doc-50"));
    expect(scrolled.mock.calls.at(-1)).toEqual([{ block: "start" }]);
  });

  it("Enter shows the picked target and moves on before the answer, then draws what the server resolved", async () => {
    // N9-AC1 · K2: 보낸 묶음의 칩과 커서 이동은 응답 전에, 진행 수는 응답으로
    await mount();
    const pending = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(pending.promise);
    await click("assign-para-101");
    await click("assign-para-2");
    expect(find("assign-picked-node")?.textContent).toContain("WI-QA-0201 › Chapter 2 › 2.1");

    await press("Enter", "Enter");
    await waitAdvance();

    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" }] }]);
    expect(chip(101)).toEqual({ tone: "node", text: "Chapter 2 › 2.1", isPending: true });
    expect(cursor()).toBe(102); // 다음 미배정으로
    expect(find("assign-progress-assigned")?.textContent).toContain("0"); // 진행 수는 아직 서버 값

    await act(async () => pending.resolve(answer(5, saveCalls()[0].ops)));
    await flush();

    expect(chip(101)).toEqual({ tone: "node", text: "Chapter 2 › 2.1", isPending: false });
    expect(find("assign-progress-assigned")?.textContent).toContain("1");
    expect(find("assign-para-2-count")?.textContent).toBe("←1");
    expect(find("assign-para-3-count")).toBeNull(); // 받지 않은 To-be 문단은 수를 그리지 않는다(0 없음)
    expect(readBundleRevision(BUNDLE_ID)).toBe(6);
  });

  it("the next unassigned paragraph skips what was just sent while its answer is still out", async () => {
    await mount();
    const first = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(first.promise);
    await click("assign-para-102");
    await click("assign-para-2");
    await click("assign-do-assign"); // 102를 단추로 보낸다 - 그 자리에 머물고 답은 아직 오지 않았다
    await click("assign-para-101");
    await click("assign-para-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다

    await press("Enter", "Enter");
    await waitAdvance();

    expect(cursor()).toBe(103); // 마지막으로 받은 상태로는 102도 미배정이지만 방금 보낸 것이라 건너뛴다
    expect(saveCalls()).toHaveLength(1); // 둘째는 줄에 서 있다
    expect([chip(101).isPending, chip(102).isPending]).toEqual([true, true]);

    await act(async () => first.resolve(answer(5, saveCalls()[0].ops)));
    await flush();

    expect(saveCalls().map((call) => [call.revision, (call.ops[0] as { sources: { id: number }[] }).sources[0].id])).toEqual([[5, 102], [6, 101]]);
    expect([chip(101).isPending, chip(102).isPending, chip(101).tone]).toEqual([false, false, "node"]);
  });

  it("with the Unassigned filter on, Enter sends the paragraph and the cursor moves to the next unassigned one after it, not back to an earlier one (v2.5.2)", async () => {
    // 101은 이미 보냈고 거름이 켜져 있다 - 104를 보내면 거름에서 빠지는 줄이 커서였다(from이 거름 차례에 없다)
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 4 }), ...PARA_IDS.slice(1).map(unassigned)]));
    await mount();
    await click("assign-filter-unassigned");
    expect(find("assign-para-101")).toBeNull();
    await click("assign-para-104");
    await click("assign-para-2");

    await press("Enter", "Enter");
    await waitAdvance();
    await flush();

    // 앞쪽의 미배정(102 · 103)이 아니라 보낸 문단 다음의 105로 간다
    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "paragraph", id: 104 }], targets: [{ kind: "paragraph", id: 2 }] });
    expect(find("assign-para-104")).toBeNull(); // 답이 오자 거름에서 빠졌다
    expect(cursor()).toBe(105);
    expect(find("assign-filter-unassigned")?.getAttribute("aria-pressed")).toBe("true");

    // 거름 끝의 106을 보내면 뒤에 남은 것이 없다 - 102 · 103으로 되돌아가지 않고 알린다
    await click("assign-para-106");
    await click("assign-para-2");
    await press("Enter", "Enter");
    await waitAdvance();
    await flush();
    expect(cursor()).not.toBe(102);
    expect(listToasts()[0]?.text).toBe("No unassigned paragraph after this one.");
  });

  it("Enter marks the sent paragraph and its card for a moment, then moves on with a smooth scroll (사용자 요청 2026-12-06)", async () => {
    // Arrange - 머묾은 넉넉히(전체 시험이 붐빌 때 40ms는 단언 전에 지나 버렸다)
    dwell.ms = 600;
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");

    // Act
    await press("Enter", "Enter");
    await flush();

    // Assert - 머무는 동안: 보낸 줄에 확정 표시 · ✓, 보낸 곳 카드에 확정 표시, 판은 dwell, 커서는 그대로
    expect(find("assign-para-101")?.dataset.confirmed).toBe("");
    expect(find("assign-para-101-confirmed")).not.toBeNull();
    expect(find("assign-target-202")?.dataset.confirmed).toBe("");
    expect(find("assign-board")?.dataset.advance).toBe("dwell");
    expect(find("assign-board")?.style.getPropertyValue("--asg-dwell")).toBe("600ms");
    expect(cursor()).toBe(101);

    await waitAdvance();

    // 넘어간 뒤: 다음 미배정, 표시는 빠지고, 판은 막 넘어온 잠깐 · Send 탭이 다시 나타나는 움직임, As-is Tree는 부드럽게 굴린다
    expect(cursor()).toBe(102);
    expect(host.querySelector("[data-confirmed]")).toBeNull();
    expect(find("assign-board")?.dataset.advance).toBe("arrive");
    expect(find("assign-send")?.dataset.arrive).toBe("a");
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.calls.at(-1)).toEqual([{ block: "nearest", behavior: "smooth" }]);
  });

  it("while it waits a move key goes where it says and drops the move, and a second Enter only hurries the move without sending", async () => {
    // Arrange - K로 101에 가면 넘어가기(103)는 버린다. 머묾은 넉넉히(붐빌 때 K보다 먼저 지나지 않게)
    dwell.ms = 600;
    await mount();
    await click("assign-para-102");
    await click("assign-para-2");
    await press("Enter", "Enter");

    // Act
    await press("KeyK", "k");
    await waitAdvance();

    // Assert
    expect(cursor()).toBe(101);
    expect(find("assign-board")?.dataset.advance).toBeUndefined();

    // 다시 Enter - 바로 다음 미배정(104)으로 가기만 하고, 그 묶음에는 보내지 않는다(두 번 보내기 방지)
    dwell.ms = 10_000;
    await click("assign-para-103");
    await click("assign-para-4");
    await press("Enter", "Enter");
    await press("Enter", "Enter");
    await flush();
    expect(cursor()).toBe(104);
    expect(saveCalls().map((call) => (call.ops[0] as { sources: { id: number }[] }).sources[0].id)).toEqual([102, 103]);
  });

  it("a section clicked while it waits belongs to the next paragraph - the move happens at once and Enter sends there", async () => {
    dwell.ms = 10_000;
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");
    await press("Enter", "Enter");

    await click("assign-para-4");
    await press("Enter", "Enter");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([
      { op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" },
      { op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 4 }], origin: "human" },
    ]);
  });

  it("a button send stays and does not wait to move", async () => {
    dwell.ms = 10_000;
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");

    await click("assign-do-assign");

    expect(cursor()).toBe(101);
    expect(find("assign-board")?.dataset.advance).toBeUndefined();
    expect(host.querySelector("[data-confirmed]")).toBeNull();
  });

  it("a refused save puts only that chip back and the queued one still goes out", async () => {
    // K2: 거절(4xx)되면 그 칩만 되돌리고 알린다 - 뒤에 줄 선 명령은 멈추지 않는다
    await mount();
    const refused = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(refused.promise);
    await click("assign-para-101");
    await click("assign-para-2");
    await press("Enter", "Enter"); // 101을 보내고 102로
    await waitAdvance();
    await click("assign-para-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다
    await press("Enter", "Enter"); // 102도 보낸다 - 줄에 선다

    await act(async () => refused.reject(ruleError(422, "delete_with_target")));
    await flush();

    expect(chip(101)).toEqual({ tone: "unassigned", text: "", isPending: false });
    expect(listToasts()[0]?.text).toBe("Deleted cannot be combined with another target.");
    expect(saveCalls()).toHaveLength(2);
    expect(chip(102)).toEqual({ tone: "node", text: "Chapter 2 › 2.1", isPending: false });
    expect(find("assign-queue-halted")).toBeNull();
    expect(api.getBundleMappings).toHaveBeenCalledTimes(1); // 422는 다시 읽지 않는다
  });

  it("a revision conflict reads the three again, tells, and sends the same command with the new revision", async () => {
    // K1 · N9-R12 · AC8: 늦게 보낸 쪽이 다시 읽고 자기 쓰기를 이어서 보낸다
    await mount();
    api.saveMappings.mockRejectedValueOnce(ruleError(409, "revision_conflict"));
    // 다른 사람이 그 사이 103을 Chapter 3으로 보냈다
    api.getBundleMappings.mockResolvedValue(mappings(9, PARA_IDS.map((id) => (id === 103 ? sentTo(id, { kind: "paragraph", paragraph_id: 4 }) : unassigned(id)))));
    await click("assign-para-101");
    await click("assign-para-2");

    await press("Enter", "Enter");
    await flush();
    await flush();

    expect([sideReads("asis"), sideReads("tobe"), api.getBundleMappings.mock.calls.length]).toEqual([2, 2, 2]);
    expect(listToasts()[0]?.text).toBe("Someone else changed this bundle. Reloaded.");
    expect(saveCalls().map((call) => call.revision)).toEqual([5, 9]);
    expect(saveCalls()[1].ops).toEqual(saveCalls()[0].ops);
    expect([chip(101).text, chip(103).text]).toEqual(["Chapter 2 › 2.1", "Chapter 3"]);
    expect(chip(101).isPending).toBe(false);
  });

  it("a send that cannot reach the server halts the queue until retry", async () => {
    await mount();
    api.saveMappings.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await click("assign-para-101");
    await press("Delete", "Delete");
    await press("KeyJ", "j");
    await press("Delete", "Delete");
    await flush();

    expect(find("assign-queue-halted")).not.toBeNull();
    expect(saveCalls()).toHaveLength(1);
    expect([chip(101), chip(102)].map((item) => [item.tone, item.isPending])).toEqual([["deleted", true], ["deleted", true]]);

    await click("assign-queue-retry");
    await flush();

    expect(saveCalls()).toHaveLength(3);
    expect([chip(101), chip(102)].map((item) => [item.tone, item.isPending])).toEqual([["deleted", false], ["deleted", false]]);
    expect(find("assign-queue-halted")).toBeNull();
  });

  it("Shift+J picks five paragraphs and D sends them in one save; Ctrl+Z asks the server to undo", async () => {
    // N9-AC4
    await mount();
    await click("assign-para-101");
    for (let step = 0; step < 4; step += 1) await press("KeyJ", "J", { shiftKey: true });
    expect(host.querySelectorAll("[data-selected]")).toHaveLength(5);
    // 여럿 고름은 진한 띠(사용자 결정 2026-12-15) - 큰 수와 As-is 목록, To-be를 고르지 않았으니 0
    expect(find("assign-multi-count")?.textContent).toBe("5 → 0");
    expect(find("assign-multi-asis-count")?.textContent).toBe("5");
    expect(find("assign-multi-head")?.textContent).toContain("7.1"); // 목록 첫 줄은 고른 것 가운데 첫 묶음

    await press("Delete", "Delete");
    await flush();

    expect(saveCalls()).toHaveLength(1);
    expect((saveCalls()[0].ops[0] as { sources: { id: number }[] }).sources.map((source) => source.id)).toEqual([101, 102, 103, 104, 105]);
    expect([101, 105, 106].map((id) => chip(id).tone)).toEqual(["deleted", "deleted", "unassigned"]);
    expect(cursor()).toBe(105); // D는 그 자리에 둔다

    api.undoMappings.mockResolvedValue({ revision: 7, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [], rows_deleted: [202, 204, 206, 208, 210], documents: [], paragraphs: [101, 102, 103, 104, 105].map(unassigned) });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 6);
    expect(PARA_IDS.map((id) => chip(id).tone)).toEqual(Array(6).fill("unassigned"));
  });

  it("reads this bundle's justifications again whenever the mapping revision moves, not only after a write that carries one", async () => {
    await mount();
    const before = api.listBundleJustifications.mock.calls.length;
    await click("assign-para-101");
    await click("assign-para-2");

    await press("Enter", "Enter");
    await waitAdvance();
    await flush();

    expect(api.listBundleJustifications.mock.calls.length).toBe(before + 1);
  });

  it("drops the Batch justification result line once the revision moves on (Ctrl+Z)", async () => {
    api.listBundleJustifications.mockResolvedValue({ items: [{ text: "Old.", rows: 1, paragraphs: 1 }], revision: 5 });
    api.replaceJustifications.mockResolvedValue({ revision: 6, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [{ ...row(101, 2), justification_extra: "New." }], rows_deleted: [], documents: [], paragraphs: [], unchanged: {} });
    await mount();
    await press("KeyB", "b");
    await flush();
    await click("assign-batch-mode-justification");
    await flush();
    await click("assign-batch-just-edit-0");
    const field = find("assign-batch-just-input") as HTMLTextAreaElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, "New.");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("assign-batch-just-confirm");
    await flush();
    expect(api.replaceJustifications).toHaveBeenCalledWith(BUNDLE_ID, { revision: 5, from: "Old.", to: "New." });
    expect(find("assign-batch-just-result")?.textContent).toBe("Rows changed: 1");

    api.undoMappings.mockResolvedValue({ revision: 7, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {} });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 6);
    expect(find("assign-batch-just-result")).toBeNull();
  });

  it("Ctrl+Enter adds a second target and clicking Assign stays on the paragraph", async () => {
    // N9-AC5 · R11: 클릭으로 보냈으면 그 자리에 둔다
    await mount();
    await click("assign-para-102");
    await click("assign-para-2");
    await click("assign-do-assign");
    await flush();
    expect(cursor()).toBe(102);

    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [], rows_deleted: [], documents: [],
      paragraphs: [{ id: 102, document_id: 1, state: "assigned", hidden: false, cards: [], line_targets: null, targets: [{ kind: "paragraph", paragraph_id: 2, via: "paragraph", mapping_id: 204 }, { kind: "paragraph", paragraph_id: 4, via: "paragraph", mapping_id: 205 }] }],
    }));
    await click("assign-para-4");
    await press("Enter", "Enter", { ctrlKey: true });
    await flush();

    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "add", targets: [{ kind: "paragraph", id: 4 }] });
    expect(chip(102).text).toBe("2.1+1");
    expect(cursor()).toBe(102);
  });

  it("→ opens the paragraph, a clicked line is sent on its own, and Enter then stays in the paragraph", async () => {
    // N9-R9 · AC3: 줄을 고르면 그 줄 자신의 대상을 정한다 - 묶음 상태는 서버가 Split로 돌려준다
    await mount();
    await click("assign-para-101");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-para-101-lines")).not.toBeNull();
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [], rows_deleted: [], documents: [],
      paragraphs: [{ id: 101, document_id: 1, state: "split", hidden: false, cards: [], targets: [], line_targets: { 1010: [], 1011: [{ kind: "paragraph", paragraph_id: 4, via: "line", mapping_id: 9 }] } }],
    }));
    // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07) - 첫 누르기는 묶음 그대로, 누른 줄과 묶음 줄이 반짝이고 겨눈 줄에 "한 번 더" 글
    await click("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.flash).toBe("");
    expect(find("assign-para-101")?.dataset.flash).toBe("");
    expect(find("assign-line-1011")?.dataset.armed).toBe("");
    expect(find("assign-line-1011-armed")?.textContent).toBe("Click again to pick only this line");
    expect(find("assign-line-1011")?.dataset.selected).toBeUndefined();
    await click("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.selected).toBe("");
    expect(find("assign-line-1011-armed")).toBeNull();
    await click("assign-para-4");

    await press("Enter", "Enter");
    await flush();

    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "line", id: 1011 }] });
    expect(chip(101).tone).toBe("split");
    expect(find("assign-line-1011-chip")?.textContent).toContain("Chapter 3");
    expect(find("assign-line-1010-chip")).toBeNull();
    expect(cursor()).toBe(101);
    expect(find("assign-progress-split")?.textContent).toContain("1");
  });

  it("with one line picked the state pill draws that line's targets, not the paragraph's Split", async () => {
    // 대표 줄(1010)은 문단 행이 그리고 펼친 줄에는 없다 - 줄 둘(1011 · 1012)을 따로 고를 수 있게 문단 101에 셋째 줄을 둔다
    const [first] = ASIS;
    serveSides([
      {
        ...first,
        paragraphs: first.paragraphs.map((paragraph) => (paragraph.id === 101 ? { ...paragraph, counts: { lines: 3, hidden_lines: 0 } } : paragraph)),
        lines: [...first.lines.slice(0, 2), makeLine(1012, 101, { text: "Third line." }), ...first.lines.slice(2)],
      },
    ]);
    api.getBundleMappings.mockResolvedValue(mappings(5, [{ id: 101, document_id: 1, state: "split", hidden: false, targets: [], line_targets: { 1011: [{ kind: "paragraph", paragraph_id: 4, via: "line", mapping_id: 9 }], 1012: [] }, cards: [] }, ...[102, 103, 104, 105, 106].map(unassigned)]));
    await mount();
    await click("assign-para-101");
    expect(find("assign-panel-state")?.dataset.state).toBe("split");

    // 고른 묶음의 줄은 저절로 열려 있다(사용자 요청 2026-12-05 P3 - 전에는 점으로 열었다, 지금 점을 누르면 닫힌다)
    await click("assign-line-1011");
    expect(find("assign-panel-state")?.dataset.state).toBe("split"); // 첫 누르기는 묶음 그대로(사용자 요청 2026-12-07)
    await click("assign-line-1011");
    expect(find("assign-panel-state")?.dataset.state).toBe("assigned");
    expect(find("assign-panel-state")?.textContent).toBe("→ 1 section");
    await click("assign-line-1012");
    expect(find("assign-panel-state")?.dataset.state).toBe("unassigned"); // 줄을 고른 동안 같은 묶음의 다른 줄은 한 번에 옮겨 간다(사용자 요청 2026-12-08)
    await click("assign-line-1012");
    expect(find("assign-panel-state")?.dataset.state).toBe("unassigned"); // 골라 둔 줄을 다시 눌러도 그 줄 그대로
  });

  it("moving to another paragraph lets go of the tree pick, unless the Preview shows only the To-be (사용자 요청 2026-12-07)", async () => {
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");
    expect(find("assign-para-2")?.dataset.picked).toBe("");

    await press("KeyJ", "j");
    expect(find("assign-para-2")?.dataset.picked).toBeUndefined();

    await click("assign-para-2");
    await press("KeyO", "o");
    await press("KeyO", "O", { shiftKey: true });
    await press("KeyO", "O", { shiftKey: true });
    expect(find("assign-preview")?.dataset.mode).toBe("tobe");
    await press("KeyJ", "j");
    expect(find("assign-para-2")?.dataset.picked).toBe("");
  });

  it("Esc clears the find text even when the focus is out of the find bar", async () => {
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(find("assign-para-101")).toBeNull();

    await press("Escape", "Escape");
    await flush();

    expect(input.value).toBe("");
    expect(find("assign-para-101")).not.toBeNull();
  });

  it("F after Shift+/ turned the scope and Esc emptied the bar seeds the To-be section picked last, not the picked As-is line", async () => {
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;
    const scope = () => host.querySelector('.asg-scope [aria-pressed="true"]')?.getAttribute("data-testid");
    await click("assign-para-101");
    await click("assign-line-1011", { detail: 1 });
    await click("assign-line-1011", { detail: 2 });
    await press("KeyF", "f");
    await flush();
    expect(input.value).toBe("Second line.");
    // 찾는 글이 있으면 칸 밖의 Shift+/ 는 찾을 곳을 돌린다 - As-is · To-be · 다시 Both(스모크처럼 To-be 찾기가 켜졌다 Both로 돌아온 보기)
    const list = find("assign-asis-list") as HTMLElement;
    for (const expected of ["assign-search-scope-asis", "assign-search-scope-tobe"]) {
      await press("Slash", "?", { shiftKey: true }, list);
      expect(scope()).toBe(expected);
    }
    await press("Slash", "?", { shiftKey: true }, list);
    expect(scope()).toBe("assign-search-scope-both");
    await press("Escape", "Escape", {}, input);
    await flush();
    expect(input.value).toBe("");

    await click("assign-para-2", { detail: 1 });
    expect(find("assign-para-2")?.dataset.picked).toBe("");
    await press("KeyF", "f");
    await flush();

    expect(input.value).toBe("Record");
  });

  it("a press on the picked paragraph folds its lines and the next one opens them again", async () => {
    await mount();
    await click("assign-para-101", { detail: 1 });
    expect(find("assign-para-101-lines")).not.toBeNull();

    await click("assign-para-101", { detail: 1 });
    await flush();
    expect(find("assign-para-101-lines")).toBeNull();

    await click("assign-para-101", { detail: 1 });
    await flush();
    expect(find("assign-para-101-lines")).not.toBeNull();
  });

  it("a double-click picks a line that was not picked, and opens the As-is Preview only on a picked line", async () => {
    const doubleClick = async (testId: string) => {
      await click(testId, { detail: 1 });
      await click(testId, { detail: 2 });
      await act(async () => find(testId)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    };
    await mount();
    await click("assign-para-101");

    await doubleClick("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.selected).toBe("");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("false");

    await doubleClick("assign-line-1011");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-preview")?.dataset.mode).toBe("asis");
    expect(saveCalls()).toEqual([]);
  });

  it("with the Preview tab open a double-click goes back to Send - a line of either Tree only once it is picked", async () => {
    const doubleClick = async (testId: string) => {
      await click(testId, { detail: 1 });
      await click(testId, { detail: 2 });
      await act(async () => find(testId)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
      await flush();
    };
    const isSelected = (tab: string) => find(`assign-tab-${tab}`)?.getAttribute("aria-selected") === "true";
    await mount();

    for (const [paragraph, line] of [["assign-para-101", "assign-line-1011"], ["assign-para-4", "assign-line-41"]]) {
      await doubleClick(paragraph);
      expect(isSelected("preview")).toBe(true);
      await click(paragraph, { detail: 1 }); // 한 번 누르기는 Preview에 머문다
      await click(paragraph, { detail: 1 });
      expect(isSelected("preview")).toBe(true);

      await doubleClick(line); // 고르지 않은 줄 - 고르기만
      expect(find(line)?.dataset.selected).toBe("");
      expect(isSelected("preview")).toBe(true);
      await doubleClick(line); // 골라 둔 줄
      expect(isSelected("send")).toBe(true);
      expect(find(line)?.dataset.selected).toBe("");

      await press("KeyO", "o"); // 글쇠로 연 Preview(위아래)에서도 같다
      expect(isSelected("preview")).toBe(true);
      await doubleClick(paragraph);
      expect(isSelected("send")).toBe(true);
    }
    expect(saveCalls()).toEqual([]);
  });

  it("with several paragraphs picked the band replaces the head and suggestions, sent cards and Selected section rest", async () => {
    await mount();
    await click("assign-para-101");
    await press("KeyJ", "J", { shiftKey: true });
    expect(find("assign-multi-head")?.dataset.shape).toBe("many_none");
    expect(find("assign-panel-head")).toBeNull();
    expect(find("assign-multi-empty")).not.toBeNull();
    expect(host.querySelector('.asg-ish[data-tone="sent"]')).toBeNull();
    expect(find("assign-picked-node")).toBeNull();
    expect(host.querySelector(".tree-sel-badge")?.textContent).toBe("2 paragraphs");
  });

  it("the paragraph text box draws the first 20 lines of a long paragraph and counts the rest", async () => {
    const longLines = Array.from({ length: 25 }, (_, i) => makeLine(5000 + i, 101, { text: `Row ${i + 1}`, is_head: i === 0 }));
    const long: SideDocument = {
      ...ASIS[0],
      paragraphs: ASIS[0].paragraphs.map((paragraph) => (paragraph.id === 101 ? { ...paragraph, title: "Long table", head_line_id: 5000, counts: { lines: 25, hidden_lines: 0 } } : paragraph)),
      lines: [...longLines, ...ASIS[0].lines.filter((one) => one.paragraph_id !== 101)],
    };
    serveSides([long]);
    await mount();
    await click("assign-para-101");

    expect(find("assign-panel-text")?.querySelectorAll("p:not([data-testid])")).toHaveLength(20);
    expect(find("assign-panel-text-more")?.textContent).toBe("+ 5 more");
  });

  it("keys do nothing while typing, and Enter needs a section", async () => {
    await mount();
    await click("assign-para-101");
    const search = find("assign-tree-search") as HTMLInputElement;

    await press("KeyJ", "j", {}, search);
    await press("Delete", "Delete", {}, search);
    expect([cursor(), saveCalls().length]).toEqual([101, 0]);

    await press("Enter", "Enter"); // 고른 섹션도 추천도 없다
    expect(saveCalls()).toHaveLength(0);
    expect(listToasts()[0]?.text).toBe("Pick a section in the To-be Tree first.");

    await press("Slash", "/");
    expect(document.activeElement).toBe(find("assign-tree-search"));
  });

  it("one find bar filters both Trees: matches, toned parents and gap rows, Enter walks Exact hits As-is first, Esc clears (D14 · D15)", async () => {
    const typeSearch = async (text: string) => {
      const input = find("assign-tree-search") as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flush();
    };
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;

    await typeSearch("2");
    // As-is: 7.2만 맞고 앞 · 뒤는 틈 하나씩, To-be: Chapter 2 · 2.1이 맞고 Chapter 3은 틈
    expect(find("assign-para-102")).not.toBeNull();
    expect(find("assign-para-101")).toBeNull();
    expect(find("assign-asis-gap-101")?.dataset.count).toBe("1");
    expect(find("assign-asis-gap-103")?.dataset.count).toBe("4");
    expect(find("assign-tobe-gap-4")?.dataset.count).toBe("1");
    expect(find("assign-search-exact")?.dataset.count).toBe("3");
    // 판 머리의 수 - 좁은 창(1280 아래)은 짧은 꼴(CSS가 고른다). As-is 머리는 진행 막대 · 거름 자리라 수 글이 없다(사용자 결정 2026-12-11 Q1 - 진행 수 옆의 둘째 분수가 헷갈린다)
    expect([...host.querySelectorAll(".tree-meta-short")].map((meta) => meta.textContent)).toEqual(["2 / 3"]);
    expect(find("assign-para-102")?.querySelector('mark[data-kind="exact"]')?.textContent).toBe("2");
    // 찾는 동안 섹션 접힘은 듣지 않는다 - 접기 단추도 없다
    expect(find("assign-para-1")).not.toBeNull();
    expect(find("assign-para-1-fold")).toBeNull();

    await press("Enter", "Enter", {}, input);
    expect(cursor()).toBe(102);
    await press("Enter", "Enter", {}, input);
    expect(find("assign-para-1")?.dataset.picked).toBe("");
    await press("Enter", "Enter", { shiftKey: true }, input);
    expect(cursor()).toBe(102);

    // 틈을 한 번 누르면 안내만, 두 번 누르면 그 자리만 펼치고 다시 숨기는 줄이 남는다(사용자 요청 2026-12-30)
    const twice = (testId: string) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })));
    await click("assign-asis-gap-101", { detail: 1 });
    expect(find("tree-skip-hint")?.textContent).toBe("Double-click to show");
    expect(find("assign-para-101")).toBeNull();
    await twice("assign-asis-gap-101");
    expect(find("assign-para-101")?.dataset.tone).toBe("opened");
    expect(find("assign-asis-gap-103")).not.toBeNull();
    expect(find("tree-skip-hint")).toBeNull();
    expect(find("assign-asis-opened-101")?.textContent).toBe("⋯ 1 unhidden");
    await click("assign-asis-opened-101", { detail: 1 });
    expect(find("tree-skip-hint")?.textContent).toBe("Double-click to hide again");
    await twice("assign-asis-opened-101");
    expect(find("assign-para-101")).toBeNull();
    // 글쇠(Enter · Space)로 누르면 한 번에 - 누르기의 detail이 0이다
    await click("assign-asis-gap-101", { detail: 0 });
    expect(find("assign-para-101")?.dataset.tone).toBe("opened");

    // 범위 To-be - As-is는 거르지 않는다
    await click("assign-search-scope-tobe");
    expect(find("assign-para-101")?.dataset.tone).toBeUndefined();
    expect(find("assign-tobe-gap-4")).not.toBeNull();
    await click("assign-search-scope-both");

    // In order는 옅은 칠
    await typeSearch("synthetic 3");
    expect([find("assign-search-exact")?.dataset.count, find("assign-search-order")?.dataset.count]).toEqual(["0", "1"]);
    expect([...(find("assign-para-103")?.querySelectorAll("mark") ?? [])].map((mark) => [mark.textContent, mark.dataset.kind])).toEqual([["Synthetic", "order"], ["3", "order"]]);

    await press("Escape", "Escape", {}, input);
    expect(input.value).toBe("");
    expect(find("assign-asis-gap-101")).toBeNull();
    expect(find("assign-search-counts")).toBeNull();
    expect(find("assign-para-1-fold")).not.toBeNull();
    expect(document.activeElement).toBe(find("assign-asis-list"));
  });

  it("while finding, a Shift range takes only the lines on screen in both Trees, and Shift+J follows them", async () => {
    // 걸린 줄 사이의 줄은 접혀 있다 - 전에는 그 줄까지 골라져 함께 나갔다(2026-12-30)
    const build = (id: number, side: Side, paragraphId: number, at: number) =>
      withLines(makeDocument(id, side, `SYN-${id}`, [{ id: paragraphId, level: 1, label: "9.1", title: "Synthetic", lines: [at, at + 1, at + 2, at + 3, at + 4] }]), (line) => ({ text: line.id === at + 1 || line.id === at + 3 || line.id === at + 4 ? "Report the deviation." : "Synthetic text." }));
    serveSides([build(1, "asis", 101, 1010)], [build(50, "tobe", 2, 20)]);
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "deviation");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    const picked = (side: Side) => [...host.querySelectorAll<HTMLElement>(".asg-line[data-selected]")].map((line) => Number(line.dataset.lineId)).filter((id) => id > 1000 === (side === "asis"));

    for (const id of [1011, 21]) {
      await click(`assign-line-${id}`);
      await click(`assign-line-${id}`);
    }
    await press("KeyJ", "J", { shiftKey: true });
    expect(picked("tobe")).toEqual([21, 23]);
    await click("assign-line-24", { shiftKey: true });
    await click("assign-line-1013", { shiftKey: true });
    // 보내기 창의 수가 곧 고른 줄 수다 - 화면에 없는 줄은 [data-selected]로 볼 수 없다
    await press("Enter", "Enter");
    expect([picked("asis"), picked("tobe")]).toEqual([[1011, 1013], [21, 23, 24]]);
    expect(find("assign-pair")?.textContent).toContain("Send 2 As-is → 3 To-be");
  });

  it("a row that matched only in its lines carries an 'in text' tag instead of paint, and the paint grade follows the row's judgment", async () => {
    const typeSearch = async (text: string) => {
      const input = find("assign-tree-search") as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flush();
    };
    await mount();

    // As-is: 줄 글 "Second line."에서만 맞는다 - 머리에 칠이 없고 꼬리표
    await typeSearch("second");
    expect(find("assign-para-101")?.querySelector("mark")).toBeNull();
    expect(find("assign-para-101-intext")?.textContent).toBe("in text");
    // To-be: 첫 줄 "Record the weight."에서만 맞는다
    await typeSearch("weight");
    expect(find("assign-para-2")?.querySelector("mark")).toBeNull();
    expect(find("assign-para-2-intext")).not.toBeNull();

    // 머리에서 맞으면 꼬리표 없이 칠만
    await typeSearch("7.2");
    expect(find("assign-para-102")?.querySelector('mark[data-kind="exact"]')?.textContent).toBe("7.2");
    expect(find("assign-para-102-intext")).toBeNull();
  });

  it("Shift+J and Shift+click in a filtered view skip the toned parents, so a sent parent paragraph is never picked over", async () => {
    // 7.2 · 7.3은 보낸 위 묶음, 아래 7.2.1 · 7.3.1은 미배정 - Unassigned 거름에서 7.2 · 7.3은 조상 톤으로만 남는다
    serveSides(buildAsis([1, 1, 2, 1, 2, 1], ["7.1", "7.2", "7.2.1", "7.3", "7.3.1", "7.4"]));
    api.getBundleMappings.mockResolvedValue(mappings(5, PARA_IDS.map((id) => (id === 102 || id === 104 ? sentTo(id, { kind: "paragraph", paragraph_id: 2 }) : unassigned(id)))));
    await mount();
    await click("assign-filter-unassigned");
    expect([find("assign-para-102")?.dataset.tone, find("assign-para-104")?.dataset.tone]).toEqual(["ancestor", "ancestor"]);
    // 거름 보기는 묶음 접힘을 듣지 않는다 - 접기 단추가 없다(거름을 풀면 돌아온다)
    expect(find("assign-para-102-fold")).toBeNull();

    await click("assign-para-101");
    await press("KeyJ", "J", { shiftKey: true });
    await press("KeyJ", "J", { shiftKey: true });
    const selected = () => [...host.querySelectorAll<HTMLElement>("[data-selected]")].map((row) => row.dataset.testid);
    expect(selected()).toEqual(["assign-para-101", "assign-para-103", "assign-para-105"]);

    await click("assign-para-101");
    await click("assign-para-106", { shiftKey: true });
    expect(selected()).toEqual(["assign-para-101", "assign-para-103", "assign-para-105", "assign-para-106"]);
    await click("assign-filter-unassigned"); // 걸린 칩을 다시 누르면 All
    expect(find("assign-para-102-fold")).not.toBeNull();
  });

  it("a filter chip uses the same filtered view, and a find that hits only outside the filter says so with Clear filter", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    await mount();

    await click("assign-filter-unassigned");
    expect(find("assign-para-101")).toBeNull();
    expect(find("assign-asis-gap-101")?.dataset.count).toBe("1");

    // "7.1"은 보낸 문단 하나뿐 - 찾기에는 걸렸는데 Unassigned 거름 밖이다
    const input = find("assign-tree-search") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "7.1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(find("assign-asis-no-result")?.textContent).toContain("Matches outside this filter: 1.");
    expect(find("assign-asis-no-result-clear")).not.toBeNull();

    await click("assign-asis-no-result-clear-filter");
    expect(find("assign-asis-no-result")).toBeNull();
    expect(find("assign-filter-unassigned")?.getAttribute("aria-pressed")).toBe("false");
    expect(find("assign-para-101")).not.toBeNull();
    expect(input.value).toBe("7.1");
  });

  it("a filter with nothing in it says so instead of empty document rows, and Show all clears it", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, PARA_IDS.map((id) => sentTo(id, { kind: "paragraph", paragraph_id: 2 }))));
    await mount();

    await click("assign-filter-unassigned");
    expect(find("assign-asis-filter-empty")?.textContent).toContain("No paragraphs in “Unassigned”");
    expect(find("assign-asis-list")?.querySelector('[data-testid^="assign-doc-"]')).toBeNull();

    await click("assign-asis-filter-empty-clear-filter");
    expect(find("assign-asis-filter-empty")).toBeNull();
    expect(find("assign-para-101")).not.toBeNull();
  });

  it("waits for the reload after a refused undo, so a late read cannot cover the next save", async () => {
    // 되돌리기 거절(409 undo_conflict) 뒤의 다시 읽기를 줄이 기다린다 - 기다리지 않으면 뒤 저장의 응답 위에 그 앞의 /mappings가 덮인다
    await mount();
    api.undoMappings.mockRejectedValueOnce(ruleError(409, "undo_conflict"));
    const reread = defer<Mappings>();
    api.getBundleMappings.mockReturnValueOnce(reread.promise);
    await click("assign-para-101");

    await press("KeyZ", "z", { ctrlKey: true });
    await press("Delete", "Delete");
    await flush();

    expect(listToasts()[0]?.text).toBe("Someone changed this after you, so it cannot be undone.");
    expect(api.getBundleMappings).toHaveBeenCalledTimes(2);
    expect(saveCalls()).toHaveLength(0); // 다시 읽기가 끝날 때까지 다음 명령은 나가지 않는다
    expect(chip(101)).toEqual({ tone: "deleted", text: "Deleted", isPending: true });

    await act(async () => reread.resolve(mappings(8)));
    await flush();

    expect(saveCalls().map((call) => call.revision)).toEqual([8]);
    expect(chip(101)).toEqual({ tone: "deleted", text: "Deleted", isPending: false }); // 늦게 온 읽기에 덮이지 않는다
  });

  it("sends the revision the mapping view read, not the bundle cache's", async () => {
    // 묶음 제목 · 구성원을 고치면 캐시의 revision만 앞서간다 - 그 값을 실으면 낡은 매핑 화면이 409 없이 저장한다
    await mount();
    await act(async () => putBundle({ ...BUNDLE, revision: 8 }));
    await click("assign-para-101");

    await press("Delete", "Delete");
    await flush();

    expect(saveCalls()[0].revision).toBe(5);
    await press("KeyJ", "j");
    await press("Delete", "Delete");
    await flush();
    expect(saveCalls()[1].revision).toBe(6); // 쓴 뒤에는 응답의 revision
  });

  it("Enter after a mouse click on a panel button assigns instead of pressing that button again", async () => {
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");
    const button = find("assign-do-deleted") as HTMLButtonElement;
    button.focus(); // 마우스로 누르면 브라우저가 단추에 포커스를 둔다
    await act(async () => button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    await flush();
    expect(document.activeElement).not.toBe(button);

    await press("KeyJ", "j", {}, document.activeElement ?? document.body);
    await click("assign-para-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다
    await press("Enter", "Enter", {}, document.activeElement ?? document.body);
    await flush();

    expect(saveCalls().map((call) => [(call.ops[0] as { sources: { id: number }[] }).sources[0].id, (call.ops[0] as { targets: { kind: string }[] }).targets[0].kind])).toEqual([[101, "deleted"], [102, "paragraph"]]);
  });

  it("a held write key sends once, a held move key keeps moving", async () => {
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");

    await press("Enter", "Enter");
    await press("Enter", "Enter", { repeat: true });
    await press("Enter", "Enter", { repeat: true });
    await press("Delete", "Delete", { repeat: true });
    await flush();
    await waitAdvance();
    expect(saveCalls()).toHaveLength(1);
    expect(cursor()).toBe(102);

    await press("KeyJ", "j", { repeat: true });
    await press("KeyJ", "j", { repeat: true });
    expect(cursor()).toBe(104);
  });

  it("a click on a section then Enter sends to it, and the document menu sends the whole document", async () => {
    // 사용자 결정 2026-12-05 D30: 두 번 눌러 보내기는 없다 - 섹션을 누르고 Enter(또는 Assign)로 보낸다. Enter로 보냈으니 커서는 다음 미배정으로 간다
    await mount();
    await click("assign-para-103");
    await click("assign-para-4");
    await press("Enter", "Enter");
    await flush();
    await waitAdvance();

    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "paragraph", id: 103 }], targets: [{ kind: "paragraph", id: 4 }] });
    expect(cursor()).toBe(104);

    // 문서째: 그 문서의 묶음이 물려받는다 - 서버가 푼 값(via document)을 흐린 칩으로 그린다
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, coverage: NO_COVERAGE, marks_removed: 0, changed: true, rows_changed: [], rows_deleted: [],
      documents: [{ id: 1, targets: [{ kind: "paragraph", paragraph_id: 1, via: "document", mapping_id: 77 }] }],
      paragraphs: [104, 105].map((id) => ({ id, document_id: 1, state: "assigned", hidden: false, cards: [], line_targets: null, targets: [{ kind: "paragraph", paragraph_id: 1, via: "document", mapping_id: 77 }] })),
    }));
    await click("assign-para-1");
    await click("assign-doc-1-menu");
    await act(async () => document.querySelector<HTMLElement>('[data-testid="assign-menu-document-1-assign"]')?.click());
    await flush();

    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "document", id: 1 }], targets: [{ kind: "paragraph", id: 1 }] });
    const inherited = find("assign-para-104-chip");
    expect([inherited?.dataset.inherited, inherited?.textContent]).toEqual(["document", "Chapter 2from document"]);
    expect(find("assign-doc-1-chip")?.textContent).toContain("Chapter 2");
    expect(find("assign-para-103-chip")?.dataset.inherited).toBeUndefined(); // 따로 보낸 묶음은 자기 칩
  });

  it("a tree pick survives Shift+J: Enter sends every picked paragraph to the picked section, not the head's suggestion", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-para-2");
    await press("KeyJ", "J", { shiftKey: true });
    expect(cursor()).toBe(102);
    expect(find("assign-recommend-enter")).toBeNull(); // Enter는 고른 섹션으로 간다

    await press("Enter", "Enter");

    expect(saveCalls()[0].ops).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }, { kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" }]);
  });

  it("a picked line asks for suggestions of that line and Enter sends the line to the line's first one (사용자 결정 2026-12-14)", async () => {
    // 문단은 4를, 고른 줄 1011은 2를 첫 후보로 받는다 - 줄을 고르면 추천이 그 줄을 따른다
    api.getRecommendations.mockImplementation(async (_bundleId: number, body: { line_pick?: { paragraph_id: number; line_ids: number[] } }) =>
      body.line_pick === undefined
        ? suggest([4])
        : { items: [{ paragraph_id: body.line_pick.paragraph_id, line_ids: body.line_pick.line_ids, candidates: [{ paragraph_id: 2, basis: ["text" as const] }], deleted_hint: false, ai_pending: false, ai_model: "", ai_switched_from: "" }], axis_relaxed: false, ai: { state: "off" as const } },
    );
    await mount();
    await click("assign-para-101");
    await press("ArrowRight", "ArrowRight");
    await flush();
    expect(find("assign-recommend-1")?.textContent).toContain("Chapter 3");

    await click("assign-line-1011");
    await click("assign-line-1011");
    await flush();

    expect(api.getRecommendations.mock.calls.at(-1)?.[1]).toEqual({ paragraph_ids: [], tobe_doc_ids: [], line_pick: { paragraph_id: 101, line_ids: [1011] } });
    expect(find("assign-recommend-1")?.textContent).toContain("2.1");
    await press("Enter", "Enter");
    await flush();
    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "line", id: 1011 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" });
  });

  it("without a tree pick Enter and 2 twice send to the suggestions as recommended", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(api.getRecommendations.mock.calls[0][1]).toEqual({ paragraph_ids: PARA_IDS, tobe_doc_ids: [], focus_paragraph_id: 101 });
    expect(find("assign-recommend-enter")).not.toBeNull();

    await press("Enter", "Enter");
    await flush();
    await waitAdvance();
    // 숫자 글쇠는 첫 번째가 가리키기, 같은 것 두 번째가 보내기다(사용자 결정 2026-12-05 D20)
    await press("Digit2", "2");
    await press("Digit2", "2");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([
      { op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 4 }], origin: "recommended" },
      { op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" },
    ]);
  });

  it("an AI-tagged suggestion is sent as ai and the Deleted? chip sends Deleted as ai (N12-R8)", async () => {
    api.getRecommendations.mockResolvedValue({
      items: PARA_IDS.map((paragraph_id) => ({
        paragraph_id,
        candidates: [{ paragraph_id: 2, basis: ["ai" as const, "text" as const] }, { paragraph_id: 4, basis: ["text" as const] }],
        deleted_hint: paragraph_id === 102,
        ai_pending: false,
      })),
      axis_relaxed: false,
      ai: { state: "ready" },
    });
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find("assign-recommend-1-ai")).not.toBeNull();
    expect(find("assign-recommend-deleted")).toBeNull(); // 101에는 삭제 힌트가 없다

    await press("Digit1", "1"); // 가리키고(D20)
    await press("Digit1", "1"); // 보낸다
    await flush();
    await waitAdvance();
    expect(cursor()).toBe(102);
    await click("assign-recommend-deleted");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([
      { op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "ai" },
      { op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "deleted" }], origin: "ai" },
    ]);
  });

  it("a paragraph with a saved target asks for suggestions only on Get suggestions and keeps them while the cursor stays (2026-12-06)", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(api.getRecommendations.mock.calls.at(-1)?.[1].paragraph_ids).toEqual(PARA_IDS.slice(1)); // 보낸 묶음은 덩이에서도 빠진다
    expect([find("assign-recommend"), find("assign-recommend-1"), find("assign-recommend-ask") !== null]).toEqual([null, null, true]);
    await press("Digit1", "1"); // 받기 전에는 1이 아무것도 하지 않는다
    expect([document.querySelector('[data-testid^="assign-para-"][data-pointed]'), saveCalls()]).toEqual([null, []]);

    await click("assign-recommend-ask");
    await flush();

    expect(api.getRecommendations.mock.calls.at(-1)?.[1].paragraph_ids).toEqual(PARA_IDS);
    expect([find("assign-recommend-1")?.dataset.node, find("assign-recommend-ask")]).toEqual(["4", null]);
    await press("KeyJ", "j");
    await flush();
    await press("KeyK", "k");
    await flush();
    expect([cursor(), find("assign-recommend-1"), find("assign-recommend-ask") !== null]).toEqual([101, null, true]); // 다른 묶음에 갔다 오면 다시 단추
  });

  it("Get suggestions on a sent paragraph asks the AI too and shows the list only once the AI rank is in (2026-12-16)", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(waitForAi([4, 2], [101]));
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-para-101");
    await flush();
    expect(api.getRecommendations.mock.calls.at(-1)?.[1].asked_paragraph_id).toBeUndefined();

    await click("assign-recommend-ask");
    await flush();

    expect(api.getRecommendations.mock.calls.at(-1)?.[1]).toMatchObject({ paragraph_ids: PARA_IDS, asked_paragraph_id: 101 });
    expect([find("assign-recommend-ai-wait") !== null, find("assign-recommend-1")]).toEqual([true, null]); // AI가 보기 전 목록은 보이지 않는다

    api.getRecommendations.mockResolvedValue(rankedByAi());
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 0, done: 1 }));
    await act(async () => pokeAiJobs());
    await flush();

    expect([find("assign-recommend-ai-wait"), find("assign-recommend-1-ai") !== null]).toEqual([null, true]);
    await press("KeyJ", "j");
    await flush();
    expect(api.getRecommendations.mock.calls.at(-1)?.[1].asked_paragraph_id).toBeUndefined(); // 다른 문단에 가면 풀린다
  });

  it("coming back to a sent paragraph whose AI rank finished meanwhile shows the rank instead of waiting forever (2026-12-16)", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    let isRanked = false;
    api.getRecommendations.mockImplementation(async (_bundleId: number, body: { asked_paragraph_id?: number }) => (body.asked_paragraph_id === undefined || isRanked ? rankedByAi() : waitForAi([4, 2], [101])));
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-para-101");
    await flush();
    await click("assign-recommend-ask");
    await flush();
    expect(find("assign-recommend-ai-wait")).not.toBeNull();

    await press("KeyJ", "j"); // 다른 문단으로 간 사이 AI 순위가 끝난다
    await flush();
    isRanked = true;
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 0, done: 1 }));
    await act(async () => pokeAiJobs());
    await flush();
    await press("KeyK", "k");
    await flush();
    await click("assign-recommend-ask");
    await flush();

    expect([find("assign-recommend-ai-wait"), find("assign-recommend-1-ai") !== null]).toEqual([null, true]);
  });

  it("a line picked in a partly sent paragraph waits for its own AI rank too (2026-12-16)", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [{ ...unassigned(101), state: "partial" }, ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockImplementation(async (_bundleId: number, body: { line_pick?: { paragraph_id: number; line_ids: number[] } }) =>
      body.line_pick === undefined
        ? suggest([4, 2])
        : { items: [{ paragraph_id: body.line_pick.paragraph_id, line_ids: body.line_pick.line_ids, candidates: [{ paragraph_id: 2, basis: ["text" as const] }], deleted_hint: false, ai_pending: true, ai_model: "", ai_switched_from: "" }], axis_relaxed: false, ai: { state: "pending" as const } },
    );
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-recommend-ask");
    await flush();
    await click("assign-line-1011");
    await click("assign-line-1011");
    await flush();

    expect([find("assign-recommend-ai-wait") !== null, find("assign-recommend-1")]).toEqual([true, null]);
  });

  it("moving within the chunk does not reload the list but tells the server the paragraph the cursor stays on for the AI job (N12-R6)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      api.getRecommendations.mockResolvedValue({ ...suggest([4, 2]), ai: { state: "pending" } });
      await mount();
      await click("assign-para-101");
      await flush();
      expect(api.getRecommendations).toHaveBeenCalledTimes(1);

      await press("KeyJ", "j");
      await flush();
      await press("KeyJ", "j"); // 머물지 않고 지나간 102는 알리지 않는다 - 훑기에 요청 · 순위 올리기가 쌓이지 않게
      await flush();
      expect(api.getRecommendations).toHaveBeenCalledTimes(1);
      await act(async () => {
        vi.advanceTimersByTime(FOCUS_TELL_DELAY_MS);
      });
      await flush();

      expect(cursor()).toBe(103);
      expect(api.getRecommendations.mock.calls.map((call) => call[1])).toEqual([
        { paragraph_ids: PARA_IDS, tobe_doc_ids: [], focus_paragraph_id: 101 },
        { paragraph_ids: [103], tobe_doc_ids: [], focus_paragraph_id: 103 }, // 그 묶음 하나만 - 덩이는 다시 묻지 않는다
      ]);
      expect(find("assign-recommend")?.dataset.loading).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("while suggestions reload after a save the list is dimmed and only a tree pick is sent", async () => {
    api.getRecommendations.mockResolvedValueOnce(suggest([4]));
    const reload = defer<Recommendations>();
    api.getRecommendations.mockReturnValueOnce(reload.promise);
    await mount();
    await click("assign-para-101");
    await flush();
    await press("Digit1", "1"); // 가리키고(D20)
    await press("Digit1", "1"); // 보내면 revision이 바뀌어 추천을 다시 묻는다
    await flush();
    await waitAdvance();
    expect(cursor()).toBe(102);
    expect(api.getRecommendations).toHaveBeenCalledTimes(2);
    expect(find("assign-recommend")?.dataset.loading).toBe("");
    expect(find("assign-recommend-1")?.hasAttribute("disabled")).toBe(true);

    await press("Digit1", "1");
    await press("Digit1", "1");
    await press("ArrowDown", "ArrowDown");
    await press("Enter", "Enter");
    expect(saveCalls()).toHaveLength(1); // 낡은 후보로는 가리키지도 보내지도 않는다

    await click("assign-para-2");
    await press("Enter", "Enter");
    expect(saveCalls()[1].ops[0]).toEqual({ op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" });

    await act(async () => reload.resolve(suggest([4])));
    await flush();
    expect(find("assign-recommend")?.dataset.loading).toBeUndefined();
  });

  it("AI rank asks with the model picked earlier in this tab from the first request, and the SUGGESTED head shows the chip", async () => {
    let answerModels: (value: unknown) => void = () => {};
    aiApi.getUserAiModels.mockReturnValue(new Promise((resolve) => (answerModels = resolve))); // 목록이 문단 자료보다 늦게 온다
    const models = {
      enabled: true,
      models: [
        { selector: "main::glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" },
        { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: null, dot: "ok" },
      ],
      features: { section_rank: "main::glm", change_summary: "main::glm" },
    };
    sessionStorage.setItem("sopa.aiModel.section_rank", "alt::qwen");
    api.getRecommendations.mockResolvedValue(rankedByAi());
    await mount();
    await click("assign-para-101");
    await flush();
    await act(async () => answerModels(models));
    await flush();

    expect(api.getRecommendations.mock.calls.length).toBeGreaterThan(0);
    for (const call of api.getRecommendations.mock.calls) expect(call[1]).toMatchObject({ model: "alt::qwen" }); // 목록을 받기 전에 묻지 않는다 - 첫 요청부터 고른 모델
    expect(find("assign-recommend-ai-model")?.textContent).toContain("alt / qwen");
  });

  it("the chip shows the admin's display name while the request still carries the selector", async () => {
    aiApi.getUserAiModels.mockResolvedValue({
      enabled: true,
      models: [
        { selector: "main::glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" },
        { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: "Quick", dot: "ok" },
      ],
      features: { section_rank: "main::glm", change_summary: "main::glm" },
    });
    sessionStorage.setItem("sopa.aiModel.section_rank", "alt::qwen");
    api.getRecommendations.mockResolvedValue(rankedByAi());
    await mount();
    await click("assign-para-101");
    await flush();

    expect(find("assign-recommend-ai-model")?.textContent).toBe("Quick");
    for (const call of api.getRecommendations.mock.calls) expect(call[1]).toMatchObject({ model: "alt::qwen" });
  });

  it("while a remembered model waits for the model list the suggestions show as loading, not as empty", async () => {
    aiApi.getUserAiModels.mockReturnValue(new Promise(() => {})); // 목록이 오지 않는다
    sessionStorage.setItem("sopa.aiModel.section_rank", "alt::qwen");
    await mount();
    await click("assign-para-101");
    await flush();

    expect(find("assign-recommend-empty")).toBeNull();
    expect(find("assign-recommend-waiting")).not.toBeNull();
    const asked = () => listToasts().filter((toast) => toast.text === "Pick a section in the To-be Tree first.").length;
    const before = asked();
    await press("Enter", "Enter");
    expect(asked()).toBe(before); // 받는 중이라 말없이 둔다
  });

  it("with no remembered model the suggestions do not wait for the model list", async () => {
    aiApi.getUserAiModels.mockReturnValue(new Promise(() => {}));
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();

    expect(api.getRecommendations).toHaveBeenCalled();
    expect(find("assign-recommend-1")).not.toBeNull();
  });

  it("while the AI ranks the picked paragraph the dots wait in place of the list and 1 · Enter · Ctrl+Enter · the buttons send nothing while nothing is picked in the tree, then the AI list comes (P4)", async () => {
    api.getRecommendations.mockResolvedValueOnce(waitForAi([4, 2], [101])).mockResolvedValue(rankedByAi());
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-para-101");
    await flush();

    expect(find("assign-recommend-ai-wait")).not.toBeNull();
    expect(find("assign-recommend")).toBeNull(); // 글 추천 목록을 먼저 보이지 않는다
    expect(find("assign-recommend-ai-pending")).toBeNull(); // 칸 머리 표시와 겹치지 않는다
    expect(find("assign-do-assign")?.hasAttribute("disabled")).toBe(true);
    expect(find("assign-do-also")?.hasAttribute("disabled")).toBe(true);
    await press("Digit1", "1");
    await press("Enter", "Enter");
    await press("Enter", "Enter", { ctrlKey: true });
    expect(saveCalls()).toEqual([]);
    expect(host.querySelector('[data-testid^="assign-para-"][data-pointed]')).toBeNull();

    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 0, done: 1 }));
    await act(async () => pokeAiJobs());
    await flush();

    expect(find("assign-recommend-ai-wait")).toBeNull();
    expect(find("assign-recommend-1-ai")).not.toBeNull();
    await press("Digit1", "1");
    await press("Digit1", "1");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "ai" }]);
  });

  it("while the AI ranks, a section the person picked in the tree turns the buttons on and Enter · Ctrl+Enter send it as human, 1 still waits (사용자 요청 2026-12-06)", async () => {
    api.getRecommendations.mockResolvedValueOnce(waitForAi([4, 2], [101])).mockResolvedValue(rankedByAi());
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-para-101");
    await flush();
    await click("assign-para-2");

    expect(find("assign-recommend-ai-wait")).not.toBeNull();
    expect(find("assign-do-assign")?.hasAttribute("disabled")).toBe(false);
    expect(find("assign-do-also")?.hasAttribute("disabled")).toBe(false);
    await press("Digit1", "1");
    expect(saveCalls()).toEqual([]);
    expect(host.querySelector('[data-testid^="assign-para-"][data-pointed]')).toBeNull();
    await press("Enter", "Enter");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" }]);
  });

  it("waits only on the paragraph the server is ranking: another paragraph of the same chunk shows its Text list at once (P4)", async () => {
    api.getRecommendations.mockResolvedValue(waitForAi([4, 2], [101]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find("assign-recommend-ai-wait")).not.toBeNull();

    await press("KeyJ", "j");
    await flush();

    expect(find("assign-recommend-ai-wait")).toBeNull();
    expect(find("assign-recommend-1-text")).not.toBeNull();
    expect(find("assign-recommend-ai-pending")).toBeNull(); // 다른 문단만 기다리면 표시도 없다(사용자 보고 2026-12-16 - 다 온 목록이 아직 도는 것처럼 보였다)
  });

  it("keeps waiting past 20 seconds and shows the Text suggestions only when the person presses Show text matches now (2026-12-16)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      api.getRecommendations.mockResolvedValue(waitForAi([4, 2], [101]));
      await mount();
      await click("assign-para-101");
      await flush();
      expect([find("assign-recommend-ai-wait") !== null, find("assign-recommend-ai-skip")]).toEqual([true, null]);

      await act(async () => {
        vi.advanceTimersByTime(AI_RANK_WAIT_MS);
      });

      expect([find("assign-recommend-ai-wait") !== null, find("assign-recommend-1")]).toEqual([true, null]); // 저절로 글 추천으로 떨어지지 않는다
      await click("assign-recommend-ai-skip");
      expect(find("assign-recommend-ai-wait")).toBeNull();
      expect(find("assign-recommend-1-text")).not.toBeNull();
      expect(find("assign-recommend-ai-pending")).not.toBeNull(); // 이 문단의 AI는 아직 돈다
      await press("Digit1", "1");
      await press("Digit1", "1");
      expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 4 }], origin: "recommended" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the text-first button of a picked line comes after 20 seconds per line pick: another line pick waits again, and the old pick's press does not carry over", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // 고른 줄의 항목만 AI 순위를 기다린다 - 문단 그대로일 때는 곧바로 글 후보
      api.getRecommendations.mockImplementation(async (_bundleId: number, body: { line_pick?: { paragraph_id: number; line_ids: number[] } }) =>
        body.line_pick === undefined
          ? suggest([4, 2])
          : { items: [{ paragraph_id: body.line_pick.paragraph_id, line_ids: body.line_pick.line_ids, candidates: [{ paragraph_id: 2, basis: ["text" as const] }], deleted_hint: false, ai_pending: true, ai_model: "", ai_switched_from: "" }], axis_relaxed: false, ai: { state: "pending" as const } },
      );
      await mount();
      await click("assign-para-101");
      await flush();
      expect(find("assign-recommend-ai-wait")).toBeNull();
      await click("assign-line-1011");
      await click("assign-line-1011");
      await flush();
      expect(find("assign-recommend-ai-wait")).not.toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(AI_RANK_WAIT_MS);
      });
      await click("assign-recommend-ai-skip");
      expect(find("assign-recommend-ai-wait")).toBeNull(); // 눌러서 글 후보를 먼저 본다

      // 다른 줄을 고르면 그 줄의 기다림이 새로 시작한다 - 앞 줄에서 지나간 20초는 이어지지 않는다
      await click("assign-para-102");
      await click("assign-line-1021");
      await click("assign-line-1021");
      await flush();
      expect(api.getRecommendations.mock.calls.at(-1)?.[1]).toMatchObject({ line_pick: { paragraph_id: 102, line_ids: [1021] } });
      expect(find("assign-recommend-ai-wait")).not.toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(AI_RANK_WAIT_MS - 1);
      });
      expect([find("assign-recommend-ai-wait") !== null, find("assign-recommend-ai-skip")]).toEqual([true, null]);
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(find("assign-recommend-ai-skip")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("1 points at the first suggestion and the same key again sends it; another number moves the pointer and the tree follows (D20)", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find("assign-recommend-1")?.dataset.pointed).toBe(""); // 처음엔 1을 가리킨다 - Enter가 갈 곳
    expect(find("assign-recommend-1")?.dataset.armed).toBeUndefined();
    expect(find("assign-para-4")?.dataset.pointed).toBe(""); // 처음 모양도 나무가 따라 칠한다
    expect(find("assign-picture-mark-4")?.dataset.also).toBeUndefined(); // 카드 아래 그림도 1을 그린다
    expect(find("assign-picture-mark-101")).not.toBeNull();

    await press("Digit2", "2");
    expect(saveCalls()).toHaveLength(0);
    expect(cursor()).toBe(101);
    expect(find("assign-recommend-2")?.dataset.armed).toBe("");
    expect(find("assign-recommend-1")?.dataset.pointed).toBeUndefined();
    expect(find("assign-para-2")?.dataset.pointed).toBe(""); // To-be Tree 마디가 가리킨 섹션을 따라간다(고른 섹션과 다른 칠)
    expect(find("assign-para-2")?.dataset.picked).toBeUndefined();
    expect([find("assign-picture-mark-2") !== null, find("assign-picture-mark-2")?.dataset.also]).toEqual([true, undefined]); // 그림은 하나 - 가리킨 추천으로 바뀐다

    await press("Digit1", "1"); // 다른 번호 - 가리킴만 옮긴다
    expect(saveCalls()).toHaveLength(0);
    expect(find("assign-para-4")?.dataset.pointed).toBe("");
    expect(find("assign-para-2")?.dataset.pointed).toBeUndefined();

    await press("Digit1", "1");
    await waitAdvance();
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 4 }], origin: "recommended" }]);
    expect(cursor()).toBe(102);
  });

  it("↑ · ↓ point, Enter sends the pointed suggestion, and a card is pointed by clicks and sent by a double click (2026-12-16)", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2, 1]));
    await mount();
    await click("assign-para-101");
    await flush();

    await press("ArrowDown", "ArrowDown");
    await press("ArrowDown", "ArrowDown");
    await press("ArrowUp", "ArrowUp");
    expect(find("assign-recommend-2")?.dataset.armed).toBe("");
    expect(find("assign-recommend-2")?.querySelector('[data-testid="assign-recommend-enter"]')).not.toBeNull();
    expect(saveCalls()).toHaveLength(0);

    await press("Enter", "Enter");
    await waitAdvance();
    expect(saveCalls()[0].ops[0]).toEqual({ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" });
    expect(cursor()).toBe(102);
    await flush();

    await click("assign-recommend-3");
    expect(saveCalls()).toHaveLength(1);
    expect(find("assign-recommend-3")?.dataset.armed).toBe("");
    await click("assign-recommend-3"); // 가리킨 카드를 또 눌러도 보내지 않는다
    expect(saveCalls()).toHaveLength(1);
    expect(cursor()).toBe(102);
    await doubleClick("assign-recommend-3");
    await waitAdvance();
    expect(saveCalls()).toHaveLength(2);
    expect(saveCalls()[1].ops[0]).toEqual({ op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 1 }], origin: "recommended" });
    expect(cursor()).toBe(103);
  });

  it("sending releases the pointer: after Assign or Also the next first press points again", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();

    await press("Digit2", "2");
    await click("assign-do-assign"); // 단추로 보내면 그 묶음에 머문다
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" }]);
    expect(cursor()).toBe(101);
    await flush();
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();

    await press("Digit2", "2"); // 다시 가리키기만
    expect(saveCalls()).toHaveLength(1);
    await press("Enter", "Enter", { ctrlKey: true }); // Also도 가리킨 카드로
    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "add", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 2 }], origin: "recommended" });
    await press("Digit1", "1"); // Also 뒤 숫자 한 번은 가리키기 - set으로 바꿔 보내지 않는다
    expect(saveCalls()).toHaveLength(2);
  });

  it("a pointer belongs to its pick: moving away and back drops it, and a click in the To-be Tree takes over", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();

    await press("Digit2", "2");
    await press("KeyJ", "j");
    await press("KeyK", "k");
    expect(cursor()).toBe(101);
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();
    await press("Digit2", "2");
    expect(saveCalls()).toHaveLength(0);

    await click("assign-para-4");
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();
    await press("Enter", "Enter");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 4 }], origin: "human" }]);
  });

  it("pointing opens a closed To-be document and a folded Chapter so the pointed section shows, and leaves the Selected section alone", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-1-fold");
    expect(find("assign-para-2")).toBeNull();
    await click("assign-para-101");
    await flush();

    await press("Digit2", "2");
    expect(find("assign-para-2")?.dataset.pointed).toBe("");
    expect(find("assign-picked-node")?.dataset.empty).toBe(""); // 가리킴은 고른 섹션이 아니다

    await click("assign-doc-50-fold");
    expect(find("assign-para-4")).toBeNull();
    await press("Digit1", "1");
    expect(find("assign-para-4")?.dataset.pointed).toBe("");
    expect(saveCalls()).toHaveLength(0);
  });

  it("pointing a suggestion opens that section's lines and moves the To-be focus to it, by key and by card (사용자 요청 2026-12-06)", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find("assign-para-2-lines")).toBeNull();

    await press("Digit2", "2");
    expect(find("assign-para-2")?.dataset.pointed).toBe("");
    expect(find("assign-para-2-lines")).not.toBeNull();

    await click("assign-recommend-1");
    expect(find("assign-para-4")?.dataset.pointed).toBe("");
    expect(find("assign-para-4-lines")).not.toBeNull();
    expect(find("assign-para-2-lines")).toBeNull(); // 저절로 연 줄은 하나 - 앞의 것은 닫힌다
    expect(find("assign-picked-node")?.dataset.empty).toBe(""); // 고름은 그대로
    expect(saveCalls()).toHaveLength(0);
  });

  it("on the Preview tab the first 1 only points, so a suggestion out of sight is not sent at once", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-para-101");
    await flush();
    await press("KeyO", "o");

    await press("Digit1", "1");
    expect(saveCalls()).toHaveLength(0);
    await press("Digit1", "1");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 4 }], origin: "recommended" }]);
  });
});

describe("assign board - unchanged (N10)", () => {
  const TARGET = { kind: "paragraph" as const, paragraph_id: 2 };
  const serveCard = (over: Partial<RowCard>, revision = 5) =>
    api.getBundleMappings.mockResolvedValue({ ...mappings(revision, [{ ...sentTo(101, TARGET), cards: [cardOf(101, TARGET, over)] }, ...PARA_IDS.slice(1).map(unassigned)]), rows: [row(101, 2)] });
  const answerCard = (over: Partial<RowCard>, changed = true) =>
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, coverage: NO_COVERAGE, marks_removed: 0, changed, rows_deleted: [], documents: [], unchanged: {}, rows_changed: [row(101, 2)],
      paragraphs: [{ ...sentTo(101, TARGET), cards: [cardOf(101, TARGET, over)] }],
    }));

  it("shows the sent card for reading, opens the comparison in the writing window with C, and flips on Save", async () => {
    serveCard({ state: "same", matched: 2 });
    api.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [{ card_id: 202, state: "same", override: null, summary: [], elsewhere: 0, counts: { changed: 0, added: 0, removed: 0, same: 2 }, lines: [{ kind: "same", segments: [{ text: "Synthetic step.", kind: "same" }], short: [] }, { kind: "same", segments: [{ text: "Second line.", kind: "same" }], short: [] }] }] });
    await mount();
    await click("assign-para-101");

    expect(find("assign-target-202-unchanged")?.dataset.state).toBe("same");
    expect(find("assign-target-202-unchanged")?.textContent).toBe("Same text");
    expect(find("assign-progress-changed")?.textContent).toBe("Changed rows0");
    expect(find("assign-target-202-summary-empty")).not.toBeNull(); // 글이 같은 행도 쓸 수 있다(사용자 결정 2026-12-29) - 남은 일로는 세지 않는다
    expect(find("assign-progress-noSummary")?.textContent).toBe("No Change summary0");
    expect(find("assign-target-202-justification-empty")).not.toBeNull();

    expect(find("assign-target-202-compare")).toBeNull(); // 쓰는 사람에게는 쓰기 창이 곧 비교다(사용자 결정 2026-12-30)
    await press("KeyC", "c");
    await flush();
    expect(api.getMappingCompare).toHaveBeenCalledWith(BUNDLE_ID, 202, expect.anything());
    expect(document.querySelectorAll('[data-testid^="assign-compare-202-row-"]').length).toBe(0); // 바뀐 것만
    await click("assign-compare-202-all");
    expect(document.querySelectorAll('[data-testid^="assign-compare-202-row-"]').length).toBe(2);

    // 글이 같으면 넣을 비교가 없다. 뒤집기는 Save와 함께 - 서버가 사람이 고친 바뀜으로 돌려준다
    expect((find("assign-compare-enter") as HTMLButtonElement).disabled).toBe(true);
    answerCard({ state: "changed", override: "changed" });
    await click("assign-compare-mark-changed");
    expect(saveCalls()).toEqual([]);
    await click("assign-edit-save");
    await flush();

    expect(saveCalls()[0].ops).toEqual([{ op: "edit_row", mapping_id: 202, unchanged_override: "changed" }]);
    expect(find("assign-edit-texts")).toBeNull();
    expect(find("assign-target-202-unchanged")?.dataset.state).toBe("changed");
    expect(find("assign-target-202-unchanged-human")).not.toBeNull();
    expect(find("assign-progress-noSummary")?.textContent).toBe("No Change summary1");
    expect(find("assign-progress-noJustification")?.textContent).toBe("No Justification1");
    expect(find("assign-target-202-summary-empty")).not.toBeNull();
  });

  it("a place sent to later shows as not written, and Save fills only it without asking on Esc or saying a text was replaced", async () => {
    const text = (value: string) => ({ text: value, segments: null, source: "manual" as const, style: "" as const, lang: "en" as const, stale: false, by: "qa.member", at: null });
    const wrote = cardOf(101, TARGET, { state: "changed", justification: "New form.", change_summary: text("Moved.") });
    const cards = [wrote, { ...cardOf(101, { kind: "paragraph", paragraph_id: 4 }, { state: "changed" }), id: 203, row_id: wrote.row_id, mapping_ids: [203] }];
    api.getBundleMappings.mockResolvedValue({ ...mappings(5, [{ ...sentTo(101, TARGET), cards }, ...PARA_IDS.slice(1).map(unassigned)]), rows: [row(101, 2), { ...row(101, 4), id: 203 }] });
    await mount();
    await click("assign-para-101");
    expect(find("assign-target-202-change_summary-blank")?.textContent).toContain("Not written yet");
    expect(find("assign-target-202-justification-blank")?.querySelector(".sv-todo")).not.toBeNull();

    await press("KeyE", "e");
    await flush();
    await press("Escape", "Escape");
    await flush();
    expect(find("assign-edit-texts")).toBeNull(); // 쓰던 글이 없으니 묻지 않는다
    await press("KeyE", "e");
    await flush();
    const before = listToasts().length;
    await click("assign-edit-save");
    await flush();

    expect(saveCalls().map((call) => call.ops)).toEqual([[
      { op: "edit_row", mapping_id: 203, only_blank: true, change_summary: { source: "manual", text: "Moved." } },
      { op: "edit_row", mapping_id: 203, only_blank: true, justification_extra: "New form." },
    ]]);
    expect(listToasts().slice(before).some((toast) => toast.text.startsWith("Replaced"))).toBe(false);
  });

  it("offers Undo on a bottom sheet save only when it changed something - else it would take back the write before it", async () => {
    serveCard({ state: "changed" });
    const row = { cells: ["7", "", ""], meta: { paragraph_id: 101, mapping_id: 202, card_id: 202, edit_cols: [1, 2], missing_cols: [1, 2], shared_cols: [] } };
    exportApi.getExportPreview.mockResolvedValue({
      revision: 5, row_layout: "one", fillable: { rows: 0, change_summary: 0, justification: 0 }, missing: { change_summary: 1, justification: 1, locked_rows: 0 }, steps: { total: 0, changes: [0, 0, 0, 0] }, file_name: "a.xlsx", remaining: 0, unresolved: [],
      sheets: [{ name: "Restructuring", headers: ["Step No.", "Change summary", "Justification"], column_keys: ["step_no", "change", "justification"], rows: [row], total: 1, widths: [], bands: [] }],
    });
    await mount();
    await click("assign-para-101");
    await press("Space", " ");
    await flush();
    const save = async (column: number, changed: boolean) => {
      for (const toast of listToasts()) dismissToast(toast.id);
      answerCard({ state: "changed" }, changed);
      await click(`assign-sheet-result-row-0-edit-${column}`);
      const input = find("sheet-cell-input") as HTMLTextAreaElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "Reworded.");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await press("Enter", "Enter", {}, input);
      await flush();
      return listToasts().filter((toast) => toast.text === "Saved" && !toast.leaving).map((toast) => toast.action?.label);
    };

    expect(await save(1, true)).toEqual(["Undo"]);
    expect(await save(2, false)).toEqual([undefined]);
  });

  it("I opens the Change summary list, a number enters that text with one save, and the send keys rest while it is open", async () => {
    serveCard({ state: "changed" });
    api.getPickLists.mockResolvedValue({ justification: [], change_summary: [{ id: 1, text: "Wording is changed.", lang: "en", use_count: 3 }, { id: 2, text: "'__' is added.", lang: "en", use_count: 1 }] });
    await mount();
    await click("assign-para-101");
    await press("KeyI", "i");
    await flush();
    expect(find("assign-fly-pick")).not.toBeNull();
    expect(find("assign-fly-item-1")?.textContent).toContain("Wording is changed.");

    await press("KeyD", "d"); // Deleted로 보내지 않는다
    expect(saveCalls()).toEqual([]);

    const summary = { text: "Wording is changed.", segments: null, source: "picklist" as const, style: "" as const, lang: "en" as const, stale: false, by: "qa.member", at: null };
    answerCard({ state: "changed", change_summary: summary });
    await press("Digit1", "1");
    await flush();
    expect(saveCalls()[0].ops).toEqual([{ op: "edit_row", mapping_id: 202, change_summary: { source: "picklist", text: "Wording is changed.", lang: "en" } }]);
    expect(find("assign-fly-pick")).toBeNull();
    expect(find("assign-target-202-summary-text")?.textContent).toBe("Wording is changed.");
    expect(cursor()).toBe(101);

    // 빈칸이 든 글은 바로 넣지 않고 창을 연다 - Save까지 아무것도 저장하지 않는다
    await press("KeyI", "i");
    await press("Digit2", "2");
    await flush();
    const area = find("assign-edit-change_summary") as HTMLTextAreaElement;
    expect(area.value).toBe("'__' is added.");
    expect(saveCalls()).toHaveLength(1);
    await click("assign-edit-cancel");
    expect(find("assign-edit-texts")).toBeNull();
    expect(saveCalls()).toHaveLength(1);
  });

  it("Shift+C asks the AI for that card, and its text is entered as AI text", async () => {
    serveCard({ state: "changed" });
    const suggestion = { texts: { brief: { en: "A step is added.", ko: "단계가 더해짐." } }, kinds: ["added"], justification: {}, numbers: { brief: { en: ["12"] } }, examples: [], entered: [], created_at: "2026-12-11T09:00:00+09:00" };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done); // 청한 뒤의 읽기는 서버가 만든 제안을 준다
      return done;
    });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();

    expect(api.requestSummary).toHaveBeenCalledWith(BUNDLE_ID, 202, { force: false }); // 지정 모델 그대로면 model을 싣지 않는다
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("A step is added.");
    expect(find("assign-edit-ai-item-1-numbers")?.textContent).toContain("12");
    await click("assign-edit-ai-lang-ko");
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("단계가 더해짐.");
    await click("assign-edit-ai-item-1");
    expect((find("assign-edit-change_summary") as HTMLTextAreaElement).value).toBe("단계가 더해짐.");
    expect(saveCalls()).toEqual([]); // 창의 Save까지 저장하지 않는다
    await click("assign-edit-save");
    await flush();
    expect(saveCalls()[0].ops).toEqual([{ op: "edit_row", mapping_id: 202, change_summary: { source: "ai", text: "단계가 더해짐.", style: "brief", lang: "ko" } }]);
  });

  it("an unchanged row asks first - N/A goes into the empty boxes, or the AI is asked anyway", async () => {
    serveCard({ state: "same", matched: 2 });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true }); // 글쇠로 열어도 바로 청하지 않는다
    await flush();
    expect(find("assign-ai-gate")).not.toBeNull();
    expect(api.requestSummary).not.toHaveBeenCalled();
    await click("assign-ai-gate-na");
    expect((find("assign-edit-change_summary") as HTMLTextAreaElement).value).toBe("N/A");
    expect((find("assign-edit-justification") as HTMLTextAreaElement).value).toBe("N/A");
    expect(find("assign-ai-gate")).toBeNull();

    const waiting = { state: "running", ahead: null, error: "", suggestion: null };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(waiting);
      return waiting;
    });
    await click("assign-edit-change_summary-ai");
    expect((find("assign-ai-gate-na") as HTMLButtonElement).disabled).toBe(true); // 빈 칸이 없다
    await click("assign-ai-gate-ask");
    await flush();
    expect(api.requestSummary).toHaveBeenCalledWith(BUNDLE_ID, 202, { force: false });
    // 쓰는 동안 두 단추 모두 고리가 돌고 누르지 못한다
    for (const field of ["change_summary", "justification"]) {
      expect(find(`assign-edit-${field}-ai`)?.getAttribute("aria-busy")).toBe("true");
      await click(`assign-edit-${field}-ai`);
    }
    expect(find("assign-edit-ai-waiting")).not.toBeNull();
    expect(api.requestSummary).toHaveBeenCalledTimes(1);
  });

  it("flipping to changed shows in the window at once, and the AI is asked without the question", async () => {
    serveCard({ state: "same", matched: 2 });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "c");
    await flush();
    expect(find("assign-compare-mark-unchanged")?.getAttribute("aria-pressed")).toBe("true");
    await click("assign-compare-mark-changed");
    expect(find("assign-compare-mark-changed")?.getAttribute("aria-pressed")).toBe("true");
    expect(find("assign-compare-mark-unsaved")).not.toBeNull();
    await click("assign-edit-change_summary-ai");
    await flush();
    expect(find("assign-ai-gate")).toBeNull();
    expect(api.requestSummary).toHaveBeenCalledTimes(1);
    await click("assign-compare-mark-unchanged");
    expect(find("assign-compare-mark-unsaved")).toBeNull();
  });

  it("texts for a mapping of different content stay folded behind the warning, and the To-be can be picked again", async () => {
    serveCard({ state: "changed" });
    const match = { verdict: "unrelated", asis: { en: "Approving the batch record" }, tobe: { en: "Approving the training plan" } };
    const suggestion = { texts: { brief: { en: "A step is added." } }, kinds: [], justification: { en: { text: "New requirement.", origin: "written", numbers: [] } }, numbers: {}, examples: [], entered: [], created_at: "2026-12-30T09:00:00+09:00", model: "", switched_from: "", match };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done);
      return done;
    });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();
    await click("assign-edit-ai-lang-en"); // 앞 시험이 고른 언어가 남아 있다
    expect(find("assign-edit-ai")?.dataset.match).toBe("unrelated");
    expect(find("assign-edit-ai-unrelated")?.textContent).toContain("Approving the training plan");
    expect(find("assign-edit-ai-item-1")).toBeNull();
    expect(find("assign-edit-ai-also")).toBeNull();
    await click("assign-edit-ai-show");
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("A step is added.");
    expect(find("assign-edit-ai-also-item-1")?.textContent).toContain("New requirement.");
    await click("assign-edit-ai-repick");
    expect(find("assign-edit-texts")).toBeNull();
    expect(cursor()).toBe(101);
  });

  it("one ask fills both boxes with AI texts, and what is already written goes along", async () => {
    serveCard({ state: "changed" });
    const suggestion = { texts: { brief: { en: "A step is added." } }, kinds: [], justification: { en: { text: "New requirement.", origin: "written", numbers: [] } }, numbers: {}, examples: [], entered: [], created_at: "", model: "main::glm", switched_from: "" };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done);
      return done;
    });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();
    await click("assign-edit-ai-lang-en"); // 앞 시험이 고른 언어가 남아 있다

    // 누른 칸이 이끌고, 빈 다른 칸에도 함께 - 모델 · 언어 · 다시 쓰기는 한 번만
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("A step is added.");
    expect(find("assign-edit-ai-also-item-1")?.textContent).toContain("New requirement.");
    expect(document.querySelectorAll('[data-testid="assign-edit-ai-again"]')).toHaveLength(1);

    // 하나를 고르면 그 칸만 닫히고 남은 칸이 이끈다
    await click("assign-edit-ai-item-1");
    expect(find("assign-edit-ai-also")).toBeNull();
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("New requirement.");
    expect(find("assign-edit-ai-unused")).toBeNull(); // 이 제안에서 고른 글은 새로 쓴 글이 아니다

    // 사람이 고치면 받은 글이 참고하지 못한 글이다 - 다시 쓰기가 실어 보낸다
    const area = find("assign-edit-change_summary") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "A weekly step is added.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(find("assign-edit-ai-unused")).not.toBeNull();
    await click("assign-edit-ai-again");
    await flush();
    expect(api.requestSummary).toHaveBeenLastCalledWith(BUNDLE_ID, 202, { force: true, entered: { change_summary: "A weekly step is added." } });
  });

  it("a box that already has text does not open AI texts by itself, only when pressed - without asking again", async () => {
    serveCard({ state: "changed", justification: "Audit finding." });
    const suggestion = { texts: { brief: { en: "A step is added." } }, kinds: [], justification: { en: { text: "New requirement.", origin: "written", numbers: [] } }, numbers: {}, examples: [], entered: ["justification"], created_at: "", model: "main::glm", switched_from: "" };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done);
      return done;
    });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();

    expect(api.requestSummary).toHaveBeenCalledWith(BUNDLE_ID, 202, { force: false, entered: { justification: "Audit finding." } });
    expect(find("assign-edit-ai-also")).toBeNull();
    expect(find("assign-edit-ai-used")?.textContent).toContain("Justification");
    await click("assign-edit-ai-lang-en");
    await click("assign-edit-justification-ai");
    expect(find("assign-edit-ai-item-1")?.textContent).toContain("New requirement.");
    expect(find("assign-edit-ai-also-item-1")?.textContent).toContain("A step is added.");
    expect(api.requestSummary).toHaveBeenCalledTimes(1);
  });

  it("Shift+C asks with the model picked earlier in this tab, and the chip lets a person switch before asking again", async () => {
    aiApi.getUserAiModels.mockResolvedValue({
      enabled: true,
      models: [
        { selector: "main::glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" },
        { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: null, dot: "none" },
      ],
      features: { section_rank: "main::glm", change_summary: "main::glm" },
    });
    sessionStorage.setItem("sopa.aiModel.change_summary", "alt::qwen");
    serveCard({ state: "changed" });
    const suggestion = { texts: { brief: { en: "A step is added." } }, kinds: [], justification: {}, numbers: {}, examples: [], entered: [], created_at: "", model: "alt::qwen" };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done);
      return done;
    });
    await mount();
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();

    expect(api.requestSummary).toHaveBeenLastCalledWith(BUNDLE_ID, 202, { force: false, model: "alt::qwen" });
    expect(find("assign-edit-ai-by")?.textContent).toContain("alt / qwen");
    await click("assign-edit-ai-model");
    await click("assign-edit-ai-model-option-main::glm");
    await click("assign-edit-ai-again");
    await flush();
    expect(api.requestSummary).toHaveBeenLastCalledWith(BUNDLE_ID, 202, { force: true }); // 지정 모델로 돌아오면 싣지 않고 기억도 지운다
    expect(sessionStorage.getItem("sopa.aiModel.change_summary")).toBeNull();
  });

  it("a picked model switched off since the list came is forgotten on the 422, and the list is read again", async () => {
    aiApi.getUserAiModels.mockResolvedValue({
      enabled: true,
      models: [
        { selector: "main::glm", endpoint: "main", model: "glm", display_name: null, dot: "ok" },
        { selector: "alt::qwen", endpoint: "alt", model: "qwen", display_name: null, dot: "ok" },
      ],
      features: { section_rank: "main::glm", change_summary: "main::glm" },
    });
    sessionStorage.setItem("sopa.aiModel.change_summary", "alt::qwen");
    serveCard({ state: "changed" });
    api.requestSummary.mockRejectedValue(ruleError(422, "ai_model_unavailable"));
    await mount();
    const reads = aiApi.getUserAiModels.mock.calls.length;
    await click("assign-para-101");
    await press("KeyC", "C", { shiftKey: true });
    await flush();

    expect(api.requestSummary).toHaveBeenLastCalledWith(BUNDLE_ID, 202, { force: false, model: "alt::qwen" });
    expect(sessionStorage.getItem("sopa.aiModel.change_summary")).toBeNull();
    expect(aiApi.getUserAiModels.mock.calls.length).toBeGreaterThan(reads);
  });

  it("E opens both texts at the Change summary, and Save sends only what changed", async () => {
    serveCard({ state: "changed", justification: "Split by task." });
    await mount();
    await click("assign-para-101");
    await press("KeyE", "e");
    await flush();
    const area = find("assign-edit-justification") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(find("assign-edit-change_summary"));
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "Split by role.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("assign-edit-save");

    expect(saveCalls()[0].ops).toEqual([{ op: "edit_row", mapping_id: 202, justification_extra: "Split by role." }]);
    expect(find("assign-edit-texts")).toBeNull();
  });

  it("a refused save from the dialog opens it again with the text just written", async () => {
    serveCard({ state: "changed" });
    await mount();
    await click("assign-para-101");
    await press("KeyE", "e", { shiftKey: true });
    await flush();
    const area = find("assign-edit-justification") as HTMLTextAreaElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "Split by role.");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    api.saveMappings.mockRejectedValueOnce(ruleError(404, "mapping_not_found"));
    await click("assign-edit-save");
    await flush();
    await flush();

    expect((find("assign-edit-justification") as HTMLTextAreaElement | null)?.value).toBe("Split by role.");
  });

  it("a card key right after sending drops the move to the next paragraph, so the list stays on the card just sent", async () => {
    // 머묾은 진짜 시계다 - 60ms면 바쁜 러너에서 Enter 뒤 그리기만으로 지나 dwell을 못 본다(2026-12-12, 맥에 부하를 주면 재현). 다른 머묾 시험과 같은 600
    dwell.ms = 600;
    serveCard({ state: "changed" });
    await mount();
    await click("assign-para-101");
    await click("assign-para-2");
    await press("Enter", "Enter");
    await flush();
    expect(find("assign-board")?.dataset.advance).toBe("dwell");

    await press("KeyI", "I", { shiftKey: true });
    await waitAdvance();

    expect(cursor()).toBe(101);
    expect(find("assign-fly-pick")).not.toBeNull();
  });

  it("opens the original beside the pick, follows the picked paragraph or line, and keeps it mounted when closed", async () => {
    // 줄마다 서버가 보낸 자리(xml_path)와 번호 - 자리가 없는 줄("")은 원본에서 찾지 않는다
    const placed = ASIS.map((document) => withLines(document, (one) => ({ xml_path: one.is_head ? `document/body/p[${one.id}]` : "" })));
    serveSides(placed);
    await mount();
    expect(find("assign-original-pane")).toBeNull(); // 처음 열 때 붙인다

    await click("assign-para-102");
    const isSelected = (tab: "send" | "preview") => find(`assign-tab-${tab}`)?.getAttribute("aria-selected");
    expect(isSelected("preview")).toBe("false");
    await click("assign-tab-preview");

    const view = () => find("assign-original");
    expect(isSelected("preview")).toBe("true");
    expect(isSelected("send")).toBe("false");
    expect(find("assign-original-doc")?.textContent).toBe("SOP-QA-0101");
    expect(view()?.dataset.doc).toBe("1");
    expect(view()?.dataset.picked).toBe("1020,1021"); // 고른 묶음의 줄 전부
    expect(view()?.dataset.places).toBe("1010,1020,1030,1040,1050,1060");
    expect(view()?.dataset.numbers).toContain("1020=7.2");

    await press("KeyJ", "j");
    expect(view()?.dataset.picked).toBe("1030,1031");
    expect(view()?.dataset.repeating).toBeUndefined();
    await press("KeyJ", "j", { repeat: true }); // 꾹 누르는 중 - 원본이 움직임 없이 따라간다
    expect(view()?.dataset.picked).toBe("1040,1041");
    expect(view()?.dataset.repeating).toBe("");

    // J로 고른 104의 줄은 저절로 열려 있다(P3 - 점을 누르면 닫힌다)
    await click("assign-line-1041");
    await click("assign-line-1041"); // 줄은 두 번 눌러야 따로 고른다
    expect(view()?.dataset.picked).toBe("1041"); // 줄을 골랐으면 그 줄만
    expect(view()?.dataset.repeating).toBeUndefined();

    await press("KeyS", "s"); // Send 탭으로 - 그린 원본은 숨긴 채 둔다
    expect(isSelected("send")).toBe("true");
    expect(isSelected("preview")).toBe("false");
    expect(find("assign-preview")?.style.display).toBe("none"); // 숨기는 것은 Preview 몸(위아래 판 묶음) 전체다
    expect(saveCalls()).toEqual([]); // 원본은 읽기만 한다

    await press("KeyO", "o");
    expect(find("assign-preview")?.style.display).not.toBe("none");
    await click("assign-tab-send");
    expect(isSelected("preview")).toBe("false");
  });

  it("a double-click on a row of either Tree opens the Preview tab and sends nothing", async () => {
    const doubleClick = (target: Element | null | undefined) => act(async () => target?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    const isPreview = () => find("assign-tab-preview")?.getAttribute("aria-selected") === "true";
    await mount();
    await click("assign-para-103");
    await click("assign-para-4");

    await doubleClick(find("assign-para-4")?.querySelector(".tree-tx")); // To-be 섹션 - 전에는 바로 보냈다
    await flush();
    expect(isPreview()).toBe(true);
    expect(find("assign-preview")?.dataset.mode).toBe("tobe"); // 그 문서만 크게 - To-be 마디면 To-be만
    expect(find("assign-picked-node")?.textContent).toContain("Chapter 3"); // 고른 섹션은 그대로
    expect(saveCalls()).toEqual([]);

    await press("KeyS", "s");
    await press("BracketRight", "]"); // 접어 둔 칸도 편다
    await doubleClick(find("assign-para-102")?.querySelector(".tree-tx")); // As-is 묶음
    expect(isPreview()).toBe(true);
    expect(find("assign-preview")?.dataset.mode).toBe("asis");
    expect(find("assign-panel")?.hasAttribute("data-folded")).toBe(false);

    await press("KeyS", "s");
    await doubleClick(find("assign-para-102-toggle")); // 줄 안의 단추를 두 번 누른 것은 그 단추의 일이다
    expect(isPreview()).toBe(false);
    expect(saveCalls()).toEqual([]);
  });

  it("shows the progress and the state filters in the As-is Tree head - Unassigned as a chip, the rest in ▾ - each counting the paragraphs it would show", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    await mount();

    // 진행 띠는 없다 - 진행 막대와 거름은 As-is Tree 머리에(사용자 결정 2026-12-11 Q1 · Q3)
    const asisHead = find("assign-asis")?.querySelector(".asg-col-head");
    expect(asisHead?.querySelector('[data-testid="assign-progress-meter"]')?.textContent).toContain("1 / 6");
    expect(asisHead?.querySelector('[data-testid="assign-filter-unassigned"]')?.textContent).toBe("Unassigned5");
    expect(find("assign-filter-all")).toBeNull(); // 나머지는 ▾를 열어야 보인다
    await click("assign-filter-more");
    expect(find("assign-filter-all")?.textContent).toBe("All6");
    expect(find("assign-filter-textsToWrite")?.textContent).toBe("Texts to write0");
    await click("assign-filter-more");

    await click("assign-filter-unassigned");
    expect(find("assign-filter-unassigned")?.getAttribute("aria-pressed")).toBe("true");
    expect(find("assign-para-101")).toBeNull();
    expect(find("assign-para-102")).not.toBeNull();
  });

  it("folds the right column to an icon rail with ], keeps the decision buttons there, and S · O open it again", async () => {
    await mount();
    await click("assign-para-102");
    const isFolded = () => find("assign-panel")?.hasAttribute("data-folded");
    expect(isFolded()).toBe(false);
    expect(find("assign-rail")).toBeNull();

    await press("BracketRight", "]");
    expect(isFolded()).toBe(true);
    expect(host.querySelector(".asg-cols")?.hasAttribute("data-folded")).toBe(true);
    expect(window.localStorage.getItem("sopa.assign.rightFolded")).toBe("1"); // 이 브라우저에 남는다

    await click("assign-rail-deleted"); // 레일의 판단 단추 - 펼친 칸의 단추와 같은 일
    await flush();
    expect(saveCalls()[0].ops).toMatchObject([{ op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "deleted" }] }]);

    await press("KeyO", "o"); // Preview 탭을 열며 편다
    expect(isFolded()).toBe(false);
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-preview")?.style.display).not.toBe("none");

    await click("assign-fold");
    expect(isFolded()).toBe(true);
    expect(find("assign-preview")?.style.display).toBe("none"); // 접은 동안 원본은 숨긴다
    await click("assign-rail-tab-send");
    expect(isFolded()).toBe(false);
    expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the original open when the To-be tree is needed: the trees are never covered", async () => {
    // 배치 B에서는 어느 폭에서도 두 Tree가 나란하다 - 원본이 나무 자리를 차지하던 1180px 아래의 규칙이 없다(사용자 결정 2026-12-05 D12)
    const isOpen = () => find("assign-tab-preview")?.getAttribute("aria-selected") === "true";
    await mount();
    await click("assign-para-102");
    await click("assign-tab-preview");
    expect(isOpen()).toBe(true);

    await press("Slash", "/"); // 찾기 - 찾기 줄은 늘 그려져 있다
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(find("assign-tree-search"));
    (document.activeElement as HTMLElement).blur();

    // 같은 글의 알림은 하나로 갈린다 - 새로 뜬 것인지는 id로 본다
    const findAsked = () => listToasts().find((toast) => toast.text === "Pick a section in the To-be Tree first.")?.id;
    const asked = findAsked();
    await press("Enter", "Enter", { ctrlKey: true }); // 또 보내기 - 고른 섹션이 없다, 나무에서 골라야 한다
    expect(isOpen()).toBe(true);
    expect(findAsked()).not.toBe(asked);
    expect(findAsked()).toBeDefined();
    expect(saveCalls()).toEqual([]);

    await press("KeyS", "s");
    await press("Slash", "/");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(find("assign-tree-search"));
  });

  it("draws both trees with the tree row: the sent-to chip carries an orange dot for the empty texts, → · ← open the cursor paragraph's lines, a folded section hides the ones under it", async () => {
    const target = { kind: "paragraph" as const, paragraph_id: 2 };
    const changed = { ...sentTo(101, target), cards: [cardOf(101, target, { state: "changed" })] };
    api.getBundleMappings.mockResolvedValue({ ...mappings(5, [changed, ...PARA_IDS.slice(1).map(unassigned)]), rows: [row(101, 2)] });
    await mount();

    // 할 일은 칩 따로가 아니라 보낸 곳 칩 안의 점(사용자 결정 2026-12-11) - 보낸 곳이 늘 첫 칩이고 +1이 없다
    expect(chip(101).tone).toBe("node");
    expect(find("assign-para-101-chip-more")).toBeNull();
    expect(find("assign-para-101-chip-todo")?.dataset.todo).toContain("noJustification");
    expect(find("assign-para-101-chip")?.dataset.tones).toContain("noJustification"); // 스모크는 첫 칩의 data-tones로 줄의 표시 전부를 읽는다
    expect(chip(102)).toEqual({ tone: "unassigned", text: "", isPending: false }); // D7: 미배정은 칩이 없다

    await click("assign-para-102");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-para-102-lines")).not.toBeNull();
    expect(find("assign-para-102-toggle")?.getAttribute("aria-expanded")).toBe("true");
    await press("ArrowLeft", "ArrowLeft");
    expect(find("assign-para-102-lines")).toBeNull();

    // To-be: Chapter 2 아래에 2.1이 있다 - 쉐브론이 접는다. 아래 마디가 없는 Chapter 3은 점(글 펼치기)
    expect([find("assign-para-1-fold"), find("assign-para-4-toggle")].map((el) => el !== null)).toEqual([true, true]);
    await click("assign-para-1-fold");
    expect(find("assign-para-2")).toBeNull();
    await click("assign-para-1-fold");
    expect(find("assign-para-2")).not.toBeNull();
  });

  it("G finds the next unassigned paragraph inside a folded document and unfolds it", async () => {
    await mount();
    await click("assign-para-101");
    await click("assign-doc-1-fold");
    expect(find("assign-para-102")).toBeNull(); // 접힌 문서 - 커서 묶음만 남는다

    await press("KeyG", "g");

    expect(cursor()).toBe(102); // 접힌 곳 안의 미배정도 건너뛰지 않는다
    expect(find("assign-doc-1-fold")?.getAttribute("aria-expanded")).toBe("true");
    expect(PARA_IDS.every((id) => find(`assign-para-${id}`) !== null)).toBe(true);
  });

  it("→ · ← open the text of the section just picked in the To-be Tree, then the cursor paragraph's lines once a paragraph is picked", async () => {
    await mount();
    await click("assign-para-102");
    await click("assign-para-1"); // Chapter 2 - 아래 마디가 있어 쉐브론은 접기다, 글은 글쇠로 연다

    await press("ArrowRight", "ArrowRight");
    await flush();
    expect(find("assign-para-1-lines")?.textContent).toContain("Weigh the sample.");
    // To-be 섹션을 골라도 As-is에서 저절로 연 102의 줄은 그대로다 - 저절로 연 것은 Tree마다 하나(P3)
    expect(find("assign-para-102-lines")).not.toBeNull();
    await press("ArrowLeft", "ArrowLeft");
    expect(find("assign-para-1-lines")).toBeNull();

    await click("assign-para-103");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-para-103-lines")).not.toBeNull();
    expect(find("assign-para-1-lines")).toBeNull();
  });

  it("switches the row text of both trees between two lines and one, and keeps it in the browser", async () => {
    await mount();
    expect([find("assign-asis-lines")?.textContent, find("assign-tobe-lines")?.textContent]).toEqual(["2L", "2L"]);

    await click("assign-asis-lines");

    expect(document.documentElement.getAttribute("data-tree-lines")).toBe("1");
    expect(window.localStorage.getItem("sopa.treeLines")).toBe("1");
    expect([find("assign-asis-lines")?.textContent, find("assign-tobe-lines")?.textContent]).toEqual(["1L", "1L"]);
    await click("assign-tobe-lines");
    expect(document.documentElement.getAttribute("data-tree-lines")).toBe("2");
  });
});

describe("assign board - Preview (D21)", () => {
  const mode = () => find("assign-preview")?.dataset.mode;
  const isHidden = (testId: string) => find(testId)?.style.display === "none";
  const countPreviews = () => host.querySelectorAll('[data-testid="assign-preview"]').length;

  it("splits As-is over To-be, cycles with O, and a pane's ⤢ shows only that pane", async () => {
    setWindowWidth(1440); // 보기 고르기가 탭 줄에 서는 폭(좁은 단계는 아래 시험)
    await mount();
    await click("assign-para-102");
    await click("assign-tab-preview");

    expect(mode()).toBe("split");
    expect(find("assign-original-pane")).not.toBeNull();
    expect(find("assign-preview-tobe-empty")?.textContent).toContain("No To-be section to show"); // 보내지 않았고 추천도 고른 섹션도 없다(U7 전에는 자리 문구 "To-be original comes next")
    expect(find("assign-original-pane-point")?.textContent).toBe("7.2"); // 짚은 번호
    expect(find("assign-preview-mode-split")?.getAttribute("aria-pressed")).toBe("true");

    await press("KeyO", "O", { shiftKey: true });
    expect(mode()).toBe("asis");
    expect(isHidden("assign-preview-tobe")).toBe(true);
    expect(find("assign-preview-resize")).toBeNull();
    await press("KeyO", "O", { shiftKey: true });
    expect(mode()).toBe("tobe");
    expect(isHidden("assign-original-pane")).toBe(true);
    await press("KeyO", "O", { shiftKey: true });
    expect(mode()).toBe("split");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true"); // 보기만 바뀐다

    // O는 Preview 탭을 보는 동안 앞 탭으로 돌아가고, 다시 누르면 Preview로(사용자 요청 2026-12-07)
    await press("KeyO", "o");
    expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
    await press("KeyO", "o");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(mode()).toBe("split");

    await click("assign-original-pane-toggle");
    expect(mode()).toBe("asis");
    await click("assign-original-pane-toggle"); // ⬒ - 위아래로
    expect(mode()).toBe("split");
    await click("assign-preview-mode-tobe");
    expect(mode()).toBe("tobe");

    await press("KeyO", "O", { shiftKey: true, repeat: true }); // 꾹 누른 되풀이는 무시한다
    await press("KeyO", "O", { shiftKey: true, repeat: true });
    expect(mode()).toBe("tobe");

    await press("KeyS", "s");
    await press("KeyO", "o"); // 숨어 있으면 O는 여는 것이다 - 보기는 그대로
    expect(mode()).toBe("tobe");
    expect(countPreviews()).toBe(1);
    expect(saveCalls()).toEqual([]);
  });

  it("keeps the layout switch out of the right column's tab row under 1280px, where the pane heads and O do it", async () => {
    await mount(); // 1024px - 좁은 단계
    await click("assign-para-102");
    await click("assign-tab-preview");
    const panelModes = () => find("assign-panel")?.querySelector('[data-testid="assign-preview-modes"]') ?? null;

    expect(panelModes()).toBeNull();
    expect(find("assign-fold")).not.toBeNull();
    await click("assign-preview-tobe-toggle"); // 판 머리 ⤢
    expect(mode()).toBe("tobe");
    await press("KeyO", "O", { shiftKey: true });
    expect(mode()).toBe("split");

    await act(async () => setWindowWidth(1280));
    expect(panelModes()).not.toBeNull();
  });

  it("names on the To-be head the section the cursor paragraph went to, else the pointed suggestion", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-tab-preview");

    expect(find("assign-preview-tobe-doc")?.textContent).toBe("WI-QA-0201");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("2.1 ← 7.1");

    await press("KeyJ", "j"); // 보내지 않은 묶음 - 가리킨 추천(처음엔 1)
    await flush();
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.2");
  });

  it("draws the To-be original once per document, paints the sent section strong and the pointed suggestion soft, and goes to the named one", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-recommend-ask"); // 보낸 묶음은 눌러야 추천을 받는다(사용자 요청 2026-12-06)
    await flush();
    await click("assign-tab-preview");
    await flush();

    const original = () => find("assign-preview-tobe-original");
    // 보낸 곳(2.1)의 줄을 진하게 칠하고 그리로 간다. 가리킨 추천(Chapter 3)의 줄은 옅게 - 자리 · 자동 번호는 받아 둔 To-be 줄의 값이다(따로 읽지 않는다)
    expect([original()?.dataset.doc, original()?.dataset.picked, original()?.dataset.soft, original()?.dataset.lead]).toEqual(["50", "20,21,22", "40,41", "20"]);
    expect([original()?.dataset.places, original()?.dataset.numbers]).toEqual(["20,21,40", "20=2.1."]);
    expect(find("assign-preview-tobe-point")?.textContent).toBe("2.1 ← 7.1"); // 판 머리는 원본 부품 앞에 그대로

    await press("KeyJ", "j"); // 보내지 않은 묶음 - 가리킨 추천(처음엔 1)을 옅게 칠하고 그리로 간다
    await flush();
    expect([original()?.dataset.picked, original()?.dataset.soft, original()?.dataset.lead]).toEqual(["", "40,41", "40"]);

    // 떠 있는 창으로 옮겼다 돌아오면 판이 새로 붙는다 - 받아 둔 줄의 자리를 쓰고 To-be 문단을 다시 읽지 않는다
    await click("assign-preview-float-toggle");
    await flush();
    expect(find("assign-preview-float")?.contains(original())).toBe(true);
    await click("assign-preview-float-dock");
    await flush();
    expect(original()?.dataset.places).toBe("20,21,40");
    expect(sideReads("tobe")).toBe(1);
  });

  it("goes straight to the section a person points at on a sent paragraph, while the first suggestion pointed by default leaves the sent one", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-recommend-ask"); // 보낸 묶음은 눌러야 추천을 받는다(사용자 요청 2026-12-06)
    await flush();
    await click("assign-tab-preview");
    await flush();
    const original = () => find("assign-preview-tobe-original");
    expect([find("assign-preview-tobe-point")?.textContent, original()?.dataset.lead]).toEqual(["2.1 ← 7.1", "20"]); // 처음 가리킴(1번)은 보낸 곳 뒤

    await press("Digit1", "1"); // 사람이 1을 가리켰다(첫 누르기 - 보내지 않는다)
    await flush();

    expect([find("assign-preview-tobe-point")?.textContent, original()?.dataset.lead, original()?.dataset.picked, original()?.dataset.soft]).toEqual(["Chapter 3 ← 7.1", "40", "20,21,22", "40,41"]);
    expect(saveCalls()).toEqual([]);
  });

  it("names on the To-be head the section a person double-clicked, even over the section the paragraph went to", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 2 }), ...PARA_IDS.slice(1).map(unassigned)]));
    await mount();
    await click("assign-para-101");
    await flush();
    await click("assign-para-4");
    await act(async () => find("assign-para-4")?.querySelector(".tree-tx")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    await flush();

    expect(find("assign-preview")?.dataset.mode).toBe("tobe");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.1"); // 직접 누른 것이 보낸 곳(2.1)보다 먼저다
    expect(find("assign-preview-tobe-doc")?.textContent).toBe("WI-QA-0201");
    expect(saveCalls()).toEqual([]);
  });

  it("floats with ⧉ over the trees while the right column keeps Send, docks back with ⇥, closes with × and not with Esc", async () => {
    await mount();
    await click("assign-para-102");
    await click("assign-tab-preview");
    await click("assign-preview-float-toggle");

    expect(find("assign-preview-float")).not.toBeNull();
    expect(find("assign-preview-float")?.contains(find("assign-preview"))).toBe(true);
    expect(countPreviews()).toBe(1); // 원본은 한 자리에만 붙는다
    expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-tab-preview")?.dataset.floating).toBe("");
    expect(window.localStorage.getItem("sopa.assign.previewDock")).toBe("float");
    expect(window.localStorage.getItem("sopa.assign.previewFloat")).toMatch(/^\d+,\d+,\d+,\d+$/); // 자리 · 크기를 기억한다

    await press("Escape", "Escape");
    expect(find("assign-preview-float")).not.toBeNull();
    await press("KeyO", "O", { shiftKey: true }); // 보이는 동안 Shift+O는 보기를 바꾼다 - O는 떠 있는 창에서 할 일이 없다
    expect(mode()).toBe("asis");

    await click("assign-preview-float-dock");
    expect(find("assign-preview-float")).toBeNull();
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-panel")?.contains(find("assign-preview"))).toBe(true);
    expect(mode()).toBe("asis"); // 자리를 옮겨도 보기는 그대로

    await click("assign-preview-float-toggle");
    await click("assign-preview-float-close");
    expect(find("assign-preview-float")).toBeNull();
    expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
    expect(isHidden("assign-preview")).toBe(true);
    expect(window.localStorage.getItem("sopa.assign.previewDock")).toBe("tab");
  });

  it("stands as a fifth column with ▥ from 2240px and goes back to the tab when the window narrows", async () => {
    await mount();
    await click("assign-para-102");
    expect(find("assign-preview-side-toggle")?.hasAttribute("disabled")).toBe(true); // 1024px - 옆 칸은 2240px부터

    await act(async () => setWindowWidth(2560));
    await click("assign-preview-side-toggle");
    expect(host.querySelector(".asg-cols")?.hasAttribute("data-side")).toBe(true);
    expect(find("assign-preview-side")?.contains(find("assign-preview"))).toBe(true);
    expect(find("assign-tab-preview")).toBeNull(); // 오른쪽 칸 탭에서 Preview가 빠진다
    expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
    expect(countPreviews()).toBe(1);
    await press("KeyO", "O", { shiftKey: true });
    expect(mode()).toBe("asis");

    await act(async () => setWindowWidth(2239));
    expect(find("assign-preview-side")).toBeNull();
    expect(find("assign-tab-preview")).not.toBeNull();
    expect(window.localStorage.getItem("sopa.assign.previewDock")).toBe("side"); // 고른 것은 남는다
    await act(async () => setWindowWidth(2240));
    expect(find("assign-preview-side")).not.toBeNull();

    await press("BracketRight", "]"); // 칸을 접어 둔 채
    await click("assign-preview-side-toggle"); // 다시 누르면 탭으로 - 접힌 칸을 편다
    expect(find("assign-preview-side")).toBeNull();
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-panel")?.hasAttribute("data-folded")).toBe(false);
    expect(countPreviews()).toBe(1);
  });
});

describe("assign board - paragraph edits (one menu on both Trees)", () => {
  /** 이 문단들에서 "위 문단에 붙이기"가 켜진 문서(켜짐은 서버 can_* 값이다 - 화면이 줄을 세어 정하지 않는다) */
  const withAttach = (documents: SideDocument[], ids: readonly number[]): SideDocument[] =>
    documents.map((document) => ({ ...document, paragraphs: document.paragraphs.map((paragraph) => (ids.includes(paragraph.id) ? { ...paragraph, can_attach_up: true } : paragraph)) }));
  const wouldRemove = (count: number): ParagraphEditResult => ({ applied: false, revision: 5, edit_id: null, mappings_removed: count, edits: 1 });
  const applied = (revision: number): ParagraphEditResult => ({ applied: true, revision, edit_id: 11, mappings_removed: 0, edits: 1 });
  /** 문단 행 메뉴에서 항목 하나를 누른다 - 메뉴는 판 밖(포털)에 선다 */
  async function pickMenuItem(paragraphId: number, op: string) {
    await click(`assign-para-${paragraphId}-menu`);
    await act(async () => document.querySelector<HTMLElement>(`[data-testid="assign-menu-paragraph-${paragraphId}-para-${op}"]`)?.click());
    await flush();
  }

  it("a menu edit is queued with the revision the screen read; when the server would remove mappings it asks first, and Cancel sends nothing more", async () => {
    serveSides(withAttach(ASIS, [102]));
    paraApi.postParagraphEdit.mockResolvedValue(wouldRemove(2));
    await mount();

    await pickMenuItem(102, "attach_up");

    expect(editCalls()).toEqual([{ op: "attach_up", document_id: 1, line_ids: [1020, 1021], base_revision: 5 }]);
    expect(find("assign-para-confirm")?.textContent).toContain("2 mappings will be removed");
    expect([sideReads("asis"), sideReads("tobe"), api.getBundleMappings.mock.calls.length]).toEqual([1, 1, 1]); // 쓰지 않았으니 다시 읽지도 않는다

    await click("assign-para-confirm-cancel");
    await flush();

    expect(find("assign-para-confirm")).toBeNull();
    expect(editCalls()).toHaveLength(1);
    expect(paraApi.undoParagraphEdit).not.toHaveBeenCalled();
    expect(saveCalls()).toEqual([]);
    expect([sideReads("asis"), api.getBundleMappings.mock.calls.length]).toEqual([1, 1]);
  });

  it("Apply on the confirm window sends the same edit again with confirm: true, then reads that side and the mappings again", async () => {
    serveSides(withAttach(ASIS, [102]));
    paraApi.postParagraphEdit.mockResolvedValueOnce(wouldRemove(2)).mockResolvedValueOnce(applied(6));
    api.getBundleMappings.mockResolvedValueOnce(mappings(5)).mockResolvedValue(mappings(6));
    await mount();
    await pickMenuItem(102, "attach_up");
    expect(find("assign-para-confirm")).not.toBeNull();

    await click("assign-para-confirm-confirm");
    await flush();
    await flush();

    expect(find("assign-para-confirm")).toBeNull();
    expect(editCalls()).toEqual([
      { op: "attach_up", document_id: 1, line_ids: [1020, 1021], base_revision: 5 },
      { op: "attach_up", document_id: 1, line_ids: [1020, 1021], base_revision: 5, confirm: true },
    ]);
    // 받아들여지면 그 쪽(As-is)의 문단과 매핑만 다시 읽는다 - To-be Tree는 그대로
    expect([sideReads("asis"), sideReads("tobe"), api.getBundleMappings.mock.calls.length]).toEqual([2, 1, 2]);
    expect(readBundleRevision(BUNDLE_ID)).toBe(6);
  });

  it("the same menu on a To-be paragraph sends its own document and, once applied, reads only the To-be side again", async () => {
    serveSides(ASIS, withAttach(TOBE, [2]));
    paraApi.postParagraphEdit.mockResolvedValue(applied(6));
    api.getBundleMappings.mockResolvedValueOnce(mappings(5)).mockResolvedValue(mappings(6));
    await mount();

    await pickMenuItem(2, "attach_up");
    await flush();

    expect(editCalls()).toEqual([{ op: "attach_up", document_id: 50, line_ids: [20, 21, 22], base_revision: 5 }]);
    expect(find("assign-para-confirm")).toBeNull();
    expect([sideReads("asis"), sideReads("tobe")]).toEqual([1, 2]);
  });

  it("Shift+H hides everything picked in the last clicked Tree - lines of two paragraphs, or a paragraph with lines - in one edit", async () => {
    paraApi.postParagraphEdit.mockResolvedValue(applied(6));
    await mount();
    const pickLineAnd = async (lineId: number, paragraphId: number) => {
      await click(`assign-para-${lineId > 1000 ? Math.floor(lineId / 10) : 2}`);
      await click(`assign-line-${lineId}`);
      await click(`assign-line-${lineId}`);
      await click(`assign-para-${paragraphId}`, { ctrlKey: true });
    };

    await pickLineAnd(1011, 103);
    await press("KeyH", "H", { shiftKey: true });
    await flush();
    await pickLineAnd(21, 4);
    await click("assign-line-21-menu");
    const hide = document.querySelector<HTMLElement>('[data-testid="assign-menu-line-21-para-hide"]');
    expect(hide?.textContent).toContain("Hide everything picked (2)");
    await act(async () => hide?.click());
    await flush();

    expect(editCalls().map(({ op, document_id, line_ids }) => [op, document_id, line_ids])).toEqual([["hide", 1, [1011, 1030, 1031]], ["hide", 50, [21, 40, 41]]]);
  });

  it("Shift+H hides only the To-be line still picked after another paragraph was added and taken away", async () => {
    paraApi.postParagraphEdit.mockResolvedValue(applied(6));
    await mount();
    await click("assign-para-2");
    await click("assign-line-21");
    await click("assign-line-21");
    await click("assign-para-4", { ctrlKey: true });
    await click("assign-para-4", { ctrlKey: true });

    await press("KeyH", "H", { shiftKey: true });
    await flush();

    expect(editCalls().map(({ op, document_id, line_ids }) => [op, document_id, line_ids])).toEqual([["hide", 50, [21]]]);
  });

  it("Shift+H across two documents hides nothing, keeps the picks and says why", async () => {
    serveSides([...ASIS, makeDocument(9, "asis", "SOP-QA-0109", [{ id: 201, level: 1, label: "1", title: "Synthetic", lines: [2010, 2011] }])]);
    await mount();
    await click("assign-para-101");
    await click("assign-para-201", { ctrlKey: true });

    await press("KeyH", "H", { shiftKey: true });
    await flush();

    expect(editCalls()).toEqual([]);
    expect(listToasts().some((toast) => toast.text === "Hide works inside one document - pick from one document only")).toBe(true);
    expect([101, 201].map((id) => find(`assign-para-${id}`)?.hasAttribute("data-selected"))).toEqual([true, true]);
  });

  it("Ctrl+Z after a menu edit undoes that edit on its document with the revision the screen now reads, not a mapping save", async () => {
    serveSides(withAttach(ASIS, [102]));
    paraApi.postParagraphEdit.mockResolvedValue(applied(6));
    paraApi.undoParagraphEdit.mockResolvedValue(applied(7));
    api.getBundleMappings.mockResolvedValueOnce(mappings(5)).mockResolvedValueOnce(mappings(6)).mockResolvedValue(mappings(7));
    await mount();
    await pickMenuItem(102, "attach_up");
    await flush();
    expect(editCalls()).toHaveLength(1);

    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();

    expect(paraApi.undoParagraphEdit).toHaveBeenCalledTimes(1);
    expect(paraApi.undoParagraphEdit).toHaveBeenCalledWith(BUNDLE_ID, { document_id: 1, base_revision: 6 });
    expect(api.undoMappings).not.toHaveBeenCalled();
    expect(sideReads("asis")).toBe(3); // 조작 뒤 · 되돌린 뒤 다시 읽는다
    expect(readBundleRevision(BUNDLE_ID)).toBe(7);

    // 기억은 한 번 되돌리면 비었다 - 다음 Ctrl+Z는 매핑 되돌리기로 간다
    api.undoMappings.mockResolvedValue({ revision: 8, coverage: NO_COVERAGE, marks_removed: 0, changed: false, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {} });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 7);
  });

  it("an edit the server kept as two records (title take-over) is undone by two Ctrl+Z before a mapping undo", async () => {
    serveSides(withAttach(ASIS, [102]));
    paraApi.postParagraphEdit.mockResolvedValue({ ...applied(7), edits: 2 });
    paraApi.undoParagraphEdit.mockResolvedValueOnce(applied(8)).mockResolvedValueOnce(applied(9));
    api.getBundleMappings.mockResolvedValueOnce(mappings(5)).mockResolvedValueOnce(mappings(7)).mockResolvedValueOnce(mappings(8)).mockResolvedValue(mappings(9));
    await mount();
    await pickMenuItem(102, "attach_up");
    await flush();

    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();

    expect(paraApi.undoParagraphEdit).toHaveBeenCalledTimes(2);
    expect(api.undoMappings).not.toHaveBeenCalled();
    api.undoMappings.mockResolvedValue({ revision: 10, coverage: NO_COVERAGE, marks_removed: 0, changed: false, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {} });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 9);
  });

  it("a refused menu edit (409) is not sent again with a newer revision: it is dropped, told, and the three reads are taken again", async () => {
    serveSides(withAttach(ASIS, [102]));
    paraApi.postParagraphEdit.mockRejectedValue(ruleError(409, "revision_conflict"));
    await mount();

    await pickMenuItem(102, "attach_up");
    await flush();
    await flush();

    expect(editCalls()).toHaveLength(1); // 사람이 보지 못한 남의 조작 위에 다시 얹지 않는다(B3)
    expect(find("assign-para-confirm")).toBeNull();
    expect([sideReads("asis"), sideReads("tobe"), api.getBundleMappings.mock.calls.length]).toEqual([2, 2, 2]);
    expect(listToasts()[0]?.text).toBe("Someone changed this first. The latest version is loaded; try again.");
  });
});

describe("the New tab (content only in the To-be)", () => {
  const item = (paragraph_id: number, over: Partial<RemainingItem> = {}): RemainingItem => ({
    paragraph_id, document_id: 50, label: String(paragraph_id), title: `Title ${paragraph_id}`, kind: "paragraph", lines: [{ id: paragraph_id * 10, text: `Text ${paragraph_id}` }], n_more: 0, n_new: 0, new_line_ids: [], ...over,
  });
  const addedItem = (paragraph_id: number, cardId: number): AddedItem => ({
    paragraph_id, document_id: 50, label: String(paragraph_id), title: `Title ${paragraph_id}`, n_lines: 0, text: `Text ${paragraph_id}`,
    card: makeCard(cardId, { line_ids: [], target_paragraph_id: paragraph_id, change_summary: { text: `Text ${paragraph_id}`, segments: [{ kind: "add", text: `Text ${paragraph_id}` }], source: "compare", style: "", lang: "en", stale: false, by: "qa.member", at: null } }),
  });
  const list = (revision: number, over: Partial<ToBeOnly> = {}): ToBeOnly => ({ revision, undecided_asis: 0, scanned: 3, remaining: [item(1), item(2), item(4)], added: [], dropped: [], ...over });
  const decided = (revision = 5) => mappings(revision, PARA_IDS.map((id) => sentTo(id, { kind: "deleted", paragraph_id: null })));
  const marked = (revision: number): MappingWrite => ({ revision: revision + 1, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {}, coverage: NO_COVERAGE, marks_removed: 0 });
  /** 띠 한 바퀴가 끝났다 - jsdom에는 CSS 애니메이션이 없어 알림만 보낸다 */
  const endRound = () => act(async () => {
    const band = host.querySelector(".asg-new-scan .asg-scan-band");
    for (const name of ["animationiteration", "webkitAnimationIteration"]) band?.dispatchEvent(new Event(name, { bubbles: true })); // React가 듣는 이름은 환경마다 다르다
  });
  const rows = () => [...host.querySelectorAll<HTMLElement>(".asg-new-row")].map((row) => Number(row.dataset.testid?.replace("assign-new-item-", "")));
  const at = () => host.querySelector<HTMLElement>(".asg-new-row[data-cursor]")?.dataset.testid;

  beforeEach(() => {
    localStorage.clear(); // 앞 시험이 고른 글 언어가 Pick list의 번호를 바꾼다
    api.getBundleMappings.mockResolvedValue(decided());
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5));
    api.saveMappings.mockImplementation(async (_bundleId: number, body: { revision: number }) => marked(body.revision));
  });

  it("asks for the As-is first and scans only when told to", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5));
    await mount();
    expect(find("assign-scan-next")).toBeNull();
    await press("KeyN", "n");

    expect(find("assign-new-blocked")?.textContent).toContain("6");
    expect(tobeOnlyApi.getToBeOnly).not.toHaveBeenCalled();

    await click("assign-new-scan-now");
    await flush();
    await endRound();

    expect(rows()).toEqual([1, 2, 4]);
  });

  it("filters the To-be Tree to what is not mapped, keeps where the picked As-is went dimmed, and lets go when pressed again", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "paragraph", paragraph_id: 4 })]));
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [item(2)] }));
    const shown = () => [1, 2, 4].map((id) => find(`assign-para-${id}`)?.dataset.tone ?? null);
    await mount();
    await click("assign-para-102");
    await click("assign-filter-tobe-unassigned");
    await flush();

    expect(find("assign-filter-tobe-unassigned")?.getAttribute("aria-pressed")).toBe("true");
    expect(find("assign-filter-tobe-unassigned")?.textContent).toBe("Unassigned1");
    expect(shown()).toEqual(["ancestor", "match", null]);

    await click("assign-para-101"); // 4로 보낸 As-is
    expect(shown()).toEqual(["ancestor", "match", "context"]);
    await click("assign-para-4"); // 누르면 고른 줄로 남는다
    expect(shown()).toEqual(["ancestor", "match", "kept"]);

    await click("assign-filter-tobe-unassigned");
    expect(shown()).toEqual([null, null, null]);
    expect(find("assign-para-4")).not.toBeNull();
  });

  it("keeps the paragraph just sent in the filtered To-be Tree after the cursor moves on", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [item(2), item(4)] }));
    api.getBundleMappings.mockResolvedValue(mappings(5));
    api.saveMappings.mockResolvedValue({ ...marked(5), paragraphs: [sentTo(101, { kind: "paragraph", paragraph_id: 4 })] });
    await mount();
    await click("assign-para-101");
    await click("assign-filter-tobe-unassigned");
    await flush();
    await click("assign-para-4");
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(6, { remaining: [item(2)] }));
    await press("Enter", "Enter");
    await flush();
    await click("assign-para-103");
    await flush();

    expect(find("assign-filter-tobe-unassigned")?.textContent).toBe("Unassigned1");
    expect(find("assign-para-4")?.dataset.tone).toBe("context");
  });

  it("keeps the band until its round ends with the answer here, and skips it when nothing changed since", async () => {
    const answer1 = defer<ToBeOnly>();
    tobeOnlyApi.getToBeOnly.mockReturnValueOnce(answer1.promise);
    await mount();
    await click("assign-scan-next-go");

    expect(find("assign-new-scanning")).not.toBeNull();
    expect(find("assign-tobe")?.dataset.scanning).toBe("");
    await endRound(); // 응답이 아직 - 한 바퀴 더
    expect(find("assign-new-scanning")).not.toBeNull();
    await act(async () => answer1.resolve(list(5)));
    await flush();
    expect(find("assign-new-scanning")).not.toBeNull(); // 응답이 와도 바퀴는 마친다
    await endRound();
    expect(rows()).toEqual([1, 2, 4]);
    expect(find("assign-tobe")?.dataset.scanning).toBeUndefined();

    await press("KeyS", "s");
    await press("KeyN", "n");
    expect(find("assign-new-scanning")).toBeNull();
    expect(rows()).toEqual([1, 2, 4]);
    expect(tobeOnlyApi.getToBeOnly).toHaveBeenCalledTimes(1);
  });

  async function openList() {
    await mount(null, null, { tab: "new" });
    await endRound();
  }

  it("stops on a failed scan and tries again", async () => {
    tobeOnlyApi.getToBeOnly.mockRejectedValueOnce(new ApiError(500, "boom"));
    await openList();
    expect(find("assign-new-failed")).not.toBeNull();
    expect(find("assign-tobe")?.dataset.scanning).toBeUndefined();

    await click("assign-new-retry");
    await flush();
    await endRound();
    expect(rows()).toEqual([1, 2, 4]);
  });

  it("puts the checked rows in Excel with Enter, hides them before the answer, and reads the list again quietly", async () => {
    await openList();
    await press("Space", " ");
    await press("ArrowDown", "ArrowDown");
    await press("Space", " ");
    expect(find("assign-bottom-sheet")).toBeNull(); // Space는 여기서 체크다
    expect(find("assign-new-put")?.textContent).toContain("2");
    const pending = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(pending.promise);

    await press("Enter", "Enter");

    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "mark", mark: "added", paragraph_ids: [1, 2] }] }]);
    expect([rows(), at()]).toEqual([[4], "assign-new-item-4"]);

    const second = defer<ToBeOnly>();
    tobeOnlyApi.getToBeOnly.mockReturnValueOnce(second.promise);
    await act(async () => pending.resolve(marked(5)));
    await flush();
    expect(rows()).toEqual([4]); // 낡은 목록이 남아 있어도 보낸 것은 돌아오지 않는다
    await act(async () => second.resolve(list(6, { remaining: [item(4)], added: [addedItem(1, 91), addedItem(2, 92)] })));
    await flush();
    expect(find("assign-new-scanning")).toBeNull();
    expect(find("assign-new-view-decided")?.textContent).toContain("2");
  });

  it("Enter on a check puts the checked rows in Excel, and a mouse press on a check leaves no focus behind", async () => {
    await openList();
    const check = find("assign-new-check-2") as HTMLButtonElement;
    check.focus();
    await click("assign-new-check-2", { detail: 1 });
    expect(document.activeElement).not.toBe(check); // 남으면 다음 Space가 커서 칸이 아니라 이 칸을 뒤집는다
    const other = find("assign-new-check-4") as HTMLButtonElement;
    other.focus(); // Tab으로 간 체크
    await click("assign-new-check-4");
    await press("Enter", "Enter", {}, other);

    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "mark", mark: "added", paragraph_ids: [2, 4] }] }]);
  });

  it("sends nothing of the As-is while the tab is open, and X leaves the cursor row out", async () => {
    await openList();
    await click("assign-para-101");
    for (const [code, key] of [["Digit1", "1"], ["Delete", "Delete"], ["KeyU", "u"]]) await press(code, key);
    await press("Enter", "Enter", { ctrlKey: true });
    expect(saveCalls()).toEqual([]);

    await press("KeyX", "x");
    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "mark", mark: "no_row", paragraph_ids: [1] }] }]);
  });

  it("brings refused rows back checked", async () => {
    api.saveMappings.mockRejectedValueOnce(ruleError(422, "mark_nothing"));
    await openList();
    await press("Enter", "Enter");
    await flush();

    expect(rows()).toEqual([1, 2, 4]);
    expect(find("assign-new-check-1")?.getAttribute("aria-checked")).toBe("true");
  });

  it("reads the list again when someone else saved first, then sends the rows with the new revision", async () => {
    const conflict = new ApiError(409, "revision_conflict");
    conflict.rule = { code: "revision_conflict" };
    api.saveMappings.mockRejectedValueOnce(conflict);
    await openList();
    api.getBundleMappings.mockResolvedValue(decided(9));
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(9, { remaining: [item(2), item(4)] }));
    await press("Enter", "Enter");
    await flush();
    await flush();

    expect(saveCalls().map((call) => call.revision)).toEqual([5, 9]);
    expect(rows()).toEqual([2, 4]);
  });

  it("checks a range with Shift and follows a clicked row in the To-be Tree", async () => {
    await openList();
    await click("assign-new-item-1");
    await click("assign-new-item-4", { shiftKey: true });

    expect([1, 2, 4].map((id) => find(`assign-new-check-${id}`)?.getAttribute("aria-checked"))).toEqual(["true", "true", "true"]);
    expect(find("assign-para-4")?.dataset.pointed).toBe("");
  });

  it("gives one justification to every selected card and takes a left-out row back", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [addedItem(1, 91), addedItem(2, 92)], dropped: [{ paragraph_id: 4, document_id: 50, label: "4", title: "Title 4", n_lines: 0, mapping_ids: [77] }] }));
    api.getPickLists.mockResolvedValue({ change_summary: [], justification: [{ id: 1, text: "New rule.", lang: "en", use_count: 1 }] });
    await openList();
    expect(find("assign-new-empty")).not.toBeNull();
    await click("assign-new-view-decided");
    expect(find("assign-target-91-compare")).toBeNull();

    await click("assign-target-91-pick");
    await click("assign-target-92-pick");
    await press("KeyI", "I", { shiftKey: true });
    await press("Digit1", "1");
    expect(saveCalls()[0].ops).toEqual([91, 92].map((mapping_id) => ({ op: "edit_row", mapping_id, justification_extra: "New rule." })));
    expect(find("assign-tab-new")?.getAttribute("aria-selected")).toBe("true");

    await press("Enter", "Enter");
    await click("assign-new-restore-4");
    expect(saveCalls().slice(1).map((call) => call.ops)).toEqual([[{ op: "remove", mapping_ids: [77] }]]);
  });

  it("does not fade the To-be Tree for the As-is cursor while the tab is open", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, PARA_IDS.map((id) => sentTo(id, { kind: "paragraph", paragraph_id: 4 }))));
    await mount("101");
    expect(find("assign-para-1")?.dataset.off).toBe("");

    await press("KeyN", "n");
    await endRound();

    expect(host.querySelectorAll("[data-off]").length).toBe(0);
  });

  it("unfolds the right column when the address asks for the tab", async () => {
    setRightFolded(true);
    await openList();

    expect(rows()).toEqual([1, 2, 4]);
  });

  it("moves to the next row that is left when someone else took the cursor row", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [item(1), item(2), item(4), item(5)] }));
    await openList();
    await press("ArrowDown", "ArrowDown");
    const conflict = new ApiError(409, "revision_conflict");
    conflict.rule = { code: "revision_conflict" };
    api.saveMappings.mockRejectedValueOnce(conflict);
    api.getBundleMappings.mockResolvedValue(decided(9));
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(9, { remaining: [item(1), item(5)] }));
    await press("Enter", "Enter"); // 2를 보내고 4로 - 4는 동료가 이미 정했다
    await flush();
    await flush();

    expect([rows(), at()]).toEqual([[1, 5], "assign-new-item-5"]);
  });

  it("forgets the check of a row that left the list", async () => {
    await openList();
    await click("assign-new-check-4");
    api.undoMappings.mockImplementation(async (_bundleId: number, revision: number) => marked(revision));
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(6, { remaining: [item(1), item(2)] }));
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    expect(rows()).toEqual([1, 2]);
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(7));
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(rows()).toEqual([1, 2, 4]);
    expect(find("assign-new-check-4")?.getAttribute("aria-checked")).toBe("false");
  });

  it("follows every press on a decided card, the first one too", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [addedItem(4, 91)] }));
    await openList();
    await click("assign-new-view-decided");
    const pressCard = () => act(async () => { find("assign-target-91")?.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(find("assign-para-4-lines")).toBeNull();
    await pressCard();

    expect(find("assign-para-4-lines")).not.toBeNull();
  });

  it("takes a decided row away at once, so a second press sends nothing", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [addedItem(1, 91)], dropped: [{ paragraph_id: 4, document_id: 50, label: "4", title: "Title 4", n_lines: 0, mapping_ids: [77] }] }));
    await openList();
    await click("assign-new-view-decided");
    const answer = defer<MappingWrite>();
    const reread = defer<ToBeOnly>();
    api.saveMappings.mockReturnValueOnce(answer.promise);
    tobeOnlyApi.getToBeOnly.mockReturnValueOnce(reread.promise);

    await click("assign-new-restore-4");
    expect(find("assign-new-dropped-4")).toBeNull();
    expect(find("assign-new-view-decided")?.textContent).toContain("1");
    await act(async () => answer.resolve(marked(5)));
    await flush();
    expect(find("assign-new-dropped-4")).toBeNull();
  });

  it("puts the text already on one selected card into the others from the dialog", async () => {
    const first = addedItem(1, 91);
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [{ ...first, card: { ...first.card, justification: "Why." } }, addedItem(2, 92)] }));
    await openList();
    await click("assign-new-view-decided");
    await click("assign-target-91-pick");
    await click("assign-target-92-pick");
    await press("KeyE", "E", { shiftKey: true });
    expect(find("assign-edit-justification-rows")?.textContent).toContain("2");
    await act(async () => find("assign-edit-save")?.click());

    expect(saveCalls()[0].ops).toEqual([91, 92].map((mapping_id) => ({ op: "edit_row", mapping_id, justification_extra: "Why." })));
  });

  it("Shift+C asks the AI about an added row too, though it has no As-is to compare", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [addedItem(1, 91)] }));
    const suggestion = { texts: { brief: { en: "A weekly check is added." } }, kinds: ["added"], justification: {}, numbers: {}, examples: [], entered: [], created_at: "2026-12-11T09:00:00+09:00" };
    const done = { state: "done", ahead: null, error: "", suggestion };
    api.requestSummary.mockImplementation(async () => {
      api.getSummaryState.mockResolvedValue(done);
      return done;
    });
    await openList();
    await click("assign-new-view-decided");
    await press("KeyC", "C", { shiftKey: true });
    await flush();

    expect(api.requestSummary).toHaveBeenCalledWith(BUNDLE_ID, 91, { force: false });
    await click("assign-edit-ai-item-1");
    await click("assign-edit-save");
    await flush();
    expect(saveCalls()[0].ops).toEqual([{ op: "edit_row", mapping_id: 91, change_summary: { source: "ai", text: "A weekly check is added.", style: "brief", lang: "en" } }]);
  });

  it("opens the decided rows when the address asks for them", async () => {
    tobeOnlyApi.getToBeOnly.mockResolvedValue(list(5, { remaining: [], added: [addedItem(1, 91)] }));
    await mount(null, null, { tab: "decided" });

    expect(find("assign-target-91")).not.toBeNull();
  });

  describe("the matching As-is of a row", () => {
    const answer = { items: [{ paragraph_id: 102, basis: "text" }, { paragraph_id: 101, basis: "meaning" }], used_meaning: true };

    const typeSearch = async (text: string) => {
      const input = find("assign-tree-search") as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await flush();
    };

    async function openFind() {
      tobeOnlyApi.getAsisCandidates.mockResolvedValue(answer);
      await openList();
      await press("ArrowDown", "ArrowDown");
      await press("KeyR", "r");
      await flush();
    }

    it("lists where each one went and how it was found", async () => {
      await openFind();

      expect(tobeOnlyApi.getAsisCandidates.mock.calls[0].slice(0, 2)).toEqual([BUNDLE_ID, 2]);
      const items = [...document.querySelectorAll<HTMLElement>('[data-testid^="assign-new-find-item-"]')].filter((el) => el.tagName === "BUTTON");
      expect(items.map((el) => el.dataset.paragraph)).toEqual(["102", "101"]);
      expect(items[0].textContent).toContain("Deleted");
      expect(items.map((el) => el.querySelector('[data-kind="meaning"]') !== null)).toEqual([false, true]);
      expect(find("assign-new-find")?.textContent).toContain("Found by text and meaning");
    });

    it("picks both sides on Send with a number, and sends nothing by itself", async () => {
      await openFind();
      await press("Digit1", "1");

      expect(find("assign-new-find")).toBeNull();
      expect(find("assign-tab-send")?.getAttribute("aria-selected")).toBe("true");
      expect(cursor()).toBe(102);
      expect(find("assign-para-2")?.hasAttribute("data-picked")).toBe(true);
      expect(saveCalls()).toEqual([]);

      await press("Enter", "Enter");
      expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }] });
    });

    it("clears the find and the filter that would hide the pick, so Enter still goes to that row", async () => {
      api.getBundleMappings.mockResolvedValue(mappings(5)); // 아무것도 정하지 않았다 - 미배정 거름을 켠 채 훑는다
      tobeOnlyApi.getAsisCandidates.mockResolvedValue(answer);
      await mount();
      await click("assign-filter-more"); // 거름은 Unassigned 칩 + 나머지 ▾ 목록(2026-12-11 Q3)
      await click("assign-filter-deleted");
      await typeSearch("7.1");
      await press("KeyN", "n");
      await click("assign-new-scan-now");
      await flush();
      await endRound();
      await press("ArrowDown", "ArrowDown");
      await press("KeyR", "r");
      await flush();
      await press("Digit1", "1");
      await flush();

      expect((find("assign-tree-search") as HTMLInputElement).value).toBe("");
      expect(find("assign-filter-more")?.getAttribute("data-filter")).toBe("all");
      expect(find("assign-para-2")?.hasAttribute("data-picked")).toBe(true);
      await press("Enter", "Enter");
      expect(saveCalls()[0].ops[0]).toMatchObject({ sources: [{ kind: "paragraph", id: 102 }], targets: [{ kind: "paragraph", id: 2 }], origin: "human" });
    });

    it("holds the list keys while it is open and closes when its row leaves", async () => {
      await openFind();
      await press("KeyX", "x");
      expect(saveCalls()).toEqual([]);

      api.undoMappings.mockImplementation(async (_bundleId: number, revision: number) => marked(revision));
      tobeOnlyApi.getToBeOnly.mockResolvedValue(list(6, { remaining: [item(1), item(4)] }));
      await press("KeyZ", "z", { ctrlKey: true });
      await flush();
      expect(find("assign-new-find")).toBeNull();
    });
  });

  it("tells how many added rows a send removed", async () => {
    api.saveMappings.mockResolvedValue({ ...marked(5), marks_removed: 2 });
    await mount("101");
    await press("Delete", "Delete");
    await flush();

    expect(listToasts()[0]?.text).toBe("Removed 2 added rows · Ctrl+Z");
  });

  it("tells it for a table sent through the object dialog too", async () => {
    serveSides([makeDocument(7, "asis", "QA-1", [{ id: 101, label: "1", level: 1, lines: [1010, 1011] }])].map((document) => ({ ...document, lines: document.lines.map((line) => (line.id === 1011 ? { ...line, kind: "cell" as const, table_index: 0 } : line)) })));
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "deleted", paragraph_id: null })]));
    paraApi.postObjectGate.mockResolvedValue({ asis: { state: "object", start_line_id: 1011, refusal: null, kind: "table", name: "Table 1", recent: [], n_lines: 1, n_captions: 0, host_label: "1" }, tobe: null });
    paraApi.postObjectSend.mockResolvedValue({ revision: 7, marks_removed: 1, objects: [{ side: "asis", document_id: 7, paragraph_id: 102 }] });
    await mount("101");
    await press("ArrowRight", "ArrowRight");
    await click("assign-line-1011");
    await click("assign-line-1011"); // 첫 누르기는 반짝이고 두 번째가 고른다
    await press("Delete", "Delete");
    await flush();
    await click("assign-gate-send");
    await flush();

    expect(paraApi.postObjectSend).toHaveBeenCalledTimes(1);
    expect(listToasts().some((toast) => toast.text === "Removed 1 added rows · Ctrl+Z")).toBe(true);
  });

  it("opens the To-be paragraph of a row without As-is from the address", async () => {
    await mount(null, null, { tobe: "4" });

    expect(find("assign-para-4")?.hasAttribute("data-cursor") || find("assign-para-4")?.hasAttribute("data-picked")).toBe(true);
  });
});

// 긴 To-be(검토 R5 · R13) - To-be Tree는 처음 120줄만 그리고 나머지는 굴리는 만큼 붙인다(use-row-window). 추천이 왔다고 첫 추천까지 미리 그리지 않고,
// 사람이 부른 줄(가리킨 추천 · 따라가기 닻 · ↓ 칩)은 그 줄 둘레 한 묶음만 그리고 사이는 빈 칸으로 둔다. 스모크에는 120줄을 넘는 단계가 없어 여기가 유일한 지킴이다
describe("AssignBoard on a long To-be (review R5 · R13)", () => {
  const FIRST = 3001;
  const FAR = 3250; // 250번째 문단 - 처음 한 묶음(120줄) 밖
  const FARTHER = 3600; // 가리킨 FAR 둘레에 그린 묶음보다도 밖
  const LONG_TOBE: SideDocument[] = [makeDocument(60, "tobe", "WI-QA-0300", Array.from({ length: 700 }, (_, at) => ({ id: FIRST + at, level: 1, label: `${at + 1}` })))];
  const tobeRows = () => host.querySelectorAll('[data-testid="assign-tobe-list"] .tree-row[data-para-id]').length;
  const tobeList = () => find("assign-tobe-list");
  /** jsdom은 자리를 재지 않는다 - 선 띠와 두 판은 600px 높이, As-is 첫 문단은 판 안, 먼 To-be 문단 · 끝 표지 · 빈 칸은 판 한참 아래로 둔다(그 밖은 0) */
  const BOXES: Record<string, readonly [number, number]> = { "assign-links": [0, 600], "assign-asis-list": [0, 600], "assign-tobe-list": [0, 600], "assign-para-101": [100, 129], [`assign-para-${FAR}`]: [5000, 5029], "assign-tobe-more": [9000, 9087] };
  const FAR_SPACE = [3000, 4900] as const;
  const placeRows = () =>
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [top, bottom] = this.hasAttribute("data-space-to") ? FAR_SPACE : (BOXES[this.getAttribute("data-testid") ?? ""] ?? [0, 0]);
      return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
    });
  /** 선 띠는 rAF 한 번에 잰다 */
  const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  beforeEach(() => {
    // jsdom에는 IntersectionObserver가 없다 - 끝 표지가 보이지 않는 것으로 둔다(굴려 붙이기는 일어나지 않는다)
    vi.stubGlobal("IntersectionObserver", class {
      observe() {}
      disconnect() {}
    });
    serveSides(ASIS, LONG_TOBE);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not draw down to the first suggestion when suggestions arrive - only the first page", async () => {
    api.getRecommendations.mockResolvedValue(suggest([FAR]));
    await mount();
    await click("assign-para-101");
    await flush();

    // 추천은 왔고 첫 카드가 Enter가 갈 곳으로 보인다 - 그래도 사람이 가리키지 않았으니 그 줄까지 그리지 않는다
    expect(find("assign-recommend-enter")).not.toBeNull();
    expect(find(`assign-para-${FAR}`)).toBeNull();
    expect(tobeRows()).toBeLessThanOrEqual(120);
  });

  it("draws down to a suggestion once the person points at it - a number key, then ↓ to the next card", async () => {
    api.getRecommendations.mockResolvedValue(suggest([FAR, FARTHER]));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find(`assign-para-${FAR}`)).toBeNull();

    await press("Digit1", "1");
    await flush();
    expect(find(`assign-para-${FAR}`)).not.toBeNull();
    expect(find(`assign-para-${FARTHER}`)).toBeNull();

    // ↓는 가리킨 카드에서 다음 카드로
    await press("ArrowDown", "ArrowDown");
    await flush();
    expect(find(`assign-para-${FARTHER}`)).not.toBeNull();
  });

  it("draws one page around a far row and leaves the rows between as a space - not everything down to it", async () => {
    api.getRecommendations.mockResolvedValue(suggest([FAR]));
    await mount();
    await click("assign-para-101");
    await flush();
    await press("Digit1", "1");
    await flush();

    // 앞 한 묶음 + 가리킨 줄 둘레 한 묶음 - 그 사이(151번째 문단)는 그리지 않는다
    expect(find(`assign-para-${FAR}`)).not.toBeNull();
    expect(find(`assign-para-${FIRST}`)).not.toBeNull();
    expect(find(`assign-para-${FIRST + 150}`)).toBeNull();
    expect(tobeRows()).toBeLessThanOrEqual(240);
    const space = tobeList()?.querySelector<HTMLElement>("[data-space-to]");
    expect(space?.dataset.spaceFrom).toBe("120");
    // 빈 칸 뒤 구간은 문서 머리를 한 번 더 그린다 - 제자리 머리(맨 위)는 그대로
    expect(find("assign-doc-carried-60")).not.toBeNull();
    expect(find("assign-doc-60")).not.toBeNull();
  });

  it("counts a suggestion inside a space above the view as ↑, not ↓ - the space holds a mark where the row would be", async () => {
    const MID = FIRST + 300; // 앞 한 묶음과 가리킨 FARTHER 둘레 사이 - 그리지 않는 구간
    const boxes = placeRows();
    api.getRecommendations.mockResolvedValue(suggest([FARTHER, MID]));
    await mount();
    await click("assign-para-101");
    await flush();
    await press("Digit1", "1");
    await flush();
    expect(find(`assign-para-${MID}`)).toBeNull();
    const mark = tobeList()?.querySelector<HTMLElement>(`[data-space-mark="n${MID}"]`);
    expect(mark).not.toBeNull();

    // 그 표지가 판 위로 벗어나 있다(To-be를 아래로 굴린 뒤) - 선 띠는 그 추천을 위로 센다
    boxes.mockImplementation(function (this: Element) {
      const testId = this.getAttribute("data-testid") ?? "";
      // 가리킨 FARTHER는 판 안에 보인다
      const [top, bottom] = this === mark ? [-500, -471] : testId === `assign-para-${FARTHER}` ? [300, 329] : this.hasAttribute("data-space-to") ? FAR_SPACE : (BOXES[testId] ?? [0, 0]);
      return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
    });
    tobeList()?.dispatchEvent(new Event("scroll"));
    await nextFrame();
    expect(find("assign-links-up")?.dataset.count).toBe("1");
  });

  it("follows the cursor to where it was sent even when that row was not drawn yet (J)", async () => {
    placeRows();
    api.getBundleMappings.mockResolvedValue(mappings(5, PARA_IDS.map((id) => (id === 102 ? sentTo(102, { kind: "paragraph", paragraph_id: FAR }) : unassigned(id)))));
    await mount();
    await click("assign-para-101");
    await flush();
    expect(find(`assign-para-${FAR}`)).toBeNull();

    await press("KeyJ", "j");
    await flush();

    expect(cursor()).toBe(102);
    expect(find(`assign-para-${FAR}`)).not.toBeNull();
    // 따라 굴리기가 그 줄을 찾아 판 가운데로 굴렸다
    expect(tobeList()?.scrollTop).toBeGreaterThan(0);
  });

  it("the ↓ n chip reaches a row that was not drawn yet in one press", async () => {
    placeRows();
    api.getRecommendations.mockResolvedValue(suggest([FAR]));
    await mount();
    await click("assign-para-101");
    await flush();
    await nextFrame();
    const down = find("assign-links-down");
    expect(down?.dataset.count).toBe("1");
    expect(find(`assign-para-${FAR}`)).toBeNull();

    await click("assign-links-down");

    expect(find(`assign-para-${FAR}`)).not.toBeNull();
    // 칩은 고르거나 펼치지 않고 굴리기만 한다 - 굴림은 그 줄(5000~5029)을 600px 판 가운데로
    expect(tobeList()?.scrollTop).toBe(Math.round(5014.5 - 300));
    expect(find(`assign-para-${FAR}`)?.hasAttribute("data-picked")).toBe(false);
  });
});
