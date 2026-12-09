// Smoke steps for the Assign step: sending from the tree (Enter → next unassigned), undo, 1:n, a note that joins the list, several groups with D,
// the original view (Original draws the As-is file as pages and paints the picked group),
// a line of its own (Split), a whole document (inherited chips), filters and the one find bar (filtered view with gap rows), section suggestions (1 sends, Prev after the group before),
// unchanged (Same text / Changed chips, Compare, Mark as unchanged), a save that follows someone else's change,
// and the As-is edit tools (a break chip → Not a group start, a Shift range of lines → Move to group → Ctrl+Z),
// and the bottom sheet (Space tap / hold → Result preview of the cursor's document, M → Match, Esc),
// and the hover links hv1~hv8 (a row, a section, a chip, a card, a sheet row or a paragraph points at what it is joined to; tooltips; the edge count).
// "assign:ai …" runs only when the backend has the AI section rank on (AI_ENABLED + AI_SECTION_RANK_ENABLED against the fake AI,
// frontend/scripts/fake-ai-server.mjs) - with the rank off it prints a skip line and checks nothing.
// Run through ../pw-smoke-sop.mjs (ONLY="assign:"). Saving bumps the bundle revision, so every step makes its own bundle from the seed's synthetic
// documents (backend scripts/synthetic_asis.py · demo_docs.py) and deletes it - the seeded bundles keep their fingerprint.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BACKEND_DIR, BASE, T, VIEWPORT, callApi, check, enBundleId, findBackendPython, getBox, getText, runStep, wait } from "./common.mjs";

// 업로드 · 추출(자식 프로세스)이 파일마다 몇 초 걸린다
const UPLOAD_T = 90000;
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ASIS_FILES = ["SYNTHETIC_asis_ko_en_interleaved.docx", "SYNTHETIC_asis_en_only.docx"];
const TOBE_FILES = ["SYNTHETIC_tobe_WI-QA-0201.docx", "SYNTHETIC_tobe_SOP-QA-0101.docx"];
// 합성 To-be WI의 단계 글을 옮겨 적은 As-is(7.1~7.5) - 추천이 무엇을 1순위로 낼지 정해져 있다(backend tests/test_recommend_api.py)
const RECOMMEND_FILES = ["SYNTHETIC_asis_balance_check.docx"];
// 자동 묶기가 틀리는 꼴의 As-is(표지 버전 칸 15.0 · 사양표 7.2 kg · 글머리표 다섯) - ⚠ 둘, 묶음 (front) · 15.0 · 1 · 4.1 · 6.1 · 7.2 · 6.2
// (backend scripts/synthetic_asis.py EDIT_DEMO_DOCUMENT, tests/test_asis_order_breaks.py)
const EDIT_FILES = ["SYNTHETIC_asis_messy_groups.docx"];

// 원본 보기는 그리개(docx-preview)를 처음 불러와 그린다 - 개발 서버에서는 그 묶음을 처음 짓느라 오래 걸린다
const ORIGINAL_T = 60000;

const json = async (response) => response.json();
/** 미룬 글(useDeferredValue)로 그리는 값 - isDone이 설 때까지(최대 T) 다시 읽고 마지막 값을 돌려준다. 단언은 부르는 쪽의 check가 그대로 한다 */
async function readUntil(read, isDone) {
  const end = Date.now() + T;
  let value = await read();
  while (!isDone(value) && Date.now() < end) {
    await new Promise((done) => setTimeout(done, 100));
    value = await read();
  }
  return value;
}
/** 빈 글자를 모두 뺀 글 - 줄 글(번호 포함)과 원본 문단의 글을 견준다 */
const squash = (text) => text.replace(/\s+/g, "");
/** 원본 칸의 종이에서 칠해진 문단 · 칸의 글(그림자 뿌리 안) */
const readPainted = (page) => page.locator('[data-testid="assign-original"] .is-ov-picked').evaluateAll((painted) => painted.map((el) => el.textContent ?? "").join("|"));

/** 합성 문서 넷(As-is 둘 · To-be 둘)을 올린 영어 묶음을 만들어 run에 넘기고, 끝나면 지운다 - asisFiles로 As-is를 바꾼다 */
async function withAssignBundle(page, run, { asisFiles = ASIS_FILES } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sopa-smoke-assign-"));
  let bundleId = null;
  try {
    const python = findBackendPython();
    execFileSync(python, ["-m", "scripts.synthetic_asis", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
    execFileSync(python, ["-m", "scripts.demo_docs", dir], { cwd: BACKEND_DIR, stdio: "pipe" });
    bundleId = (await json(await callApi(page, "POST", "/bundles", { data: { title: "SYNTHETIC smoke assign", output_lang: "en", default_justification: "SYNTHETIC: regrouped by task." } }))).id;
    for (const [side, names] of [["asis", asisFiles], ["tobe", TOBE_FILES]]) {
      for (const name of names) {
        const uploaded = await page.request.fetch(`${BASE}/api/bundles/${bundleId}/documents`, {
          method: "POST",
          headers: { "X-Dev-User": "qa.member" },
          multipart: { side, file: { name, mimeType: DOCX_TYPE, buffer: readFileSync(join(dir, name)) } },
          timeout: UPLOAD_T,
        });
        const status = uploaded.ok() ? (await uploaded.json()).document.status : `HTTP ${uploaded.status()}`;
        if (status !== "ready") throw new Error(`smoke document ${name} was not read: ${status}`);
      }
    }
    const asis = (await json(await callApi(page, "GET", `/bundles/${bundleId}/asis`))).documents;
    const tobe = (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe`))).documents;
    const wi = tobe.find((document) => document.doc_no === "WI-QA-0201");
    await run({
      bundleId,
      asis,
      // 한/영 연달아 문서의 묶음: (front) · 7.1 · 7.2 · 7.2.1 · 7.3 · 7.4 · 7.4.1 · 7.5(저울 점검 문서면 (front) · 7.1~7.5)
      groups: Object.fromEntries(asis[0].groups.map((group) => [group.key, group])),
      order: asis.flatMap((document) => document.groups.map((group) => group.id)),
      nodes: Object.fromEntries(wi.nodes.map((node) => [node.path, node.id])),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (bundleId !== null) {
      const bundle = await json(await callApi(page, "GET", `/bundles/${bundleId}`));
      const deleted = await callApi(page, "DELETE", `/bundles/${bundleId}?revision=${bundle.revision}`);
      check("the smoke bundle is deleted again", deleted.status() === 204, String(deleted.status()));
    }
  }
}

const chipOf = (page, groupId) => page.locator(`[data-testid="assign-group-${groupId}-chip"]`);
/**
 * 그 묶음의 칩에 그 색이 서버 답까지 받아 들어올 때까지 기다린다(보낸 직후의 낙관 칩은 data-pending).
 * 줄의 칩은 첫 칩 하나와 +n이고(D8 - 첫 칩은 가장 중요한 것, No justification이 보낸 곳보다 앞), 첫 칩의 data-tones가 줄의 칩 전부다.
 * 미배정은 칩이 없다(D7) - 줄의 서버 상태가 unassigned이고 칩(기다리는 칩 포함)이 사라질 때까지
 */
const waitChip = (page, groupId, tone) =>
  tone === "unassigned"
    ? page.waitForFunction(
        (id) => document.querySelector(`[data-testid="assign-group-${id}"]`)?.dataset.state === "unassigned" && document.querySelector(`[data-testid="assign-group-${id}-chip"]`) === null,
        groupId,
        { timeout: T },
      )
    : page.locator(`[data-testid="assign-group-${groupId}-chip"][data-tones~="${tone}"]:not([data-pending])`).waitFor({ timeout: T });
/** 그 색의 칩 - 첫 칩이면 그것, 아니면 +n에 올려 연 팝오버 안의 칩(D8). 팝오버는 마우스가 +n 위에 있는 동안 열려 있다 */
const toneChipOf = async (page, groupId, tone = "node") => {
  const first = chipOf(page, groupId);
  if ((await first.getAttribute("data-tone")) === tone) return first;
  await page.locator(`[data-testid="assign-group-${groupId}-chip-more"]`).hover();
  return page.locator(`[data-testid^="assign-group-${groupId}-chip-pop-"][data-tone="${tone}"]`).first();
};
const nodeChipText = async (page, groupId) => (await toneChipOf(page, groupId)).innerText();
const cursorId = async (page) => Number((await page.locator('[data-testid^="assign-group-"][data-cursor]').getAttribute("data-testid")).replace("assign-group-", ""));
// 글쇠로 보내면 확정 표시로 잠깐(약 0.4초 - lib/advance-motion.ts ADVANCE_DWELL_MS) 머문 뒤 다음 미배정으로 간다 - 커서가 그 묶음에 설 때까지 기다린다
const waitCursor = (page, groupId) => page.locator(`[data-testid="assign-group-${groupId}"][data-cursor]`).waitFor({ timeout: T });
// 머묾(0.4초)이 지나고도 넉넉한 때 - 넘어가지 않았어야 할 때 기다린다
const ADVANCE_WAIT = 900;
/** 보낸 순간의 확정 표시 - 그 묶음 줄의 data-confirmed · ✓, 판의 data-advance, 커서가 아직 그 줄인가(한 번에 읽는다 - 머묾이 짧다) */
const readAdvanceMark = (page, groupId) =>
  page.evaluate((id) => {
    const row = document.querySelector(`[data-testid="assign-group-${id}"]`);
    return {
      confirmed: row?.hasAttribute("data-confirmed") ?? false,
      check: document.querySelector(`[data-testid="assign-group-${id}-confirmed"]`) !== null,
      advance: document.querySelector('[data-testid="assign-board"]')?.getAttribute("data-advance") ?? null,
      cursor: row?.hasAttribute("data-cursor") ?? false,
    };
  }, groupId);
const clickGroup = (page, groupId) => page.locator(`[data-testid="assign-group-${groupId}"] .tree-tx`).click();
const clickNode = (page, nodeId) => page.locator(`[data-testid="assign-node-${nodeId}"] .tree-tx`).click();
const count = async (page, key) => Number((await page.locator(`[data-testid="assign-progress-${key}"] b`).innerText()).trim());
const readMappings = async (page, bundleId) => json(await callApi(page, "GET", `/bundles/${bundleId}/mappings`));
const readAsis = async (page, bundleId) => (await json(await callApi(page, "GET", `/bundles/${bundleId}/asis`))).documents[0];
/** 진행 띠의 묶음 수가 n이 될 때까지 기다린다 - 손질은 응답 뒤에 매핑을 다시 읽어야 수가 바뀐다 */
const waitGroups = (page, n) => page.waitForFunction((want) => document.querySelector('[data-testid="assign-progress-groups"] b')?.textContent?.trim() === String(want), n, { timeout: T });
/** 덧붙일 사유 칸을 펼친다 - 이미 펼쳐져 있으면 그대로(한 번 더 누르면 접힌다) */
async function openExtra(page) {
  const toggle = page.locator('[data-testid="assign-extra-toggle"]');
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await wait(page, "assign-extra-input");
}

async function openAssign(page, bundleId) {
  await page.goto(`${BASE}/bundles/${bundleId}/assign`);
  await wait(page, "assign-board");
  await page.locator('[data-testid^="assign-group-"]').first().waitFor({ timeout: T });
}

/** 호버 연결(U9): 짚힌 줄 · 행 - 0.12초 머문 뒤 data-linked가 선다 */
const linkedOf = (page, testId) => page.locator(`[data-testid="${testId}"][data-linked]`);
const hoverRow = (page, groupId) => page.locator(`[data-testid="assign-group-${groupId}"] .tree-tx`).hover();
/** 판 밖(상단 막대 왼쪽 위)으로 - 짚기가 풀린다 */
const leaveBoard = (page) => page.mouse.move(0, 0);
/** 첫 칩이 보낸 곳인 묶음과 그 칩이 짚는 섹션(data-hv의 첫 id) */
async function pickSentGroup(page) {
  const chip = page.locator('[data-testid^="assign-group-"][data-testid$="-chip"][data-tone="node"][data-hv]').first();
  await chip.waitFor({ timeout: T });
  return { chip, groupId: Number((await chip.getAttribute("data-testid")).split("-")[2]), nodeId: Number((await chip.getAttribute("data-hv")).slice(2).split(",")[0]) };
}
/** 그 묶음과 같은 As-is 문서의 다른 묶음 - 커서를 두면 시트 · Preview가 그 문서를 보인다 */
async function findSibling(page, bundleId, groupId) {
  const documents = (await json(await callApi(page, "GET", `/bundles/${bundleId}/asis`))).documents;
  const document = documents.find((item) => item.groups.some((group) => group.id === groupId));
  return { group: document.groups.find((group) => group.id === groupId), other: document.groups.find((group) => group.id !== groupId) };
}

export async function run() {
  // 시드의 영어 묶음에는 데모 매핑이 있다(scripts.seed_v2_demo.seed_demo_mappings) - 읽기만 한다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the seeded English bundle shows its demo mappings", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const seeded = await readMappings(page, enBundleId);
    check("the strip shows the progress the server counted", (await count(page, "assigned")) === seeded.progress.assigned && (await count(page, "split")) === seeded.progress.split && seeded.progress.assigned === 4 && seeded.progress.split === 1, JSON.stringify(seeded.progress));
    // 줄의 칩 전부(+n 뒤 포함)는 첫 칩의 data-tones에 있다(D8, 사용자 결정 2026-12-05)
    const tones = await page.locator('[data-testid^="assign-group-"][data-testid$="-chip"]').evaluateAll((chips) => chips.flatMap((chip) => (chip.dataset.tones ?? "").split(" ")));
    // 미배정 묶음은 칩을 그리지 않는다(D7, 사용자 결정 2026-12-05) - 줄의 서버 상태(data-state)로 본다
    const bareUnassigned = await page.locator('[data-testid^="assign-group-"][data-state="unassigned"]').evaluateAll((rows) => rows.filter((row) => row.querySelector('[data-testid$="-chip"]') === null).length);
    check("the chips show assigned, split and deleted groups, unassigned groups show no chip", ["node", "split", "deleted"].every((tone) => tones.includes(tone)) && !tones.includes("unassigned") && bareUnassigned > 0, JSON.stringify({ tones, bareUnassigned }));
    // 두 섹션으로 간 묶음은 보낸 곳 칩이 "첫 섹션 +1" - 그 칩이 +n 뒤에 있으면 팝오버를 열어 읽는다
    const sentIds = await page.locator('[data-testid^="assign-group-"][data-testid$="-chip"][data-tones~="node"]').evaluateAll((chips) => chips.map((chip) => Number(chip.dataset.testid.split("-")[2])));
    const sentTexts = [];
    for (const id of sentIds) sentTexts.push((await nodeChipText(page, id)).replace(/\s+/g, ""));
    await page.mouse.move(0, 0);
    check("one group goes to two sections", sentTexts.filter((text) => text.includes("+1")).length === 1, JSON.stringify(sentTexts));
    check("both Trees, the right column and the help are there", (await page.locator('[data-testid="assign-asis"]').count()) === 1 && (await page.locator('[data-testid="assign-panel"]').count()) === 1 && (await page.locator('[data-testid="assign-tobe"]').count()) === 1 && (await page.locator('[data-testid="assign-help"]').count()) === 1);
    await page.keyboard.press("j");
    check("J picks the first group", (await page.locator('[data-testid^="assign-group-"][data-cursor]').count()) === 1 && (await page.locator('[data-testid="assign-panel-head"]').count()) === 1);
    await page.keyboard.press("?");
    await wait(page, "assign-help-keys");
    check("the help lists the keys of the table", (await getText(page, "assign-help-keys")).includes("Ctrl+Enter"));
    await page.keyboard.press("?");
    await takeShot("assign-seeded.png");
    await page.locator('[data-testid="assign-export"]').click();
    await page.waitForURL(/\/bundles\/\d+\/export$/, { timeout: T });
    check("Export goes to the Export step", true);
  });

  // 바닥 시트(D23): 읽기만 한다 - 시드 묶음을 그대로 쓴다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the bottom sheet - a Space tap keeps Result preview, M turns to Match, Esc closes, holding Space only peeks", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const sheet = page.locator('[data-testid="assign-sheet"]');
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const asisDocs = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    /** 그 묶음이 든 As-is 문서의 결과 행 수와 그 묶음의 행 수 - 서버 미리보기 첫 시트에서 센다 */
    const expectRows = (groupId) => {
      const doc = asisDocs.find((item) => item.groups.some((group) => group.id === groupId));
      const ids = new Set(doc.groups.map((group) => group.id));
      const rows = preview.sheets[0].rows.filter((row) => row.meta !== null);
      return { doc, inDoc: rows.filter((row) => ids.has(row.meta.group_id)).length, strong: rows.filter((row) => row.meta.group_id === groupId).length };
    };
    const strongRows = () => page.locator('[data-testid^="assign-sheet-result-row-"][data-cur]').count();

    await page.keyboard.press("j");
    const first = await cursorId(page);
    await page.keyboard.press("Space");
    await wait(page, "assign-sheet");
    check("a tap of Space keeps the Result preview open", (await sheet.getAttribute("data-state")) === "kept" && (await sheet.getAttribute("data-tab")) === "result", await sheet.getAttribute("data-state"));
    await page.locator('[data-testid="assign-sheet-result-sheet"] tbody tr').first().waitFor({ timeout: T });
    const expected = expectRows(first);
    check("the Result preview has the nine columns of the first sheet", (await page.locator('[data-testid="assign-sheet-result-headers"] th').count()) === 9);
    check("only the rows of the cursor's As-is document", (await page.locator('[data-testid^="assign-sheet-result-row-"]').count()) === expected.inDoc, String(expected.inDoc));
    check("the cursor group's rows are strong", (await strongRows()) === expected.strong, String(expected.strong));
    await takeShot("assign-sheet-result.png");

    await page.keyboard.press("j");
    const second = await cursorId(page);
    check("J still moves the cursor with the sheet open and the strong rows follow", second !== first && (await strongRows()) === expectRows(second).strong && (await sheet.count()) === 1, `${first} → ${second}`);
    // 시트가 Trees 아래를 덮는다 - 몇 번 더 내려가도 커서 줄은 시트 위(보이는 자리)에 있다(두 Tree 본문의 아래 여백 · scroll-padding = 시트 높이)
    for (let step = 0; step < 8; step += 1) await page.keyboard.press("j");
    const rowBox = await page.locator(`[data-testid="assign-group-${await cursorId(page)}"]`).boundingBox();
    const sheetTop = (await sheet.boundingBox()).y;
    check("the cursor row stays above the open sheet", rowBox !== null && rowBox.y + rowBox.height <= sheetTop + 1, JSON.stringify({ rowBottom: rowBox && rowBox.y + rowBox.height, sheetTop }));

    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    const doc = expectRows(await cursorId(page)).doc;
    check("M turns the open sheet to Match", (await sheet.getAttribute("data-tab")) === "match" && (await sheet.getAttribute("data-state")) === "kept");
    check("Match has one row per group of the document", (await page.locator('[data-testid="assign-sheet-match"] td[rowspan]').count()) === doc.groups.length, String(doc.groups.length));
    const states = (await readMappings(page, enBundleId)).groups;
    const unsent = doc.groups.find((group) => states.find((state) => state.id === group.id)?.state === "unassigned");
    if (unsent !== undefined) check("a group not sent says not assigned yet", (await getText(page, `assign-sheet-match-${unsent.id}`)).includes("— not assigned yet"), await getText(page, `assign-sheet-match-${unsent.id}`));
    await takeShot("assign-sheet-match.png");

    const target = doc.groups[0].id;
    await page.locator(`[data-testid="assign-sheet-match-${target}"] td[rowspan]`).click();
    check("a Match row moves the cursor", (await cursorId(page)) === target, String(await cursorId(page)));
    const section = page.locator('[data-testid^="assign-sheet-match-"][data-testid*="-node-"]').first();
    if ((await section.count()) > 0) {
      const nodeId = (await section.getAttribute("data-testid")).split("-node-")[1];
      await section.click();
      await page.locator(`[data-testid="assign-node-${nodeId}"][data-picked]`).waitFor({ timeout: T });
      check("a section in Match picks that node in the To-be Tree", true);
    }

    await page.keyboard.press("Escape");
    check("Esc closes the sheet", (await sheet.count()) === 0);
    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    check("M opens a closed sheet on Match", (await sheet.getAttribute("data-tab")) === "match");
    await page.keyboard.press("m");
    check("M on Match closes it", (await sheet.count()) === 0);

    await page.keyboard.down("Space");
    await wait(page, "assign-sheet");
    await page.waitForTimeout(450);
    check("holding Space shows the sheet while held", (await sheet.getAttribute("data-state")) === "held");
    await page.keyboard.up("Space");
    check("letting Space go after a hold closes it", (await sheet.count()) === 0);
  });

  // As-is 문단 탭(사용자 요청 2026-12-07) - 커서 묶음이 든 문서의 문단 Excel 줄을 읽기만, 칸 넷 · 잡음 줄 없음 · 커서 묶음 진하게
  await runStep("assign: the bottom sheet's As-is paragraphs tab shows the cursor document's lines without noise", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const sheet = page.locator('[data-testid="assign-sheet"]');
    await page.keyboard.press("j");
    const cursor = await cursorId(page);
    const asisDocs = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    const doc = asisDocs.find((item) => item.groups.some((group) => group.id === cursor));
    const served = await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis/paragraph-sheet?document_id=${doc.id}`));
    await page.keyboard.press("Space");
    await wait(page, "assign-sheet");
    await page.locator('[data-testid="assign-sheet-tab-paragraphs"]').click();
    await page.locator('[data-testid="assign-sheet-paragraphs-sheet"] tbody tr').first().waitFor({ timeout: T });
    check("the paragraphs tab keeps the sheet open on that tab", (await sheet.getAttribute("data-tab")) === "paragraphs" && (await sheet.getAttribute("data-state")) === "kept");
    const headers = await page.locator('[data-testid="assign-sheet-paragraphs-headers"] th').allInnerTexts();
    check("the tab shows Group, Section No., Text and Lang only", headers.join("|") === "Group|Section No.|Text|Lang", headers.join("|"));
    check("the tab names the cursor's document", (await getText(page, "assign-sheet-scope")).includes(doc.doc_no || doc.title), await getText(page, "assign-sheet-scope"));
    check("the rows are the server's paragraph lines, every one in a group (noise lines left out)", served.rows.length > 0 && served.rows.every((row) => row.meta !== null) && (await page.locator('[data-testid^="assign-sheet-paragraphs-row-"]').count()) === served.rows.length, String(served.rows.length));
    const strongOf = (groupId) => served.rows.filter((row) => row.meta.group_id === groupId).length;
    const strong = () => page.locator('[data-testid^="assign-sheet-paragraphs-row-"][data-cur]').count();
    check("the cursor group's lines are strong", (await strong()) === strongOf(cursor) && strongOf(cursor) > 0, String(strongOf(cursor)));
    await page.keyboard.press("j");
    const next = await cursorId(page);
    if (doc.groups.some((group) => group.id === next)) check("the strong lines follow J", (await strong()) === strongOf(next), `${cursor} → ${next}`);
    await takeShot("assign-sheet-paragraphs.png");
    // Download Excel - 그 문서의 문단 Excel 파일(사용자 요청 2026-12-07)
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: T }), page.locator('[data-testid="assign-sheet-paragraphs-download"]').click()]);
    check("the paragraphs tab downloads that document's paragraph Excel", download.suggestedFilename().endsWith(".xlsx"), download.suggestedFilename());
    await page.keyboard.press("Space");
    check("Space on the paragraphs tab turns to the Result preview", (await sheet.getAttribute("data-tab")) === "result");
    // A - 다른 탭에서는 As-is 문단으로, 보던 중이면 닫는다(M과 같은 여닫기)
    await page.keyboard.press("a");
    check("A turns to the As-is paragraphs tab", (await sheet.getAttribute("data-tab")) === "paragraphs");
    await page.keyboard.press("a");
    await sheet.waitFor({ state: "detached", timeout: T });
    check("A again closes the sheet", (await sheet.count()) === 0);
  });

  // Tree 줄(D3~D6 · D10): 읽기만 한다 - 한/영 연달아 문서의 7.2 아래 7.2.1, 두 번째 As-is 문서 앞의 띠
  await runStep("assign: tree rows indent, fold, open lines with the arrows, 2L / 1L", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, asis, groups }) => {
      await openAssign(page, bundleId);
      const rowOf = (groupId) => page.locator(`[data-testid="assign-group-${groupId}"]`);
      const textX = async (groupId) => (await rowOf(groupId).locator(".tree-tx").boundingBox()).x;
      check("the panels are named As-is Tree and To-be Tree", (await page.locator('[data-testid="assign-asis"] .tree-title').innerText()) === "As-is Tree" && (await page.locator('[data-testid="assign-tobe"] .tree-title').innerText()) === "To-be Tree");
      const height = (await rowOf(groups["7.1"].id).boundingBox()).height;
      check("a one-line row is 28px", height >= 28 && height <= 29, String(height));
      // 들여쓰기 칸(첫 칸)의 폭을 잰다 - 번호 칸은 44px 아래로 줄지 않아 7.2.1과 7.3의 글 x도 들여쓰기만큼 다르다
      const indent = await rowOf(groups["7.2.1"].id).evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(" ")[0]);
      check("7.2.1 is indented one step under 7.2", indent === "14px" && (await textX(groups["7.2.1"].id)) > (await textX(groups["7.3"].id)), indent);
      check("a document after the first has the band before its head", await page.locator(`[data-testid="assign-doc-${asis[1].id}"]`).evaluate((head) => head.previousElementSibling?.classList.contains("tree-gap") === true));

      await page.locator(`[data-testid="assign-group-${groups["7.2"].id}-fold"]`).click();
      // 접기는 닫히는 움직임(약 0.16초, P3) 뒤에 줄이 빠진다 - 빠질 때까지 다시 읽는다
      check("the chevron of 7.2 folds 7.2.1 away", (await readUntil(() => rowOf(groups["7.2.1"].id).count(), (n) => n === 0)) === 0);
      await page.locator(`[data-testid="assign-group-${groups["7.2"].id}-fold"]`).click();
      await rowOf(groups["7.2.1"].id).waitFor({ timeout: T });

      // 고르면 그 묶음의 줄이 저절로 열린다(사용자 요청 2026-12-05 P3 - 전에는 →로 열었다. →는 연 줄을 남기는 글쇠가 됐다)
      await clickGroup(page, groups["7.3"].id);
      await wait(page, `assign-group-${groups["7.3"].id}-lines`);
      check("picking the group opens its lines by itself", true);
      await page.keyboard.press("ArrowLeft");
      check("← closes them", (await readUntil(() => page.locator(`[data-testid="assign-group-${groups["7.3"].id}-lines"]`).count(), (n) => n === 0)) === 0);

      await page.locator('[data-testid="assign-asis-lines"]').click();
      check("1L turns both trees to one line and is kept", (await page.evaluate(() => document.documentElement.getAttribute("data-tree-lines"))) === "1" && (await page.locator('[data-testid="assign-tobe-lines"]').innerText()) === "1L");
      await takeShot("assign-tree-rows-1l.png");
      await page.locator('[data-testid="assign-tobe-lines"]').click();
      check("2L brings two lines back", (await page.evaluate(() => window.localStorage.getItem("sopa.treeLines"))) === "2");
    });
  });

  // 고르면 끝까지 펼침(P3): 접힌 부모를 누르면 손자까지 보이고 다른 가지는 그대로 - As-is 7.2(7.4는 접힌 채), To-be SOP의 Procedures › Procedure 1 › Leveling
  await runStep("assign: picking a folded row unfolds everything under it, other branches stay folded", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      const tobe = (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe`))).documents;
      const sop = tobe.find((document) => document.doc_no === "SOP-QA-0101");
      const sections = (sop?.nodes ?? []).filter((node) => node.level !== "line");
      const byId = new Map(sections.map((node) => [node.id, node]));
      const leveling = sections.find((node) => node.title === "Leveling");
      const procedure = byId.get(leveling?.parent_id);
      const procedures = byId.get(procedure?.parent_id);
      const relationships = sections.find((node) => node.title === "Document Relationships");
      const related = sections.find((node) => node.parent_id === relationships?.id);
      check("the synthetic SOP has Procedures › Procedure 1 › Leveling and another branch with a section", procedures !== undefined && related !== undefined, JSON.stringify({ leveling: leveling?.id, procedure: procedure?.id, procedures: procedures?.id, related: related?.id }));
      if (procedures === undefined || related === undefined) return;
      await openAssign(page, bundleId);
      const groupRow = (groupId) => page.locator(`[data-testid="assign-group-${groupId}"]`);
      const nodeRow = (nodeId) => page.locator(`[data-testid="assign-node-${nodeId}"]`);
      // 접기는 닫히는 움직임 뒤에 줄이 빠진다
      const isGone = async (row) => (await readUntil(() => row.count(), (n) => n === 0)) === 0;

      await page.locator(`[data-testid="assign-group-${groups["7.2"].id}-fold"]`).click();
      await page.locator(`[data-testid="assign-group-${groups["7.4"].id}-fold"]`).click();
      check("the chevrons fold 7.2.1 and 7.4.1 away", (await isGone(groupRow(groups["7.2.1"].id))) && (await isGone(groupRow(groups["7.4.1"].id))));
      await clickGroup(page, groups["7.2"].id);
      await groupRow(groups["7.2.1"].id).waitFor({ timeout: T });
      check(
        "picking the folded 7.2 shows 7.2.1, the folded 7.4 stays as it was",
        (await groupRow(groups["7.4.1"].id).count()) === 0 && (await page.locator(`[data-testid="assign-group-${groups["7.4"].id}-fold"]`).getAttribute("aria-expanded")) === "false",
      );

      await page.locator(`[data-testid="assign-node-${procedure.id}-fold"]`).click();
      check("the chevron of Procedure 1 folds Leveling away", await isGone(nodeRow(leveling.id)));
      await page.locator(`[data-testid="assign-node-${procedures.id}-fold"]`).click();
      await page.locator(`[data-testid="assign-node-${relationships.id}-fold"]`).click();
      check("the chevrons fold Procedures and the other branch", (await isGone(nodeRow(procedure.id))) && (await isGone(nodeRow(related.id))));
      await clickNode(page, procedures.id);
      await nodeRow(leveling.id).waitFor({ timeout: T });
      check("picking the folded Procedures shows down to its grandchild Leveling", (await nodeRow(procedure.id).count()) === 1 && (await nodeRow(procedures.id).getAttribute("data-picked")) === "");
      check("the other branch stays folded", (await nodeRow(related.id).count()) === 0);
      // 사람이 다시 접으면 다시 고를 때까지 접힌 채다
      await page.locator(`[data-testid="assign-node-${procedures.id}-fold"]`).click();
      check("folding the picked section again keeps it folded", (await isGone(nodeRow(procedure.id))) && (await nodeRow(procedures.id).getAttribute("data-picked")) === "");
    });
  });

  // 고르면 내용이 열린다(P3 드릴인 · 아코디언): Tree마다 저절로 연 것은 하나 - 다음 줄을 고르면 앞 것은 닫히고, →로 연 것은 남고, ←로 닫은 것은 다시 고를 때까지 닫힌 채
  await runStep("assign: picking a row opens its content, the next pick closes it, → keeps it", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      const linesOf = (groupId) => page.locator(`[data-testid="assign-group-${groupId}-lines"]`);
      const textOf = (nodeId) => page.locator(`[data-testid="assign-node-${nodeId}-lines"]`);
      // 닫기는 닫히는 움직임(약 0.16초) 뒤에 빠진다
      const isGone = async (locator) => (await readUntil(() => locator.count(), (n) => n === 0)) === 0;
      // 닫히는 움직임보다 길게 기다린 뒤 남았는지 본다
      const settle = () => page.waitForTimeout(500);

      await clickGroup(page, groups["7.1"].id);
      await linesOf(groups["7.1"].id).waitFor({ timeout: T });
      await clickGroup(page, groups["7.3"].id);
      await linesOf(groups["7.3"].id).waitFor({ timeout: T });
      check("picking 7.3 opens its lines and closes the lines 7.1 opened by itself", await isGone(linesOf(groups["7.1"].id)));
      await page.keyboard.press("ArrowRight");
      await clickGroup(page, groups["7.5"].id);
      await linesOf(groups["7.5"].id).waitFor({ timeout: T });
      await settle();
      check("the lines kept with → stay open when another group is picked", (await linesOf(groups["7.3"].id).count()) === 1);
      await page.keyboard.press("ArrowLeft");
      check("← closes the picked group's lines", await isGone(linesOf(groups["7.5"].id)));
      await settle();
      check("a group closed with ← stays closed until it is picked again", (await linesOf(groups["7.5"].id).count()) === 0);
      await clickGroup(page, groups["7.5"].id);
      await linesOf(groups["7.5"].id).waitFor({ timeout: T });

      await clickNode(page, nodes["ch1/1.1"]);
      await textOf(nodes["ch1/1.1"]).waitFor({ timeout: T });
      await clickNode(page, nodes["ch1/1.2"]);
      await textOf(nodes["ch1/1.2"]).waitFor({ timeout: T });
      check("picking another section opens its text and closes the text the first one opened by itself", await isGone(textOf(nodes["ch1/1.1"])));
      check("the To-be pick leaves the As-is lines as they were", (await linesOf(groups["7.5"].id).count()) === 1 && (await linesOf(groups["7.3"].id).count()) === 1);
    });
  });

  await runStep("assign: a Shift press on a Tree row only picks - no text selection and no drag card", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const rows = [page.locator(`[data-testid="assign-group-${groups["7.3"].id}"]`), page.locator('[data-testid^="assign-node-"].asg-node, [data-testid^="assign-node-"][role="option"]').first()];
      for (const [index, row] of rows.entries()) {
        const box = await row.boundingBox();
        await page.keyboard.down("Shift");
        await page.mouse.move(box.x + 40, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 140, box.y + box.height / 2 + 20, { steps: 6 });
        const during = await page.evaluate(() => ({ selected: window.getSelection()?.toString() ?? "", card: document.querySelector('[data-testid="drag-card"]') !== null, drag: document.documentElement.hasAttribute("data-box-drag") }));
        await page.mouse.up();
        await page.keyboard.up("Shift");
        check(`Shift press on ${index === 0 ? "an As-is" : "a To-be"} row: empty selection, no drag card, no drag mark`, during.selected === "" && !during.card && !during.drag, JSON.stringify(during));
      }
    });
  });

  // Preview 탭은 읽기만 한다 - 시드 묶음을 그대로 쓴다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the Preview tab draws the As-is file as pages and paints the picked group", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const asis = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    const groupById = new Map(asis.flatMap((document) => document.groups.map((group) => [group.id, group])));
    /** 그 묶음의 줄 가운데 하나라도 칠해진 글에 들어 있는가 - 줄 글의 끝 여덟 자로 본다(앞은 자동 번호일 수 있다) */
    const paintsGroup = (painted, groupId) => groupById.get(groupId).lines.some((line) => squash(line.text).length >= 8 && squash(painted).includes(squash(line.text).slice(-8)));

    await page.keyboard.press("j");
    check("the original is not there before the Preview tab is opened", (await page.locator('[data-testid="assign-original-pane"]').count()) === 0);
    await page.locator('[data-testid="assign-tab-preview"]').click();
    await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const painted = page.locator('[data-testid="assign-original"] .is-ov-picked');
    await painted.first().waitFor({ timeout: T });
    check("the file is drawn as pages inside the shadow root, with a page chip", (await page.locator('[data-testid="assign-original"] section.sopa-ov').count()) >= 1 && (await page.locator('[data-testid="assign-original-page-chip"]').count()) === 1 && (await page.locator("section.sopa-ov").evaluateAll((pages) => pages.every((one) => one.getRootNode() instanceof ShadowRoot))));
    const first = await cursorId(page);
    const firstPainted = await readPainted(page);
    check("the picked group's paragraphs are painted", (await painted.count()) >= 1 && paintsGroup(firstPainted, first), firstPainted.slice(0, 80));
    check("the pane names the document and the Preview tab shows it is selected", (await getText(page, "assign-original-doc")).trim() === (asis[0].doc_no || asis[0].title) && (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true");
    await takeShot("assign-original.png");

    // 커서를 옮기면 원본이 따라간다 - 칠이 다음 묶음으로 옮겨 간다
    await page.keyboard.press("j");
    await page.waitForFunction(
      (before) => {
        const root = document.querySelector('[data-testid="assign-original"] .ov-host')?.shadowRoot;
        const now = [...(root?.querySelectorAll(".is-ov-picked") ?? [])].map((el) => el.textContent ?? "").join("|");
        return now !== "" && now !== before;
      },
      firstPainted,
      { timeout: T },
    );
    const second = await cursorId(page);
    check("J moves the paint to the next group", second !== first && paintsGroup(await readPainted(page), second), (await readPainted(page)).slice(0, 80));

    // S로 Send 탭에 가면 원본은 숨고, O로 다시 열면 그려 둔 원본이 그대로 나온다(다시 그리지 않는다)
    await page.keyboard.press("s");
    await page.locator('[data-testid="assign-original-pane"]').waitFor({ state: "hidden", timeout: T });
    check("S goes back to the Send tab and the To-be tree is there", (await page.locator('[data-testid="assign-tobe"]').isVisible()) && (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "false");
    await page.keyboard.press("o");
    await page.locator('[data-testid="assign-original-pane"]').waitFor({ state: "visible", timeout: T });
    check("opening it again shows the kept drawing at once", (await page.locator('[data-testid="assign-original"]').getAttribute("data-state")) === "ready" && (await page.locator('[data-testid="assign-original-loading"]').count()) === 0);
    await page.locator('[data-testid="assign-tab-send"]').click();
    await page.locator('[data-testid="assign-original-pane"]').waitFor({ state: "hidden", timeout: T });
    check("the Send tab hides it", true);
  });

  // 좁은 창에서도 두 Tree와 오른쪽 칸이 나란하다(배치 B, 사용자 결정 2026-12-05 D12) - 전에는 1180px 아래에서 원본이 To-be 나무 자리에 섰고 찾기가 원본을 닫았다. 읽기만 한다
  await runStep("assign: at 1100px both Trees and the right column stay side by side and / keeps the Preview open", {}, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 720 });
    await openAssign(page, enBundleId);
    await page.keyboard.press("j");
    await page.locator('[data-testid="assign-tab-preview"]').click();
    await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const [asisBox, tobeBox, panelBox] = [await getBox(page, "assign-asis"), await getBox(page, "assign-tobe"), await getBox(page, "assign-panel")];
    check(
      "the Preview stands in the right column and both Trees stay beside it",
      (await page.locator('[data-testid="assign-original-pane"]').isVisible()) && (await page.locator('[data-testid="assign-tobe"]').isVisible()) && asisBox.x + asisBox.width <= tobeBox.x && tobeBox.x + tobeBox.width <= panelBox.x && panelBox.x + panelBox.width <= 1100,
      JSON.stringify({ asis: [asisBox.x, asisBox.width], tobe: [tobeBox.x, tobeBox.width], panel: [panelBox.x, panelBox.width] }),
    );
    check("the decision buttons stay in the column under the tab", (await page.locator('[data-testid="assign-panel"]').isVisible()) && (await page.locator('[data-testid="assign-actions"]').isVisible()));
    // 좁은 단계의 탭 줄(Preview 탭 · ⧉ · ▥ · 접기)이 칸을 넘지 않는다 - 보기 고르기는 이 폭에서 탭 줄에 서지 않는다
    const foldBox = await getBox(page, "assign-fold");
    check(
      "the fold button stays inside the right column with the Preview tab open",
      foldBox.x >= panelBox.x && foldBox.x + foldBox.width <= panelBox.x + panelBox.width && (await page.locator('[data-testid="assign-panel"] [data-testid="assign-preview-modes"]').count()) === 0,
      JSON.stringify({ fold: [foldBox.x, foldBox.width], panel: [panelBox.x, panelBox.width] }),
    );

    await page.keyboard.press("/");
    check("/ leaves the Preview open and the tree is there", (await page.locator('[data-testid="assign-tobe"]').isVisible()) && (await page.locator('[data-testid="assign-original-pane"]').isVisible()) && (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true");
    check("the find bar has the focus", await page.locator('[data-testid="assign-tree-search"]').evaluate((input) => input === document.activeElement));
    // 좁은 모드(1280px 아래): 단계 레일 48px, 상단 막대의 언어 단추가 창 안에 든다
    const langBox = await getBox(page, "top-bar-lang");
    check("the stage rail is 48px and the language toggle is inside the window", Math.round((await getBox(page, "stage-nav")).width) === 48 && langBox.x + langBox.width <= 1100, JSON.stringify(langBox));
  });

  // 찾기 줄 하나 · 거름 보기(사용자 결정 2026-12-05 D14 · D15) - 두 Tree를 함께 찾고, 맞지 않는 줄은 "⋯ n hidden"으로 줄어든다. 읽기만 한다(시드 지문을 바꾸지 않는다)
  await runStep("assign: one find bar filters both Trees, Enter walks the hits, a gap row opens its place and Esc clears", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const keys = await page.locator(".asg-group .tree-no").allTextContents();
    const key = keys.filter((text) => /\d+\.\d+/.test(text)).at(-1) ?? keys.at(-1) ?? "";
    await page.keyboard.press("/");
    const input = page.locator('[data-testid="assign-tree-search"]');
    check("/ puts the cursor in the one find bar", await input.evaluate((el) => el === document.activeElement));
    await page.keyboard.type(key);
    await page.locator('[data-testid="assign-search-counts"]').waitFor({ timeout: T });
    // 수 · 칠 · 틈은 미룬 글로 그려진다 - 친 글 전부가 걸릴 때까지 다시 읽는다
    const gaps = page.locator('[data-testid^="assign-asis-gap-"], [data-testid^="assign-tobe-gap-"]');
    const found = await readUntil(
      async () => ({
        exact: Number(await page.locator('[data-testid="assign-search-exact"]').getAttribute("data-count")),
        painted: await page.locator('.asg-group mark.tree-mark[data-kind="exact"]').count(),
        gaps: await gaps.count(),
      }),
      (value) => value.exact >= 1 && value.painted >= 1 && value.gaps >= 1,
    );
    check("a group number is found as Exact and painted strongly", found.exact >= 1 && found.painted >= 1, JSON.stringify({ key, ...found }));
    check("the rows that do not match fold into ⋯ n hidden rows", found.gaps >= 1);
    await input.press("Enter");
    await page.locator(".asg-group[data-cursor]").waitFor({ timeout: T });
    const cursorTone = await readUntil(() => page.locator(".asg-group[data-cursor]").getAttribute("data-tone"), (tone) => tone === "match");
    check("Enter moves the cursor to the first Exact hit", cursorTone === "match");

    const firstGap = gaps.first();
    const gapId = await firstGap.getAttribute("data-testid");
    await firstGap.click();
    await page.locator(`[data-testid="${gapId}"]`).waitFor({ state: "detached", timeout: T });
    check("a gap row opens only its place", (await page.locator('[data-tone="opened"]').count()) >= 1, String(gapId));

    await input.focus();
    await input.press("Escape");
    const gapsLeft = await readUntil(() => gaps.count(), (count) => count === 0);
    check("Esc clears the find bar and the Trees show every row again", (await input.inputValue()) === "" && gapsLeft === 0);

    await page.locator('[data-testid="assign-filter-unassigned"]').click();
    check("a filter chip shows its pill in the find bar", await page.locator('[data-testid="assign-search-filter"]').isVisible());
    await page.locator('[data-testid="assign-search-filter-clear"]').click();
    check("the pill clears the filter", (await page.locator('[data-testid="assign-search-filter"]').count()) === 0 && (await page.locator('[data-testid="assign-filter-all"]').getAttribute("aria-pressed")) === "true");
  });

  // 내용 줄 글로 걸린 묶음(사용자 요청 2026-12-06) - 찾는 동안 그 묶음의 걸린 줄만 펼쳐 칠하고, 찾기를 지우면 원래대로. 읽기만 한다
  await runStep("assign: a word only in a content line opens that group's hit lines and paints them, and clearing the find bar closes them again", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    // 처음 고른 묶음은 저절로 열려 있다 - 그 묶음은 건너뛴다
    const cursorId = await page.locator(".asg-group[data-cursor]").evaluateAll((rows) => Number(rows[0]?.getAttribute("data-testid")?.replace("assign-group-", "") ?? NaN));
    const documents = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    // 머리 글 줄(보이는 첫 글 줄) 밖의 내용 줄에만 있는 낱말 - 묶음 번호 · 머리 글에는 없다. 그 줄이 든 첫 묶음(차례가 앞이라 늘 그려진다)
    let picked = null;
    for (const group of documents.flatMap((document) => document.groups)) {
      if (picked !== null || group.id === cursorId) continue;
      const head = `${group.key} ${group.heading_text}`.toLowerCase();
      const textLines = group.lines.filter((line) => line.hidden !== true && line.text.trim() !== "");
      for (const line of textLines.slice(1)) {
        if (line.is_content === false || line.icon_tokens.length > 0) continue;
        const word = (line.text.match(/[A-Za-z]{6,}/g) ?? []).find((candidate) => !head.includes(candidate.toLowerCase()));
        if (word !== undefined) {
          picked = { groupId: group.id, lineId: line.id, word };
          break;
        }
      }
    }
    check("the seed has a group with a word only in a content line", picked !== null);
    if (picked === null) return;
    const block = page.locator(`[data-testid="assign-group-${picked.groupId}-lines"]`);
    check("the group's lines are closed before the search", (await block.count()) === 0, JSON.stringify(picked));

    await page.keyboard.press("/");
    const input = page.locator('[data-testid="assign-tree-search"]');
    await page.keyboard.type(picked.word);
    await block.and(page.locator("[data-search-lines]")).waitFor({ timeout: T });
    check("while searching, the group opens to only its hit lines", await block.isVisible(), JSON.stringify(picked));
    const hitLine = page.locator(`[data-testid="assign-line-${picked.lineId}"]`);
    check(
      "the hit line is painted strongly as Exact",
      (await hitLine.getAttribute("data-search-hit")) === "exact" && (await hitLine.locator('mark.tree-mark[data-kind="exact"]').count()) >= 1,
      JSON.stringify({ ...picked, hit: await hitLine.getAttribute("data-search-hit") }),
    );

    await input.fill("");
    await block.waitFor({ state: "detached", timeout: T });
    check("clearing the find bar puts the group's lines back as they were (closed)", (await block.count()) === 0);
  });

  // 찾기 Similar(사용자 결정 2026-12-06) - 내용 줄의 끝 두 낱말을 바꿔 친 글(Exact도 In order도 아니고 조각은 다 있다)로 찾으면 Similar 칩 · 줄 앞 ≈ · 옅은 칠. 읽기만 한다
  await runStep("assign: a find that says nearly the same as a content line shows the Similar count, the ≈ mark and the faint paint on that line", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const cursorId = await page.locator(".asg-group[data-cursor]").evaluateAll((rows) => Number(rows[0]?.getAttribute("data-testid")?.replace("assign-group-", "") ?? NaN));
    const documents = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    const groups = documents.flatMap((document) => document.groups);
    const haystacks = groups.map((group) => [group.key, group.heading_text, ...group.lines.map((line) => line.text)].join(" ").toLowerCase().replace(/\s+/g, " "));
    // 머리 글 줄 밖의 아이콘 없는 내용 줄, 낱말 다섯 이상 - 끝 두 낱말(서로 다른)을 바꿔 친 글이 어느 묶음에도 그대로 없는 것. 그 줄이 든 첫 묶음(차례가 앞이라 늘 그려진다)
    let picked = null;
    for (const group of groups) {
      if (picked !== null || group.id === cursorId) continue;
      const textLines = group.lines.filter((line) => line.hidden !== true && line.text.trim() !== "");
      for (const line of textLines.slice(1)) {
        if (line.is_content === false || line.icon_tokens.length > 0) continue;
        const words = line.text.toLowerCase().match(/[a-z]+/g) ?? [];
        if (words.length < 5 || words.at(-1).length < 4 || words.at(-2).length < 4 || words.at(-1) === words.at(-2)) continue;
        const swapped = [...words.slice(0, -2), words.at(-1), words.at(-2)];
        const query = swapped.join(" ");
        // 찾기의 In order는 글자 조각으로 차례를 본다(tree-search findInOrder) - 그 줄에서 차례로도 맞으면 Similar가 아니다
        const text = line.text.toLowerCase().replace(/\s+/g, " ");
        let from = 0;
        const isInOrder = swapped.every((word) => {
          const at = text.indexOf(word, from);
          from = at + word.length;
          return at >= 0;
        });
        if (isInOrder || haystacks.some((haystack) => haystack.includes(query))) continue;
        picked = { groupId: group.id, lineId: line.id, query };
        break;
      }
    }
    check("the seed has a content line of five words or more", picked !== null);
    if (picked === null) return;
    const block = page.locator(`[data-testid="assign-group-${picked.groupId}-lines"]`);

    await page.keyboard.press("/");
    const input = page.locator('[data-testid="assign-tree-search"]');
    await input.fill(picked.query);
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="assign-search-similar"]')?.getAttribute("data-count") ?? 0) >= 1, null, { timeout: T });
    check("the find bar counts the Similar hits beside Exact and In order", (await page.locator('[data-testid="assign-search-similar"]').isVisible()) && (await page.locator('[data-testid="assign-search-order"]').isVisible()), JSON.stringify(picked));
    await block.and(page.locator("[data-search-lines]")).waitFor({ timeout: T });
    const hitLine = page.locator(`[data-testid="assign-line-${picked.lineId}"]`);
    check(
      "the line says Similar, starts with the ≈ mark and is painted faintly",
      (await hitLine.getAttribute("data-search-hit")) === "similar" &&
        (await page.locator(`[data-testid="assign-line-${picked.lineId}-similar"]`).isVisible()) &&
        (await hitLine.locator('mark.tree-mark[data-kind="similar"]').count()) >= 1,
      JSON.stringify({ ...picked, hit: await hitLine.getAttribute("data-search-hit") }),
    );

    // 두 낱말만 남기면 Similar 기준(영어 낱말 3개) 미만 - 칩이 없다
    await input.fill(picked.query.split(" ").slice(0, 2).join(" "));
    await page.locator('[data-testid="assign-search-similar"]').waitFor({ state: "detached", timeout: T });
    check("a two-word find has no Similar count", (await page.locator('[data-testid="assign-search-similar"]').count()) === 0);
    await input.fill("");
    await block.waitFor({ state: "detached", timeout: T });
  });

  // To-be 섹션 줄 글로 걸린 섹션(사용자 요청 2026-12-06) - 찾는 동안 그 섹션의 걸린 줄만 펼쳐 칠하고, 찾기를 지우면 원래대로. 읽기만 한다
  await runStep("assign: a word only in a To-be section's lines opens that section's hit lines and paints them, and clearing the find bar closes them again", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const documents = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe`))).documents;
    const found = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe/lines`))).lines;
    // 머리(라벨 · 제목 · 첫 줄)에는 없고 그 섹션의 둘째 줄부터에만 있는 낱말 - 나무 차례로 첫 섹션(앞이라 늘 그려진다)
    let picked = null;
    for (const node of documents.flatMap((document) => document.nodes)) {
      if (picked !== null || node.level === "line") continue;
      const head = `${node.label} ${node.title} ${node.head_text}`.toLowerCase();
      for (const line of found.filter((item) => item.node_id === node.id).slice(1)) {
        const word = (line.text.match(/[A-Za-z]{6,}/g) ?? []).find((candidate) => !head.includes(candidate.toLowerCase()));
        if (word !== undefined) {
          picked = { nodeId: node.id, lineId: line.line_id, word };
          break;
        }
      }
    }
    check("the seed has a To-be section with a word only in its lines", picked !== null);
    if (picked === null) return;
    const block = page.locator(`[data-testid="assign-node-${picked.nodeId}-lines"]`);
    check("the section's lines are closed before the search", (await block.count()) === 0, JSON.stringify(picked));

    await page.keyboard.press("/");
    const input = page.locator('[data-testid="assign-tree-search"]');
    await page.locator('[data-testid="assign-search-scope-tobe"]').click();
    await input.fill(picked.word);
    await block.and(page.locator("[data-search-lines]")).waitFor({ timeout: T });
    check("while searching, the section opens to only its hit lines", await block.isVisible(), JSON.stringify(picked));
    const hitLine = page.locator(`[data-testid="assign-tobe-line-${picked.lineId}"]`);
    check(
      "the hit line is painted strongly as Exact",
      (await hitLine.getAttribute("data-search-hit")) === "exact" && (await hitLine.locator('mark.tree-mark[data-kind="exact"]').count()) >= 1,
      JSON.stringify({ ...picked, hit: await hitLine.getAttribute("data-search-hit") }),
    );

    await input.fill("");
    await block.waitFor({ state: "detached", timeout: T });
    check("clearing the find bar puts the section's lines back as they were (closed)", (await block.count()) === 0);
  });

  // 찾는 동안 선 띠(사용자 요청 2026-12-06) - To-be가 찾기로 걸러 보이면 찾기에 걸린 섹션으로 가는 선만. 저울 점검 As-is(추천이 정해져 있다)를 제 묶음에 올려 쓰고 지운다
  await runStep("assign: while finding, no suggestion line goes to a section the find did not hit, and clearing the find brings the lines back", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const paths = page.locator('[data-testid="assign-links"] path');
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${nodes["ch1/1.1"]}"]`).waitFor({ timeout: T });
        await page.locator('[data-testid="assign-links"] path[data-kind="next"]').first().waitFor({ state: "attached", timeout: T });
        // 찾기 전 커서 묶음의 선이 가는 섹션(Enter 선 · 추천 선)
        const before = await paths.evaluateAll((list) => list.map((path) => path.getAttribute("data-to")));
        const targets = new Set(before.filter((to) => to?.startsWith("n")).map((to) => Number(to.slice(1))));
        // 그 섹션들의 글(라벨 · 제목 · 첫 줄 · 줄 글)에 없는, 다른 섹션 제목의 낱말 - 찾으면 다른 섹션만 걸린다
        const tobe = (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe`))).documents.flatMap((document) => document.nodes);
        const found = (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe/lines`))).lines;
        const targetText = tobe.filter((node) => targets.has(node.id)).map((node) => `${node.label} ${node.title} ${node.head_text} ${found.filter((line) => line.node_id === node.id).map((line) => line.text).join(" ")}`).join(" ").toLowerCase();
        const word = tobe.filter((node) => node.level !== "line" && !targets.has(node.id)).flatMap((node) => node.title.match(/[A-Za-z]{5,}/g) ?? []).find((candidate) => !targetText.includes(candidate.toLowerCase()));
        check("the cursor group draws lines and another section has a word its sections lack", targets.size >= 1 && word !== undefined, JSON.stringify({ before, word }));
        if (word === undefined) return;

        await page.keyboard.press("/");
        const input = page.locator('[data-testid="assign-tree-search"]');
        await page.locator('[data-testid="assign-search-scope-tobe"]').click();
        await input.fill(word);
        await page.waitForFunction(() => Number(document.querySelector('[data-testid="assign-search-exact"]')?.getAttribute("data-count") ?? 0) >= 1, null, { timeout: T });
        // 선을 다시 그리는 것은 다음 프레임 - 걸리지 않은 섹션으로 가는 선이 없어질 때까지 기다린다
        const strays = () => paths.evaluateAll((list) => list.flatMap((path) => {
          const to = path.getAttribute("data-to") ?? "";
          const row = to.startsWith("n") ? document.querySelector(`[data-testid="assign-node-${to.slice(1)}"]`) : null;
          return row?.getAttribute("data-tone") === "match" ? [] : [`${path.getAttribute("data-kind")}>${to}`];
        }));
        const left = await readUntil(strays, (list) => list.length === 0);
        check("while finding, no line goes to a section the find did not hit (not even to its hidden-row gap)", left.length === 0, JSON.stringify({ word, left }));

        await input.fill("");
        await page.locator('[data-testid="assign-links"] path[data-kind="next"]').first().waitFor({ state: "attached", timeout: T });
        check("clearing the find bar draws the cursor group's lines again", (await paths.count()) >= 1);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 찾기 결과 없음 · 찾기가 숨긴 고름(사용자 요청 2026-12-06) - 아무것도 맞지 않은 Tree 칸에는 찾는 글과 빈 상태(한쪽만 없으면 그쪽만), 찾기 전에 고른 To-be 섹션이
  // 찾기에 걸리지 않으면 찾는 동안은 고르지 않은 것(칠 · Selected section · Enter 대상에서 빠진다)이고 찾기를 지우면 돌아온다. Enter가 첫 추천으로 보낼 수 있어 제 묶음에서
  await runStep("assign: a find with no hit shows a clear empty state in that Tree, and a To-be pick the find hides is not Enter's target until the find is cleared", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const groupId = groups["7.1"].id;
        await clickGroup(page, groupId);
        const first = Number(await page.locator('[data-testid="assign-recommend-1"][data-node]').getAttribute("data-node", { timeout: T }));
        // 첫 추천이 아닌 섹션을 나무에서 고른다 - Enter가 그리로 가는지 첫 추천으로 가는지 가를 수 있게
        const picked = [nodes["ch2/2.1"], nodes["ch1/1.1"]].find((id) => id !== undefined && id !== first);
        await clickNode(page, picked);
        await page.locator(`[data-testid="assign-node-${picked}"][data-picked]`).waitFor({ timeout: T });
        check("the picked section shows in Send as Selected section", (await page.locator('[data-testid="assign-picked-node"]:not([data-empty])').count()) === 1, String(picked));

        await page.keyboard.press("/");
        const input = page.locator('[data-testid="assign-tree-search"]');
        await input.fill("zzzqqq no such text");
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ timeout: T });
        await page.locator('[data-testid="assign-asis-no-result"]').waitFor({ timeout: T });
        check("each Tree with no hit says so with the find text and a Clear find button", (await getText(page, "assign-tobe-no-result")).includes("zzzqqq") && (await page.locator('[data-testid="assign-asis-no-result-clear"]').count()) === 1, await getText(page, "assign-tobe-no-result"));
        check("the pick the find hides is not drawn and Selected section reads none", (await page.locator(`[data-testid="assign-node-${picked}"]`).count()) === 0 && (await page.locator('[data-testid="assign-picked-node"][data-empty]').count()) === 1);

        // 한쪽만 찾으면 그쪽만 - As-is 범위면 To-be는 찾지 않아 빈 상태가 없고 고름도 돌아온다
        await page.locator('[data-testid="assign-search-scope-asis"]').click();
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ state: "detached", timeout: T });
        check("finding only in As-is leaves the To-be Tree and its pick as they were", (await page.locator('[data-testid="assign-asis-no-result"]').count()) === 1 && (await page.locator(`[data-testid="assign-node-${picked}"][data-picked]`).count()) === 1);
        await page.locator('[data-testid="assign-search-scope-both"]').click();
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ timeout: T });

        // 찾기 칸 밖에서 Enter - 숨긴 고름으로는 보내지 않는다(첫 추천으로 보낼 수는 있다)
        const before = (await readMappings(page, bundleId)).revision;
        await page.locator('[data-testid="assign-asis-list"]').focus();
        await page.keyboard.press("Enter");
        const after = await readUntil(() => readMappings(page, bundleId), (value) => value.revision > before);
        check("Enter does not send to the pick the find hides", after.rows.every((row) => !(row.source_id === groupId && row.target_node_id === picked)), JSON.stringify(after.rows.filter((row) => row.source_id === groupId)));

        await page.locator('[data-testid="assign-tobe-no-result-clear"]').click();
        await page.locator(`[data-testid="assign-node-${picked}"][data-picked]`).waitFor({ timeout: T });
        check("Clear find empties the find bar and the pick comes back", (await input.inputValue()) === "" && (await page.locator('[data-testid="assign-picked-node"]:not([data-empty])').count()) === 1);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // F로 고른 줄 글을 찾기에(P7, 사용자 요청 2026-12-05) - 읽기만 한다. 아무것도 맞지 않으면 두 Tree 모두 결과 없음 빈 상태(사용자 요청 2026-12-06)
  await runStep("assign: F puts the selected row's text into the find bar, and a document with no match shrinks to its name", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const input = page.locator('[data-testid="assign-tree-search"]');
    const bare = (text) => text.replace(/^[\s\d.]+/, "").trim().toLowerCase();
    const row = page.locator(".asg-group").first();
    await row.click();
    const asisText = ((await row.locator(".tree-tx").first().textContent()) ?? "").trim().toLowerCase();
    await page.keyboard.press("f");
    check("F focuses the find bar", await input.evaluate((el) => el === document.activeElement));
    const asisValue = (await input.inputValue()).toLowerCase();
    check("after an As-is row, the bar holds that row's title text (number left out)", asisValue !== "" && asisText.includes(bare(asisValue)), JSON.stringify({ asisValue, asisText }));
    const readScope = () => page.locator('.asg-scope [aria-pressed="true"]').getAttribute("data-testid");
    check("the scope starts as Both", (await readScope()) === "assign-search-scope-both");
    // Shift+/ 는 찾기 칸 안에서 찾을 곳을 돌리고 물음표를 치지 않는다(사용자 요청 2026-12-08)
    await input.press("Shift+Slash");
    check("Shift+/ in the find bar turns the scope to As-is and types nothing", (await readScope()) === "assign-search-scope-asis" && (await input.inputValue()).toLowerCase() === asisValue, JSON.stringify({ scope: await readScope(), value: await input.inputValue() }));
    await page.locator('[data-testid="assign-search-scope"]').hover();
    const scopeTip = page.locator('[role="tooltip"]', { hasText: "Shift+/" });
    await scopeTip.waitFor({ timeout: T });
    check("hovering the scope buttons tells the Shift+/ key", (await scopeTip.count()) === 1);
    await input.press("Escape");

    // 묶음 안 줄을 골라 둔 채 F - 묶음 제목이 아니라 그 줄의 글(사용자 요청 2026-12-06)
    // 고른 묶음을 다시 누르면 줄이 접힌다(사용자 요청 2026-12-07) - 묶음은 이미 커서다. As-is 목록에 초점만 두고 →로 줄을 편다(이미 펴져 있으면 그대로)
    await page.locator('[data-testid="assign-asis-list"]').focus();
    await page.keyboard.press("ArrowRight");
    const contentLine = page.locator(".asg-line:not([data-dim])").first();
    await contentLine.waitFor({ timeout: T });
    // 묶음 안 줄은 두 번 눌러야 따로 골라진다(사용자 요청 2026-12-08 - 첫 누르기는 묶음 그대로)
    const lineId = await contentLine.getAttribute("data-testid");
    const pickedLine = page.locator(`[data-testid="${lineId}"]`);
    await pickedLine.click();
    await page.locator(`[data-testid="${lineId}"][data-armed]`).waitFor({ timeout: T });
    await pickedLine.click();
    await page.locator(".asg-line[aria-selected=\"true\"]").first().waitFor({ timeout: T });
    const lineText = ((await pickedLine.textContent()) ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    await page.keyboard.press("f");
    const lineValue = (await input.inputValue()).toLowerCase();
    check("after a picked line inside a group, the bar holds that line's text (clipped to 80 characters)", lineValue !== "" && lineValue.length <= 80 && lineText.includes(bare(lineValue)), JSON.stringify({ lineValue, lineText }));
    check("F keeps the scope picked last (As-is) instead of going back to Both", (await readScope()) === "assign-search-scope-asis", String(await readScope()));
    // 찾기 칸 밖에서도 찾는 글이 있으면 Shift+/ 는 찾을 곳을 돌린다 - 도움말은 열지 않는다
    const readHelpOpen = () => page.locator('[data-testid="assign-help-toggle"]').getAttribute("aria-expanded");
    const helpBefore = await readHelpOpen();
    await page.locator('[data-testid="assign-asis-list"]').focus();
    await page.keyboard.press("Shift+Slash");
    check("Shift+/ outside the bar with a find text turns the scope (To-be) and leaves Help as it was", (await readScope()) === "assign-search-scope-tobe" && (await readHelpOpen()) === helpBefore, JSON.stringify({ scope: await readScope(), helpBefore, help: await readHelpOpen() }));
    await page.keyboard.press("Shift+Slash");
    check("one more Shift+/ comes back to Both", (await readScope()) === "assign-search-scope-both");
    await input.focus();
    await input.press("Escape");
    const cleared = await readUntil(() => input.inputValue(), (value) => value === "");
    check("Esc in the find bar empties it before the To-be pick", cleared === "", JSON.stringify(cleared));
    // 칸은 바로 비지만 두 Tree는 미룬 글(use-tree-search useDeferredValue)로 다시 그린다 - 다 그리기 전에 누르면 아직 "Purpose"로 걸러 보이는
    // To-be(SOP 1 Purpose)를 고른다. 찾기 수 칩은 같은 미룬 글을 따르니 그것이 사라지면 두 Tree도 거르지 않은 보기다
    await page.locator('[data-testid="assign-search-counts"]').waitFor({ state: "detached", timeout: T });

    // 번호 · 제목이 있는 보통 섹션 - 맨 위 파트 줄(Document Information)은 줄을 고른 뒤 To-be가 굴러 문서 머리 밑에 걸릴 수 있다.
    // 누른 마디와 읽는 마디가 같도록 testid로 한 번 잡는다(.first()는 부를 때마다 다시 찾는다)
    const nodeTestId = await page.locator('.asg-node:not([data-path^="part:"])').first().getAttribute("data-testid");
    const node = page.locator(`[data-testid="${nodeTestId}"]`);
    await node.click();
    await page.locator(`[data-testid="${nodeTestId}"][data-picked]`).waitFor({ timeout: T });
    // 제목이 번호 칸에 서는 마디(파트 · 제목뿐 - 1차 T2)도 있어 번호 칸과 글 칸을 함께 읽는다
    const nodeText = ((await node.locator(".tree-no, .tree-tx").allTextContents()).join(" ")).trim().toLowerCase();
    await page.keyboard.press("f");
    const nodeValue = (await input.inputValue()).toLowerCase();
    check("after a To-be node (the last Tree picked), the bar holds that node's title text", nodeValue !== "" && nodeText.includes(bare(nodeValue)), JSON.stringify({ nodeValue, nodeText }));

    await input.fill("zzzqqq no such text");
    // 아무것도 맞지 않으면 두 Tree 모두 이름 줄 대신 "결과 없음" 빈 상태다(사용자 요청 2026-12-06 - 전에는 이름 줄만(data-empty) + 남긴 커서 줄 · 고른 마디).
    // 맞은 것 없는 문서의 이름 줄(P7)은 다른 문서가 맞을 때만 선다 - 남긴 커서 줄 · 찾기가 숨긴 고른 마디도 그리지 않는다
    const readShrunk = () => page.evaluate(() => ({
      asis: document.querySelector('[data-testid="assign-asis-no-result"]') !== null,
      tobe: document.querySelector('[data-testid="assign-tobe-no-result"]') !== null,
      rows: document.querySelectorAll(".tree-doc, .tree-row[data-cursor], .tree-row[data-picked]").length,
    }));
    const shrunk = await readUntil(readShrunk, (value) => value.asis && value.tobe && value.rows === 0);
    check("with no match at all, both Trees show the no-result state instead of name rows - no kept cursor row or hidden picked node is left", shrunk.asis && shrunk.tobe && shrunk.rows === 0, JSON.stringify(shrunk));
    await input.press("Escape");
  });

  // 숨은 줄 단추 하나(사용자 요청 2026-12-08) - 위쪽 띠 단추가 두 Tree를 함께 켜고 끈다. H를 누르고 있으면 단추가 차오른 뒤 떼기 전까지 보인다. 읽기만 한다
  await runStep("assign: one Hidden lines button and a held H show the hidden lines of both Trees", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    // As-is 묶음 줄과 To-be 섹션 글을 펼쳐 둔다 - 시드 문서는 한/영 반쪽이라 두 Tree 모두 숨은 다른 언어 줄이 있다
    await page.locator(".asg-group").first().click();
    await page.keyboard.press("ArrowRight");
    await page.locator(".asg-line").first().waitFor({ timeout: T });
    // 글이 있는 WI 단계 섹션(data-leaf 없음)의 글 펼침 단추 - 아래 섹션이 있는 줄은 접기 단추라 -toggle이 없다. 문서 정보(part:)는 한 언어뿐이라 고르지 않는다
    const toggle = page.locator('.asg-node[data-path^="ch"]:not([data-leaf]) [data-testid$="-toggle"]').first();
    const nodeId = ((await toggle.getAttribute("data-testid")) ?? "").replace(/^assign-node-|-toggle$/g, "");
    await toggle.click();
    await page.locator(`[data-testid="assign-node-${nodeId}-lines"]`).waitFor({ timeout: T });
    const readHidden = () => page.evaluate(() => ({
      on: document.querySelector('[data-testid="assign-hidden"]')?.getAttribute("aria-pressed") ?? null,
      filling: document.querySelector('[data-testid="assign-hidden"]')?.hasAttribute("data-filling") ?? null,
      asis: document.querySelectorAll('.asg-line[data-hidden]').length,
      tobe: document.querySelectorAll('.asg-tline[data-hidden]').length,
    }));
    const isAllShown = (value) => value.on === "true" && value.asis > 0 && value.tobe > 0;
    const isAllHidden = (value) => value.on === "false" && value.asis === 0 && value.tobe === 0;
    check("before anything, no hidden line is drawn", isAllHidden(await readHidden()), JSON.stringify(await readHidden()));
    const [button, undo] = [await page.locator('[data-testid="assign-hidden"]').boundingBox(), await page.locator('[data-testid="assign-undo"]').boundingBox()];
    check("the Hidden lines button sits left of Undo", button !== null && undo !== null && button.x + button.width <= undo.x + 1, JSON.stringify({ button, undo }));

    // 단추 하나로 두 Tree를 함께 켜고 끈다
    await page.locator('[data-testid="assign-hidden"]').click();
    const clickedOn = await readUntil(readHidden, isAllShown);
    check("the button shows the hidden lines of both Trees", isAllShown(clickedOn), JSON.stringify(clickedOn));
    // 숨은 줄은 흐림만 - 언어 꼬리표는 두지 않는다(원칙 4, 1차 LG 사용자 결정 2026-12-09 — 전에는 EN · KO 꼬리표를 보았다)
    check("hidden lines carry no language tag in either Tree", (await page.locator(".asg-tline[data-hidden] .asg-line-tag").count()) === 0 && (await page.locator(".asg-line[data-hidden] .asg-line-tag").filter({ hasText: /^(EN|KO|–)$/ }).count()) === 0);
    await page.locator('[data-testid="assign-hidden"]').click();
    const clickedOff = await readUntil(readHidden, isAllHidden);
    check("pressing it again hides them in both Trees", isAllHidden(clickedOff), JSON.stringify(clickedOff));

    // H 누르고 있기 - 단추가 차오르는 동안은 아직 숨김, 다 차면 보이고, 떼면 원래대로
    await page.locator('[data-testid="assign-asis-list"]').focus();
    await page.keyboard.down("h");
    await page.waitForTimeout(150);
    const early = await readHidden();
    check("a short press fills the button and shows nothing yet", early.filling === true && early.asis === 0 && early.tobe === 0, JSON.stringify(early));
    const held = await readUntil(readHidden, isAllShown);
    check("held until the button is full, both Trees show their hidden lines", isAllShown(held), JSON.stringify(held));
    await page.keyboard.up("h");
    const released = await readUntil(readHidden, (value) => isAllHidden(value) && value.filling === false);
    check("let go, the hidden lines are gone again and the button is off", isAllHidden(released) && released.filling === false, JSON.stringify(released));
  });

  // Preview 위아래 · 보기 차례 · 떠 있는 창(사용자 결정 2026-12-05 D21) - 읽기만 한다. 배치 기억은 끝에 지운다
  await runStep("assign: Preview splits As-is over To-be, O cycles the layout, the handle resizes, ⧉ floats it and ⇥ docks it back", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    await page.keyboard.press("j");
    const readStored = (key) => page.evaluate((name) => window.localStorage.getItem(name), key);
    const mode = () => page.locator('[data-testid="assign-preview"]').getAttribute("data-mode");
    try {
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      const [asisBox, tobeBox] = [await getBox(page, "assign-original-pane"), await getBox(page, "assign-preview-tobe")];
      check(
        "the Preview tab shows the As-is original above the To-be pane, each with a 30px head",
        (await mode()) === "split" && asisBox.y + asisBox.height <= tobeBox.y && (await page.locator('[data-testid="assign-preview-tobe"] :is([data-testid="assign-preview-tobe-original"], [data-testid="assign-preview-tobe-empty"], [data-testid="assign-preview-tobe-wait"])').isVisible()) && Math.round((await page.locator('[data-testid="assign-original-pane"] .asg-pvhead').boundingBox()).height) === 30,
        JSON.stringify({ asis: [asisBox.y, asisBox.height], tobe: [tobeBox.y, tobeBox.height] }),
      );
      await takeShot("assign-preview-split.png");

      await page.keyboard.press("Shift+O");
      check("Shift+O shows only the As-is original", (await mode()) === "asis" && !(await page.locator('[data-testid="assign-preview-tobe"]').isVisible()));
      await page.keyboard.press("Shift+O");
      check("Shift+O again shows only the To-be pane", (await mode()) === "tobe" && !(await page.locator('[data-testid="assign-original-pane"]').isVisible()));
      await page.keyboard.press("Shift+O");
      check("Shift+O again goes back to As-is over To-be", (await mode()) === "split");

      const handle = await getBox(page, "assign-preview-resize");
      const before = (await getBox(page, "assign-original-pane")).height;
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 80, { steps: 4 });
      await page.mouse.up();
      const after = (await getBox(page, "assign-original-pane")).height;
      check("dragging the handle down makes the As-is original taller and is remembered", after - before > 60 && Number(await readStored("sopa.assign.previewSplit")) > 0.5, `${before} -> ${after}`);
      await page.locator('[data-testid="assign-preview-resize"]').dblclick();
      check("a double-click on the handle goes back to half and half", (await readStored("sopa.assign.previewSplit")) === null && Math.abs((await getBox(page, "assign-original-pane")).height - before) <= 2);
      check("the side column waits for a 2240px window", await page.locator('[data-testid="assign-preview-side-toggle"]').isDisabled());

      await page.locator('[data-testid="assign-preview-float-toggle"]').click();
      const float = page.locator('[data-testid="assign-preview-float"]');
      await float.waitFor({ timeout: T });
      const floatBox = await float.boundingBox();
      check(
        "⧉ floats the Preview inside the window while the right column turns to Send and the Preview tab is marked",
        floatBox.x >= 0 && floatBox.y >= 0 && floatBox.x + floatBox.width <= VIEWPORT.width && floatBox.y + floatBox.height <= VIEWPORT.height &&
          (await page.locator('[data-testid="assign-tab-send"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("data-floating")) === "" &&
          (await page.locator('[data-testid="assign-preview"]').count()) === 1 && (await page.locator('[data-testid="assign-original"]').getAttribute("data-state")) === "ready",
        JSON.stringify(floatBox),
      );
      await takeShot("assign-preview-float.png");
      const bar = await getBox(page, "assign-preview-float-bar");
      await page.mouse.move(bar.x + 40, bar.y + bar.height / 2);
      await page.mouse.down();
      await page.mouse.move(bar.x - 60, bar.y + bar.height / 2 + 30, { steps: 4 });
      await page.mouse.up();
      const moved = await float.boundingBox();
      check("dragging the head bar moves the window and the place is remembered", Math.abs(moved.x - (floatBox.x - 100)) <= 2 && Math.abs(moved.y - (floatBox.y + 30)) <= 2 && (await readStored("sopa.assign.previewFloat"))?.startsWith(`${Math.round(moved.x)},`), JSON.stringify(moved));
      await page.keyboard.press("Escape");
      check("Esc does not close the floating window", await float.isVisible());

      await page.locator('[data-testid="assign-preview-float-dock"]').click();
      await float.waitFor({ state: "detached", timeout: T });
      check(
        "⇥ docks it back into the Preview tab and the drawing is kept",
        (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-original"]').getAttribute("data-state")) === "ready" && (await page.locator('[data-testid="assign-original-loading"]').count()) === 0,
      );
    } finally {
      await page.evaluate(() => ["sopa.assign.previewDock", "sopa.assign.previewSplit", "sopa.assign.previewFloat"].forEach((key) => window.localStorage.removeItem(key)));
    }
  });

  // Preview의 To-be 판(U7, UI-D22 · 제품 명세 §2.3 U-g) - 데모 매핑이 섹션으로 보낸 묶음을 고르면 아래 판에 그 To-be 원본을 그리고 보낸 섹션을 칠한다. 읽기만 한다
  await runStep("assign: Preview To-be draws the original and marks the sent section", {}, async ({ page, takeShot }) => {
    const seeded = await readMappings(page, enBundleId);
    const sent = seeded.groups.find((group) => group.targets.some((target) => target.kind === "node"));
    if (sent === undefined) throw new Error("the seeded English bundle has no group sent to a section");
    await page.goto(`${BASE}/bundles/${enBundleId}/assign?group=${sent.id}`);
    await wait(page, "assign-board");
    await page.locator(`[data-testid="assign-group-${sent.id}"][data-cursor]`).waitFor({ timeout: T });
    const original = page.locator('[data-testid="assign-preview-tobe-original"]');
    try {
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-preview-tobe-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      const sentNodeIds = sent.targets.filter((target) => target.kind === "node").map((target) => String(target.node_id));
      check(
        "the To-be pane draws the original of the sent section and names it on the head, under the As-is original",
        (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "split" && sentNodeIds.includes(await page.locator('[data-testid="assign-preview-tobe"]').getAttribute("data-node")) &&
          (await getText(page, "assign-preview-tobe-point")).trim() !== "" && (await getText(page, "assign-preview-tobe-doc")).trim() !== "",
        JSON.stringify({ sentNodeIds, node: await page.locator('[data-testid="assign-preview-tobe"]').getAttribute("data-node") }),
      );
      // 보낸 섹션은 원본에서 찾아 진하게 칠한다(자리는 서버 /tobe-places) - 못 찾았으면 머리에 흐린 알림이 선다.
      // 칠한 글이 보낸 마디의 제목이나 그 마디의 글(/tobe-nodes/{id}/lines)을 담는지 본다 - 끝 여덟 자로(앞은 자동 번호일 수 있다)
      const painted = squash(await page.locator('[data-testid="assign-preview-tobe-original"] .is-ov-picked').evaluateAll((els) => els.map((el) => el.textContent ?? "").join("|")));
      const nodes = new Map((await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe`))).documents.flatMap((document) => document.nodes.map((node) => [String(node.id), node])));
      const sentTexts = [];
      for (const nodeId of sentNodeIds) {
        sentTexts.push(nodes.get(nodeId)?.title ?? "");
        for (const line of (await json(await callApi(page, "GET", `/tobe-nodes/${nodeId}/lines`))).lines) sentTexts.push(line.text);
      }
      const isPainted = (text) => squash(text).length >= 8 && painted.includes(squash(text).slice(-8));
      check(
        "the sent section is found and painted in the To-be original with its own title or text, with no not-found note",
        Number(await original.getAttribute("data-picked")) >= 1 && (await original.getAttribute("data-missed")) === null && (await page.locator('[data-testid="assign-preview-tobe-note"]').count()) === 0 && sentTexts.some(isPainted),
        JSON.stringify({ picked: await original.getAttribute("data-picked"), painted: painted.slice(0, 160), sent: sentTexts.slice(0, 4) }),
      );
      await takeShot("assign-preview-tobe-original.png");

      await page.keyboard.press("Shift+O");
      await page.keyboard.press("Shift+O");
      check(
        "Shift+O to the To-be pane alone keeps the drawing and its paint",
        (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "tobe" && (await original.getAttribute("data-state")) === "ready" && Number(await original.getAttribute("data-picked")) >= 1 && (await page.locator('[data-testid="assign-preview-tobe-original-loading"]').count()) === 0,
      );
    } finally {
      await page.evaluate(() => ["sopa.assign.previewDock", "sopa.assign.previewSplit", "sopa.assign.previewFloat"].forEach((key) => window.localStorage.removeItem(key)));
    }
  });

  // 그림 · 표 줄 짚기(사용자 요청 2026-12-06) - As-is 표 머리 줄 · 그림 줄, To-be 펼친 글의 표 줄을 누르면 열린 Preview가 원본의 그 표 · 그림으로 굴러 가 번쩍이고,
  // Preview가 닫혀 있으면 줄 앞 표지(Show in Preview)가 열고 간다. 자리는 서버 값(/asis tables[].xml_path · 줄 xml_path, /tobe-nodes/{id}/lines place). 읽기만 한다
  await runStep("assign: pressing a figure or table row takes the Preview to that figure or table in the original", {}, async ({ page, takeShot }) => {
    /** 판의 굴려 간 자리(그림자 뿌리 안 [data-ov-lead]) - 태그 · 그림이 들었나 · 판 안에 보이나 */
    const readLead = (testId) =>
      page.evaluate((id) => {
        const ov = document.querySelector(`[data-testid="${id}"]`);
        const lead = ov?.querySelector(".ov-host")?.shadowRoot?.querySelector("[data-ov-lead]");
        const scroller = ov?.querySelector(".ov-scroll");
        if (!lead || !scroller) return null;
        const [box, view] = [lead.getBoundingClientRect(), scroller.getBoundingClientRect()];
        return { tag: lead.tagName, hasImage: lead.querySelector("img, svg, canvas") !== null, inView: box.height > 0 && box.bottom > view.top && box.top < view.bottom };
      }, testId);
    const waitLead = (testId, isWanted) => readUntil(() => readLead(testId), (lead) => lead !== null && lead.inView && isWanted(lead));

    const asis = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    const tableHit = asis.flatMap((document) => document.tables.filter((table) => table.read_as !== "heading" && table.xml_path).map((table) => ({ table, group: document.groups.find((group) => group.lines.some((line) => line.table_index === table.index)) }))).find((hit) => hit.group !== undefined);
    const figureHit = asis.flatMap((document) => document.groups.map((group) => ({ group, line: group.lines.find((line) => line.kind === "figure" && line.xml_path) }))).find((hit) => hit.line !== undefined);
    if (tableHit === undefined || figureHit === undefined) throw new Error("the seeded English bundle has no As-is table head or figure line with a place (backend scripts/demo_docs.py build_balance_sop)");
    try {
      // 표가 든 묶음을 고르고(내용 줄이 저절로 열린다) Preview를 연 뒤 표 머리 줄을 누른다
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?group=${tableHit.group.id}`);
      await wait(page, "assign-board");
      await page.locator(`[data-testid="assign-group-${tableHit.group.id}"][data-cursor]`).waitFor({ timeout: T });
      // ?group=은 고르기만 하고 내용 줄은 누를 때 열린다(lines-open) - 묶음 줄을 눌러 연다
      await clickGroup(page, tableHit.group.id);
      await page.locator(`[data-testid="assign-group-${tableHit.group.id}-lines"]`).waitFor({ timeout: T });
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      await page.locator(`[data-testid="assign-group-${tableHit.group.id}-lines"] [data-testid="assign-table-${tableHit.table.index}"][data-jump]`).click();
      const table = await waitLead("assign-original", (lead) => lead.tag === "TABLE");
      check("pressing the As-is table head row takes the As-is original to that table and it is in the pane", table?.tag === "TABLE" && table.inView === true, JSON.stringify(table));
      await takeShot("assign-jump-table.png");

      // 그림 줄 - 그 그림 문단으로
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?group=${figureHit.group.id}`);
      await wait(page, "assign-board");
      await page.locator(`[data-testid="assign-group-${figureHit.group.id}"][data-cursor]`).waitFor({ timeout: T });
      await clickGroup(page, figureHit.group.id);
      await page.locator(`[data-testid="assign-group-${figureHit.group.id}-lines"]`).waitFor({ timeout: T });
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      await page.locator(`[data-testid="assign-line-${figureHit.line.id}"][data-jump]`).click();
      const figure = await waitLead("assign-original", (lead) => lead.hasImage);
      check("pressing the As-is figure line takes the As-is original to the paragraph holding that figure", figure?.hasImage === true && figure.inView === true, JSON.stringify(figure));

      // Preview가 닫혀 있으면 줄을 눌러도 열지 않고, 앞 표지가 열고 간다
      await page.locator('[data-testid="assign-tab-send"]').click();
      await page.locator('[data-testid="assign-original-pane"]').waitFor({ state: "hidden", timeout: T });
      await page.locator(`[data-testid="assign-line-${figureHit.line.id}"]`).click();
      check("pressing the row with the Preview closed does not open it", (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "false");
      await page.locator(`[data-testid="assign-line-${figureHit.line.id}-jump"]`).click();
      await page.locator('[data-testid="assign-original-pane"]').waitFor({ state: "visible", timeout: T });
      const revealed = await waitLead("assign-original", (lead) => lead.hasImage);
      check("the Show in Preview mark opens the Preview tab and goes to the figure", (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && revealed?.inView === true, JSON.stringify(revealed));

      // To-be 펼친 글의 표 줄 - 아래 To-be 판이 그 표로
      const tobe = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe`))).documents;
      let tobeHit;
      for (const document of tobe) {
        for (const node of document.nodes.filter((one) => one.is_section)) {
          const line = (await json(await callApi(page, "GET", `/tobe-nodes/${node.id}/lines`))).lines.find((one) => one.place?.kind === "table" && !one.hidden);
          if (line !== undefined) {
            tobeHit = { document, node, line };
            break;
          }
        }
        if (tobeHit !== undefined) break;
      }
      if (tobeHit === undefined) throw new Error("the seeded English bundle has no To-be table line (backend scripts/synthetic_tobe.py build_tobe_sop)");
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?doc=${tobeHit.document.id}`);
      await wait(page, "assign-board");
      // 섹션을 고르면 글이 저절로 열린다 - 고른 묶음이 없어도 짚기가 그 문서를 연다(lib/preview-jump-model applyTobeJump)
      await page.locator(`[data-testid="assign-node-${tobeHit.node.id}"]`).click();
      await page.locator(`[data-testid="assign-tab-preview"]`).click();
      await page.locator(`[data-testid="assign-tobe-line-${tobeHit.line.id}"][data-jump]`).click();
      await page.locator('[data-testid="assign-preview-tobe-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      const tobeTable = await waitLead("assign-preview-tobe-original", (lead) => lead.tag === "TABLE");
      check("pressing a To-be table line takes the To-be original to that table and it is in the pane", tobeTable?.tag === "TABLE" && tobeTable.inView === true, JSON.stringify(tobeTable));
    } finally {
      await page.evaluate(() => ["sopa.assign.previewDock", "sopa.assign.previewSplit", "sopa.assign.previewFloat"].forEach((key) => window.localStorage.removeItem(key)));
    }
  });

  // 2240px부터 Preview는 다섯째 칸에 설 수 있다(D21) - 창을 줄이면 저절로 탭으로. 읽기만 한다
  await runStep("assign: at 2560px ▥ stands the Preview as a fifth column and it goes back to a tab under 2240px", {}, async ({ page, takeShot }) => {
    await page.setViewportSize({ width: 2560, height: 1300 });
    await openAssign(page, enBundleId);
    await page.keyboard.press("j");
    try {
      await page.locator('[data-testid="assign-preview-side-toggle"]').click();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      const [panel, side] = [await getBox(page, "assign-panel"), await getBox(page, "assign-preview-side")];
      check(
        "▥ puts the Preview beside the right column, at least 560px wide, and takes it out of the tabs",
        panel.x + panel.width <= side.x + 1 && side.width >= 560 && (await page.locator('[data-testid="assign-tab-preview"]').count()) === 0 && (await page.locator('[data-testid="assign-tab-send"]').getAttribute("aria-selected")) === "true",
        JSON.stringify({ panel: [panel.x, panel.width], side: [side.x, side.width] }),
      );
      await takeShot("assign-preview-side.png");
      await page.setViewportSize({ width: 2000, height: 1100 });
      await page.locator('[data-testid="assign-preview-side"]').waitFor({ state: "detached", timeout: T });
      check("under 2240px it goes back to a tab", (await page.locator('[data-testid="assign-tab-preview"]').count()) === 1);
      await page.setViewportSize({ width: 2560, height: 1300 });
      await page.locator('[data-testid="assign-preview-side"]').waitFor({ timeout: T });
      check("widening the window brings the side column back", (await page.locator('[data-testid="assign-tab-preview"]').count()) === 0);
    } finally {
      await page.evaluate(() => window.localStorage.removeItem("sopa.assign.previewDock"));
    }
  });

  // 오른쪽 칸의 배치는 이 브라우저에 남는다 - 끝에 지워 다음 단계가 기본 배치에서 시작하게 한다. 저장은 하지 않는다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the right column's border drags, ] folds it to an icon rail, a double-click opens Preview", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    await page.keyboard.press("j");
    const panelWidth = async () => (await getBox(page, "assign-panel")).width;
    const readStored = (key) => page.evaluate((name) => window.localStorage.getItem(name), key);
    const revision = (await readMappings(page, enBundleId)).revision;
    try {
      const before = await panelWidth();
      const split = await getBox(page, "assign-split");
      await page.mouse.move(split.x + split.width / 2, split.y + 200);
      await page.mouse.down();
      await page.mouse.move(split.x + split.width / 2 - 80, split.y + 200, { steps: 4 });
      // 저장된 폭이 없어도 끄는 동안 경계가 포인터를 따라온다(놓을 때에야 튀지 않는다)
      const [midWidth, midSplit] = [await panelWidth(), await getBox(page, "assign-split")];
      check("the border follows the pointer while it is dragged", Math.abs(midWidth - before - 80) <= 2 && Math.abs(midSplit.x - (split.x - 80)) <= 2, `${before} -> ${midWidth}, border x ${split.x} -> ${midSplit.x}`);
      await page.mouse.up();
      const dragged = await panelWidth();
      check("dragging the border 80px to the left widens the right column and is remembered", Math.abs(dragged - before - 80) <= 2 && Math.abs(Number(await readStored("sopa.assign.rightWidth")) - dragged) <= 1, `${before} -> ${dragged}`);
      await page.locator('[data-testid="assign-split"]').dblclick();
      check("a double-click on the border goes back to the default width", Math.abs((await panelWidth()) - before) <= 1 && (await readStored("sopa.assign.rightWidth")) === null, String(await panelWidth()));

      await page.keyboard.press("]");
      await wait(page, "assign-rail");
      check(
        "] folds the right column to a 44px rail with the tab and decision icons",
        Math.round(await panelWidth()) === 44 && (await page.locator('[data-testid^="assign-rail-"]').count()) === 8 && !(await page.locator('[data-testid="assign-actions"]').isVisible()) && (await readStored("sopa.assign.rightFolded")) === "1",
        String(await panelWidth()),
      );
      // Deleted는 늘 켜져 있다(Assign · Also는 보낼 곳이 있을 때만 켜진다)
      await page.locator('[data-testid="assign-rail-deleted"]').hover();
      const tip = page.locator('[role="tooltip"]');
      await tip.waitFor({ timeout: T });
      const [tipBox, iconBox] = [await tip.boundingBox(), await getBox(page, "assign-rail-deleted")];
      check("the rail's tooltip opens inward, to the left of the icon", tipBox.x + tipBox.width <= iconBox.x && (await tip.innerText()).includes("Deleted"), JSON.stringify(tipBox));
      await page.mouse.move(0, 0);

      // D30: 줄을 두 번 누르면 Preview 탭에서 그 문서만 크게 열린다(접어 둔 칸도 편다) - 보내지 않는다. As-is 줄이면 As-is만, To-be 마디면 To-be만(D21)
      await page.locator('[data-testid^="assign-group-"][data-cursor] .tree-tx').dblclick();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      check(
        "a double-click on an As-is row unfolds the column on the Preview tab with only the As-is original",
        (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-rail"]').count()) === 0 && (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "asis",
      );
      await page.keyboard.press("s");
      await page.locator('[data-testid^="assign-node-"] .tree-tx').filter({ hasText: /\S/ }).first().dblclick();
      await page.locator('[data-testid="assign-preview-tobe"]').waitFor({ state: "visible", timeout: T });
      check(
        "a double-click on a To-be section opens Preview with only the To-be pane and nothing is saved",
        (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "tobe" && !(await page.locator('[data-testid="assign-original-pane"]').isVisible()) && (await readMappings(page, enBundleId)).revision === revision,
      );
    } finally {
      await page.evaluate(() => {
        window.localStorage.removeItem("sopa.assign.rightWidth");
        window.localStorage.removeItem("sopa.assign.rightFolded");
      });
    }
  });

  await runStep("assign: send with Enter, undo, 1:n, a note in the list, several with D", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups, order, nodes }) => {
      await openAssign(page, bundleId);
      const total = (await readMappings(page, bundleId)).progress.groups;
      check("the strip counts every group as unassigned at first", (await count(page, "groups")) === total && (await count(page, "unassigned")) === total && (await count(page, "assigned")) === 0, `${await count(page, "groups")}/${total}`);
      check("nothing is picked yet", (await page.locator('[data-testid="assign-panel-empty"]').count()) === 1);
      check("groups (line nodes) are not tree rows - they sit in their section's text", (await page.locator(`[data-testid="assign-node-${nodes["ch1/1.1/A"]}"]`).count()) === 0 && (await page.locator(`[data-testid="assign-node-${nodes["ch1/1.1"]}"]`).count()) === 1);

      // 나무에서 고르고 Enter - 칩이 바뀌고 다음 미배정으로 간다(N9-AC1)
      await clickGroup(page, groups["7.1"].id);
      check("the panel names the picked group", (await getText(page, "assign-panel-head")).includes("7.1"), await getText(page, "assign-panel-head"));
      await wait(page, "assign-recommend-1");
      check("the panel shows suggestions for the picked group", (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) >= 1);
      await clickNode(page, nodes["ch1/1.1"]);
      check("the picked section is named with its document", (await getText(page, "assign-picked-node")).includes("WI-QA-0201 › Chapter 1 › 1.1"), await getText(page, "assign-picked-node"));
      check("a section picked for this group takes Enter from the first suggestion", (await page.locator('[data-testid="assign-recommend-enter"]').count()) === 0);
      await page.keyboard.press("Enter");
      await waitChip(page, groups["7.1"].id, "node");
      const sentText = await nodeChipText(page, groups["7.1"].id);
      await page.mouse.move(0, 0);
      check("the chip reads the section", sentText.includes("Chapter 1 › 1.1"), sentText);
      // 확정 표시로 잠깐 머문 뒤 넘어간다(사용자 요청 2026-12-06)
      await waitCursor(page, groups["7.2"].id);
      check("the cursor moved to the next unassigned group", (await cursorId(page)) === groups["7.2"].id, String(await cursorId(page)));
      check("the strip counts one assigned", (await count(page, "assigned")) === 1 && (await count(page, "unassigned")) === total - 1);
      check("the section counts the group sent to it", (await getText(page, `assign-node-${nodes["ch1/1.1"]}-count`)).trim() === "1");
      await takeShot("assign-sent.png");

      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.1"].id, "unassigned");
      check("Ctrl+Z puts it back to Unassigned", (await count(page, "assigned")) === 0 && (await readMappings(page, bundleId)).rows.length === 0);

      // 또 보내기(1:다, N9-AC5) - 단추로 보내면 그 자리에 머문다. 다른 묶음으로 옮겼다 오면 나무에서 고른 섹션이 풀려 있어 다시 고른다(사용자 요청 2026-12-07)
      await clickGroup(page, groups["7.1"].id);
      await clickNode(page, nodes["ch1/1.1"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.1"].id, "node");
      check("sending with the button stays on the group", (await cursorId(page)) === groups["7.1"].id);
      await clickNode(page, nodes["ch2/2.1"]);
      await page.keyboard.press("Control+Enter");
      // 보낸 곳 칩이 첫 칩이 아니면(D8) +n의 팝오버를 연 채 그 칩이 +1이 되기를 기다린다
      await (await toneChipOf(page, groups["7.1"].id)).and(page.locator(":not([data-pending])")).filter({ hasText: "+1" }).waitFor({ timeout: T });
      await chipOf(page, groups["7.1"].id).and(page.locator(":not([data-pending])")).waitFor({ timeout: T });
      const twoText = await nodeChipText(page, groups["7.1"].id);
      await page.mouse.move(0, 0);
      check("the chip shortens to the first section and +1", twoText.replace(/\s+/g, "").endsWith("1.1+1"), twoText);
      check("both targets are listed in the panel", (await page.locator('[data-testid^="assign-target-"][data-testid$="-label"]').count()) === 2);

      // 덧붙일 사유 - 저장하면 목록에 쌓여 다른 묶음의 칸에서 고를 수 있다(N9-AC6)
      const note = `SYNTHETIC smoke note ${Date.now()}`;
      await clickGroup(page, groups["7.2"].id);
      await openExtra(page);
      await page.locator('[data-testid="assign-extra-input"]').fill(note);
      await clickNode(page, nodes["ch3"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.2"].id, "node");
      await clickGroup(page, groups["7.2.1"].id);
      await openExtra(page);
      const firstPhrase = page.locator('[data-testid^="assign-extra-phrase-"]').first();
      await firstPhrase.waitFor({ timeout: T });
      check("the new note is first in the list for another group", (await firstPhrase.innerText()).includes(note), await firstPhrase.innerText());
      await clickGroup(page, groups["7.2"].id);
      check("the note sits on the saved target", (await page.locator('[data-testid^="assign-target-"][data-testid$="-extra"]').first().inputValue()) === note);

      // 여러 개 고르고 D - 한 번의 저장, 되돌리기도 한 번(N9-AC4)
      const from = order.indexOf(groups["7.3"].id);
      const five = order.slice(from, from + 5);
      await clickGroup(page, five[0]);
      for (let step = 0; step < 4; step += 1) await page.keyboard.press("Shift+J");
      check("Shift+J picked five groups", (await page.locator('[data-testid^="assign-group-"][data-selected]').count()) === 5 && (await getText(page, "assign-panel-count")).trim() === "Groups picked: 5", await getText(page, "assign-panel-count"));
      const before = (await readMappings(page, bundleId)).revision;
      await page.keyboard.press("Delete");
      for (const id of five) await waitChip(page, id, "deleted");
      check("five groups went in one save", (await readMappings(page, bundleId)).revision === before + 1, String((await readMappings(page, bundleId)).revision - before));
      await takeShot("assign-deleted.png");
      await page.keyboard.press("Control+z");
      for (const id of five) await waitChip(page, id, "unassigned");
      check("one Ctrl+Z brought all five back", (await readMappings(page, bundleId)).rows.every((row) => row.target_kind !== "deleted"));

      // To-be 묶음(줄 마디 A)도 섹션처럼 보낸다(G1 - 전에는 N9-AC7로 422): 섹션 1.1을 고르면 그 글 안에 접힌 묶음 줄이 서고, 묶음 줄을 골라 Assign, Ctrl+Z로 되돌린다
      const groupNode = nodes["ch1/1.1/A"];
      await clickGroup(page, groups["7.4"].id);
      await clickNode(page, nodes["ch1/1.1"]);
      await page.locator(`[data-testid="assign-node-${groupNode}"][data-group]`).waitFor({ timeout: T });
      check("the section row counts its groups", /\d/.test(await getText(page, `assign-node-${nodes["ch1/1.1"]}-groups`)), await getText(page, `assign-node-${nodes["ch1/1.1"]}-groups`));
      await page.locator(`[data-testid="assign-node-${groupNode}"] .tree-no`).click();
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.4"].id, "node");
      const sentRows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_kind === "group" && row.source_id === groups["7.4"].id);
      check("a group (line node) is sent like a section", sentRows.length === 1 && sentRows[0].target_node_id === groupNode, JSON.stringify(sentRows.map((row) => row.target_node_id)));
      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.4"].id, "unassigned");
    });
  });

  // 보낸 뒤 넘어가기(사용자 요청 2026-12-06) - Enter로 보내면 그 묶음 줄에 확정 표시(data-confirmed · ✓)가 잠깐 서고(판 data-advance="dwell", 약 0.4초) 그 뒤 다음 미배정으로 간다.
  // 머무는 동안 J는 넘어가기를 버리고 J가 가리킨 곳으로, 머무는 동안 다시 누른 Enter는 바로 넘어가기만 하고 새 묶음에 보내지 않는다(두 번 보내기 방지).
  // 7.2 · 7.3을 단추로 먼저 보내 두어 차례상 다음 묶음(J)과 다음 미배정(넘어가기)이 갈린다
  await runStep("assign: Enter marks the sent group, then moves on - J while it waits goes where J says, a second Enter only hurries the move", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      for (const key of ["7.2", "7.3"]) {
        await clickGroup(page, groups[key].id);
        await clickNode(page, nodes["ch3"]);
        await page.locator('[data-testid="assign-do-assign"]').click();
        await waitChip(page, groups[key].id, "node");
      }

      // Enter - 확정 표시가 서고 커서는 잠깐 7.1에 머문 뒤, 보낸 7.2를 건너 다음 미배정 7.2.1로
      await clickGroup(page, groups["7.1"].id);
      await clickNode(page, nodes["ch1/1.1"]);
      await page.keyboard.press("Enter");
      const marked = await readAdvanceMark(page, groups["7.1"].id);
      check("Enter marks the sent group with a check and stays on it for a moment", marked.confirmed && marked.check && marked.advance === "dwell" && marked.cursor, JSON.stringify(marked));
      await waitCursor(page, groups["7.2.1"].id);
      check("then it moves on to the next unassigned group and the mark goes", (await page.locator('[data-testid^="assign-group-"][data-confirmed]').count()) === 0, String(await cursorId(page)));

      // 머무는 동안 J - 넘어가기(7.4)가 아니라 J가 가리킨 7.3(보냄)으로 가고, 머묾이 지나도 그대로
      await clickNode(page, nodes["ch1/1.2"]);
      await page.keyboard.press("Enter");
      await page.keyboard.press("j");
      await page.waitForTimeout(ADVANCE_WAIT);
      check("J while it waits goes to the next group in order, not to the next unassigned", (await cursorId(page)) === groups["7.3"].id, String(await cursorId(page)));
      await waitChip(page, groups["7.2.1"].id, "node");

      // 머무는 동안 다시 Enter - 바로 다음 미배정(7.4.1)으로 가기만 하고, 그 묶음에는 보내지 않는다
      await clickGroup(page, groups["7.4"].id);
      await clickNode(page, nodes["ch2/2.1"]);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await waitCursor(page, groups["7.4.1"].id);
      await waitChip(page, groups["7.4"].id, "node");
      await page.waitForTimeout(ADVANCE_WAIT);
      const rows = (await readMappings(page, bundleId)).rows;
      check(
        "a second Enter while it waits only hurries the move - nothing is sent to the next group",
        (await cursorId(page)) === groups["7.4.1"].id && rows.filter((row) => row.source_id === groups["7.4"].id).length === 1 && !rows.some((row) => row.source_id === groups["7.4.1"].id),
        JSON.stringify({ cursor: await cursorId(page), rows: rows.map((row) => row.source_id) }),
      );
    });
  });

  await runStep("assign: a line of its own splits the group, a whole document is inherited, filters and search", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, asis, groups, nodes }) => {
      await openAssign(page, bundleId);
      const group = groups["7.2.1"];
      // 머리 글 줄(heading_line_id)은 묶음 행이 보이고 줄 목록에 없다(1차 T1)
      const lines = group.lines.filter((line) => line.is_content !== false && line.id !== group.heading_line_id);

      // 묶음을 보내고, 펼쳐 줄 하나만 다른 곳으로(N9-AC3)
      await clickGroup(page, group.id);
      await clickNode(page, nodes["ch1/1.2"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, group.id, "node");
      // 고른 묶음을 다시 누르면 저절로 연 줄이 접힌다(사용자 요청 2026-12-07) - 접히기를 기다려 →로 남겨 편다
      await clickGroup(page, group.id);
      await readUntil(() => page.locator(`[data-testid="assign-group-${group.id}-lines"]`).count(), (n) => n === 0);
      // 줄 펼치기는 → (Space는 바닥 시트의 글쇠가 됐다 - 사용자 결정 2026-12-05 D23)
      await page.keyboard.press("ArrowRight");
      await wait(page, `assign-group-${group.id}-lines`);
      const [sent] = lines;
      // 머리 글 줄은 한 번만 - 묶음 행이 보이고 줄 목록에 다시 서지 않는다. 그 줄의 나누기는 묶음 행 메뉴로 옮겨 간다(1차 T1)
      check("the heading line is not repeated under the group row", group.heading_line_id != null && (await page.locator(`[data-testid="assign-line-${group.heading_line_id}"]`).count()) === 0, String(group.heading_line_id));
      await page.locator(`[data-testid="assign-group-${group.id}-menu"]`).click();
      check("the group row menu splits the heading line", (await page.locator('[data-testid="assign-edit-group-split"]').count()) === 1);
      // 나누기 창은 열 때만 서버에 문장 경계를 묻고, 경계가 하나 이상이면 Split by sentence · n pieces를 보인다(C5)
      const cuts = (await json(await callApi(page, "GET", `/bundles/${bundleId}/asis/lines/${group.heading_line_id}/sentence-cuts`))).cuts;
      const cutsRead = page.waitForResponse((response) => response.url().includes(`/asis/lines/${group.heading_line_id}/sentence-cuts`), { timeout: T });
      await page.locator('[data-testid="assign-edit-group-split"]').click();
      await wait(page, "assign-split-dialog");
      await cutsRead;
      const bySentence = page.locator('[data-testid="assign-split-sentences"]');
      if (cuts.length > 0) await bySentence.waitFor({ timeout: T });
      check(
        "the split dialog offers Split by sentence only when the server found more than one sentence",
        cuts.length > 0 ? (await bySentence.textContent()).trim() === `Split by sentence · ${cuts.length + 1} pieces` : (await bySentence.count()) === 0,
        JSON.stringify(cuts),
      );
      await page.locator('[data-testid="assign-split-cancel"]').click();
      await page.locator('[data-testid="assign-split-dialog"]').waitFor({ state: "detached", timeout: T });
      check("the lines inherit the group's target", (await page.locator(`[data-testid="assign-line-${sent.id}-chip"]`).getAttribute("data-inherited")) === "group");
      // 줄을 고른 동안 같은 묶음의 다른 줄은 한 번 누르기로 옮겨 간다(사용자 요청 2026-12-08) - 7.2.1은 머리 글 줄 밖의 줄이 하나라(1차 T1) 줄이 둘인 7.1에서 본다
      const other = groups["7.1"];
      const pair = other.lines.filter((line) => line.is_content !== false && line.id !== other.heading_line_id);
      await clickGroup(page, other.id);
      await wait(page, `assign-group-${other.id}-lines`);
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("the first press on a line keeps its group picked", (await getText(page, "assign-panel-count")).trim() !== "Lines picked: 1");
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("the panel counts the picked line", (await getText(page, "assign-panel-count")).trim() === "Lines picked: 1", await getText(page, "assign-panel-count"));
      await page.locator(`[data-testid="assign-line-${pair[1].id}"]`).click();
      check("one press moves the line pick to another line of the same group", (await page.locator(`[data-testid="assign-line-${pair[1].id}"]`).getAttribute("data-selected")) === "" && (await page.locator(".asg-line[data-selected]").count()) === 1);
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("and one press moves it back", (await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).getAttribute("data-selected")) === "" && (await page.locator(".asg-line[data-selected]").count()) === 1);
      // 7.2.1로 돌아와 그 줄을 고른다(→로 연 줄은 남아 있다)
      await clickGroup(page, group.id);
      await wait(page, `assign-group-${group.id}-lines`);
      await page.locator(`[data-testid="assign-line-${sent.id}"]`).click();
      await page.locator(`[data-testid="assign-line-${sent.id}"]`).click();
      check("the panel counts the picked line of 7.2.1", (await getText(page, "assign-panel-count")).trim() === "Lines picked: 1", await getText(page, "assign-panel-count"));
      await clickNode(page, nodes["ch3"]);
      await page.keyboard.press("Enter");
      await waitChip(page, group.id, "split");
      const lineChip = page.locator(`[data-testid="assign-line-${sent.id}-chip"]`);
      check("the line carries its own chip", (await lineChip.innerText()).includes("Chapter 3") && (await lineChip.getAttribute("data-inherited")) === null, await lineChip.innerText());
      check("the strip counts one split group", (await count(page, "split")) === 1);
      check("sending a line stays in the group", (await cursorId(page)) === group.id);
      await takeShot("assign-split.png");

      // 거름 - Split만. 거름 보기(D15)라 위 묶음 7.2는 톤 다운으로 남고, 맞는 묶음은 그 하나다
      await page.locator('[data-testid="assign-filter-split"]').click();
      check(
        "the Split filter leaves that group only, under its parent group toned down",
        (await page.locator('[data-testid^="assign-group-"][data-state]:not([data-tone="ancestor"])').count()) === 1 &&
          (await page.locator(`[data-testid="assign-group-${group.id}"]`).count()) === 1 &&
          (await page.locator(`[data-testid="assign-group-${groups["7.2"].id}"][data-tone="ancestor"]`).count()) === 1,
      );
      await page.locator('[data-testid="assign-filter-all"]').click();

      // 그림 줄은 흐리게 보이기만 한다
      const withFigure = groups["7.3"];
      const figure = withFigure.lines.find((line) => line.kind === "figure");
      await page.locator(`[data-testid="assign-group-${withFigure.id}-toggle"]`).click();
      check("a figure line is shown dimmed and cannot be picked", figure !== undefined && (await page.locator(`[data-testid="assign-line-${figure.id}"][data-dim]`).count()) === 1);

      // 문서째 보내기 - 모든 묶음이 흐린 물려받은 칩, 그 가운데 하나만 따로 보내면 그 묶음만 진한 칩(N9-AC2)
      const second = asis[1];
      await clickNode(page, nodes["ch1"]);
      await page.locator(`[data-testid="assign-doc-${second.id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-document-${second.id}-assign"]`).click();
      const content = second.groups.filter((item) => item.n_content_lines > 0);
      for (const item of content) await waitChip(page, item.id, "node");
      // 물려받음은 보낸 곳 칩의 것이다 - 첫 칩이 아니면 팝오버에서(D8)
      const inherited = [];
      for (const item of content) inherited.push(await (await toneChipOf(page, item.id)).getAttribute("data-inherited"));
      await page.mouse.move(0, 0);
      check("every group of the document shows the inherited chip", inherited.every((value) => value === "document"), JSON.stringify(inherited));
      check("the document row shows its target and progress", (await getText(page, `assign-doc-${second.id}-chip`)).includes("Chapter 1") && (await getText(page, `assign-doc-${second.id}-progress`)).trim() === `${content.length} / ${content.length}`, await getText(page, `assign-doc-${second.id}-progress`));
      await clickGroup(page, content[1].id);
      check("the panel says the group follows the document", (await page.locator('[data-testid="assign-targets-inherited"]').count()) === 1);
      await clickNode(page, nodes["ch2/2.1"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await (await toneChipOf(page, content[1].id)).and(page.locator(":not([data-pending]):not([data-inherited])")).waitFor({ timeout: T });
      await chipOf(page, content[1].id).and(page.locator(":not([data-pending])")).waitFor({ timeout: T });
      const ownText = await nodeChipText(page, content[1].id);
      const othersFrom = await (await toneChipOf(page, content[0].id)).getAttribute("data-inherited");
      await page.mouse.move(0, 0);
      check("the group sent on its own has a chip of its own, the others still inherit", ownText.includes("Chapter 2 › 2.1") && othersFrom === "document", JSON.stringify({ ownText, othersFrom }));
      await takeShot("assign-inherited.png");

      // 찾기(/ - 두 Tree에 하나, D14) · 섹션 글 펼치기
      await clickGroup(page, group.id);
      await page.keyboard.press("/");
      check("the slash key puts the cursor in the find bar", await page.locator('[data-testid="assign-tree-search"]').evaluate((el) => el === document.activeElement));
      await page.keyboard.type("Cleanup");
      await page.locator(`[data-testid="assign-node-${nodes["ch1/1.1"]}"]`).waitFor({ state: "detached", timeout: T });
      check("the search keeps the matching section", (await page.locator(`[data-testid="assign-node-${nodes["ch3"]}"]`).count()) === 1);
      await page.locator('[data-testid="assign-tree-search"]').fill("");
      await page.locator(`[data-testid="assign-node-${nodes["ch1/1.1"]}-toggle"]`).click();
      await wait(page, `assign-node-${nodes["ch1/1.1"]}-lines`);
      check("a section opens to its text", (await getText(page, `assign-node-${nodes["ch1/1.1"]}-lines`)).trim().length > 0);

      // 다시 열어도 그대로다 - 화면은 서버가 푼 값을 그린다
      await page.reload();
      await wait(page, "assign-board");
      await waitChip(page, group.id, "split");
      const fromAfter = await (await toneChipOf(page, content[0].id)).getAttribute("data-inherited");
      await page.mouse.move(0, 0);
      check("the states are there after a reload", fromAfter === "document" && (await count(page, "split")) === 1);
    });
  });

  // 추천 카드를 누르면(사용자 요청 2026-12-06) 가리킬 뿐 아니라 To-be Tree가 그 섹션을 보이게 한다 - 내용 줄이 펼쳐지고 가리킴 칠이 서며, 고른 섹션은 그대로 비어 있다
  await runStep("assign: pointing a suggestion card opens that section's lines in the To-be Tree", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups }) => {
        await openAssign(page, bundleId);
        await clickGroup(page, groups["7.1"].id);
        const card = page.locator('[data-testid="assign-recommend-1"][data-node]');
        await card.waitFor({ timeout: T });
        const nodeId = await card.getAttribute("data-node");
        check("no section lines are open before pointing", (await page.locator(`[data-testid="assign-node-${nodeId}-lines"]`).count()) === 0);
        await card.click();
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-node-${nodeId}-lines"]`).waitFor({ timeout: T });
        check("the pointed section shows its lines and the pointed paint", (await page.locator(`[data-testid="assign-node-${nodeId}"][data-pointed]`).count()) === 1);
        // 굴림은 머리를 판 가운데 조금 위에 두어 펼친 내용이 보이게(사용자 요청 2026-12-06 - 판 끝에 겨우 걸리면 아코디언이 보이지 않았다). 아코디언 · 내용 받기가 끝날 때까지 기다린다
        const readPlace = (id) => {
          const pane = document.querySelector('[data-testid="assign-tobe-list"]')?.getBoundingClientRect();
          const head = document.querySelector(`[data-testid="assign-node-${id}"]`)?.getBoundingClientRect();
          const last = [...document.querySelectorAll(`[data-testid="assign-node-${id}-lines"] .asg-tline`)].at(-1)?.getBoundingClientRect();
          if (pane === undefined || head === undefined || last === undefined) return null;
          return { headInUpperHalf: head.top >= pane.top && head.bottom <= pane.top + pane.height / 2, lastInside: last.top >= pane.top && last.bottom <= pane.bottom };
        };
        let place = await page.evaluate(readPlace, nodeId);
        for (const until = Date.now() + T; !(place?.headInUpperHalf && place?.lastInside) && Date.now() < until; place = await page.evaluate(readPlace, nodeId)) await page.waitForTimeout(100);
        check("the pointed section's head sits in the upper half of the To-be pane and its last opened line is inside it", place?.headInUpperHalf === true && place?.lastInside === true, JSON.stringify(place));
        check("pointing does not pick a section or save", (await page.locator('[data-testid="assign-picked-node"][data-empty]').count()) === 1 && (await readMappings(page, bundleId)).rows.length === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  await runStep("assign: suggestions send with 1, and the group before lifts its section", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const first = (nodeId) => page.locator(`[data-testid="assign-recommend-1"][data-node="${nodeId}"]`);

        // 글이 거의 같은 섹션이 1순위, 근거는 Text, 첫째에 Enter 표시(N8-AC1)
        await clickGroup(page, groups["7.1"].id);
        await first(nodes["ch1/1.1"]).waitFor({ timeout: T });
        check("the section with the same text is first, with the Text tag", (await page.locator('[data-testid="assign-recommend-1-text"]').count()) === 1 && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) <= 3);
        check("Enter goes to the first suggestion", (await page.locator('[data-testid="assign-recommend-enter"]').count()) === 1);
        await takeShot("assign-recommend.png");

        // 1을 한 번 누르면 가리키기만 하고, 같은 1을 한 번 더 누르면 보낸다(사용자 결정 2026-12-05 D20) - 칩이 바뀌고 다음 미배정으로, 행은 recommended로 남는다
        await page.keyboard.press("1");
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        check("the first 1 only points at the first suggestion", (await cursorId(page)) === groups["7.1"].id && (await readMappings(page, bundleId)).rows.length === 0, String(await cursorId(page)));
        // 가리킨 추천은 Enter가 갈 곳 - 그 선이 흐르는 Enter 선(next)이다(사용자 요청 2026-12-06, 전에는 가리킨 추천 실선 pt)
        await page.locator(`[data-testid="assign-links"] path[data-kind="next"][data-to="n${nodes["ch1/1.1"]}"]`).first().waitFor({ state: "attached", timeout: T });
        check("the pointed suggestion carries the Enter line", (await page.locator('[data-testid="assign-links"] path[data-kind="next"]').count()) === 1);
        await page.keyboard.press("1");
        await waitChip(page, groups["7.1"].id, "node");
        const firstText = await nodeChipText(page, groups["7.1"].id);
        await page.mouse.move(0, 0);
        check("1 sends to the first suggestion", firstText.includes("Chapter 1 › 1.1"), firstText);
        await waitCursor(page, groups["7.2"].id);
        check("the cursor moved to the next unassigned group", (await cursorId(page)) === groups["7.2"].id, String(await cursorId(page)));
        check("the saved row says it came from a suggestion", (await readMappings(page, bundleId)).rows.map((row) => row.origin).join() === "recommended");

        // 앞 묶음이 간 곳이 애매한 다음 묶음의 1순위로 오른다(N8-AC2) - 7.4를 나무에서 2.1로 보낸 뒤 7.5
        await clickGroup(page, groups["7.4"].id);
        await clickNode(page, nodes["ch2/2.1"]);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.4"].id, "node");
        check("a section picked in the tree is sent as human", (await readMappings(page, bundleId)).rows.some((row) => row.source_id === groups["7.4"].id && row.origin === "human" && row.target_node_id === nodes["ch2/2.1"]));
        await waitCursor(page, groups["7.5"].id);
        check("Enter after the send moved on to 7.5", (await cursorId(page)) === groups["7.5"].id, String(await cursorId(page)));
        await first(nodes["ch2/2.1"]).waitFor({ timeout: T });
        check("the next group's first suggestion is where the group before went, tagged Prev", (await page.locator('[data-testid="assign-recommend-1-prev"]').count()) === 1);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 선 띠 · To-be 흐림(D11 · D13, 사용자 결정 2026-12-05) - 저울 점검 As-is(추천 1순위가 정해져 있다)를 제 묶음에 올려 쓰고 지운다.
  // 보내기는 나무에서 고른 섹션 + Enter로 한다(추천 숫자 글쇠의 동작은 D20에서 바뀐다 - 이 단계는 그와 상관없이 선 · 흐림만 본다)
  await runStep("assign: link lines join the cursor group to its sections, the To-be Tree dims and follows", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const nodeRow = (nodeId) => page.locator(`[data-testid="assign-node-${nodeId}"]`);
        const lines = (kind) => page.locator(`[data-testid="assign-links"] path[data-kind="${kind}"]`);
        const waitLine = (kind) => lines(kind).first().waitFor({ state: "attached", timeout: T });
        const [step, chapter] = [nodes["ch1/1.1"], nodes["ch1"]];
        check("the synthetic WI has Chapter 1 and 1.1", step !== undefined && chapter !== undefined, Object.keys(nodes).join(","));

        // 안 보낸 묶음 - 추천으로 옅은 점선, 추천만 밝고 나머지 마디는 흐림, 추천 마디에 차례
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        // 첫 추천에는 Enter 선(next)이 선다(사용자 요청 2026-12-06) - 추천 선 + Enter 선이 추천 수다
        await waitLine("next");
        check("an unsent group draws guide lines to its suggestions and no saved line", (await lines("to").count()) === 0 && (await lines("sug").count()) + (await lines("next").count()) >= 1);
        check(
          "the first suggestion is bright with its rank, sections unrelated to the cursor group are dimmed",
          (await nodeRow(step).getAttribute("data-off")) === null && (await getText(page, `assign-node-${step}-suggest`)).trim() === "1" && (await nodeRow(chapter).getAttribute("data-off")) === "",
        );

        // 보낸 묶음 - 실선, 보낸 마디에 하늘색 막대와 ← 7.1, 그 윗마디도 밝다
        await clickNode(page, step);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        await clickGroup(page, groups["7.1"].id);
        await waitLine("to");
        check("a sent group draws one solid line to its section", (await lines("to").count()) === 1);
        check("the sent section has the bar and the cursor group's number", (await nodeRow(step).getAttribute("data-follow")) === "" && (await getText(page, `assign-node-${step}-follow`)).includes("7.1"));
        check("the parent of the sent section is bright again", (await nodeRow(chapter).getAttribute("data-off")) === null);

        // 다른 묶음에 마우스를 올리면 0.12초 뒤 그 묶음이 간 곳으로 회색 점선 - 커서는 안 보낸 7.2, 마우스는 보낸 7.1
        await clickGroup(page, groups["7.2"].id);
        await page.locator(`[data-testid="assign-group-${groups["7.1"].id}"] .tree-tx`).hover();
        await waitLine("hov");
        check("hovering a sent group draws a grey dashed line to where it went", (await lines("hov").count()) === 1);
        await page.mouse.move(0, 0);
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-links"] path[data-kind="hov"]').length === 0, null, { timeout: T });

        // 화면 밖 - 낮은 창에서 To-be Tree를 끝까지 굴리면 1.1로 가는 선 대신 ↑ n, 누르면 그쪽 끝이 판 가운데로 와 선이 다시 그어진다
        await clickGroup(page, groups["7.1"].id);
        await page.setViewportSize({ width: VIEWPORT.width, height: 520 });
        const tobeList = page.locator('[data-testid="assign-tobe-list"]');
        const scrollTobeToEnd = () => tobeList.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        try {
          await scrollTobeToEnd();
          await wait(page, "assign-links-up");
          check("an end scrolled away shows as ↑ n on the band instead of a line", Number(await page.locator('[data-testid="assign-links-up"]').getAttribute("data-count")) >= 1 && (await lines("to").count()) === 0);
          // ↑는 선이 나가는 As-is 줄(커서 묶음 7.1) 바로 위에 뜬다 - 그 줄이 띠 위 끝에 가까우면 띠 안쪽 끝에 붙는다(사용자 요청 2026-12-06, placeLinkChips)
          const [chipBox, groupBox, asisBox] = [await getBox(page, "assign-links-up"), await page.locator(`[data-testid="assign-group-${groups["7.1"].id}"]`).boundingBox(), await page.locator('[data-testid="assign-asis-list"]').boundingBox()];
          const groupMid = groupBox === null ? Number.NaN : groupBox.y + groupBox.height / 2;
          const chipBottom = chipBox === null ? Number.NaN : chipBox.y + chipBox.height;
          check(
            "↑ n sits just above the cursor group row, inside the band",
            chipBox !== null && asisBox !== null && chipBox.y >= asisBox.y && ((chipBottom <= groupMid && groupMid - chipBottom <= 30) || chipBox.y <= asisBox.y + 10),
            JSON.stringify({ chipBox, groupMid, asisBox }),
          );
          // ↑는 그쪽의 보낸 곳(1.1)을 먼저 굴려 온다 - 다시 그어진 선이 보낸 곳의 실선인지 본다
          await page.locator('[data-testid="assign-links-up"]').click();
          await waitLine("to");
          check("↑ rolls the sent section back and its solid line is drawn again", (await lines("to").count()) === 1);
          await takeShot("assign-link-lines.png");

          // 커서를 옮기면 To-be Tree가 보낸 곳으로 굴러간다(K로 7.1에 돌아온다)
          await scrollTobeToEnd();
          await page.keyboard.press("j");
          await page.keyboard.press("k");
          await waitLine("to");
          const [row, list] = [await nodeRow(step).boundingBox(), await tobeList.boundingBox()];
          check("moving the cursor rolls the To-be Tree to the sent section", row !== null && list !== null && row.y >= list.y && row.y + row.height <= list.y + list.height, JSON.stringify({ row, list }));
        } finally {
          await page.setViewportSize(VIEWPORT);
        }
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // Batch 탭(사용자 결정 2026-12-06) - 저울 점검 As-is의 7.3은 글이 WI 2.1 하나와 글자까지 같다(backend test_exact_match의 데모 대조와 같은 자료).
  // B로 탭을 열면 후보로 서고, 보내기 한 번이 사람 저장 하나(revision +1)라 칩이 바뀌고 결과 한 줄이 뜨며, Ctrl+Z 한 번이 되돌린다
  await runStep("assign: the Batch tab lists the group whose text equals one section, sends it in one save, and Ctrl+Z takes it back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const [groupId, nodeId] = [groups["7.3"]?.id, nodes["ch2/2.1"]];
        check("the balance check As-is has 7.3 and the WI has 2.1", groupId !== undefined && nodeId !== undefined, Object.keys(groups).join(","));
        await clickGroup(page, groups["7.1"].id);
        await page.keyboard.press("b");
        await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').waitFor({ timeout: T });
        const item = page.locator(`[data-testid="assign-batch-item-${groupId}"]`);
        await item.waitFor({ timeout: T });
        check("B opens the Batch tab with 7.3 as the only candidate", (await page.locator('[data-testid^="assign-batch-item-"]').count()) === 1);
        check("the candidate goes to 2.1", (await getText(page, `assign-batch-to-${groupId}`)).includes("2.1"), await getText(page, `assign-batch-to-${groupId}`));
        check("the summary counts one candidate", (await getText(page, "assign-batch-candidates")).includes("1"), await getText(page, "assign-batch-candidates"));

        // 줄을 누르면 그 묶음으로 커서가 가고 탭은 그대로다. To-be Tree는 그 후보가 갈 섹션을 펼쳐 글을 열고 굴러 간다 - 고르지는 않는다(사용자 요청 2026-12-06)
        await page.locator(`[data-testid="assign-batch-go-${groupId}"]`).click();
        await waitCursor(page, groupId);
        check("clicking the row moves the cursor to 7.3 and keeps the Batch tab", (await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').count()) === 1);
        await page.locator(`[data-testid="assign-group-${groupId}-lines"]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-node-${nodeId}-lines"]`).waitFor({ timeout: T });
        const nodeInView = await page.locator(`[data-testid="assign-node-${nodeId}"]`).evaluate((row) => {
          const list = row.closest('[data-testid="assign-tobe-list"]').getBoundingClientRect();
          const box = row.getBoundingClientRect();
          return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
        });
        check("the row opens 7.3's lines, and the To-be Tree opens 2.1's text and scrolls it into view", nodeInView);
        check("the Batch row does not pick the section - Selected section stays empty", (await page.locator(`[data-testid="assign-node-${nodeId}"][data-picked]`).count()) === 0 && (await page.locator('[data-testid="assign-picked-node"][data-empty]').count()) === 1);

        const before = (await readMappings(page, bundleId)).revision;
        await page.locator('[data-testid="assign-batch-send"]').click();
        await waitChip(page, groupId, "node");
        await wait(page, "assign-batch-result");
        const after = await readMappings(page, bundleId);
        const sent = after.rows.filter((row) => row.source_id === groupId);
        check("one save sent 7.3 to 2.1 as human", after.revision === before + 1 && sent.length === 1 && sent[0].target_node_id === nodeId && sent[0].origin === "human", JSON.stringify(sent));
        check("the change summary stays empty for the same text", sent[0]?.change_summary === "", JSON.stringify(sent[0]));
        check("the result line reads Sent 1 · skipped 0", (await getText(page, "assign-batch-result")).includes("Sent 1 · skipped 0"), await getText(page, "assign-batch-result"));
        await wait(page, "assign-batch-empty");
        check("the sent group left the list", (await item.count()) === 0);
        await takeShot("assign-batch.png");

        await page.keyboard.press("Control+z");
        await waitChip(page, groupId, "unassigned");
        check("one Ctrl+Z takes the batch back", (await readMappings(page, bundleId)).rows.every((row) => row.source_id !== groupId));
        await item.waitFor({ timeout: T });
        check("the group is a candidate again", (await item.count()) === 1);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // Batch 탭 사유 갈래(사용자 결정 2026-12-06) - 같은 사유를 가진 묶음 둘과 다른 사유 하나를 저장해 두고, 갈래를 바꿔 고유값(행 수 · 묶음 수)과 정렬 · 거름을 본 뒤
  // 한 값을 고치면 확인 한 줄(Rows to change: 2)과 함께 같은 글의 행 둘이 한 저장(revision +1)으로 바뀌고, Ctrl+Z 한 번이 되돌린다
  await runStep("assign: the Batch justification view replaces every row with the same text, and Ctrl+Z takes it back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const [merged, split, next] = ["SYNTHETIC reason: merged.", "SYNTHETIC reason: split.", "SYNTHETIC reason: regrouped."];
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          devUser: "qa.member",
          data: {
            revision: (await readMappings(page, bundleId)).revision,
            ops: [
              { op: "set", sources: [{ kind: "group", id: groups["7.1"].id }], targets: [{ kind: "node", node_id: nodes["ch1/1.1"] }], justification_extra: merged },
              { op: "set", sources: [{ kind: "group", id: groups["7.2"].id }], targets: [{ kind: "node", node_id: nodes["ch1/1.2"] }], justification_extra: merged },
              { op: "set", sources: [{ kind: "group", id: groups["7.3"].id }], targets: [{ kind: "node", node_id: nodes["ch3"] }], justification_extra: split },
            ],
          },
        });
        check("three groups are sent with two justifications", saved.status() === 200, String(saved.status()));
        await openAssign(page, bundleId);
        await clickGroup(page, groups["7.1"].id);
        await page.keyboard.press("b");
        await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').waitFor({ timeout: T });
        await page.locator('[data-testid="assign-batch-mode-justification"]').click();
        await wait(page, "assign-batch-just-list");
        const items = page.locator('[data-testid^="assign-batch-just-item-"]');
        const mergedItem = items.filter({ hasText: merged });
        check("the view lists each justification once with its rows and groups", (await items.count()) === 2 && (await mergedItem.locator('[data-testid^="assign-batch-just-n-"]').innerText()).trim() === "Rows 2 · groups 2", await mergedItem.innerText());

        await page.locator('[data-testid="assign-batch-just-sort"]').click();
        check("the sort button turns the list descending", (await page.locator('[data-testid="assign-batch-just-sort"]').getAttribute("data-order")) === "desc" && (await items.first().innerText()).includes(split), await items.first().innerText());
        await page.locator('[data-testid="assign-batch-just-filter"]').fill("merged");
        check("the filter keeps the matching text only", (await items.count()) === 1 && (await getText(page, "assign-batch-just-count")).trim() === "1/2", await getText(page, "assign-batch-just-count"));
        await page.locator('[data-testid="assign-batch-just-filter"]').fill("");
        await page.locator('[data-testid="assign-batch-just-sort"]').click();

        const before = (await readMappings(page, bundleId)).revision;
        await mergedItem.locator('[data-testid^="assign-batch-just-edit-"]').click();
        await page.locator('[data-testid="assign-batch-just-input"]').fill(next);
        check("editing says how many rows change before replacing", (await getText(page, "assign-batch-just-plan")).trim() === "Rows to change: 2", await getText(page, "assign-batch-just-plan"));
        await takeShot("assign-batch-justification.png");
        await page.locator('[data-testid="assign-batch-just-confirm"]').click();
        await wait(page, "assign-batch-just-result");
        await items.filter({ hasText: next }).waitFor({ timeout: T });
        const after = await readMappings(page, bundleId);
        const textOf = (groupId) => after.rows.find((row) => row.source_id === groupId)?.justification_extra;
        check(
          "one save replaced both rows with that text and left the other",
          after.revision === before + 1 && textOf(groups["7.1"].id) === next && textOf(groups["7.2"].id) === next && textOf(groups["7.3"].id) === split,
          JSON.stringify(after.rows.map((row) => [row.source_id, row.justification_extra])),
        );
        check("the result line counts the changed rows", (await getText(page, "assign-batch-just-result")).trim() === "Rows changed: 2", await getText(page, "assign-batch-just-result"));

        await page.keyboard.press("Control+z");
        await items.filter({ hasText: merged }).waitFor({ timeout: T });
        const undone = await readMappings(page, bundleId);
        check("one Ctrl+Z brings the old text back on both rows", [groups["7.1"].id, groups["7.2"].id].every((groupId) => undone.rows.find((row) => row.source_id === groupId)?.justification_extra === merged));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 선 톤(P2 · P5, 사용자 요청 2026-12-05) - 저장된 선은 멈춘 실선(data-tone strong, data-flow 없음 - 사용자 요청 2026-12-06), 추천 선은 한 단계 낮은 톤(low)이고
  // 흐르는 것은 Enter 선(next)뿐, 하위 항목(Chapter 1 아래 1.1)에 닿는 선은 data-depth sub, Chapter에 닿는 선은 top. 보내기는 나무에서 고른 섹션 + Enter(U3 단계와 같은 길).
  // 색(사용자 요청 2026-12-06) - Enter 선만 테마색(--accent), 저장 · 추천 선은 회색(하위 항목 끝은 채도 낮은 차가운 회색), 추천 점선은 성긴 둥근 점
  await runStep("assign: link line tones - the saved line is solid, guide lines sit a tone lower, a line to a sub-section has its own tone", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const lines = (kind) => page.locator(`[data-testid="assign-links"] path[data-kind="${kind}"]`);
        const waitLine = (kind) => lines(kind).first().waitFor({ state: "attached", timeout: T });
        const [step, chapter] = [nodes["ch1/1.1"], nodes["ch1"]];
        // 색을 RGB로 - 캔버스 한 점에 칠해 읽는다(oklch · color-mix 계산값을 한 꼴로). spread = 가장 큰 채널 - 가장 작은 채널(회색이면 작다)
        const readColor = (locator, prop) => locator.evaluate((el, name) => {
          const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          ctx.fillStyle = getComputedStyle(el)[name];
          ctx.fillRect(0, 0, 1, 1);
          const rgb = [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          return { rgb, spread: Math.max(...rgb) - Math.min(...rgb) };
        }, prop);
        const accent = await page.locator('[data-testid="assign-links"]').evaluate((gutter) => {
          const probe = document.createElement("span");
          probe.style.color = "var(--accent)";
          gutter.append(probe);
          const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          ctx.fillStyle = getComputedStyle(probe).color;
          probe.remove();
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        });

        // 안 보낸 묶음 - 추천 선과 Enter 선, 추천 선은 모두 낮은 톤이고 흐르는 것은 Enter 선뿐이다
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        // 첫 추천에는 Enter 선이 서니(추천이 하나뿐이면 추천 선은 없다) Enter 선을 기다리고, 추천 선 + Enter 선의 수가 예전 추천 선의 수다
        await waitLine("next");
        const sugTones = await lines("sug").evaluateAll((paths) => paths.map((path) => path.getAttribute("data-tone")));
        const nextCount = await lines("next").count();
        check(
          "suggestion lines sit a tone lower and only the Enter line flows",
          sugTones.length + nextCount >= 1 && nextCount === 1 && sugTones.every((tone) => tone === "low") && (await page.locator('[data-testid="assign-links"] path[data-flow]:not([data-kind="next"])').count()) === 0,
          `${sugTones.join()} next=${nextCount}`,
        );
        const nextColor = await readColor(lines("next").first(), "stroke");
        check("the Enter line is drawn in the theme colour", nextColor.rgb.every((value, at) => Math.abs(value - accent[at]) <= 3), JSON.stringify({ nextColor, accent }));
        // 추천이 하나뿐이면 추천 선이 없다(그 자리는 Enter 선) - 있으면 회색 · 둥근 끝 · 점 사이 6px 이상
        const sugLook = (await lines("sug").count()) === 0 ? null : { ...(await readColor(lines("sug").first(), "stroke")), cap: await lines("sug").first().evaluate((path) => getComputedStyle(path).strokeLinecap), dash: await lines("sug").first().evaluate((path) => getComputedStyle(path).strokeDasharray) };
        const sugGap = sugLook === null ? 0 : Number.parseFloat(sugLook.dash.split(/[ ,]+/)[1] ?? "0");
        check("suggestion lines are grey round dots, spaced apart", sugLook === null || (sugLook.spread <= 40 && sugLook.cap === "round" && sugGap >= 6), JSON.stringify(sugLook));

        // 보낸 묶음 - 저장된 선은 strong에 멈춘 실선, 끝이 1.1(하위 항목)이라 sub
        await clickNode(page, step);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        await clickGroup(page, groups["7.1"].id);
        await waitLine("to");
        // 선은 다시 그려지며 path가 바뀐다 - 떨어진 path의 계산 스타일은 빈 글이라, 연결된 path를 한 틱 안에서 읽는다
        const sent = await page.waitForFunction(() => {
          const path = document.querySelector('[data-testid="assign-links"] path[data-kind="to"]');
          if (!path || !path.isConnected) return null;
          const animation = getComputedStyle(path).animationName;
          return animation === "" ? null : { tone: path.getAttribute("data-tone"), flow: path.hasAttribute("data-flow"), depth: path.getAttribute("data-depth"), animation };
        }, null, { timeout: T }).then((handle) => handle.jsonValue());
        check("the saved line is strong, solid and still", sent.tone === "strong" && !sent.flow && sent.animation === "none", JSON.stringify(sent));
        check("a line to a sub-section (1.1 under Chapter 1) has the sub tone", sent.depth === "sub", JSON.stringify(sent));
        const subColor = await readColor(lines("to").first(), "stroke");
        check("the saved line to a sub-section is a low-saturation grey, not the theme colour", subColor.spread <= 40 && subColor.spread * 2 < Math.max(...accent) - Math.min(...accent), JSON.stringify({ subColor, accent }));

        // Chapter로 보낸 묶음 - 맨 위 마디라 top
        await clickGroup(page, groups["7.2"].id);
        await clickNode(page, chapter);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.2"].id, "node");
        await clickGroup(page, groups["7.2"].id);
        await waitLine("to");
        check("a line to a Chapter keeps the top tone", (await lines("to").first().getAttribute("data-depth")) === "top");
        const topColor = await readColor(lines("to").first(), "stroke");
        check("the saved line to a Chapter is a neutral grey", topColor.spread <= 12, JSON.stringify(topColor));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // Enter 선(사용자 요청 2026-12-06) - Enter를 누르면 보낼 곳(pickEnterTarget - 가리킨 추천 · 나무에서 고른 섹션 · 첫 추천)에 흐르는 점선 하나(path data-kind next · data-flow).
  // 나무에서 추천이 아닌 섹션을 골라도 선이 그리로 옮겨 가고, Enter는 그 선이 가리킨 곳으로 보낸다. 보낸 뒤 그 묶음으로 돌아오면 그 곳은 저장 선만
  await runStep("assign: the Enter line flows to where Enter sends - the first suggestion, then a section picked in the tree", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const nextLines = page.locator('[data-testid="assign-links"] path[data-kind="next"]');
        const nextTo = (nodeId) => page.locator(`[data-testid="assign-links"] path[data-kind="next"][data-to="n${nodeId}"]`);
        const [first, picked] = [nodes["ch1/1.1"], nodes["ch2/2.1"]];

        // 안 보낸 묶음 - 아무것도 가리키지 않아도 Enter가 갈 첫 추천에 흐르는 선
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${first}"]`).waitFor({ timeout: T });
        await nextTo(first).first().waitFor({ state: "attached", timeout: T });
        const line = await nextTo(first).first().evaluate((path) => ({ flow: path.hasAttribute("data-flow"), animation: getComputedStyle(path).animationName }));
        check("the Enter line flows to the first suggestion", (await nextLines.count()) === 1 && line.flow && line.animation !== "none", JSON.stringify(line));

        // 나무에서 고른 섹션 - Enter 선이 그리로 옮겨 가고 Enter가 그 곳으로 보낸다
        await clickNode(page, picked);
        await nextTo(picked).first().waitFor({ state: "attached", timeout: T });
        check("a section picked in the tree takes the Enter line", (await nextLines.count()) === 1);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        check("Enter sends where the Enter line pointed", (await readMappings(page, bundleId)).rows.some((row) => row.source_id === groups["7.1"].id && row.target_node_id === picked));

        // 보낸 묶음으로 돌아오면 그 곳은 저장 선(실선) 하나 - Enter 선을 따로 긋지 않는다
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-links"] path[data-kind="to"][data-to="n${picked}"]`).first().waitFor({ state: "attached", timeout: T });
        check("a sent section keeps only its saved line", (await nextTo(picked).count()) === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 보낸 묶음은 눌러야 추천을 받는다(사용자 요청 2026-12-06) - 저장된 대상이 있는 묶음에 커서가 오면 추천 선 · 추천 차례 · 카드 없이 Get suggestions 단추만,
  // 누르면 그때 받아 카드와 추천 선(1.1 - 보낸 곳 2.1과 다른 섹션)이 선다. 다른 묶음에 갔다 오면 다시 단추. 보내기는 나무에서 고른 섹션 + Enter(U3 단계와 같은 길)
  await runStep("assign: a sent group shows Get suggestions instead of suggestions, and a click brings the list and its lines", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        const lines = (kind) => page.locator(`[data-testid="assign-links"] path[data-kind="${kind}"]`);
        const ask = page.locator('[data-testid="assign-recommend-ask"]');
        const [step, sentTo] = [nodes["ch1/1.1"], nodes["ch2/2.1"]];

        // 안 보낸 7.1은 저절로 받는다 - 1.1이 첫 추천. 나무에서 2.1을 골라 보낸다
        await clickGroup(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        check("an unsent group gets its suggestions without a click", (await ask.count()) === 0);
        await clickNode(page, sentTo);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        // Enter는 잠깐 머문 뒤 다음 묶음으로 넘어간다(P14) - 머무는 사이 7.1을 누르면 넘어가기를 버리고 머물러 받은 목록이 남으니, 넘어간 뒤에 돌아온다
        await page.waitForFunction(() => document.querySelector('[data-testid="assign-board"]')?.dataset.advance !== "dwell", null, { timeout: T });

        // 보낸 7.1로 돌아오면 저장 선만 - 추천 선 · 추천 차례 · 카드 없이 단추 하나
        await clickGroup(page, groups["7.1"].id);
        await lines("to").first().waitFor({ state: "attached", timeout: T });
        await ask.waitFor({ timeout: T });
        check(
          "a sent group draws no suggestion line and shows Get suggestions instead of the cards",
          (await lines("sug").count()) === 0 &&
            (await page.locator(`[data-testid="assign-links"] path[data-to="n${step}"]`).count()) === 0 &&
            (await page.locator(`[data-testid="assign-node-${step}-suggest"]`).count()) === 0 &&
            (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) === 0,
        );

        // 누르면 그때 받는다 - 카드와 1.1로 가는 추천 선
        await ask.click();
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-links"] path[data-to="n${step}"]`).first().waitFor({ state: "attached", timeout: T });
        check(
          "Get suggestions brings the cards and a line to the suggested section",
          (await ask.count()) === 0 && (await getText(page, `assign-node-${step}-suggest`)).trim() !== "" && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) >= 1,
        );

        // 다른 묶음에 갔다 오면 다시 단추
        await page.keyboard.press("j");
        await page.keyboard.press("k");
        await ask.waitFor({ timeout: T });
        check("leaving and coming back shows the button again", (await cursorId(page)) === groups["7.1"].id && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 줄 하나만 다른 섹션으로 보낸 묶음의 선 시작(P8, 사용자 승인 2026-12-05) - 묶음 7.2.1 → 1.2(A), 그 안 줄 하나 → Chapter 3(B). 내용을 펼친 동안 B로 가는 선은
  // 그 줄에서, A로 가는 선은 묶음 줄에서 나가고(path data-from · data-to, d의 시작 y), 내용을 접으면 B 선도 묶음 줄에서. 줄을 고르면 그 묶음 줄은 조상 톤
  await runStep("assign: a line sent elsewhere starts its link line at that line, the group's target at the group row, and a picked line tones its group down", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      const group = groups["7.2.1"];
      // 머리 글 줄(heading_line_id)은 묶음 행이 보이고 줄 목록에 없다(1차 T1)
      const lines = group.lines.filter((line) => line.is_content !== false && line.id !== group.heading_line_id);
      const [nodeA, nodeB] = [nodes["ch1/1.2"], nodes["ch3"]];
      check("the synthetic group has a content line below its heading and the WI has 1.2 and Chapter 3", lines.length >= 1 && nodeA !== undefined && nodeB !== undefined, String(lines.length));
      const pathTo = (nodeId) => page.locator(`[data-testid="assign-links"] path[data-kind="to"][data-to="n${nodeId}"]`);
      const groupRow = page.locator(`[data-testid="assign-group-${group.id}"]`);

      await clickGroup(page, group.id);
      await clickNode(page, nodeA);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, group.id, "node");
      // 고른 묶음을 다시 누르면 저절로 연 줄이 접힌다(사용자 요청 2026-12-07) - 접히기를 기다려 →로 남겨 편다
      await clickGroup(page, group.id);
      await readUntil(() => page.locator(`[data-testid="assign-group-${group.id}-lines"]`).count(), (n) => n === 0);
      await page.keyboard.press("ArrowRight");
      await wait(page, `assign-group-${group.id}-lines`);
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click();
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await clickNode(page, nodeB);
      await page.keyboard.press("Enter");
      await waitChip(page, group.id, "split");
      // 묶음을 다시 골라 줄 고름을 푼다(→로 연 내용은 남는다) - 선은 커서 묶음의 것
      await clickGroup(page, group.id);
      await pathTo(nodeB).waitFor({ state: "attached", timeout: T });
      await pathTo(nodeA).waitFor({ state: "attached", timeout: T });
      const startY = async (nodeId) => Number(/^M0,(-?[\d.]+)/.exec((await pathTo(nodeId).getAttribute("d")) ?? "")?.[1]);
      const gutter = await page.locator('[data-testid="assign-links"]').boundingBox();
      const [lineBox, groupBox] = [await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).boundingBox(), await groupRow.boundingBox()];
      const isInside = (y, box) => gutter !== null && box !== null && Number.isFinite(y) && gutter.y + y >= box.y && gutter.y + y <= box.y + box.height;
      const [yA, yB] = [await startY(nodeA), await startY(nodeB)];
      check("the line to Chapter 3 starts inside the row of the line sent there", isInside(yB, lineBox) && (await pathTo(nodeB).getAttribute("data-from")) === `l${lines[0].id}`, JSON.stringify({ yB, lineBox, gutter }));
      check("the line to 1.2 starts inside the group row", isInside(yA, groupBox) && (await pathTo(nodeA).getAttribute("data-from")) === `g${group.id}`, JSON.stringify({ yA, groupBox, gutter }));

      // 줄 하나를 고르면 묶음 줄은 조상 톤(진한 선택은 그 줄), 묶음을 고르면 다시 커서 톤
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click();
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await page.locator(`[data-testid="assign-group-${group.id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
      check("a picked line puts its group row in the lower tone and keeps the strong pick itself", (await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).getAttribute("data-selected")) === "");
      await clickGroup(page, group.id);
      await page.locator(`[data-testid="assign-group-${group.id}"][data-cursor]:not([data-ancestor-of-selected])`).waitFor({ timeout: T });

      // 내용을 접으면 줄이 없으니 Chapter 3 선도 묶음 줄에서 - 같은 두 끝의 선은 하나
      await page.keyboard.press("ArrowLeft");
      await page.locator(`[data-testid="assign-group-${group.id}-lines"]`).waitFor({ state: "detached", timeout: T });
      await page.locator(`[data-testid="assign-links"] path[data-to="n${nodeB}"][data-from="g${group.id}"]`).waitFor({ state: "attached", timeout: T });
      check("with the lines folded the line to Chapter 3 starts at the group row, once", (await pathTo(nodeB).count()) === 1);
    });
  });

  // 고른 하위 줄의 조상 톤(P5) - 읽기만 한다(시드 영어 묶음, 고르기는 저장하지 않는다): As-is 커서 묶음의 앞마디 묶음 · To-be 고른 마디의 윗마디에 data-ancestor-of-selected
  await runStep("assign: picking a sub row puts a lower selection tone on the rows above it", {}, async ({ page }) => {
    const asis = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/asis`))).documents;
    const tobe = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe`))).documents;
    // 열쇠의 앞마디(7.2.1 → 7.2)가 같은 문서에 있는 묶음 - 화면의 나무(tree-model buildAsisTreeShape)도 그 아래에 둔다
    const nested = asis
      .flatMap((document) => document.groups.flatMap((group) => {
        const parent = group.key.includes(".") ? document.groups.find((other) => other.key === group.key.slice(0, group.key.lastIndexOf("."))) : undefined;
        return parent === undefined ? [] : [{ child: group, parent }];
      }))
      .at(0);
    const sections = tobe.flatMap((document) => document.nodes.filter((node) => node.level !== "line"));
    const subNode = sections.find((node) => node.parent_id !== null && sections.some((other) => other.id === node.parent_id));
    check("the seed has an As-is group under another and a To-be section under another", nested !== undefined && subNode !== undefined, JSON.stringify({ child: nested?.child.key, node: subNode?.label }));
    if (nested === undefined || subNode === undefined) return;
    await openAssign(page, enBundleId);

    await clickGroup(page, nested.child.id);
    await page.locator(`[data-testid="assign-group-${nested.parent.id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
    const child = page.locator(`[data-testid="assign-group-${nested.child.id}"]`);
    check("the picked As-is sub group keeps the cursor tone, the group above it gets the lower tone", (await child.getAttribute("data-cursor")) === "" && (await child.getAttribute("data-ancestor-of-selected")) === null);

    await clickNode(page, subNode.id);
    await page.locator(`[data-testid="assign-node-${subNode.parent_id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
    const node = page.locator(`[data-testid="assign-node-${subNode.id}"]`);
    check("the picked To-be sub-section keeps the picked tone, the section above it gets the lower tone", (await node.getAttribute("data-picked")) === "" && (await node.getAttribute("data-ancestor-of-selected")) === null);
  });

  // 호버 연결(U9 · D24, 시안 3-8 hv1~hv8): 읽기만 한다 - 시드 영어 묶음의 데모 매핑을 쓰고(시드 지문을 바꾸지 않는다), 추천(hv4)만 제 묶음을 만든다.
  // 0.12초 머문 뒤 짚힌 줄 · 행 · 문단에 data-linked가 서고, 짚은 줄 자신에는 서지 않는다
  await runStep("assign: hover links hv1 - an As-is row points at its section, its Preview paragraphs and its sheet rows", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId } = await pickSentGroup(page);
    const { other } = await findSibling(page, enBundleId, groupId);
    await clickGroup(page, other.id);
    await hoverRow(page, groupId);
    await linkedOf(page, `assign-node-${nodeId}`).waitFor({ state: "attached", timeout: T });
    check("hovering an As-is row points at the section it went to, not at the row itself", (await linkedOf(page, `assign-group-${groupId}`).count()) === 0);

    await leaveBoard(page);
    await page.keyboard.press("Space");
    await page.locator('[data-testid="assign-sheet-result-sheet"] tbody tr').first().waitFor({ timeout: T });
    await hoverRow(page, groupId);
    await page.locator('[data-testid^="assign-sheet-result-row-"][data-linked]').first().waitFor({ state: "attached", timeout: T });
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const want = preview.sheets[0].rows.filter((row) => row.meta !== null && row.meta.group_id === groupId).length;
    check("its Result preview rows are marked", (await page.locator('[data-testid^="assign-sheet-result-row-"][data-linked]').count()) === want, String(want));
    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    await leaveBoard(page);
    await hoverRow(page, groupId);
    await linkedOf(page, `assign-sheet-match-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("its Match row is marked", true);
    await page.keyboard.press("Escape");

    await page.keyboard.press("o");
    await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    await leaveBoard(page);
    await hoverRow(page, groupId);
    await page.locator('[data-testid="assign-original"] .is-ov-linked').first().waitFor({ state: "attached", timeout: T });
    check("its paragraphs on the Preview paper are marked", (await page.locator('[data-testid="assign-original"] .is-ov-linked').count()) >= 1);
    await takeShot("assign-hover-links.png");
    await leaveBoard(page);
    await page.waitForFunction(() => document.querySelector("[data-linked]") === null, null, { timeout: T });
    check("leaving lets go of every mark", true);
  });

  await runStep("assign: hover links hv2 - a To-be section points at the As-is groups sent there and its count says from which", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId } = await pickSentGroup(page);
    const { group } = await findSibling(page, enBundleId, groupId);
    await page.locator(`[data-testid="assign-node-${nodeId}"] .tree-tx`).hover();
    await linkedOf(page, `assign-group-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a section points at the As-is group sent there, not at the section itself", (await linkedOf(page, `assign-node-${nodeId}`).count()) === 0);
    const count = page.locator(`[data-testid="assign-node-${nodeId}-count"]`);
    const tip = (await count.getAttribute("data-tip")) ?? "";
    check("the count's tooltip lists the As-is numbers sent there", tip.includes("from") && tip.includes(group.key), tip);
    await count.hover();
    await wait(page, "paper-tip");
    check("hovering the count shows it", (await getText(page, "paper-tip")).includes(group.key));
  });

  await runStep("assign: hover links hv3 - a sent-to chip spells the whole path and points at its section, so does the SENT TO card", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId, chip } = await pickSentGroup(page);
    const tobe = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/tobe`))).documents;
    const doc = tobe.find((item) => item.nodes.some((node) => node.id === nodeId));
    const tip = (await chip.getAttribute("data-tip")) ?? "";
    check("the chip's tooltip is the whole path from its To-be document, in English", tip.startsWith("Sent to ") && tip.includes(doc.doc_no || doc.title) && tip.includes(" › "), tip);
    await chip.hover();
    await linkedOf(page, `assign-node-${nodeId}`).waitFor({ state: "attached", timeout: T });
    await wait(page, "paper-tip");
    check("hovering the chip shows the path and points at its section", (await getText(page, "paper-tip")).startsWith("Sent to "));
    await leaveBoard(page);
    await clickGroup(page, groupId);
    const card = page.locator('[data-testid^="assign-target-"][data-hv]').first();
    await card.waitFor({ timeout: T });
    const cardNode = (await card.getAttribute("data-hv")).slice(2);
    await card.hover();
    await linkedOf(page, `assign-node-${cardNode}`).waitFor({ state: "attached", timeout: T });
    check("hovering a SENT TO card points at its section", true);
  });

  await runStep("assign: hover links hv4 - a suggestion card points at its section in the To-be Tree without picking it", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups }) => {
        await openAssign(page, bundleId);
        await clickGroup(page, groups["7.1"].id);
        const card = page.locator('[data-testid="assign-recommend-1"][data-node]');
        await card.waitFor({ timeout: T });
        const nodeId = await card.getAttribute("data-node");
        await card.hover();
        await linkedOf(page, `assign-node-${nodeId}`).waitFor({ state: "attached", timeout: T });
        check("hovering a suggestion points at its section and does not arm it", (await page.locator('[data-testid^="assign-recommend-"][data-armed]').count()) === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  await runStep("assign: hover links hv5 - a sheet row points at its As-is row", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId } = await pickSentGroup(page);
    const { other } = await findSibling(page, enBundleId, groupId);
    await clickGroup(page, other.id);
    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    await page.locator(`[data-testid="assign-sheet-match-${groupId}"] td[rowspan]`).hover();
    await linkedOf(page, `assign-group-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a Match row points at its As-is row", (await linkedOf(page, `assign-sheet-match-${groupId}`).count()) === 0);
    await page.keyboard.press("Space");
    const row = page.locator(`[data-testid^="assign-sheet-result-row-"][data-hv="g:${groupId}"]`).first();
    await row.waitFor({ timeout: T });
    await leaveBoard(page);
    await page.waitForFunction((id) => document.querySelector(`[data-testid="assign-group-${id}"][data-linked]`) === null, groupId, { timeout: T });
    await row.hover();
    await linkedOf(page, `assign-group-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a Result preview row points at its As-is row", true);
    await page.keyboard.press("Escape");
  });

  await runStep("assign: hover links hv6 - a paragraph on the Preview paper points at its group and a click moves the cursor there", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId } = await pickSentGroup(page);
    const { other, group } = await findSibling(page, enBundleId, groupId);
    await clickGroup(page, other.id);
    await page.keyboard.press("o");
    await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const paragraph = page.locator(group.lines.map((line) => `[data-testid="assign-original"] [data-hv="l:${line.id}"]`).join(", ")).first();
    await paragraph.waitFor({ state: "attached", timeout: T });
    await paragraph.hover();
    await linkedOf(page, `assign-group-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a paragraph points at its As-is group", true);
    await paragraph.click();
    await page.locator(`[data-testid="assign-group-${groupId}"][data-cursor]`).waitFor({ timeout: T });
    check("a click on the paragraph moves the cursor to its group", (await cursorId(page)) === groupId);
  });

  await runStep("assign: hover links hv7 - status chips carry their to-do as an English tooltip", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const todo = { split: "Lines of this group go to different sections.", deleted: "Marked as deleted — the Excel row says Deleted." };
    for (const [tone, text] of Object.entries(todo)) {
      const head = page.locator(`[data-testid^="assign-group-"][data-testid$="-chip"][data-tone="${tone}"]`).first();
      if ((await head.count()) > 0) {
        check(`the ${tone} chip carries its to-do`, (await head.getAttribute("data-tip")) === text, await head.getAttribute("data-tip"));
        continue;
      }
      // 첫 칩이 아니면 +n 팝오버의 그 칩 옆에 같은 글
      const row = page.locator(`[data-testid^="assign-group-"][data-testid$="-chip"][data-tones~="${tone}"]`).first();
      const id = (await row.getAttribute("data-testid")).split("-")[2];
      await page.locator(`[data-testid="assign-group-${id}-chip-more"]`).hover();
      check(`the ${tone} chip carries its to-do in the +n popover`, (await getText(page, `assign-group-${id}-chip-pop`)).includes(text));
      await leaveBoard(page);
    }
    const split = page.locator('[data-testid^="assign-group-"][data-testid$="-chip"][data-tip]').first();
    await split.hover();
    await wait(page, "paper-tip");
    check("hovering a chip shows its tooltip", (await getText(page, "paper-tip")) === (await split.getAttribute("data-tip")));
  });

  await runStep("assign: hover links hv8 - the progress count and the filter chips tell their breakdown, by mouse and by keyboard", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const tooltip = page.locator('[role="tooltip"].tip');
    await page.locator('[data-testid="assign-progress-meter"]').hover();
    await tooltip.first().waitFor({ timeout: T });
    const meterTip = await tooltip.first().innerText();
    check("the progress count tells assigned · unassigned · split", ["Assigned", "Unassigned", "Split"].every((label) => meterTip.includes(label)), meterTip);
    await leaveBoard(page);
    await page.locator('[data-testid="assign-filter-split"]').hover();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="tooltip"].tip')].some((tip) => tip.textContent?.includes("different sections")), null, { timeout: T });
    check("a filter chip tells what it shows and how many", true);
    await leaveBoard(page);
    await page.locator('[data-testid="assign-progress-meter"]').focus();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="tooltip"].tip')].some((tip) => tip.textContent?.includes("Unassigned")), null, { timeout: T });
    check("keyboard focus on the progress count shows the same breakdown", true);
  });

  await runStep("assign: hover links - a pointed section out of view only counts on the edge, nothing scrolls", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId } = await pickSentGroup(page);
    await page.setViewportSize({ width: VIEWPORT.width, height: 520 });
    try {
      const tobeList = page.locator('[data-testid="assign-tobe-list"]');
      // 짚을 섹션이 판 밖에 가게 - 아래에 있으면 맨 위로, 위쪽이면 맨 아래로 굴린다
      const scrollTop = await tobeList.evaluate((el, id) => {
        const row = el.querySelector(`[data-testid="assign-node-${id}"]`);
        const at = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
        el.scrollTop = at > el.clientHeight / 2 ? 0 : el.scrollHeight;
        return el.scrollTop;
      }, nodeId);
      await hoverRow(page, groupId);
      await linkedOf(page, `assign-node-${nodeId}`).waitFor({ state: "attached", timeout: T });
      await page.locator('[data-testid="assign-tobe-hover-up"], [data-testid="assign-tobe-hover-down"]').first().waitFor({ timeout: T });
      const edge = page.locator('[data-testid="assign-tobe-hover-up"], [data-testid="assign-tobe-hover-down"]').first();
      check("the To-be edge says how many pointed rows are out of view", Number(await edge.getAttribute("data-count")) >= 1 && /more (above|below)/.test(await edge.innerText()), await edge.innerText());
      check("the To-be Tree did not scroll", (await tobeList.evaluate((el) => el.scrollTop)) === scrollTop);
    } finally {
      await page.setViewportSize(VIEWPORT);
    }
  });

  // AI 보조 순위(N12-AC1) - 가짜 AI가 켜진 개발 스택에서만. 고른 묶음의 AI 순위를 기다리는 동안은 목록 대신 점 넷이고 1 · Enter · Ctrl+Enter · 보내기 단추가 쉰다
  // (사용자 요청 2026-12-05 P4 - 전에는 Text 후보가 먼저 보였다). 작업이 끝나면 AI 꼬리표 후보가 앞인 목록이 나타나고, 그것을 1로 보내면 origin ai.
  // 가짜 AI는 섹션 순위 답을 FAKE_AI_RANK_DELAY_MS(기본 1500ms) 늦춰 실행기 주기(2초) · 상단 바 폴러(3초)와 함께 기다림이 몇 초 보인다
  await runStep("assign:ai the AI rank arrives in place of the waiting dots, and keys wait with them", {}, async ({ page, takeShot }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { group_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai - the AI section rank is off (AI_ENABLED + AI_SECTION_RANK_ENABLED with the fake AI turn it on)");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        await clickGroup(page, groups["7.1"].id);
        // 글자 겹침 후보를 먼저 보이지 않는다 - 점 넷과 "Checking the AI rank…"만
        const aiWait = page.locator('[data-testid="assign-recommend-ai-wait"]');
        await aiWait.waitFor({ timeout: T });
        check("the dots wait in place of the list while the AI ranks this group", (await page.locator('[data-testid="assign-recommend"], [data-testid="assign-recommend-1"]').count()) === 0);
        check(
          "Assign and Also are off while the dots wait and nothing is picked in the tree",
          (await page.locator('[data-testid="assign-do-assign"]').isDisabled()) && (await page.locator('[data-testid="assign-do-also"]').isDisabled()),
        );
        // 나무에서 고른 섹션이 없으면 1 · Enter · Ctrl+Enter는 아무것도 하지 않는다 - 가리키지도(To-be 마디 data-pointed) 보내지도 않는다
        await page.keyboard.press("1");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Control+Enter");
        await page.waitForTimeout(300);
        const heldRows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_id === groups["7.1"].id);
        const pointedNodes = await page.locator('[data-testid^="assign-node-"][data-pointed]').count();
        check("1 · Enter · Ctrl+Enter send nothing while the dots wait", (await aiWait.isVisible()) && heldRows.length === 0 && pointedNodes === 0, `rows=${heldRows.length} pointed=${pointedNodes}`);
        // 가짜 AI는 후보 차례를 거꾸로 답한다 - 실행기 주기(2초) · 늦춤 · 상단 바 폴러(3초)를 지나 AI 꼬리표 후보가 앞인 목록이 나타난다
        await page.locator('[data-testid="assign-recommend-1-ai"]').waitFor({ timeout: 4 * T });
        const firstNode = Number(await page.locator('[data-testid="assign-recommend-1"]').getAttribute("data-node"));
        check(
          "the AI ranking comes first with the AI tag once the dots are gone",
          firstNode !== nodes["ch1/1.1"] && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) <= 3 && (await aiWait.count()) === 0,
          String(firstNode),
        );
        // 미리 돌리기 작업((front))이 남아 있으면 잠깐 더 기다림 표시가 남는다 - 사라질 때까지 기다린다
        await page.locator('[data-testid="assign-recommend-ai-pending"]').waitFor({ state: "detached", timeout: 4 * T });
        check("the pending mark is gone once every job of the page is done", true);
        await takeShot("assign-ai-rank.png");

        // 첫 1은 가리키기, 둘째 1이 보내기(사용자 결정 2026-12-05 D20)
        await page.keyboard.press("1");
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        await page.keyboard.press("1");
        await waitChip(page, groups["7.1"].id, "node");
        const rows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_id === groups["7.1"].id);
        check("a pick on the AI suggestion is saved as ai", rows.length === 1 && rows[0].origin === "ai" && rows[0].target_node_id === firstNode, JSON.stringify(rows));

        // 상단 바 AI 작업 - Section ranking 요청이 그 묶음 아래에 보인다
        await wait(page, "top-bar-ai");
        await page.locator('[data-testid="top-bar-ai"]').click();
        await wait(page, `ai-jobs-bundle-${bundleId}`);
        check("the top bar lists the Section ranking job", (await page.locator(`[data-testid="ai-jobs-bundle-${bundleId}"]`).innerText()).includes("Section ranking"));
        await page.keyboard.press("Escape");

        // 가짜 AI가 받은 요청 - 후보는 이 묶음의 섹션, 예시는 다른 묶음 · 이 묶음의 확정(시드 영어 묶음의 데모 매핑)
        const fakeAi = process.env.FAKE_AI_URL ?? "http://127.0.0.1:9999";
        const seen = await fetch(`${fakeAi}/_requests`).then((response) => response.json(), () => null);
        const asked = seen?.section_rank?.flatMap((request) => request.groups) ?? [];
        check("the fake AI got this group with its candidates", asked.some((group) => group.id === groups["7.1"].id && group.candidates.some((candidate) => candidate.id === nodes["ch1/1.1"])), `requests=${seen?.section_rank?.length ?? "unreachable"}`);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // AI 순위를 기다리는 동안에도 나무에서 사람이 고른 섹션은 Enter가 보낸다(사용자 요청 2026-12-06) - 고른 섹션이 없는 Enter · 1은 위 단계가 보인 대로 쉰다.
  // 보낸 뒤 AI 순위가 와도 저장은 사람 것(human) 그대로다. 가짜 AI가 켜진 개발 스택에서만
  await runStep("assign:ai Enter sends a section picked in the tree while the dots wait", {}, async ({ page }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { group_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai Enter picked - the AI section rank is off");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        await clickGroup(page, groups["7.1"].id);
        const aiWait = page.locator('[data-testid="assign-recommend-ai-wait"]');
        await aiWait.waitFor({ timeout: T });
        await clickNode(page, nodes["ch1/1.2"]);
        check("a section picked in the tree turns Assign on while the dots wait", await page.locator('[data-testid="assign-do-assign"]').isEnabled());
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        const rows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_id === groups["7.1"].id);
        check("Enter sent the picked section while the dots waited, saved as human", rows.length === 1 && rows[0].origin === "human" && rows[0].target_node_id === nodes["ch1/1.2"], JSON.stringify(rows));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 바뀌지 않음(N10-R6 · AC1 · AC2) - 저울 점검 As-is의 7.1은 WI 1.1과 같은 글, 7.2는 한 줄이 둘로 나뉘어 바뀐 글(2/3)
  await runStep("assign: Compare opens, Mark as unchanged flips the chip", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          devUser: "qa.member",
          data: {
            revision: (await readMappings(page, bundleId)).revision,
            ops: [
              { op: "set", sources: [{ kind: "group", id: groups["7.1"].id }], targets: [{ kind: "node", node_id: nodes["ch1/1.1"] }] },
              { op: "set", sources: [{ kind: "group", id: groups["7.2"].id }], targets: [{ kind: "node", node_id: nodes["ch1/1.2"] }] },
            ],
          },
        });
        check("the two groups are sent", saved.status() === 200, String(saved.status()));
        const rows = (await readMappings(page, bundleId)).rows;
        const same = rows.find((row) => row.source_id === groups["7.1"].id);
        const changed = rows.find((row) => row.source_id === groups["7.2"].id);
        check("the server judged one row same and one changed", same?.unchanged?.state === "same" && changed?.unchanged?.state === "changed", JSON.stringify([same?.unchanged, changed?.unchanged]));
        await openAssign(page, bundleId);
        check("the strip counts one changed row without a justification", (await count(page, "changed")) === 1 && (await count(page, "noJustification")) === 1);

        await clickGroup(page, groups["7.1"].id);
        const sameChip = page.locator(`[data-testid="assign-target-${same.id}-unchanged"]`);
        await sameChip.waitFor({ timeout: T });
        check("the same-text row reads Same text", (await sameChip.getAttribute("data-state")) === "same" && (await sameChip.innerText()).trim() === "Same text", await sameChip.innerText());
        // 사람이 쓰는 칸은 사유 하나 - 같은 글인 행에도 있고, Change summary 입력은 없다(결과 Excel이 계산한다, 사용자 결정 2026-12-06)
        check("its card has the Justification field and no Change summary input", (await page.locator(`[data-testid="assign-target-${same.id}-extra"]`).count()) === 1 && (await page.locator(`[data-testid="assign-target-${same.id}-summary"], [data-testid="assign-target-${same.id}-summary-toggle"]`).count()) === 0);

        await clickGroup(page, groups["7.2"].id);
        const chip = page.locator(`[data-testid="assign-target-${changed.id}-unchanged"]`);
        await chip.waitFor({ timeout: T });
        check("the changed row reads Changed · 2/3 same", (await chip.getAttribute("data-state")) === "changed" && (await chip.innerText()).includes("2/3"), await chip.innerText());
        await page.locator(`[data-testid="assign-target-${changed.id}-compare"]`).click();
        await wait(page, `assign-compare-${changed.id}`);
        const bases = await page.locator(`[data-testid^="assign-compare-${changed.id}-row-"]`).evaluateAll((items) => items.map((item) => item.dataset.basis));
        check("Compare pairs the same lines and the changed line in order", bases.includes("same") && bases.includes("order"), JSON.stringify(bases));
        check("the changed words are marked", (await page.locator(`[data-testid="assign-compare-${changed.id}"] .asg-diff`).count()) >= 1);
        await takeShot("assign-compare.png");

        await page.locator(`[data-testid="assign-target-${changed.id}-mark-unchanged"]`).click();
        await page.locator(`[data-testid="assign-target-${changed.id}-unchanged"][data-state="same"]`).waitFor({ timeout: T });
        check("the flipped chip is marked as set by hand", (await page.locator(`[data-testid="assign-target-${changed.id}-unchanged-human"]`).count()) === 1);
        check("the strip has no changed row left", (await count(page, "changed")) === 0);
        const flipped = (await readMappings(page, bundleId)).rows.find((row) => row.id === changed.id);
        check("the flip is saved as the human's override", flipped?.unchanged_override === "unchanged", JSON.stringify(flipped));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 다른 사람이 먼저 고친 뒤의 저장 하나가 409를 받는다 - 그 요청만 콘솔 오류에서 뺀다
  const conflict = { method: "POST", path: /^\/api\/bundles\/\d+\/mappings\/save$/, status: 409, count: 1 };
  await runStep("assign: someone else's change is reloaded and my save follows", { expectedFailedRequests: [conflict] }, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      // 화면이 읽은 뒤에 다른 사람(API)이 7.5를 Deleted로 보냈다 - 묶음 revision이 올라간다
      const revision = (await readMappings(page, bundleId)).revision;
      const other = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
        devUser: "qa.member",
        data: { revision, ops: [{ op: "set", sources: [{ kind: "group", id: groups["7.5"].id }], targets: [{ kind: "deleted" }] }] },
      });
      check("the other save went in", other.status() === 200, String(other.status()));

      await clickGroup(page, groups["7.1"].id);
      await clickNode(page, nodes["ch1/1.1"]);
      await page.keyboard.press("Enter");
      await waitChip(page, groups["7.1"].id, "node");
      await waitChip(page, groups["7.5"].id, "deleted");
      check("the screen says it reloaded", (await getText(page, "toast-info")).includes("Someone else changed this bundle. Reloaded."), await getText(page, "toast-info"));
      const saved = await readMappings(page, bundleId);
      check("both saves are on the server", saved.rows.length === 2 && saved.revision === revision + 2, `${saved.rows.length} rows, revision ${saved.revision - revision}`);
    });
  });

  // As-is 손질(N16) - 번호 차례가 튄 곳의 ⚠에서 Not a group start를 누르면 그 묶음이 사라진다
  await runStep("assign: a break chip opens both lines and Not a group start takes the group away", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const total = (await readMappings(page, bundleId)).progress.groups;
      check("the messy document has seven groups and two breaks", total === 7 && (await page.locator('[data-testid$="-break"][data-count]').count()) === 2, `${total} groups`);
      check("the strip counts the breaks the server found", (await page.locator('[data-testid="assign-break-notice"]').getAttribute("data-count")) === "2");
      check("the break sits on the group that opened too small a number", (await page.locator(`[data-testid="assign-group-${groups["1"].id}-break"]`).count()) === 1 && (await page.locator(`[data-testid="assign-group-${groups["6.2"].id}-break"]`).count()) === 1);

      await page.locator(`[data-testid="assign-group-${groups["1"].id}-break"]`).click();
      await wait(page, "assign-break-dialog");
      check("the dialog shows the line opened before and the line opened here", (await getText(page, "assign-break-prev-text")) === "15.0" && (await getText(page, "assign-break-here-text")) === "1. Purpose", `${await getText(page, "assign-break-prev-text")} / ${await getText(page, "assign-break-here-text")}`);
      await takeShot("assign-break.png");
      await page.locator('[data-testid="assign-break-prev-close"]').click();
      await waitGroups(page, total - 1);
      check("the 15.0 group is gone and one break is left", (await page.locator(`[data-testid="assign-group-${groups["15.0"].id}"]`).count()) === 0 && (await page.locator('[data-testid$="-break"][data-count]').count()) === 1);
      const afterCover = await readAsis(page, bundleId);
      check("the cover lines are all in (front) on the server", afterCover.groups[0].key === "(front)" && afterCover.groups[0].lines.length === 4 && afterCover.last_edit_id !== null, `${afterCover.groups[0].lines.length} lines`);

      // 사양표: 표 머리 줄에서 표 전체에 Not a group start
      await page.locator(`[data-testid="assign-group-${groups["6.1"].id}-toggle"]`).click();
      await page.locator('[data-testid="assign-table-1-menu"]').click();
      await page.locator('[data-testid="assign-edit-table-not-start"]').click();
      await waitGroups(page, total - 2);
      check("no break is left after the spec table is closed", (await page.locator('[data-testid$="-break"][data-count]').count()) === 0 && (await page.locator('[data-testid="assign-break-notice"]').count()) === 0);
      const afterTable = await readAsis(page, bundleId);
      check("the value cell is back in 6.1", afterTable.groups.map((group) => group.key).join(" ") === "(front) 1 4.1 6.1 6.2", afterTable.groups.map((group) => group.key).join(" "));
    }, { asisFiles: EDIT_FILES });
  });

  // 번호 튐을 바로 찾아가기(P6, 사용자 요청 2026-12-05) - 읽기만 한다. 칩 수 = 알림 수, 칩 = 번호 튐 묶음만 + 조상, J/K는 번호 튐 사이, 알림 = 같은 거름 + 첫 번호 튐
  await runStep("assign: the Number jumps chip shows only the jump groups, J walks them, and the strip notice opens the same view", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const jumps = [groups["1"].id, groups["6.2"].id];
      const chip = page.locator('[data-testid="assign-filter-breaks"]');
      const chipCount = (await chip.locator("b").innerText()).trim();
      check("the Number jumps chip counts what the strip notice counts", chipCount === "2" && (await page.locator('[data-testid="assign-break-notice"]').getAttribute("data-count")) === chipCount, chipCount);
      const tip = await page.locator(`[data-testid="assign-group-${groups["1"].id}-break"]`).getAttribute("data-tip");
      check("the ⚠ tells the jump the server found (earlier number → this number)", (tip ?? "").includes("15.0 → 1"), tip);

      /** 거름 보기의 줄 - 맞는 줄(match) id와, 맞지 않는데 그려진 줄의 톤 */
      const readView = () =>
        page.locator(".asg-group").evaluateAll((rows) => ({
          match: rows.filter((row) => row.dataset.tone === "match").map((row) => Number(row.dataset.testid.replace("assign-group-", ""))),
          others: rows.filter((row) => row.dataset.tone !== "match").map((row) => row.dataset.tone ?? "none"),
        }));
      const isJumpView = (view) => view.match.join(",") === jumps.join(",") && view.others.every((tone) => tone === "ancestor" || tone === "kept");
      await chip.click();
      const view = await readUntil(readView, isJumpView);
      check("the chip shows only the jump groups and their ancestors", (await chip.getAttribute("aria-pressed")) === "true" && isJumpView(view), JSON.stringify(view));
      check("the other groups fold into ⋯ n hidden rows", (await page.locator('[data-testid^="assign-asis-gap-"]').count()) >= 1);

      await page.locator('[data-testid="assign-asis-list"]').focus();
      await page.keyboard.press("j");
      const first = await readUntil(() => cursorId(page), (id) => id === jumps[0]);
      await page.keyboard.press("j");
      const second = await readUntil(() => cursorId(page), (id) => id === jumps[1]);
      check("J goes from one jump group to the next", first === jumps[0] && second === jumps[1], `${first} → ${second}`);

      await page.locator('[data-testid="assign-filter-all"]').click();
      await clickGroup(page, groups["4.1"].id);
      await page.locator('[data-testid="assign-break-notice-open"]').click();
      const after = await readUntil(readView, isJumpView);
      const cursor = await readUntil(() => cursorId(page), (id) => id === jumps[0]);
      check("the strip notice turns on the same filter and puts the cursor on the first jump", (await chip.getAttribute("aria-pressed")) === "true" && isJumpView(after) && cursor === jumps[0], JSON.stringify({ after, cursor }));
      check("the notice does not open the compare dialog (the row's ⚠ does)", (await page.locator('[data-testid="assign-break-dialog"]').count()) === 0);
    }, { asisFiles: EDIT_FILES });
  });

  await runStep("assign: a Shift range of lines moves to a new group and Ctrl+Z brings it back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const total = (await readMappings(page, bundleId)).progress.groups;
      const bullets = groups["4.1"].lines.filter((line) => line.text.startsWith("•")).map((line) => line.id);
      check("the 4.1 group has five bullet lines", bullets.length === 5, String(bullets.length));

      await page.locator(`[data-testid="assign-group-${groups["4.1"].id}-toggle"]`).click();
      await page.locator(`[data-testid="assign-line-${bullets[2]}"]`).click();
      await page.locator(`[data-testid="assign-line-${bullets[2]}"]`).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await page.locator(`[data-testid="assign-line-${bullets[4]}"]`).click({ modifiers: ["Shift"] });
      check("Shift+click picks the three lines", (await page.locator(".asg-line[data-selected]").count()) === 3);
      await page.locator(`[data-testid="assign-line-${bullets[3]}"]`).click({ button: "right" });
      check("the menu opened on the picked range keeps the pick", (await page.locator(".asg-line[data-selected]").count()) === 3);
      // 줄 메뉴는 길다(보내기 다섯 + 손질 열) - 줄 한가운데에서 열어도 화면 안에 다 들어와야 아래 항목을 누를 수 있다
      // 메뉴는 첫 프레임에 숨긴 채(top 0) 크기를 잰 뒤 자리를 잡는다 - 자리를 잡아 보인 뒤에 잰다(전에는 숨은 첫 프레임을 재 y -4로 흔들렸다)
      const lineMenu = page.locator(`[data-testid="assign-menu-line-${bullets[3]}"]`);
      await lineMenu.waitFor({ state: "visible" });
      const menuBox = await lineMenu.boundingBox();
      const windowHeight = page.viewportSize().height;
      check("the whole line menu is inside the window", menuBox !== null && menuBox.y >= 0 && menuBox.y + menuBox.height <= windowHeight, JSON.stringify(menuBox));
      await page.locator('[data-testid="assign-edit-line-move"]').click();
      await wait(page, "assign-key-dialog");
      check("the dialog says how many lines it moves", (await getText(page, "assign-key-dialog")).includes("Lines · 3"));
      await page.locator('[data-testid="assign-key-input"]').fill("4.3");
      await takeShot("assign-move-to-group.png");
      await page.locator('[data-testid="assign-key-confirm"]').click();
      await waitGroups(page, total + 1);
      const moved = await readAsis(page, bundleId);
      const made = moved.groups.find((group) => group.key === "4.3");
      check("the three lines are in the new 4.3 group on the server", made !== undefined && made.lines.map((line) => line.id).join() === bullets.slice(2).join() && made.lines.every((line) => line.key_pin === "4.3"), JSON.stringify(made?.lines.map((line) => line.id)));
      check("the new group shows in the list", (await page.locator(`[data-testid="assign-group-${made?.id}"]`).count()) === 1);

      // 마지막 쓰기가 손질이라 Ctrl+Z는 손질을 되돌린다
      await page.keyboard.press("Control+z");
      await waitGroups(page, total);
      const back = await readAsis(page, bundleId);
      check("Ctrl+Z undoes the As-is edit", back.groups.every((group) => group.key !== "4.3") && back.last_edit_id === null && back.groups.find((group) => group.key === "4.1").lines.length === 6, back.groups.map((group) => group.key).join(" "));
      check("no mapping save was undone or made", (await readMappings(page, bundleId)).rows.length === 0);
    }, { asisFiles: EDIT_FILES });
  });
  // To-be 구조 바로잡기(사용자 결정 2026-12-06) - 줄 ⋯ → 새 섹션 시작 → 나무에 새 섹션 · "고침" 표시, 매핑을 보낸 섹션을 앞 섹션에 합치기 → 확인 창 →
  // 칩이 앞 섹션으로, 되돌리기 두 번(첫째는 Ctrl+Z - 마지막 쓰기가 합치기라 그것을 되돌린다(C1), 둘째는 문서 머리 ⋯ - 새 섹션의 매핑을 원래 섹션으로
  // 옮기는 확인)으로 나무가 원래대로
  await runStep("assign: a To-be line starts a new section, merging it back moves its chip after a confirm, and two undos restore the tree", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      const readSop = async () => (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe`))).documents.find((document) => document.doc_no === "SOP-QA-0101");
      const sop = await readSop();
      const paths = sop.nodes.map((node) => node.path).join(" ");
      const scope = sop.nodes.find((node) => node.path === "2");
      // 칩 끝이 그 섹션 번호인가(칩은 "문서 › … › 번호")
      const endsAt = (text, label) => { const tail = text.trim(); return tail === label || tail.endsWith(` ${label}`) || tail.endsWith(`›${label}`); };
      // 펼친 글은 숨은 줄(다른 언어)까지 싣는다 - 나무에 보이는 줄만
      const lines = (await json(await callApi(page, "GET", `/tobe-nodes/${scope.id}/lines`))).lines.filter((line) => !line.hidden);
      const pivot = lines.find((line) => line.text.startsWith("Out of Scope"));
      check("the Scope section's second line is the Out of Scope line", lines[0]?.text.startsWith("In Scope") && pivot !== undefined, lines.map((line) => line.text).join(" | "));
      await openAssign(page, bundleId);

      // 섹션 첫 줄은 새 섹션을 열지 못한다(서버가 보낸 글 차례) - 흐린 항목
      await page.locator(`[data-testid="assign-node-${scope.id}-toggle"]`).click();
      await page.locator(`[data-testid="assign-tobe-line-${lines[0].id}"]`).hover();
      await page.locator(`[data-testid="assign-tobe-line-${lines[0].id}-menu"]`).click();
      check("the first line cannot start a new section", (await page.locator('[data-testid="assign-tobe-edit-promote"]').getAttribute("aria-disabled")) === "true");
      await page.keyboard.press("Escape");

      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}"]`).hover();
      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}-menu"]`).click();
      await page.locator('[data-testid="assign-tobe-edit-promote"]').click();
      await wait(page, "assign-tobe-label-dialog");
      await page.locator('[data-testid="assign-tobe-label-input"]').fill("2.9");
      await page.locator('[data-testid="assign-tobe-label-confirm"]').click();
      await page.locator('[data-path^="edit:"]').first().waitFor({ timeout: T });
      const newId = Number((await page.locator('[data-path^="edit:"]').first().getAttribute("data-testid")).replace("assign-node-", ""));
      check("the new section 2.9 shows in the tree", (await getText(page, `assign-node-${newId}`)).includes("2.9"), await getText(page, `assign-node-${newId}`));
      check("the new section and the section it came from carry the edited mark", (await page.locator(`[data-testid="assign-node-${newId}-edited"]`).getAttribute("data-op")) === "promote" && (await page.locator(`[data-testid="assign-node-${scope.id}-edited"]`).count()) === 1);
      check("the server has the promote as the document's last fix", (await readSop()).last_edit?.op === "promote");
      await takeShot("assign-tobe-promote.png");

      // 7.1을 새 섹션으로 보낸 뒤 그 섹션을 앞 섹션(2)에 합친다 - 매핑이 옮겨지니 확인 창
      await clickGroup(page, groups["7.1"].id);
      await clickNode(page, newId);
      await page.keyboard.press("Enter");
      await waitChip(page, groups["7.1"].id, "node");
      const sentText = await readUntil(() => nodeChipText(page, groups["7.1"].id), (text) => endsAt(text, "2.9"));
      check("the chip reads the new section", endsAt(sentText, "2.9"), sentText);
      await page.locator(`[data-testid="assign-node-${newId}"] .tree-tx`).hover();
      await page.locator(`[data-testid="assign-node-${newId}-menu"]`).click();
      await page.locator('[data-testid="assign-tobe-edit-demote"]').click();
      await wait(page, "assign-tobe-confirm");
      const asked = await getText(page, "assign-tobe-confirm-text");
      check("the confirm says one group moves to the Scope section", asked.includes("1 group(s)") && asked.includes(`section ${scope.label}.`), asked); // 문구가 합칠 곳을 가리지 않게 바뀌었다(C3 - 윗섹션도) - 라벨 뒤 마침표로 2.9와 가른다
      await page.locator('[data-testid="assign-tobe-confirm-confirm"]').click();
      await page.locator(`[data-testid="assign-node-${newId}"]`).waitFor({ state: "detached", timeout: T });
      const mergedText = await readUntil(() => nodeChipText(page, groups["7.1"].id), (text) => endsAt(text, scope.label));
      check("the chip moved to the Scope section", endsAt(mergedText, scope.label), mergedText);
      const mergedRows = (await readMappings(page, bundleId)).rows;
      check("the server moved the mapping to the Scope section", mergedRows.length === 1 && mergedRows[0].target_node_id === scope.id, JSON.stringify(mergedRows.map((row) => row.target_node_id)));

      // 되돌리기 하나(Ctrl+Z) - 이 화면의 마지막 쓰기가 합치기라 그 문서의 마지막 고침을 되돌린다. 합치기가 풀려 새 섹션과 그 매핑이 돌아온다
      await page.keyboard.press("Control+z");
      await page.locator(`[data-testid="assign-node-${newId}"]`).waitFor({ timeout: T });
      const backText = await readUntil(() => nodeChipText(page, groups["7.1"].id), (text) => endsAt(text, "2.9"));
      check("Ctrl+Z brings the merged section and its chip back", endsAt(backText, "2.9"), backText);
      check("Ctrl+Z undid the merge on the server", (await readSop()).last_edit?.op === "promote" && (await readMappings(page, bundleId)).rows.length === 1);

      // 되돌리기 둘 - 새 섹션에 보낸 매핑이 원래 섹션으로 옮겨지니 확인 창, 그 뒤 나무가 처음 모양
      await page.locator(`[data-testid="assign-tobe-doc-${sop.id}-menu"]`).click();
      await page.locator('[data-testid="assign-tobe-edit-undo"]').click();
      await wait(page, "assign-tobe-confirm");
      await page.locator('[data-testid="assign-tobe-confirm-confirm"]').click();
      await page.locator(`[data-testid="assign-node-${newId}"]`).waitFor({ state: "detached", timeout: T });
      const restored = await readSop();
      check("two undos restore the tree", restored.last_edit === null && restored.nodes.map((node) => node.path).join(" ") === paths && (await page.locator(".asg-node[data-edited]").count()) === 0, restored.nodes.map((node) => node.path).join(" "));
      const restoredText = await readUntil(() => nodeChipText(page, groups["7.1"].id), (text) => endsAt(text, scope.label));
      check("the mapping stays on the Scope section", endsAt(restoredText, scope.label), restoredText);
    });
  });
  // 섹션 안 묶음(G2) - 줄 ⋯ → Start group here… → 열쇠 창 → 묶음 줄에 손질 꼬리표 ▸ 4, 그 묶음 첫 줄 ⋯ → Not a group start → 묶음 줄이 사라진다,
  // 문서 머리 ⋯ 되돌리기 두 번으로 나무가 원래대로(시드 그대로)
  await runStep("assign: a To-be line starts a group inside its section with a key, its first line closes it again, and two undos restore the tree", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      const readSop = async () => (await json(await callApi(page, "GET", `/bundles/${bundleId}/tobe`))).documents.find((document) => document.doc_no === "SOP-QA-0101");
      const sop = await readSop();
      const paths = sop.nodes.map((node) => node.path).join(" ");
      const scope = sop.nodes.find((node) => node.path === "2");
      const lines = (await json(await callApi(page, "GET", `/tobe-nodes/${scope.id}/lines`))).lines.filter((line) => !line.hidden);
      const pivot = lines.find((line) => line.text.startsWith("Out of Scope"));
      check("the Scope section's Out of Scope line can start a group", pivot?.can_start_group === true, JSON.stringify(lines.map((line) => line.start_group_reason)));
      await openAssign(page, bundleId);

      await page.locator(`[data-testid="assign-node-${scope.id}-toggle"]`).click();
      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}"]`).hover();
      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}-menu"]`).click();
      check("Not a group start is off on a line that starts no group", (await page.locator('[data-testid="assign-tobe-edit-not-start"]').getAttribute("aria-disabled")) === "true");
      await page.locator('[data-testid="assign-tobe-edit-start-group"]').click();
      await wait(page, "assign-key-dialog");
      check("the key window starts empty", (await page.locator('[data-testid="assign-key-input"]').inputValue()) === "");
      await page.locator('[data-testid="assign-key-input"]').fill("4");
      await page.locator('[data-testid="assign-key-confirm"]').click();
      const groupRow = page.locator(`[data-path^="${scope.path}/edit:"]`).first();
      await groupRow.waitFor({ timeout: T });
      const groupId = Number((await groupRow.getAttribute("data-testid")).replace("assign-node-", ""));
      check("the group row carries the hand-started tag ▸ 4", (await getText(page, `assign-node-${groupId}-hand`)) === "▸ 4");
      const started = await readSop();
      check("the server has the group start as the document's last fix", started.last_edit?.op === "start_group" && started.nodes.some((node) => node.id === groupId && node.level === "line" && node.label === "4" && node.hand_start));
      await takeShot("assign-tobe-group-start.png");

      // 묶음 줄을 펴고 그 첫 줄 ⋯ → Not a group start - 줄은 섹션으로 돌아가고 묶음 줄이 사라진다
      await page.locator(`[data-testid="assign-node-${groupId}-toggle"]`).click();
      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}"]`).hover();
      await page.locator(`[data-testid="assign-tobe-line-${pivot.id}-menu"]`).click();
      check("Start group here… is off on a group's first line", (await page.locator('[data-testid="assign-tobe-edit-start-group"]').getAttribute("aria-disabled")) === "true");
      await page.locator('[data-testid="assign-tobe-edit-not-start"]').click();
      await page.locator(`[data-testid="assign-node-${groupId}"]`).waitFor({ state: "detached", timeout: T });
      check("the server has the group closed", (await readSop()).last_edit?.op === "drop_group");

      for (let turn = 0; turn < 2; turn += 1) {
        const before = (await readSop()).last_edit?.id;
        await page.locator(`[data-testid="assign-tobe-doc-${sop.id}-menu"]`).click();
        await page.locator('[data-testid="assign-tobe-edit-undo"]').click();
        await readUntil(async () => (await readSop()).last_edit?.id ?? null, (id) => id !== before);
      }
      const restored = await readSop();
      check("two undos restore the tree", restored.last_edit === null && restored.nodes.map((node) => node.path).join(" ") === paths, restored.nodes.map((node) => node.path).join(" "));
    });
  });
}
