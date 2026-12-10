// 배정 화면을 jsdom에 그려 가짜 API로 흐름을 본다 - 보낸 것만 화면이 먼저(K2), 거절은 그 칩만 되돌리고 뒤의 명령은 이어 간다,
// revision 어긋남은 세 읽기를 다시 하고 이어 보낸다(K1 · N9-R12), 여러 개 D는 요청 하나, 입력 칸에서는 글쇠가 듣지 않는다.
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssignBoard } from "@/components/assign/assign-board";
import { listToasts } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { setRightFolded } from "@/lib/assign-layout";
import { setPreviewDock, setPreviewSplit } from "@/lib/preview-layout";
import { clearTobePlaces } from "@/lib/use-tobe-places";
import type { AsisDocument, GroupState, MappingOp, MappingRow, Mappings, MappingWrite, Recommendations, ResolvedTarget, TobeDocument } from "@/lib/api-assign";
import type { Bundle } from "@/lib/api-bundles";
import { clearBundleStore, putBundle, readBundleRevision } from "@/lib/bundle-store";
import { LangProvider } from "@/lib/i18n";
import type { RecentAiJobs } from "@/lib/api-ai";
import { AI_RANK_WAIT_MS } from "@/lib/suggest-model";
import { pokeAiJobs, useAiJobsPolling } from "@/lib/use-ai-jobs";

// 보낸 뒤 넘어가기(사용자 요청 2026-12-06)의 머묾 - 시험에서는 짧게 두고 waitAdvance로 지나 보낸다(시간 · 글쇠 판정 자체는 lib/advance-motion.test.ts)
const dwell = vi.hoisted(() => ({ ms: 1 }));
vi.mock("@/lib/advance-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/advance-motion")>();
  // 넘어온 뒤 잠깐(arrive)도 길게 - 붐빌 때 180ms가 단언 전에 지나 버렸다
  return { ...actual, ADVANCE_ARRIVE_MS: 60_000, readAdvanceDwell: (input: Parameters<typeof actual.readAdvanceDwell>[0]) => (actual.readAdvanceDwell(input) === null ? null : dwell.ms) };
});

const api = vi.hoisted(() => ({
  getBundleAsis: vi.fn(),
  getBundleTobe: vi.fn(),
  getBundleMappings: vi.fn(),
  getTobeNodeLines: vi.fn(),
  saveMappings: vi.fn(),
  undoMappings: vi.fn(),
  listJustificationPhrases: vi.fn(),
  listBundleJustifications: vi.fn(),
  replaceJustifications: vi.fn(),
  getRecommendations: vi.fn(),
  getMappingCompare: vi.fn(),
  getTobePlaces: vi.fn(),
}));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));
// 상단 바 AI 작업 목록 - AI 순위 도착은 이 목록의 묶음 지문이 바뀌어 추천을 다시 묻는 것으로 온다(폴러를 켠 시험에서만 불린다)
const aiApi = vi.hoisted(() => ({ getRecentAiJobs: vi.fn() }));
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
  progress: { groups: 3, assigned: 0 }, updated_at: "2026-12-04T09:00:00+09:00", default_justification: "Restructured into WI by task.", members: [], revision: 5, can_manage_members: true, can_delete: true, n_documents: 0, n_mappings: 0,
};
const line = (id: number, text: string) => ({ id, kind: "sentence" as const, lang: "en" as const, text, number: null, icon_tokens: [], block_seq: id, xml_path: "" });
const ASIS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-QA-0101", version: "1.0", title: "Balance use", last_edit_id: null, tables: [],
    groups: [101, 102, 103, 104, 105, 106].map((id, index) => ({ id, key: `7.${index + 1}`, heading_text: `Synthetic step ${index + 1}`, n_content_lines: 2, lines: [line(id * 10, `7.${index + 1} Synthetic step.`), line(id * 10 + 1, "Second line.")] })),
  },
];
const TOBE: TobeDocument[] = [
  {
    id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI",
    nodes: [
      { id: 1, parent_id: null, path: "ch2", level: "chapter", label: "Chapter 2", title: "Weighing", title_fallback: false, is_section: false, n_lines: 0, head_text: "" },
      { id: 2, parent_id: 1, path: "ch2/2.1", level: "step", label: "2.1", title: "Record", title_fallback: false, is_section: true, n_lines: 2, head_text: "Record the weight." },
      { id: 3, parent_id: 2, path: "ch2/2.1/A", level: "line", label: "A", title: "", title_fallback: false, is_section: false, n_lines: 1, head_text: "" },
      { id: 4, parent_id: null, path: "ch3", level: "chapter", label: "Chapter 3", title: "Cleanup", title_fallback: false, is_section: true, n_lines: 1, head_text: "" },
    ],
  },
];
const GROUP_IDS = ASIS[0].groups.map((group) => group.id);

const unassigned = (id: number): GroupState => ({ id, document_id: 1, state: "unassigned", targets: [], line_targets: null });
const sentTo = (id: number, target: Omit<ResolvedTarget, "via" | "mapping_id">): GroupState => ({ id, document_id: 1, state: "assigned", targets: [{ ...target, via: "group", mapping_id: id * 2 }], line_targets: null });
const mappings = (revision: number, groups: GroupState[] = GROUP_IDS.map(unassigned)): Mappings => ({
  revision, rows: [], documents: [{ id: 1, targets: [] }], groups, axis_undecided_asis: 0, unnamed_icons: 0,
  progress: { groups: groups.length, assigned: groups.filter((group) => group.state === "assigned").length, split: 0, partial: 0, unassigned: groups.filter((group) => group.state === "unassigned").length },
});
const row = (groupId: number, nodeId: number | null): MappingRow => ({
  id: groupId * 2, source_kind: "group", source_id: groupId, target_kind: nodeId === null ? "deleted" : "node", target_node_id: nodeId, position: 0, justification_extra: "", change_summary: "",
  unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: null,
});
/** 저장 요청 하나에 서버가 줄 법한 응답 - 보낸 묶음마다 그 대상으로 */
function answer(revision: number, ops: MappingOp[]): MappingWrite {
  const op = ops[0];
  if (op.op !== "set") throw new Error("the fake server only answers set");
  const target = op.targets[0];
  const nodeId = target.kind === "node" ? target.node_id : null;
  return {
    revision: revision + 1, changed: true, rows_deleted: [], documents: [], unchanged: {},
    rows_changed: op.sources.map((source) => row(source.id, nodeId)),
    groups: op.sources.map((source) => sentTo(source.id, { kind: target.kind, node_id: nodeId })),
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

/** 묶음마다 같은 후보 목록(섹션 마디 id 차례)을 주는 추천 응답 */
const suggest = (nodeIds: number[]): Recommendations => ({
  items: GROUP_IDS.map((group_id) => ({ group_id, candidates: nodeIds.map((node_id) => ({ node_id, basis: ["text" as const] })), deleted_hint: false, ai_pending: false })),
  axis_relaxed: false,
  ai: { state: "off" },
});

/** AI 순위를 기다리는 추천 응답 - 글 후보는 왔고, waiting의 묶음은 서버가 AI 작업이 대기 · 실행 중이라고 한다(items[].ai_pending, P4) */
const waitForAi = (nodeIds: number[], waiting: number[]): Recommendations => ({
  ...suggest(nodeIds),
  items: suggest(nodeIds).items.map((item) => ({ ...item, ai_pending: waiting.includes(item.group_id) })),
  ai: { state: "pending" },
});
/** AI 순위가 온 뒤의 응답 - AI 꼬리표 후보(2)가 앞 */
const rankedByAi = (): Recommendations => ({
  items: GROUP_IDS.map((group_id) => ({ group_id, candidates: [{ node_id: 2, basis: ["ai", "text"] }, { node_id: 4, basis: ["text"] }], deleted_hint: false, ai_pending: false })),
  axis_relaxed: false,
  ai: { state: "ready" },
});
/** 상단 바 AI 작업 목록 - 이 묶음의 섹션 순위 요청 하나 */
const aiJobs = ({ queued, done }: { queued: number; done: number }): RecentAiJobs => ({
  server_time: "2026-12-05T09:00:00+09:00",
  requests: [
    {
      request_id: "r1", bundle_id: BUNDLE_ID, bundle_code: "BND-0007", bundle_title: "SYNTHETIC", kind: "section_rank", bundles: 1, total: 1, paragraphs: 1,
      jobs: { queued, running: 0, done, failed: 0, stale: 0, cancelled: 0 }, error_counts: {}, background: false, requested_by_me: true,
      created_at: "2026-12-05T09:00:00+09:00", started_at: null, finished_at: done > 0 ? "2026-12-05T09:00:05+09:00" : null,
    },
  ],
});

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const chip = (groupId: number) => {
  const el = find(`assign-group-${groupId}-chip`);
  // 미배정 묶음은 칩을 그리지 않는다(D7, 사용자 결정 2026-12-05) - 줄의 서버 상태로 읽는다
  if (el === null) return { tone: find(`assign-group-${groupId}`)?.dataset.state === "unassigned" ? "unassigned" : undefined, text: "", isPending: false };
  return { tone: el.dataset.tone, text: el.textContent?.trim(), isPending: el.dataset.pending !== undefined };
};
const cursor = () => Number(host.querySelector<HTMLElement>("[data-cursor]")?.dataset.testid?.replace("assign-group-", ""));
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});
const click = (testId: string, init: MouseEventInit = {}) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })));
const press = (code: string, key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }));
  });
const saveCalls = () => api.saveMappings.mock.calls.map(([, body]) => body as { revision: number; ops: MappingOp[] });
/** 글쇠로 보낸 뒤 머묾이 지나 다음 미배정으로 넘어가기를 기다린다(사용자 요청 2026-12-06 - 전에는 보내는 즉시 옮겼다) */
const waitAdvance = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, dwell.ms + 5));
  });

async function mount(group: string | null = null, doc: string | null = null) {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AssignBoard, { bundleId: BUNDLE_ID, start: { group, doc } })));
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
    root.render(createElement(LangProvider, null, createElement(AiJobsPoller), createElement(AssignBoard, { bundleId: BUNDLE_ID, start: { group: null, doc: null } })));
  });
  await flush();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  dwell.ms = 1;
  for (const mock of Object.values(api)) mock.mockReset();
  api.getBundleAsis.mockResolvedValue({ documents: ASIS });
  api.getBundleTobe.mockResolvedValue({ documents: TOBE });
  api.getBundleMappings.mockResolvedValue(mappings(5));
  api.listJustificationPhrases.mockResolvedValue({ phrases: [] });
  api.listBundleJustifications.mockResolvedValue({ items: [], revision: 5 });
  api.getRecommendations.mockResolvedValue(suggest([])); // 기본은 추천 없음 - 나무에서 고르는 길
  // 섹션을 고르면 그 글이 저절로 열린다(P3) - 기본은 빈 글
  api.getTobeNodeLines.mockResolvedValue({ node_id: 0, lines: [] });
  // To-be 원본의 자리 · 자동 번호(서버가 읽을 때 셈한 값) - 2.1은 머리 칸 · 글 칸, Chapter 3은 글 칸 하나, 2.1 머리 칸에 자동 번호
  api.getTobePlaces.mockResolvedValue({
    document_id: 50,
    places: [{ node_id: 2, xml_paths: ["document/body/tbl[2]/tr[4]/tc[1]", "document/body/tbl[2]/tr[5]/tc[1]"] }, { node_id: 4, xml_paths: ["document/body/tbl[3]/tr[3]/tc[1]"] }],
    numbers: [{ xml_path: "document/body/tbl[2]/tr[4]/tc[1]", number: "2.1." }],
    line_paths: [],
  });
  api.saveMappings.mockImplementation(async (_bundleId: number, body: { revision: number; ops: MappingOp[] }) => answer(body.revision, body.ops));
  clearBundleStore();
  clearTobePlaces();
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

describe("AssignBoard", () => {
  it("paints from the three reads sent side by side and hides line nodes", async () => {
    await mount();

    expect([api.getBundleAsis, api.getBundleTobe, api.getBundleMappings].map((mock) => mock.mock.calls.length)).toEqual([1, 1, 1]);
    expect(GROUP_IDS.map((id) => chip(id).tone)).toEqual(Array(6).fill("unassigned"));
    expect(find("assign-progress-unassigned")?.textContent).toContain("6");
    expect(find("assign-doc-1-progress")?.textContent).toBe("0 / 6");
    expect([find("assign-node-2"), find("assign-node-3")].map((el) => el !== null)).toEqual([true, false]); // 줄 마디 A는 숨긴다
    expect(find("assign-panel-empty")).not.toBeNull();
    expect(find("assign-recommend-empty")).toBeNull(); // 고른 묶음이 없으면 판 전체가 빈 화면이다
  });

  it("opens with the group named in the address picked and scrolled to (Go from the export screen)", async () => {
    await mount("102");

    expect(cursor()).toBe(102);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("opens an As-is document from the address on its first group, its head scrolled to the top (Documents row)", async () => {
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
    expect(find("assign-tobe-doc-50")?.getAttribute("aria-expanded")).toBe("true");
    expect(scrolled.mock.contexts.at(-1)).toBe(find("assign-tobe-doc-50"));
    expect(scrolled.mock.calls.at(-1)).toEqual([{ block: "start" }]);
  });

  it("Enter shows the picked target and moves on before the answer, then draws what the server resolved", async () => {
    // N9-AC1 · K2: 보낸 묶음의 칩과 커서 이동은 응답 전에, 진행 수는 응답으로
    await mount();
    const pending = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(pending.promise);
    await click("assign-group-101");
    await click("assign-node-2");
    expect(find("assign-picked-node")?.textContent).toContain("WI-QA-0201 › Chapter 2 › 2.1");

    await press("Enter", "Enter");
    await waitAdvance();

    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "human" }] }]);
    expect(chip(101)).toEqual({ tone: "node", text: "Chapter 2 › 2.1", isPending: true });
    expect(cursor()).toBe(102); // 다음 미배정으로
    expect(find("assign-progress-assigned")?.textContent).toContain("0"); // 진행 수는 아직 서버 값

    await act(async () => pending.resolve(answer(5, saveCalls()[0].ops)));
    await flush();

    expect(chip(101)).toEqual({ tone: "node", text: "Chapter 2 › 2.1", isPending: false });
    expect(find("assign-progress-assigned")?.textContent).toContain("1");
    expect(find("assign-node-2-count")?.textContent).toBe("1");
    expect(readBundleRevision(BUNDLE_ID)).toBe(6);
  });

  it("a To-be group sits closed in its section's text, opens on its dot, and is picked and sent like a section (G1)", async () => {
    // Arrange - 2.1의 글: 제 줄 하나 + 묶음 A의 줄 하나(서버는 줄마다 바로 든 마디를 node_id로 보낸다)
    const tline = (id: number, nodeId: number, text: string) => ({ id, node_id: nodeId, lang: "en", kind: "cell", text, icon_tokens: [] });
    api.getTobeNodeLines.mockResolvedValue({ node_id: 2, lines: [tline(201, 2, "Record the weight."), tline(202, 3, "Write it in the logbook.")] });
    await mount();
    await click("assign-group-101");
    await click("assign-node-2"); // 섹션을 고르면 그 글이 저절로 열린다
    await flush();

    // Assert - 섹션 줄에 흐린 묶음 수, 글 안에 접힌 묶음 줄(열쇠), 묶음의 줄은 아직 없다
    expect(find("assign-node-2-groups")?.textContent).toBe("Groups: 1");
    expect(find("assign-node-3")?.dataset.group).toBe("");
    expect(find("assign-node-3")?.querySelector(".tree-no")?.textContent).toBe("A");
    expect([find("assign-tobe-line-201"), find("assign-tobe-line-202")].map((el) => el !== null)).toEqual([true, false]);

    // Act - 점을 누르면 묶음의 줄이 펼쳐진다
    await click("assign-node-3-toggle");
    expect(find("assign-tobe-line-202")?.dataset.inGroup).toBe("");

    // Act - 묶음 줄을 누르면 고른 섹션이 되고(섹션 글은 열린 채), Enter가 그 묶음으로 보낸다
    await click("assign-node-3");
    expect(find("assign-node-3")?.dataset.picked).toBe("");
    expect(find("assign-node-2-lines")).not.toBeNull();
    expect(find("assign-picked-node")?.textContent).toContain("WI-QA-0201 › Chapter 2 › 2.1 › A");
    await press("Enter", "Enter");
    await waitAdvance();

    expect(saveCalls()).toEqual([{ revision: 5, ops: [{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 3 }], origin: "human" }] }]);
    expect(chip(101).text).toBe("Chapter 2 › 2.1 › A");
    expect(find("assign-node-3-count")?.textContent).toBe("1");
  });

  it("the next unassigned group skips what was just sent while its answer is still out", async () => {
    await mount();
    const first = defer<MappingWrite>();
    api.saveMappings.mockReturnValueOnce(first.promise);
    await click("assign-group-102");
    await click("assign-node-2");
    await click("assign-do-assign"); // 102를 단추로 보낸다 - 그 자리에 머물고 답은 아직 오지 않았다
    await click("assign-group-101");
    await click("assign-node-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다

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

  it("Enter marks the sent group and its card for a moment, then moves on with a smooth scroll (사용자 요청 2026-12-06)", async () => {
    // Arrange - 머묾은 넉넉히(전체 시험이 붐빌 때 40ms는 단언 전에 지나 버렸다)
    dwell.ms = 600;
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");

    // Act
    await press("Enter", "Enter");
    await flush();

    // Assert - 머무는 동안: 보낸 줄에 확정 표시 · ✓, 보낸 곳 카드에 확정 표시, 판은 dwell, 커서는 그대로
    expect(find("assign-group-101")?.dataset.confirmed).toBe("");
    expect(find("assign-group-101-confirmed")).not.toBeNull();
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
    await click("assign-group-102");
    await click("assign-node-2");
    await press("Enter", "Enter");

    // Act
    await press("KeyK", "k");
    await waitAdvance();

    // Assert
    expect(cursor()).toBe(101);
    expect(find("assign-board")?.dataset.advance).toBeUndefined();

    // 다시 Enter - 바로 다음 미배정(104)으로 가기만 하고, 그 묶음에는 보내지 않는다(두 번 보내기 방지)
    dwell.ms = 10_000;
    await click("assign-group-103");
    await click("assign-node-4");
    await press("Enter", "Enter");
    await press("Enter", "Enter");
    await flush();
    expect(cursor()).toBe(104);
    expect(saveCalls().map((call) => (call.ops[0] as { sources: { id: number }[] }).sources[0].id)).toEqual([102, 103]);
  });

  it("a section clicked while it waits belongs to the next group - the move happens at once and Enter sends there", async () => {
    dwell.ms = 10_000;
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");
    await press("Enter", "Enter");

    await click("assign-node-4");
    await press("Enter", "Enter");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([
      { op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "human" },
      { op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "node", node_id: 4 }], origin: "human" },
    ]);
  });

  it("a button send stays and does not wait to move", async () => {
    dwell.ms = 10_000;
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");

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
    await click("assign-group-101");
    await click("assign-node-2");
    await press("Enter", "Enter"); // 101을 보내고 102로
    await waitAdvance();
    await click("assign-node-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다
    await press("Enter", "Enter"); // 102도 보낸다 - 줄에 선다

    await act(async () => refused.reject(ruleError(422, "delete_with_target")));
    await flush();

    expect(chip(101)).toEqual({ tone: "unassigned", text: "", isPending: false });
    expect(listToasts()[0]?.text).toBe("Deleted or N/A cannot be combined with another target.");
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
    api.getBundleMappings.mockResolvedValue(mappings(9, GROUP_IDS.map((id) => (id === 103 ? sentTo(id, { kind: "node", node_id: 4 }) : unassigned(id)))));
    await click("assign-group-101");
    await click("assign-node-2");

    await press("Enter", "Enter");
    await flush();
    await flush();

    expect([api.getBundleAsis, api.getBundleTobe, api.getBundleMappings].map((mock) => mock.mock.calls.length)).toEqual([2, 2, 2]);
    expect(listToasts()[0]?.text).toBe("Someone else changed this bundle. Reloaded.");
    expect(saveCalls().map((call) => call.revision)).toEqual([5, 9]);
    expect(saveCalls()[1].ops).toEqual(saveCalls()[0].ops);
    expect([chip(101).text, chip(103).text]).toEqual(["Chapter 2 › 2.1", "Chapter 3"]);
    expect(chip(101).isPending).toBe(false);
  });

  it("a send that cannot reach the server halts the queue until retry", async () => {
    await mount();
    api.saveMappings.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await click("assign-group-101");
    await press("Delete", "Delete");
    await press("KeyJ", "j");
    await press("KeyN", "n");
    await flush();

    expect(find("assign-queue-halted")).not.toBeNull();
    expect(saveCalls()).toHaveLength(1);
    expect([chip(101), chip(102)].map((item) => [item.tone, item.isPending])).toEqual([["deleted", true], ["na", true]]);

    await click("assign-queue-retry");
    await flush();

    expect(saveCalls()).toHaveLength(3);
    expect([chip(101), chip(102)].map((item) => [item.tone, item.isPending])).toEqual([["deleted", false], ["na", false]]);
    expect(find("assign-queue-halted")).toBeNull();
  });

  it("Shift+J picks five groups and D sends them in one save; Ctrl+Z asks the server to undo", async () => {
    // N9-AC4
    await mount();
    await click("assign-group-101");
    for (let step = 0; step < 4; step += 1) await press("KeyJ", "J", { shiftKey: true });
    expect(host.querySelectorAll("[data-selected]")).toHaveLength(5);
    expect(find("assign-panel-count")?.textContent).toBe("Groups picked: 5");
    expect(find("assign-panel-head")?.textContent).toContain("7.1"); // 머리는 고른 것 가운데 첫 묶음

    await press("Delete", "Delete");
    await flush();

    expect(saveCalls()).toHaveLength(1);
    expect((saveCalls()[0].ops[0] as { sources: { id: number }[] }).sources.map((source) => source.id)).toEqual([101, 102, 103, 104, 105]);
    expect([101, 105, 106].map((id) => chip(id).tone)).toEqual(["deleted", "deleted", "unassigned"]);
    expect(cursor()).toBe(105); // D는 그 자리에 둔다

    api.undoMappings.mockResolvedValue({ revision: 7, changed: true, rows_changed: [], rows_deleted: [202, 204, 206, 208, 210], documents: [], groups: [101, 102, 103, 104, 105].map(unassigned) });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 6);
    expect(GROUP_IDS.map((id) => chip(id).tone)).toEqual(Array(6).fill("unassigned"));
  });

  it("reads this bundle's justifications again whenever the mapping revision moves, not only after a write that carries one", async () => {
    await mount();
    const before = api.listBundleJustifications.mock.calls.length;
    await click("assign-group-101");
    await click("assign-node-2");

    await press("Enter", "Enter");
    await waitAdvance();
    await flush();

    expect(api.listBundleJustifications.mock.calls.length).toBe(before + 1);
  });

  it("drops the Batch justification result line once the revision moves on (Ctrl+Z)", async () => {
    api.listBundleJustifications.mockResolvedValue({ items: [{ text: "Old.", rows: 1, groups: 1 }], revision: 5 });
    api.replaceJustifications.mockResolvedValue({ revision: 6, changed: true, rows_changed: [{ ...row(101, 2), justification_extra: "New." }], rows_deleted: [], documents: [], groups: [], unchanged: {} });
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

    api.undoMappings.mockResolvedValue({ revision: 7, changed: true, rows_changed: [], rows_deleted: [], documents: [], groups: [], unchanged: {} });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(api.undoMappings).toHaveBeenCalledWith(BUNDLE_ID, 6);
    expect(find("assign-batch-just-result")).toBeNull();
  });

  it("Ctrl+Enter adds a second target and clicking Assign stays on the group", async () => {
    // N9-AC5 · R11: 클릭으로 보냈으면 그 자리에 둔다
    await mount();
    await click("assign-group-102");
    await click("assign-node-2");
    await click("assign-do-assign");
    await flush();
    expect(cursor()).toBe(102);

    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, changed: true, rows_changed: [], rows_deleted: [], documents: [],
      groups: [{ id: 102, document_id: 1, state: "assigned", line_targets: null, targets: [{ kind: "node", node_id: 2, via: "group", mapping_id: 204 }, { kind: "node", node_id: 4, via: "group", mapping_id: 205 }] }],
    }));
    await click("assign-node-4");
    await press("Enter", "Enter", { ctrlKey: true });
    await flush();

    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "add", targets: [{ kind: "node", node_id: 4 }] });
    expect(chip(102).text).toBe("2.1+1");
    expect(cursor()).toBe(102);
  });

  it("→ opens the group, a clicked line is sent on its own, and Enter then stays in the group", async () => {
    // N9-R9 · AC3: 줄을 고르면 그 줄 자신의 대상을 정한다 - 묶음 상태는 서버가 Split로 돌려준다
    await mount();
    await click("assign-group-101");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-group-101-lines")).not.toBeNull();
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, changed: true, rows_changed: [], rows_deleted: [], documents: [],
      groups: [{ id: 101, document_id: 1, state: "split", targets: [], line_targets: { 1010: [], 1011: [{ kind: "node", node_id: 4, via: "line", mapping_id: 9 }] } }],
    }));
    // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07) - 첫 누르기는 묶음 그대로, 누른 줄과 묶음 줄이 반짝이고 겨눈 줄에 "한 번 더" 글
    await click("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.flash).toBe("");
    expect(find("assign-group-101")?.dataset.flash).toBe("");
    expect(find("assign-line-1011")?.dataset.armed).toBe("");
    expect(find("assign-line-1011-armed")?.textContent).toBe("Click again to pick only this line");
    expect(find("assign-line-1011")?.dataset.selected).toBeUndefined();
    await click("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.selected).toBe("");
    expect(find("assign-line-1011-armed")).toBeNull();
    await click("assign-node-4");

    await press("Enter", "Enter");
    await flush();

    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "line", id: 1011 }] });
    expect(chip(101).tone).toBe("split");
    expect(find("assign-line-1011-chip")?.textContent).toContain("Chapter 3");
    expect(find("assign-line-1010-chip")).toBeNull();
    expect(cursor()).toBe(101);
    expect(find("assign-progress-split")?.textContent).toContain("1");
  });

  it("with one line picked the state pill draws that line's targets, not the group's Split", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [{ id: 101, document_id: 1, state: "split", targets: [], line_targets: { 1010: [], 1011: [{ kind: "node", node_id: 4, via: "line", mapping_id: 9 }] } }, ...[102, 103, 104, 105, 106].map(unassigned)]));
    await mount();
    await click("assign-group-101");
    expect(find("assign-panel-state")?.dataset.state).toBe("split");

    // 고른 묶음의 줄은 저절로 열려 있다(사용자 요청 2026-12-05 P3 - 전에는 점으로 열었다, 지금 점을 누르면 닫힌다)
    await click("assign-line-1011");
    expect(find("assign-panel-state")?.dataset.state).toBe("split"); // 첫 누르기는 묶음 그대로(사용자 요청 2026-12-07)
    await click("assign-line-1011");
    expect(find("assign-panel-state")?.dataset.state).toBe("assigned");
    expect(find("assign-panel-state")?.textContent).toBe("→ 1 section");
    await click("assign-line-1010");
    expect(find("assign-panel-state")?.dataset.state).toBe("unassigned"); // 줄을 고른 동안 같은 묶음의 다른 줄은 한 번에 옮겨 간다(사용자 요청 2026-12-08)
    await click("assign-line-1010");
    expect(find("assign-panel-state")?.dataset.state).toBe("unassigned"); // 골라 둔 줄을 다시 눌러도 그 줄 그대로
  });

  it("moving to another group lets go of the tree pick, unless the Preview shows only the To-be (사용자 요청 2026-12-07)", async () => {
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");
    expect(find("assign-node-2")?.dataset.picked).toBe("");

    await press("KeyJ", "j");
    expect(find("assign-node-2")?.dataset.picked).toBeUndefined();

    await click("assign-node-2");
    await press("KeyO", "o");
    await press("KeyO", "O", { shiftKey: true });
    await press("KeyO", "O", { shiftKey: true });
    expect(find("assign-preview")?.dataset.mode).toBe("tobe");
    await press("KeyJ", "j");
    expect(find("assign-node-2")?.dataset.picked).toBe("");
  });

  it("Esc clears the find text even when the focus is out of the find bar", async () => {
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(find("assign-group-101")).toBeNull();

    await press("Escape", "Escape");
    await flush();

    expect(input.value).toBe("");
    expect(find("assign-group-101")).not.toBeNull();
  });

  it("F after Shift+/ turned the scope and Esc emptied the bar seeds the To-be section picked last, not the picked As-is line", async () => {
    await mount();
    const input = find("assign-tree-search") as HTMLInputElement;
    const scope = () => host.querySelector('.asg-scope [aria-pressed="true"]')?.getAttribute("data-testid");
    await click("assign-group-101");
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

    await click("assign-node-2", { detail: 1 });
    expect(find("assign-node-2")?.dataset.picked).toBe("");
    await press("KeyF", "f");
    await flush();

    expect(input.value).toBe("Record");
  });

  it("a press on the picked group folds its lines and the next one opens them again", async () => {
    await mount();
    await click("assign-group-101", { detail: 1 });
    expect(find("assign-group-101-lines")).not.toBeNull();

    await click("assign-group-101", { detail: 1 });
    await flush();
    expect(find("assign-group-101-lines")).toBeNull();

    await click("assign-group-101", { detail: 1 });
    await flush();
    expect(find("assign-group-101-lines")).not.toBeNull();
  });

  it("a double-click picks a line that was not picked, and opens the As-is Preview only on a picked line", async () => {
    const doubleClick = async (testId: string) => {
      await click(testId, { detail: 1 });
      await click(testId, { detail: 2 });
      await act(async () => find(testId)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    };
    await mount();
    await click("assign-group-101");

    await doubleClick("assign-line-1011");
    expect(find("assign-line-1011")?.dataset.selected).toBe("");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("false");

    await doubleClick("assign-line-1011");
    expect(find("assign-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(find("assign-preview")?.dataset.mode).toBe("asis");
    expect(saveCalls()).toEqual([]);
  });

  it("with several groups picked the note stands alone, not under the Sent to head", async () => {
    await mount();
    await click("assign-group-101");
    await press("KeyJ", "J", { shiftKey: true });
    expect(find("assign-targets-many")).not.toBeNull();
    expect(find("assign-targets-many")?.closest(".asg-isec")).toBeNull();
    expect(host.querySelector('.asg-ish[data-tone="sent"]')).toBeNull();
  });

  it("the group text box draws the first 20 lines of a long group and counts the rest", async () => {
    const long = { id: 101, key: "7.1", heading_text: "Long table", n_content_lines: 25, lines: Array.from({ length: 25 }, (_, i) => line(5000 + i, `Row ${i + 1}`)) };
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...ASIS[0], groups: [long, ...ASIS[0].groups.slice(1)] }] });
    await mount();
    await click("assign-group-101");

    expect(find("assign-panel-text")?.querySelectorAll("p:not([data-testid])")).toHaveLength(20);
    expect(find("assign-panel-text-more")?.textContent).toBe("+ 5 more");
  });

  it("keys do nothing while typing, and Enter needs a section", async () => {
    await mount();
    await click("assign-group-101");
    const search = find("assign-tree-search") as HTMLInputElement;

    await press("KeyJ", "j", {}, search);
    await press("Delete", "Delete", {}, search);
    expect([cursor(), saveCalls().length]).toEqual([101, 0]);

    await press("Enter", "Enter"); // 고른 섹션도 추천도 없다
    expect(saveCalls()).toHaveLength(0);
    expect(listToasts()[0]?.text).toBe("Pick a section in the To-be tree first.");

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
    expect(find("assign-group-102")).not.toBeNull();
    expect(find("assign-group-101")).toBeNull();
    expect(find("assign-asis-gap-101")?.dataset.count).toBe("1");
    expect(find("assign-asis-gap-103")?.dataset.count).toBe("4");
    expect(find("assign-tobe-gap-4")?.dataset.count).toBe("1");
    expect(find("assign-search-exact")?.dataset.count).toBe("3");
    // 판 머리의 수 - 좁은 창(1280 아래)은 짧은 꼴(CSS가 고른다)
    expect([...host.querySelectorAll(".tree-meta-short")].map((meta) => meta.textContent)).toEqual(["1 / 6", "2 / 3"]);
    expect(find("assign-group-102")?.querySelector('mark[data-kind="exact"]')?.textContent).toBe("2");
    // 찾는 동안 섹션 접힘은 듣지 않는다 - 접기 단추도 없다
    expect(find("assign-node-1")).not.toBeNull();
    expect(find("assign-node-1-fold")).toBeNull();

    await press("Enter", "Enter", {}, input);
    expect(cursor()).toBe(102);
    await press("Enter", "Enter", {}, input);
    expect(find("assign-node-1")?.dataset.picked).toBe("");
    await press("Enter", "Enter", { shiftKey: true }, input);
    expect(cursor()).toBe(102);

    // 틈을 누르면 그 자리만 펼친다
    await click("assign-asis-gap-101");
    expect(find("assign-group-101")?.dataset.tone).toBe("opened");
    expect(find("assign-asis-gap-103")).not.toBeNull();

    // 범위 To-be - As-is는 거르지 않는다
    await click("assign-search-scope-tobe");
    expect(find("assign-group-101")?.dataset.tone).toBeUndefined();
    expect(find("assign-tobe-gap-4")).not.toBeNull();
    await click("assign-search-scope-both");

    // In order는 옅은 칠
    await typeSearch("synthetic 3");
    expect([find("assign-search-exact")?.dataset.count, find("assign-search-order")?.dataset.count]).toEqual(["0", "1"]);
    expect([...(find("assign-group-103")?.querySelectorAll("mark") ?? [])].map((mark) => [mark.textContent, mark.dataset.kind])).toEqual([["Synthetic", "order"], ["3", "order"]]);

    await press("Escape", "Escape", {}, input);
    expect(input.value).toBe("");
    expect(find("assign-asis-gap-101")).toBeNull();
    expect(find("assign-search-counts")).toBeNull();
    expect(find("assign-node-1-fold")).not.toBeNull();
    expect(document.activeElement).toBe(find("assign-asis-list"));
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
    expect(find("assign-group-101")?.querySelector("mark")).toBeNull();
    expect(find("assign-group-101-intext")?.textContent).toBe("in text");
    // To-be: 첫 줄 "Record the weight."에서만 맞는다
    await typeSearch("weight");
    expect(find("assign-node-2")?.querySelector("mark")).toBeNull();
    expect(find("assign-node-2-intext")).not.toBeNull();

    // 머리에서 맞으면 꼬리표 없이 칠만
    await typeSearch("7.2");
    expect(find("assign-group-102")?.querySelector('mark[data-kind="exact"]')?.textContent).toBe("7.2");
    expect(find("assign-group-102-intext")).toBeNull();
  });

  it("Shift+J and Shift+click in a filtered view skip the toned parents, so a sent parent group is never picked over", async () => {
    // 7.2 · 7.3은 보낸 위 묶음, 아래 7.2.1 · 7.3.1은 미배정 - Unassigned 거름에서 7.2 · 7.3은 조상 톤으로만 남는다
    const keys = ["7.1", "7.2", "7.2.1", "7.3", "7.3.1", "7.4"];
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...ASIS[0], groups: ASIS[0].groups.map((group, index) => ({ ...group, key: keys[index] })) }] });
    api.getBundleMappings.mockResolvedValue(mappings(5, GROUP_IDS.map((id) => (id === 102 || id === 104 ? sentTo(id, { kind: "node", node_id: 2 }) : unassigned(id)))));
    await mount();
    await click("assign-filter-unassigned");
    expect([find("assign-group-102")?.dataset.tone, find("assign-group-104")?.dataset.tone]).toEqual(["ancestor", "ancestor"]);
    // 거름 보기는 묶음 접힘을 듣지 않는다 - 접기 단추가 없다(거름을 풀면 돌아온다)
    expect(find("assign-group-102-fold")).toBeNull();

    await click("assign-group-101");
    await press("KeyJ", "J", { shiftKey: true });
    await press("KeyJ", "J", { shiftKey: true });
    const selected = () => [...host.querySelectorAll<HTMLElement>("[data-selected]")].map((row) => row.dataset.testid);
    expect(selected()).toEqual(["assign-group-101", "assign-group-103", "assign-group-105"]);

    await click("assign-group-101");
    await click("assign-group-106", { shiftKey: true });
    expect(selected()).toEqual(["assign-group-101", "assign-group-103", "assign-group-105", "assign-group-106"]);
    await click("assign-filter-all");
    expect(find("assign-group-102-fold")).not.toBeNull();
  });

  it("a filter chip uses the same filtered view and shows its pill in the find bar", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    await mount();

    await click("assign-filter-unassigned");
    expect(find("assign-group-101")).toBeNull();
    expect(find("assign-asis-gap-101")?.dataset.count).toBe("1");
    expect(find("assign-search-filter")?.textContent).toContain("Filter · Unassigned");

    await click("assign-search-filter-clear");
    expect(find("assign-search-filter")).toBeNull();
    expect(find("assign-group-101")).not.toBeNull();
  });

  it("waits for the reload after a refused undo, so a late read cannot cover the next save", async () => {
    // 되돌리기 거절(409 undo_conflict) 뒤의 다시 읽기를 줄이 기다린다 - 기다리지 않으면 뒤 저장의 응답 위에 그 앞의 /mappings가 덮인다
    await mount();
    api.undoMappings.mockRejectedValueOnce(ruleError(409, "undo_conflict"));
    const reread = defer<Mappings>();
    api.getBundleMappings.mockReturnValueOnce(reread.promise);
    await click("assign-group-101");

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
    await click("assign-group-101");

    await press("Delete", "Delete");
    await flush();

    expect(saveCalls()[0].revision).toBe(5);
    await press("KeyN", "n");
    await flush();
    expect(saveCalls()[1].revision).toBe(6); // 쓴 뒤에는 응답의 revision
  });

  it("Enter after a mouse click on a panel button assigns instead of pressing that button again", async () => {
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");
    const button = find("assign-do-deleted") as HTMLButtonElement;
    button.focus(); // 마우스로 누르면 브라우저가 단추에 포커스를 둔다
    await act(async () => button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    await flush();
    expect(document.activeElement).not.toBe(button);

    await press("KeyJ", "j", {}, document.activeElement ?? document.body);
    await click("assign-node-2"); // 다른 묶음으로 옮기면 나무에서 고른 섹션이 풀린다(사용자 요청 2026-12-07) - 다시 고른다
    await press("Enter", "Enter", {}, document.activeElement ?? document.body);
    await flush();

    expect(saveCalls().map((call) => [(call.ops[0] as { sources: { id: number }[] }).sources[0].id, (call.ops[0] as { targets: { kind: string }[] }).targets[0].kind])).toEqual([[101, "deleted"], [102, "node"]]);
  });

  it("a held write key sends once, a held move key keeps moving", async () => {
    await mount();
    await click("assign-group-101");
    await click("assign-node-2");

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
    await click("assign-group-103");
    await click("assign-node-4");
    await press("Enter", "Enter");
    await flush();
    await waitAdvance();

    expect(saveCalls()[0].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "group", id: 103 }], targets: [{ kind: "node", node_id: 4 }] });
    expect(cursor()).toBe(104);

    // 문서째: 그 문서의 묶음이 물려받는다 - 서버가 푼 값(via document)을 흐린 칩으로 그린다
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, changed: true, rows_changed: [], rows_deleted: [],
      documents: [{ id: 1, targets: [{ kind: "node", node_id: 1, via: "document", mapping_id: 77 }] }],
      groups: [104, 105].map((id) => ({ id, document_id: 1, state: "assigned", line_targets: null, targets: [{ kind: "node", node_id: 1, via: "document", mapping_id: 77 }] })),
    }));
    await click("assign-node-1");
    await click("assign-doc-1-menu");
    await act(async () => document.querySelector<HTMLElement>('[data-testid="assign-menu-document-1-assign"]')?.click());
    await flush();

    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "set", sources: [{ kind: "document", id: 1 }], targets: [{ kind: "node", node_id: 1 }] });
    const inherited = find("assign-group-104-chip");
    expect([inherited?.dataset.inherited, inherited?.textContent]).toEqual(["document", "Chapter 2from document"]);
    expect(find("assign-doc-1-chip")?.textContent).toContain("Chapter 2");
    expect(find("assign-group-103-chip")?.dataset.inherited).toBeUndefined(); // 따로 보낸 묶음은 자기 칩
  });

  it("a tree pick survives Shift+J: Enter sends every picked group to the picked section, not the head's suggestion", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-group-101");
    await flush();
    await click("assign-node-2");
    await press("KeyJ", "J", { shiftKey: true });
    expect(cursor()).toBe(102);
    expect(find("assign-recommend-enter")).toBeNull(); // Enter는 고른 섹션으로 간다

    await press("Enter", "Enter");

    expect(saveCalls()[0].ops).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }, { kind: "group", id: 102 }], targets: [{ kind: "node", node_id: 2 }], origin: "human" }]);
  });

  it("without a tree pick Enter and 2 twice send to the suggestions as recommended", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();
    expect(api.getRecommendations.mock.calls[0][1]).toEqual({ group_ids: GROUP_IDS, tobe_doc_ids: [], focus_group_id: 101 });
    expect(find("assign-recommend-enter")).not.toBeNull();

    await press("Enter", "Enter");
    await flush();
    await waitAdvance();
    // 숫자 글쇠는 첫 번째가 가리키기, 같은 것 두 번째가 보내기다(사용자 결정 2026-12-05 D20)
    await press("Digit2", "2");
    await press("Digit2", "2");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([
      { op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 4 }], origin: "recommended" },
      { op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "node", node_id: 2 }], origin: "recommended" },
    ]);
  });

  it("an AI-tagged suggestion is sent as ai and the Deleted? chip sends Deleted as ai (N12-R8)", async () => {
    api.getRecommendations.mockResolvedValue({
      items: GROUP_IDS.map((group_id) => ({
        group_id,
        candidates: [{ node_id: 2, basis: ["ai" as const, "text" as const] }, { node_id: 4, basis: ["text" as const] }],
        deleted_hint: group_id === 102,
        ai_pending: false,
      })),
      axis_relaxed: false,
      ai: { state: "ready" },
    });
    await mount();
    await click("assign-group-101");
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
      { op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "ai" },
      { op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "deleted" }], origin: "ai" },
    ]);
  });

  it("a group with a saved target asks for suggestions only on Get suggestions and keeps them while the cursor stays (2026-12-06)", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();
    expect(api.getRecommendations.mock.calls.at(-1)?.[1].group_ids).toEqual(GROUP_IDS.slice(1)); // 보낸 묶음은 덩이에서도 빠진다
    expect([find("assign-recommend"), find("assign-recommend-1"), find("assign-recommend-ask") !== null]).toEqual([null, null, true]);
    await press("Digit1", "1"); // 받기 전에는 1이 아무것도 하지 않는다
    expect([document.querySelector('[data-testid^="assign-node-"][data-pointed]'), saveCalls()]).toEqual([null, []]);

    await click("assign-recommend-ask");
    await flush();

    expect(api.getRecommendations.mock.calls.at(-1)?.[1].group_ids).toEqual(GROUP_IDS);
    expect([find("assign-recommend-1")?.dataset.node, find("assign-recommend-ask")]).toEqual(["4", null]);
    await press("KeyJ", "j");
    await flush();
    await press("KeyK", "k");
    await flush();
    expect([cursor(), find("assign-recommend-1"), find("assign-recommend-ask") !== null]).toEqual([101, null, true]); // 다른 묶음에 갔다 오면 다시 단추
  });

  it("moving within the chunk does not reload the list but tells the server the picked group for the AI job (N12-R6)", async () => {
    api.getRecommendations.mockResolvedValue({ ...suggest([4, 2]), ai: { state: "pending" } });
    await mount();
    await click("assign-group-101");
    await flush();
    expect(api.getRecommendations).toHaveBeenCalledTimes(1);

    await press("KeyJ", "j");
    await flush();

    expect(cursor()).toBe(102);
    expect(api.getRecommendations.mock.calls.map((call) => call[1])).toEqual([
      { group_ids: GROUP_IDS, tobe_doc_ids: [], focus_group_id: 101 },
      { group_ids: [102], tobe_doc_ids: [], focus_group_id: 102 }, // 그 묶음 하나만 - 덩이는 다시 묻지 않는다
    ]);
    expect(find("assign-recommend")?.dataset.loading).toBeUndefined();
  });

  it("while suggestions reload after a save the list is dimmed and only a tree pick is sent", async () => {
    api.getRecommendations.mockResolvedValueOnce(suggest([4]));
    const reload = defer<Recommendations>();
    api.getRecommendations.mockReturnValueOnce(reload.promise);
    await mount();
    await click("assign-group-101");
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

    await click("assign-node-2");
    await press("Enter", "Enter");
    expect(saveCalls()[1].ops[0]).toEqual({ op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "node", node_id: 2 }], origin: "human" });

    await act(async () => reload.resolve(suggest([4])));
    await flush();
    expect(find("assign-recommend")?.dataset.loading).toBeUndefined();
  });

  it("while the AI ranks the picked group the dots wait in place of the list and 1 · Enter · Ctrl+Enter · the buttons send nothing while nothing is picked in the tree, then the AI list comes (P4)", async () => {
    api.getRecommendations.mockResolvedValueOnce(waitForAi([4, 2], [101])).mockResolvedValue(rankedByAi());
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-group-101");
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
    expect(host.querySelector('[data-testid^="assign-node-"][data-pointed]')).toBeNull();

    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 0, done: 1 }));
    await act(async () => pokeAiJobs());
    await flush();

    expect(find("assign-recommend-ai-wait")).toBeNull();
    expect(find("assign-recommend-1-ai")).not.toBeNull();
    await press("Digit1", "1");
    await press("Digit1", "1");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "ai" }]);
  });

  it("while the AI ranks, a section the person picked in the tree turns the buttons on and Enter · Ctrl+Enter send it as human, 1 still waits (사용자 요청 2026-12-06)", async () => {
    api.getRecommendations.mockResolvedValueOnce(waitForAi([4, 2], [101])).mockResolvedValue(rankedByAi());
    aiApi.getRecentAiJobs.mockResolvedValue(aiJobs({ queued: 1, done: 0 }));
    await mountWithAiJobs();
    await click("assign-group-101");
    await flush();
    await click("assign-node-2");

    expect(find("assign-recommend-ai-wait")).not.toBeNull();
    expect(find("assign-do-assign")?.hasAttribute("disabled")).toBe(false);
    expect(find("assign-do-also")?.hasAttribute("disabled")).toBe(false);
    await press("Digit1", "1");
    expect(saveCalls()).toEqual([]);
    expect(host.querySelector('[data-testid^="assign-node-"][data-pointed]')).toBeNull();
    await press("Enter", "Enter");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "human" }]);
  });

  it("waits only on the group the server is ranking: another group of the same chunk shows its Text list at once (P4)", async () => {
    api.getRecommendations.mockResolvedValue(waitForAi([4, 2], [101]));
    await mount();
    await click("assign-group-101");
    await flush();
    expect(find("assign-recommend-ai-wait")).not.toBeNull();

    await press("KeyJ", "j");
    await flush();

    expect(find("assign-recommend-ai-wait")).toBeNull();
    expect(find("assign-recommend-1-text")).not.toBeNull();
    expect(find("assign-recommend-ai-pending")).not.toBeNull(); // 덩이의 다른 묶음은 아직 기다린다 - 칸 머리 표시만
  });

  it("falls back to the Text suggestions once the AI rank takes longer than the wait (P4)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      api.getRecommendations.mockResolvedValue(waitForAi([4, 2], [101]));
      await mount();
      await click("assign-group-101");
      await flush();
      expect(find("assign-recommend-ai-wait")).not.toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(AI_RANK_WAIT_MS);
      });

      expect(find("assign-recommend-ai-wait")).toBeNull();
      expect(find("assign-recommend-1-text")).not.toBeNull();
      await press("Digit1", "1");
      await press("Digit1", "1");
      expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 4 }], origin: "recommended" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("1 points at the first suggestion and the same key again sends it; another number moves the pointer and the tree follows (D20)", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();
    expect(find("assign-recommend-1")?.dataset.pointed).toBe(""); // 처음엔 1을 가리킨다 - Enter가 갈 곳
    expect(find("assign-recommend-1")?.dataset.armed).toBeUndefined();
    expect(find("assign-node-4")?.dataset.pointed).toBe(""); // 처음 모양도 나무가 따라 칠한다

    await press("Digit2", "2");
    expect(saveCalls()).toHaveLength(0);
    expect(cursor()).toBe(101);
    expect(find("assign-recommend-2")?.dataset.armed).toBe("");
    expect(find("assign-recommend-1")?.dataset.pointed).toBeUndefined();
    expect(find("assign-node-2")?.dataset.pointed).toBe(""); // To-be Tree 마디가 가리킨 섹션을 따라간다(고른 섹션과 다른 칠)
    expect(find("assign-node-2")?.dataset.picked).toBeUndefined();

    await press("Digit1", "1"); // 다른 번호 - 가리킴만 옮긴다
    expect(saveCalls()).toHaveLength(0);
    expect(find("assign-node-4")?.dataset.pointed).toBe("");
    expect(find("assign-node-2")?.dataset.pointed).toBeUndefined();

    await press("Digit1", "1");
    await waitAdvance();
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 4 }], origin: "recommended" }]);
    expect(cursor()).toBe(102);
  });

  it("↑ · ↓ point, Enter sends the pointed suggestion, and a card is pointed by its first click and sent by the second", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2, 1]));
    await mount();
    await click("assign-group-101");
    await flush();

    await press("ArrowDown", "ArrowDown");
    await press("ArrowDown", "ArrowDown");
    await press("ArrowUp", "ArrowUp");
    expect(find("assign-recommend-2")?.dataset.armed).toBe("");
    expect(find("assign-recommend-2")?.querySelector('[data-testid="assign-recommend-enter"]')).not.toBeNull();
    expect(saveCalls()).toHaveLength(0);

    await press("Enter", "Enter");
    await waitAdvance();
    expect(saveCalls()[0].ops[0]).toEqual({ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "recommended" });
    expect(cursor()).toBe(102);
    await flush();

    await click("assign-recommend-3");
    expect(saveCalls()).toHaveLength(1);
    expect(find("assign-recommend-3")?.dataset.armed).toBe("");
    await click("assign-recommend-3");
    await waitAdvance();
    expect(saveCalls()[1].ops[0]).toEqual({ op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "node", node_id: 1 }], origin: "recommended" });
    expect(cursor()).toBe(103);
  });

  it("sending releases the pointer: after Assign or Also the next first press points again", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();

    await press("Digit2", "2");
    await click("assign-do-assign"); // 단추로 보내면 그 묶음에 머문다
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "recommended" }]);
    expect(cursor()).toBe(101);
    await flush();
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();

    await press("Digit2", "2"); // 다시 가리키기만
    expect(saveCalls()).toHaveLength(1);
    await press("Enter", "Enter", { ctrlKey: true }); // Also도 가리킨 카드로
    expect(saveCalls()[1].ops[0]).toMatchObject({ op: "add", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 2 }], origin: "recommended" });
    await press("Digit1", "1"); // Also 뒤 숫자 한 번은 가리키기 - set으로 바꿔 보내지 않는다
    expect(saveCalls()).toHaveLength(2);
  });

  it("a pointer belongs to its pick: moving away and back drops it, and a click in the To-be Tree takes over", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();

    await press("Digit2", "2");
    await press("KeyJ", "j");
    await press("KeyK", "k");
    expect(cursor()).toBe(101);
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();
    await press("Digit2", "2");
    expect(saveCalls()).toHaveLength(0);

    await click("assign-node-4");
    expect(find("assign-recommend-2")?.dataset.armed).toBeUndefined();
    await press("Enter", "Enter");
    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 4 }], origin: "human" }]);
  });

  it("pointing opens a closed To-be document and a folded Chapter so the pointed section shows, and leaves the Selected section alone", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-node-1-fold");
    expect(find("assign-node-2")).toBeNull();
    await click("assign-group-101");
    await flush();

    await press("Digit2", "2");
    expect(find("assign-node-2")?.dataset.pointed).toBe("");
    expect(find("assign-picked-node")?.dataset.empty).toBe(""); // 가리킴은 고른 섹션이 아니다

    await click("assign-tobe-doc-50");
    expect(find("assign-node-4")).toBeNull();
    await press("Digit1", "1");
    expect(find("assign-node-4")?.dataset.pointed).toBe("");
    expect(saveCalls()).toHaveLength(0);
  });

  it("pointing a suggestion opens that section's lines and moves the To-be focus to it, by key and by card (사용자 요청 2026-12-06)", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();
    expect(find("assign-node-2-lines")).toBeNull();

    await press("Digit2", "2");
    expect(find("assign-node-2")?.dataset.pointed).toBe("");
    expect(find("assign-node-2-lines")).not.toBeNull();

    await click("assign-recommend-1");
    expect(find("assign-node-4")?.dataset.pointed).toBe("");
    expect(find("assign-node-4-lines")).not.toBeNull();
    expect(find("assign-node-2-lines")).toBeNull(); // 저절로 연 줄은 하나 - 앞의 것은 닫힌다
    expect(find("assign-picked-node")?.dataset.empty).toBe(""); // 고름은 그대로
    expect(saveCalls()).toHaveLength(0);
  });

  it("on the Preview tab the first 1 only points, so a suggestion out of sight is not sent at once", async () => {
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-group-101");
    await flush();
    await press("KeyO", "o");

    await press("Digit1", "1");
    expect(saveCalls()).toHaveLength(0);
    await press("Digit1", "1");

    expect(saveCalls().map((call) => call.ops[0])).toEqual([{ op: "set", sources: [{ kind: "group", id: 101 }], targets: [{ kind: "node", node_id: 4 }], origin: "recommended" }]);
  });
});

describe("assign board - unchanged (N10)", () => {
  it("shows the server's chip, opens Compare, and flips through edit ops - no Change summary input any more", async () => {
    const same = { ...row(101, 2), unchanged: { state: "same" as const, matched: 2, total: 2, override: null, no_justification: false } };
    api.getBundleMappings.mockResolvedValue({ ...mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]), rows: [same] });
    api.getMappingCompare.mockResolvedValue({
      state: "same", machine_state: "same", override: null, matched: 2, total: 2,
      asis: [{ line_id: 1010, text: "7.1 Synthetic step." }, { line_id: 1011, text: "Second line." }],
      tobe: [{ line_id: 30, node_id: 2, node_label: "2.1", text: "Synthetic step." }, { line_id: 31, node_id: 2, node_label: "2.1", text: "Second line." }],
      pairs: [
        { asis_index: 0, tobe_index: 0, asis_line_id: 1010, tobe_line_id: 30, basis: "same" },
        { asis_index: 1, tobe_index: 1, asis_line_id: 1011, tobe_line_id: 31, basis: "same" },
      ],
    });
    await mount();
    await click("assign-group-101");

    expect(find("assign-target-202-unchanged")?.dataset.state).toBe("same");
    expect(find("assign-target-202-unchanged")?.textContent).toBe("Same text");
    expect(find("assign-progress-changed")?.textContent).toBe("Changed rows0");
    // Change summary는 결과 Excel이 계산한다 - 사람 입력 칸은 사유 하나(2026-12-06 명세 §3)
    expect(find("assign-target-202-summary")).toBeNull();
    expect(find("assign-target-202-summary-toggle")).toBeNull();
    expect(find("assign-target-202-extra")).not.toBeNull();

    await click("assign-target-202-compare");
    await flush();
    expect(api.getMappingCompare).toHaveBeenCalledWith(BUNDLE_ID, 202, expect.anything());
    expect(host.querySelectorAll('[data-testid^="assign-compare-202-row-"]').length).toBe(2);

    // 뒤집기 - 서버가 사람이 고친 바뀜으로 돌려준다
    api.saveMappings.mockImplementationOnce(async (_bundleId: number, body: { revision: number }) => ({
      revision: body.revision + 1, changed: true, rows_deleted: [], documents: [], groups: [],
      rows_changed: [{ ...same, unchanged_override: "changed", unchanged: { state: "changed", matched: 2, total: 2, override: "changed", no_justification: true } }],
      unchanged: {},
    }));
    await click("assign-target-202-mark-changed");
    await flush();

    expect(saveCalls()[0].ops).toEqual([{ op: "edit", mapping_id: 202, unchanged_override: "changed" }]);
    expect(find("assign-target-202-unchanged")?.dataset.state).toBe("changed");
    expect(find("assign-target-202-unchanged-human")).not.toBeNull();
    expect(find("assign-progress-noJustification")?.textContent).toBe("No justification1");
    expect(find("assign-target-202-mark-unchanged")).not.toBeNull();
  });

  it("opens the original beside the pick, follows the picked group or line, and keeps it mounted when closed", async () => {
    // 줄마다 서버가 보낸 자리(xml_path)와 번호 - 자리가 없는 줄("")은 원본에서 찾지 않는다
    const placed = ASIS.map((document) => ({
      ...document,
      groups: document.groups.map((group) => ({ ...group, lines: group.lines.map((one, index) => ({ ...one, xml_path: index === 0 ? `document/body/p[${one.id}]` : "", number: index === 0 ? group.key : null })) })),
    }));
    api.getBundleAsis.mockResolvedValue({ documents: placed });
    await mount();
    expect(find("assign-original-pane")).toBeNull(); // 처음 열 때 붙인다

    await click("assign-group-102");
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
    await click("assign-group-103");
    await click("assign-node-4");

    await doubleClick(find("assign-node-4")?.querySelector(".tree-tx")); // To-be 섹션 - 전에는 바로 보냈다
    await flush();
    expect(isPreview()).toBe(true);
    expect(find("assign-preview")?.dataset.mode).toBe("tobe"); // 그 문서만 크게 - To-be 마디면 To-be만
    expect(find("assign-picked-node")?.textContent).toContain("Chapter 3"); // 고른 섹션은 그대로
    expect(saveCalls()).toEqual([]);

    await press("KeyS", "s");
    await press("BracketRight", "]"); // 접어 둔 칸도 편다
    await doubleClick(find("assign-group-102")?.querySelector(".tree-tx")); // As-is 묶음
    expect(isPreview()).toBe(true);
    expect(find("assign-preview")?.dataset.mode).toBe("asis");
    expect(find("assign-panel")?.hasAttribute("data-folded")).toBe(false);

    await press("KeyS", "s");
    await doubleClick(find("assign-group-102-toggle")); // 줄 안의 단추를 두 번 누른 것은 그 단추의 일이다
    expect(isPreview()).toBe(false);
    expect(saveCalls()).toEqual([]);
  });

  it("shows the progress and each state filter once in the strip, the chip counting the groups it would show", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    await mount();

    expect(find("assign-progress-meter")?.textContent).toContain("1 / 6");
    expect(find("assign-filter-all")?.textContent).toBe("All6");
    expect(find("assign-filter-unassigned")?.textContent).toBe("Unassigned5");
    expect(find("assign-filter-changedNoJustification")?.textContent).toBe("No justification0");
    // 거름 칩은 띠에만 있다 - As-is Tree 머리에는 없다
    expect(find("assign-asis")?.querySelector('[data-testid^="assign-filter-"]')).toBeNull();

    await click("assign-filter-unassigned");
    expect(find("assign-filter-unassigned")?.getAttribute("aria-pressed")).toBe("true");
    expect(find("assign-group-101")).toBeNull();
    expect(find("assign-group-102")).not.toBeNull();
  });

  it("folds the right column to an icon rail with ], keeps the decision buttons there, and S · O open it again", async () => {
    await mount();
    await click("assign-group-102");
    const isFolded = () => find("assign-panel")?.hasAttribute("data-folded");
    expect(isFolded()).toBe(false);
    expect(find("assign-rail")).toBeNull();

    await press("BracketRight", "]");
    expect(isFolded()).toBe(true);
    expect(host.querySelector(".asg-cols")?.hasAttribute("data-folded")).toBe(true);
    expect(window.localStorage.getItem("sopa.assign.rightFolded")).toBe("1"); // 이 브라우저에 남는다

    await click("assign-rail-deleted"); // 레일의 판단 단추 - 펼친 칸의 단추와 같은 일
    await flush();
    expect(saveCalls()[0].ops).toMatchObject([{ op: "set", sources: [{ kind: "group", id: 102 }], targets: [{ kind: "deleted" }] }]);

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
    await click("assign-group-102");
    await click("assign-tab-preview");
    expect(isOpen()).toBe(true);

    await press("Slash", "/"); // 찾기 - 찾기 줄은 늘 그려져 있다
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(find("assign-tree-search"));
    (document.activeElement as HTMLElement).blur();

    // 같은 글의 알림은 하나로 갈린다 - 새로 뜬 것인지는 id로 본다
    const findAsked = () => listToasts().find((toast) => toast.text === "Pick a section in the To-be tree first.")?.id;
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

  it("draws both trees with the tree row: No justification first with +1, → · ← open the cursor group's lines, a folded section hides the ones under it", async () => {
    const changed = { ...row(101, 2), unchanged: { state: "changed" as const, matched: 1, total: 2, override: null, no_justification: true } };
    api.getBundleMappings.mockResolvedValue({ ...mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]), rows: [changed] });
    await mount();

    // D8: 손볼 것(No justification)이 먼저, 보낸 곳은 +1 뒤 팝오버에
    expect(chip(101).tone).toBe("noJustification");
    expect(find("assign-group-101-chip")?.dataset.tones).toBe("noJustification node"); // 스모크는 첫 칩의 data-tones로 줄의 칩 전부를 읽는다
    expect(find("assign-group-101-chip-more")?.textContent).toBe("+1");
    expect(find("assign-group-101-chip-pop")).toBeNull(); // 팝오버는 열 때만 그린다
    await click("assign-group-101-chip-more");
    expect(cursor()).toBeNaN(); // +n을 누른 것은 줄 고르기로 번지지 않는다
    expect([0, 1].map((index) => find(`assign-group-101-chip-pop-${index}`)?.dataset.tone)).toEqual(["noJustification", "node"]);
    expect(chip(102)).toEqual({ tone: "unassigned", text: "", isPending: false }); // D7: 미배정은 칩이 없다

    await click("assign-group-102");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-group-102-lines")).not.toBeNull();
    expect(find("assign-group-102-toggle")?.getAttribute("aria-expanded")).toBe("true");
    await press("ArrowLeft", "ArrowLeft");
    expect(find("assign-group-102-lines")).toBeNull();

    // To-be: Chapter 2 아래에 2.1이 있다 - 쉐브론이 접는다. 아래 마디가 없는 Chapter 3은 점(글 펼치기)
    expect([find("assign-node-1-fold"), find("assign-node-4-toggle")].map((el) => el !== null)).toEqual([true, true]);
    await click("assign-node-1-fold");
    expect(find("assign-node-2")).toBeNull();
    await click("assign-node-1-fold");
    expect(find("assign-node-2")).not.toBeNull();
  });

  it("G finds the next unassigned group inside a folded document and unfolds it", async () => {
    await mount();
    await click("assign-group-101");
    await click("assign-doc-1-fold");
    expect(find("assign-group-102")).toBeNull(); // 접힌 문서 - 커서 묶음만 남는다

    await press("KeyG", "g");

    expect(cursor()).toBe(102); // 접힌 곳 안의 미배정도 건너뛰지 않는다
    expect(find("assign-doc-1-fold")?.getAttribute("aria-expanded")).toBe("true");
    expect(GROUP_IDS.every((id) => find(`assign-group-${id}`) !== null)).toBe(true);
  });

  it("→ · ← open the text of the section just picked in the To-be Tree, then the cursor group's lines once a group is picked", async () => {
    api.getTobeNodeLines.mockResolvedValue({ lines: [{ id: 900, text: "Weigh the sample.", icon_tokens: [] }] });
    await mount();
    await click("assign-group-102");
    await click("assign-node-1"); // Chapter 2 - 아래 마디가 있어 쉐브론은 접기다, 글은 글쇠로 연다

    await press("ArrowRight", "ArrowRight");
    await flush();
    expect(find("assign-node-1-lines")?.textContent).toContain("Weigh the sample.");
    // To-be 섹션을 골라도 As-is에서 저절로 연 102의 줄은 그대로다 - 저절로 연 것은 Tree마다 하나(P3)
    expect(find("assign-group-102-lines")).not.toBeNull();
    await press("ArrowLeft", "ArrowLeft");
    expect(find("assign-node-1-lines")).toBeNull();

    await click("assign-group-103");
    await press("ArrowRight", "ArrowRight");
    expect(find("assign-group-103-lines")).not.toBeNull();
    expect(find("assign-node-1-lines")).toBeNull();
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
    await click("assign-group-102");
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
    await click("assign-group-102");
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

  it("names on the To-be head the section the cursor group went to, else the pointed suggestion", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-group-101");
    await flush();
    await click("assign-tab-preview");

    expect(find("assign-preview-tobe-doc")?.textContent).toBe("WI-QA-0201");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("2.1 ← 7.1");

    await press("KeyJ", "j"); // 보내지 않은 묶음 - 가리킨 추천(처음엔 1)
    await flush();
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.2");
  });

  it("draws the To-be original once per document, paints the sent section strong and the pointed suggestion soft, and goes to the named one", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4]));
    await mount();
    await click("assign-group-101");
    await flush();
    await click("assign-recommend-ask"); // 보낸 묶음은 눌러야 추천을 받는다(사용자 요청 2026-12-06)
    await flush();
    await click("assign-tab-preview");
    await flush();

    const original = () => find("assign-preview-tobe-original");
    // 보낸 곳(2.1)을 진하게 칠하고 그리로 간다. 가리킨 추천(Chapter 3)은 옅게 - 자동 번호 자리가 마디 자리보다 앞이다
    expect([original()?.dataset.doc, original()?.dataset.picked, original()?.dataset.soft, original()?.dataset.lead]).toEqual(["50", "2", "4", "2"]);
    expect([original()?.dataset.places, original()?.dataset.numbers]).toEqual(["-1,2,4", "-1=2.1."]);
    expect(find("assign-preview-tobe-point")?.textContent).toBe("2.1 ← 7.1"); // 판 머리는 원본 부품 앞에 그대로
    const loads = api.getTobePlaces.mock.calls.length;

    await press("KeyJ", "j"); // 보내지 않은 묶음 - 가리킨 추천(처음엔 1)을 옅게 칠하고 그리로 간다
    await flush();
    expect([original()?.dataset.picked, original()?.dataset.soft, original()?.dataset.lead]).toEqual(["", "4", "4"]);
    expect(loads).toBe(1);

    // 떠 있는 창으로 옮겼다 돌아오면 판이 새로 붙는다 - 받아 둔 자리를 쓰고 다시 받지 않는다
    await click("assign-preview-float-toggle");
    await flush();
    expect(find("assign-preview-float")?.contains(original())).toBe(true);
    await click("assign-preview-float-dock");
    await flush();
    expect(original()?.dataset.places).toBe("-1,2,4");
    expect(api.getTobePlaces).toHaveBeenCalledTimes(1);
  });

  it("goes straight to the section a person points at on a sent group, while the first suggestion pointed by default leaves the sent one", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    api.getRecommendations.mockResolvedValue(suggest([4, 2]));
    await mount();
    await click("assign-group-101");
    await flush();
    await click("assign-recommend-ask"); // 보낸 묶음은 눌러야 추천을 받는다(사용자 요청 2026-12-06)
    await flush();
    await click("assign-tab-preview");
    await flush();
    const original = () => find("assign-preview-tobe-original");
    expect([find("assign-preview-tobe-point")?.textContent, original()?.dataset.lead]).toEqual(["2.1 ← 7.1", "2"]); // 처음 가리킴(1번)은 보낸 곳 뒤

    await press("Digit1", "1"); // 사람이 1을 가리켰다(첫 누르기 - 보내지 않는다)
    await flush();

    expect([find("assign-preview-tobe-point")?.textContent, original()?.dataset.lead, original()?.dataset.picked, original()?.dataset.soft]).toEqual(["Chapter 3 ← 7.1", "4", "2", "4"]);
    expect(saveCalls()).toEqual([]);
  });

  it("names on the To-be head the section a person double-clicked, even over the section the group went to", async () => {
    api.getBundleMappings.mockResolvedValue(mappings(5, [sentTo(101, { kind: "node", node_id: 2 }), ...GROUP_IDS.slice(1).map(unassigned)]));
    await mount();
    await click("assign-group-101");
    await flush();
    await click("assign-node-4");
    await act(async () => find("assign-node-4")?.querySelector(".tree-tx")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    await flush();

    expect(find("assign-preview")?.dataset.mode).toBe("tobe");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.1"); // 직접 누른 것이 보낸 곳(2.1)보다 먼저다
    expect(find("assign-preview-tobe-doc")?.textContent).toBe("WI-QA-0201");
    expect(saveCalls()).toEqual([]);
  });

  it("floats with ⧉ over the trees while the right column keeps Send, docks back with ⇥, closes with × and not with Esc", async () => {
    await mount();
    await click("assign-group-102");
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
    await click("assign-group-102");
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
