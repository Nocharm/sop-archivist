// 쓰기 줄의 다시 하기 차례 - Ctrl+Y는 앞의 되돌리기 · 새 쓰기의 답을 기다린 뒤에 다시 할 것을 고른다(검토 M1), 취소한 확인 창의 다시 하기는 돌아온다(L8)
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./api";
import type { MappingWrite } from "./api-assign";
import type { AssignCommand } from "./assign-model";
import { useAssignQueue, type AssignQueue, type AssignQueueHandlers } from "./use-assign-queue";

vi.mock("./api-assign", () => ({
  saveMappings: vi.fn(),
  undoMappings: vi.fn(),
  sendExactMatches: vi.fn(),
  replaceJustifications: vi.fn(),
}));

const api = await import("./api-assign");
const saveMappings = vi.mocked(api.saveMappings);
const undoMappings = vi.mocked(api.undoMappings);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeWrite(revision: number): MappingWrite {
  return { revision, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {}, coverage: {} as MappingWrite["coverage"], marks_removed: 0 };
}

function makeSave(id: number): AssignCommand {
  return { type: "save", ops: [{ op: "set", sources: [{ kind: "paragraph", id }], targets: [{ kind: "paragraph", id: 900 + id }] }], sources: [{ kind: "paragraph", id }], pick: null };
}

/** 답을 손으로 보내는 약속 */
function makeDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function makeHandlers(): AssignQueueHandlers & { writes: { command: AssignCommand; via: string }[] } {
  const writes: { command: AssignCommand; via: string }[] = [];
  return {
    writes,
    readRevision: () => 1,
    onWrite: (_write, command, via) => {
      writes.push({ command, via });
    },
    onParagraph: vi.fn(),
    onObjects: vi.fn(),
    onConflict: vi.fn(async () => undefined),
    onRefused: vi.fn(),
    onStaleUndo: vi.fn(),
    onNothingToRedo: vi.fn(),
  };
}

let unmount: (() => void) | null = null;

function renderQueue(handlers: AssignQueueHandlers): { current: AssignQueue } {
  const ref: { current: AssignQueue | null } = { current: null };
  function Probe() {
    ref.current = useAssignQueue(7, handlers);
    return null;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(Probe)));
  unmount = () => act(() => root.unmount());
  return ref as { current: AssignQueue };
}

/** 줄이 약속을 이어 받을 틈 */
async function flush() {
  await act(async () => {
    for (let n = 0; n < 5; n += 1) await Promise.resolve();
  });
}

afterEach(() => {
  unmount?.();
  unmount = null;
  vi.clearAllMocks();
});

describe("useAssignQueue waitSettled", () => {
  it("lets go when every write is answered, and right away when the line has stopped", async () => {
    const queue = renderQueue(makeHandlers());
    const answer = makeDeferred<MappingWrite>();
    saveMappings.mockReturnValueOnce(answer.promise).mockRejectedValueOnce(new Error("offline"));
    const settled = vi.fn();
    act(() => queue.current.enqueue(makeSave(1)));
    void queue.current.waitSettled().then(settled);
    await flush();
    expect(settled).not.toHaveBeenCalled();
    answer.resolve(makeWrite(2));
    await flush();
    expect(settled).toHaveBeenCalledTimes(1);

    act(() => queue.current.enqueue(makeSave(2)));
    void queue.current.waitSettled().then(settled);
    await flush();
    expect(queue.current.state.halted).not.toBeNull();
    expect(settled).toHaveBeenCalledTimes(2);
  });
});

describe("useAssignQueue undo from the bottom sheet", () => {
  const makeSheetSave = (id: number): AssignCommand => ({ ...(makeSave(id) as Extract<AssignCommand, { type: "save" }>), isSheet: true });
  /** 화면이 하는 그대로 - 되돌릴 차례일 때만 세운다 */
  const undoSheet = (queue: { current: AssignQueue }) => {
    const will = queue.current.willUndoSheet();
    if (will) act(() => queue.current.enqueue({ type: "undo", onlySheet: true }));
    return will;
  };

  it("takes back a sheet write, once, and never a send made in the Trees after or before it", async () => {
    const queue = renderQueue(makeHandlers());
    saveMappings.mockResolvedValue(makeWrite(2));
    undoMappings.mockResolvedValue(makeWrite(3));
    expect(undoSheet(queue)).toBe(false); // 새로 연 화면 - 서버의 내 마지막 저장을 되돌리지 않는다

    act(() => queue.current.enqueue(makeSave(1)));
    act(() => queue.current.enqueue(makeSheetSave(2)));
    await flush();
    expect([undoSheet(queue), undoSheet(queue)]).toEqual([true, false]); // 답이 오기 전에 두 번 눌렀다
    await flush();
    expect(undoMappings).toHaveBeenCalledTimes(1);

    act(() => queue.current.enqueue(makeSheetSave(3)));
    act(() => queue.current.enqueue(makeSave(4)));
    await flush();
    expect(undoSheet(queue)).toBe(false);
    act(() => queue.current.enqueue({ type: "undo" })); // Tree의 Ctrl+Z는 그대로
    await flush();
    expect(undoMappings).toHaveBeenCalledTimes(2);
    expect(undoSheet(queue)).toBe(true);
  });

  it("takes back the sheet write still on its way, and drops the undo when that write is refused", async () => {
    const handlers = makeHandlers();
    const queue = renderQueue(handlers);
    saveMappings.mockResolvedValueOnce(makeWrite(2));
    undoMappings.mockResolvedValue(makeWrite(3));
    act(() => queue.current.enqueue(makeSave(1)));
    await flush();
    let refuse: (error: unknown) => void = () => undefined;
    saveMappings.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    act(() => queue.current.enqueue(makeSheetSave(2)));
    expect(undoSheet(queue)).toBe(true);
    refuse(new ApiError(422, "no"));
    await flush();

    expect(handlers.onRefused).toHaveBeenCalledTimes(1);
    expect(undoMappings).not.toHaveBeenCalled(); // 앞의 보내기를 대신 되돌리지 않았다
    expect(queue.current.unsettled).toEqual([]);

    const answer = makeDeferred<MappingWrite>();
    saveMappings.mockReturnValueOnce(answer.promise);
    act(() => queue.current.enqueue(makeSheetSave(3)));
    expect(undoSheet(queue)).toBe(true);
    answer.resolve(makeWrite(4));
    await flush();
    expect(undoMappings).toHaveBeenCalledTimes(1);
  });
});

describe("useAssignQueue save that changed nothing", () => {
  it("leaves no turn of its own - the next undo takes back the write before it", async () => {
    const queue = renderQueue(makeHandlers());
    saveMappings.mockResolvedValueOnce(makeWrite(2)).mockResolvedValueOnce({ ...makeWrite(2), changed: false });
    act(() => queue.current.enqueue(makeSave(1)));
    await flush();
    const before = queue.current.peekUndoEntry();
    act(() => queue.current.enqueue({ type: "save", ops: [{ op: "edit_row", mapping_id: 9, only_blank: true, justification_extra: "New form." }], sources: [], pick: null }));
    await flush();

    expect(queue.current.unsettled).toEqual([]);
    expect(queue.current.peekUndoEntry()).toBe(before);
  });
});

describe("useAssignQueue redo", () => {
  it("redoes the write an undo still on its way takes back, instead of saying there is nothing to redo", async () => {
    // Arrange - A를 보냈고, 되돌리기는 아직 답이 없다
    const handlers = makeHandlers();
    const queue = renderQueue(handlers);
    const sent = makeSave(1);
    saveMappings.mockResolvedValue(makeWrite(2));
    act(() => queue.current.enqueue(sent));
    await flush();
    const undo = makeDeferred<MappingWrite>();
    undoMappings.mockReturnValueOnce(undo.promise);
    act(() => queue.current.enqueue({ type: "undo" }));
    await flush();

    // Act - 답이 오기 전에 Ctrl+Y, 그 뒤에 되돌리기 답
    let accepted = false;
    act(() => {
      accepted = queue.current.redo();
    });
    expect(queue.current.isRedoWaiting).toBe(true);
    expect(queue.current.canRedo).toBe(false);
    undo.resolve(makeWrite(3));
    await flush();

    // Assert - A를 다시 보냈다
    expect(accepted).toBe(true);
    expect(handlers.onNothingToRedo).not.toHaveBeenCalled();
    expect(saveMappings).toHaveBeenCalledTimes(2);
    expect(saveMappings.mock.calls[1][1].ops).toEqual(sent.type === "save" ? sent.ops : []);
    expect(handlers.writes.map((write) => write.via)).toEqual(["do", "undo", "redo"]);
    expect(queue.current.canRedo).toBe(false);
  });

  it("redoes the newest undo when undo and redo are pressed quickly one after the other", async () => {
    // Arrange - A, B를 보내고 B를 되돌렸다(다시 하기 차례 [B])
    const handlers = makeHandlers();
    const queue = renderQueue(handlers);
    const [first, second] = [makeSave(1), makeSave(2)];
    saveMappings.mockResolvedValue(makeWrite(2));
    undoMappings.mockResolvedValueOnce(makeWrite(3));
    act(() => queue.current.enqueue(first));
    act(() => queue.current.enqueue(second));
    act(() => queue.current.enqueue({ type: "undo" }));
    await flush();
    const undo = makeDeferred<MappingWrite>();
    undoMappings.mockReturnValueOnce(undo.promise);

    // Act - A도 되돌리고 답 전에 Ctrl+Y
    act(() => queue.current.enqueue({ type: "undo" }));
    act(() => {
      queue.current.redo();
    });
    undo.resolve(makeWrite(4));
    await flush();

    // Assert - 마지막으로 되돌린 A를 다시 보냈고, B는 다시 하기 차례에 남았다
    expect(saveMappings.mock.calls.at(-1)?.[1].ops).toEqual(first.type === "save" ? first.ops : []);
    expect(queue.current.canRedo).toBe(true);
  });

  it("has nothing to redo once a new write pressed before Ctrl+Y is accepted", async () => {
    // Arrange - X를 보내고 되돌렸다(다시 하기 차례 [X]), Y는 아직 답이 없다
    const handlers = makeHandlers();
    const queue = renderQueue(handlers);
    saveMappings.mockResolvedValueOnce(makeWrite(2));
    undoMappings.mockResolvedValueOnce(makeWrite(3));
    act(() => queue.current.enqueue(makeSave(1)));
    act(() => queue.current.enqueue({ type: "undo" }));
    await flush();
    const fresh = makeDeferred<MappingWrite>();
    saveMappings.mockReturnValueOnce(fresh.promise);
    act(() => queue.current.enqueue(makeSave(2)));

    // Act - Y의 답 전에 Ctrl+Y
    act(() => {
      queue.current.redo();
    });
    expect(queue.current.isRedoWaiting).toBe(true);
    fresh.resolve(makeWrite(4));
    await flush();

    // Assert - X를 Y 위에 다시 앉히지 않았다
    expect(saveMappings).toHaveBeenCalledTimes(2);
    expect(handlers.onNothingToRedo).toHaveBeenCalledTimes(1);
    expect(queue.current.canRedo).toBe(false);
  });

  it("says there is nothing to redo right away when the queue is idle and the list is empty", () => {
    const queue = renderQueue(makeHandlers());

    let accepted = true;
    act(() => {
      accepted = queue.current.redo();
    });

    expect(accepted).toBe(false);
  });

  it("gives a redo back to the list when its confirm window is cancelled (review L8)", () => {
    const queue = renderQueue(makeHandlers());
    const edit: AssignCommand = { type: "paragraph_edit", side: "asis", input: { op: "attach_up", document_id: 7, line_ids: [70] } };

    act(() => queue.current.restoreRedo(edit));

    expect(queue.current.canRedo).toBe(true);
  });
});
