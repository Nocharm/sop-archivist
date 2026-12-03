// 내보내기 화면의 셈 - 남은 일 목록 나누기(0인 항목 접기 · 알림 · Go 주소), 흐린 칸, 묶음 첫 행, 열 비율 · 띠

import { describe, expect, it } from "vitest";

import type { PreviewRow, UnresolvedItem } from "./api-export";
import { groupUnresolved, isGroupStart, isSharedCell, listBandTones, toColumnPercents } from "./export-model";

const item = (key: string, count: number, extra: Partial<UnresolvedItem> = {}): UnresolvedItem => ({ key, count, href: `/bundles/4/assign?group=${count}`, notice: false, ...extra });
const row = (groupId: number | null, shared: number[] = []): PreviewRow => ({
  cells: ["SOP-QA-0101", "3", "7.5", "Record.", "", "", "", "", ""],
  meta: groupId === null ? null : { group_id: groupId, mapping_id: null, shared_cols: shared },
});

describe("groupUnresolved", () => {
  it("keeps items with a count as rows, folds zeros and shows notices only when they have a count", () => {
    const items = [item("unassignedGroups", 5), item("partialGroups", 0), item("failedDocuments", 0), item("trackedChanges", 1, { notice: true }), item("other", 0, { notice: true })];

    const groups = groupUnresolved(items);

    expect(groups.open.map((entry) => entry.key)).toEqual(["unassignedGroups"]);
    expect(groups.done.map((entry) => entry.key)).toEqual(["partialGroups", "failedDocuments"]);
    expect(groups.notices.map((entry) => entry.key)).toEqual(["trackedChanges"]);
    // Go는 서버가 보낸 주소 그대로 - 배정 화면의 그 묶음
    expect(groups.open[0].href).toBe("/bundles/4/assign?group=5");
  });
});

describe("shared cells", () => {
  it("reads the columns the server marked", () => {
    const shared = row(7, [0, 1, 2]);

    expect([0, 1, 2, 3, 8].map((column) => isSharedCell(shared, column))).toEqual([true, true, true, false, false]);
    expect(isSharedCell(row(null), 0)).toBe(false);
  });

  it("starts a group where the group id changes and treats rows without meta as their own", () => {
    const rows = [row(7), row(7), row(8), row(null), row(null)];

    expect(rows.map((_, index) => isGroupStart(rows, index))).toEqual([true, false, true, true, true]);
  });
});

describe("column layout", () => {
  it("turns ratios into percents that add up to 100", () => {
    const percents = toColumnPercents([1, 1, 2]);

    expect(percents).toEqual([25, 25, 50]);
    expect(toColumnPercents([0, 0])).toEqual([50, 50]);
  });

  it("spreads band tones over their columns", () => {
    expect(listBandTones([{ label: "As-is", span: 2, tone: "asis" }, { label: "To-be", span: 1, tone: "tobe" }], 4)).toEqual(["asis", "asis", "tobe", null]);
  });
});
