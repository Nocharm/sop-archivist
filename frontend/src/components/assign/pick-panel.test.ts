// Send 탭 머리 - 문단 안 줄을 고르면(v2.5.10 · 11) 제목은 고른 첫 줄 글(+ "and n more"), 알약은 그 줄의 상태(물려받았으면 ↳), 글 상자는 고른 줄만 + 문단의 다른 줄 수.
// 보드 전체를 그리지 않고 PickPanel만 그린다 - 서버가 푼 줄 대상(lineTargets · via)을 그대로 받는 순수 그리기라서 판정 자체는 따로 시험하지 않는다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PickPanel, type PanelSubject } from "@/components/assign/pick-panel";
import type { CardActions } from "@/components/assign/sent-card";
import type { ParagraphState, ResolvedTarget } from "@/lib/api-assign";
import { LangProvider } from "@/lib/i18n";
import { buildParagraphIndex } from "@/lib/paragraph-model";
import { makeDocument, makeLine } from "@/lib/paragraph-test-data";

// 문단 101: 줄 1010(대표) · 1011 · 1012 · 1013(숨김). 서버 counts는 보이는 줄 3개 · 숨은 줄 1개
const BASE = makeDocument(1, "asis", "SOP-QA-0101", [{ id: 101, level: 1, label: "7.1", title: "Synthetic step 1", lines: [1010, 1011, 1012, 1013], extra: { counts: { lines: 3, hidden_lines: 1 } } }]);
const DOC = {
  ...BASE,
  lines: [
    makeLine(1010, 101, { text: "7.1 Synthetic step 1", is_head: true }),
    makeLine(1011, 101, { text: "Weigh the sample." }),
    makeLine(1012, 101, { text: "Write it down." }),
    makeLine(1013, 101, { text: "Old hidden line.", hidden: true, is_content: false }),
  ],
};
const TOBE = makeDocument(50, "tobe", "WI-QA-0201", [{ id: 2, level: 1, label: "2.1", title: "Record", lines: [20] }]);
const ASIS_INDEX = buildParagraphIndex([DOC]);
const TOBE_INDEX = buildParagraphIndex([TOBE]);

const target = (via: ResolvedTarget["via"]): ResolvedTarget => ({ kind: "paragraph", paragraph_id: 2, via, mapping_id: 9 });
const state = (over: Partial<ParagraphState> = {}): ParagraphState => ({ id: 101, document_id: 1, state: "unassigned", hidden: false, targets: [], line_targets: null, cards: [], ...over });

function subjectOf(lineIds: readonly number[], over: Partial<PanelSubject> = {}): PanelSubject {
  const info = ASIS_INDEX.get(101);
  if (info === undefined) throw new Error("paragraph 101 missing");
  return { info, state: state(), nParagraphs: 1, nLines: lineIds.length, lineIds, cards: [], inherited: [], lineTargets: lineIds.length === 1 ? [] : null, ...over };
}

let root: Root;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

async function render(subject: PanelSubject) {
  await act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(PickPanel, {
          subject, multi: null,
    received: null,
    onShowReceived: () => {}, tobeIndex: TOBE_INDEX, tobeDocuments: [TOBE], tobeFilter: [], pickedTargetId: null, recheck: null, recheckPointed: false, recheckArmed: false, onPressRecheck: vi.fn(), candidates: [], recommendFailed: false, suggestByLines: true, recommendLoading: false, askNeeded: false,
          onAsk: vi.fn(), pointed: null, armed: null, armedLines: false, onReasonHover: vi.fn(), revealMs: 0, deletedHint: false, aiPending: false, aiWaiting: false, onSkipAiWait: null, aiModelChoice: null, aiModel: "", aiSwitchedFrom: "", extraDraft: "", rows: new Map(),
          cardActions: {} as CardActions, canWrite: false, onTobeFilter: vi.fn(), onPressCandidate: vi.fn(), onDeletedHint: vi.fn(), onNextUnassigned: null, onScanNext: null,
        }),
      ),
    );
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("PickPanel head with lines picked", () => {
  it("keeps the paragraph head while no line is picked", async () => {
    await render(subjectOf([]));

    expect(find("assign-panel-line-title")).toBeNull();
    expect(find("assign-panel-crumb-paragraph")).toBeNull();
    expect(find("assign-panel-head")?.textContent).toContain("Synthetic step 1");
    expect(find("assign-panel-count")?.textContent).toBe("Lines: 3");
    expect(find("assign-panel-head")?.textContent).toContain("Hidden 1"); // 숨은 줄 수는 문단의 것 - 문단 머리에서만 보인다
    expect(find("assign-panel-text-other")).toBeNull();
  });

  it("titles the head with the first picked line, drops the paragraph to the crumb, and counts the other lines", async () => {
    await render(subjectOf([1011]));

    expect(find("assign-panel-line-title")?.textContent).toBe("Weigh the sample.");
    expect(find("assign-panel-crumb-paragraph")?.textContent).toContain("7.1");
    expect(find("assign-panel-crumb-paragraph")?.textContent).toContain("Synthetic step 1");
    expect(find("assign-panel-count")?.textContent).toBe("Lines picked: 1");
    expect(find("assign-panel-head")?.textContent).not.toContain("Hidden"); // 줄을 고른 동안은 문단의 숨은 줄 수를 뺀다
    expect(find("assign-panel-text")?.textContent).toContain("Weigh the sample.");
    expect(find("assign-panel-text")?.textContent).not.toContain("Write it down.");
    expect(find("assign-panel-text-other")?.textContent).toBe("Other lines in this paragraph: 2"); // 보이는 줄 3 - 고른 1
    expect(find("assign-panel-line-title")?.textContent).not.toContain("more");
  });

  it("says 'and n more' for the lines after the first one, in document order", async () => {
    await render(subjectOf([1012, 1011]));

    // 고른 순서가 아니라 문서 차례의 첫 줄이 제목이다
    expect(find("assign-panel-line-title")?.textContent).toBe("Weigh the sample.and 1 more");
    expect(find("assign-panel-count")?.textContent).toBe("Lines picked: 2");
    expect(find("assign-panel-text-other")?.textContent).toBe("Other lines in this paragraph: 1");
  });

  it("dims a hidden picked line in the text box, and shows no other-lines note when every visible line is picked", async () => {
    await render(subjectOf([1010, 1011, 1012, 1013]));

    const lines = [...(find("assign-panel-text")?.querySelectorAll("p") ?? [])];
    expect(lines.map((line) => [line.textContent, line.dataset.dim !== undefined])).toEqual([
      ["7.1 Synthetic step 1", false],
      ["Weigh the sample.", false],
      ["Write it down.", false],
      ["Old hidden line.", true],
    ]);
    expect(find("assign-panel-text-other")).toBeNull(); // 3 - 4는 0 아래로 내려가지 않는다
  });

  it("draws the inherited mark on the state pill when the line follows its paragraph, and none when it has its own target", async () => {
    // 서버가 보낸 targets[0].via가 판정의 전부다 - paragraph면 문단을 따름(↳), line이면 줄 자신의 행
    await render(subjectOf([1011], { state: state({ state: "assigned", targets: [target("paragraph")] }), lineTargets: [target("paragraph")] }));
    expect(find("assign-panel-state")?.dataset.inherited).toBe("paragraph");
    expect(find("assign-panel-state")?.querySelector("svg")).not.toBeNull();
    expect(find("assign-panel-state")?.textContent).toBe("→ 1 section");

    await render(subjectOf([1011], { state: state({ state: "assigned", targets: [target("document")] }), lineTargets: [target("document")] }));
    expect(find("assign-panel-state")?.dataset.inherited).toBe("document");

    await render(subjectOf([1011], { state: state({ state: "split", line_targets: { 1011: [target("line")] } }), lineTargets: [target("line")] }));
    expect(find("assign-panel-state")?.dataset.inherited).toBeUndefined();
    expect(find("assign-panel-state")?.dataset.state).toBe("assigned"); // 문단은 Split이어도 이 줄의 알약은 이 줄의 것
    expect(find("assign-panel-state")?.querySelector("svg")).toBeNull();
  });

  it("shows Not sent for a picked line with no target even when the paragraph is Split, and no pill for several lines", async () => {
    await render(subjectOf([1012], { state: state({ state: "split", line_targets: { 1011: [target("line")], 1012: [] } }), lineTargets: [] }));
    expect(find("assign-panel-state")?.dataset.state).toBe("unassigned");

    await render(subjectOf([1011, 1012]));
    expect(find("assign-panel-state")).toBeNull();
  });
});
