// 검토 요청 조건 카드 - Fail을 위, Pass를 아래로 나누고 각각 앞 몇 개만 보인 뒤 나머지 수를 센다.
import { describe, expect, it } from "vitest";

import { countOpenRows, GATE_STAGE, pickOpenRowsLabel, splitGates } from "./review-gates";
import { NEXT_ACTION_STAGE } from "./stages";

const gate = (key: string, ok: boolean) => ({ key, ok });

describe("splitGates", () => {
  it("puts failing gates first and counts the hidden rest", () => {
    const gates = [gate("a", false), gate("b", true), gate("c", false), gate("d", false), gate("e", true), gate("f", false), gate("g", false)];

    const split = splitGates(gates, 3);

    expect(split.fail.map((item) => item.key)).toEqual(["a", "c", "d"]);
    expect(split.failHidden).toBe(2);
    expect(split.pass.map((item) => item.key)).toEqual(["b", "e"]);
    expect(split.passHidden).toBe(0);
  });

  it("shows everything when asked", () => {
    const gates = [gate("a", false), gate("b", false), gate("c", false), gate("d", false)];

    expect(splitGates(gates, Infinity).fail).toHaveLength(4);
  });
});

describe("countOpenRows", () => {
  it("adds the unit blockers and the figures inside them", () => {
    const blockers = [
      { code: "units_unassigned", count: 3, figures: 1 },
      { code: "units_on_hold", count: 2 },
      { code: "targets_on_hold", count: 5 },
    ];
    expect(countOpenRows(blockers)).toEqual({ rows: 5, figures: 1 });
    expect(countOpenRows([])).toEqual({ rows: 0, figures: 0 });
  });
});

describe("pickOpenRowsLabel", () => {
  it("counts figures apart from rows, like the next action title", () => {
    // 다음 할 일은 "Decide 46 open rows and 3 figures" - 조건 줄도 같은 46 · 3을 말해야 한다(49가 아니라)
    expect(pickOpenRowsLabel({ rows: 49, figures: 3 })).toEqual({ key: "gate.unitsFigures", vars: { n: 46, f: 3 } });
  });

  it("names only the figures when every open row is a figure", () => {
    expect(pickOpenRowsLabel({ rows: 2, figures: 2 })).toEqual({ key: "gate.figures", vars: { f: 2 } });
  });

  it("keeps the plain wording without figures and passes when nothing is open", () => {
    expect(pickOpenRowsLabel({ rows: 5, figures: 0 })).toEqual({ key: "gate.units", vars: { n: 5 } });
    expect(pickOpenRowsLabel({ rows: 0, figures: 0 })).toEqual({ key: "gate.unitsOk", vars: {} });
  });
});

describe("GATE_STAGE", () => {
  it("opens the same screen as the next action for the same blocker", () => {
    expect(GATE_STAGE.documents).toBe(NEXT_ACTION_STAGE.upload_documents);
    expect(GATE_STAGE.versions).toBe(NEXT_ACTION_STAGE.fill_doc_versions);
    expect(GATE_STAGE.versions).toBe("documents");
    expect(GATE_STAGE.units).toBe(NEXT_ACTION_STAGE.decide_units);
    expect(GATE_STAGE.warnings).toBe(NEXT_ACTION_STAGE.ack_warnings);
    expect(GATE_STAGE.reasons).toBe(NEXT_ACTION_STAGE.fill_reasons);
    expect(GATE_STAGE.semantic).toBe(NEXT_ACTION_STAGE.semantic_checks);
  });

  it("leaves the reviewer blocker to the members window", () => {
    expect(GATE_STAGE.reviewer).toBeNull();
  });
});
