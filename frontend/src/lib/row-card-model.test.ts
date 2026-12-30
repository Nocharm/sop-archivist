// @vitest-environment node
// 보낸 곳 카드의 순수 모델 - 고른 줄의 카드, 빼기, 비교 접기, Pick list 항목과 번호, 창의 Save가 싣는 것.
import { describe, expect, it } from "vitest";

import type { CompareLine, MappingRow, ParagraphState, RowCard, SummarySuggestion } from "./api-assign";
import { makeCard } from "./paragraph-test-data";
import { buildCardEditCommands, buildCompareDraft, buildDialogEdits, buildEntered, buildPickChange, describeCardState, findBlank, groupRowCards, hasUnusedText, listBlankCards, listBundleSummaries, listCompareItems, listPickedCards, listPickItems, listRemovableIds, mergeRowCards, openDialogDraft, pickActiveGroup, rebaseDialogDraft, splitBlanks, switchDialogMode, type PickItem, type PickSources, type TextDraft } from "./row-card-model";

const state = (cards: RowCard[]): ParagraphState => ({ id: 1, document_id: 1, state: "assigned", hidden: false, targets: [], line_targets: null, cards });
const summary = (text: string, over: Partial<NonNullable<RowCard["change_summary"]>> = {}): NonNullable<RowCard["change_summary"]> => ({ text, segments: null, source: "manual", style: "", lang: "en", stale: false, by: "qa.member", at: null, ...over });

describe("which cards a pick shows", () => {
  const cards = [makeCard(1, { line_ids: [10, 11] }), makeCard(2, { line_ids: [12] }), makeCard(3, { line_ids: [13], editable: false })];

  it("shows every editable card of a paragraph, or the cards holding one of the picked lines", () => {
    expect(listPickedCards(state(cards), []).map((card) => card.id)).toEqual([1, 2]);
    expect(listPickedCards(state(cards), [11, 12]).map((card) => card.id)).toEqual([1, 2]);
    expect(listPickedCards(state(cards), [12]).map((card) => card.id)).toEqual([2]);
    expect(listPickedCards(undefined, [12])).toEqual([]);
  });

  it("gives the keys to the card touched last, else the top one", () => {
    const groups = groupRowCards(cards);
    expect(pickActiveGroup(groups, 2)?.id).toBe(2);
    expect(pickActiveGroup(groups, 99)?.id).toBe(1);
    expect(pickActiveGroup([], 1)).toBeNull();
  });

  it("takes out only the picked lines' own rows, and nothing that came with the document", () => {
    const row = (id: number, source_kind: MappingRow["source_kind"], source_id: number) => ({ id, source_kind, source_id }) as MappingRow;
    const rows = new Map([row(1, "line", 10), row(2, "line", 11), row(3, "paragraph", 1), row(4, "document", 1)].map((item) => [item.id, item]));
    const card = makeCard(1, { mapping_ids: [1, 2, 3, 4] });
    expect(listRemovableIds(card, rows, [11])).toEqual([2]);
    expect(listRemovableIds(card, rows, [])).toEqual([1, 2, 3]);
  });
});

describe("a card without As-is (added to the To-be)", () => {
  it("has no changed chip and nothing to compare", () => {
    expect(describeCardState(makeCard(1, { line_ids: [] }))).toBeNull();
    expect(describeCardState(makeCard(1, { line_ids: [10] }))?.tone).toBe("changed");
  });
});

describe("the cards of one row", () => {
  it("compares the changed card and shows every different text once", () => {
    const cards = [makeCard(1, { state: "same", justification: "New form." }), makeCard(2, { state: "changed", justification: "New form.", change_summary: summary("Moved.") }), makeCard(3, { state: "changed", justification: "Rule 7.", change_summary: summary("Reworded.") })];

    expect(mergeRowCards(cards)).toMatchObject({ id: 2, justification: "New form.\nRule 7.", change_summary: { text: "Moved.\nReworded.", segments: null } });
    expect(mergeRowCards(cards.slice(1, 2))).toBe(cards[1]);
    expect(mergeRowCards([])).toBeNull();
  });
});

describe("editing several cards at once", () => {
  const read = (commands: ReturnType<typeof buildCardEditCommands>) => commands.map((command) => (command.type === "save" ? command.ops : []));

  it("gives the same justification to every picked card and keeps the Change summary to its own card", () => {
    const change = { change_summary: { source: "manual" as const, text: "Own text." }, justification_extra: "New rule.", justification_base: "Old rule." };

    expect(read(buildCardEditCommands(2, [1, 2, 3], change))).toEqual([[
      { op: "edit_row", mapping_id: 1, justification_extra: "New rule.", justification_base: "Old rule." },
      { op: "edit_row", mapping_id: 2, ...change },
      { op: "edit_row", mapping_id: 3, justification_extra: "New rule.", justification_base: "Old rule." },
    ]]);
  });

  it("marks an AI justification as AI text on every picked card", () => {
    const change = { justification_extra: "New rule.", justification_from: "ai" as const };

    expect(read(buildCardEditCommands(1, [1, 2], change))).toEqual([[{ op: "edit_row", mapping_id: 1, ...change }, { op: "edit_row", mapping_id: 2, ...change }]]);
  });

  it("edits only the one card when it is not among the picked, or when only the summary changes", () => {
    expect(read(buildCardEditCommands(9, [1, 2], { justification_extra: "New rule." }))).toEqual([[{ op: "edit_row", mapping_id: 9, justification_extra: "New rule." }]]);
    expect(read(buildCardEditCommands(1, [1, 2], { change_summary: { source: "manual", text: "a" } }))).toEqual([[{ op: "edit_row", mapping_id: 1, change_summary: { source: "manual", text: "a" } }]]);
  });

  it("sends ten edits per save, the server's limit", () => {
    const ids = Array.from({ length: 23 }, (_, index) => index + 1);

    expect(read(buildCardEditCommands(1, ids, { justification_extra: "New rule." })).map((ops) => ops.length)).toEqual([10, 10, 3]);
  });
});

describe("compare lines", () => {
  const line = (kind: CompareLine["kind"], text: string, short = text): CompareLine => ({ kind, segments: [{ text, kind: "same" }], short: kind === "same" ? [] : [{ text: short, kind: "same" }] });
  const lines = [line("same", "a"), line("same", "b"), line("same", "c"), line("changed", "long text", "…text"), line("same", "d"), line("added", "e")];

  it("shows only the shortened changed lines first", () => {
    expect(listCompareItems(lines, false, new Set()).map((item) => (item.type === "line" ? item.segments[0].text : item.n))).toEqual(["…text", "e"]);
  });

  it("shows every line whole, folding three or more same lines in a row until opened", () => {
    const read = (opened: number[]) => listCompareItems(lines, true, new Set(opened)).map((item) => (item.type === "line" ? item.segments[0].text : item.n));
    expect(read([])).toEqual([3, "long text", "d", "e"]);
    expect(read([0])).toEqual(["a", "b", "c", "long text", "d", "e"]);
  });
});

describe("the Pick list", () => {
  const suggestion: SummarySuggestion = {
    texts: { brief: { en: "Print is removed.", ko: "출력이 빠짐." }, standard: { en: "Wording is changed." } }, kinds: [], numbers: { brief: { en: ["30"] } }, examples: [], entered: [], created_at: "", model: "", switched_from: "",
    justification: { en: { text: "Split by task.", origin: "bundle_other", numbers: [] }, ko: null },
  };
  const sources: PickSources = {
    suggestion,
    lists: { change_summary: [{ id: 1, text: "Wording is changed.", lang: "en", use_count: 1 }, { id: 2, text: "'__' is added.", lang: "en", use_count: 1 }, { id: 3, text: "문장을 고침.", lang: "ko", use_count: 1 }], justification: [] },
    justifications: [{ text: "Once.", rows: 1, paragraphs: 1 }, { text: "Often.", rows: 5, paragraphs: 2 }],
    summaries: [{ text: "'__' is added.", lang: "en", rows: 2 }, { text: "Order is changed.", lang: "en", rows: 1 }],
  };

  it("lists AI, the Pick list, then this bundle, each text once and in the chosen language", () => {
    expect(listPickItems("change_summary", sources, "en").map((item) => [item.section, item.text])).toEqual([
      ["ai", "Print is removed."], ["ai", "Wording is changed."], ["list", "'__' is added."], ["bundle", "Order is changed."],
    ]);
    expect(listPickItems("change_summary", sources, "ko").map((item) => item.text)).toEqual(["출력이 빠짐.", "문장을 고침."]);
    expect(listPickItems("change_summary", sources, "en")[0].numbers).toEqual(["30"]);
  });

  it("lists this bundle's justifications, most used first, under the AI one", () => {
    const items = listPickItems("justification", sources, "en");
    expect(items.map((item) => item.text)).toEqual(["Split by task.", "Often.", "Once."]);
    expect(items[0].isFromOther).toBe(true);
  });

  it("records where the text came from", () => {
    const [ai, , blank] = listPickItems("change_summary", sources, "en");
    expect(buildPickChange("change_summary", ai)).toEqual({ change_summary: { source: "ai", text: "Print is removed.", style: "brief", lang: "en" } });
    expect(blank.isBlank).toBe(true);
    expect(buildPickChange("justification", listPickItems("justification", sources, "en")[0])).toEqual({ justification_extra: "Split by task.", justification_from: "ai" });
    expect(buildPickChange("justification", listPickItems("justification", sources, "en")[1])).toEqual({ justification_extra: "Often.", justification_base: "Often." });
  });

  it("finds the blank to fill and splits the text around it", () => {
    expect(findBlank("'__' is added.")).toEqual({ start: 1, end: 3 });
    expect(findBlank("a_b")).toBeNull();
    expect(splitBlanks("'__' to '__'").filter((part) => part.isBlank)).toHaveLength(2);
  });

  it("counts this bundle's Change summaries once per text, leaving out the ones entered from Compare", () => {
    const list = [state([makeCard(1, { change_summary: summary("A.") }), makeCard(2, { change_summary: summary("B.") })]), state([makeCard(3, { change_summary: summary("B.") }), makeCard(4, { change_summary: summary("C.", { source: "compare" }) })])];
    expect(listBundleSummaries(list).map((item) => [item.text, item.rows])).toEqual([["B.", 2], ["A.", 1]]);
  });
});

describe("what Save in the window sends", () => {
  const picked: PickItem = { section: "ai", text: "Print is removed.", style: "brief", lang: "en", rows: 0, numbers: [], isFromOther: false, isBlank: false };
  const card = makeCard(1, { justification: "Old.", change_summary: summary("Before.") });

  const change = (change_summary: TextDraft, justification: TextDraft) => buildDialogEdits([card], openDialogDraft([card], { change_summary, justification }))[0]?.change;

  it("sends only the changed fields, and nothing when both stay", () => {
    expect(change({ text: "Before. ", picked: null }, { text: "Old.", picked: null })).toBeUndefined();
    expect(change({ text: "After.", picked: null }, { text: "Old.", picked: null })).toEqual({ change_summary: { source: "manual", text: "After." } });
    expect(change({ text: "Before.", picked: null }, { text: "", picked: null })).toEqual({ justification_extra: "" });
  });

  it("keeps where a picked text came from, also after it is edited", () => {
    const save = (text: string) => change({ text, picked }, { text: "Old.", picked: null });
    expect(save("Print is removed.")).toEqual({ change_summary: { source: "ai", text: "Print is removed.", style: "brief", lang: "en" } });
    expect(save("Print is removed here.")).toEqual({ change_summary: { source: "edited", text: "Print is removed here.", style: "brief", lang: "en" } });
  });

  it("sends the text of this bundle an edit started from, so the server can tell whether that one came from the AI", () => {
    const own: PickItem = { ...picked, section: "bundle", text: "Split by task.", style: null, lang: null };
    const save = (text: string) => change({ text: "Before.", picked: null }, { text, picked: own });
    expect(save("Split by task.")).toEqual({ justification_extra: "Split by task.", justification_base: "Split by task." });
    expect(save("Split by role.")).toEqual({ justification_extra: "Split by role.", justification_base: "Split by task." });
    expect(change({ text: "Split here.", picked: own }, { text: "Old.", picked: null })).toEqual({ change_summary: { source: "manual", text: "Split here.", base: "Split by task." } });
  });
});

describe("writing for several To-be at once", () => {
  const cards = [makeCard(1, { state: "same" }), makeCard(2, { row_id: 1, change_summary: summary("Moved.") }), makeCard(3, { row_id: 1, change_summary: summary("Reworded.") })];
  const place = (card_id: number, text: string) => ({ card_id, state: "changed" as const, override: null, counts: { changed: 1, added: 0, removed: 0, same: 0 }, lines: [], summary: text === "" ? [] : [{ kind: "add" as const, text }], elsewhere: 0 });
  const whole = [{ kind: "add" as const, text: "a\nb" }];
  const compare = { missing: [], summary: whole, places: [place(1, ""), place(2, "a"), place(3, "b")] };

  it("gathers the cards of one row and starts apart only when their texts differ", () => {
    expect(groupRowCards(cards).map((group) => [group.id, group.cards.length, group.merged.id])).toEqual([[1, 3, 2]]);
    expect(openDialogDraft(cards, {}).mode).toBe("each");
    expect(openDialogDraft(cards.slice(0, 2), {}).mode).toBe("one"); // 빈 글은 다른 글이 아니다
    expect(buildDialogEdits(cards, openDialogDraft(cards, {}))).toEqual([]);
  });

  it("joins the texts into one for every card, the changed card first", () => {
    const one = switchDialogMode(openDialogDraft(cards, {}), "one", cards, compare);
    expect(buildDialogEdits(cards, one)).toEqual([{ cardIds: [2, 3, 1], change: { change_summary: { source: "manual", text: "Moved.\nReworded." } } }]);
  });

  it("gives each To-be its own changes when an entered comparison is taken apart, and one text again", () => {
    const start = openDialogDraft(cards.slice(0, 2), {});
    const entered = { ...start, one: { ...start.one, change_summary: buildCompareDraft(whole) } };
    const apart = switchDialogMode(entered, "each", cards.slice(0, 2), compare);
    expect([apart.each[1].change_summary.text, apart.each[2].change_summary.text]).toEqual(["", "a"]);
    expect(buildDialogEdits(cards.slice(0, 2), apart)).toEqual([{ cardIds: [2], change: { change_summary: { source: "compare" } } }]);
    const edited = { ...entered, one: { ...entered.one, change_summary: { ...entered.one.change_summary, text: "a, fixed" } } };
    expect(buildDialogEdits(cards.slice(0, 2), edited)[0].change).toEqual({ change_summary: { source: "edited", text: "a, fixed" } }); // 원문이 남아 있을 수 있다
  });

  describe("my text left unsaved in the table's cell", () => {
    const apart = [makeCard(1, { justification: "A" }), makeCard(2, { row_id: 1, justification: "B" })];
    const mine: TextDraft = { text: "Mine.", picked: null };
    const read = (draft: ReturnType<typeof openDialogDraft>) => [draft.mode, draft.one.justification.text, draft.each[1].justification.text, draft.each[2].justification.text];

    it("waits behind One text while the To-be hold different texts, and goes everywhere when they do not", () => {
      const start = openDialogDraft(apart, {}, { justification: mine });
      expect(read(start)).toEqual(["each", "Mine.", "A", "B"]);
      expect(buildDialogEdits(apart, start)).toEqual([]);
      expect(read(openDialogDraft([apart[0], { ...apart[1], justification: "A" }], {}, { justification: mine }))).toEqual(["one", "Mine.", "Mine.", "Mine."]);
      expect(read(openDialogDraft(apart, { justification: mine }))).toEqual(["one", "Mine.", "Mine.", "Mine."]); // Pick list의 빈칸 문구는 그대로
    });

    it("does not go into the place left blank while another place holds a text", () => {
      const cards = [apart[0], { ...apart[1], justification: "" }];
      const start = openDialogDraft(cards, {}, { justification: mine });
      expect(read(start)).toEqual(["each", "Mine.", "A", ""]);
      expect(buildDialogEdits(cards, start)).toEqual([]);
    });

    it("gives way to the separate texts once they are edited, and follows into them once it is edited itself", () => {
      const start = openDialogDraft(apart, {}, { justification: mine });
      const edited = { ...start, each: { ...start.each, 1: { ...start.each[1], justification: { text: "C", picked: null } } } };
      const joined = switchDialogMode(edited, "one", apart, null);
      expect([joined.one.justification.text, joined.kept?.isIn]).toEqual(["C\nB", false]);

      const one = switchDialogMode(start, "one", apart, null);
      const reworded = switchDialogMode({ ...one, one: { ...one.one, justification: { text: "Mine, better.", picked: null } } }, "each", apart, null);
      expect([...read(reworded), reworded.kept?.isIn]).toEqual(["each", "Mine, better.", "Mine, better.", "Mine, better.", true]);
    });
  });

  it("takes the new saved texts into what was not edited after a refused save, keeping one text when it still is one", () => {
    const before = [makeCard(1, { justification: "Old." }), makeCard(2, { row_id: 1, justification: "Old." })];
    const start = openDialogDraft(before, {});
    const typed = { ...start, one: { ...start.one, change_summary: { text: "Typed.", picked: null } } };
    const after = before.map((card) => ({ ...card, justification: "New." }));
    const next = rebaseDialogDraft(typed, before, after, null);
    expect([next.mode, next.one.justification.text, next.one.change_summary.text]).toEqual(["one", "New.", "Typed."]);
    expect(rebaseDialogDraft(typed, before, [after[0], before[1]], null).mode).toBe("each");
    expect(buildDialogEdits([after[0], before[1]], rebaseDialogDraft(typed, before, [after[0], before[1]], null)).every((item) => item.change.justification_extra === undefined)).toBe(true);
  });

  describe("a place sent to later, still without a text", () => {
    const wrote = makeCard(1, { justification: "New form.", change_summary: summary("Moved.") });
    const blank = makeCard(2, { row_id: 1 });
    const same = makeCard(3, { row_id: 1, state: "same" });
    const row = [wrote, blank, same];

    it("keeps the row marked as unwritten while one place that needs a text is blank", () => {
      expect(mergeRowCards(row)).toMatchObject({ justification: "New form.", no_justification: true, no_change_summary: true });
      expect(mergeRowCards([wrote, same])).toMatchObject({ no_justification: false, no_change_summary: false });
      expect(listBlankCards(row, "change_summary").map((card) => card.id)).toEqual([2]);
    });

    it("fills only that place when the one text is saved as it is", () => {
      const start = openDialogDraft(row, {});
      expect(start.mode).toBe("one");
      expect(buildDialogEdits(row, start)).toEqual([
        { cardIds: [2], change: { change_summary: { source: "manual", text: "Moved." } }, isFill: true },
        { cardIds: [2], change: { justification_extra: "New form." }, isFill: true },
      ]);
    });

    it("writes an edited text to every place and still fills the other field", () => {
      const start = openDialogDraft(row, {});
      expect(buildDialogEdits(row, { ...start, one: { ...start.one, change_summary: { text: "Split.", picked: null } } })).toEqual([
        { cardIds: [1, 2, 3], change: { change_summary: { source: "manual", text: "Split." } } },
        { cardIds: [2], change: { justification_extra: "New form." }, isFill: true },
      ]);
    });

    it("writes the one text into the unchanged blank place too once One text is picked, or the cell would stay split", () => {
      const start = openDialogDraft([wrote, same], {}, { justification: { text: "", picked: null } });
      const apart = start.mode === "each" ? start : switchDialogMode(start, "each", [wrote, same], null);
      const one = switchDialogMode({ ...apart, kept: undefined }, "one", [wrote, same], null);

      expect(buildDialogEdits([wrote, same], one)).toEqual([
        { cardIds: [3], change: { change_summary: { source: "manual", text: "Moved." } } },
        { cardIds: [3], change: { justification_extra: "New form." } },
      ]);
      expect(buildDialogEdits([wrote, same], switchDialogMode(one, "each", [wrote, same], null))).toEqual([]);
    });

    it("fills nothing when the row is turned to unchanged", () => {
      expect(buildDialogEdits(row, { ...openDialogDraft(row, {}), override: "unchanged" })).toEqual([{ cardIds: [1, 2, 3], change: { unchanged_override: "unchanged" } }]);
    });

    it("never fills with the coloured comparison of another place: the window opens apart, and entering it again is sent as a comparison", () => {
      const coloured = makeCard(1, { justification: "New form.", change_summary: summary("a\nb", { source: "compare", segments: whole }) });
      const start = openDialogDraft([coloured, blank], {});
      expect(start.mode).toBe("each");
      expect(buildDialogEdits([coloured, blank], start)).toEqual([]);
      const one = switchDialogMode(start, "one", [coloured, blank], compare);
      expect(buildDialogEdits([coloured, blank], one)).toEqual([{ cardIds: [2], change: { justification_extra: "New form." }, isFill: true }]);
      const entered = { ...one, one: { ...one.one, change_summary: buildCompareDraft(whole) } };
      expect(buildDialogEdits([coloured, blank], entered)[0]).toEqual({ cardIds: [1, 2], change: { change_summary: { source: "compare" } } });
    });
  });

  it("sends what a person wrote to the AI, not a comparison put in as it is, nor N/A", () => {
    const typed = (text: string): TextDraft => ({ text, picked: null });
    expect(buildEntered({ change_summary: buildCompareDraft(whole), justification: typed("N/A") })).toBeUndefined();
    expect(buildEntered({ change_summary: { ...buildCompareDraft(whole), text: "a, fixed", segments: undefined }, justification: typed(" Audit. ") })).toEqual({ change_summary: "a, fixed", justification: "Audit." });
    expect(buildEntered({ change_summary: typed(""), justification: typed("a".repeat(1200)) })?.justification).toHaveLength(1000); // 여러 To-be의 글을 이은 칸
  });

  it("says a stored answer has not seen the text written since, unless the text came from it", () => {
    const suggestion: SummarySuggestion = { texts: { brief: { en: "Print is removed." } }, kinds: [], numbers: {}, examples: [], entered: ["justification"], created_at: "", model: "", switched_from: "", justification: {} };
    const drafts = (change_summary: string, justification = "") => ({ change_summary: { text: change_summary, picked: null }, justification: { text: justification, picked: null } });
    expect(hasUnusedText(drafts("", "Audit."), suggestion)).toBe(false);
    expect(hasUnusedText(drafts("Print is removed."), suggestion)).toBe(false);
    expect(hasUnusedText(drafts("My own words."), suggestion)).toBe(true);
  });
});
