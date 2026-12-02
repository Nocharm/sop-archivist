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
  it("blames the target, not the neighbors, for a table or a caption", () => {
    expect(readPickTools([], "table").map((tool) => tool.reasonKey)).toEqual(Array(4).fill("assign.pick.why.notSentence"));
    expect(reasonOf([on("split")], "merge_prev", "caption")).toBe("assign.pick.why.captionNoJoin");
    expect(reasonOf([on("split")], "pair", "caption")).toBe("assign.pick.why.captionNoJoin");
  });
  it("every reason the tools can give has en and ko text", () => {
    const keys = [...new Set(readPickTools([], "table").concat(readPickTools([]), readPickTools([on("pair_prev"), on("pair_next")]), readPickTools([], "caption")).map((tool) => tool.reasonKey).filter((key) => key !== null))];
    for (const key of keys) {
      expect(MESSAGES.en[key as string], `add the en message ${key}`).toBeTruthy();
      expect(MESSAGES.ko[key as string], `add the ko message ${key}`).toBeTruthy();
    }
  });
});
