import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MESSAGES } from "./i18n-messages";
import { planMultiLink, type MultiLinkNew, type MultiLinkOld } from "./multi-link-model";
import { MERGE_BLOCKER_KEYS } from "./paper-model";
import { buildPickBar, PICK_REASON_KEYS, PICK_TOOL_LABEL_KEYS, readPickReasonKey, type PickToolId, isMoreOnlyTools, readManyButton, readManyNumbers, resolveEnter, resolveMoreClick, type PickBar, type PickBarState, type PickTool } from "./pick-bar-model";

const TOOLS: PickTool[] = [{ id: "split", reasonKey: null }, { id: "merge_prev", reasonKey: null }, { id: "merge_next", reasonKey: null }, { id: "pair", reasonKey: null }];
const s = 61;
const t = 70;
type OldIn = NonNullable<PickBarState["old"]>;
type NewIn = NonNullable<PickBarState["new"]>;
const open = (over: Partial<OldIn> = {}): OldIn => ({ rowKey: "r3", unitId: 3, isConfirmed: false, savedTargetIds: [], blockKey: null, ...over });
const linked = (ids: number[], over: Partial<OldIn> = {}): OldIn => open({ isConfirmed: true, savedTargetIds: ids, ...over });
const sentence = (over: Partial<NewIn> = {}): NewIn => ({ unitId: 700, targetIds: [t], additive: false, hasSources: false, whyKey: null, ...over });
function state(old: OldIn | null, next: NewIn | null, over: Partial<PickBarState> = {}): PickBarState {
  return { canEdit: true, mode: "old", isPicking: false, isMultiPick: false, isCell: false, last: next !== null ? "new" : old !== null ? "old" : null, act: "pick", old, new: next, tools: TOOLS, ...over };
}

function summary(bar: PickBar) {
  return {
    at: bar.at?.side ?? null,
    link: bar.link === null ? null : { kind: bar.link.kind, result: bar.link.result, isEnter: bar.link.isEnter, reasonKey: bar.link.reasonKey },
    startLink: bar.startLink,
    tools: bar.tools.length,
    enter: bar.enter.kind === "noop" ? `noop ${bar.enter.noticeKey}` : bar.enter.kind,
  };
}
const want = (at: "old" | "new" | null, link: { kind: string; result: number[]; isEnter: boolean; reasonKey?: string | null } | null, startLink: "old" | "new" | null, tools: number, enter: string) => ({ at, link: link === null ? null : { reasonKey: null, ...link }, startLink, tools, enter });

const CASES: Array<[string, PickBarState, ReturnType<typeof want>]> = [
  ["1 nothing picked", state(null, null), want(null, null, null, 0, "none")],
  ["2 an open Old row", state(open(), null, { last: "old" }), want("old", null, "new", 4, "confirm")],
  ["3 a New sentence", state(null, sentence()), want("new", null, "old", 4, "none")],
  ["4 both, New last", state(open(), sentence()), want("new", { kind: "link", result: [t], isEnter: true }, null, 4, "link")],
  ["5 both, Old last", state(open(), sentence(), { last: "old" }), want("old", { kind: "link", result: [t], isEnter: true }, null, 4, "link")],
  ["6 linked elsewhere", state(linked([s]), sentence()), want("new", { kind: "replace", result: [t], isEnter: true }, null, 4, "link")],
  ["7 linked elsewhere, Ctrl", state(linked([s]), sentence({ additive: true })), want("new", { kind: "add", result: [s, t], isEnter: true }, null, 4, "link")],
  ["8 already linked", state(linked([t]), sentence()), want("new", { kind: "unlink", result: [], isEnter: false }, null, 4, "noop assign.pick.alreadyLinked")],
  ["9 one of two links, Ctrl", state(linked([s, t]), sentence({ additive: true })), want("new", { kind: "unlink", result: [s], isEnter: false }, null, 4, "noop assign.pick.alreadyLinked")],
  ["10 confirmed as deleted", state(open({ isConfirmed: true }), sentence()), want("new", { kind: "replace", result: [t], isEnter: true }, null, 4, "link")],
  ["11 a destination was chosen", state(open(), sentence(), { act: "destination", last: "old" }), want("old", { kind: "link", result: [t], isEnter: false }, null, 4, "confirm")],
  ["12 the row is blocked", state(open({ blockKey: "assign.ref.checkFirst" }), sentence()), want("new", { kind: "link", result: [t], isEnter: false, reasonKey: "assign.ref.checkFirst" }, null, 4, "noop assign.ref.checkFirst")],
  ["13 a heading", state(open(), sentence({ targetIds: [], whyKey: "assign.newPaper.why.heading" })), want("new", { kind: "link", result: [], isEnter: false, reasonKey: "assign.newPaper.why.heading" }, null, 4, "noop assign.newPaper.why.heading")],
  ["14 a cell", state(open(), sentence(), { isCell: true }), want("new", { kind: "link", result: [t], isEnter: true }, null, 0, "link")],
  ["15 picking a pair", state(open(), sentence(), { isPicking: true }), want(null, null, null, 0, "none")],
  ["16 Shift-picking rows", state(open(), sentence(), { isMultiPick: true }), want(null, null, null, 0, "none")],
  ["17 read only", state(open(), sentence(), { canEdit: false }), want(null, null, null, 0, "none")],
  ["18 without a source, Old last", state(open(), sentence(), { mode: "unsourced", last: "old" }), want("old", { kind: "link", result: [t], isEnter: true }, null, 4, "link")],
  ["19 without a source, Old only", state(open(), null, { mode: "unsourced", last: "old" }), want("old", null, "new", 4, "none")],
  // act null - 저장 뒤 다음 박스로 저절로 옮긴 것(따라가기는 act를 그대로 둔다). 누르지 않았으니 잇지 않고, Old가 마지막이 아니면 숨은 확정도 없다
  ["20 both, New moved on by itself, act null", state(open(), sentence(), { act: null }), want("new", { kind: "link", result: [t], isEnter: false }, null, 4, "none")],
  ["21 both, Old moved on by a save, act null", state(open(), sentence(), { act: null, last: "old" }), want("old", { kind: "link", result: [t], isEnter: false }, null, 4, "confirm")],
  ["22 a New sentence only, act null", state(null, sentence(), { act: null }), want("new", null, "old", 4, "none")],
  ["23 already linked, New last, act null", state(linked([t]), sentence(), { act: null }), want("new", { kind: "unlink", result: [], isEnter: false }, null, 4, "none")],
  ["24 without a source, the next New sentence picked after a link", state(linked([s]), sentence(), { mode: "unsourced", act: null }), want("new", { kind: "replace", result: [t], isEnter: false }, null, 4, "none")],
  ["25 without a source, the next New sentence pressed", state(linked([s]), sentence(), { mode: "unsourced" }), want("new", { kind: "replace", result: [t], isEnter: true }, null, 4, "link")],
];

describe("buildPickBar", () => {
  it.each(CASES)("%s", (_, input, expected) => expect(summary(buildPickBar(input))).toEqual(expected));

  it("marks Enter on exactly one of the bar and the primary", () => {
    for (const [, input] of CASES) {
      const bar = buildPickBar(input);
      expect(bar.link?.isEnter ?? false).toBe(bar.enter.kind === "link");
    }
  });
  it("offers the linked rows and unlinking only when there are links", () => {
    expect(buildPickBar(state(linked([s]), null, { last: "old" })).more).toEqual(["show_linked", "unlink", "tools"]);
    expect(buildPickBar(state(open(), null, { last: "old" })).more).toEqual(["tools"]);
    expect(buildPickBar(state(null, sentence({ hasSources: true }))).more).toEqual(["show_linked", "unlink", "tools"]);
    // 양쪽을 고르면 끊기는 단추 줄의 잇기가 맡는다
    expect(buildPickBar(state(linked([s]), sentence(), { last: "old" })).more).toEqual(["show_linked", "tools"]);
  });
  it("keeps the other tools in the more menu of a cell", () => expect(buildPickBar(state(open(), sentence(), { isCell: true })).more).toEqual(["tools"]));
  it("does not stop unlinking for a blocked row", () => expect(buildPickBar(state(linked([t], { blockKey: "assign.ref.checkFirst" }), sentence())).link?.reasonKey).toBeNull());
  it("links an Old table to a New table picked by its head row as a whole on Enter (F4-R2)", () => {
    const table = buildPickBar(state(open(), sentence({ targetIds: [t], isTable: true })));
    expect(table.enter).toEqual({ kind: "link" });
    expect(table.link).toMatchObject({ kind: "link", result: [t], isEnter: true, isTable: true });
    expect(buildPickBar(state(open(), sentence())).link?.isTable).toBeUndefined();
    // Old가 표가 아니면 부르는 쪽이 까닭을 싣는다(readWholeTableWhy) - Enter는 알리기만
    const sentenceOld = buildPickBar(state(open(), sentence({ isTable: true, whyKey: "assign.tableLink.whyNotTable" })));
    expect(sentenceOld.enter).toEqual({ kind: "noop", noticeKey: "assign.tableLink.whyNotTable" });
  });
  it("puts the bar under the box pressed last", () => {
    expect(buildPickBar(state(open(), sentence(), { last: "old" })).at).toEqual({ side: "old", unitId: 3 });
    expect(buildPickBar(state(open(), sentence())).at).toEqual({ side: "new", unitId: 700 });
  });
});

describe("resolveMoreClick", () => {
  it("opens the shaping menu straight away when Other shaping is all ⋯ holds", () => {
    expect(resolveMoreClick(["tools"], [])).toBe("tools");
    expect(isMoreOnlyTools(buildPickBar(state(open(), null, { last: "old" })).more)).toBe(true);
  });
  it("goes through the list when a tool is folded away or there is more than Other shaping", () => {
    expect(resolveMoreClick(["tools"], ["pair"])).toBe("list");
    expect(resolveMoreClick(["show_linked", "tools"], [])).toBe("list");
    expect(isMoreOnlyTools(buildPickBar(state(linked([t]), null, { last: "old" })).more)).toBe(false);
  });
});

describe("PICK_TOOL_LABEL_KEYS", () => {
  const ids = Object.keys(PICK_TOOL_LABEL_KEYS) as PickToolId[];
  it.each(["split", "merge_prev", "merge_next", "pair"] as PickToolId[])("%s has a label in en and ko", (id) => {
    const key = PICK_TOOL_LABEL_KEYS[id];
    const how = `add \`${id}\` to PICK_TOOL_LABEL_KEYS and its en/ko messages`;
    expect(key, how).toBeTruthy();
    expect(MESSAGES.en[key], how).toBeTruthy();
    expect(MESSAGES.ko[key], how).toBeTruthy();
  });
  it("covers exactly the tool ids", () => {
    expect(ids.sort()).toEqual(["merge_next", "merge_prev", "pair", "split"]);
  });
});

// 여러 줄 잇기(F3-R3 · R4) - Old 줄 r1 · r2 · r3, New 박스 C-1 · C-2 · C-3(문서 순서)
const manyOld = (n: number): MultiLinkOld => ({ rowKey: `r${n}`, order: n, units: [{ id: n, lang: "ko", pair_id: null }] });
const manyNew = (n: number): MultiLinkNew => ({ order: n, targets: [{ key: 70 + n, lang: "ko", partner_target_id: null }], boxIds: [700 + n] });
const labelOf = (target: MultiLinkNew) => `C-${target.order}`;
function many(olds: number[], news: number[], over: Partial<NonNullable<PickBarState["many"]>> = {}): PickBarState {
  const rows = olds.map(manyOld);
  const boxes = news.map(manyNew);
  return state(open(), sentence(), { isMultiPick: true, last: "old", many: { plan: planMultiLink(rows, boxes), labelOf, blockKey: null, whyKey: null, skipped: 0, ...over } });
}
const enterOf = (bar: PickBar) => (bar.enter.kind === "noop" ? `noop ${bar.enter.noticeKey} ${JSON.stringify(bar.enter.vars ?? {})}` : bar.enter.kind);

describe("buildPickBar - several Old rows picked (F3)", () => {
  it("one New - Enter links them all there, and the band says so", () => {
    const bar = buildPickBar(many([1, 2, 3], [1]));
    expect([enterOf(bar), bar.many?.isEnter, bar.many?.note, bar.many?.reason, bar.holdsEnter, bar.at, bar.link]).toEqual(["link_many", true, { key: "assign.multi.allHere", vars: { n: 3, to: "C-1" } }, null, true, null, null]);
  });

  it("the same number of New - Enter links one by one in document order", () => {
    const bar = buildPickBar(many([3, 1, 2], [2, 3, 1]));
    expect([enterOf(bar), bar.many?.note]).toEqual(["link_many", { key: "assign.multi.inOrder", vars: { list: "1→C-1 · 2→C-2 · 3→C-3" } }]);
  });

  it("a different number - Enter is stopped and the band says both counts", () => {
    const bar = buildPickBar(many([1, 2, 3], [1, 2]));
    const note = { key: "assign.multi.mismatch", vars: { old: 3, new: 2 } };
    expect([enterOf(bar), bar.many?.isEnter, bar.many?.note, bar.many?.reason]).toEqual([`noop assign.multi.mismatch ${JSON.stringify(note.vars)}`, false, note, note]);
  });

  it("a long in-order list is cut short with the number left", () => {
    const ids = Array.from({ length: 9 }, (_, index) => index + 1);
    expect(buildPickBar(many(ids, ids)).many?.note.vars?.list).toBe("1→C-1 · 2→C-2 · 3→C-3 · 4→C-4 · 5→C-5 · 6→C-6 · +3");
  });

  it("more than one request can carry - Enter is stopped with the limit", () => {
    const bar = buildPickBar(state(open(), sentence(), { isMultiPick: true, last: "old", many: { plan: { kind: "too_many", of: "units", limit: 500, count: 501 }, labelOf, blockKey: null, whyKey: null, skipped: 0 } }));
    expect([enterOf(bar), bar.many?.note]).toEqual([`noop assign.multi.tooManyUnits ${JSON.stringify({ n: 500 })}`, { key: "assign.multi.tooManyUnits", vars: { n: 500 } }]);
    const crowded = buildPickBar(state(open(), sentence(), { isMultiPick: true, last: "old", many: { plan: { kind: "too_many", of: "sources", limit: 200, count: 201 }, labelOf, blockKey: null, whyKey: null, skipped: 0 } }));
    expect(crowded.many?.note).toEqual({ key: "assign.multi.tooManySources", vars: { n: 200 } });
  });

  it("a row that cannot be confirmed yet, or a New that cannot be linked, stops Enter but keeps the preview", () => {
    const blocked = buildPickBar(many([1, 2], [1], { blockKey: "assign.ref.checkFirst" }));
    expect([enterOf(blocked), blocked.many?.note.key, blocked.many?.reason]).toEqual(["noop assign.ref.checkFirst {}", "assign.multi.allHere", { key: "assign.ref.checkFirst" }]);
    const heading = buildPickBar(many([1, 2], [], { whyKey: "assign.newPaper.why.heading" }));
    expect([enterOf(heading), heading.many?.reason]).toEqual(["noop assign.newPaper.why.heading {}", { key: "assign.newPaper.why.heading" }]);
  });

  it("carries how many confirmed or deleted rows the range skipped, and says so when nothing is left to link", () => {
    expect(buildPickBar(many([1, 2], [1], { skipped: 2 })).many?.skipped).toBe(2);
    const none = buildPickBar(many([], [1], { skipped: 3 }));
    expect([enterOf(none), none.many?.note]).toEqual(["noop assign.multi.allSkipped {}", { key: "assign.multi.allSkipped" }]);
  });

  it("with no New picked yet the bar stays as before - the bulk bar and the primary button have it", () => {
    expect(summary(buildPickBar(state(open(), null, { isMultiPick: true, last: "old", many: null })))).toEqual(want(null, null, null, 0, "none"));
    expect(buildPickBar(state(open(), null, { isMultiPick: true, last: "old" })).many).toBeNull();
  });

  it("a pair or caption pick in progress comes first", () => expect(buildPickBar({ ...many([1, 2], [1]), isPicking: true }).many).toBeNull());

  it("Enter is the multi link, whatever the primary button would do", () => {
    expect(resolveEnter(buildPickBar(many([1, 2, 3], [1])), { kind: "confirm" })).toEqual({ kind: "link_many" });
    expect(resolveEnter(buildPickBar(many([1, 2, 3], [1, 2])), { kind: "confirm" }).kind).toBe("noop");
  });
});

describe("readManyButton", () => {
  it("names the button by what a press does - the band button and the primary button read the same", () => {
    expect(readManyButton(buildPickBar(many([1, 2, 3], [1])).many!)).toEqual({ key: "assign.multi.link", vars: { n: 3 } });
    expect(readManyButton(buildPickBar(many([1, 2], [1, 2])).many!)).toEqual({ key: "assign.multi.link", vars: { n: 2 } });
    expect(readManyButton(buildPickBar(many([1, 2, 3], [1, 2])).many!)).toEqual({ key: "assign.pick.link" });
  });
});

describe("readManyNumbers (F3-R2 · R4)", () => {
  it("numbers the Old rows and the New boxes in document order once more than one New is picked", () => {
    const numbers = readManyNumbers([3, 1, 2].map(manyOld), [2, 1].map(manyNew));
    expect([[...numbers.olds], [...numbers.news]]).toEqual([[["r1", 1], ["r2", 2], ["r3", 3]], [[701, 1], [702, 2]]]);
  });

  it("gives every box of a KO/EN New pair the same number", () => {
    const pair: MultiLinkNew = { order: 2, targets: [{ key: 80, lang: "ko", partner_target_id: 81 }, { key: 81, lang: "en", partner_target_id: 80 }], boxIds: [800, 801] };
    expect([...readManyNumbers([1, 2].map(manyOld), [manyNew(1), pair]).news]).toEqual([[701, 1], [800, 2], [801, 2]]);
  });

  it("puts no numbers while a single New takes them all", () => {
    const numbers = readManyNumbers([1, 2].map(manyOld), [manyNew(1)]);
    expect([numbers.olds.size, numbers.news.size]).toEqual([0, 0]);
  });
});

// 흐린 손질 단추의 까닭 - 메뉴 판정이 아는 사유가 표에 모두 있어야 한다
describe("PICK_REASON_KEYS", () => {
  /** 네 손질(나누기 · 위/아래 합치기 · 짝)이 닿을 수 없는 사유 - 언어 · 참조 · 캡션 떼기 · 배정 · 조각 언어 쪽 항목만 쓴다 */
  const UNREACHABLE = new Set([
    "assign.ctx.why.assigned", "assign.ctx.why.bundleUnsaved", "assign.ctx.why.captionExists", "assign.ctx.why.captionInFigure", "assign.ctx.why.captionNoRef",
    "assign.ctx.why.middlePiece", "assign.ctx.why.notAssigned", "assign.ctx.why.refLang", "split.menu.why.oneLanguage",
  ]);
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const found = (source: string, prefix: string) => [...source.matchAll(/\bwhy\("(\w+)"\)/g)].map((match) => `${prefix}${match[1]}`);
  const sources = new Set([
    ...found(read("./assign-context-menu-model.ts"), "assign.ctx.why."),
    ...found(read("./split-menu-model.ts"), "split.menu.why."),
    ...[...read("./assign-context-menu-model.ts").matchAll(/"(split\.menu\.why\.\w+)"/g)].map((match) => match[1]),
    ...Object.values(MERGE_BLOCKER_KEYS),
  ]);
  it("finds the reasons in the sources", () => {
    expect(sources.size).toBeGreaterThan(10);
  });
  it.each([...sources].filter((key) => !UNREACHABLE.has(key)))("%s has a pick bar phrase", (key) => {
    expect(PICK_REASON_KEYS[key], `add \`${key}\` to PICK_REASON_KEYS (or to UNREACHABLE if the four tools cannot reach it)`).toBeTruthy();
  });
  it("every phrase exists in en and ko", () => {
    for (const [source, row] of Object.entries(PICK_REASON_KEYS)) {
      for (const key of Object.values(row)) {
        expect(MESSAGES.en[key], `add the en message \`${key}\` for \`${source}\``).toBeTruthy();
        expect(MESSAGES.ko[key], `add the ko message \`${key}\` for \`${source}\``).toBeTruthy();
      }
    }
  });
  it("tells above from below and keeps unknown reasons as they are", () => {
    expect(readPickReasonKey("merge_prev", "assign.ctx.why.noNeighbor")).toBe("assign.pick.why.noPrev");
    expect(readPickReasonKey("merge_next", "assign.ctx.why.noNeighbor")).toBe("assign.pick.why.noNext");
    expect(readPickReasonKey("split", "assign.ctx.why.nothingToSplit")).toBe("assign.ctx.why.nothingToSplit");
    expect(readPickReasonKey("pair", "x.unknown")).toBe("x.unknown");
  });
});
