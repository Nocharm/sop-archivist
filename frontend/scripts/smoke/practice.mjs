// Smoke steps for the Assign practice (/practice): the invite on the first visit to Assign, the twenty-two scenes with the real keys and clicks,
// skipping through every scene, and what the guide holds back (the AI model chip is only shown, and the model chosen in the tab stays). The
// practice answers from frontend/src/lib/practice/recording.json, so the steps also check that nothing but the allowed reads reaches the
// server. Run through ../pw-smoke-sop.mjs (ONLY="practice:"). Changes nothing.

import { readFileSync } from "node:fs";

import { BASE, T, check, getText, koBundleId, runStep, wait } from "./common.mjs";

const { targets } = JSON.parse(readFileSync(new URL("../../src/lib/practice/recording.json", import.meta.url), "utf8"));
const ALLOWED = new Set(["GET /api/me", "GET /api/auth/mode", "GET /api/notices"]);
// 상단 막대의 AI 작업 목록 - 연습이 붙기 전(안내가 뜨기 전)에만 서버로 간다. 붙은 뒤에는 연습이 빈 목록으로 답한다(player.ts NO_AI_JOBS)
const AI_JOBS = "GET /api/ai/jobs/recent";
// 공지 읽음은 그 사람의 실제 읽음이라 연습 중에도 서버로 간다(lib/practice/player.ts NOTICE_READ)
const NOTICE_READ = /^POST \/api\/notices\/\d+\/read$/;

const at = (page, testId) => page.locator(`[data-testid="${testId}"]`).first();
const clickPara = (name) => (page) => at(page, `assign-para-${targets[name]}`).click();
const press = (key) => (page) => page.keyboard.press(key);
const clickNext = (page) => at(page, "practice-next").click();

const clickFigure = (page) => at(page, `assign-line-${targets.figure_line}`).click();
const clickMovedLine = (page) => at(page, `assign-line-${targets.moved_line}`).click();
const clickOn = (testId) => (page) => at(page, testId).click();
/** 이 탭에 고른 AI 모델 - 연습이 보이는 지어낸 모델 목록에 없다. 연습을 지나도 그대로여야 한다 */
const OWN_MODEL = "smoke-own-model";
const MODEL_KEY = "sopa.aiModel.section_rank";

/** 모델 칩은 보이기만 한다 - 연습의 모델은 하나라 칩은 글자이고, 누르기로도 글쇠로도 목록이 열리지 않는다 */
async function lookAtModelChip(page) {
  const chip = at(page, "assign-recommend-ai-model");
  await chip.waitFor({ timeout: T });
  check("practice: the AI model chip has nothing to choose", (await chip.getAttribute("role")) !== "combobox");
  await chip.click({ force: true });
  await chip.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("ArrowDown");
  check("practice: the AI model chip does not open in the practice", (await page.locator('[data-testid="assign-recommend-ai-model-list"]').count()) === 0);
  await clickNext(page);
}

/** 추천 아래의 문서 그림 - 첫 추천의 자리가 그려져 있다 */
async function lookAtPicture(page) {
  await wait(page, "assign-picture");
  check("practice: the picture shows where the first suggestion sits", (await page.locator(`[data-testid="assign-picture-mark-${targets.wi_1_1}"]`).count()) === 1);
  await clickNext(page);
}

/** To-be의 Unassigned 칩 - 끄고 끝낸다 */
async function clearTobeFilter(page) {
  await page.locator('[data-testid="assign-filter-tobe-unassigned"][aria-pressed="true"]').waitFor({ timeout: T });
  await at(page, "assign-filter-tobe-unassigned").click();
  await page.locator('[data-testid="assign-filter-tobe-unassigned"][aria-pressed="false"]').waitFor({ timeout: T });
}

/** 상태 필터를 켜면 남은 문단만 남고 나머지는 "⋯ n hidden" 줄로 접힌다 */
async function lookAtFilter(page) {
  check("practice: Unassigned is on", (await at(page, "assign-filter-unassigned").getAttribute("aria-pressed")) === "true");
  check("practice: the rest folds into hidden rows", (await page.locator('[data-testid^="assign-asis-gap-"]').count()) > 0);
  await clickNext(page);
}

async function clearFilter(page) {
  await at(page, "assign-filter-unassigned").click();
  await page.locator('[data-testid="assign-filter-unassigned"][aria-pressed="false"]').waitFor({ timeout: T });
}

/** 찾기 - 글자 글쇠도 찾기 칸에 들어가야 한다(연습이 배정 글쇠를 막지만 밝힌 글 칸은 넘긴다). 찾으면 맞은 문단만 남는다 */
async function typeFind(page) {
  const input = at(page, "assign-tree-search");
  await page.keyboard.type("jb");
  check("practice: letters that are Assign keys type into the find row", (await input.inputValue()) === "jb");
  await input.fill("냉장고");
  // 찾기는 치는 동안 조금 기다렸다가 돈다 - 맞은 수가 서고 나머지가 접힐 때까지
  await page.locator('[data-testid="assign-search-exact"]:not([data-count="0"])').waitFor({ timeout: T });
  await page.locator('[data-testid^="assign-asis-gap-"]').first().waitFor({ timeout: T });
  check("practice: the find row keeps only the paragraphs with the word", (await page.locator(`[data-testid="assign-para-${targets.asis_5_5}"]`).count()) + (await page.locator(`[data-testid="assign-para-${targets.asis_6_4}"]`).count()) <= 1);
  await clickNext(page);
}

/** Esc는 이 스텝에서만 찾는 글을 지운다(다른 스텝에서는 그만두기를 묻는다) */
async function clearFind(page) {
  await page.keyboard.press("Escape");
  await waitStep(page, "two", 0);
  check("practice: Esc clears the search instead of asking to leave", (await at(page, "assign-tree-search").inputValue()) === "" && (await page.locator('[data-testid="practice-quit-ask"]').count()) === 0);
}

/** Batch의 Same · Similar - Same text 둘만 미리 체크되어 있고 Similar(5.7)는 꼬리표와 함께 보이기만 한다 */
async function lookAtBatch(page) {
  await wait(page, `assign-batch-item-${targets.asis_5_7}`);
  check("practice: only the two Same text rows are checked", (await getText(page, "assign-batch-count")).trim() === "2/3");
  check("practice: the Similar row carries the score the guide reads out", (await getText(page, `assign-batch-tag-${targets.asis_5_7}-score`)).includes("87"));
  await clickNext(page);
}
async function sendBatch(page) {
  await at(page, "assign-batch-send").click();
  await wait(page, "assign-batch-result");
  check("practice: the batch sent both paragraphs", /2/.test(await getText(page, "assign-batch-result")));
  await page.locator(`[data-testid="assign-para-${targets.asis_6_5}"][data-state="assigned"]`).waitFor({ timeout: T });
}

/** 추천이 짚은 줄 - 카드 둘째 줄이 줄 자리를 말하고, 올리면 줄로만 보내기 칸이 뜬다 */
async function lookAtReasonLines(page) {
  check("practice: the first card names the lines the guide reads out", (await getText(page, "assign-recommend-1-reason")).includes("4–5"));
  await clickNext(page);
}
async function pointLineSlot(page) {
  await at(page, "assign-recommend-1-reason").hover();
  await at(page, "assign-recommend-1-lines").click({ timeout: T });
  await page.locator('[data-testid="assign-recommend-1-lines"][data-on]').waitFor({ timeout: T });
}
const sendToLines = (send) => async (page) => {
  await send(page);
  await page.locator(`[data-testid="assign-para-${targets.asis_5_7}"][data-state="assigned"]`).waitFor({ timeout: T });
};

/** Compare - 보낸 줄과 견준 창은 보기만 한다(창의 단추는 듣지 않는다). 취소를 누르면 닫힌다 */
async function lookAtCompare(page) {
  await wait(page, `assign-compare-${targets.card_5_7}`);
  // 줄은 받은 뒤에 선다 - 낱말이 바뀐 줄 하나에 뺀 말(del)과 더한 말(add)이 함께 있다
  const changed = page.locator(`[data-testid="assign-compare-${targets.card_5_7}"] .cmp-row[data-kind="changed"]`);
  await changed.first().waitFor({ timeout: T });
  check("practice: Compare shows the changed words", (await changed.count()) === 1 && /닫은 뒤/.test(await changed.first().innerText()));
  await at(page, "assign-compare-enter").click({ force: true });
  check("practice: the compare window is only shown", (await page.locator('[data-testid="practice-coach"][data-scene="lineSuggestion"][data-step="6"]').count()) === 1);
  await page.keyboard.type("xyz"); // 쓰는 칸에 초점이 있어도 글자는 들어가지 않는다
  check("practice: nothing is typed in the window", (await at(page, "assign-edit-change_summary").inputValue()) === "");
  if (process.env.PRACTICE_SHOT) await page.screenshot({ path: process.env.PRACTICE_SHOT });
  await at(page, "assign-edit-cancel").click({ timeout: T });
  await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached", timeout: T });
}

/** Texts to write 필터 - 글을 쓸 문단만 남는다 */
async function pickTextsFilter(page) {
  await at(page, "assign-filter-textsToWrite").click({ timeout: T });
  await page.locator('[data-testid="assign-filter-more"][data-filter="textsToWrite"]').waitFor({ timeout: T });
  check("practice: paragraphs with nothing to write fold away", (await page.locator(`[data-testid="assign-para-${targets.asis_5_1}"]`).count()) === 0);
}
async function putFilterBack(page) {
  await at(page, "assign-filter-all").click({ timeout: T });
  await page.locator('[data-testid="assign-filter-more"][data-filter="all"]').waitFor({ timeout: T });
}

/** 막히면 설명서에 묻기 - 문단 ⋯ 메뉴가 창을 그 문단과 함께 열고, 창 안은 연습이 막지 않으며, 장면을 떠나면 닫힌다. 묻지는 않는다(묻기는 서버로 간다) */
const openAskMenu = (page) => openRowMenu(page, "asis_5_6");
async function lookAtManualChat(page) {
  await wait(page, "manual-chat");
  const summary = await getText(page, "manual-chat-situation-summary");
  check("practice: the manual chat opens with the paragraph asked about", summary.includes("5.6"), summary);
  await at(page, "manual-chat-input").fill("jk");
  check("practice: the chat takes typing inside the practice", (await at(page, "manual-chat-input").inputValue()) === "jk");
  await at(page, "manual-chat-input").fill("");
  await clickNext(page);
  await page.locator('[data-testid="manual-chat"]').waitFor({ state: "detached", timeout: T });
}

/** 숨은 문단 - 미리 숨긴 2는 Tree에 없다가(1 → 3) 눈 단추를 켜면 흐리게 나타나고, 보이게 한 뒤 눈을 꺼도 남는다 */
const asisRow = (page, name) => page.locator(`[data-testid="assign-para-${targets[name]}"]`);
async function showHiddenLines(page) {
  check("practice: the hidden paragraph 2 is not in the Tree at first", (await asisRow(page, "asis_2").count()) === 0 && (await asisRow(page, "asis_3").count()) === 1);
  await at(page, "assign-hidden").click();
  await page.locator(`[data-testid="assign-para-${targets.asis_2}"][data-hidden]`).waitFor({ timeout: T });
}
/**
 * 줄 끝 ⋯는 줄에 마우스가 올라 있어야 눌린다(:hover). 안내 상자가 자리를 옮기는 틈에 올리면 줄이 아니라 상자에 올린 셈이 되고, 마우스가 다시
 * 움직이기 전에는 브라우저가 :hover를 다시 보지 않는다 - 안 눌리면 마우스를 뗐다가 다시 올린다(사람 손은 늘 움직인다).
 * 바쁜 기계에서는 누른 것이 닿고도 click이 시간을 넘긴다 - 다시 올리기 전에 메뉴가 열렸는지 본다(열린 메뉴가 줄을 덮어 올릴 수 없다)
 */
async function openRowMenu(page, name) {
  const menu = at(page, `assign-para-${targets[name]}-menu`);
  for (let attempt = 1; ; attempt += 1) {
    await asisRow(page, name).hover();
    try {
      await menu.click({ timeout: 2000 });
      return;
    } catch (error) {
      const isOpen = await at(page, `assign-menu-paragraph-${targets[name]}`).waitFor({ timeout: 1000 }).then(() => true, () => false);
      if (isOpen) return;
      if (attempt === 5) throw error;
      await page.mouse.move(0, 0);
    }
  }
}
const openHiddenMenu = (page) => openRowMenu(page, "asis_2");
async function putHiddenAway(page) {
  await at(page, "assign-hidden").click();
  await page.locator('[data-testid="assign-hidden"][aria-pressed="false"]').waitFor({ timeout: T });
  check("practice: 2 stays in the Tree once shown", (await page.locator(`[data-testid="assign-para-${targets.asis_2}"]:not([data-hidden])`).count()) === 1);
}

/** Batch의 Justification - 글자 글쇠도 글 칸에 들어가야 한다(연습이 배정 글쇠를 막지만 밝힌 글 칸은 넘긴다). 새 글은 아무것이나 된다 */
const editJustification = (submit) => async (page) => {
  const input = at(page, "assign-batch-just-input");
  check("practice: the editor tells how many rows change", /2/.test(await getText(page, "assign-batch-just-plan")));
  await input.selectText();
  await page.keyboard.type("xjb");
  check("practice: letters that are Assign keys still type into the field", (await input.inputValue()) === "xjb");
  await input.fill("기록 누락과 오기를 막으려고 바꿨다.");
  await submit(page);
};

/** 줄 하나만 보냈다 - 나머지는 4.2에 남아 5.6은 두 곳(Split)이 된다(반쯤 보낸 partial이 아니다) */
const sendLine = (send) => async (page) => {
  await send(page);
  await page.locator(`[data-testid="assign-para-${targets.asis_5_6}"][data-state="split"]`).waitFor({ timeout: T });
};

/** 이름 창을 거치는 보내기 */
const sendObject = (send) => async (page) => {
  await send(page);
  await at(page, "assign-gate-send").click({ timeout: T });
};

/** 더 고르기 - As-is는 Shift, To-be는 Ctrl(맥 Control+클릭은 오른쪽 클릭이라 ⌘) */
const addPara = (name, modifier) => (page) => page.locator(`[data-testid="assign-para-${targets[name]}"] .tree-tx`).click({ modifiers: [modifier] });

/** 짝 보내기 창 - As-is는 Tree 차례 그대로, 첫 두 To-be를 바꾸고 마지막 To-be를 위 행에 얹은 뒤 보낸다(녹화의 op pairs와 같아야 받는다) */
const fixPairs = (byButtons) => async (page) => {
  await wait(page, "assign-pair");
  check("practice: the pair window opens with three rows", (await page.locator('[data-testid^="assign-pair-row-"]').count()) === 3);
  if (byButtons) {
    await at(page, "assign-pair-swap-0").click();
    await at(page, "assign-pair-row-2").hover();
    await at(page, "assign-pair-stack-2").click();
  } else {
    await page.keyboard.press("s");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("[");
  }
  await page.locator('[data-testid="assign-pair-stack-cell-1"]').waitFor({ timeout: T });
  check("practice: As-is stays in Tree order while To-be moves", (await page.locator('[data-testid="assign-pair-row-1"] [data-testid^="assign-pair-asis-"]').count()) === 1);
  if (byButtons) await at(page, "assign-pair-send").click();
  else await page.keyboard.press("Enter");
  await page.locator('[data-testid="assign-pair"]').waitFor({ state: "detached", timeout: T });
  await page.locator(`[data-testid="assign-para-${targets.asis_5}"][data-state="assigned"]`).waitFor({ timeout: T });
};

/** 참고 · 노트 나누기 - 고른 두 줄이 저마다 문단이 되고, 둘을 함께 1.4에 보낸다 */
const clickNoteLine = (page) => at(page, `assign-line-${targets.note_line_1}`).click();
const addNoteLine = (page) => at(page, `assign-line-${targets.note_line_2}`).click({ modifiers: ["ControlOrMeta"] });
async function openNoteMenu(page) {
  check("practice: both note lines are picked", (await page.locator(`[data-testid="assign-line-${targets.note_line_1}"][data-selected], [data-testid="assign-line-${targets.note_line_2}"][data-selected]`).count()) === 2);
  await at(page, `assign-line-${targets.note_line_2}`).hover();
  await at(page, `assign-line-${targets.note_line_2}-menu`).click({ timeout: T });
}
const sendNotes = (send) => async (page) => {
  await send(page);
  for (const name of ["asis_note_1", "asis_note_2"]) await page.locator(`[data-testid="assign-para-${targets[name]}"][data-state="assigned"]`).waitFor({ timeout: T });
};

/** 결과 표 - 칸에 바로 쓰고(무엇을 치든 받는다), Step No.를 번호만으로 줄이고, Excel 모양 창을 본다 */
const SHEET_ROW = `[data-testid="assign-sheet"] tr[data-hv="g:${targets.asis_5_3}"]`;
/** Space를 누르고 있다 떼면 시트가 닫힌다 - 막히지 않고 여는 스텝으로 돌아온다 */
async function holdThenOpenSheet(page) {
  await page.keyboard.down("Space");
  await waitStep(page, "result", 1);
  await waitSpot(page);
  await page.waitForTimeout(500);
  await page.keyboard.up("Space");
  await waitStep(page, "result", 0);
  check("practice: holding Space and letting go leads back to the opening step", (await page.locator('[data-testid="assign-sheet"]').count()) === 0);
  await waitSpot(page);
  await page.keyboard.press("Space");
}
async function lookAtSheetRow(page) {
  await page.locator(SHEET_ROW).first().waitFor({ timeout: T });
  check("practice: two places stand in one row of the table", (await page.locator(SHEET_ROW).count()) === 2 && (await page.locator(`${SHEET_ROW} [data-testid$="-cell-7"]`).count()) === 1);
  await clickNext(page);
}
async function openSheetCell(page) {
  await page.locator(`${SHEET_ROW} [data-testid$="-cell-7"]`).first().hover();
  await page.locator(`${SHEET_ROW} [data-testid$="-edit-7"]`).first().click({ timeout: T });
  await wait(page, "sheet-cell-input");
}
const writeSheetCell = (submit) => async (page) => {
  // 빈 채로 넘기면 아래 칸이 열린다 - 그 칸은 밝히지 않고 연필 스텝으로 돌아온다
  await page.keyboard.press("Enter");
  await waitStep(page, "result", 2);
  await openSheetCell(page);
  await waitStep(page, "result", 3);
  await waitSpot(page);
  await page.keyboard.type("jb1");
  check("practice: letters that are Assign keys type into the cell", (await at(page, "sheet-cell-input").inputValue()) === "jb1");
  await submit(page);
};
async function openStepWindow(page) {
  // Enter로 열린 아래 칸에는 글자가 들어가지 않는다 - 들어가면 떠날 때 저장돼 녹화와 어긋난다
  await page.keyboard.type("zz9");
  await page.keyboard.insertText("한글"); // 조합한 글과 붙여넣기는 글쇠로 오지 않는다
  check("practice: nothing types into the cell that opens below", (await page.locator('[data-testid="sheet-cell-input"]').evaluateAll((all) => all.map((one) => one.value).join(""))).trim() === "");
  await at(page, "assign-sheet-result-step-head").click({ timeout: T });
}
async function pickNumberOnly(page) {
  await at(page, "step-window-rule-top").click({ force: true });
  check("practice: other choices of the Step window do nothing", (await page.locator('[data-testid="practice-coach"][data-scene="result"][data-step="5"]').count()) === 1);
  await at(page, "step-window-rule-number").click({ timeout: T });
  await waitStep(page, "result", 6);
  await page.locator(SHEET_ROW).filter({ hasText: /(^|[^,\d ])2\.3/ }).first().waitFor({ timeout: T });
  check("practice: Step No. is written as the number only", !(await at(page, "assign-sheet").innerText()).includes("Chapter 2, 2.3"));
}
async function lookAtExcel(page) {
  await at(page, "assign-sheet-result-look").click({ timeout: T });
  await wait(page, "assign-sheet-result-look-window");
  check("practice: the Excel look shows the example text", (await getText(page, "assign-sheet-result-look-window")).includes("SOP로 옮겼다"));
}
async function finishFromExcel(page) {
  await lookAtExcel(page);
  await clickNext(page);
}

// 장면마다 사람이 하는 일 - src/lib/practice/scenes.ts의 스텝과 같은 차례
const WALK = {
  tour: [clickNext, clickNext, clickNext, clickNext],
  suggestion: [lookAtModelChip, lookAtPicture, press("Enter")],
  own: [clickPara("asis_5_2"), clickPara("wi_2_2"), press("Enter")],
  filter: [clickOn("assign-filter-unassigned"), lookAtFilter, clearFilter],
  find: [press("/"), typeFind, clearFind],
  two: [clickPara("asis_5_3"), clickPara("sop_4_2"), press("Control+Enter")],
  pair: [clickPara("asis_4"), addPara("asis_5", "Shift"), clickPara("sop_4"), addPara("wi_ch_1", "ControlOrMeta"), addPara("wi_ch_2", "ControlOrMeta"), press("Enter"), fixPairs(false)],
  batch: [press("b"), lookAtBatch, sendBatch, press("s")],
  line: [clickPara("asis_5_6"), clickMovedLine, clickMovedLine, clickPara("wi_2_3"), sendLine(press("Enter"))],
  lineSuggestion: [clickPara("asis_5_7"), lookAtReasonLines, pointLineSlot, sendToLines(press("Enter")), clickPara("asis_5_7"), press("c"), lookAtCompare],
  table: [
    clickPara("asis_5_4"),
    (page) => page.locator(`[data-testid^="assign-table-box-${targets.asis_5_4}-"][data-testid$="-head"]`).click(),
    clickPara("wi_2_1"),
    sendObject((page) => page.keyboard.press("Enter")),
  ],
  figure: [clickPara("asis_6_1"), clickFigure, clickFigure, clickPara("sop_4_3"), sendObject((page) => page.keyboard.press("Enter"))],
  deleted: [clickPara("asis_5_5"), press("Delete"), press("Control+z"), press("Control+y")],
  cut: [
    clickPara("asis_miscut"),
    // 문단 줄의 ⋯는 잠깐 올려 둬야 나온다 - 그 전에 누르면 문단 줄이 눌린다
    (page) => openRowMenu(page, "asis_miscut"),
    (page) => at(page, `assign-menu-paragraph-${targets.asis_miscut}-para-attach_up`).click(),
  ],
  merged: [
    clickPara("asis_6_3"),
    (page) => at(page, `assign-line-${targets.buried_line}-menu`).click(),
    async (page) => {
      // 밝힌 항목이 아닌 메뉴 항목은 눌러도 듣지 않는다
      await at(page, `assign-menu-line-${targets.buried_line}-para-hide`).click();
      check("practice: other items of the menu do nothing", (await page.locator('[data-testid="practice-coach"][data-step="2"]').count()) === 1);
      await at(page, `assign-menu-line-${targets.buried_line}-para-new_paragraph`).click();
    },
    clickPara("asis_buried"),
    press("Enter"),
    async (page) => {
      check("practice: the misreading list opens in the manual", (await at(page, "practice-manual").getAttribute("href")) === "/manual#misread");
      await clickNext(page);
    },
  ],
  notes: [
    clickPara("asis_6_6"), clickNoteLine, clickNoteLine, addNoteLine, openNoteMenu,
    (page) => at(page, `assign-menu-line-${targets.note_line_2}-para-new_each`).click({ timeout: T }),
    clickPara("asis_note_1"), addPara("asis_note_2", "Shift"), clickPara("wi_1_4"), sendNotes(press("Enter")),
  ],
  hidden: [
    showHiddenLines,
    openHiddenMenu,
    (page) => at(page, `assign-menu-paragraph-${targets.asis_2}-para-show`).click(),
    putHiddenAway,
    clickPara("asis_2"),
    press("Enter"),
  ],
  texts: [
    clickOn("assign-filter-more"), pickTextsFilter, clickPara("asis_5_2"),
    press("i"), press("1"), press("Shift+I"), press("1"),
    clickOn("assign-filter-more"), putFilterBack,
  ],
  justification: [
    press("b"),
    clickOn("assign-batch-mode-justification"),
    clickOn("assign-batch-just-edit-0"),
    editJustification((page) => page.keyboard.press("Enter")),
    async (page) => {
      check("practice: both rows changed", /2/.test(await getText(page, "assign-batch-just-result")));
      await clickNext(page);
    },
  ],
  added: [clickOn("assign-filter-tobe-unassigned"), press("n"), (page) => at(page, `assign-new-item-${targets.wi_2_4}`).click(), press("Enter"), clearTobeFilter],
  ask: [clickPara("asis_5_6"), openAskMenu, (page) => at(page, `assign-menu-paragraph-${targets.asis_5_6}-ask`).click(), lookAtManualChat],
  result: [press("Space"), lookAtSheetRow, openSheetCell, writeSheetCell(press("Enter")), openStepWindow, pickNumberOnly, finishFromExcel],
};

const clickPickList = (field) => (page) => page.locator(`[data-fly="${targets.card_5_2}:${field}"]`).first().click();

// 같은 길을 단추로만 - 단추로 보내면 커서가 다음 줄로 넘어가지 않는다
const CLICK_WALK = {
  ...WALK,
  suggestion: [lookAtModelChip, lookAtPicture, clickOn("assign-do-assign")],
  own: [clickPara("asis_5_2"), clickPara("wi_2_2"), clickOn("assign-do-assign")],
  two: [clickPara("asis_5_3"), clickPara("sop_4_2"), clickOn("assign-do-also")],
  pair: [...WALK.pair.slice(0, 5), clickOn("assign-do-assign"), fixPairs(true)],
  find: [clickOn("assign-tree-search"), typeFind, clearFind],
  batch: [clickOn("assign-tab-batch"), lookAtBatch, sendBatch, clickOn("assign-tab-send")],
  line: [...WALK.line.slice(0, 4), sendLine(clickOn("assign-do-assign"))],
  lineSuggestion: [
    ...WALK.lineSuggestion.slice(0, 3), sendToLines(clickOn("assign-do-assign")), clickPara("asis_5_7"),
    (page) => at(page, `assign-target-${targets.card_5_7}-summary-edit`).click(), lookAtCompare,
  ],
  table: [
    ...WALK.table.slice(0, 3),
    sendObject((page) => at(page, "assign-do-assign").click()),
  ],
  figure: [...WALK.figure.slice(0, 4), sendObject((page) => at(page, "assign-do-assign").click())],
  merged: [...WALK.merged.slice(0, 4), clickOn("assign-do-assign"), clickNext],
  notes: [...WALK.notes.slice(0, 9), sendNotes(clickOn("assign-do-assign"))],
  hidden: [...WALK.hidden.slice(0, 5), clickOn("assign-do-assign")],
  deleted: [clickPara("asis_5_5"), clickOn("assign-do-deleted"), clickOn("assign-undo"), clickOn("assign-redo")],
  texts: [
    ...WALK.texts.slice(0, 3),
    clickPickList("change_summary"), clickOn("assign-fly-item-1"), clickPickList("justification"), clickOn("assign-fly-item-1"),
    ...WALK.texts.slice(7),
  ],
  justification: [
    clickOn("assign-tab-batch"),
    ...WALK.justification.slice(1, 3),
    editJustification(clickOn("assign-batch-just-confirm")),
    WALK.justification[4],
  ],
  added: [clickOn("assign-filter-tobe-unassigned"), clickOn("assign-tab-new"), (page) => at(page, `assign-new-item-${targets.wi_2_4}`).click(), clickOn("assign-new-put"), clearTobeFilter],
  result: [holdThenOpenSheet, lookAtSheetRow, openSheetCell, writeSheetCell(clickOn("sheet-cell-next")), openStepWindow, pickNumberOnly, lookAtExcel],
};

const waitStep = (page, scene, step) => page.locator(`[data-testid="practice-coach"][data-scene="${scene}"][data-step="${step}"]`).waitFor({ timeout: T });

/** 안내한 자리가 화면에 나타날 때까지 - 보낸 뒤 커서가 넘어가는 움직임과 플라이아웃이 열리는 동안 앞서 누르지 않게 */
const waitSpot = (page) => page.locator(".prac-ring").first().waitFor({ state: "attached", timeout: T });

/** 연습이 떠 있는 동안 서버로 나간 요청 - 나온 뒤의 요청(목록 · Assign)은 세지 않는다. AI 작업 목록은 markGuiding(안내가 뜬 뒤)부터 센다 */
function watchRequests(page) {
  const sent = [];
  let isGuiding = false;
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && new URL(page.url()).pathname === "/practice") sent.push({ line: `${request.method()} ${pathname}`, isGuiding });
  });
  const listLeaks = () =>
    [...new Set(sent.filter(({ line, isGuiding: guiding }) => !ALLOWED.has(line) && !NOTICE_READ.test(line) && (line !== AI_JOBS || guiding)).map(({ line }) => line))];
  listLeaks.markGuiding = () => {
    isGuiding = true;
  };
  return listLeaks;
}

export async function run() {

await runStep("practice: invite and all twenty-two scenes", { showPracticeInvite: true }, async ({ page, takeShot }) => {
  await page.goto(`${BASE}/bundles/${koBundleId}/assign`);
  await wait(page, "practice-invite");
  // 이 탭에 고른 AI 모델 - 연습은 지어낸 모델 둘을 보이지만 이 기억은 건드리지 않는다(sessionStorage라 같은 탭의 이동에도 남는다)
  await page.evaluate(([key, model]) => sessionStorage.setItem(key, model), [MODEL_KEY, OWN_MODEL]);
  await takeShot("practice-invite.png");
  await at(page, "practice-invite-start").click();
  await wait(page, "practice-coach");
  const listLeaks = watchRequests(page);
  listLeaks.markGuiding();
  for (const [scene, steps] of Object.entries(WALK)) {
    for (const [step, act] of steps.entries()) {
      await waitStep(page, scene, step);
      await waitSpot(page);
      if (["suggestion", "filter", "find", "batch", "line", "lineSuggestion", "figure", "deleted", "cut", "merged", "notes", "hidden", "texts", "justification", "added", "ask", "result"].includes(scene)) await takeShot(`practice-${scene}-${step}.png`);
      await act(page);
    }
  }
  await page.waitForURL(`**/bundles/${koBundleId}/assign`, { timeout: T });
  check("practice: nothing but the allowed reads reached the server", listLeaks().length === 0, listLeaks().join(", "));
  await wait(page, "assign-board");
  check("practice: back on Assign without the invite", (await page.locator('[data-testid="practice-invite"]').count()) === 0);
  check("practice: the AI model chosen in this tab is kept", (await page.evaluate((key) => sessionStorage.getItem(key), MODEL_KEY)) === OWN_MODEL);
  await wait(page, "assign-asis-list");
  await at(page, "assign-help-practice").click();
  await wait(page, "practice-coach");
  check("practice: Help starts it again", (await getText(page, "practice-count")).startsWith("1 /"));
});

await runStep("practice: all twenty-two scenes with the buttons", { showPracticeInvite: true }, async ({ page }) => {
  // 접어 둔 오른쪽 칸은 연습 동안만 펴진다 - 저장한 값은 그대로다
  await page.addInitScript(() => localStorage.setItem("sopa.assign.rightFolded", "1"));
  await page.goto(`${BASE}/practice?from=${koBundleId}`);
  await wait(page, "practice-coach");
  await wait(page, "assign-help");
  check("practice: no Practice button inside the practice", (await page.locator('[data-testid="assign-help-practice"]').count()) === 0);
  for (const [scene, steps] of Object.entries(CLICK_WALK)) {
    for (const [step, act] of steps.entries()) {
      await waitStep(page, scene, step);
      await waitSpot(page);
      await act(page);
      if (scene === "result" && step === steps.length - 1) await at(page, "practice-next").dblclick();
    }
  }
  await page.waitForURL(`**/bundles/${koBundleId}/assign`, { timeout: T });
  await wait(page, "assign-board");
  check("practice: the folded column is kept", (await page.evaluate(() => localStorage.getItem("sopa.assign.rightFolded"))) === "1");
  check("practice: starting it from its address counts as seen", (await page.locator('[data-testid="practice-invite"]').count()) === 0);
});

await runStep("practice: skip every scene", {}, async ({ page }) => {
  const listLeaks = watchRequests(page);
  await page.goto(`${BASE}/practice`);
  // 안내가 뜨면 연습이 붙어 있다 - 그 뒤의 AI 작업 목록 요청은 새어 나간 것이다
  await waitStep(page, "tour", 0);
  listLeaks.markGuiding();
  for (const scene of Object.keys(WALK).slice(0, -1)) {
    await waitStep(page, scene, 0);
    await waitSpot(page);
    await at(page, "practice-skip").click();
  }
  await waitStep(page, "result", 0);
  await waitSpot(page);
  for (const [step, act] of WALK.result.entries()) {
    await waitStep(page, "result", step);
    await waitSpot(page);
    // 시트의 표는 열린 뒤에 받는다 - 마지막 장면까지의 일(2.4를 새 내용으로 실음)이 그 표에 있다
    if (step === 1) await page.locator('[data-testid="assign-sheet"]').getByText("Chapter 2, 2.4").waitFor({ timeout: T });
    await act(page);
  }
  await page.waitForURL(`${BASE}/`, { timeout: T });
  check("practice: skipping reaches the last state and sends nothing either", listLeaks().length === 0, listLeaks().join(", "));
});

await runStep("practice: only the step shown goes through", {}, async ({ page }) => {
  await page.goto(`${BASE}/practice?from=${koBundleId}`);
  for (const step of [0, 1, 2, 3]) {
    await waitStep(page, "tour", step);
    await clickNext(page);
  }
  await waitStep(page, "suggestion", 0);
  await waitSpot(page);
  await clickNext(page);
  await waitStep(page, "suggestion", 1);
  await clickNext(page);
  await waitStep(page, "suggestion", 2);
  await waitSpot(page);
  const readCursor = () => page.locator("[data-testid^='assign-para-'][data-cursor]").first().getAttribute("data-para-id");
  const cursor = await readCursor();
  await page.keyboard.press("j");
  await page.keyboard.press("Delete");
  await page.locator(`[data-testid="assign-para-${targets.asis_5_4}"]`).click({ force: true });
  check("practice: other keys and clicks do nothing", (await readCursor()) === cursor && (await getText(page, "practice-count")).startsWith("2 /"));
  await page.keyboard.press("Escape");
  await wait(page, "practice-quit-ask");
  await at(page, "practice-quit-ask-cancel").click();
  await page.locator('[data-testid="practice-quit-ask"]').waitFor({ state: "detached", timeout: T });
  await page.keyboard.press("Enter");
  await waitStep(page, "own", 0);
  await at(page, "practice-quit").click();
  await at(page, "practice-quit-ask-confirm").click();
  await page.waitForURL(`**/bundles/${koBundleId}/assign`, { timeout: T });
  await wait(page, "assign-asis-list");
  check("practice: leaving shows the real documents again", (await page.locator(`[data-testid="assign-board"]`).innerText()).includes("SOP-QC-1001") === false);
});

}
