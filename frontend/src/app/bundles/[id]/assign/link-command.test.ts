import { describe, expect, it } from "vitest";

import type { AssignMenuAction, AssignMenuItem } from "@/lib/assign-context-menu-model";
import { MESSAGES } from "@/lib/i18n-messages";

import { readPickTools } from "./link-command";

const on = (action: AssignMenuAction): AssignMenuItem => ({ action, enabled: true });
const off = (action: AssignMenuAction, reasonKey: string): AssignMenuItem => ({ action, enabled: false, reasonKey });
const reasonOf = (items: AssignMenuItem[], id: string, kind?: string) => readPickTools(items, kind).find((tool) => tool.id === id)?.reasonKey;

describe("readPickTools reasons", () => {
  it("tells above from below when there is no neighbor", () => {
    const items = [on("split"), off("merge_prev", "assign.ctx.why.noNeighbor"), on("merge_next"), on("pair_pick")];
    expect(reasonOf(items, "merge_prev")).toBe("assign.pick.why.noPrev");
    expect(reasonOf(items, "merge_next")).toBeNull();
  });
  it("explains a merge button that is missing because the neighbor is in the other language", () => {
    const items = [on("split"), on("pair_next"), on("pair_pick")];
    expect(reasonOf(items, "merge_next")).toBe("assign.pick.why.otherLangNext");
    expect(reasonOf(items, "merge_prev")).toBe("assign.pick.why.noPrev");
    expect(reasonOf(items, "pair")).toBeNull();
  });
  it("gives the real reason when the pair item is off - already paired, unsaved", () => {
    const paired = [on("split"), off("pair_next", "split.menu.why.alreadyPaired"), on("unpair")];
    expect(reasonOf(paired, "merge_next")).toBe("assign.pick.why.mergeAlreadyPaired");
    expect(reasonOf([off("pair_prev", "assign.ctx.why.neighborUnsaved")], "merge_prev")).toBe("assign.pick.why.neighborUnsavedPrev");
    expect(reasonOf([off("pair_next", "assign.ctx.why.readOnly")], "merge_next")).toBe("assign.ctx.why.readOnly");
  });
  it("tells above from below on the pair tool too", () => {
    expect(reasonOf([off("pair_next", "assign.ctx.why.neighborNotText")], "pair")).toBe("assign.pick.why.neighborNotTextNext");
  });
  it("blames the target, not the neighbors, for a table or a caption", () => {
    expect(readPickTools([], "table").map((tool) => tool.reasonKey)).toEqual(Array(4).fill("assign.pick.why.notSentence"));
    expect(reasonOf([on("split")], "merge_prev", "caption")).toBe("assign.pick.why.captionNoJoin");
    expect(reasonOf([on("split")], "pair", "caption")).toBe("assign.pick.why.captionNoJoin");
  });
  it("every reason the tools can give has en and ko text", () => {
    const keys = [...new Set(readPickTools([], "table").concat(readPickTools([]), readPickTools([on("pair_prev"), on("pair_next")]), readPickTools([off("pair_next", "split.menu.why.alreadyPaired")]), readPickTools([], "caption")).map((tool) => tool.reasonKey).filter((key) => key !== null))];
    for (const key of keys) {
      expect(MESSAGES.en[key as string], `add the en message ${key}`).toBeTruthy();
      expect(MESSAGES.ko[key as string], `add the ko message ${key}`).toBeTruthy();
    }
  });
});
