import { describe, expect, it, vi } from "vitest";

import { MAX_CONFLICT_RETRIES, classifyFailure, createCommandQueue, isIdle, listUnsettled, shouldHalt, type QueuedCommand } from "./command-queue";

const command = (id: string, kind = "assign"): QueuedCommand<string> => ({ id, kind, payload: `payload-${id}` });

describe("command queue", () => {
  it("sends one command at a time in the order pressed", () => {
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));

    const first = queue.take();

    expect(first?.id).toBe("a");
    expect(queue.take()).toBeNull(); // 달리는 동안 다음 것은 나가지 않는다
    queue.settle("a");
    expect(queue.take()?.id).toBe("b");
    queue.settle("b");
    expect(queue.take()).toBeNull();
    expect(isIdle(queue.getState())).toBe(true);
  });

  it("carries the payload captured when pressed", () => {
    const queue = createCommandQueue<{ sources: number[] }>();
    const sources = [7, 8];
    queue.push({ id: "a", kind: "assign", payload: { sources: [...sources] } });
    sources.push(9); // 누른 뒤 고름이 바뀌어도 줄에 선 명령은 그대로다

    expect(queue.take()?.payload.sources).toEqual([7, 8]);
  });

  it("settle of another id changes nothing", () => {
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.take();

    queue.settle("zzz");

    expect(queue.getState().running?.id).toBe("a");
  });

  it("a refused command is settled and the next one goes out", () => {
    // 착수 결정 K2 - 거절되면 그 명령만 버리고 뒤에 줄 선 명령은 멈추지 않고 이어 간다
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));
    const refused = queue.take();
    expect(shouldHalt(classifyFailure(422, "line_target_not_open"))).toBe(false);

    queue.settle(refused?.id ?? "");

    expect(queue.take()?.id).toBe("b");
    expect(queue.getState().halted).toBeNull();
  });

  it("requeue puts the running command back at the front", () => {
    // 409 revision_conflict - 다시 읽은 뒤 그 명령부터 이어 보낸다(N9-R12)
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));
    queue.take();

    queue.requeue("a");

    expect(queue.getState().running).toBeNull();
    expect(queue.getState().waiting.map((item) => item.id)).toEqual(["a", "b"]);
    expect(queue.take()?.id).toBe("a");
  });

  it("a failed command halts the queue until retry", () => {
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));
    queue.take();

    queue.fail("a", "offline");

    expect(queue.getState().halted).toEqual({ command: command("a"), reason: "offline" });
    expect(queue.take()).toBeNull();
    queue.retry();
    expect(queue.getState().halted).toBeNull();
    expect(queue.take()?.id).toBe("a"); // 멈춘 것이 먼저 다시 나간다
  });

  it("remove takes only the named waiting commands, never the running one", () => {
    const queue = createCommandQueue<string>();
    for (const id of ["a", "b", "c", "d"]) queue.push(command(id));
    queue.take();

    const removed = queue.remove(new Set(["a", "b", "d"]));

    expect(removed.map((item) => item.id)).toEqual(["b", "d"]);
    expect(queue.getState().running?.id).toBe("a");
    expect(queue.getState().waiting.map((item) => item.id)).toEqual(["c"]);
    expect(queue.remove(new Set(["zzz"]))).toEqual([]);
  });

  it("drop clears the halted command and everything waiting, not the running one", () => {
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));
    queue.push(command("c"));
    queue.take();
    queue.fail("a", "offline");

    expect(queue.drop().map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(isIdle(queue.getState())).toBe(true);

    queue.push(command("d"));
    queue.push(command("e"));
    queue.take();
    expect(queue.drop().map((item) => item.id)).toEqual(["e"]);
    expect(queue.getState().running?.id).toBe("d");
    expect(queue.drop()).toEqual([]);
  });

  it("notifies subscribers on every change and stops after unsubscribe", () => {
    const queue = createCommandQueue<string>();
    const listener = vi.fn();
    const unsubscribe = queue.subscribe(listener);

    queue.push(command("a"));
    queue.take();
    queue.settle("a");
    unsubscribe();
    queue.push(command("b"));

    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("lists what is not settled yet: running, halted, then waiting", () => {
    const queue = createCommandQueue<string>();
    queue.push(command("a"));
    queue.push(command("b"));
    queue.take();

    expect(listUnsettled(queue.getState()).map((item) => item.id)).toEqual(["a", "b"]);
    queue.fail("a", "offline");
    expect(listUnsettled(queue.getState()).map((item) => item.id)).toEqual(["a", "b"]);
    expect(isIdle(queue.getState())).toBe(false);
  });
});

describe("classifyFailure", () => {
  it.each([
    [409, "revision_conflict", "conflict"],
    // 되돌리기 거절도 409지만 다시 읽고 보내도 같은 답이다 - 거절로 친다
    [409, "undo_conflict", "refused"],
    [409, null, "refused"],
    [422, "line_target_not_open", "refused"],
    [404, "bundle_not_found", "refused"],
    [403, null, "refused"],
    [500, null, "broken"],
    [502, null, "broken"],
    [null, null, "broken"],
  ] as const)("status %s code %s is %s", (status, code, expected) => {
    expect(classifyFailure(status, code)).toBe(expected);
  });
});

describe("shouldHalt", () => {
  it("never halts on a refusal, always on a broken send", () => {
    expect(shouldHalt("refused")).toBe(false);
    expect(shouldHalt("refused", 9)).toBe(false);
    expect(shouldHalt("broken")).toBe(true);
  });

  it("keeps going after a conflict until the same command conflicts too many times in a row", () => {
    expect(shouldHalt("conflict", 1)).toBe(false);
    expect(shouldHalt("conflict", MAX_CONFLICT_RETRIES)).toBe(false);
    expect(shouldHalt("conflict", MAX_CONFLICT_RETRIES + 1)).toBe(true);
  });
});
