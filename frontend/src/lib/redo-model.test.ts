// 다시 하기(Ctrl+Y) 규칙 - 되돌린 명령을 다시 보낼 꼴, 차례(createUndoBook), 되돌린 뒤 커서를 옮길 곳
import { describe, expect, it } from "vitest";

import type { AssignCommand } from "./assign-model";
import type { UndoEntry } from "./paragraph-model";
import { buildRedoCommand, createUndoBook, isUndoneAs, MAX_REDO_ENTRIES, planFollow, pushRedo } from "./redo-model";

function makeSave(id: number): AssignCommand {
  return { type: "save", ops: [{ op: "set", sources: [{ kind: "paragraph", id }], targets: [{ kind: "paragraph", id: 900 + id }] }], sources: [{ kind: "paragraph", id }], pick: null };
}

function makeEdit(op: "hide" | "attach_up", confirm?: boolean): AssignCommand {
  return { type: "paragraph_edit", side: "asis", input: { op, document_id: 7, line_ids: [70], ...(confirm === undefined ? {} : { confirm }) } };
}

const MAPPING: () => UndoEntry = () => ({ kind: "mapping" });
const EDIT: () => UndoEntry = () => ({ kind: "paragraph", documentId: 7, side: "asis" });

describe("buildRedoCommand", () => {
  it("drops the confirmation of a paragraph edit so the server asks again before removing mappings", () => {
    const redo = buildRedoCommand(makeEdit("attach_up", true));

    expect(redo.type === "paragraph_edit" && redo.input.confirm).toBeUndefined();
  });

  it("keeps hide's confirmation - hiding never asks (user decision 2026-12-10)", () => {
    const redo = buildRedoCommand(makeEdit("hide", true));

    expect(redo.type === "paragraph_edit" && redo.input.confirm).toBe(true);
  });

  it("sends a save again as it was", () => {
    const save = makeSave(1);

    expect(buildRedoCommand(save)).toBe(save);
  });
});

describe("isUndoneAs", () => {
  it("matches the kind of entry with the kind the server undid", () => {
    expect(isUndoneAs(MAPPING(), "mapping")).toBe(true);
    expect(isUndoneAs(MAPPING(), "objects")).toBe(false); // 매핑 칸인데 서버가 게이트째 되돌렸다(검토 F5)
    expect(isUndoneAs({ kind: "object_send", sides: ["asis"] }, "objects")).toBe(true);
    expect(isUndoneAs(EDIT(), "paragraph")).toBe(true);
  });
});

describe("pushRedo", () => {
  it("forgets the oldest past the limit", () => {
    let stack: AssignCommand[] = [];
    for (let n = 0; n <= MAX_REDO_ENTRIES; n += 1) stack = pushRedo(stack, makeSave(n));

    expect(stack).toHaveLength(MAX_REDO_ENTRIES);
    expect(stack[0]).toEqual(makeSave(1));
  });
});

describe("createUndoBook", () => {
  it("redoes undone writes in reverse order of undoing", () => {
    const book = createUndoBook();
    const [first, second] = [makeSave(1), makeSave(2)];
    book.recordWrite([MAPPING()], first);
    book.recordWrite([MAPPING()], second);

    book.takeUndone("mapping");
    book.takeUndone("mapping");

    expect(book.countRedo()).toBe(2);
    expect(book.takeRedo()).toBe(first);
    expect(book.takeRedo()).toBe(second);
    expect(book.takeRedo()).toBeNull();
  });

  it("lets a redone write be undone and redone again", () => {
    const book = createUndoBook();
    const save = makeSave(1);
    book.recordWrite([MAPPING()], save);
    book.takeUndone("mapping");
    const redo = book.takeRedo();
    if (redo === null) throw new Error("expected a command to redo");

    book.recordWrite([MAPPING()], redo);
    book.takeUndone("mapping");

    expect(book.takeRedo()).toBe(save);
  });

  it("empties the redo list when a new write is accepted, but not for a redone one", () => {
    const book = createUndoBook();
    book.recordWrite([MAPPING()], makeSave(1));
    book.recordWrite([MAPPING()], makeSave(2));
    book.takeUndone("mapping");
    book.takeUndone("mapping");
    const redo = book.takeRedo();
    if (redo === null) throw new Error("expected a command to redo");

    book.recordWrite([MAPPING()], redo);
    expect(book.countRedo()).toBe(1);

    book.recordWrite([MAPPING()], makeSave(3));
    expect(book.countRedo()).toBe(0);
  });

  it("counts a confirmed edit from a redo's confirm window as part of the redo", () => {
    const book = createUndoBook();
    book.recordWrite([MAPPING()], makeSave(1));
    book.recordWrite([EDIT()], makeEdit("attach_up", true));
    book.takeUndone("paragraph");
    book.takeUndone("mapping");
    book.takeRedo(); // 저장 - 다시 보냄
    const asked = book.takeRedo(); // 확인을 뺀 조작 - 서버가 다시 묻는다
    if (asked === null || asked.type !== "paragraph_edit") throw new Error("expected the edit to redo");
    const confirmed: AssignCommand = { ...asked, input: { ...asked.input, confirm: true } };

    book.markRedo(confirmed);

    expect(book.isRedo(confirmed)).toBe(true);
  });

  it("redoes a two-record edit only once both records are undone", () => {
    const book = createUndoBook();
    const edit = makeEdit("attach_up");
    book.recordWrite([EDIT(), EDIT()], edit);

    book.takeUndone("paragraph");
    expect(book.countRedo()).toBe(0);

    book.takeUndone("paragraph");
    expect(book.takeRedo()).toBe(edit);
  });

  it("has nothing to redo for an undo the server found on its own (empty list after reload)", () => {
    const book = createUndoBook();

    book.takeUndone("mapping");

    expect(book.countRedo()).toBe(0);
  });

  it("does not redo a save when the server undid a table/figure send instead", () => {
    const book = createUndoBook();
    book.recordWrite([MAPPING()], makeSave(1));

    book.takeUndone("objects");

    expect(book.countRedo()).toBe(0);
  });

  it("counts an unanswered undo that went through as undone", () => {
    const book = createUndoBook();
    const save = makeSave(1);
    book.recordWrite([MAPPING()], save);

    book.takeUndone(null);

    expect(book.takeRedo()).toBe(save);
  });

  it("drops a refused undo without anything to redo", () => {
    const book = createUndoBook();
    book.recordWrite([MAPPING()], makeSave(1));
    book.recordWrite([EDIT()], makeEdit("hide", true));

    book.dropUndo();

    expect(book.countRedo()).toBe(0);
    expect(book.peekUndo().kind).toBe("mapping");
  });
});

describe("planFollow", () => {
  it("moves to the one paragraph an undo or redo touched", () => {
    expect(planFollow([12])).toEqual({ kind: "move", paragraphId: 12 });
    expect(planFollow([12, 12])).toEqual({ kind: "move", paragraphId: 12 });
  });

  it("only counts when it touched several (Batch · Justification replace · a whole document)", () => {
    expect(planFollow([12, 13, 14])).toEqual({ kind: "count", n: 3 });
  });

  it("does nothing when no As-is paragraph was touched (New tab marks)", () => {
    expect(planFollow([])).toBeNull();
  });
});
