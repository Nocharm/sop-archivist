// Smoke steps for the Assign practice (/practice): the invite on the first visit to Assign, the nine scenes with the real keys and clicks,
// skipping through every scene, and what the guide holds back. The practice answers from frontend/src/lib/practice/recording.json, so the
// steps also check that nothing but the allowed reads reaches the server. Run through ../pw-smoke-sop.mjs (ONLY="practice:"). Changes nothing.

import { readFileSync } from "node:fs";

import { BASE, T, check, getText, koBundleId, runStep, wait } from "./common.mjs";

const { targets } = JSON.parse(readFileSync(new URL("../../src/lib/practice/recording.json", import.meta.url), "utf8"));
const ALLOWED = new Set(["GET /api/me", "GET /api/ai/jobs/recent", "GET /api/auth/mode"]);

const at = (page, testId) => page.locator(`[data-testid="${testId}"]`).first();
const clickPara = (name) => (page) => at(page, `assign-para-${targets[name]}`).click();
const press = (key) => (page) => page.keyboard.press(key);
const clickNext = (page) => at(page, "practice-next").click();

// 장면마다 사람이 하는 일 - src/lib/practice/scenes.ts의 스텝과 같은 차례
const WALK = {
  tour: [clickNext, clickNext, clickNext],
  suggestion: [press("Enter")],
  own: [clickPara("asis_5_2"), clickPara("wi_2_2"), press("Enter")],
  two: [clickPara("asis_5_3"), clickPara("sop_4_2"), press("Control+Enter")],
  table: [
    clickPara("asis_5_4"),
    (page) => page.locator(`[data-testid^="assign-table-box-${targets.asis_5_4}-"][data-testid$="-head"]`).click(),
    clickPara("wi_2_1"),
    async (page) => {
      await page.keyboard.press("Enter");
      await at(page, "assign-gate-send").click({ timeout: T });
    },
  ],
  deleted: [clickPara("asis_5_5"), press("Delete"), press("Control+z"), press("Delete")],
  texts: [clickPara("asis_5_2"), press("i"), press("1"), press("Shift+I"), press("1")],
  added: [press("n"), (page) => at(page, `assign-new-item-${targets.wi_2_4}`).click(), press("Enter")],
  result: [press("Space"), clickNext],
};

const clickOn = (testId) => (page) => at(page, testId).click();
const clickPickList = (field) => (page) => page.locator(`[data-fly="${targets.card_5_2}:${field}"]`).first().click();

// 같은 길을 단추로만 - 단추로 보내면 커서가 다음 줄로 넘어가지 않는다
const CLICK_WALK = {
  ...WALK,
  suggestion: [clickOn("assign-do-assign")],
  own: [clickPara("asis_5_2"), clickPara("wi_2_2"), clickOn("assign-do-assign")],
  two: [clickPara("asis_5_3"), clickPara("sop_4_2"), clickOn("assign-do-also")],
  table: [
    ...WALK.table.slice(0, 3),
    async (page) => {
      await at(page, "assign-do-assign").click();
      await at(page, "assign-gate-send").click({ timeout: T });
    },
  ],
  deleted: [clickPara("asis_5_5"), clickOn("assign-do-deleted"), clickOn("assign-undo"), clickOn("assign-do-deleted")],
  texts: [clickPara("asis_5_2"), clickPickList("change_summary"), clickOn("assign-fly-item-1"), clickPickList("justification"), clickOn("assign-fly-item-1")],
  added: [clickOn("assign-tab-new"), (page) => at(page, `assign-new-item-${targets.wi_2_4}`).click(), clickOn("assign-new-put")],
};

const waitStep = (page, scene, step) => page.locator(`[data-testid="practice-coach"][data-scene="${scene}"][data-step="${step}"]`).waitFor({ timeout: T });

/** 안내한 자리가 화면에 나타날 때까지 - 보낸 뒤 커서가 넘어가는 움직임과 플라이아웃이 열리는 동안 앞서 누르지 않게 */
const waitSpot = (page) => page.locator(".prac-ring").first().waitFor({ state: "attached", timeout: T });

/** 연습이 떠 있는 동안 서버로 나간 요청 - 나온 뒤의 요청(목록 · Assign)은 세지 않는다 */
function watchRequests(page) {
  const sent = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && new URL(page.url()).pathname === "/practice") sent.push(`${request.method()} ${pathname}`);
  });
  return () => [...new Set(sent)].filter((line) => !ALLOWED.has(line));
}

export async function run() {

await runStep("practice: invite and all nine scenes", { showPracticeInvite: true }, async ({ page, takeShot }) => {
  await page.goto(`${BASE}/bundles/${koBundleId}/assign`);
  await wait(page, "practice-invite");
  await takeShot("practice-invite.png");
  await at(page, "practice-invite-start").click();
  await wait(page, "practice-coach");
  const listLeaks = watchRequests(page);
  for (const [scene, steps] of Object.entries(WALK)) {
    for (const [step, act] of steps.entries()) {
      await waitStep(page, scene, step);
      await waitSpot(page);
      await act(page);
    }
  }
  await page.waitForURL(`**/bundles/${koBundleId}/assign`, { timeout: T });
  check("practice: nothing but the allowed reads reached the server", listLeaks().length === 0, listLeaks().join(", "));
  await wait(page, "assign-board");
  check("practice: back on Assign without the invite", (await page.locator('[data-testid="practice-invite"]').count()) === 0);
  await wait(page, "assign-asis-list");
  await at(page, "assign-help-practice").click();
  await wait(page, "practice-coach");
  check("practice: Help starts it again", (await getText(page, "practice-count")).startsWith("1 /"));
});

await runStep("practice: all nine scenes with the buttons", { showPracticeInvite: true }, async ({ page }) => {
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
      if (scene !== "result" || step === 0) await act(page);
      else await at(page, "practice-next").dblclick();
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
  for (const scene of Object.keys(WALK).slice(0, -1)) {
    await waitStep(page, scene, 0);
    await waitSpot(page);
    await at(page, "practice-skip").click();
  }
  await waitStep(page, "result", 0);
  await waitSpot(page);
  await page.keyboard.press("Space");
  await waitStep(page, "result", 1);
  // 시트의 표는 열린 뒤에 받는다 - 마지막 장면까지의 일(2.4를 새 내용으로 실음)이 그 표에 있다
  await page.locator('[data-testid="assign-sheet"]').getByText("Chapter 2, 2.4").waitFor({ timeout: T });
  await clickNext(page);
  await page.waitForURL(`${BASE}/`, { timeout: T });
  check("practice: skipping reaches the last state and sends nothing either", listLeaks().length === 0, listLeaks().join(", "));
});

await runStep("practice: only the step shown goes through", {}, async ({ page }) => {
  await page.goto(`${BASE}/practice?from=${koBundleId}`);
  for (const step of [0, 1, 2]) {
    await waitStep(page, "tour", step);
    await clickNext(page);
  }
  await waitStep(page, "suggestion", 0);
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
