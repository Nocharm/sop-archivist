// Smoke steps for the Assign step, drawn from ONE paragraph model on both sides (As-is and To-be use the same row, line and menu ids: assign-para-{id}, assign-line-{id}, assign-menu-{paragraph|line|document}-{id}).
// Covered: the seeded bundle's demo mappings and the bottom sheet (Space tap / hold, M → Match, A → As-is paragraphs tab, Esc), tree rows (indent, fold, 2L / 1L, a pick opens its lines, → keeps them),
// the original view (Preview paints the picked paragraph, 1100px, split / float / side column, figure and table jumps, To-be pane), the one find bar (filter, gap rows, hit lines, Similar, empty state, F),
// the Hidden lines button and a held H, sending (Enter, undo, 1:n, a note, D, a line of its own, a whole document inherited, filters), section suggestions (1 sends, Prev after the paragraph before),
// link lines and the Enter line, Batch (exact text and the justification view), New (content only in the To-be), the To-be Unassigned filter, unchanged (Same text / Changed, Compare, Mark as unchanged), a save that follows someone else's change,
// the hover links hv1~hv8, the Number jumps chip (a ⚠ is a tooltip only), and the shared paragraph tools:
// both columns' line menus carry the same paragraph items, New paragraph here, Attach to paragraph above asking before it deletes a paragraph (cancel keeps everything, Ctrl+Z brings it back), Hide line and a held H.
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
// 번호 차례가 정말로 튀는 As-is(1 · 2 · 2.1 · 2.2 · 1.4 · 3 · 2.5) - ⚠ 둘(1.4 · 2.5). 옛 "자동 묶기가 틀리는 꼴"(messy_groups)은 문단 파서가 표지 버전 칸 15.0 ·
// 사양표 7.2 kg을 번호로 읽지 않아 ⚠가 없다(v3 스텝 2) - backend scripts/synthetic_asis.py JUMP_DEMO_DOCUMENT, tests/test_paragraphs.py
const JUMP_FILES = ["SYNTHETIC_asis_order_jumps.docx"];
// 단계(7.2.1 · 7.2.2)를 큰 표의 행으로 쓴 As-is - 뼈대 표 · 안쪽 상자 · 칸 안 그림과 캡션(backend scripts/synthetic_asis.py STEP_TABLE_DEMO_DOCUMENT)
const STEP_TABLE_FILES = ["SYNTHETIC_asis_step_table.docx"];

// 원본 보기는 그리개(docx-preview)를 처음 불러와 그린다 - 개발 서버에서는 그 묶음을 처음 짓느라 오래 걸린다
const ORIGINAL_T = 60000;

const json = async (response) => response.json();

/**
 * 문단 줄의 ⋯를 누른다 - ⋯는 줄에 잠깐 머문 뒤에야 보이고 누르기를 받으니(styles/tree-row.css .tree-more) 사람처럼 줄에 먼저 올린다.
 * 화면을 연 직후 To-be Tree가 보낸 문단으로 굴러가는 중이면 올린 줄이 손 밑에서 빠져나가니 다시 올린다
 */
async function clickParagraphMenu(page, paragraphId) {
  const menu = page.locator(`[data-testid="assign-para-${paragraphId}-menu"]`);
  for (let attempt = 1; ; attempt++) {
    await page.locator(`[data-testid="assign-para-${paragraphId}"]`).hover();
    try {
      await menu.click({ timeout: 3000 });
      return;
    } catch (error) {
      if (attempt >= 5) throw error;
    }
  }
}

/** 한 쪽(asis | tobe)의 문서마다 문단 · 줄을 읽어 온다 - 문단에 그 줄(대표 줄 포함)을 붙이고, 열쇠(key)는 문단 라벨(번호 없는 문단은 "(front)")이다 */
async function readSide(page, bundleId, side) {
  const documents = (await json(await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=${side}`))).documents;
  return documents.map((document) => ({
    ...document,
    paragraphs: document.paragraphs.map((paragraph) => ({ ...paragraph, key: paragraph.label !== "" ? paragraph.label : "(front)", lines: document.lines.filter((line) => line.paragraph_id === paragraph.id) })),
  }));
}
/** 문단 행 밑에 펼쳐지는 줄 - 대표 줄(문단 행이 그리는 줄)과 숨은 줄은 뺀다 */
const bodyLinesOf = (paragraph) => paragraph.lines.filter((line) => !line.is_head && !line.hidden);
/** 내용 줄 - 서버가 줄마다 보낸 is_content(오브젝트 문단이면 캡션 · 그림 · 표 자리 줄도) */
const contentLinesOf = (paragraph) => bodyLinesOf(paragraph).filter((line) => line.is_content);
/** 윗 문단 - 바로 앞 문단 가운데 level이 더 낮은 것(들여쓰기 나무의 부모) */
const parentOf = (document, paragraph) => document.paragraphs.slice(0, document.paragraphs.indexOf(paragraph)).findLast((other) => other.level < paragraph.level);
/** 매핑 읽기의 문단 상태 · 결과 미리보기 행이 가리키는 As-is 문단 id */
const stateId = (state) => state.paragraph_id ?? state.id;
const rowParagraphId = (row) => row.meta.paragraph_id; // To-be에만 있는 "-" 행은 null
/** 옛 경로 열쇠("ch1/1.1/A")로 To-be 문단 id를 찾아 쓴다 - Chapter n은 chn, 아래 문단은 그 라벨, 들여쓰기(level)로 경로를 짓는다 */
function buildNodeIds(document) {
  const ids = {};
  const stack = [];
  const part = (paragraph) => {
    const chapter = /^Chapter (\d+)$/.exec(paragraph.label);
    return chapter !== null ? `ch${chapter[1]}` : paragraph.label !== "" ? paragraph.label : paragraph.title;
  };
  // 숨은 문단(다른 언어 반쪽의 짝 등)은 나무에 서지 않는다 - 보이는 문단만 열쇠를 갖는다
  for (const paragraph of document.paragraphs.filter((item) => !item.hidden)) {
    while (stack.length > 0 && stack.at(-1).level >= paragraph.level) stack.pop();
    stack.push(paragraph);
    const path = stack.map(part).join("/");
    if (ids[path] === undefined) ids[path] = paragraph.id;
  }
  return ids;
}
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

/**
 * WI 글자 문단(A · B)을 위 단계 끝에 붙인다(Attach to paragraph above - 문단 조작 API, 매핑이 없어 확인 없이 쓰인다). 한 문단 모델에서 글자 행은
 * 제 문단이라, 옛 "단계 글 = 단계 줄 + 글자 행 줄" 자료(바뀌지 않음 · Batch의 같은 글)를 만들려면 붙인다 - backend test_exact_match의 데모 대조와 같은 길
 */
async function attachLetterRows(page, bundleId, paths) {
  for (const path of paths) {
    const wi = (await readSide(page, bundleId, "tobe")).find((document) => document.doc_no === "WI-QA-0201");
    const paragraph = wi.paragraphs.find((item) => item.id === buildNodeIds(wi)[path]);
    const revision = (await json(await callApi(page, "GET", `/bundles/${bundleId}/paragraphs?side=tobe`))).revision;
    // 갓 만든 묶음이라 지워질 매핑이 없다 - confirm은 그래도 싣는다(지울 것이 없으면 뜻이 없다)
    const response = await callApi(page, "POST", `/bundles/${bundleId}/paragraph-edits`, {
      devUser: "qa.member",
      data: { op: "attach_up", document_id: wi.id, line_ids: [paragraph.lines.at(-1).id], base_revision: revision, confirm: true },
    });
    check(`WI ${path} is attached to the step above`, response.status() === 200 && (await response.json()).applied === true, String(response.status()));
  }
}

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
    const asis = await readSide(page, bundleId, "asis");
    const tobe = await readSide(page, bundleId, "tobe");
    const wi = tobe.find((document) => document.doc_no === "WI-QA-0201");
    await run({
      bundleId,
      asis,
      tobe,
      // 한/영 연달아 문서의 문단 열쇠(라벨): (front) · 7.1 · 7.2 · 7.2.1 · 7.3 · 7.4 · 7.4.1 · 7.5(저울 점검 문서면 (front) · 7.1~7.5)
      // 보이는 문단만, 같은 열쇠면 앞 것(숨은 다른 언어 짝은 나무에 서지 않는다)
      groups: Object.fromEntries(asis[0].paragraphs.filter((paragraph) => !paragraph.hidden).reverse().map((paragraph) => [paragraph.key, paragraph])),
      order: asis.flatMap((document) => document.paragraphs.filter((paragraph) => !paragraph.hidden).map((paragraph) => paragraph.id)),
      nodes: buildNodeIds(wi),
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

const chipOf = (page, groupId) => page.locator(`[data-testid="assign-para-${groupId}-chip"]`);
/**
 * 그 묶음의 칩에 그 색이 서버 답까지 받아 들어올 때까지 기다린다(보낸 직후의 낙관 칩은 data-pending).
 * 줄의 칩은 첫 칩 하나와 +n이고(D8 - 첫 칩은 가장 중요한 것, No justification이 보낸 곳보다 앞), 첫 칩의 data-tones가 줄의 칩 전부다.
 * 미배정은 칩이 없다(D7) - 줄의 서버 상태가 unassigned이고 칩(기다리는 칩 포함)이 사라질 때까지
 */
const waitChip = (page, groupId, tone) =>
  tone === "unassigned"
    ? page.waitForFunction(
        (id) => document.querySelector(`[data-testid="assign-para-${id}"]`)?.dataset.state === "unassigned" && document.querySelector(`[data-testid="assign-para-${id}-chip"]`) === null,
        groupId,
        { timeout: T },
      )
    : page.locator(`[data-testid="assign-para-${groupId}-chip"][data-tones~="${tone}"]:not([data-pending])`).waitFor({ timeout: T });
/** 그 색의 칩 - 첫 칩이면 그것, 아니면 +n에 올려 연 팝오버 안의 칩(D8). 팝오버는 마우스가 +n 위에 있는 동안 열려 있다 */
const toneChipOf = async (page, groupId, tone = "node") => {
  const first = chipOf(page, groupId);
  if ((await first.getAttribute("data-tone")) === tone) return first;
  await page.locator(`[data-testid="assign-para-${groupId}-chip-more"]`).hover();
  return page.locator(`[data-testid^="assign-para-${groupId}-chip-pop-"][data-tone="${tone}"]`).first();
};
const nodeChipText = async (page, groupId) => (await toneChipOf(page, groupId)).innerText();
const cursorId = async (page) => Number((await page.locator('[data-testid^="assign-para-"][data-cursor]').getAttribute("data-testid")).replace("assign-para-", ""));
// 글쇠로 보내면 확정 표시로 잠깐(약 0.4초 - lib/advance-motion.ts ADVANCE_DWELL_MS) 머문 뒤 다음 미배정으로 간다 - 커서가 그 묶음에 설 때까지 기다린다
const waitCursor = (page, groupId) => page.locator(`[data-testid="assign-para-${groupId}"][data-cursor]`).waitFor({ timeout: T });
// 머묾(0.4초)이 지나고도 넉넉한 때 - 넘어가지 않았어야 할 때 기다린다
const ADVANCE_WAIT = 900;
/** 보낸 순간의 확정 표시 - 그 묶음 줄의 data-confirmed · ✓, 판의 data-advance, 커서가 아직 그 줄인가(한 번에 읽는다 - 머묾이 짧다) */
const readAdvanceMark = (page, groupId) =>
  page.evaluate((id) => {
    const row = document.querySelector(`[data-testid="assign-para-${id}"]`);
    return {
      confirmed: row?.hasAttribute("data-confirmed") ?? false,
      check: document.querySelector(`[data-testid="assign-para-${id}-confirmed"]`) !== null,
      advance: document.querySelector('[data-testid="assign-board"]')?.getAttribute("data-advance") ?? null,
      cursor: row?.hasAttribute("data-cursor") ?? false,
    };
  }, groupId);
const clickAsis = (page, groupId) => page.locator(`[data-testid="assign-para-${groupId}"] .tree-tx`).click();
const clickTobe = (page, nodeId) => page.locator(`[data-testid="assign-para-${nodeId}"] .tree-tx`).click();
// 옛 이름 "groups"로 부르면 문단 수 칸(assign-progress-paragraphs)을 읽는다
const count = async (page, key) => {
  const ids = [`assign-progress-${key === "groups" ? "paragraphs" : key}`];
  return Number((await page.locator(ids.map((id) => `[data-testid="${id}"] b`).join(", ")).first().innerText()).trim());
};
const readMappings = async (page, bundleId) => json(await callApi(page, "GET", `/bundles/${bundleId}/mappings`));
/** 상태 거름 걸기 - Unassigned는 As-is Tree 머리의 칩, 나머지는 ▾ 목록(사용자 결정 2026-12-11 Q3). "all"은 걸린 거름을 푼다 */
async function pickFilter(page, key) {
  if (key === "unassigned") return page.locator('[data-testid="assign-filter-unassigned"]').click();
  await page.locator('[data-testid="assign-filter-more"]').click();
  await page.locator(`[data-testid="assign-filter-${key}"]`).click();
}
/** 다음에 보낼 사유를 적는다 - ▾를 펴고(이미 펼쳐져 있으면 그대로) Edit 창에서 쓴다(사용자 결정 2026-12-11) */
async function writeNextJustification(page, text) {
  const toggle = page.locator('[data-testid="assign-extra-toggle"]');
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.locator('[data-testid="assign-extra-next-edit"]').click();
  await page.locator('[data-testid="assign-edit-justification"]').fill(text);
  await page.locator('[data-testid="assign-edit-save"]').click();
  await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached", timeout: T });
}
/** 묶음에서 그 문단의 카드(Excel 행) - 서버가 정한 것 그대로 */
const readCards = async (page, bundleId, groupId) => (await readMappings(page, bundleId)).paragraphs.find((state) => state.id === groupId).cards;

async function openAssign(page, bundleId) {
  await page.goto(`${BASE}/bundles/${bundleId}/assign`);
  await wait(page, "assign-board");
  await page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T });
}

/** 호버 연결(U9): 짚힌 줄 · 행 - 0.12초 머문 뒤 data-linked가 선다 */
const linkedOf = (page, testId) => page.locator(`[data-testid="${testId}"][data-linked]`);
const hoverRow = (page, groupId) => page.locator(`[data-testid="assign-para-${groupId}"] .tree-tx`).hover();
/** 판 밖(상단 막대 왼쪽 위)으로 - 짚기가 풀린다 */
const leaveBoard = (page) => page.mouse.move(0, 0);
/** 첫 칩이 보낸 곳인 묶음과 그 칩이 짚는 섹션(data-hv의 첫 id) */
async function pickSentGroup(page) {
  const chip = page.locator('[data-testid^="assign-para-"][data-testid$="-chip"][data-tone="node"][data-hv]').first();
  await chip.waitFor({ timeout: T });
  return { chip, groupId: Number((await chip.getAttribute("data-testid")).split("-")[2]), nodeId: Number((await chip.getAttribute("data-hv")).slice(2).split(",")[0]) };
}
/** 그 문단과 같은 As-is 문서의 다른 문단 - 커서를 두면 시트 · Preview가 그 문서를 보인다 */
async function findSibling(page, bundleId, groupId) {
  const documents = await readSide(page, bundleId, "asis");
  const document = documents.find((item) => item.paragraphs.some((group) => group.id === groupId));
  return { group: document.paragraphs.find((group) => group.id === groupId), other: document.paragraphs.find((group) => group.id !== groupId && !group.hidden) };
}

export async function run() {
  // 시드의 영어 묶음에는 데모 매핑이 있다(scripts.seed_v2_demo.seed_demo_mappings) - 읽기만 한다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the seeded English bundle shows its demo mappings", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const seeded = await readMappings(page, enBundleId);
    check("the strip shows the progress the server counted", (await count(page, "assigned")) === seeded.progress.assigned && (await count(page, "split")) === seeded.progress.split && seeded.progress.assigned === 4 && seeded.progress.split === 1, JSON.stringify(seeded.progress));
    // 줄의 칩 전부(+n 뒤 포함)는 첫 칩의 data-tones에 있다(D8, 사용자 결정 2026-12-05)
    const tones = await page.locator('[data-testid^="assign-para-"][data-testid$="-chip"]').evaluateAll((chips) => chips.flatMap((chip) => (chip.dataset.tones ?? "").split(" ")));
    // 미배정 묶음은 칩을 그리지 않는다(D7, 사용자 결정 2026-12-05) - 줄의 서버 상태(data-state)로 본다
    const bareUnassigned = await page.locator('[data-testid^="assign-para-"][data-state="unassigned"]').evaluateAll((rows) => rows.filter((row) => row.querySelector('[data-testid$="-chip"]') === null).length);
    check("the chips show assigned, split and deleted groups, unassigned groups show no chip", ["node", "split", "deleted"].every((tone) => tones.includes(tone)) && !tones.includes("unassigned") && bareUnassigned > 0, JSON.stringify({ tones, bareUnassigned }));
    // 두 섹션으로 간 묶음은 보낸 곳 칩이 "첫 섹션 +1" - 그 칩이 +n 뒤에 있으면 팝오버를 열어 읽는다
    const sentIds = await page.locator('[data-testid^="assign-para-"][data-testid$="-chip"][data-tones~="node"]').evaluateAll((chips) => chips.map((chip) => Number(chip.dataset.testid.split("-")[2])));
    const sentTexts = [];
    for (const id of sentIds) sentTexts.push((await nodeChipText(page, id)).replace(/\s+/g, ""));
    await page.mouse.move(0, 0);
    check("one group goes to two sections", sentTexts.filter((text) => text.includes("+1")).length === 1, JSON.stringify(sentTexts));
    check("both Trees, the right column and the help are there", (await page.locator('[data-testid="assign-asis"]').count()) === 1 && (await page.locator('[data-testid="assign-panel"]').count()) === 1 && (await page.locator('[data-testid="assign-tobe"]').count()) === 1 && (await page.locator('[data-testid="assign-help"]').count()) === 1);
    await page.keyboard.press("j");
    check("J picks the first group", (await page.locator('[data-testid^="assign-para-"][data-cursor]').count()) === 1 && (await page.locator('[data-testid="assign-panel-head"]').count()) === 1);
    await page.keyboard.press("?");
    await wait(page, "assign-help-keys");
    check("the help lists the keys of the table", (await getText(page, "assign-help-keys")).includes("Ctrl+Enter"));
    await page.keyboard.press("?");
    await takeShot("assign-seeded.png");
    // 띠의 Export 단추는 없다 - 단계 띠의 Export로 간다(사용자 결정 2026-12-11 Q1)
    // 배지가 있으면 메뉴가 열린다 - Open Export(사용자 요청 2026-12-11)
    await page.locator('[data-testid="stage-nav-export"]').click();
    if ((await page.locator('[data-testid="stage-nav-export-badge"]').count()) > 0) await page.locator('[data-testid="stage-nav-export-menu-open"]').click();
    await page.waitForURL(/\/bundles\/\d+\/export$/, { timeout: T });
    check("the stage strip's Export goes to the Export step", true);
  });

  // 바닥 시트의 칸에서 쓰기(사용자 결정 2026-12-29) - 쓴 글은 Undo로 되돌려 시드의 매핑을 그대로 둔다
  await runStep("assign: a cell of the bottom sheet is written in place - the Tree picks that row, Enter saves, Undo takes it back", {}, async ({ page, takeShot }) => {
    const readRows = async () => (await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`))).sheets[0].rows;
    const row = (await readRows()).find((item) => (item.meta?.missing_cols.length ?? 0) > 0 && item.meta.paragraph_id !== null);
    const { paragraph_id: paragraphId, card_id: cardId, missing_cols: missing } = row.meta;
    await openAssign(page, enBundleId);
    await page.keyboard.press("j"); // 다른 문단에 커서를 둔 채 - 칸을 누르면 그 행의 문단으로 간다
    await page.keyboard.press("Space");
    await page.locator('[data-testid="assign-sheet-result-sheet"] tbody tr').first().waitFor({ timeout: T });
    const cell = page.locator(`[data-testid="assign-sheet-result-sheet"] tr[data-hv="g:${paragraphId}"] td[data-edit]:has(.sv-todo)`).first();
    if ((await cell.count()) === 0) {
      await page.keyboard.press("Escape");
      await page.locator(`[data-testid="assign-para-${paragraphId}"]`).click();
      await page.keyboard.press("Space");
    }
    await cell.click({ position: { x: 6, y: 6 } });
    check("clicking the cell itself opens nothing - the table is for dragging", (await page.locator('[data-testid="sheet-cell-input"]').count()) === 0 && (await cell.evaluate((el) => getComputedStyle(el).cursor)) === "grab");
    await cell.locator('[data-testid*="-edit-"]').click();
    await wait(page, "sheet-cell-input");
    check("the Tree picks the row being written", (await cursorId(page)) === paragraphId, String(paragraphId));
    await page.keyboard.type("Smoke text j k m.");
    await takeShot("assign-sheet-write.png");
    check("typing letters and spaces stays in the cell", (await page.locator('[data-testid="sheet-cell-input"]').inputValue()) === "Smoke text j k m." && (await page.locator('[data-testid="assign-sheet"]').getAttribute("data-tab")) === "result");
    const [saved] = await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.keyboard.press("Enter")]);
    check("Enter saves through the write line", saved.status() === 200, String(saved.status()));
    const readMissing = async () => (await readRows()).find((item) => item.meta?.card_id === cardId).meta.missing_cols.length;
    check("the cell is filled on the server", (await readMissing()) === missing.length - 1);
    await page.keyboard.press("Escape");
    const [undone] = await Promise.all([page.waitForResponse((response) => response.url().includes("/undo"), { timeout: T }), page.locator(".toast-action").last().click()]);
    check("Undo takes the text back", undone.status() === 200 && (await readMissing()) === missing.length, String(undone.status()));
  });

  // 바닥 시트의 빈 칸에서 누른 Ctrl+Z(2026-12-30) - 마지막 쓰기가 Tree의 보내기면 그것을 되돌리지 않는다. 칸 저장이 마지막이면 그 저장을 되돌린다
  await runStep("assign: Ctrl+Z in an untouched cell of the bottom sheet takes back what the sheet saved, never a send", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      const send = async (key, nodeId) => {
        await clickAsis(page, groups[key].id);
        await clickTobe(page, nodeId);
        await page.locator('[data-testid="assign-do-assign"]').click();
        await waitChip(page, groups[key].id, "node");
      };
      const openCell = async () => {
        const cell = page.locator(`[data-testid="assign-sheet-result-sheet"] tr[data-hv="g:${groups["7.1"].id}"] td[data-edit]`).last();
        await cell.hover();
        await cell.locator('[data-testid*="-edit-"]').click();
        await wait(page, "sheet-cell-input");
      };
      const readText = async () => (await readCards(page, bundleId, groups["7.1"].id))[0].justification;
      await openAssign(page, bundleId);
      await send("7.1", nodes["ch1/1.1"]);
      const before = await readText();
      await clickAsis(page, groups["7.1"].id);
      await page.keyboard.press("Space");
      await openCell();
      await page.keyboard.type(" Smoke text.");
      await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.keyboard.press("Enter")]);
      const written = await readText();
      check("the cell is saved", written !== before, written);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-sheet"]').waitFor({ state: "detached", timeout: T });
      await send("7.2", nodes["ch3"]);

      await clickAsis(page, groups["7.1"].id);
      await page.keyboard.press("Space");
      await openCell();
      const nRows = (await readMappings(page, bundleId)).rows.length;
      let undos = 0;
      page.on("request", (request) => (undos += request.url().includes("/undo") ? 1 : 0));
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(500);
      check("the send stays and nothing is undone", undos === 0 && nRows === 2 && (await readMappings(page, bundleId)).rows.length === nRows && (await readText()) === written, String(undos));
      check("the cell stays open", (await page.locator('[data-testid="sheet-cell-input"]').count()) === 1);

      await page.keyboard.type(" Again.");
      await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.keyboard.press("Enter")]);
      if ((await page.locator('[data-testid="sheet-cell-input"]').count()) === 0) await openCell(); // 마지막 행이면 닫혀 있다
      await Promise.all([page.waitForResponse((response) => response.url().includes("/undo"), { timeout: T }), page.keyboard.press("Control+z")]);
      check("after a save in the sheet Ctrl+Z takes that save back", (await readText()) === written, await readText());
    });
  });

  // 바닥 시트의 Step No. 줄여 쓰기(사용자 결정 2026-12-30) - Undo로 되돌려 시드의 매핑을 그대로 둔다
  await runStep("assign: a Step No. of the bottom sheet is written shorter through the write line - Esc closes only the window, Undo takes it back", {}, async ({ page, takeShot }) => {
    const readPlaces = async () => (await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`))).sheets[0].rows.flatMap((row) => (row.meta?.groups ?? []).flatMap((group) => group.steps.flatMap((step) => step.places.map((place) => ({ ...place, paragraphId: row.meta.paragraph_id })))));
    const target = (await readPlaces()).find((place) => place.card_id !== null && place.rules[1] > 0 && place.paragraphId !== null);
    const readLevel = async () => (await readPlaces()).find((place) => place.card_id === target.card_id).level;
    await openAssign(page, enBundleId);
    await page.locator(`[data-testid="assign-para-${target.paragraphId}"]`).click();
    await page.keyboard.press("Space");
    const pill = page.locator(`[data-testid="assign-sheet-result-sheet"] tr[data-hv="g:${target.paragraphId}"] [data-pill]`, { hasText: target.levels[0] }).first();
    await pill.click();
    await wait(page, "step-window");
    await takeShot("assign-sheet-step.png");
    await page.keyboard.press("Escape");
    check("Esc closes the window and keeps the sheet", (await page.locator('[data-testid="step-window"]').count()) === 0 && (await page.locator('[data-testid="assign-sheet"]').count()) === 1);
    await pill.click();
    const [saved] = await Promise.all([page.waitForResponse((response) => response.url().includes("/mappings/save"), { timeout: T }), page.locator(`[data-testid="step-window-level-${target.rules[1]}"]`).click()]);
    check("the level is saved", saved.status() === 200 && (await readLevel()) === target.rules[1], String(saved.status()));
    const [undone] = await Promise.all([page.waitForResponse((response) => response.url().includes("/undo"), { timeout: T }), page.locator(".toast-action").last().click()]);
    check("Undo takes the level back", undone.status() === 200 && (await readLevel()) === 0, String(undone.status()));
  });

  // 바닥 시트(D23): 읽기만 한다 - 시드 묶음을 그대로 쓴다(시드 지문을 바꾸지 않는다)
  await runStep("assign: the bottom sheet - a Space tap keeps Result preview, M turns to Match, Esc closes, holding Space only peeks", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const sheet = page.locator('[data-testid="assign-sheet"]');
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const asisDocs = (await readSide(page, enBundleId, "asis"));
    /** 그 묶음이 든 As-is 문서의 결과 행 수와 그 묶음의 행 수 - 서버 미리보기 첫 시트에서 센다 */
    const expectRows = (groupId) => {
      const doc = asisDocs.find((item) => item.paragraphs.some((group) => group.id === groupId));
      const ids = new Set(doc.paragraphs.map((group) => group.id));
      const rows = preview.sheets[0].rows.filter((row) => row.meta !== null);
      return { doc, inDoc: rows.filter((row) => ids.has(rowParagraphId(row))).length, strong: rows.filter((row) => rowParagraphId(row) === groupId).length };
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
    const cursorRow = page.locator(`[data-testid="assign-para-${await cursorId(page)}"]`);
    // 앞 문단의 줄이 닫히는 움직임(약 160ms)이 끝난 자리를 본다 - 움직임이 남은 동안의 자리는 실행마다 다르다
    await page.waitForFunction(() => document.querySelector('[data-testid="assign-asis-list"]').getAnimations({ subtree: true }).every((animation) => animation.playState !== "running"), null, { timeout: T });
    const rowBox = await cursorRow.boundingBox();
    const sheetTop = (await sheet.boundingBox()).y;
    check("the cursor row stays above the open sheet", rowBox !== null && rowBox.y + rowBox.height <= sheetTop + 1, JSON.stringify({ rowBottom: rowBox && rowBox.y + rowBox.height, sheetTop }));

    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    const doc = expectRows(await cursorId(page)).doc;
    check("M turns the open sheet to Match", (await sheet.getAttribute("data-tab")) === "match" && (await sheet.getAttribute("data-state")) === "kept");
    check("Match starts one row group per paragraph of the document", (await page.locator('[data-testid="assign-sheet-match"] tr[data-group-start]:not([data-more])').count()) === doc.paragraphs.length, String(doc.paragraphs.length));
    const states = (await readMappings(page, enBundleId)).paragraphs;
    // 행 = 서버 카드(= Excel 행) - 덜 보낸 줄이 있는 문단(Partial)은 그 줄 덩어리 행이 더 붙는다
    const docStates = doc.paragraphs.map((group) => states.find((item) => stateId(item) === group.id));
    const rowsOf = await page.locator('[data-testid="assign-sheet-match"] tbody tr').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-hv")));
    const wantRows = docStates.map((item) => (item === undefined || item.state === "partial" ? null : Math.max(1, item.cards.length)));
    const gotRows = doc.paragraphs.map((group) => rowsOf.filter((hv) => hv === `g:${group.id}`).length);
    check("Match has one line per card of each paragraph", wantRows.every((want, at) => (want === null ? gotRows[at] >= 1 : gotRows[at] === want)), JSON.stringify({ wantRows, gotRows }));
    const ownCards = docStates.flatMap((item) => (item?.cards ?? []).filter((card) => card.editable));
    const marks = (suffix) => page.locator(`[data-testid="assign-sheet-match"] [data-testid$="${suffix}"]`).count();
    check("each own card shows its Same text · Changed", (await marks("-state")) === ownCards.filter((card) => card.state !== null).length, String(ownCards.length));
    // 점은 행에 하나 - 한 행에 모인 카드(row_id)는 결과 표처럼 이은 글로 본다
    const rowCards = [...new Set(ownCards.map((card) => card.row_id))].map((id) => ownCards.filter((card) => card.row_id === id));
    const lacks = (cards, flag, isWritten) => cards.some((card) => card[flag]) && !cards.some(isWritten);
    const wantDots = rowCards.filter((cards) => lacks(cards, "no_change_summary", (card) => card.change_summary !== null) || lacks(cards, "no_justification", (card) => card.justification !== "")).length;
    check("each row with an empty field has one orange dot", (await marks("-todo")) === wantDots, String(wantDots));
    const unsent = doc.paragraphs.find((group) => states.find((state) => stateId(state) === group.id)?.state === "unassigned");
    if (unsent !== undefined) check("a group not sent has a blank To-be side, as in the Result preview", (await page.locator(`[data-testid="assign-sheet-match-${unsent.id}"] td[data-band="tobe"]`).allInnerTexts()).every((text) => text.trim() === ""), await getText(page, `assign-sheet-match-${unsent.id}`));
    // 오른쪽 단추 메뉴 - 결과 표와 같은 것
    await page.locator(`[data-testid="assign-sheet-match-${doc.paragraphs[0].id}"] td[data-c="1"]`).click({ button: "right" });
    await wait(page, `assign-sheet-match-menu-asis-${doc.paragraphs[0].id}`);
    await page.keyboard.press("Escape");
    check("Esc closes the Match menu and keeps the sheet", (await page.locator('[data-testid="assign-sheet-match-menu"]').count()) === 0 && (await sheet.count()) === 1);
    await takeShot("assign-sheet-match.png");

    const target = doc.paragraphs[0].id;
    await page.locator(`[data-testid="assign-sheet-match-${target}"] td[data-c="1"]`).click();
    check("a Match row moves the cursor", (await cursorId(page)) === target, String(await cursorId(page)));
    const section = page.locator('[data-testid^="assign-sheet-match-"][data-testid*="-target-"]').first();
    if ((await section.count()) > 0) {
      const nodeId = (await section.getAttribute("data-testid")).split("-target-")[1];
      await section.click();
      await page.locator(`[data-testid="assign-para-${nodeId}"][data-picked]`).waitFor({ timeout: T });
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

  // 문단 탭(사용자 요청 2026-12-07, 두 쪽 v3 스텝 6) - 커서 문단이 든 문서의 문단 Excel 줄을 읽기만, 칸 넷 · 숨은 줄 없음 · 커서 문단 진하게.
  // As-is · To-be 바꾸기로 To-be 문서(고른 To-be 문단이 없으면 첫 문서)를 같은 칸으로 본다
  await runStep("assign: the bottom sheet's Paragraphs tab shows the cursor document's lines without hidden ones, and the same columns for To-be", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const sheet = page.locator('[data-testid="assign-sheet"]');
    await page.keyboard.press("j");
    const cursor = await cursorId(page);
    const asisDocs = (await readSide(page, enBundleId, "asis"));
    const doc = asisDocs.find((item) => item.paragraphs.some((group) => group.id === cursor));
    const served = await json(await callApi(page, "GET", `/bundles/${enBundleId}/paragraph-sheet?side=asis&document_id=${doc.id}`));
    await page.keyboard.press("Space");
    await wait(page, "assign-sheet");
    await page.locator('[data-testid="assign-sheet-tab-paragraphs"]').click();
    await page.locator('[data-testid="assign-sheet-paragraphs-sheet"] tbody tr').first().waitFor({ timeout: T });
    check("the paragraphs tab keeps the sheet open on that tab", (await sheet.getAttribute("data-tab")) === "paragraphs" && (await sheet.getAttribute("data-state")) === "kept");
    const headers = await page.locator('[data-testid="assign-sheet-paragraphs-headers"] th').allInnerTexts();
    check("the tab shows Paragraph, Section No., Text and Lang only", headers.join("|") === "Paragraph|Section No.|Text|Lang", headers.join("|"));
    check("the tab names the cursor's document", (await getText(page, "assign-sheet-scope")).includes(doc.doc_no || doc.title), await getText(page, "assign-sheet-scope"));
    check("the rows are the server's paragraph lines, every one in a paragraph (hidden lines left out)", served.rows.length > 0 && served.rows.every((row) => row.meta !== null) && (await page.locator('[data-testid^="assign-sheet-paragraphs-row-"]').count()) === served.rows.length, String(served.rows.length));
    const strongOf = (groupId) => served.rows.filter((row) => rowParagraphId(row) === groupId).length;
    const strong = () => page.locator('[data-testid^="assign-sheet-paragraphs-row-"][data-cur]').count();
    check("the cursor group's lines are strong", (await strong()) === strongOf(cursor) && strongOf(cursor) > 0, String(strongOf(cursor)));
    await page.keyboard.press("j");
    const next = await cursorId(page);
    if (doc.paragraphs.some((group) => group.id === next)) check("the strong lines follow J", (await strong()) === strongOf(next), `${cursor} → ${next}`);
    await takeShot("assign-sheet-paragraphs.png");
    // Download Excel - 그 문서의 문단 Excel 파일(사용자 요청 2026-12-07)
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: T }), page.locator('[data-testid="assign-sheet-paragraphs-download"]').click()]);
    check("the paragraphs tab downloads that document's paragraph Excel", download.suggestedFilename().endsWith(".xlsx"), download.suggestedFilename());
    // To-be 쪽 - 같은 칸 넷, 서버의 To-be 문단 시트 행 그대로
    const [firstTobe] = await readSide(page, enBundleId, "tobe");
    const tobeServed = await json(await callApi(page, "GET", `/bundles/${enBundleId}/paragraph-sheet?side=tobe&document_id=${firstTobe.id}`));
    await page.locator('[data-testid="assign-sheet-paragraphs-side-tobe"]').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="assign-sheet-paragraphs-row-"]').length === n, tobeServed.rows.length, { timeout: T });
    const tobeHeaders = await page.locator('[data-testid="assign-sheet-paragraphs-headers"] th').allInnerTexts();
    check("the To-be side has the same four columns and names the To-be document", tobeHeaders.join("|") === "Paragraph|Section No.|Text|Lang" && (await getText(page, "assign-sheet-scope")).includes(firstTobe.doc_no || firstTobe.title), `${tobeHeaders.join("|")} · ${await getText(page, "assign-sheet-scope")}`);
    check("the side switch says To-be", (await page.locator('[data-testid="assign-sheet-paragraphs-side-tobe"]').getAttribute("aria-pressed")) === "true");
    await page.locator('[data-testid="assign-sheet-paragraphs-side-asis"]').click();
    await page.keyboard.press("Space");
    check("Space on the paragraphs tab turns to the Result preview", (await sheet.getAttribute("data-tab")) === "result");
    // A - 다른 탭에서는 문단 탭으로, 보던 중이면 닫는다(M과 같은 여닫기)
    await page.keyboard.press("a");
    check("A turns to the Paragraphs tab", (await sheet.getAttribute("data-tab")) === "paragraphs");
    await page.keyboard.press("a");
    await sheet.waitFor({ state: "detached", timeout: T });
    check("A again closes the sheet", (await sheet.count()) === 0);
  });

  // Tree 줄(D3~D6 · D10): 읽기만 한다 - 한/영 연달아 문서의 7.2 아래 7.2.1, 두 번째 As-is 문서 앞의 띠
  await runStep("assign: tree rows indent, fold, open lines with the arrows, 2L / 1L", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, asis, groups }) => {
      await openAssign(page, bundleId);
      const rowOf = (groupId) => page.locator(`[data-testid="assign-para-${groupId}"]`);
      const textX = async (groupId) => (await rowOf(groupId).locator(".tree-tx").boundingBox()).x;
      check("the panels are named As-is Tree and To-be Tree", (await page.locator('[data-testid="assign-asis"] .tree-title').innerText()) === "As-is Tree" && (await page.locator('[data-testid="assign-tobe"] .tree-title').innerText()) === "To-be Tree");
      const height = (await rowOf(groups["7.1"].id).boundingBox()).height;
      check("a one-line row is 28px", height >= 28 && height <= 29, String(height));
      // 들여쓰기 칸(첫 칸)의 폭을 잰다 - 번호 칸은 44px 아래로 줄지 않아 7.2.1과 7.3의 글 x도 들여쓰기만큼 다르다
      const indent = await rowOf(groups["7.2.1"].id).evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(" ")[0]);
      check("7.2.1 is indented one step under 7.2", indent === "14px" && (await textX(groups["7.2.1"].id)) > (await textX(groups["7.3"].id)), indent);
      check("a document after the first has the band before its head", await page.locator(`[data-testid="assign-doc-${asis[1].id}"]`).evaluate((head) => head.previousElementSibling?.classList.contains("tree-gap") === true));

      await page.locator(`[data-testid="assign-para-${groups["7.2"].id}-fold"]`).click();
      // 접기는 닫히는 움직임(약 0.16초, P3) 뒤에 줄이 빠진다 - 빠질 때까지 다시 읽는다
      check("the chevron of 7.2 folds 7.2.1 away", (await readUntil(() => rowOf(groups["7.2.1"].id).count(), (n) => n === 0)) === 0);
      await page.locator(`[data-testid="assign-para-${groups["7.2"].id}-fold"]`).click();
      await rowOf(groups["7.2.1"].id).waitFor({ timeout: T });

      // 고르면 그 묶음의 줄이 저절로 열린다(사용자 요청 2026-12-05 P3 - 전에는 →로 열었다. →는 연 줄을 남기는 글쇠가 됐다)
      await clickAsis(page, groups["7.3"].id);
      await wait(page, `assign-para-${groups["7.3"].id}-lines`);
      check("picking the group opens its lines by itself", true);
      await page.keyboard.press("ArrowLeft");
      check("← closes them", (await readUntil(() => page.locator(`[data-testid="assign-para-${groups["7.3"].id}-lines"]`).count(), (n) => n === 0)) === 0);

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
      const tobe = await readSide(page, bundleId, "tobe");
      const sop = tobe.find((document) => document.doc_no === "SOP-QA-0101");
      const sections = sop?.paragraphs ?? [];
      const leveling = sections.find((node) => node.title === "Leveling");
      const procedure = leveling === undefined ? undefined : parentOf(sop, leveling);
      const procedures = procedure === undefined ? undefined : parentOf(sop, procedure);
      const relationships = sections.find((node) => node.title === "Document Relationships");
      const related = sections.find((node) => relationships !== undefined && parentOf(sop, node)?.id === relationships.id);
      check("the synthetic SOP has Procedures › Procedure 1 › Leveling and another branch with a section", procedures !== undefined && related !== undefined, JSON.stringify({ leveling: leveling?.id, procedure: procedure?.id, procedures: procedures?.id, related: related?.id }));
      if (procedures === undefined || related === undefined) return;
      await openAssign(page, bundleId);
      const groupRow = (groupId) => page.locator(`[data-testid="assign-para-${groupId}"]`);
      const nodeRow = (nodeId) => page.locator(`[data-testid="assign-para-${nodeId}"]`);
      // 접기는 닫히는 움직임 뒤에 줄이 빠진다
      const isGone = async (row) => (await readUntil(() => row.count(), (n) => n === 0)) === 0;

      await page.locator(`[data-testid="assign-para-${groups["7.2"].id}-fold"]`).click();
      await page.locator(`[data-testid="assign-para-${groups["7.4"].id}-fold"]`).click();
      check("the chevrons fold 7.2.1 and 7.4.1 away", (await isGone(groupRow(groups["7.2.1"].id))) && (await isGone(groupRow(groups["7.4.1"].id))));
      await clickAsis(page, groups["7.2"].id);
      await groupRow(groups["7.2.1"].id).waitFor({ timeout: T });
      check(
        "picking the folded 7.2 shows 7.2.1, the folded 7.4 stays as it was",
        (await groupRow(groups["7.4.1"].id).count()) === 0 && (await page.locator(`[data-testid="assign-para-${groups["7.4"].id}-fold"]`).getAttribute("aria-expanded")) === "false",
      );

      await page.locator(`[data-testid="assign-para-${procedure.id}-fold"]`).click();
      check("the chevron of Procedure 1 folds Leveling away", await isGone(nodeRow(leveling.id)));
      await page.locator(`[data-testid="assign-para-${procedures.id}-fold"]`).click();
      await page.locator(`[data-testid="assign-para-${relationships.id}-fold"]`).click();
      check("the chevrons fold Procedures and the other branch", (await isGone(nodeRow(procedure.id))) && (await isGone(nodeRow(related.id))));
      await clickTobe(page, procedures.id);
      await nodeRow(leveling.id).waitFor({ timeout: T });
      check("picking the folded Procedures shows down to its grandchild Leveling", (await nodeRow(procedure.id).count()) === 1 && (await nodeRow(procedures.id).getAttribute("data-picked")) === "");
      check("the other branch stays folded", (await nodeRow(related.id).count()) === 0);
      // 사람이 다시 접으면 다시 고를 때까지 접힌 채다
      await page.locator(`[data-testid="assign-para-${procedures.id}-fold"]`).click();
      check("folding the picked section again keeps it folded", (await isGone(nodeRow(procedure.id))) && (await nodeRow(procedures.id).getAttribute("data-picked")) === "");
    });
  });

  // 고르면 내용이 열린다(P3 드릴인 · 아코디언): Tree마다 저절로 연 것은 하나 - 다음 줄을 고르면 앞 것은 닫히고, →로 연 것은 남고, ←로 닫은 것은 다시 고를 때까지 닫힌 채
  await runStep("assign: picking a row opens its content, the next pick closes it, → keeps it", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      const linesOf = (groupId) => page.locator(`[data-testid="assign-para-${groupId}-lines"]`);
      const textOf = (nodeId) => page.locator(`[data-testid="assign-para-${nodeId}-lines"]`);
      // 닫기는 닫히는 움직임(약 0.16초) 뒤에 빠진다
      const isGone = async (locator) => (await readUntil(() => locator.count(), (n) => n === 0)) === 0;
      // 닫히는 움직임보다 길게 기다린 뒤 남았는지 본다
      const settle = () => page.waitForTimeout(500);

      await clickAsis(page, groups["7.1"].id);
      await linesOf(groups["7.1"].id).waitFor({ timeout: T });
      await settle();
      // 새것이 펼쳐진 뒤에 앞 것이 접힌다(사용자 요청 2026-12-30) - 두 글 덩이의 보이는 높이가 바뀐 때를 적는다
      await page.evaluate(([oldId, newId]) => {
        const read = (id) => {
          const el = document.querySelector(`[data-testid="assign-para-${id}-lines"]`);
          return el === null ? 0 : Math.round(el.getBoundingClientRect().height + (Number.parseFloat(getComputedStyle(el).marginBottom) || 0));
        };
        const last = { old: read(oldId), new: read(newId) };
        const seen = { opened: 0, closing: 0 };
        window.sopaSmokeFold = seen;
        const startedAt = performance.now();
        const step = () => {
          const at = performance.now() - startedAt;
          const now = { old: read(oldId), new: read(newId) };
          if (now.new !== last.new) seen.opened = at;
          if (now.old !== last.old && seen.closing === 0) seen.closing = at;
          Object.assign(last, now);
          if (at < 2000) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }, [groups["7.1"].id, groups["7.3"].id]);
      await clickAsis(page, groups["7.3"].id);
      await linesOf(groups["7.3"].id).waitFor({ timeout: T });
      check("picking 7.3 opens its lines and closes the lines 7.1 opened by itself", await isGone(linesOf(groups["7.1"].id)));
      const fold = await page.evaluate(() => window.sopaSmokeFold);
      check("the lines of 7.1 close only after the lines of 7.3 have opened", fold.opened > 0 && fold.closing > fold.opened, JSON.stringify(fold));
      await page.keyboard.press("ArrowRight");
      await clickAsis(page, groups["7.5"].id);
      await linesOf(groups["7.5"].id).waitFor({ timeout: T });
      await settle();
      check("the lines kept with → stay open when another group is picked", (await linesOf(groups["7.3"].id).count()) === 1);
      await page.keyboard.press("ArrowLeft");
      check("← closes the picked group's lines", await isGone(linesOf(groups["7.5"].id)));
      await settle();
      check("a group closed with ← stays closed until it is picked again", (await linesOf(groups["7.5"].id).count()) === 0);
      await clickAsis(page, groups["7.5"].id);
      await linesOf(groups["7.5"].id).waitFor({ timeout: T });

      await clickTobe(page, nodes["ch1/1.1"]);
      await textOf(nodes["ch1/1.1"]).waitFor({ timeout: T });
      await clickTobe(page, nodes["ch1/1.2"]);
      await textOf(nodes["ch1/1.2"]).waitFor({ timeout: T });
      check("picking another section opens its text and closes the text the first one opened by itself", await isGone(textOf(nodes["ch1/1.1"])));
      check("the To-be pick leaves the As-is lines as they were", (await linesOf(groups["7.5"].id).count()) === 1 && (await linesOf(groups["7.3"].id).count()) === 1);
    });
  });

  await runStep("assign: a Shift press on a Tree row only picks - no text selection and no drag card", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const rows = [page.locator(`[data-testid="assign-para-${groups["7.3"].id}"]`), page.locator('.asg-para[data-side="tobe"]').first()];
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
    const asis = (await readSide(page, enBundleId, "asis"));
    const groupById = new Map(asis.flatMap((document) => document.paragraphs.map((group) => [group.id, group])));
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
    const keys = await page.locator(".asg-para[data-side='asis'] .tree-no").allTextContents();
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
        painted: await page.locator(".asg-para[data-side='asis'] mark.tree-mark[data-kind=\"exact\"]").count(),
        gaps: await gaps.count(),
      }),
      (value) => value.exact >= 1 && value.painted >= 1 && value.gaps >= 1,
    );
    check("a group number is found as Exact and painted strongly", found.exact >= 1 && found.painted >= 1, JSON.stringify({ key, ...found }));
    check("the rows that do not match fold into ⋯ n hidden rows", found.gaps >= 1);
    await input.press("Enter");
    await page.locator(".asg-para[data-side='asis'][data-cursor]").waitFor({ timeout: T });
    const cursorTone = await readUntil(() => page.locator(".asg-para[data-side='asis'][data-cursor]").getAttribute("data-tone"), (tone) => tone === "match");
    check("Enter moves the cursor to the first Exact hit", cursorTone === "match");

    const firstGap = gaps.first();
    const gapId = await firstGap.getAttribute("data-testid");
    // 틈에 머물면 숨은 문단(번호 · 제목)이 툴팁으로 뜬다 - 스치기만 해서는 뜨지 않는다(사용자 2026-12-14)
    const nHidden = Number(await firstGap.getAttribute("data-count"));
    const tip = page.locator('[data-testid="paper-tip"]');
    await firstGap.hover();
    await page.waitForTimeout(250);
    check("a gap row's preview does not show on a pass", (await tip.count()) === 0);
    const preview = await readUntil(async () => ((await tip.count()) === 1 ? await tip.innerText() : ""), (text) => text !== "");
    // 보이는 줄에 붙은 끝만 - 두 줄 사이면 앞 · 뒤 2개씩, 문서 끝이면 그쪽 3개, 사이에 빠진 수는 "⋯ n more" 한 줄
    const previewRows = preview.split("\n");
    check("resting on a gap row shows only the hidden paragraphs next to the shown rows, one per line", previewRows.length <= 5 && previewRows.length >= Math.min(nHidden, 3) && (nHidden <= 3 || previewRows.some((row) => /^⋯ \d+ more$/.test(row))), JSON.stringify({ nHidden, preview }));
    // 한 번 누르면 줄 안에 안내만, 두 번 누르면 펼치고 그 자리에 다시 숨기는 줄이 남는다(사용자 요청 2026-12-30)
    await firstGap.click();
    await wait(page, "tree-skip-hint");
    check("one click on a gap row only says to double-click", (await page.locator('[data-tone="opened"]').count()) === 0 && (await page.locator(`[data-testid="${gapId}"]`).count()) === 1);
    await page.waitForTimeout(600); // 앞 누르기와 이어져 세 번 누르기가 되지 않게
    await firstGap.dblclick();
    await page.locator(`[data-testid="${gapId}"]`).waitFor({ state: "detached", timeout: T });
    check("a double-click opens only its place", (await page.locator('[data-tone="opened"]').count()) >= 1, String(gapId));
    const openedRow = page.locator(`[data-testid="${String(gapId).replace("-gap-", "-opened-")}"]`);
    check("the opened place keeps a line that says how many it shows", Number(await openedRow.getAttribute("data-count")) === nHidden, String(nHidden));
    await page.waitForTimeout(600);
    await openedRow.dblclick();
    await page.locator(`[data-testid="${gapId}"]`).waitFor({ timeout: T });
    check("a double-click on that line hides them again", (await page.locator('[data-tone="opened"]').count()) === 0);

    await input.focus();
    await input.press("Escape");
    const gapsLeft = await readUntil(() => gaps.count(), (count) => count === 0);
    check("Esc clears the find bar and the Trees show every row again", (await input.inputValue()) === "" && gapsLeft === 0);

    // 걸린 거름은 칩에만 보인다(찾기 줄 알약은 뺐다 - 사용자 2026-12-13 F2), 걸린 칩을 다시 누르면 풀린다
    const chip = page.locator('[data-testid="assign-filter-unassigned"]');
    await chip.click();
    const pressedOn = await readUntil(() => chip.getAttribute("aria-pressed"), (value) => value === "true");
    check("a filter chip is the only mark of the filter - no pill in the find bar", pressedOn === "true" && (await page.locator('[data-testid="assign-search-filter"]').count()) === 0, String(pressedOn));
    await chip.click();
    const pressedOff = await readUntil(() => chip.getAttribute("aria-pressed"), (value) => value === "false");
    check("the pressed chip clears the filter", pressedOff === "false" && (await page.locator('[data-testid="assign-filter-more"]').getAttribute("data-filter")) === "all", String(pressedOff));
  });

  // To-be의 Unassigned 거름(사용자 결정 2026-12-30) - 서버의 남은 것만 남기고, 고른 As-is가 간 곳은 거름 밖이어도 흐리게 함께 보인다
  await runStep("assign: To-be Unassigned leaves the To-be paragraphs nothing came to, and keeps the place the picked As-is went to in view", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, tobe, groups, nodes }) => {
      const readLeft = async () => (await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only`))).remaining.map((item) => item.paragraph_id);
      const before = await readLeft();
      // 7.3의 줄 하나와 글이 같은 끝 문단 - 받으면 새 줄이 남지 않아 거름에서 빠진다(글이 다르면 새 줄이 있는 문단으로 남는다)
      const target = tobe[0].paragraphs.find((item) => item.title.startsWith("Write the displayed value"));
      check("the To-be step the As-is copied is still not mapped", target !== undefined && before.includes(target.id));
      await openAssign(page, bundleId);
      const chip = page.locator('[data-testid="assign-filter-tobe-unassigned"]');
      const readCount = async () => Number((await chip.innerText()).replace(/\D/g, ""));
      const counted = await readUntil(readCount, (value) => value === before.length);
      check("the chip counts what the server left", counted === before.length, `${counted} / ${before.length}`);
      const row = page.locator(`[data-testid="assign-para-${target.id}"]`);
      await chip.click();
      await readUntil(() => chip.getAttribute("aria-pressed"), (value) => value === "true");
      await clickAsis(page, groups["7.3"].id);
      await clickTobe(page, target.id);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.3"].id, "node");
      const after = await readUntil(readLeft, (value) => !value.includes(target.id));
      check("the server no longer counts the paragraph that was sent to", !after.includes(target.id) && after.length === before.length - 1, `${before.length} → ${after.length}`);
      check("the chip follows the save", (await readUntil(readCount, (value) => value === after.length)) === after.length);
      check("the row just sent to stays in view", (await row.count()) === 1);
      // 다른 As-is를 골라 하나 더 보내면 앞에 보낸 줄은 빠지고, 보낸 As-is를 다시 고르면 흐리게 돌아온다
      await clickAsis(page, groups["7.1"].id);
      await clickTobe(page, nodes["ch1/1.1"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.1"].id, "node");
      check("an earlier place leaves the filter after the next send", (await readUntil(() => row.count(), (value) => value === 0)) === 0);
      await clickAsis(page, groups["7.3"].id);
      const tone = await readUntil(async () => ((await row.count()) === 1 ? row.getAttribute("data-tone") : null), (value) => value === "context");
      check("picking a sent As-is brings its place back, faded", tone === "context", String(tone));
      await chip.click();
      check("pressing the chip again shows every row", (await readUntil(() => page.locator('[data-testid="assign-tobe"] [data-tone="context"]').count(), (value) => value === 0)) === 0 && (await chip.getAttribute("aria-pressed")) === "false");
    }, { asisFiles: RECOMMEND_FILES });
  });

  // 맞는 것 없는 문서들(사용자 요청 2026-12-11) - 이름 줄을 카드처럼 포개고 위에 붙지 않는다(문서마다 붙으면 굴릴수록 같은 자리에 쌓인다). 읽기만 한다
  await runStep("assign: documents without a match fold into one row, open into cards with every name readable, and scroll away instead of piling up under the head", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const documents = await readSide(page, enBundleId, "asis");
    const input = page.locator('[data-testid="assign-tree-search"]');
    const last = documents.at(-1);
    const title = last.paragraphs.filter((item) => !item.hidden && item.title.length > 6).map((item) => item.title).find((text) => !documents.slice(0, -1).some((document) => JSON.stringify(document.lines).toLowerCase().includes(text.toLowerCase())));
    check("the last As-is document has a title no other document has", title !== undefined);
    await input.fill(title ?? "");
    const read = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="assign-asis-list"] .tree-doc')].map((el) => {
      const name = el.querySelector(".tree-doc-title").getBoundingClientRect();
      return { isEmpty: el.hasAttribute("data-empty"), position: getComputedStyle(el).position, background: getComputedStyle(el).backgroundColor, top: el.getBoundingClientRect().top, nameBottom: name.bottom };
    }));
    // 둘 이상 이어진 빈 문서는 "⋯ n documents with no match" 한 줄로 접힌다(사용자 2026-12-14) - 두 번 누르면 그 문서 머리들이 서고, 다시 두 번 누르면 접힌다(2026-12-30)
    const nEmpty = documents.length - 1;
    if (nEmpty >= 2) {
      const fold = page.locator('[data-testid="assign-asis-list"] .asg-empties');
      const folded = await readUntil(() => page.evaluate(() => ({ count: [...document.querySelectorAll('[data-testid="assign-asis-list"] .asg-empties')].map((el) => Number(el.dataset.count)), heads: document.querySelectorAll('[data-testid="assign-asis-list"] .tree-doc[data-empty]').length })), (value) => value.count.length === 1);
      check("the documents without a match fold into one row that counts them", folded.count[0] === nEmpty && folded.heads === 0, JSON.stringify(folded));
      const countHeads = () => page.locator('[data-testid="assign-asis-list"] .tree-doc[data-empty]').count();
      await fold.click();
      await wait(page, "tree-skip-hint");
      check("one click on that row only says to double-click", (await countHeads()) === 0);
      await page.waitForTimeout(600); // 앞 누르기와 이어지지 않게
      await fold.dblclick();
      await readUntil(countHeads, (value) => value === nEmpty);
      await page.waitForTimeout(600);
      await fold.dblclick();
      check("a double-click on the row that stays folds them again", (await readUntil(countHeads, (value) => value === 0)) === 0);
      await page.waitForTimeout(600);
      await fold.dblclick();
    }
    const heads = await readUntil(read, (value) => value.length === documents.length && value.filter((head) => head.isEmpty).length === nEmpty);
    const empty = heads.filter((head) => head.isEmpty);
    check("every document without a match keeps its name row once opened", empty.length === nEmpty && heads.length === documents.length, JSON.stringify(heads));
    check("those rows do not stick and are not see-through", empty.every((head) => head.position !== "sticky" && !/^(transparent|rgba\(.*, 0\))$/.test(head.background)), JSON.stringify(empty));
    check("neighbours overlap, but never over a name", empty.slice(1).every((head, at) => head.top - empty[at].top <= 20 && head.top >= empty[at].nameBottom - 1), JSON.stringify(empty));
    await input.press("Escape");
    check("clearing the find brings every head back", (await readUntil(read, (value) => value.every((head) => !head.isEmpty))).length === documents.length);
    if (nEmpty >= 2) {
      // 찾기를 지웠다 같은 글로 다시 찾아도 펼친 채 남지 않는다 - 찾기 · 거름이 바뀌면 다시 접힌다
      await input.fill(title ?? "");
      const again = await readUntil(() => page.locator('[data-testid="assign-asis-list"] .asg-empties').count(), (value) => value === 1);
      check("finding the same text again folds them again", again === 1, String(again));
      await input.press("Escape");
    }
  });

  // 내용 줄 글로 걸린 묶음(사용자 요청 2026-12-06) - 찾는 동안 그 묶음의 걸린 줄만 펼쳐 칠하고, 찾기를 지우면 원래대로. 읽기만 한다
  await runStep("assign: a word only in a content line opens that group's hit lines and paints them, and clearing the find bar closes them again", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    // 처음 고른 묶음은 저절로 열려 있다 - 그 묶음은 건너뛴다
    const cursorId = await page.locator(".asg-para[data-side='asis'][data-cursor]").evaluateAll((rows) => Number(rows[0]?.getAttribute("data-testid")?.replace("assign-para-", "") ?? NaN));
    const documents = await readSide(page, enBundleId, "asis");
    // 대표 줄(문단 행) 밖의 내용 줄에만 있는 낱말 - 문단 번호 · 제목에는 없다. 그 줄이 든 첫 문단(차례가 앞이라 늘 그려진다)
    let picked = null;
    for (const group of documents.flatMap((document) => document.paragraphs)) {
      if (picked !== null || group.id === cursorId || group.hidden) continue;
      const head = `${group.key} ${group.title}`.toLowerCase();
      for (const line of bodyLinesOf(group).filter((item) => item.text.trim() !== "")) {
        if (!line.is_content || line.icon_tokens.length > 0) continue;
        const word = (line.text.match(/[A-Za-z]{6,}/g) ?? []).find((candidate) => !head.includes(candidate.toLowerCase()));
        if (word !== undefined) {
          picked = { groupId: group.id, lineId: line.id, word };
          break;
        }
      }
    }
    check("the seed has a group with a word only in a content line", picked !== null);
    if (picked === null) return;
    const block = page.locator(`[data-testid="assign-para-${picked.groupId}-lines"]`);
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
    const cursorId = await page.locator(".asg-para[data-side='asis'][data-cursor]").evaluateAll((rows) => Number(rows[0]?.getAttribute("data-testid")?.replace("assign-para-", "") ?? NaN));
    const documents = await readSide(page, enBundleId, "asis");
    const groups = documents.flatMap((document) => document.paragraphs);
    const haystacks = groups.map((group) => [group.key, group.title, ...group.lines.map((line) => line.text)].join(" ").toLowerCase().replace(/\s+/g, " "));
    // 대표 줄 밖의 아이콘 없는 내용 줄, 낱말 다섯 이상 - 끝 두 낱말(서로 다른)을 바꿔 친 글이 어느 문단에도 그대로 없는 것. 그 줄이 든 첫 문단(차례가 앞이라 늘 그려진다)
    let picked = null;
    for (const group of groups) {
      if (picked !== null || group.id === cursorId || group.hidden) continue;
      for (const line of bodyLinesOf(group).filter((item) => item.text.trim() !== "")) {
        if (!line.is_content || line.icon_tokens.length > 0) continue;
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
    const block = page.locator(`[data-testid="assign-para-${picked.groupId}-lines"]`);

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

    // 수준 고르기(사용자 결정 2026-12-11) - 칩을 누르면 수준마다 걸릴 수, 고르면 그 수가 칩에 서고 다시 열어도 그 수준이다
    const chip = page.locator('[data-testid="assign-search-similar"]');
    const pickLevel = async (level) => {
      await chip.click();
      const told = Number(await page.locator(`[data-testid="assign-similar-${level}-count"]`).textContent());
      await page.locator(`[data-testid="assign-similar-${level}"]`).click();
      return { told, shown: await readUntil(async () => ({ level: await chip.getAttribute("data-level"), count: Number(await chip.getAttribute("data-count")) }), (value) => value.level === level && value.count === told) };
    };
    const narrow = await pickLevel("narrow");
    const wide = await pickLevel("wide");
    check("each Similar level finds as many as its menu said, and wide finds at least as many as narrow", [narrow, wide].every((item) => item.shown.count === item.told) && wide.told >= narrow.told, JSON.stringify({ narrow, wide }));
    check("after picking a level the cursor is back in the find bar", await input.evaluate((el) => el === document.activeElement));
    await page.reload();
    await input.waitFor({ timeout: T });
    await input.fill(picked.query);
    await chip.waitFor({ timeout: T });
    check("the level is remembered after a reload", (await chip.getAttribute("data-level")) === "wide");
    await pickLevel("normal");

    // 두 낱말만 남기면 Similar 기준(영어 낱말 3개) 미만 - 칩이 없다
    await input.fill(picked.query.split(" ").slice(0, 2).join(" "));
    await page.locator('[data-testid="assign-search-similar"]').waitFor({ state: "detached", timeout: T });
    check("a two-word find has no Similar count", (await page.locator('[data-testid="assign-search-similar"]').count()) === 0);
    await input.fill("");
    await block.waitFor({ state: "detached", timeout: T });
  });

  // 뜻으로 찾기(사용자 결정 2026-12-11) - 개발 스택에는 임베딩 서버가 없다. 먼저 있는 그대로(꺼짐)를 보고, 그다음 두 응답을 흉내 내 켜짐 · 끔 · 멈춤을 본다
  await runStep("assign: find by meaning shows whether the embedding server works, marks its lines, and turns off without touching the other finds", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const groups = (await readSide(page, enBundleId, "asis")).flatMap((document) => document.paragraphs).filter((group) => !group.hidden);
    const query = "quokka umbrella lantern"; // 어느 줄과도 글자가 겹치지 않는 글 - 걸리는 것은 뜻(흉내 낸 응답)뿐이다
    const target = groups.flatMap((group) => bodyLinesOf(group).map((line) => ({ groupId: group.id, line }))).find((item) => item.line.text.trim() !== "" && !item.line.hidden);
    check("the seed has a content line", target !== undefined);
    if (target === undefined) return;
    const input = page.locator('[data-testid="assign-tree-search"]');
    const chip = page.locator('[data-testid="assign-search-meaning"]');
    const row = page.locator(`[data-testid="assign-para-${target.groupId}"]`);
    const readState = (state) => readUntil(() => chip.getAttribute("data-state"), (value) => value === state);

    const real = await page.evaluate(async (id) => (await fetch(`/api/bundles/${id}/meaning`, { headers: { "X-Dev-User": localStorage.getItem("sopa.devUser") } })).json(), enBundleId);
    await input.fill(query);
    if (real.state === "off") {
      check("without an embedding server the chip says off and cannot be pressed", (await readState("off")) === "off" && (await chip.getAttribute("aria-disabled")) === "true" && (await chip.getAttribute("data-active")) === null);
    }

    let state = "ready";
    await page.route(`**/api/bundles/${enBundleId}/meaning`, (route) => route.fulfill({ json: { state, indexed: 9, total: 9 } }));
    await page.route(`**/api/bundles/${enBundleId}/meaning-search`, (route) => route.fulfill({ json: { state, indexed: 9, total: 9, hits: state === "ready" ? [{ line_id: target.line.id, level: "normal" }] : [] } }));
    await page.reload();
    await input.waitFor({ timeout: T });
    await input.fill(query);
    await page.locator(`[data-testid="assign-line-${target.line.id}-meaning"]`).waitFor({ timeout: T });
    check("a line close in meaning stays with its ✦ mark and the chip counts it", (await readState("ready")) === "ready" && (await chip.getAttribute("data-active")) === "" && (await chip.getAttribute("data-count")) === "1" && (await row.getAttribute("data-search-hit")) === "meaning");

    await chip.click();
    await row.waitFor({ state: "detached", timeout: T });
    check("pressing the chip turns it off, its lines go, and the cursor is back in the find bar", (await chip.getAttribute("aria-pressed")) === "false" && (await input.evaluate((el) => el === document.activeElement)));
    await chip.click();
    await row.waitFor({ timeout: T });

    state = "down";
    await input.fill(`${query} again`);
    check("when the server stops answering the chip turns off by itself", (await readState("down")) === "down" && (await chip.getAttribute("aria-disabled")) === "true");
    await input.fill(target.line.text);
    check("the other finds still work while it is off", Number(await readUntil(() => page.locator('[data-testid="assign-search-exact"]').getAttribute("data-count"), (value) => Number(value) >= 1)) >= 1);
  });

  // To-be 섹션 줄 글로 걸린 섹션(사용자 요청 2026-12-06) - 찾는 동안 그 섹션의 걸린 줄만 펼쳐 칠하고, 찾기를 지우면 원래대로. 읽기만 한다
  await runStep("assign: a word only in a To-be section's lines opens that section's hit lines and paints them, and clearing the find bar closes them again", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const documents = await readSide(page, enBundleId, "tobe");
    // 머리(라벨 · 제목)에는 없고 그 문단의 대표 줄 밖 줄에만 있는 낱말 - 나무 차례로 첫 문단(앞이라 늘 그려진다)
    let picked = null;
    for (const node of documents.flatMap((document) => document.paragraphs)) {
      if (picked !== null || node.hidden) continue;
      const head = `${node.label} ${node.title}`.toLowerCase();
      for (const line of bodyLinesOf(node)) {
        const word = (line.text.match(/[A-Za-z]{6,}/g) ?? []).find((candidate) => !head.includes(candidate.toLowerCase()));
        if (word !== undefined) {
          picked = { nodeId: node.id, lineId: line.id, word };
          break;
        }
      }
    }
    check("the seed has a To-be section with a word only in its lines", picked !== null);
    if (picked === null) return;
    const block = page.locator(`[data-testid="assign-para-${picked.nodeId}-lines"]`);
    check("the section's lines are closed before the search", (await block.count()) === 0, JSON.stringify(picked));

    await page.keyboard.press("/");
    const input = page.locator('[data-testid="assign-tree-search"]');
    await page.locator('[data-testid="assign-search-scope-tobe"]').click();
    await input.fill(picked.word);
    await block.and(page.locator("[data-search-lines]")).waitFor({ timeout: T });
    check("while searching, the section opens to only its hit lines", await block.isVisible(), JSON.stringify(picked));
    const hitLine = page.locator(`[data-testid="assign-line-${picked.lineId}"]`);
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
        await clickAsis(page, groups["7.1"].id);
        // 작은 단위 먼저(사용자 결정 2026-12-15) - 7.1의 첫 추천은 단계 1.1 아래 글자 행 A, 1.1은 그 뒤
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${nodes["ch1/1.1/A"]}"]`).waitFor({ timeout: T });
        await page.locator('[data-testid="assign-links"] path[data-kind="next"]').first().waitFor({ state: "attached", timeout: T });
        // 찾기 전 커서 묶음의 선이 가는 섹션(Enter 선 · 추천 선)
        const before = await paths.evaluateAll((list) => list.map((path) => path.getAttribute("data-to")));
        const targets = new Set(before.filter((to) => to?.startsWith("n")).map((to) => Number(to.slice(1))));
        // 그 섹션들의 글(라벨 · 제목 · 첫 줄 · 줄 글)에 없는, 다른 섹션 제목의 낱말 - 찾으면 다른 섹션만 걸린다
        const tobe = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.paragraphs);
        const targetText = tobe.filter((node) => targets.has(node.id)).map((node) => `${node.label} ${node.title} ${node.lines.map((line) => line.text).join(" ")}`).join(" ").toLowerCase();
        const word = tobe.filter((node) => !node.hidden && !targets.has(node.id)).flatMap((node) => node.title.match(/[A-Za-z]{5,}/g) ?? []).find((candidate) => !targetText.includes(candidate.toLowerCase()));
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
          const row = to.startsWith("n") ? document.querySelector(`[data-testid="assign-para-${to.slice(1)}"]`) : null;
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
        await clickAsis(page, groupId);
        const first = Number(await page.locator('[data-testid="assign-recommend-1"][data-node]').getAttribute("data-node", { timeout: T }));
        // 첫 추천이 아닌 섹션을 나무에서 고른다 - Enter가 그리로 가는지 첫 추천으로 가는지 가를 수 있게
        const picked = [nodes["ch2/2.1"], nodes["ch1/1.1"]].find((id) => id !== undefined && id !== first);
        await clickTobe(page, picked);
        await page.locator(`[data-testid="assign-para-${picked}"][data-picked]`).waitFor({ timeout: T });
        check("the picked section shows in Send as Selected section", (await page.locator('[data-testid="assign-picked-node"]:not([data-empty])').count()) === 1, String(picked));

        await page.keyboard.press("/");
        const input = page.locator('[data-testid="assign-tree-search"]');
        await input.fill("zzzqqq no such text");
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ timeout: T });
        await page.locator('[data-testid="assign-asis-no-result"]').waitFor({ timeout: T });
        check("each Tree with no hit says so with the find text and a Clear find button", (await getText(page, "assign-tobe-no-result")).includes("zzzqqq") && (await page.locator('[data-testid="assign-asis-no-result-clear"]').count()) === 1, await getText(page, "assign-tobe-no-result"));
        check("the pick the find hides is not drawn and Selected section reads none", (await page.locator(`[data-testid="assign-para-${picked}"]`).count()) === 0 && (await page.locator('[data-testid="assign-picked-node"][data-empty]').count()) === 1);

        // 한쪽만 찾으면 그쪽만 - As-is 범위면 To-be는 찾지 않아 빈 상태가 없고 고름도 돌아온다
        await page.locator('[data-testid="assign-search-scope-asis"]').click();
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ state: "detached", timeout: T });
        check("finding only in As-is leaves the To-be Tree and its pick as they were", (await page.locator('[data-testid="assign-asis-no-result"]').count()) === 1 && (await page.locator(`[data-testid="assign-para-${picked}"][data-picked]`).count()) === 1);
        await page.locator('[data-testid="assign-search-scope-both"]').click();
        await page.locator('[data-testid="assign-tobe-no-result"]').waitFor({ timeout: T });

        // 찾기 칸 밖에서 Enter - 숨긴 고름으로는 보내지 않는다(첫 추천으로 보낼 수는 있다)
        const before = (await readMappings(page, bundleId)).revision;
        await page.locator('[data-testid="assign-asis-list"]').focus();
        await page.keyboard.press("Enter");
        const after = await readUntil(() => readMappings(page, bundleId), (value) => value.revision > before);
        check("Enter does not send to the pick the find hides", after.rows.every((row) => !(row.source_id === groupId && row.target_paragraph_id === picked)), JSON.stringify(after.rows.filter((row) => row.source_id === groupId)));

        await page.locator('[data-testid="assign-tobe-no-result-clear"]').click();
        await page.locator(`[data-testid="assign-para-${picked}"][data-picked]`).waitFor({ timeout: T });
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
    const row = page.locator(".asg-para[data-side='asis']").first();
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
    check("after a picked line inside a group, the bar holds that line's text", lineValue !== "" && lineText.includes(bare(lineValue)), JSON.stringify({ lineValue, lineText }));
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
    // 번호 · 제목이 있는 보통 문단 - 문서 정보 같은 이름뿐인 문단은 줄을 고른 뒤 To-be가 굴러 문서 머리 밑에 걸릴 수 있다
    const sectionParagraph = (await readSide(page, enBundleId, "tobe")).flatMap((document) => document.paragraphs).find((item) => !item.hidden && item.label !== "" && item.title !== "");
    const nodeTestId = `assign-para-${sectionParagraph.id}`;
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

  // 찾기와 고름(사용자 요청 2026-12-16) - 두 쪽 모두 고른 줄의 글로 찾고, 안 맞는 커서 문단은 흐리게 남고, 찾기를 풀면 고른 줄이 그대로 보인다. 읽기만 한다
  await runStep("assign: F reads a picked To-be line, the kept cursor row is dimmed, and clearing the find keeps the pick in view", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const input = page.locator('[data-testid="assign-tree-search"]');
    const first = page.locator(".asg-para[data-side='asis']").first();
    await first.click();
    const firstId = await first.getAttribute("data-testid");
    const kept = page.locator(`[data-testid="${firstId}"]`);
    const asis = (await readSide(page, enBundleId, "asis")).flatMap((document) => document.paragraphs).filter((item) => !item.hidden);
    const own = asis.find((item) => firstId === `assign-para-${item.id}`);
    const ownText = [own.title, ...bodyLinesOf(own).map((line) => line.text)].join(" ").toLowerCase();
    const word = asis.flatMap((item) => item.title.match(/[A-Za-z]{6,}/g) ?? []).find((candidate) => !ownText.includes(candidate.toLowerCase()));
    await input.fill(word);
    const isDimmed = await readUntil(async () => (await kept.getAttribute("data-find-miss")) === "" && (await kept.getAttribute("data-cursor")) === "", (value) => value);
    check("the As-is cursor row the find does not hit stays but is dimmed", isDimmed, word);

    // To-be 뒤쪽 문서의 줄 - 찾기를 풀면 맨 위에서 멀리 있다
    const sections = (await readSide(page, enBundleId, "tobe")).flatMap((document) => document.paragraphs.map((paragraph) => ({ paragraph, document })));
    const target = sections.filter(({ paragraph }) => !paragraph.hidden && paragraph.title !== "").flatMap(({ paragraph }) => bodyLinesOf(paragraph).filter((line) => !line.hidden && line.text.trim().length > 20 && !line.text.includes(paragraph.title)).slice(0, 1).map((line) => ({ paragraph, line }))).at(-1);
    check("the seed has a To-be line to pick", target !== undefined);
    await input.fill(target.line.text);
    const line = page.locator(`[data-testid="assign-line-${target.line.id}"]`);
    await line.waitFor({ timeout: T });
    await line.dblclick();
    await page.locator(`[data-testid="assign-line-${target.line.id}"][aria-selected="true"]`).waitFor({ timeout: T });
    // 푸는 동안 To-be 칸이 거친 높이 - 굴러가지 않고 바로 선다(사용자 요청 2026-12-30)
    await line.evaluate((el) => {
      const pane = el.closest(".asg-col-body");
      const tops = [pane.scrollTop];
      window.sopaSmokeTops = tops;
      const startedAt = performance.now();
      const step = () => {
        if (pane.scrollTop !== tops.at(-1)) tops.push(pane.scrollTop);
        if (performance.now() - startedAt < 1500) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="assign-search-counts"]').waitFor({ state: "detached", timeout: T });
    const readInView = () => line.evaluate((el) => {
      const pane = el.closest(".asg-col-body").getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return el.getAttribute("aria-selected") === "true" && box.top >= pane.top && box.bottom <= pane.bottom;
    });
    check("clearing the find keeps the picked To-be line and scrolls to it", await readUntil(readInView, (value) => value));
    await page.waitForTimeout(700);
    const tops = await page.evaluate(() => window.sopaSmokeTops);
    check("clearing the find lands on the pick at once, without gliding through the list", tops.length <= 4, JSON.stringify(tops.slice(0, 12)));
    check("the As-is cursor row is no longer dimmed", (await page.locator("[data-find-miss]").count()) === 0 && (await kept.getAttribute("data-cursor")) === "");
    await page.keyboard.press("f");
    const value = (await input.inputValue()).trim();
    check("F after a picked To-be line holds that line's text, not the section title", value.length > 10 && target.line.text.replace(/\s+/g, " ").includes(value), JSON.stringify({ value, line: target.line.text, title: target.paragraph.title }));
    await input.press("Escape");
  });

  // 숨은 줄 단추 하나(사용자 요청 2026-12-08) - 위쪽 띠 단추가 두 Tree를 함께 켜고 끈다. H를 누르고 있으면 단추가 차오른 뒤 떼기 전까지 보인다. 읽기만 한다
  await runStep("assign: one Hidden lines button and a held H show the hidden lines of both Trees", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    // 줄을 펼칠 문단 - 보이는 본문 줄과 숨은 줄이 함께 있는 문단(시드 문서는 한/영 반쪽이라 두 Tree 모두 숨은 다른 언어 줄이 있다)
    const hasBoth = (item) => !item.hidden && item.counts.hidden_lines > 0 && bodyLinesOf(item).length > 0;
    const asisRich = (await readSide(page, enBundleId, "asis")).flatMap((document) => document.paragraphs).find(hasBoth);
    const tobeRich = (await readSide(page, enBundleId, "tobe")).flatMap((document) => document.paragraphs).find(hasBoth);
    check("both seeded sides have a paragraph with a visible body line and a hidden line", asisRich !== undefined && tobeRich !== undefined);
    await clickAsis(page, asisRich.id);
    await page.locator(`[data-testid="assign-para-${asisRich.id}-lines"]`).waitFor({ timeout: T });
    await page.locator(`[data-testid="assign-para-${tobeRich.id}-toggle"]`).click();
    await page.locator(`[data-testid="assign-para-${tobeRich.id}-lines"]`).waitFor({ timeout: T });
    const readHidden = () => page.evaluate(() => ({
      on: document.querySelector('[data-testid="assign-hidden"]')?.getAttribute("aria-pressed") ?? null,
      filling: document.querySelector('[data-testid="assign-hidden"]')?.hasAttribute("data-filling") ?? null,
      asis: document.querySelectorAll('[data-testid="assign-asis"] .asg-line[data-hidden]').length,
      tobe: document.querySelectorAll('[data-testid="assign-tobe"] .asg-line[data-hidden]').length,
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
    check("hidden lines carry no language tag in either Tree", (await page.locator('[data-testid="assign-tobe"] .asg-line[data-hidden] .asg-line-tag').count()) === 0 && (await page.locator('[data-testid="assign-asis"] .asg-line[data-hidden] .asg-line-tag').filter({ hasText: /^(EN|KO|–)$/ }).count()) === 0);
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

  // 문단 안에서 고른 줄도 제자리(사용자 보고 2026-12-29) - 문단 행만 붙들어, 위에 숨은 줄이 끼면 고른 줄이 화면 밖으로 밀렸다. 읽기만 한다
  await runStep("assign: a picked line keeps its height on screen when hidden lines come and go, in both Trees", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    for (const side of ["asis", "tobe"]) {
      const documents = await readSide(page, enBundleId, side);
      const found = documents.flatMap((document) => document.paragraphs).filter((item) => !item.hidden && item.counts.hidden_lines > 1 && bodyLinesOf(item).length > 1);
      const paragraph = found.sort((a, b) => b.counts.hidden_lines - a.counts.hidden_lines)[0];
      check(`the ${side} seed has a paragraph with body lines and hidden lines`, paragraph !== undefined);
      const row = page.locator(`[data-testid="assign-para-${paragraph.id}"] .tree-tx`);
      await row.scrollIntoViewIfNeeded();
      await row.click();
      const line = page.locator(`[data-testid="assign-line-${bodyLinesOf(paragraph).at(-1).id}"]`);
      await line.scrollIntoViewIfNeeded();
      await line.click();
      await page.waitForTimeout(300);
      await line.click(); // 줄은 두 번 눌러야 따로 고른다
      await page.waitForTimeout(500);
      const readY = async () => Math.round((await line.boundingBox()).y);
      const places = [await readY()];
      for (let turn = 0; turn < 2; turn += 1) {
        await page.locator('[data-testid="assign-hidden"]').click();
        await page.waitForTimeout(700);
        places.push(await readY());
      }
      check(`the picked ${side} line stays put when hidden lines are shown and hidden`, places.every((y) => Math.abs(y - places[0]) <= 2), JSON.stringify(places));
    }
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
      // 찾는 글이 없는 Esc는 이제 두 Tree의 고름을 푼다(v2.3.31, 사용자 요청 2026-12-10) - 떠 있는 창은 그대로이고, 다시 고르면 같은 그림이 남아 있다
      check("Esc does not close the floating window and clears the pick", (await float.isVisible()) && (await page.locator('.asg-para[data-side="asis"][data-cursor]').count()) === 0);
      await page.keyboard.press("j");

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
    const sent = seeded.paragraphs.find((paragraph) => paragraph.targets.some((target) => target.kind === "paragraph"));
    if (sent === undefined) throw new Error("the seeded English bundle has no group sent to a section");
    await page.goto(`${BASE}/bundles/${enBundleId}/assign?paragraph=${stateId(sent)}`);
    await wait(page, "assign-board");
    await page.locator(`[data-testid="assign-para-${stateId(sent)}"][data-cursor]`).waitFor({ timeout: T });
    const original = page.locator('[data-testid="assign-preview-tobe-original"]');
    try {
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-preview-tobe-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      const sentNodeIds = sent.targets.filter((target) => target.kind === "paragraph").map((target) => String(target.paragraph_id));
      check(
        "the To-be pane draws the original of the sent section and names it on the head, under the As-is original",
        (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "split" && sentNodeIds.includes(await page.locator('[data-testid="assign-preview-tobe"]').getAttribute("data-node")) &&
          (await getText(page, "assign-preview-tobe-point")).trim() !== "" && (await getText(page, "assign-preview-tobe-doc")).trim() !== "",
        JSON.stringify({ sentNodeIds, node: await page.locator('[data-testid="assign-preview-tobe"]').getAttribute("data-node") }),
      );
      // 보낸 문단은 원본에서 찾아 진하게 칠한다(자리는 서버 줄의 xml_path) - 못 찾았으면 머리에 흐린 알림이 선다.
      // 칠한 글이 보낸 문단의 제목이나 그 문단의 줄 글(GET /paragraphs?side=tobe)을 담는지 본다 - 끝 여덟 자로(앞은 자동 번호일 수 있다)
      const painted = squash(await page.locator('[data-testid="assign-preview-tobe-original"] .is-ov-picked').evaluateAll((els) => els.map((el) => el.textContent ?? "").join("|")));
      const nodes = new Map((await readSide(page, enBundleId, "tobe")).flatMap((document) => document.paragraphs.map((node) => [String(node.id), node])));
      const sentTexts = [];
      for (const nodeId of sentNodeIds) {
        sentTexts.push(nodes.get(nodeId)?.title ?? "");
        for (const line of nodes.get(nodeId)?.lines ?? []) sentTexts.push(line.text);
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
  // Preview가 닫혀 있으면 줄 앞 표지(Show in Preview)가 열고 간다. 자리는 서버 값(GET /paragraphs?side= 의 tables[].xml_path · 줄 xml_path - 두 쪽 같다). 읽기만 한다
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

    const asis = await readSide(page, enBundleId, "asis");
    // 표의 손잡이 줄은 서버가 정한다(tables[].head_line_id - 첫 보이는 줄, 숨은 표 자리 줄은 건너뛴다)
    const tableHit = asis
      .flatMap((document) => (document.tables ?? []).filter((table) => !table.is_frame && table.xml_path).map((table) => ({ table, line: document.lines.find((line) => line.id === table.head_line_id) })))
      .filter((hit) => hit.line !== undefined && !hit.line.is_head)
      .map((hit) => ({ ...hit, group: asis.flatMap((document) => document.paragraphs).find((paragraph) => paragraph.id === hit.line?.paragraph_id) }))
      .find((hit) => hit.line !== undefined && hit.group !== undefined);
    const figureHit = asis.flatMap((document) => document.paragraphs.map((group) => ({ group, line: bodyLinesOf(group).find((line) => line.kind === "figure" && line.xml_path) }))).find((hit) => hit.line !== undefined);
    if (tableHit === undefined || figureHit === undefined) throw new Error("the seeded English bundle has no As-is table head or figure line with a place (backend scripts/demo_docs.py build_balance_sop)");
    try {
      // 표가 든 묶음을 고르고(내용 줄이 저절로 열린다) Preview를 연 뒤 표 머리 줄을 누른다
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?paragraph=${tableHit.group.id}`);
      await wait(page, "assign-board");
      await page.locator(`[data-testid="assign-para-${tableHit.group.id}"][data-cursor]`).waitFor({ timeout: T });
      // ?paragraph=은 고르기만 하고 내용 줄은 누를 때 열린다(lines-open) - 묶음 줄을 눌러 연다
      await clickAsis(page, tableHit.group.id);
      await page.locator(`[data-testid="assign-para-${tableHit.group.id}-lines"]`).waitFor({ timeout: T });
      await page.locator('[data-testid="assign-tab-preview"]').click();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      await page.locator(`[data-testid="assign-line-${tableHit.line.id}"][data-jump]`).click();
      const table = await waitLead("assign-original", (lead) => lead.tag === "TABLE");
      check("pressing the As-is table head row takes the As-is original to that table and it is in the pane", table?.tag === "TABLE" && table.inView === true, JSON.stringify(table));
      await takeShot("assign-jump-table.png");

      // 그림 줄 - 그 그림 문단으로
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?paragraph=${figureHit.group.id}`);
      await wait(page, "assign-board");
      await page.locator(`[data-testid="assign-para-${figureHit.group.id}"][data-cursor]`).waitFor({ timeout: T });
      await clickAsis(page, figureHit.group.id);
      await page.locator(`[data-testid="assign-para-${figureHit.group.id}-lines"]`).waitFor({ timeout: T });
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
      const tobe = await readSide(page, enBundleId, "tobe");
      let tobeHit;
      for (const document of tobe) {
        const heads = (document.tables ?? []).filter((table) => !table.is_frame && table.xml_path).map((table) => document.lines.find((one) => one.id === table.head_line_id));
        const line = heads.find((one) => one !== undefined && !one.is_head);
        if (line !== undefined) {
          tobeHit = { document, node: document.paragraphs.find((paragraph) => paragraph.id === line.paragraph_id), line };
          break;
        }
      }
      if (tobeHit === undefined) throw new Error("the seeded English bundle has no To-be table line (backend scripts/synthetic_tobe.py build_tobe_sop)");
      await page.goto(`${BASE}/bundles/${enBundleId}/assign?doc=${tobeHit.document.id}`);
      await wait(page, "assign-board");
      // 섹션을 고르면 글이 저절로 열린다 - 고른 묶음이 없어도 짚기가 그 문서를 연다(lib/preview-jump-model applyTobeJump)
      await page.locator(`[data-testid="assign-para-${tobeHit.node.id}"]`).click();
      await page.locator(`[data-testid="assign-tab-preview"]`).click();
      await page.locator(`[data-testid="assign-line-${tobeHit.line.id}"][data-jump]`).click();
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
      // 탭 넷(New — 2026-12-11) · 펼치기 · 판단 셋(Assign · Also · Deleted)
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
      await page.locator('[data-testid^="assign-para-"][data-cursor] .tree-tx').dblclick();
      await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
      check(
        "a double-click on an As-is row unfolds the column on the Preview tab with only the As-is original",
        (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-rail"]').count()) === 0 && (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "asis",
      );
      await page.keyboard.press("s");
      await page.locator('.asg-para[data-side="tobe"] .tree-tx').filter({ hasText: /\S/ }).first().dblclick();
      await page.locator('[data-testid="assign-preview-tobe"]').waitFor({ state: "visible", timeout: T });
      check(
        "a double-click on a To-be section opens Preview with only the To-be pane and nothing is saved",
        (await page.locator('[data-testid="assign-tab-preview"]').getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid="assign-preview"]').getAttribute("data-mode")) === "tobe" && !(await page.locator('[data-testid="assign-original-pane"]').isVisible()) && (await readMappings(page, enBundleId)).revision === revision,
      );
      // Preview 탭을 보는 중의 두 번 누르기는 Send로 돌아간다(사용자 요청 2026-12-16)
      await page.locator('[data-testid^="assign-para-"][data-cursor] .tree-tx').dblclick();
      await page.locator('[data-testid="assign-tab-send"][aria-selected="true"]').waitFor({ timeout: T });
      check("a double-click with the Preview tab open goes back to Send and nothing is saved", !(await page.locator('[data-testid="assign-preview"]').isVisible()) && (await readMappings(page, enBundleId)).revision === revision);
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
      const total = (await readMappings(page, bundleId)).progress.paragraphs;
      check("the strip counts every group as unassigned at first", (await count(page, "groups")) === total && (await count(page, "unassigned")) === total && (await count(page, "assigned")) === 0, `${await count(page, "groups")}/${total}`);
      check("nothing is picked yet", (await page.locator('[data-testid="assign-panel-empty"]').count()) === 1);
      check("a letter paragraph (A) is a row of its own in the To-be Tree, next to its section", (await page.locator(`[data-testid="assign-para-${nodes["ch1/1.1/A"]}"]`).count()) === 1 && (await page.locator(`[data-testid="assign-para-${nodes["ch1/1.1"]}"]`).count()) === 1);

      // 나무에서 고르고 Enter - 칩이 바뀌고 다음 미배정으로 간다(N9-AC1)
      await clickAsis(page, groups["7.1"].id);
      check("the panel names the picked group", (await getText(page, "assign-panel-head")).includes("7.1"), await getText(page, "assign-panel-head"));
      await wait(page, "assign-recommend-1");
      check("the panel shows suggestions for the picked group", (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) >= 1);
      await clickTobe(page, nodes["ch1/1.1"]);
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
      check("the section counts the group sent to it", (await getText(page, `assign-para-${nodes["ch1/1.1"]}-count`)).trim() === "←1");
      await takeShot("assign-sent.png");

      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.1"].id, "unassigned");
      check("Ctrl+Z puts it back to Unassigned", (await count(page, "assigned")) === 0 && (await readMappings(page, bundleId)).rows.length === 0);
      // 되돌린 문단으로 커서가 돌아오고, Ctrl+Y · Ctrl+Shift+Z가 같은 보내기를 다시 한다(사용자 결정 2026-12-14)
      await waitCursor(page, groups["7.1"].id);
      check("Ctrl+Z brings the cursor back to the group it undid", (await cursorId(page)) === groups["7.1"].id, String(await cursorId(page)));
      const redoButton = page.locator('[data-testid="assign-redo"]');
      check("Redo lights up once something was undone", (await redoButton.getAttribute("aria-disabled")) === "false");
      await page.keyboard.press("Control+y");
      await waitChip(page, groups["7.1"].id, "node");
      const redoneText = await nodeChipText(page, groups["7.1"].id);
      await page.mouse.move(0, 0);
      check("Ctrl+Y sends it to the same section again", redoneText.includes("Chapter 1 › 1.1") && (await count(page, "assigned")) === 1, redoneText);
      check("nothing is left to redo after it", (await redoButton.getAttribute("aria-disabled")) === "true");
      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.1"].id, "unassigned");
      await page.keyboard.press("Control+Shift+z");
      await waitChip(page, groups["7.1"].id, "node");
      check("Ctrl+Shift+Z redoes too", (await count(page, "assigned")) === 1);
      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.1"].id, "unassigned");
      check("undoing the redo leaves it Unassigned again", (await count(page, "assigned")) === 0 && (await readMappings(page, bundleId)).rows.length === 0);

      // 또 보내기(1:다, N9-AC5) - 단추로 보내면 그 자리에 머문다. 다른 묶음으로 옮겼다 오면 나무에서 고른 섹션이 풀려 있어 다시 고른다(사용자 요청 2026-12-07)
      await clickAsis(page, groups["7.1"].id);
      await clickTobe(page, nodes["ch1/1.1"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.1"].id, "node");
      check("sending with the button stays on the group", (await cursorId(page)) === groups["7.1"].id);
      await clickTobe(page, nodes["ch2/2.1"]);
      await page.keyboard.press("Control+Enter");
      // 보낸 곳 칩이 첫 칩이 아니면(D8) +n의 팝오버를 연 채 그 칩이 +1이 되기를 기다린다
      await (await toneChipOf(page, groups["7.1"].id)).and(page.locator(":not([data-pending])")).filter({ hasText: "+1" }).waitFor({ timeout: T });
      await chipOf(page, groups["7.1"].id).and(page.locator(":not([data-pending])")).waitFor({ timeout: T });
      const twoText = await nodeChipText(page, groups["7.1"].id);
      await page.mouse.move(0, 0);
      check("the chip shortens to the first section and +1", twoText.replace(/\s+/g, "").endsWith("1.1+1"), twoText);
      // 한 행에 모이는 두 곳은 카드 하나에 선다(사용자 결정 2026-12-30)
      check("both targets are listed in the panel, in one card", (await page.locator('[data-testid^="assign-place-"]').count()) === 2 && (await page.locator('[data-testid^="assign-target-"][data-testid$="-label"]').count()) === 1);

      // 다음에 보낼 사유 - 보낸 카드에 실리고, 다른 카드의 Pick list에서 "이 묶음에서 쓴 글"로 다시 고를 수 있다(N9-AC6)
      const note = `SYNTHETIC smoke note ${Date.now()}`;
      await clickAsis(page, groups["7.2"].id);
      await writeNextJustification(page, note);
      await clickTobe(page, nodes["ch3"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.2"].id, "node");
      check("the note sits on the saved card", (await page.locator('[data-testid^="assign-target-"][data-testid$="-justification-text"]').first().innerText()).trim() === note);
      await clickAsis(page, groups["7.1"].id);
      await page.keyboard.press("Shift+I");
      const reused = page.locator('[data-testid="assign-fly-bundle"]').getByText(note);
      await reused.waitFor({ timeout: T });
      check("the note can be picked for another group, under Used in this bundle", (await page.locator('[data-testid="assign-fly-item-1"]').innerText()).includes(note));
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-fly-pick"]').waitFor({ state: "detached", timeout: T });

      // 여러 개 고르고 D - 한 번의 저장, 되돌리기도 한 번(N9-AC4)
      const from = order.indexOf(groups["7.3"].id);
      const five = order.slice(from, from + 5);
      await clickAsis(page, five[0]);
      for (let step = 0; step < 4; step += 1) await page.keyboard.press("Shift+J");
      check("Shift+J picked five groups", (await page.locator('[data-testid^="assign-para-"][data-selected]').count()) === 5 && (await getText(page, "assign-multi-asis-count")).trim() === "5", await getText(page, "assign-multi-asis-count"));
      const before = (await readMappings(page, bundleId)).revision;
      await page.keyboard.press("Delete");
      for (const id of five) await waitChip(page, id, "deleted");
      check("five groups went in one save", (await readMappings(page, bundleId)).revision === before + 1, String((await readMappings(page, bundleId)).revision - before));
      await takeShot("assign-deleted.png");
      await page.keyboard.press("Control+z");
      for (const id of five) await waitChip(page, id, "unassigned");
      check("one Ctrl+Z brought all five back", (await readMappings(page, bundleId)).rows.every((row) => row.target_kind !== "deleted"));

      // To-be 문단 A(1.1 밑의 글자 문단)도 다른 문단처럼 보낸다 - To-be 나무의 제 줄이다. 보낸 뒤 Ctrl+Z로 되돌린다
      const letterParagraph = nodes["ch1/1.1/A"];
      await clickAsis(page, groups["7.4"].id);
      await clickTobe(page, letterParagraph);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, groups["7.4"].id, "node");
      const sentRows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_kind === "paragraph" && row.source_id === groups["7.4"].id);
      check("a letter paragraph (A) is sent like any other paragraph", sentRows.length === 1 && sentRows[0].target_paragraph_id === letterParagraph, JSON.stringify(sentRows.map((row) => row.target_paragraph_id)));
      await page.keyboard.press("Control+z");
      await waitChip(page, groups["7.4"].id, "unassigned");
    });
  });

  // 차례대로 짝지어 보내기(설계 2026-12-15 pair-send, P1) - 두 쪽 다 셋을 고르고 Enter면 창이 뜨고(기본 Pair in order), 한 번 더 Enter면 Tree 차례로 1:1.
  // 저장은 op pairs 한 번이라 revision이 하나 오르고, Ctrl+Z 한 번에 셋 모두 돌아온다
  await runStep("assign: three As-is and three To-be open the pair dialog - Enter twice pairs them in Tree order in one save, one Ctrl+Z undoes all", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      await clickAsis(page, groups["7.2"].id);
      for (let step = 0; step < 2; step += 1) await page.keyboard.press("Shift+J");
      const asisIds = await page.evaluate(() => [...document.querySelectorAll('[data-testid="assign-asis"] [data-testid^="assign-para-"][data-selected]')].map((row) => Number(row.dataset.testid.replace("assign-para-", ""))));
      check("three As-is picked", asisIds.length === 3, JSON.stringify(asisIds));
      const tobePicked = [nodes["ch1/1.1"], nodes["ch2/2.1"], nodes["ch3"]];
      await clickTobe(page, tobePicked[0]);
      for (const id of tobePicked.slice(1)) await page.locator(`[data-testid="assign-para-${id}"] .tree-tx`).click({ modifiers: ["ControlOrMeta"] }); // 맥 Control+클릭은 오른쪽 클릭이다
      const tobeIds = await page.evaluate((ids) => [...document.querySelectorAll('[data-testid="assign-tobe"] [data-testid^="assign-para-"]')].map((row) => Number(row.dataset.testid.replace("assign-para-", ""))).filter((id) => ids.includes(id)), tobePicked);
      check("the band reads 3 → 3", (await getText(page, "assign-multi-count")).replace(/\s+/g, "") === "3→3", await getText(page, "assign-multi-count"));
      const before = (await readMappings(page, bundleId)).revision;
      await page.keyboard.press("Enter");
      await wait(page, "assign-pair");
      check("Pair in order is the default", (await page.locator('[data-testid="assign-pair-way-pairs"]').getAttribute("aria-checked")) === "true");
      check("the dialog lists three rows", (await page.locator('[data-testid^="assign-pair-row-"]').count()) === 3);
      check("the send button says three pairs", (await page.locator('[data-testid="assign-pair-send"]').innerText()).includes("3 pairs"), await page.locator('[data-testid="assign-pair-send"]').innerText());
      await takeShot("assign-pair-dialog.png");
      // As-is는 Tree 차례 그대로(P12) - 셋째 행에서 [ 는 To-be를 위 행에 얹고(1:2), 둘째 행에서 Shift+[ 는 떼어 되돌린다
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("[");
      await page.locator('[data-testid="assign-pair-stack-cell-1"]').waitFor({ timeout: T });
      const asisInRow2 = await page.locator('[data-testid="assign-pair-row-2"] [data-testid^="assign-pair-asis-"]').count();
      await takeShot("assign-pair-stacked.png");
      check("[ puts a To-be on the row above while the As-is rows stay", asisInRow2 === 1 && (await page.locator('[data-testid="assign-pair-send"]').innerText()).includes("2 pairs"), await page.locator('[data-testid="assign-pair-send"]').innerText());
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Shift+[");
      await page.locator('[data-testid="assign-pair-stack-cell-1"]').waitFor({ state: "detached", timeout: T });
      check("Shift+[ takes it off again", (await page.locator('[data-testid="assign-pair-send"]').innerText()).includes("3 pairs"));
      // 밀어 둔 To-be는 아래 행의 ↑(빈 위 행으로 올리기)로 되돌린다 - 위 칸이 비어도 단추가 선다
      await page.locator('[data-testid="assign-pair-row-1"]').hover();
      await page.locator('[data-testid="assign-pair-push-1"]').click();
      await page.locator('[data-testid="assign-pair-row-2"]').hover();
      const upButton = page.locator('[data-testid="assign-pair-stack-2"]');
      await upButton.waitFor({ timeout: T });
      check("a pushed To-be shows the up button into the empty row", (await upButton.getAttribute("aria-label")) === "Move up into the empty row above", await upButton.getAttribute("aria-label"));
      await upButton.click();
      await page.locator('[data-testid="assign-pair-row-3"]').waitFor({ state: "detached", timeout: T });
      check("↑ fills the empty row again", (await page.locator('[data-testid="assign-pair-send"]').innerText()).includes("3 pairs"));
      // 민 바로 그 행(짝 없음)에서 Shift+] 는 빈 칸을 닫는다 - 창 안의 Ctrl+Z · Ctrl+Y는 표만 되돌리고 다시 한다
      const rowThree = page.locator('[data-testid="assign-pair-row-3"]');
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("]");
      await rowThree.waitFor({ timeout: T });
      await page.locator('[data-testid="assign-pair-pull-1"]').waitFor({ timeout: T });
      await page.waitForTimeout(700);
      await takeShot("assign-pair-gap.png");
      await page.keyboard.press("Shift+]");
      await rowThree.waitFor({ state: "detached", timeout: T });
      check("Shift+] on the empty row a push left closes it", (await page.locator('[data-testid="assign-pair-send"]').innerText()).includes("3 pairs"));
      await page.keyboard.press("ControlOrMeta+z");
      await rowThree.waitFor({ timeout: T });
      await page.keyboard.press("ControlOrMeta+y");
      await rowThree.waitFor({ state: "detached", timeout: T });
      check("Ctrl+Z and Ctrl+Y step through the table inside the window", (await page.locator('[data-testid="assign-pair"]').count()) === 1);
      await page.keyboard.press("Enter");
      await page.locator('[data-testid="assign-pair"]').waitFor({ state: "detached", timeout: T });
      for (const id of asisIds) await waitChip(page, id, "node");
      const mappings = await readMappings(page, bundleId);
      const sent = asisIds.map((id) => mappings.rows.filter((row) => row.source_kind === "paragraph" && row.source_id === id).map((row) => row.target_paragraph_id));
      check("each As-is went to its partner in Tree order", JSON.stringify(sent) === JSON.stringify(tobeIds.map((id) => [id])), JSON.stringify({ sent, tobeIds }));
      check("three pairs went in one save", mappings.revision === before + 1, String(mappings.revision - before));
      // 보낸 뒤에도 고름은 그대로(사용자 요청 2026-12-29) - 그래서 Enter를 더 눌러도 창이 다시 뜨거나 또 저장되지 않는다
      await page.locator('[data-testid^="assign-para-"][data-confirmed]').first().waitFor({ state: "detached", timeout: T });
      check("the picks stay after sending", (await getText(page, "assign-multi-count")).replace(/\s+/g, "") === "3→3" && (await page.locator('[data-testid="assign-asis"] [data-testid^="assign-para-"][data-selected]').count()) === 3);
      await page.keyboard.press("Enter");
      await page.getByText("Already sent - change the pick to send again.").waitFor({ timeout: T });
      check("a second Enter on the same picks sends nothing", (await page.locator('[data-testid="assign-pair"]').count()) === 0 && (await readMappings(page, bundleId)).revision === before + 1);
      await page.keyboard.press("Control+z");
      for (const id of asisIds) await waitChip(page, id, "unassigned");
      check("one Ctrl+Z brought all three back", (await readMappings(page, bundleId)).rows.every((row) => !asisIds.includes(row.source_id)));
    });
  });

  // 섞어 고르기(사용자 결정 2026-12-29) - Ctrl로 문단과 줄을, 여러 문단의 줄을 함께 고르고 모두 보낸다. 두 Tree가 같은 규칙 · 같은 상자이고 오른쪽 끝이 곧다.
  // 표는 다른 것과 섞이지 않고, 표 하나를 고르면 짝 창이 아니라 이름 창이 선다
  await runStep("assign: a paragraph, its lines and lines of another paragraph are picked together, sent in one go and undone, table rows join and whole tables stay on their own", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, asis, tobe }) => {
      const isPlain = (line) => line.table_index === null && line.kind !== "figure" && line.object == null;
      const findPair = (documents) => {
        const found = documents.flatMap((document) => document.paragraphs).filter((item) => !item.hidden && contentLinesOf(item).some(isPlain));
        if (found.length < 2) throw new Error("the demo has no two paragraphs with a plain line below the head");
        return found.slice(0, 2);
      };
      const lineOf = (line) => page.locator(`[data-testid="assign-line-${line.id}"]`);
      const add = { modifiers: ["ControlOrMeta"] };
      const readRight = async (locator) => { const box = await locator.boundingBox(); return Math.round(box.x + box.width); };
      await openAssign(page, bundleId);
      /** 그 줄이 보이게 - 누른 문단은 저절로 열리니 닫혀 있을 때만 연다 */
      const openToLine = async (paragraphId, line) => {
        await page.waitForTimeout(600); // 앞서 저절로 열린 문단이 닫히는 움직임이 끝난 뒤에 본다
        if ((await lineOf(line).count()) === 0) await page.locator(`[data-testid="assign-para-${paragraphId}-toggle"]`).click();
        await lineOf(line).waitFor({ timeout: T });
      };
      /** 문단 하나 + 그 줄 하나 + 다른 문단의 줄 하나 */
      const pickMixed = async (side, documents) => {
        const [first, second] = findPair(documents);
        const list = page.locator(`[data-testid="assign-${side}"]`);
        const own = contentLinesOf(first).find(isPlain);
        const other = contentLinesOf(second).find(isPlain);
        await (side === "asis" ? clickAsis : clickTobe)(page, first.id);
        await openToLine(first.id, own);
        await lineOf(own).click(add);
        await openToLine(second.id, other);
        await lineOf(other).click(add);
        await readUntil(() => list.locator(".asg-line[data-selected]").count(), (n) => n === 2);
        const title = page.locator(`[data-testid="assign-para-${first.id}"]`);
        check(`${side}: the paragraph and both lines are picked and boxed`, (await list.locator(".asg-line[data-box-first][data-box-last]").count()) === 2 && (await list.locator(".tree-row[data-sel-block]").count()) === 1 && (await title.getAttribute("data-sel-block")) === "");
        check(`${side}: the paragraph picked only by its line keeps the lower tone`, (await page.locator(`[data-testid="assign-para-${second.id}"]`).getAttribute("data-ancestor-of-selected")) === "");
        const rights = [await readRight(title), await readRight(lineOf(own)), await readRight(lineOf(other))];
        check(`${side}: the boxes end on one straight right edge`, new Set(rights).size === 1, rights.join());
        return { first, second, own, other };
      };
      const from = await pickMixed("asis", asis);
      check("the band counts paragraphs and lines apart", (await getText(page, "assign-multi-head")).includes("1 paragraph + 2 lines"), await getText(page, "assign-multi-head"));
      const target = findPair(tobe)[1];
      await clickTobe(page, target.id);
      await page.keyboard.press("Enter");
      const sent = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 3);
      check("Enter sends the paragraph and the two lines at once, without asking", sent.rows.map((row) => `${row.source_kind}:${row.source_id}`).sort().join() === [`line:${from.own.id}`, `line:${from.other.id}`, `paragraph:${from.first.id}`].sort().join(), JSON.stringify(sent.rows.map((row) => [row.source_kind, row.source_id])));
      await page.keyboard.press("Control+z");
      check("one Ctrl+Z takes all three back", (await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 0)).rows.length === 0);

      await page.keyboard.press("Escape");
      await pickMixed("asis", asis);
      await pickMixed("tobe", tobe);
      await takeShot("assign-mixed-pick.png");
      await page.keyboard.press("Enter");
      await wait(page, "assign-pair");
      check("mixed picks pair in Tree order", (await page.locator('[data-testid^="assign-pair-row-"]').count()) === 3 && (await page.locator('[data-testid="assign-pair-way-pairs"]').getAttribute("aria-checked")) === "true");
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="assign-pair"]').waitFor({ state: "detached", timeout: T });

      // 표의 행은 다른 것과 섞이고(사용자 결정 2026-12-30), 표 전체는 따로만 - 고른 것이 있을 때 머리를 Ctrl로 누르면 더해지지 않는다. 표 하나로는 짝 창 없이 이름 창
      const tableHost = tobe.flatMap((document) => document.paragraphs.map((paragraph) => ({ document, paragraph }))).flatMap(({ document, paragraph }) => {
        const line = paragraph.hidden ? undefined : contentLinesOf(paragraph).find((one) => one.table_index !== null && document.tables?.find((table) => table.index === one.table_index)?.box_index != null && document.lines.find((head) => head.id === paragraph.head_line_id)?.table_index !== one.table_index);
        return line === undefined ? [] : [{ paragraph, line, box: document.tables.find((table) => table.index === line.table_index).box_index }];
      })[0];
      if (tableHost === undefined) throw new Error("the To-be demo has no table box");
      await openToLine(tableHost.paragraph.id, tableHost.line);
      const nPicked = () => page.locator('[data-testid="assign-tobe"] .asg-line[data-selected]').count();
      const nBefore = await nPicked();
      const box = `assign-table-box-${tableHost.paragraph.id}-${tableHost.box}`;
      await lineOf(tableHost.line).click(add);
      await readUntil(nPicked, (n) => n === nBefore + 1);
      check("a table row joins the other picks, and the head counts it", (await lineOf(tableHost.line).getAttribute("data-selected")) === "" && /^1 (row|line) picked$/.test(await getText(page, `${box}-pick`)) && (await page.locator(`[data-testid="${box}"][data-picked]`).count()) === 0, await getText(page, `${box}-pick`));
      check("the band marks it as a table row", (await page.locator(`[data-testid="assign-multi-tobe-line-${tableHost.line.id}"]`).innerText()).includes("table row"));
      await takeShot("assign-mixed-table-row.png");
      await page.locator(`[data-testid="${box}-head"]`).click(add);
      await page.getByText("A whole table is picked on its own", { exact: false }).first().waitFor({ timeout: T });
      check("a whole table is not added to other picks", (await nPicked()) === nBefore + 1 && (await page.locator(`[data-testid="${box}"][data-picked]`).count()) === 0);
      await page.locator(`[data-testid="assign-table-box-${tableHost.paragraph.id}-${tableHost.box}-head"]`).click();
      await page.locator(`[data-testid="assign-table-box-${tableHost.paragraph.id}-${tableHost.box}"][data-picked]`).waitFor({ timeout: T });
      check("the head says the whole table is picked", (await getText(page, `${box}-pick`)) === "Whole table");
      check("the band counts the table as one", (await getText(page, "assign-multi-tobe-count")) === "1" && (await getText(page, "assign-multi-head")).includes("whole table"), await getText(page, "assign-multi-head"));
      await takeShot("assign-mixed-table.png");
      await page.keyboard.press("Enter");
      await page.locator('[data-testid="assign-gate"], [data-testid="assign-pair"]').first().waitFor({ timeout: T });
      check("several As-is to one table open the name window, not the pair window", (await page.locator('[data-testid="assign-pair"]').count()) === 0);
    });
  });

  // 받은 곳 용지(사용자 요청 2026-12-29) - 같은 문서로 함께 간 문단은 고른 문단의 용지 안에 점선으로, 누르면 그 Tree의 줄이 반짝이고 고름은 그대로.
  // 이어서 위에 펼친 내용이 닫혀도 고른 줄의 화면 높이가 그대로인지(두 Tree의 같은 부품이라 As-is에서)
  await runStep("assign: a received place in the same document shares one sheet, pressing it flashes the row and keeps the pick - a picked row keeps its height while the one above closes", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      await clickAsis(page, groups["7.2"].id);
      await clickTobe(page, nodes["ch1/1.1"]);
      await page.locator(`[data-testid="assign-para-${nodes["ch1/1.2"]}"] .tree-tx`).click({ modifiers: ["ControlOrMeta"] });
      await page.keyboard.press("Enter");
      await waitChip(page, groups["7.2"].id, "node");
      await page.keyboard.press("Escape");
      await clickTobe(page, nodes["ch1/1.1"]);
      await wait(page, "assign-received-links");
      const also = page.locator(`[data-testid="assign-received-mark-${nodes["ch1/1.2"]}"]`);
      check("the other place in the same document is on the picked sheet, dashed", (await also.getAttribute("data-also")) === "" && (await also.locator("xpath=ancestor::*[contains(@class,'asg-rcv-sheet')]").getAttribute("data-tone")) === "main");
      check("Next Unassigned sits in the head, which does not scroll", (await page.locator('[data-testid="assign-received-head"] [data-testid="assign-received-next-unassigned"]').count()) === 1);
      await takeShot("assign-received-one-sheet.png");
      await also.hover();
      await page.locator(`[data-testid="assign-para-${nodes["ch1/1.2"]}"][data-linked]`).waitFor({ timeout: T });
      for (const [name, id] of [["As-is", groups["7.2"].id], ["To-be", nodes["ch1/1.2"]]]) {
        const flashed = page.locator(`[data-testid="assign-para-${id}"][data-flash]`);
        await page.locator(`[data-testid="assign-received-mark-${id}"]`).click();
        await flashed.waitFor({ timeout: T });
        check(`the ${name} row flashes and is not picked`, (await page.locator('[data-testid="assign-asis"] [data-cursor]').count()) === 0 && (await page.locator(`[data-testid="assign-para-${nodes["ch1/1.1"]}"][data-picked]`).count()) === 1);
        await flashed.waitFor({ state: "detached", timeout: T });
      }

      await page.setViewportSize({ width: 1280, height: 460 }); // 낮은 창 - 짧은 시험 문서도 굴러가게
      await clickAsis(page, groups["7.1"].id);
      await wait(page, `assign-para-${groups["7.1"].id}-lines`);
      await page.waitForTimeout(500);
      const readTop = () => page.evaluate((id) => {
        const row = document.querySelector(`[data-testid="assign-para-${id}"]`);
        const list = row.closest("[data-fold-motion]");
        return { top: row.getBoundingClientRect().top - list.getBoundingClientRect().top, scroll: list.scrollTop };
      }, groups["7.2"].id);
      // 7.1의 펼친 줄이 화면 위 끝에 걸치게 굴려 둔다 - 브라우저가 스스로 보정하지 못하는 자리다
      await page.evaluate((id) => {
        const row = document.querySelector(`[data-testid="assign-para-${id}"]`);
        const list = row.closest("[data-fold-motion]");
        list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 50;
      }, groups["7.2"].id);
      await page.waitForTimeout(200);
      const beforeTop = await readTop();
      await page.locator(`[data-testid="assign-para-${groups["7.2"].id}"] .tree-tx`).click();
      await page.locator(`[data-testid="assign-para-${groups["7.1"].id}-lines"]`).waitFor({ state: "detached", timeout: T });
      await page.waitForTimeout(400);
      const afterTop = await readTop();
      check("the picked row keeps its height while the lines above close", afterTop.scroll < beforeTop.scroll && (Math.abs(afterTop.top - beforeTop.top) <= 2 || afterTop.scroll === 0), JSON.stringify({ beforeTop, afterTop }));
    });
  });

  // 보낸 뒤 넘어가기(사용자 요청 2026-12-06) - Enter로 보내면 그 묶음 줄에 확정 표시(data-confirmed · ✓)가 잠깐 서고(판 data-advance="dwell", 약 0.4초) 그 뒤 다음 미배정으로 간다.
  // 머무는 동안 J는 넘어가기를 버리고 J가 가리킨 곳으로, 머무는 동안 다시 누른 Enter는 바로 넘어가기만 하고 새 묶음에 보내지 않는다(두 번 보내기 방지).
  // 7.2 · 7.3을 단추로 먼저 보내 두어 차례상 다음 묶음(J)과 다음 미배정(넘어가기)이 갈린다
  await runStep("assign: Enter marks the sent group, then moves on - J while it waits goes where J says, a second Enter only hurries the move", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      for (const key of ["7.2", "7.3"]) {
        await clickAsis(page, groups[key].id);
        await clickTobe(page, nodes["ch3"]);
        await page.locator('[data-testid="assign-do-assign"]').click();
        await waitChip(page, groups[key].id, "node");
      }

      // Enter - 확정 표시가 서고 커서는 잠깐 7.1에 머문 뒤, 보낸 7.2를 건너 다음 미배정 7.2.1로
      await clickAsis(page, groups["7.1"].id);
      await clickTobe(page, nodes["ch1/1.1"]);
      await page.keyboard.press("Enter");
      const marked = await readAdvanceMark(page, groups["7.1"].id);
      check("Enter marks the sent group with a check and stays on it for a moment", marked.confirmed && marked.check && marked.advance === "dwell" && marked.cursor, JSON.stringify(marked));
      await waitCursor(page, groups["7.2.1"].id);
      check("then it moves on to the next unassigned group and the mark goes", (await page.locator('[data-testid^="assign-para-"][data-confirmed]').count()) === 0, String(await cursorId(page)));

      // 머무는 동안 J - 넘어가기(7.4)가 아니라 J가 가리킨 7.3(보냄)으로 가고, 머묾이 지나도 그대로
      await clickTobe(page, nodes["ch1/1.2"]);
      await page.keyboard.press("Enter");
      await page.keyboard.press("j");
      await page.waitForTimeout(ADVANCE_WAIT);
      check("J while it waits goes to the next group in order, not to the next unassigned", (await cursorId(page)) === groups["7.3"].id, String(await cursorId(page)));
      await waitChip(page, groups["7.2.1"].id, "node");

      // 머무는 동안 다시 Enter - 바로 다음 미배정(7.4.1)으로 가기만 하고, 그 묶음에는 보내지 않는다
      await clickAsis(page, groups["7.4"].id);
      await clickTobe(page, nodes["ch2/2.1"]);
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
      // 머리 글 줄(head_line_id)은 묶음 행이 보이고 줄 목록에 없다(1차 T1)
      const lines = contentLinesOf(group);

      // 묶음을 보내고, 펼쳐 줄 하나만 다른 곳으로(N9-AC3)
      await clickAsis(page, group.id);
      await clickTobe(page, nodes["ch1/1.2"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, group.id, "node");
      // 고른 묶음을 다시 누르면 저절로 연 줄이 접힌다(사용자 요청 2026-12-07) - 접히기를 기다려 →로 남겨 편다
      await clickAsis(page, group.id);
      await readUntil(() => page.locator(`[data-testid="assign-para-${group.id}-lines"]`).count(), (n) => n === 0);
      // 줄 펼치기는 → (Space는 바닥 시트의 글쇠가 됐다 - 사용자 결정 2026-12-05 D23)
      await page.keyboard.press("ArrowRight");
      await wait(page, `assign-para-${group.id}-lines`);
      const [sent] = lines;
      // 머리 글 줄은 한 번만 - 묶음 행이 보이고 줄 목록에 다시 서지 않는다. 그 줄의 나누기는 묶음 행 메뉴로 옮겨 간다(1차 T1)
      check("the heading line is not repeated under the group row", group.head_line_id != null && (await page.locator(`[data-testid="assign-line-${group.head_line_id}"]`).count()) === 0, String(group.head_line_id));
      await clickParagraphMenu(page, group.id);
      const splitItem = page.locator(`[data-testid="assign-menu-paragraph-${group.id}-para-split_line"]`);
      check("the paragraph row menu splits the head line", (await splitItem.count()) === 1 && (await splitItem.isEnabled()));
      // 나누기 창은 열 때만 서버에 문장 경계를 묻고, 경계가 하나 이상이면 Split by sentence · n pieces를 보인다(C5)
      const cuts = (await json(await callApi(page, "GET", `/bundles/${bundleId}/lines/${group.head_line_id}/sentence-cuts`))).cuts;
      const cutsRead = page.waitForResponse((response) => response.url().includes(`/lines/${group.head_line_id}/sentence-cuts`), { timeout: T });
      await splitItem.click();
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
      check("the lines inherit the group's target", (await page.locator(`[data-testid="assign-line-${sent.id}-chip"]`).getAttribute("data-inherited")) === "paragraph");
      // 줄을 고른 동안 같은 묶음의 다른 줄은 한 번 누르기로 옮겨 간다(사용자 요청 2026-12-08) - 7.2.1은 머리 글 줄 밖의 줄이 하나라(1차 T1) 줄이 둘인 7.1에서 본다
      const other = groups["7.1"];
      const pair = contentLinesOf(other);
      await clickAsis(page, other.id);
      await wait(page, `assign-para-${other.id}-lines`);
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("the first press on a line keeps its group picked", (await getText(page, "assign-panel-count")).trim() !== "Lines picked: 1");
      check("a group pick keeps the paragraph head", (await page.locator('[data-testid="assign-panel-line-title"]').count()) === 0);
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("the panel counts the picked line", (await getText(page, "assign-panel-count")).trim() === "Lines picked: 1", await getText(page, "assign-panel-count"));
      // 줄을 고르면 머리도 그 줄 - 큰 제목은 그 줄 글, 문단은 경로 줄로, 글 상자는 고른 줄 + 문단의 다른 줄 수(사용자 결정 2026-12-14 안 A)
      check(
        "the panel head turns to the picked line",
        (await getText(page, "assign-panel-line-title")).trim() === pair[0].text.trim() &&
          (await getText(page, "assign-panel-crumb-paragraph")).includes(other.label) &&
          (await page.locator('[data-testid="assign-panel-text-body"] p').count()) === 1 &&
          (await page.locator('[data-testid="assign-panel-text-other"]').count()) === 1,
        `${await getText(page, "assign-panel-line-title")} | ${await getText(page, "assign-panel-crumb-paragraph")}`,
      );
      await page.locator(`[data-testid="assign-line-${pair[1].id}"]`).click();
      check("one press moves the line pick to another line of the same group", (await page.locator(`[data-testid="assign-line-${pair[1].id}"]`).getAttribute("data-selected")) === "" && (await page.locator(".asg-line[data-selected]").count()) === 1);
      await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).click();
      check("and one press moves it back", (await page.locator(`[data-testid="assign-line-${pair[0].id}"]`).getAttribute("data-selected")) === "" && (await page.locator(".asg-line[data-selected]").count()) === 1);
      // 7.2.1로 돌아와 그 줄을 고른다(→로 연 줄은 남아 있다)
      await clickAsis(page, group.id);
      await wait(page, `assign-para-${group.id}-lines`);
      await page.locator(`[data-testid="assign-line-${sent.id}"]`).click();
      await page.locator(`[data-testid="assign-line-${sent.id}"]`).click();
      check("the panel counts the picked line of 7.2.1", (await getText(page, "assign-panel-count")).trim() === "Lines picked: 1", await getText(page, "assign-panel-count"));
      await clickTobe(page, nodes["ch3"]);
      await page.keyboard.press("Enter");
      await waitChip(page, group.id, "split");
      const lineChip = page.locator(`[data-testid="assign-line-${sent.id}-chip"]`);
      check("the line carries its own chip", (await lineChip.innerText()).includes("Chapter 3") && (await lineChip.getAttribute("data-inherited")) === null, await lineChip.innerText());
      check("the strip counts one split group", (await count(page, "split")) === 1);
      check("sending a line stays in the group", (await cursorId(page)) === group.id);
      await takeShot("assign-split.png");

      // 거름 - Split만. 거름 보기(D15)라 위 묶음 7.2는 톤 다운으로 남고, 맞는 묶음은 그 하나다
      await pickFilter(page, "split");
      check(
        "the Split filter leaves that group only, under its parent group toned down",
        (await page.locator('[data-testid^="assign-para-"][data-state]:not([data-tone="ancestor"])').count()) === 1 &&
          (await page.locator(`[data-testid="assign-para-${group.id}"]`).count()) === 1 &&
          (await page.locator(`[data-testid="assign-para-${groups["7.2"].id}"][data-tone="ancestor"]`).count()) === 1,
      );
      await pickFilter(page, "all");

      // 그림 줄 - 오브젝트 시작 줄(표 밖 그림)이면 고를 수 있어 흐리지 않고, 아니면 흐리게 보이기만 한다(사용자 결정 2026-12-10 줄 단위 매핑 설계
      // L-objline - 전에는 그림 줄을 늘 흐리게 봤다). 판정은 서버 object.can_pick
      const withFigure = groups["7.3"];
      const figure = bodyLinesOf(withFigure).find((line) => line.kind === "figure");
      await page.locator(`[data-testid="assign-para-${withFigure.id}-toggle"]`).click();
      const figureRow = page.locator(`[data-testid="assign-line-${figure?.id}"]`);
      await figureRow.waitFor({ timeout: T });
      const isPickable = figure?.object?.can_pick === true;
      check(
        "a figure line is dimmed only when the server does not let it be picked",
        figure !== undefined && ((await figureRow.getAttribute("data-dim")) === null) === isPickable && ((await figureRow.getAttribute("role")) === "option") === isPickable,
        JSON.stringify(figure?.object),
      );

      // 문서째 보내기 - 모든 묶음이 흐린 물려받은 칩, 그 가운데 하나만 따로 보내면 그 묶음만 진한 칩(N9-AC2)
      const second = asis[1];
      await clickTobe(page, nodes["ch1"]);
      await page.locator(`[data-testid="assign-doc-${second.id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-document-${second.id}-assign"]`).click();
      const sentStates = (await readMappings(page, bundleId)).paragraphs;
      const content = second.paragraphs.filter((item) => {
        const state = sentStates.find((one) => stateId(one) === item.id);
        return state !== undefined && !state.hidden && state.state !== "empty";
      });
      for (const item of content) await waitChip(page, item.id, "node");
      // 물려받음은 보낸 곳 칩의 것이다 - 첫 칩이 아니면 팝오버에서(D8)
      const inherited = [];
      for (const item of content) inherited.push(await (await toneChipOf(page, item.id)).getAttribute("data-inherited"));
      await page.mouse.move(0, 0);
      check("every group of the document shows the inherited chip", inherited.every((value) => value === "document"), JSON.stringify(inherited));
      check("the document row shows its target and progress", (await getText(page, `assign-doc-${second.id}-chip`)).includes("Chapter 1") && (await getText(page, `assign-doc-${second.id}-progress`)).trim() === `${content.length} / ${content.length}`, await getText(page, `assign-doc-${second.id}-progress`));
      await clickAsis(page, content[1].id);
      check("the panel says the group follows the document", (await page.locator('[data-testid="assign-targets-inherited"]').count()) === 1);
      await clickTobe(page, nodes["ch2/2.1"]);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await (await toneChipOf(page, content[1].id)).and(page.locator(":not([data-pending]):not([data-inherited])")).waitFor({ timeout: T });
      await chipOf(page, content[1].id).and(page.locator(":not([data-pending])")).waitFor({ timeout: T });
      const ownText = await nodeChipText(page, content[1].id);
      const othersFrom = await (await toneChipOf(page, content[0].id)).getAttribute("data-inherited");
      await page.mouse.move(0, 0);
      check("the group sent on its own has a chip of its own, the others still inherit", ownText.includes("Chapter 2 › 2.1") && othersFrom === "document", JSON.stringify({ ownText, othersFrom }));
      await takeShot("assign-inherited.png");

      // 찾기(/ - 두 Tree에 하나, D14) · 섹션 글 펼치기
      await clickAsis(page, group.id);
      await page.keyboard.press("/");
      check("the slash key puts the cursor in the find bar", await page.locator('[data-testid="assign-tree-search"]').evaluate((el) => el === document.activeElement));
      // 한 문단 모델: 문단 제목은 제 대표 줄 글이다 - Chapter 3의 머리 칸은 "Chapter 3."뿐이라 옛 목차 제목 Cleanup은 그 문단에 없고, 제 글 "Use dry wipes only."로 찾는다
      await page.keyboard.type("dry wipes");
      await page.locator(`[data-testid="assign-para-${nodes["ch1/1.1"]}"]`).waitFor({ state: "detached", timeout: T });
      check("the search keeps the matching section", (await page.locator(`[data-testid="assign-para-${nodes["ch3"]}"]`).count()) === 1);
      await page.locator('[data-testid="assign-tree-search"]').fill("");
      // 펼침 점(줄 열기)은 아래 문단이 없는 문단에만 선다 - 1.1은 글자 문단 A · B를 자식으로 둬 접기 점이라, 자식 없이 글이 있는 Appendix 1로 본다
      await page.locator(`[data-testid="assign-para-${nodes["Appendix 1"]}-toggle"]`).click();
      await wait(page, `assign-para-${nodes["Appendix 1"]}-lines`);
      check("a section opens to its text", (await getText(page, `assign-para-${nodes["Appendix 1"]}-lines`)).trim().length > 0);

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
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        // 내용 줄이 있는 섹션의 카드를 가리킨다 - 첫 추천은 글자 행 A(제 줄 하나뿐, 펼칠 내용이 없다 - 작은 단위 먼저, 사용자 결정 2026-12-15)라 그 윗 단계 1.1
        const nodeId = String(nodes["ch1/1.1"]);
        const card = page.locator(`[data-testid^="assign-recommend-"][data-node="${nodeId}"]`);
        await card.waitFor({ timeout: T });
        check("no section lines are open before pointing", (await page.locator(`[data-testid="assign-para-${nodeId}-lines"]`).count()) === 0);
        await card.click();
        await page.locator(`[data-testid^="assign-recommend-"][data-node="${nodeId}"][data-armed]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-para-${nodeId}-lines"]`).waitFor({ timeout: T });
        check("the pointed section shows its lines and the pointed paint", (await page.locator(`[data-testid="assign-para-${nodeId}"][data-pointed]`).count()) === 1);
        // 굴림은 머리를 판 가운데 조금 위에 두어 펼친 내용이 보이게(사용자 요청 2026-12-06 - 판 끝에 겨우 걸리면 아코디언이 보이지 않았다). 아코디언 · 내용 받기가 끝날 때까지 기다린다
        const readPlace = (id) => {
          const pane = document.querySelector('[data-testid="assign-tobe-list"]')?.getBoundingClientRect();
          const head = document.querySelector(`[data-testid="assign-para-${id}"]`)?.getBoundingClientRect();
          const last = [...document.querySelectorAll(`[data-testid="assign-para-${id}-lines"] .asg-line`)].at(-1)?.getBoundingClientRect();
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

        // 글이 거의 같은 섹션이 1순위, 근거는 Text, 첫째에 Enter 표시(N8-AC1) - 작은 단위 먼저(사용자 결정 2026-12-15)라 단계 1.1 아래 글자 행 A
        await clickAsis(page, groups["7.1"].id);
        await first(nodes["ch1/1.1/A"]).waitFor({ timeout: T });
        check("the section with the same text is first, with the Text tag", (await page.locator('[data-testid="assign-recommend-1-text"]').count()) === 1 && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) <= 3);
        check("Enter goes to the first suggestion", (await page.locator('[data-testid="assign-recommend-enter"]').count()) === 1);
        await takeShot("assign-recommend.png");

        // 1을 한 번 누르면 가리키기만 하고, 같은 1을 한 번 더 누르면 보낸다(사용자 결정 2026-12-05 D20) - 칩이 바뀌고 다음 미배정으로, 행은 recommended로 남는다
        await page.keyboard.press("1");
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        check("the first 1 only points at the first suggestion", (await cursorId(page)) === groups["7.1"].id && (await readMappings(page, bundleId)).rows.length === 0, String(await cursorId(page)));
        // 가리킨 추천은 Enter가 갈 곳 - 그 선이 흐르는 Enter 선(next)이다(사용자 요청 2026-12-06, 전에는 가리킨 추천 실선 pt)
        await page.locator(`[data-testid="assign-links"] path[data-kind="next"][data-to="n${nodes["ch1/1.1/A"]}"]`).first().waitFor({ state: "attached", timeout: T });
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
        await clickAsis(page, groups["7.4"].id);
        await clickTobe(page, nodes["ch2/2.1"]);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.4"].id, "node");
        check("a section picked in the tree is sent as human", (await readMappings(page, bundleId)).rows.some((row) => row.source_id === groups["7.4"].id && row.origin === "human" && row.target_paragraph_id === nodes["ch2/2.1"]));
        await waitCursor(page, groups["7.5"].id);
        check("Enter after the send moved on to 7.5", (await cursorId(page)) === groups["7.5"].id, String(await cursorId(page)));
        // 한 문단 모델: 글자 문단(A-1 "Tell the supervisor …")이 제 문단이라 글로 1순위가 되고, 앞 묶음이 간 2.1은 가산 · Prev를 받아 후보에 든다
        // (1순위는 아니다 - backend tests/test_recommend_api.py test_the_previous_paragraph_target_turns_an_unclear_paragraph, 스텝 3)
        const lifted = page.locator(`[data-testid^="assign-recommend-"][data-node="${nodes["ch2/2.1"]}"]`);
        await lifted.waitFor({ timeout: T });
        const liftedRank = (await lifted.getAttribute("data-testid")).replace("assign-recommend-", "");
        check("the next group's suggestions carry where the group before went, tagged Prev", (await page.locator(`[data-testid="assign-recommend-${liftedRank}-prev"]`).count()) === 1, liftedRank);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 추천 카드는 한 번 누르면 가리키기만, 두 번 눌러야 보낸다(사용자 결정 2026-12-16). 두 번 누르기의 둘째가 옆 카드에 떨어지지 않게 누른 카드는 제자리에 있어야 한다 -
  // 카드 맨 아래를 사람처럼 사이를 두고(120ms) 누른다
  await runStep("assign: a click on a suggestion only points, a double click sends it, and the card stays under the mouse", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups }) => {
        // 첫 카드의 근거 줄을 길게 - 가리킨 카드(글 3줄)가 접히면 아래 카드가 밀리는 최악의 꼴
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        const card = (n) => page.locator(`[data-testid="assign-recommend-${n}"][data-node]`);
        await card(2).waitFor({ timeout: T });
        await page.evaluate(() => {
          const button = document.querySelector('[data-testid="assign-recommend-1"]');
          const text = button.querySelector(".asg-tcard-s") ?? button.appendChild(Object.assign(document.createElement("span"), { className: "asg-tcard-s" })); // 시드의 첫 카드(글자 행 A)는 둘째 줄이 없다
          text.append(" long reason line".repeat(20));
        });
        check("the first card has a long second row to fold", (await card(1).evaluate((el) => el.querySelector(".asg-tcard-s")?.getBoundingClientRect().height ?? 0)) > 40);
        await page.waitForTimeout(600); // 목록이 나타나는 움직임이 끝난 뒤
        await card(1).click();
        await page.waitForTimeout(600); // 두 번 누르기로 이어지지 않게 사이를 둔다
        await card(1).click();
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        await page.waitForTimeout(600);
        check("clicking the pointed card again does not send", (await cursorId(page)) === groups["7.1"].id && (await readMappings(page, bundleId)).rows.length === 0);

        const last = (await card(3).count()) === 1 ? 3 : 2;
        const target = Number(await card(last).getAttribute("data-node"));
        // 칸을 바닥까지 굴린 채로 - 카드 아래 그림의 높이가 바뀌면 브라우저가 굴림을 되잡아 카드가 밀린다
        await page.evaluate(() => { const body = document.querySelector('[data-testid="assign-send"] .asg-ibd'); body.scrollTop = body.scrollHeight; });
        await page.waitForTimeout(200);
        const slotHeight = () => page.locator('[data-testid="assign-picture-slot"]').evaluate((el) => el.getBoundingClientRect().height);
        const slotBefore = await slotHeight();
        const before = await card(last).boundingBox();
        await page.mouse.move(before.x + 40, before.y + before.height - 4);
        await page.mouse.down({ clickCount: 1 });
        await page.mouse.up({ clickCount: 1 });
        await page.waitForTimeout(120);
        const after = await card(last).boundingBox();
        check("the clicked card does not move between the two clicks", Math.abs(after.y - before.y) < 1, JSON.stringify({ before, after }));
        const drawn = page.locator(`[data-testid="assign-picture-mark-${target}"]`);
        check("the one picture below the cards moves to the clicked suggestion and keeps its height", (await page.locator(".asg-pic").count()) === 1 && (await drawn.getAttribute("data-also")) === null && (await page.locator(`[data-testid="assign-picture-mark-${groups["7.1"].id}"]`).count()) === 1 && (await slotHeight()) === slotBefore);
        await takeShot("assign-recommend-double-click.png");
        await page.mouse.down({ clickCount: 2 });
        await page.mouse.up({ clickCount: 2 });
        await waitChip(page, groups["7.1"].id, "node");
        await waitCursor(page, groups["7.2"].id);
        const rows = (await readMappings(page, bundleId)).rows;
        check("the double click saved that card's section", rows.length === 1 && rows[0].source_id === groups["7.1"].id && rows[0].target_paragraph_id === target && rows[0].origin === "recommended", JSON.stringify(rows));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 줄 칸(사용자 결정 2026-12-15 줄 추천 Q3 B · Q4 A) - 데모 WI에는 긴 섹션이 없어 서버 판정(can_send_lines)은 늘 거짓이다. 추천 응답에서
  // 근거 줄이 있는 후보만 긴 섹션으로 바꿔(판정은 backend tests/test_recommend_api.py가 본다) 호버 단추 · 꼬리표 · 선 · Enter · 줄 대상 저장 · Ctrl+Z를 본다.
  // 줄 보내기 단추는 근거 줄에 올렸을 때만 뜨고 L 글쇠는 없다(사용자 결정 2026-12-15 줄 추천 시안 2)
  await runStep("assign: a long section's card shows a line-send button on its reason line - hover tags the To-be line, Enter sends to its reason lines, Ctrl+Z takes it back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const reasons = new Map();
        await page.route(`**/api/bundles/${bundleId}/recommendations`, async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          for (const item of body.items ?? []) for (const candidate of item.candidates) {
            candidate.can_send_lines = candidate.reason_line_ids.length > 0;
            if (candidate.can_send_lines) reasons.set(candidate.paragraph_id, candidate.reason_line_ids);
          }
          await route.fulfill({ response, json: body });
        });
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        // 7.1의 단계 1.1 카드는 본문 줄 "Look at the level indicator …"가 근거 줄이다(backend test_each_candidate_carries_its_reason_lines), 1위 글자 행 A는 근거가 없다
        const nodeId = nodes["ch1/1.1"];
        const card = page.locator(`[data-testid^="assign-recommend-"][data-node="${nodeId}"]`);
        await card.waitFor({ timeout: T });
        const rank = (await card.getAttribute("data-testid")).replace("assign-recommend-", "");
        const slot = page.getByTestId(`assign-recommend-${rank}-lines`);
        check("only the card with reason lines has a line-send button", (await page.locator('[data-testid^="assign-recommend-"][data-testid$="-lines"]').count()) === 1 && (await slot.count()) === 1);
        check("the line-send button hides until the reason line is hovered", (await slot.getAttribute("data-shown")) === null && (await slot.evaluate((el) => getComputedStyle(el).opacity)) === "0");

        await card.locator(".asg-tcard-n").click(); // 근거 줄 밖 - 두 줄 카드의 한가운데는 근거 줄이다
        await page.locator(`[data-testid="assign-recommend-${rank}"][data-armed]`).waitFor({ timeout: T });
        const lineIds = reasons.get(nodeId) ?? [];
        const reasonLine = page.locator(`[data-testid="assign-line-${lineIds[0]}"]`);
        await page.locator(`[data-testid="assign-line-${lineIds[0]}"][data-reason]`).waitFor({ timeout: T });
        check("pointing the card alone leaves the To-be reason line untagged", (await reasonLine.getAttribute("data-reason-hot")) === null);
        // 근거 줄에 올리면 단추가 뜨고, To-be 근거 줄에 꼬리표 · 테두리, Enter 선이 그 줄로 간다(Enter 표시는 아직 카드 - 섹션째)
        await page.getByTestId(`assign-recommend-${rank}-reason`).hover();
        await page.locator(`[data-testid="assign-recommend-${rank}-lines"][data-shown]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-line-${lineIds[0]}"][data-reason-hot][data-reason-tag]`).waitFor({ timeout: T });
        check("hovering the reason line keeps Enter on the card", (await card.locator('[data-testid="assign-recommend-enter"]').count()) === 1);
        await page.locator('[data-testid="assign-links"] path[data-kind="next"]').first().waitFor({ state: "attached", timeout: T });
        await takeShot("assign-recommend-line-slot.png");
        // 카드 번호 칸으로 옮기면(근거 줄 밖) 단추 · 꼬리표가 걷힌다
        await card.locator(".asg-tcard-n").hover();
        await page.locator(`[data-testid="assign-line-${lineIds[0]}"]:not([data-reason-hot])`).waitFor({ timeout: T });
        check("leaving the reason line hides the button again", (await slot.getAttribute("data-shown")) === null);

        // 단추를 누르면 가리키고(보내지 않는다 - 떠 있는 채 Enter 표시가 단추로), Enter가 근거 줄로 보낸다 - 줄 대상 행
        await page.getByTestId(`assign-recommend-${rank}-reason`).hover();
        await slot.click();
        await page.locator(`[data-testid="assign-recommend-${rank}-lines"][aria-pressed="true"]`).waitFor({ timeout: T });
        check("a click on the button only points", (await readMappings(page, bundleId)).rows.length === 0 && (await slot.locator('[data-testid="assign-recommend-enter"]').count()) === 1);
        await page.mouse.move(0, 0);
        check("a pointed line send stays shown and tagged without the mouse", (await slot.getAttribute("data-on")) === "" && (await reasonLine.getAttribute("data-reason-hot")) === "");
        await page.keyboard.press("Enter");
        await waitCursor(page, groups["7.2"].id);
        const rows = (await readMappings(page, bundleId)).rows;
        check(
          "Enter saved line targets on the reason lines",
          rows.length === lineIds.length && rows.every((row) => row.source_id === groups["7.1"].id && row.target_kind === "line" && lineIds.includes(row.target_line_id) && row.origin === "recommended"),
          JSON.stringify({ rows: rows.map((row) => [row.target_kind, row.target_line_id, row.origin]), lineIds }),
        );
        await page.keyboard.press("Control+z");
        for (const until = Date.now() + T; (await readMappings(page, bundleId)).rows.length > 0 && Date.now() < until; ) await page.waitForTimeout(100);
        check("Ctrl+Z takes the line send back", (await readMappings(page, bundleId)).rows.length === 0);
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
        const nodeRow = (nodeId) => page.locator(`[data-testid="assign-para-${nodeId}"]`);
        const lines = (kind) => page.locator(`[data-testid="assign-links"] path[data-kind="${kind}"]`);
        const waitLine = (kind) => lines(kind).first().waitFor({ state: "attached", timeout: T });
        const [step, chapter] = [nodes["ch1/1.1"], nodes["ch1"]];
        check("the synthetic WI has Chapter 1 and 1.1", step !== undefined && chapter !== undefined, Object.keys(nodes).join(","));

        // 안 보낸 묶음 - 추천으로 옅은 점선, 추천만 밝고 나머지 마디는 흐림, 추천 마디에 차례
        await clickAsis(page, groups["7.1"].id);
        const sug1 = nodes["ch1/1.1/A"];  // 7.1의 첫 추천 - 단계 1.1 아래 글자 행 A(작은 단위 먼저, 사용자 결정 2026-12-15)
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${sug1}"]`).waitFor({ timeout: T });
        // 첫 추천에는 Enter 선(next)이 선다(사용자 요청 2026-12-06) - 추천 선 + Enter 선이 추천 수다
        await waitLine("next");
        check("an unsent group draws guide lines to its suggestions and no saved line", (await lines("to").count()) === 0 && (await lines("sug").count()) + (await lines("next").count()) >= 1);
        check(
          "the first suggestion is bright with its rank, sections unrelated to the cursor group are dimmed",
          (await nodeRow(sug1).getAttribute("data-off")) === null && (await getText(page, `assign-para-${sug1}-suggest`)).trim() === "1" && (await nodeRow(chapter).getAttribute("data-off")) === "",
        );

        // 보낸 묶음 - 실선, 보낸 마디에 하늘색 막대와 ← 7.1, 그 윗마디도 밝다
        await clickTobe(page, step);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        await clickAsis(page, groups["7.1"].id);
        await waitLine("to");
        check("a sent group draws one solid line to its section", (await lines("to").count()) === 1);
        check("the sent section has the bar and the cursor group's number", (await nodeRow(step).getAttribute("data-follow")) === "" && (await getText(page, `assign-para-${step}-follow`)).includes("7.1"));
        check("the parent of the sent section is bright again", (await nodeRow(chapter).getAttribute("data-off")) === null);

        // 다른 묶음에 마우스를 올리면 0.12초 뒤 그 묶음이 간 곳으로 회색 점선 - 커서는 안 보낸 7.2, 마우스는 보낸 7.1
        await clickAsis(page, groups["7.2"].id);
        await page.locator(`[data-testid="assign-para-${groups["7.1"].id}"] .tree-tx`).hover();
        await waitLine("hov");
        check("hovering a sent group draws a grey dashed line to where it went", (await lines("hov").count()) === 1);
        await page.mouse.move(0, 0);
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-links"] path[data-kind="hov"]').length === 0, null, { timeout: T });

        // 화면 밖 - 낮은 창에서 To-be Tree를 끝까지 굴리면 1.1로 가는 선 대신 ↑ n, 누르면 그쪽 끝이 판 가운데로 와 선이 다시 그어진다
        await clickAsis(page, groups["7.1"].id);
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
          const [chipBox, groupBox, asisBox] = [await getBox(page, "assign-links-up"), await page.locator(`[data-testid="assign-para-${groups["7.1"].id}"]`).boundingBox(), await page.locator('[data-testid="assign-asis-list"]').boundingBox()];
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

          // 안 보낸 묶음으로 옮기면 추천으로 굴리지 않는다(사용자 요청 2026-12-11) - To-be를 골라 둔 채여도, 추천이 온 뒤에도 사람이 둔 자리 그대로
          await clickTobe(page, step);
          await scrollTobeToEnd();
          const kept = await tobeList.evaluate((el) => el.scrollTop);
          await clickAsis(page, groups["7.2"].id);
          await page.locator(`[data-testid="assign-para-${groups["7.2"].id}"][data-cursor]`).waitFor({ timeout: T });
          await page.locator('[data-testid="assign-recommend-1"]').waitFor({ timeout: T });
          await page.waitForTimeout(500);
          const after = await tobeList.evaluate((el) => el.scrollTop);
          check("moving to an unsent group leaves the To-be Tree where it was, suggestions or not", kept > 0 && after === kept, JSON.stringify({ kept, after }));
        } finally {
          await page.setViewportSize(VIEWPORT);
        }
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // Batch 탭(사용자 결정 2026-12-06) - 저울 점검 As-is의 7.3은 줄이 모두 WI 2.1 하나 안에 같은 글로 있다(backend test_exact_match의 데모 대조와 같은 자료).
  // B로 탭을 열면 후보로 서고, 보내기 한 번이 사람 저장 하나(revision +1)라 칩이 바뀌고 결과 한 줄이 뜨며, Ctrl+Z 한 번이 되돌린다
  await runStep("assign: the Batch tab lists paragraphs unchanged in one section or line by line, sends them in one save, and Ctrl+Z takes it back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        // 한 문단 모델: WI 2.1의 글자 행 A는 제 문단이라 2.1을 7.3과 같은 글로 만들려면 A를 2.1에 붙인다(옛 섹션 글 = 단계 + 글자 행).
        // 7.1은 그대로 WI 1.1 · A로 갈라져 있어 줄 단위 후보다(2단계, 사용자 결정 2026-12-14)
        await attachLetterRows(page, bundleId, ["ch2/2.1/A"]);
        await openAssign(page, bundleId);
        const [groupId, nodeId] = [groups["7.3"]?.id, nodes["ch2/2.1"]];
        const [splitId, splitNodes] = [groups["7.1"]?.id, [nodes["ch1/1.1"], nodes["ch1/1.1/A"]]];
        check("the balance check As-is has 7.1 · 7.3 and the WI has 1.1 · 1.1/A · 2.1", groupId !== undefined && nodeId !== undefined && splitId !== undefined && splitNodes.every((id) => id !== undefined), Object.keys(groups).join(","));
        await clickAsis(page, groups["7.1"].id);
        await page.keyboard.press("b");
        await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').waitFor({ timeout: T });
        const item = page.locator(`[data-testid="assign-batch-item-${groupId}"]`);
        const splitItem = page.locator(`[data-testid="assign-batch-item-${splitId}"]`);
        await item.waitFor({ timeout: T });
        check("B opens the Batch tab with 7.3 (one section) and 7.1 (line by line) as the only candidates", (await page.locator('[data-testid^="assign-batch-item-"]').count()) === 2 && (await splitItem.count()) === 1);
        check("the candidate goes to 2.1", (await getText(page, `assign-batch-to-${groupId}`)).includes("2.1") && (await page.locator(`[data-testid="assign-batch-split-${groupId}"]`).count()) === 0, await getText(page, `assign-batch-to-${groupId}`));
        const splitTargets = [await getText(page, `assign-batch-to-${splitId}-0`), await getText(page, `assign-batch-to-${splitId}-1`)];
        check("7.1 carries the Split tag and goes to 1.1 and to A below it", (await page.locator(`[data-testid="assign-batch-split-${splitId}"]`).count()) === 1 && splitTargets[0].includes("1.1") && splitTargets[1].includes("A"), JSON.stringify(splitTargets));
        check("the summary counts two candidates", (await getText(page, "assign-batch-doc-all")).includes("2"), await getText(page, "assign-batch-doc-all"));
        check("the tab has one send button - the cursor paragraph's buttons are gone", (await page.locator('[data-testid="assign-actions"]').count()) === 0);

        // 줄을 누르면 그 묶음으로 커서가 가고 탭은 그대로다. To-be Tree는 그 후보가 갈 섹션을 펼쳐 글을 열고 굴러 간다 - 고르지는 않는다(사용자 요청 2026-12-06)
        await page.locator(`[data-testid="assign-batch-go-${groupId}"]`).click();
        await waitCursor(page, groupId);
        check("clicking the row moves the cursor to 7.3 and keeps the Batch tab", (await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').count()) === 1);
        await page.locator(`[data-testid="assign-para-${groupId}-lines"]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-para-${nodeId}-lines"]`).waitFor({ timeout: T });
        const nodeInView = await page.locator(`[data-testid="assign-para-${nodeId}"]`).evaluate((row) => {
          const list = row.closest('[data-testid="assign-tobe-list"]').getBoundingClientRect();
          const box = row.getBoundingClientRect();
          return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
        });
        check("the row opens 7.3's lines, and the To-be Tree opens 2.1's text and scrolls it into view", nodeInView);
        check("the Batch row does not pick the section - Selected section stays empty", (await page.locator(`[data-testid="assign-para-${nodeId}"][data-picked]`).count()) === 0 && (await page.locator('[data-testid="assign-picked-node"][data-empty]').count()) === 1);
        // 선은 그 행이 갈 곳으로(bat) - Send 탭 추천 · Enter 선은 긋지 않고, 갈 곳은 흐리지 않는다(사용자 보고 2026-12-15 - 펼쳐 보인 곳과 선이 달랐다)
        await page.locator('[data-testid="assign-links"] path[data-kind="bat"]').first().waitFor({ timeout: T });
        const batchPaths = await page.locator('[data-testid="assign-links"] path').evaluateAll((paths) => paths.map((path) => `${path.dataset.kind}:${path.dataset.to}`));
        check("the row draws its line to 2.1 only - no Send tab suggestion or Enter line", batchPaths.length > 0 && batchPaths.every((path) => path.startsWith("bat:")) && batchPaths.some((path) => path === `bat:n${nodeId}` || path.startsWith("bat:t")), JSON.stringify(batchPaths));
        check("2.1 is not dimmed", (await page.locator(`[data-testid="assign-para-${nodeId}"][data-off]`).count()) === 0);

        await takeShot("assign-batch.png");
        const before = (await readMappings(page, bundleId)).revision;
        // Enter는 체크한 것을 한 번에 보낸다 - 커서 문단 하나가 아니라(사용자 결정 2026-12-23). 글쇠 2 · Del은 이 탭에서 쉰다
        // 체크박스를 누른 바로 뒤에도 그렇다 - Space만 그 체크박스의 것이고 바닥 시트는 열리지 않는다
        const splitCheck = page.locator(`[data-testid="assign-batch-check-${splitId}"]`);
        await splitCheck.uncheck();
        check("unchecking a row leaves one of two checked", (await getText(page, "assign-batch-count")).includes("1/2"), await getText(page, "assign-batch-count"));
        await page.keyboard.press("Space");
        check("Space right after the click checks that row again and leaves the bottom sheet shut", (await splitCheck.isChecked()) && (await page.locator('[data-testid="assign-sheet"]').count()) === 0);
        await page.keyboard.press("Delete");
        await page.keyboard.press("Enter");
        await waitChip(page, groupId, "node");
        await waitChip(page, splitId, "split");
        await wait(page, "assign-batch-result");
        const after = await readMappings(page, bundleId);
        const sent = after.rows.filter((row) => row.source_id === groupId);
        check("one save sent 7.3 to 2.1 as human", after.revision === before + 1 && sent.length === 1 && sent[0].source_kind === "paragraph" && sent[0].target_paragraph_id === nodeId && sent[0].origin === "human", JSON.stringify(sent));
        const splitLineIds = new Set(groups["7.1"].lines.map((line) => line.id));
        const splitRows = after.rows.filter((row) => row.source_kind === "line" && splitLineIds.has(row.source_id));
        check(
          "the same save sent 7.1 line by line to 1.1 and A, every row unchanged",
          splitRows.length >= 2 && splitRows.every((row) => row.origin === "human" && row.unchanged?.state === "same") && splitNodes.every((id) => splitRows.some((row) => row.target_paragraph_id === id)) && after.rows.every((row) => row.source_id !== splitId),
          JSON.stringify(splitRows),
        );
        // Change summary는 매핑 행에 저장하지 않고 결과 Excel이 읽을 때 셈한다(스텝 3) - 미리보기 첫 시트에서 그 묶음 행의 칸(7)을 본다
        const summaryRows = (await json(await callApi(page, "GET", `/bundles/${bundleId}/export/preview?around_paragraph=${groupId}`))).sheets[0].rows.filter((row) => row.meta !== null && rowParagraphId(row) === groupId);
        check("the change summary stays empty for the same text", summaryRows.length === 1 && summaryRows[0].cells[7] === "" && summaryRows[0].segments?.["7"] === undefined, JSON.stringify(summaryRows));
        const splitSheetRows = (await json(await callApi(page, "GET", `/bundles/${bundleId}/export/preview?around_paragraph=${splitId}`))).sheets[0].rows.filter((row) => row.meta !== null && rowParagraphId(row) === splitId);
        check("the Excel has one row per section for the split paragraph", splitSheetRows.length === 2 && splitSheetRows.every((row) => row.cells[7] === ""), JSON.stringify(splitSheetRows.map((row) => row.cells)));
        check("the result line reads Sent 2 · skipped 0", (await getText(page, "assign-batch-result")).includes("Sent 2 · skipped 0"), await getText(page, "assign-batch-result"));
        await wait(page, "assign-batch-empty");
        check("the sent paragraphs left the list", (await item.count()) === 0 && (await splitItem.count()) === 0);

        await page.keyboard.press("Control+z");
        await waitChip(page, groupId, "unassigned");
        await waitChip(page, splitId, "unassigned");
        check("one Ctrl+Z takes the batch back", (await readMappings(page, bundleId)).rows.every((row) => row.source_id !== groupId && !(row.source_kind === "line" && splitLineIds.has(row.source_id))));
        await item.waitFor({ timeout: T });
        await splitItem.waitFor({ timeout: T });
        check("both are candidates again", (await item.count()) === 1 && (await splitItem.count()) === 1);

        // 다른 사람이 7.3을 보냈다(이 화면 밖의 저장) - 목록은 그대로이고, ↻가 매핑을 다시 읽어 7.3을 뺀다(사용자 결정 2026-12-15 시안 q3)
        const { revision: outside } = await readMappings(page, bundleId);
        const elsewhere = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, { data: { revision: outside, ops: [{ op: "set", sources: [{ kind: "paragraph", id: groupId }], targets: [{ kind: "paragraph", id: nodeId }] }] } });
        check("a save from outside this screen went through", elsewhere.ok(), String(elsewhere.status()));
        await page.waitForTimeout(500);
        check("the list does not know about it yet", (await item.count()) === 1);
        await page.getByTestId("assign-batch-refresh").click();
        await item.waitFor({ state: "detached", timeout: T });
        await page.locator('[data-testid="assign-batch-refresh"]:not([data-busy])').waitFor({ timeout: T });
        check("the refresh button re-read the mappings and dropped 7.3", (await splitItem.count()) === 1);
        await waitChip(page, groupId, "node");
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // New 탭(새로 더함, 사용자 결정 2026-12-11) - As-is를 다 정한 뒤 To-be에만 있는 내용을 훑어 싣고 빼고, Export에 "-" 행으로 선다. 움직임 줄이기에서는 띠 없이 같은 목록
  await runStep('assign: the New tab scans once every As-is is decided, adds and drops rows, and Export shows them with "-"', {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, order, nodes }) => {
        const save = async (ops) => {
          const { revision } = await readMappings(page, bundleId);
          const response = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, { data: { revision, ops } });
          check("the As-is paragraphs are decided", response.status() === 200, String(response.status()));
        };
        const scans = [];
        page.on("response", (response) => { if (response.url().endsWith("/to-be-only")) scans.push(response.status()); });
        const items = page.locator('[data-testid^="assign-new-item-"]');
        const readCount = async (view) => Number((await page.locator(`[data-testid="assign-new-view-${view}"] b`).getAttribute("data-count")) ?? Number.NaN);
        const waitCount = (view, n) => page.locator(`[data-testid="assign-new-view-${view}"] b[data-count="${n}"]`).waitFor({ timeout: T });

        await openAssign(page, bundleId);
        await page.keyboard.press("n");
        await wait(page, "assign-new-blocked");
        check("with As-is left the tab asks for them first and scans nothing", scans.length === 0 && (await getText(page, "assign-new-blocked")).includes(String(order.length)), await getText(page, "assign-new-blocked"));

        // 7.3은 WI 2.1로, 나머지는 Deleted로
        const rest = order.filter((id) => id !== groups["7.3"].id);
        await save([{ op: "set", sources: [{ kind: "paragraph", id: groups["7.3"].id }], targets: [{ kind: "paragraph", id: nodes["ch2/2.1"] }] }, { op: "set", sources: rest.map((id) => ({ kind: "paragraph", id })), targets: [{ kind: "deleted" }] }]);
        await page.reload();
        await wait(page, "assign-scan-next-go");
        await page.locator('[data-testid="assign-scan-next-go"]').click();
        await wait(page, "assign-new-scanning");
        check("the To-be Tree is scanned together with the list", (await page.locator('[data-testid="assign-tobe"][data-scanning]').count()) === 1);
        await wait(page, "assign-new-list");
        const server = await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only`));
        const nAll = server.remaining.length;
        check("the list shows what the server found", nAll > 3 && (await readCount("remaining")) === nAll && scans.length === 1, `${nAll} · ${await readCount("remaining")} · ${scans.length}`);

        // Space = 체크(바닥 시트는 열리지 않는다), 둘을 싣고 다음 하나를 뺀다
        const [first, second, third] = server.remaining.map((item) => item.paragraph_id);
        await page.keyboard.press("Space");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Space");
        check("Space checks rows and leaves the bottom sheet shut", (await page.locator('[data-testid^="assign-new-check-"][aria-checked="true"]').count()) === 2 && (await page.locator('[data-testid="assign-sheet"]').count()) === 0);
        await takeShot("assign-new.png");
        // 마우스로 누른 체크 뒤의 Enter도 싣기다 - 그 체크를 풀지 않는다
        const secondCheck = page.locator(`[data-testid="assign-new-check-${second}"]`);
        await secondCheck.click();
        await secondCheck.click();
        check("the second row is checked again by the mouse", (await secondCheck.getAttribute("aria-checked")) === "true");
        await page.keyboard.press("Enter");
        await waitCount("remaining", nAll - 2);
        await page.locator(`[data-testid="assign-para-${first}-mark"][data-mark="added"]`).waitFor({ timeout: T });
        check("the cursor stands on the next row", (await page.locator(`[data-testid="assign-new-item-${third}"][data-cursor]`).count()) === 1);
        await page.keyboard.press("x");
        await waitCount("remaining", nAll - 3);
        await waitCount("decided", 3);
        check("the rows left the list", (await page.locator(`[data-testid="assign-new-item-${first}"], [data-testid="assign-new-item-${second}"], [data-testid="assign-new-item-${third}"]`).count()) === 0 && (await items.count()) > 0);

        // 정한 것 - To-be 글이 저절로 들어가 있고, 고른 카드 둘이 사유 하나를 함께 받는다
        await page.locator('[data-testid="assign-new-view-decided"]').click();
        await page.locator(`[data-testid="assign-new-dropped-${third}"]`).waitFor({ timeout: T });
        const decided = await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only`));
        const cards = decided.added.map((item) => item.card);
        check("each added row starts with the To-be text as its Change summary", cards.length === 2 && cards.every((card) => card.change_summary.text.trim() !== ""), JSON.stringify(cards.map((card) => card.change_summary.text)));
        for (const card of cards) await page.locator(`[data-testid="assign-target-${card.id}-pick"]`).click();
        await page.keyboard.press("Shift+E");
        await page.locator('[data-testid="assign-edit-justification"]').fill("SYNTHETIC: new requirement.");
        await page.locator('[data-testid="assign-edit-save"]').click();
        await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached", timeout: T });
        await page.waitForFunction((n) => [...document.querySelectorAll('[data-testid="assign-new-decided"] .asg-tcard')].filter((card) => card.textContent.includes("SYNTHETIC: new requirement.")).length === n, 2, { timeout: T });
        await takeShot("assign-new-decided.png");

        // Export - As-is 네 칸이 "-"이고, 오른쪽 단추 메뉴로 그 To-be 문단에 간다(번호를 누르는 것은 표 끌기 - 사용자 요청 2026-12-30)
        const sheet = (await json(await callApi(page, "GET", `/bundles/${bundleId}/export/preview`))).sheets[0];
        const at = sheet.rows.findIndex((row) => row.meta?.tobe_paragraph_id === first);
        const added = sheet.rows.filter((row) => row.meta !== null && rowParagraphId(row) === null);
        check('Export carries the two added rows with "-" in the As-is cells', added.length === 2 && added.every((row) => row.cells.slice(0, 4).every((cell) => cell === "-") && row.cells[7] !== "" && row.cells[8].includes("SYNTHETIC: new requirement.")), JSON.stringify(added.map((row) => row.cells)));
        await page.goto(`${BASE}/bundles/${bundleId}/export`);
        await page.locator(`[data-testid="export-restructuring-row-${at}-open"]`).click();
        check("pressing the number stays in the table", new URL(page.url()).pathname.endsWith("/export"));
        await page.locator(`[data-testid="export-restructuring-row-${at}-open"]`).click({ button: "right" });
        await page.locator(`[data-testid="export-restructuring-menu-tobe-${first}"]`).click();
        await wait(page, "assign-board");
        await page.locator(`[data-testid="assign-para-${first}"][data-picked]`).waitFor({ timeout: T });
        check("the row opens its To-be paragraph in Assign", new URL(page.url()).searchParams.get("tobe") === String(first), page.url());

        // 빼기 되돌리기 · Ctrl+Z - 새로 연 화면의 되돌리기는 그 화면이 저장한 것부터다
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.keyboard.press("n");
        await wait(page, "assign-new-list");
        check("with reduced motion the list stands without a band", (await page.locator('[data-testid="assign-tobe"][data-scanning]').count()) === 0 && (await readCount("remaining")) === nAll - 3);
        await page.locator('[data-testid="assign-new-view-decided"]').click();
        await page.locator(`[data-testid="assign-new-restore-${third}"]`).click();
        await waitCount("remaining", nAll - 2);
        await page.keyboard.press("Control+z");
        await waitCount("remaining", nAll - 3);
        check("Ctrl+Z leaves the row out again", (await page.locator(`[data-testid="assign-new-dropped-${third}"]`).count()) === 1);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 맞는 As-is(설계 2026-12-11 §10) - 남은 것 하나에서 거꾸로 찾고, 고르면 Send에서 두 쪽이 골라질 뿐 저장은 Enter를 눌러야 된다
  await runStep("assign: Matching As-is on the New tab picks both sides on Send, and only Enter saves", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, order }) => {
        const { revision } = await readMappings(page, bundleId);
        const decided = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, { data: { revision, ops: [{ op: "set", sources: order.map((id) => ({ kind: "paragraph", id })), targets: [{ kind: "deleted" }] }] } });
        check("the As-is paragraphs are decided", decided.status() === 200, String(decided.status()));
        // 글자가 겹치는 As-is가 있는 칸을 서버에 물어 고른다
        const { remaining } = await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only`));
        let found = null;
        for (const { paragraph_id: tobeId } of remaining) {
          const { items } = await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only/${tobeId}/asis`));
          if (items.length > 0) {
            found = { tobeId, items };
            break;
          }
        }
        if (found === null) throw new Error("no remaining row has a matching As-is paragraph");
        const { tobeId, items } = found;
        const asisId = items[0].paragraph_id;

        await openAssign(page, bundleId);
        await page.keyboard.press("n");
        await wait(page, "assign-new-list");
        await page.locator(`[data-testid="assign-new-item-${tobeId}"]`).click();
        const height = async () => (await page.locator(`[data-testid="assign-new-item-${tobeId}"]`).boundingBox()).height;
        await page.locator(`[data-testid="assign-new-find-${tobeId}"]`).waitFor({ timeout: T });
        const closed = await height();
        await page.keyboard.press("r");
        await wait(page, "assign-new-find-item-1");
        const shown = await page.locator("[data-paragraph][data-fly-item]").evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.paragraph)));
        check("the list keeps the server's order", JSON.stringify(shown) === JSON.stringify(items.map((item) => item.paragraph_id)), JSON.stringify(shown));
        check("opening it leaves the row as tall as it was", Math.abs((await height()) - closed) < 1);
        await takeShot("assign-new-find.png");
        await page.keyboard.press("x");
        check("X leaves nothing out while it is open", (await page.locator('[data-testid="assign-new-find"]').count()) === 1 && (await readMappings(page, bundleId)).revision === revision + 1);
        await page.keyboard.press("1");
        await wait(page, "assign-send");
        await page.locator(`[data-testid="assign-para-${asisId}"][data-cursor]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-para-${tobeId}"][data-picked]`).waitFor({ timeout: T });
        check("picking one saves nothing", (await readMappings(page, bundleId)).revision === revision + 1);
        await page.keyboard.press("Enter");
        await page.locator(`[data-testid="assign-para-${asisId}-chip"]:not([data-pending])[data-tone="node"]`).waitFor({ timeout: T });
        const after = (await readMappings(page, bundleId)).paragraphs.find((item) => item.id === asisId);
        check("Enter sends that As-is to the row's To-be paragraph", after.targets.length === 1 && after.targets[0].paragraph_id === tobeId, JSON.stringify(after.targets));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 줄 추천 Q7 A · Q8 A(사용자 결정 2026-12-15) - 긴 섹션으로 가는 Same text는 섹션 뒤에 줄 자리(그 줄로 보낸다), Similar는 갈 곳 밑에 근거 줄.
  // 합성 WI에는 긴 섹션이 없어 판정(exact_match.pick_line_targets)은 늘 비고, 목록 응답을 바꿔 그림을 본다. 보내기는 그 줄을 싣는지, 서버가 다시
  // 판정해 자기가 고르지 않은 줄은 건너뛰는지를 본다(긴 섹션으로 정말 보내는 저장은 backend tests/test_exact_match.py)
  await runStep("assign: a Batch row to a long section shows its matched lines, a Similar row its reason line, and the send carries the lines", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await attachLetterRows(page, bundleId, ["ch2/2.1/A"]);
        const [groupId, splitId, nodeId, splitNode] = [groups["7.3"]?.id, groups["7.1"]?.id, nodes["ch2/2.1"], nodes["ch1/1.1"]];
        const tobe = await readSide(page, bundleId, "tobe");
        const bodyOf = (paragraphId) => tobe.flatMap((document) => document.lines).filter((line) => line.paragraph_id === paragraphId && !line.hidden && line.text.trim() !== "").slice(1);
        const [narrowed, reason] = [bodyOf(nodeId).slice(0, 2).map((line) => line.id), bodyOf(splitNode).slice(0, 1)];
        check("2.1 and 1.1 have body lines to point at", narrowed.length > 0 && reason.length === 1, JSON.stringify({ narrowed, reason: reason.length }));
        await page.route(`**/api/bundles/${bundleId}/exact-matches?**`, async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          for (const item of body.items ?? []) {
            if (item.paragraph_id === groupId) item.places[0].line_ids = narrowed;
            if (item.paragraph_id === splitId) item.split[0].reason_line_ids = [reason[0].id];
          }
          await route.fulfill({ response, json: body });
        });
        let sentBody = null;
        await page.route(`**/api/bundles/${bundleId}/exact-matches/send`, async (route) => {
          sentBody = route.request().postDataJSON();
          await route.continue();
        });
        await openAssign(page, bundleId);
        await clickAsis(page, groupId);
        await page.keyboard.press("b");
        await wait(page, `assign-batch-lines-${groupId}-0`);
        check("the long section's destination carries its line place", /\d/.test(await getText(page, `assign-batch-lines-${groupId}-0`)), await getText(page, `assign-batch-lines-${groupId}-0`));
        const why = await getText(page, `assign-batch-reason-${splitId}-0`);
        check("a reason line stands under its destination with the line's text", why.includes(reason[0].text.trim().slice(-8)), why);
        check("a destination without lines has neither", (await page.locator(`[data-testid="assign-batch-lines-${splitId}-0"], [data-testid="assign-batch-reason-${groupId}-0"]`).count()) === 0);
        await takeShot("assign-batch-lines.png");

        await page.locator('[data-testid="assign-batch-send"]').click();
        await wait(page, "assign-batch-result");
        const item = sentBody?.items?.find((entry) => entry.paragraph_id === groupId);
        check("the send carries the lines the list showed", JSON.stringify(item?.line_target_ids) === JSON.stringify(narrowed), JSON.stringify(sentBody));
        const after = await readMappings(page, bundleId);
        // 7.1(줄 단위, 처음 체크)은 그대로 보내지고 7.3만 건너뛴다
        check("the server re-judges the lines and skips ones it did not pick - 7.3 is not saved", !after.rows.some((row) => row.source_id === groupId) && after.rows.length > 0, JSON.stringify(after.rows.length));
        check("the result line counts one skipped", /skipped 1\b/.test(await getText(page, "assign-batch-result")), await getText(page, "assign-batch-result"));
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
              { op: "set", sources: [{ kind: "paragraph", id: groups["7.1"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.1"] }], justification_extra: merged },
              { op: "set", sources: [{ kind: "paragraph", id: groups["7.2"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }], justification_extra: merged },
              { op: "set", sources: [{ kind: "paragraph", id: groups["7.3"].id }], targets: [{ kind: "paragraph", id: nodes["ch3"] }], justification_extra: split },
            ],
          },
        });
        check("three groups are sent with two justifications", saved.status() === 200, String(saved.status()));
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        await page.keyboard.press("b");
        await page.locator('[data-testid="assign-tab-batch"][aria-selected="true"]').waitFor({ timeout: T });
        await page.locator('[data-testid="assign-batch-mode-justification"]').click();
        await wait(page, "assign-batch-just-list");
        const items = page.locator('[data-testid^="assign-batch-just-item-"]');
        const mergedItem = items.filter({ hasText: merged });
        check("the view lists each justification once with its rows and groups", (await items.count()) === 2 && (await mergedItem.locator('[data-testid^="assign-batch-just-n-"]').innerText()).trim().replace("paragraphs", "groups") === "Rows 2 · groups 2", await mergedItem.innerText());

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
        // 선은 다시 그려지며 path가 바뀐다 - 떨어진 path의 계산 스타일은 빈 글이라, 연결된 path의 값들을 한 틱 안에서 함께 읽는다
        const readLine = (kind) => page.waitForFunction((name) => {
          const path = document.querySelector(`[data-testid="assign-links"] path[data-kind="${name}"]`);
          const style = path === null ? null : getComputedStyle(path);
          if (style === null || style.stroke === "") return null;
          const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          ctx.fillStyle = style.stroke;
          ctx.fillRect(0, 0, 1, 1);
          const rgb = [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          return { rgb, spread: Math.max(...rgb) - Math.min(...rgb), cap: style.strokeLinecap, dash: style.strokeDasharray };
        }, kind, { timeout: T }).then((handle) => handle.jsonValue());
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
        await clickAsis(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${nodes["ch1/1.1/A"]}"]`).waitFor({ timeout: T });  // 첫 추천은 글자 행 A(작은 단위 먼저)
        // 첫 추천에는 Enter 선이 서니(추천이 하나뿐이면 추천 선은 없다) Enter 선을 기다리고, 추천 선 + Enter 선의 수가 예전 추천 선의 수다
        await waitLine("next");
        const sugTones = await lines("sug").evaluateAll((paths) => paths.map((path) => path.getAttribute("data-tone")));
        const nextCount = await lines("next").count();
        check(
          "suggestion lines sit a tone lower and only the Enter line flows",
          sugTones.length + nextCount >= 1 && nextCount === 1 && sugTones.every((tone) => tone === "low") && (await page.locator('[data-testid="assign-links"] path[data-flow]:not([data-kind="next"])').count()) === 0,
          `${sugTones.join()} next=${nextCount}`,
        );
        const nextColor = await readLine("next");
        check("the Enter line is drawn in the theme colour", nextColor.rgb.every((value, at) => Math.abs(value - accent[at]) <= 3), JSON.stringify({ nextColor, accent }));
        // 추천이 하나뿐이면 추천 선이 없다(그 자리는 Enter 선) - 있으면 회색 · 둥근 끝 · 점 사이 6px 이상
        const sugLook = (await lines("sug").count()) === 0 ? null : await readLine("sug");
        const sugGap = sugLook === null ? 0 : Number.parseFloat(sugLook.dash.split(/[ ,]+/)[1] ?? "0");
        check("suggestion lines are grey round dots, spaced apart", sugLook === null || (sugLook.spread <= 40 && sugLook.cap === "round" && sugGap >= 6), JSON.stringify(sugLook));

        // 보낸 묶음 - 저장된 선은 strong에 멈춘 실선, 끝이 1.1(하위 항목)이라 sub
        await clickTobe(page, step);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        await clickAsis(page, groups["7.1"].id);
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
        const subColor = await readLine("to");
        check("the saved line to a sub-section is a low-saturation grey, not the theme colour", subColor.spread <= 40 && subColor.spread * 2 < Math.max(...accent) - Math.min(...accent), JSON.stringify({ subColor, accent }));

        // Chapter로 보낸 묶음 - 맨 위 마디라 top
        await clickAsis(page, groups["7.2"].id);
        await clickTobe(page, chapter);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.2"].id, "node");
        await clickAsis(page, groups["7.2"].id);
        await waitLine("to");
        check("a line to a Chapter keeps the top tone", (await lines("to").first().getAttribute("data-depth")) === "top");
        const topColor = await readLine("to");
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
        const [first, picked] = [nodes["ch1/1.1/A"], nodes["ch2/2.1"]];  // 7.1의 첫 추천은 글자 행 A(작은 단위 먼저)

        // 안 보낸 묶음 - 아무것도 가리키지 않아도 Enter가 갈 첫 추천에 흐르는 선
        await clickAsis(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${first}"]`).waitFor({ timeout: T });
        await nextTo(first).first().waitFor({ state: "attached", timeout: T });
        const line = await nextTo(first).first().evaluate((path) => ({ flow: path.hasAttribute("data-flow"), animation: getComputedStyle(path).animationName }));
        check("the Enter line flows to the first suggestion", (await nextLines.count()) === 1 && line.flow && line.animation !== "none", JSON.stringify(line));

        // 나무에서 고른 섹션 - Enter 선이 그리로 옮겨 가고 Enter가 그 곳으로 보낸다
        await clickTobe(page, picked);
        await nextTo(picked).first().waitFor({ state: "attached", timeout: T });
        check("a section picked in the tree takes the Enter line", (await nextLines.count()) === 1);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        check("Enter sends where the Enter line pointed", (await readMappings(page, bundleId)).rows.some((row) => row.source_id === groups["7.1"].id && row.target_paragraph_id === picked));

        // 보낸 묶음으로 돌아오면 그 곳은 저장 선(실선) 하나 - Enter 선을 따로 긋지 않는다
        await clickAsis(page, groups["7.1"].id);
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
        const [step, sentTo] = [nodes["ch1/1.1/A"], nodes["ch2/2.1"]];

        // 안 보낸 7.1은 저절로 받는다 - 1.1의 글자 행 A가 첫 추천(작은 단위 먼저). 나무에서 2.1을 골라 보낸다
        await clickAsis(page, groups["7.1"].id);
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        check("an unsent group gets its suggestions without a click", (await ask.count()) === 0);
        await clickTobe(page, sentTo);
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        // Enter는 잠깐 머문 뒤 다음 묶음으로 넘어간다(P14) - 머무는 사이 7.1을 누르면 넘어가기를 버리고 머물러 받은 목록이 남으니, 넘어간 뒤에 돌아온다
        await page.waitForFunction(() => document.querySelector('[data-testid="assign-board"]')?.dataset.advance !== "dwell", null, { timeout: T });

        // 보낸 7.1로 돌아오면 저장 선만 - 추천 선 · 추천 차례 · 카드 없이 단추 하나
        await clickAsis(page, groups["7.1"].id);
        await lines("to").first().waitFor({ state: "attached", timeout: T });
        await ask.waitFor({ timeout: T });
        check(
          "a sent group draws no suggestion line and shows Get suggestions instead of the cards",
          (await lines("sug").count()) === 0 &&
            (await page.locator(`[data-testid="assign-links"] path[data-to="n${step}"]`).count()) === 0 &&
            (await page.locator(`[data-testid="assign-para-${step}-suggest"]`).count()) === 0 &&
            (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) === 0,
        );

        // 누르면 그때 받는다 - 카드와 1.1로 가는 추천 선
        await ask.click();
        await page.locator(`[data-testid="assign-recommend-1"][data-node="${step}"]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-links"] path[data-to="n${step}"]`).first().waitFor({ state: "attached", timeout: T });
        check(
          "Get suggestions brings the cards and a line to the suggested section",
          (await ask.count()) === 0 && (await getText(page, `assign-para-${step}-suggest`)).trim() !== "" && (await page.locator('[data-testid^="assign-recommend-"][data-node]').count()) >= 1,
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

  // 줄 하나만 다른 섹션으로 보낸 묶음의 선 시작(P8, 사용자 승인 2026-12-05) - 묶음 7.2.1 → 1.2(A), 그 안 줄 하나 → Chapter 2(B). 한 문단 모델에서 WI 글자 행이 제 행이라 1.2와 Chapter 3은 한 화면에 함께 서지 않아(선 대신 ↓ 수) 바로 아래 Chapter 2로 본다. 내용을 펼친 동안 B로 가는 선은
  // 그 줄에서, A로 가는 선은 묶음 줄에서 나가고(path data-from · data-to, d의 시작 y), 내용을 접으면 B 선도 묶음 줄에서. 줄을 고르면 그 묶음 줄은 조상 톤
  await runStep("assign: a line sent elsewhere starts its link line at that line, the group's target at the group row, and a picked line tones its group down", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      await openAssign(page, bundleId);
      const group = groups["7.2.1"];
      // 머리 글 줄(head_line_id)은 묶음 행이 보이고 줄 목록에 없다(1차 T1)
      const lines = contentLinesOf(group);
      const [nodeA, nodeB] = [nodes["ch1/1.2"], nodes["ch2"]];
      check("the synthetic group has a content line below its heading and the WI has 1.2 and Chapter 2", lines.length >= 1 && nodeA !== undefined && nodeB !== undefined, String(lines.length));
      const pathTo = (nodeId) => page.locator(`[data-testid="assign-links"] path[data-kind="to"][data-to="n${nodeId}"]`);
      const groupRow = page.locator(`[data-testid="assign-para-${group.id}"]`);

      await clickAsis(page, group.id);
      await clickTobe(page, nodeA);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await waitChip(page, group.id, "node");
      // 고른 묶음을 다시 누르면 저절로 연 줄이 접힌다(사용자 요청 2026-12-07) - 접히기를 기다려 →로 남겨 편다
      await clickAsis(page, group.id);
      await readUntil(() => page.locator(`[data-testid="assign-para-${group.id}-lines"]`).count(), (n) => n === 0);
      await page.keyboard.press("ArrowRight");
      await wait(page, `assign-para-${group.id}-lines`);
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click();
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await clickTobe(page, nodeB);
      await page.keyboard.press("Enter");
      await waitChip(page, group.id, "split");
      // 묶음을 다시 골라 줄 고름을 푼다(→로 연 내용은 남는다) - 선은 커서 묶음의 것
      await clickAsis(page, group.id);
      await pathTo(nodeB).waitFor({ state: "attached", timeout: T });
      await pathTo(nodeA).waitFor({ state: "attached", timeout: T });
      const startY = async (nodeId) => Number(/^M0,(-?[\d.]+)/.exec((await pathTo(nodeId).getAttribute("d")) ?? "")?.[1]);
      const gutter = await page.locator('[data-testid="assign-links"]').boundingBox();
      const [lineBox, groupBox] = [await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).boundingBox(), await groupRow.boundingBox()];
      const isInside = (y, box) => gutter !== null && box !== null && Number.isFinite(y) && gutter.y + y >= box.y && gutter.y + y <= box.y + box.height;
      const [yA, yB] = [await startY(nodeA), await startY(nodeB)];
      check("the line to Chapter 2 starts inside the row of the line sent there", isInside(yB, lineBox) && (await pathTo(nodeB).getAttribute("data-from")) === `l${lines[0].id}`, JSON.stringify({ yB, lineBox, gutter }));
      check("the line to 1.2 starts inside the group row", isInside(yA, groupBox) && (await pathTo(nodeA).getAttribute("data-from")) === `g${group.id}`, JSON.stringify({ yA, groupBox, gutter }));

      // 줄 하나를 고르면 묶음 줄은 조상 톤(진한 선택은 그 줄), 묶음을 고르면 다시 커서 톤
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click();
      await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await page.locator(`[data-testid="assign-para-${group.id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
      check("a picked line puts its group row in the lower tone and keeps the strong pick itself", (await page.locator(`[data-testid="assign-line-${lines[0].id}"]`).getAttribute("data-selected")) === "");
      await clickAsis(page, group.id);
      await page.locator(`[data-testid="assign-para-${group.id}"][data-cursor]:not([data-ancestor-of-selected])`).waitFor({ timeout: T });

      // 내용을 접으면 줄이 없으니 Chapter 2 선도 묶음 줄에서 - 같은 두 끝의 선은 하나
      await page.keyboard.press("ArrowLeft");
      await page.locator(`[data-testid="assign-para-${group.id}-lines"]`).waitFor({ state: "detached", timeout: T });
      await page.locator(`[data-testid="assign-links"] path[data-to="n${nodeB}"][data-from="g${group.id}"]`).waitFor({ state: "attached", timeout: T });
      check("with the lines folded the line to Chapter 2 starts at the group row, once", (await pathTo(nodeB).count()) === 1);
    });
  });

  // 고른 하위 줄의 조상 톤(P5) - 읽기만 한다(시드 영어 묶음, 고르기는 저장하지 않는다): As-is 커서 묶음의 앞마디 묶음 · To-be 고른 마디의 윗마디에 data-ancestor-of-selected
  await runStep("assign: picking a sub row puts a lower selection tone on the rows above it", {}, async ({ page }) => {
    const asis = await readSide(page, enBundleId, "asis");
    const tobe = await readSide(page, enBundleId, "tobe");
    // 윗 문단(level이 낮은 바로 앞 문단)이 같은 문서에 있는 문단 - 화면의 나무도 그 아래에 둔다
    const nested = asis
      .flatMap((document) => document.paragraphs.flatMap((group) => {
        const parent = parentOf(document, group);
        return parent === undefined || group.hidden || parent.hidden ? [] : [{ child: group, parent }];
      }))
      .at(0);
    const sections = tobe.flatMap((document) => document.paragraphs.filter((node) => !node.hidden).map((node) => ({ ...node, parent_id: parentOf(document, node)?.id ?? null })));
    const subNode = sections.find((node) => node.parent_id !== null && sections.some((other) => other.id === node.parent_id));
    check("the seed has an As-is paragraph under another and a To-be paragraph under another", nested !== undefined && subNode !== undefined, JSON.stringify({ child: nested?.child.key, node: subNode?.label }));
    if (nested === undefined || subNode === undefined) return;
    await openAssign(page, enBundleId);

    await clickAsis(page, nested.child.id);
    await page.locator(`[data-testid="assign-para-${nested.parent.id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
    const child = page.locator(`[data-testid="assign-para-${nested.child.id}"]`);
    check("the picked As-is sub group keeps the cursor tone, the group above it gets the lower tone", (await child.getAttribute("data-cursor")) === "" && (await child.getAttribute("data-ancestor-of-selected")) === null);

    await clickTobe(page, subNode.id);
    await page.locator(`[data-testid="assign-para-${subNode.parent_id}"][data-ancestor-of-selected]`).waitFor({ timeout: T });
    const node = page.locator(`[data-testid="assign-para-${subNode.id}"]`);
    check("the picked To-be sub-section keeps the picked tone, the section above it gets the lower tone", (await node.getAttribute("data-picked")) === "" && (await node.getAttribute("data-ancestor-of-selected")) === null);
  });

  // 호버 연결(U9 · D24, 시안 3-8 hv1~hv8): 읽기만 한다 - 시드 영어 묶음의 데모 매핑을 쓰고(시드 지문을 바꾸지 않는다), 추천(hv4)만 제 묶음을 만든다.
  // 0.12초 머문 뒤 짚힌 줄 · 행 · 문단에 data-linked가 서고, 짚은 줄 자신에는 서지 않는다
  await runStep("assign: hover links hv1 - an As-is row points at its section, its Preview paragraphs and its sheet rows", {}, async ({ page, takeShot }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId } = await pickSentGroup(page);
    const { other } = await findSibling(page, enBundleId, groupId);
    await clickAsis(page, other.id);
    await hoverRow(page, groupId);
    await linkedOf(page, `assign-para-${nodeId}`).waitFor({ state: "attached", timeout: T });
    check("hovering an As-is row points at the section it went to, not at the row itself", (await linkedOf(page, `assign-para-${groupId}`).count()) === 0);

    await leaveBoard(page);
    await page.keyboard.press("Space");
    await page.locator('[data-testid="assign-sheet-result-sheet"] tbody tr').first().waitFor({ timeout: T });
    await hoverRow(page, groupId);
    await page.locator('[data-testid^="assign-sheet-result-row-"][data-linked]').first().waitFor({ state: "attached", timeout: T });
    const preview = await json(await callApi(page, "GET", `/bundles/${enBundleId}/export/preview`));
    const want = preview.sheets[0].rows.filter((row) => row.meta !== null && rowParagraphId(row) === groupId).length;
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
    await page.locator(`[data-testid="assign-para-${nodeId}"] .tree-tx`).hover();
    await linkedOf(page, `assign-para-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a section points at the As-is group sent there, not at the section itself", (await linkedOf(page, `assign-para-${nodeId}`).count()) === 0);
    const count = page.locator(`[data-testid="assign-para-${nodeId}-count"]`);
    const tip = (await count.getAttribute("data-tip")) ?? "";
    check("the count's tooltip lists the As-is numbers sent there", tip.includes("from") && tip.includes(group.key), tip);
    // 줄에 머물면 칩 칸이 ⋯ 자리만큼 비킨다(styles/tree-row.css) - 다 비킨 뒤 수에 올린다(사람 손도 옮긴 수를 따라간다)
    await page.waitForTimeout(600);
    await count.hover();
    await wait(page, "paper-tip");
    check("hovering the count shows it", (await getText(page, "paper-tip")).includes(group.key));
  });

  await runStep("assign: hover links hv3 - a sent-to chip spells the whole path and points at its section, so does the SENT TO card", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId, nodeId, chip } = await pickSentGroup(page);
    const tobe = (await readSide(page, enBundleId, "tobe"));
    const doc = tobe.find((item) => item.paragraphs.some((node) => node.id === nodeId));
    const tip = (await chip.getAttribute("data-tip")) ?? "";
    check("the chip's tooltip is the whole path from its To-be document, in English", tip.startsWith("Sent to ") && tip.includes(doc.doc_no || doc.title) && tip.includes(" › "), tip);
    await chip.hover();
    await linkedOf(page, `assign-para-${nodeId}`).waitFor({ state: "attached", timeout: T });
    await wait(page, "paper-tip");
    check("hovering the chip shows the path and points at its section", (await getText(page, "paper-tip")).startsWith("Sent to "));
    await leaveBoard(page);
    await clickAsis(page, groupId);
    const card = page.locator('[data-testid^="assign-target-"][data-hv]').first();
    await card.waitFor({ timeout: T });
    const cardNode = (await card.getAttribute("data-hv")).slice(2);
    await card.hover();
    await linkedOf(page, `assign-para-${cardNode}`).waitFor({ state: "attached", timeout: T });
    check("hovering a SENT TO card points at its section", true);
  });

  await runStep("assign: hover links hv4 - a suggestion card points at its section in the To-be Tree without picking it", {}, async ({ page }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups }) => {
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        const card = page.locator('[data-testid="assign-recommend-1"][data-node]');
        await card.waitFor({ timeout: T });
        const nodeId = await card.getAttribute("data-node");
        await card.hover();
        await linkedOf(page, `assign-para-${nodeId}`).waitFor({ state: "attached", timeout: T });
        check("hovering a suggestion points at its section and does not arm it", (await page.locator('[data-testid^="assign-recommend-"][data-armed]').count()) === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  await runStep("assign: hover links hv5 - a sheet row points at its As-is row", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId } = await pickSentGroup(page);
    const { other } = await findSibling(page, enBundleId, groupId);
    await clickAsis(page, other.id);
    await page.keyboard.press("m");
    await wait(page, "assign-sheet-match");
    await page.locator(`[data-testid="assign-sheet-match-${groupId}"] td[data-c="1"]`).hover();
    await linkedOf(page, `assign-para-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a Match row points at its As-is row", (await linkedOf(page, `assign-sheet-match-${groupId}`).count()) === 0);
    await page.keyboard.press("Space");
    const row = page.locator(`[data-testid^="assign-sheet-result-row-"][data-hv="g:${groupId}"]`).first();
    await row.waitFor({ timeout: T });
    await leaveBoard(page);
    await page.waitForFunction((id) => document.querySelector(`[data-testid="assign-para-${id}"][data-linked]`) === null, groupId, { timeout: T });
    await row.hover();
    await linkedOf(page, `assign-para-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a Result preview row points at its As-is row", true);
    await page.keyboard.press("Escape");
  });

  await runStep("assign: hover links hv6 - a paragraph on the Preview paper points at its group and a click moves the cursor there", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId } = await pickSentGroup(page);
    const { other, group } = await findSibling(page, enBundleId, groupId);
    await clickAsis(page, other.id);
    await page.keyboard.press("o");
    await page.locator('[data-testid="assign-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const paragraph = page.locator(group.lines.map((line) => `[data-testid="assign-original"] [data-hv="l:${line.id}"]`).join(", ")).first();
    await paragraph.waitFor({ state: "attached", timeout: T });
    await paragraph.hover();
    await linkedOf(page, `assign-para-${groupId}`).waitFor({ state: "attached", timeout: T });
    check("hovering a paragraph points at its As-is group", true);
    await paragraph.click();
    await page.locator(`[data-testid="assign-para-${groupId}"][data-cursor]`).waitFor({ timeout: T });
    check("a click on the paragraph moves the cursor to its group", (await cursorId(page)) === groupId);
  });

  // To-be 종이도 As-is 종이와 같다(사용자 요청 2026-12-10) - 종이 문단에 올리면 Tree의 그 To-be 문단을 짚고, 누르면 그 문단을 고른다
  await runStep("assign: hover links - a paragraph on the To-be paper points at its To-be paragraph and a click picks it", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const { groupId } = await pickSentGroup(page);
    await page.goto(`${BASE}/bundles/${enBundleId}/assign?paragraph=${groupId}`);
    await page.locator(`[data-testid="assign-para-${groupId}"][data-cursor]`).waitFor({ timeout: T });
    await page.locator('[data-testid="assign-tab-preview"]').click();
    await page.locator('[data-testid="assign-preview-tobe-original"][data-state="ready"]').waitFor({ timeout: ORIGINAL_T });
    const shown = String(await page.locator('[data-testid="assign-preview-tobe"]').getAttribute("data-node"));
    // 맨 끝 줄 - 짚힌 문단(보낸 곳)과 다른 문단이기 쉽다
    const stamps = await page.locator('[data-testid="assign-preview-tobe-original"] [data-hv^="l:"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-hv").slice(2)));
    check("the To-be paper marks its paragraphs with their lines", stamps.length >= 2, String(stamps.length));
    const lineId = stamps.at(-1);
    const paragraph = page.locator(`[data-testid="assign-preview-tobe-original"] [data-hv="l:${lineId}"]`);
    await paragraph.scrollIntoViewIfNeeded();
    await paragraph.click();
    const picked = page.locator('[data-hv-pane="tobe"] [data-picked]');
    await picked.first().waitFor({ timeout: T });
    const pickedId = (await picked.first().getAttribute("data-hv"))?.slice(2);
    const lines = await page.evaluate((id) => [...document.querySelectorAll(`[data-testid="assign-para-${id}-lines"] [data-line-id]`)].map((el) => el.getAttribute("data-line-id")), pickedId);
    check("a click on the To-be paper picks the To-be paragraph of that line", pickedId !== shown && lines.includes(lineId), JSON.stringify({ shown, lineId, pickedId, lines }));
  });

  // 숨은 곳 누르기(사용자 요청 2026-12-11) - 문단째 숨은 곳은 보낼 곳으로 잡지 않고 틈만 빛내며, 종이의 "Hidden · Show"가 숨은 줄 보기를 켜고 그리로 간다
  await runStep("assign: hidden spot on the To-be paper - a click says Hidden, does not pick it, and Show goes there", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const documents = (await json(await callApi(page, "GET", `/bundles/${enBundleId}/paragraphs?side=tobe`))).documents;
    await page.locator('.asg-para[data-side="asis"]').nth(1).click();
    await page.locator('[data-testid="assign-tab-preview"]').click();
    const paper = page.locator('[data-testid="assign-preview-tobe-original"]');
    await paper.and(page.locator('[data-state="ready"]')).waitFor({ timeout: ORIGINAL_T });
    const hidden = new Set(documents.flatMap((one) => one.paragraphs.filter((paragraph) => paragraph.hidden).map((paragraph) => paragraph.id)));
    const paragraphOf = new Map(documents.flatMap((one) => one.lines.map((line) => [String(line.id), line.paragraph_id])));
    const stamps = await paper.locator('[data-hv^="l:"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-hv").slice(2)));
    const lineId = stamps.find((id) => hidden.has(paragraphOf.get(id)));
    check("the paper has a paragraph the Tree hides", lineId !== undefined);
    const paragraphId = paragraphOf.get(lineId);
    const pickedBefore = await page.locator('[data-hv-pane="tobe"] [data-picked]').count();
    await paper.locator(`[data-hv="l:${lineId}"]`).click();
    await paper.locator(".is-ov-hidden").waitFor({ timeout: T });
    check("the clicked place says Hidden", (await paper.locator(".sopa-ov-hidden-tag").innerText()).includes("Hidden"));
    check("the Tree lights the gap it belongs to", (await page.locator('[data-hv-pane="tobe"] [data-seam]').count()) === 1);
    check("a hidden paragraph is not picked", (await page.locator(`[data-testid="assign-para-${paragraphId}"]`).count()) === 0 && (await page.locator('[data-hv-pane="tobe"] [data-picked]').count()) === pickedBefore);
    await paper.locator("[data-ov-show-hidden]").click();
    await page.locator(`[data-testid="assign-para-${paragraphId}"][data-picked]`).waitFor({ timeout: T });
    check("Show turns hidden lines on and picks the paragraph", (await paper.locator(".is-ov-hidden").count()) === 0);
  });

  await runStep("assign: hover links hv7 - status chips carry their to-do as an English tooltip", {}, async ({ page }) => {
    await openAssign(page, enBundleId);
    const todo = { split: "Lines of this paragraph go to different sections.", deleted: "Marked as deleted - the Excel row says Deleted." };
    for (const [tone, text] of Object.entries(todo)) {
      const head = page.locator(`[data-testid^="assign-para-"][data-testid$="-chip"][data-tone="${tone}"]`).first();
      if ((await head.count()) > 0) {
        check(`the ${tone} chip carries its to-do`, (await head.getAttribute("data-tip")) === text, await head.getAttribute("data-tip"));
        continue;
      }
      // 첫 칩이 아니면 +n 팝오버의 그 칩 옆에 같은 글
      const row = page.locator(`[data-testid^="assign-para-"][data-testid$="-chip"][data-tones~="${tone}"]`).first();
      const id = (await row.getAttribute("data-testid")).split("-")[2];
      await page.locator(`[data-testid="assign-para-${id}-chip-more"]`).hover();
      check(`the ${tone} chip carries its to-do in the +n popover`, (await getText(page, `assign-para-${id}-chip-pop`)).includes(text));
      await leaveBoard(page);
    }
    const split = page.locator('[data-testid^="assign-para-"][data-testid$="-chip"][data-tip]').first();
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
    // Split은 ▾ 목록 안에 있다(Q3) - 항목에 올리면 옆에 풀이가 뜬다
    await page.locator('[data-testid="assign-filter-more"]').click();
    await page.locator('[data-testid="assign-filter-split"]').hover();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="tooltip"].tip')].some((tip) => tip.textContent?.includes("different sections")), null, { timeout: T });
    check("a filter chip tells what it shows and how many", true);
    await page.keyboard.press("Escape");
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
        const row = el.querySelector(`[data-testid="assign-para-${id}"]`);
        const at = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
        el.scrollTop = at > el.clientHeight / 2 ? 0 : el.scrollHeight;
        return el.scrollTop;
      }, nodeId);
      await hoverRow(page, groupId);
      await linkedOf(page, `assign-para-${nodeId}`).waitFor({ state: "attached", timeout: T });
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
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { paragraph_ids: [], tobe_doc_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai - the AI section rank is off (AI_ENABLED + AI_SECTION_RANK_ENABLED with the fake AI turn it on)");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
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
        const pointedNodes = await page.locator('[data-testid^="assign-para-"][data-pointed]').count();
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
        check("a pick on the AI suggestion is saved as ai", rows.length === 1 && rows[0].origin === "ai" && rows[0].target_paragraph_id === firstNode, JSON.stringify(rows));

        // 상단 바 AI 작업 - AI rank 요청이 그 묶음 아래에 보인다. 스모크 폭 1248은 좁은 창이라 ⋯ 메뉴의 하위 메뉴로 연다(top-bar-more.tsx)
        await wait(page, "top-bar-more");
        await page.locator('[data-testid="top-bar-more"]').click();
        await wait(page, "top-bar-more-ai");
        await page.locator('[data-testid="top-bar-more-ai"]').press("ArrowRight");
        await wait(page, `ai-jobs-bundle-${bundleId}`);
        check("the AI jobs flyout takes the focus", await page.locator('[data-testid="top-bar-more-ai-flyout"]').evaluate((el) => el.contains(document.activeElement)));
        check("the top bar lists the AI rank job", (await page.locator(`[data-testid="ai-jobs-bundle-${bundleId}"]`).innerText()).includes("AI rank"));
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");

        // 가짜 AI가 받은 요청 - 후보는 이 묶음의 섹션, 예시는 다른 묶음 · 이 묶음의 확정(시드 영어 묶음의 데모 매핑)
        const fakeAi = process.env.FAKE_AI_URL ?? "http://127.0.0.1:9999";
        const seen = await fetch(`${fakeAi}/_requests`).then((response) => response.json(), () => null);
        const asked = seen?.section_rank?.flatMap((request) => request.paragraphs) ?? [];
        check("the fake AI got this group with its candidates", asked.some((group) => group.id === groups["7.1"].id && group.candidates.some((candidate) => candidate.id === nodes["ch1/1.1"])), `requests=${seen?.section_rank?.length ?? "unreachable"}`);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 앞 문단을 보내면 다음 문단의 입력(앞 문단 가산 · 예시)이 달라져 받아 둔 AI 순위가 버려지고 다시 기다렸다 - 이제 새 답이 올 때까지 받아 둔
  // 순위를 보이고 뒤에서 다시 묻는다(사용자 결정 2026-12-19). 가짜 AI가 켜진 개발 스택에서만
  await runStep("assign:ai a save above keeps the stored AI rank on the next paragraph", {}, async ({ page }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { paragraph_ids: [], tobe_doc_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai stored rank - the AI section rank is off");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups }) => {
        const fakeAi = process.env.FAKE_AI_URL ?? "http://127.0.0.1:9999";
        const countAsks = async () => {
          const seen = await fetch(`${fakeAi}/_requests`).then((response) => response.json(), () => null);
          return (seen?.section_rank ?? []).filter((request) => request.paragraphs.some((paragraph) => paragraph.id === groups["7.2"].id)).length;
        };
        const askNext = async () => (await (await callApi(page, "POST", `/bundles/${bundleId}/recommendations`, { data: { paragraph_ids: [groups["7.2"].id], tobe_doc_ids: [] } })).json()).items[0];
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.2"].id);
        await page.locator('[data-testid="assign-recommend-1-ai"]').waitFor({ timeout: 4 * T });
        await page.locator('[data-testid="assign-recommend-ai-pending"]').waitFor({ state: "detached", timeout: 4 * T });
        const stored = Number(await page.locator('[data-testid="assign-recommend-1"]').getAttribute("data-node"));
        const asksBefore = await countAsks();

        await clickAsis(page, groups["7.1"].id);
        await page.locator('[data-testid="assign-recommend-1-ai"]').waitFor({ timeout: 4 * T });
        await page.keyboard.press("1");
        await page.locator('[data-testid="assign-recommend-1"][data-armed]').waitFor({ timeout: T });
        await page.keyboard.press("1");
        await waitChip(page, groups["7.1"].id, "node");
        const item = await askNext();
        check("the next paragraph answers with its stored rank and does not wait", item.ai_stale === true && item.ai_pending === false && item.candidates[0].basis[0] === "ai", JSON.stringify({ stale: item.ai_stale, pending: item.ai_pending }));

        await clickAsis(page, groups["7.2"].id);
        await page.locator('[data-testid="assign-recommend-1-ai"]').waitFor({ timeout: T });
        const shown = Number(await page.locator('[data-testid="assign-recommend-1"]').getAttribute("data-node"));
        check("the list of the next paragraph is the stored one, with the AI tag", shown === stored && (await page.locator('[data-testid="assign-recommend-ai-wait"]').count()) === 0, `${shown} vs ${stored}`);
        // 뒤에서는 다시 묻는다 - 가짜 AI가 그 문단을 한 번 더 받는다(실행기 주기 2초 · 늦춤)
        for (let waited = 0; waited < 4 * T && (await countAsks()) <= asksBefore; waited += 500) await page.waitForTimeout(500);
        check("the paragraph is asked again behind", (await countAsks()) > asksBefore, `asks ${asksBefore} -> ${await countAsks()}`);
        const still = Number(await page.locator('[data-testid="assign-recommend-1"]').getAttribute("data-node"));
        check("the list being looked at does not change when the new rank lands", still === shown, `${still} vs ${shown}`);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // AI 순위를 기다리는 동안에도 나무에서 사람이 고른 섹션은 Enter가 보낸다(사용자 요청 2026-12-06) - 고른 섹션이 없는 Enter · 1은 위 단계가 보인 대로 쉰다.
  // 보낸 뒤 AI 순위가 와도 저장은 사람 것(human) 그대로다. 가짜 AI가 켜진 개발 스택에서만
  await runStep("assign:ai Enter sends a section picked in the tree while the dots wait", {}, async ({ page }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { paragraph_ids: [], tobe_doc_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai Enter picked - the AI section rank is off");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        const aiWait = page.locator('[data-testid="assign-recommend-ai-wait"]');
        await aiWait.waitFor({ timeout: T });
        await clickTobe(page, nodes["ch1/1.2"]);
        check("a section picked in the tree turns Assign on while the dots wait", await page.locator('[data-testid="assign-do-assign"]').isEnabled());
        await page.keyboard.press("Enter");
        await waitChip(page, groups["7.1"].id, "node");
        const rows = (await readMappings(page, bundleId)).rows.filter((row) => row.source_id === groups["7.1"].id);
        check("Enter sent the picked section while the dots waited, saved as human", rows.length === 1 && rows[0].origin === "human" && rows[0].target_paragraph_id === nodes["ch1/1.2"], JSON.stringify(rows));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 이미 보낸 문단에서 Get suggestions를 누르면 AI에도 묻고, 그 순위가 온 뒤에 목록을 보인다(사용자 요청 2026-12-16) - 글자 추천 목록이 먼저 보이지 않는다
  await runStep("assign:ai Get suggestions on a sent paragraph waits for the AI rank", {}, async ({ page }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { paragraph_ids: [], tobe_doc_ids: [] } })).json();
    if (probe.ai?.state === "off") {
      console.log("SKIP assign:ai Get suggestions - the AI section rank is off");
      return;
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          devUser: "qa.member",
          data: {
            revision: (await readMappings(page, bundleId)).revision,
            ops: [{ op: "set", sources: [{ kind: "paragraph", id: groups["7.1"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] }],
          },
        });
        check("the paragraph is sent before the page opens", saved.status() === 200, String(saved.status()));
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.1"].id);
        await page.locator('[data-testid="assign-recommend-ask"]').click();
        await page.locator('[data-testid="assign-recommend-ai-wait"]').waitFor({ timeout: T });
        check("no list shows before the AI has ranked", (await page.locator('[data-testid="assign-recommend-1"]').count()) === 0);
        await page.locator('[data-testid="assign-recommend-1-ai"]').waitFor({ timeout: 4 * T });
        check("the list comes with the AI rank and the dots are gone", (await page.locator('[data-testid="assign-recommend-ai-wait"]').count()) === 0);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 바뀌지 않음(N10-R6 · AC1 · AC2) - 저울 점검 As-is의 7.1은 WI 1.1과 같은 글, 7.2는 한 줄이 둘로 나뉘어 바뀐 글(2/3)
  await runStep("assign: Compare opens, Mark as unchanged flips the chip", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        // 한 문단 모델: WI 1.1 · 1.2의 글자 행은 제 문단이라, 옛 섹션 글(단계 + 글자 행)이 되게 위 단계에 붙인 뒤 보낸다 - 7.1 = 1.1(같음), 7.2는 한 줄이 1.2의 A · B 둘로 나뉨(2/3)
        await attachLetterRows(page, bundleId, ["ch1/1.1/A", "ch1/1.2/A", "ch1/1.2/B"]);
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          devUser: "qa.member",
          data: {
            revision: (await readMappings(page, bundleId)).revision,
            ops: [
              { op: "set", sources: [{ kind: "paragraph", id: groups["7.1"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.1"] }] },
              { op: "set", sources: [{ kind: "paragraph", id: groups["7.2"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] },
            ],
          },
        });
        check("the two groups are sent", saved.status() === 200, String(saved.status()));
        const rows = (await readMappings(page, bundleId)).rows;
        const same = rows.find((row) => row.source_id === groups["7.1"].id);
        const changed = rows.find((row) => row.source_id === groups["7.2"].id);
        const [sameCard] = await readCards(page, bundleId, groups["7.1"].id);
        const [changedCard] = await readCards(page, bundleId, groups["7.2"].id);
        check("the server judged one row same and one changed, 2 of 3 lines", sameCard.state === "same" && changedCard.state === "changed" && changedCard.matched === 2 && changedCard.total === 3, JSON.stringify([sameCard, changedCard]));
        await openAssign(page, bundleId);
        check("the strip counts one changed row without a Change summary and a justification", (await count(page, "changed")) === 1 && (await count(page, "noSummary")) === 1 && (await count(page, "noJustification")) === 1);

        await clickAsis(page, groups["7.1"].id);
        const sameChip = page.locator(`[data-testid="assign-target-${same.id}-unchanged"]`);
        await sameChip.waitFor({ timeout: T });
        check("the same-text row reads Same text", (await sameChip.getAttribute("data-state")) === "same" && (await sameChip.innerText()).trim() === "Same text", await sameChip.innerText());
        // 글이 같은 행도 두 칸을 쓴다(N/A 등) - 남은 일로는 세지 않는다(위의 수, 사용자 결정 2026-12-29)
        check("its card has both fields, still empty", (await page.locator(`[data-testid="assign-target-${same.id}-summary-empty"], [data-testid="assign-target-${same.id}-justification-empty"]`).count()) === 2);

        await clickAsis(page, groups["7.2"].id);
        const chip = page.locator(`[data-testid="assign-target-${changed.id}-unchanged"]`);
        await chip.waitFor({ timeout: T });
        check("the changed row reads Changed and has both fields", (await chip.getAttribute("data-state")) === "changed" && (await page.locator(`[data-testid="assign-target-${changed.id}-summary-empty"], [data-testid="assign-target-${changed.id}-justification-empty"]`).count()) === 2, await chip.innerText());
        // 쓰는 사람에게는 쓰기 창이 곧 비교다(사용자 결정 2026-12-30) - 단추는 올리면 나오고, 글을 두 번 눌러도 열린다
        const summaryBox = page.locator(`[data-testid="assign-target-${changed.id}-summary"]`);
        await page.mouse.move(0, 0);
        const readTools = () => summaryBox.locator(".sv-tools").evaluate((tools) => [getComputedStyle(tools).opacity, tools.querySelectorAll("button").length].join(" "));
        const rest = await readTools();
        await summaryBox.hover();
        check("the Pick list and Write buttons come up on hover", rest === "0 2" && (await readTools()) === "1 2", rest);
        await page.locator(`[data-testid="assign-target-${changed.id}-summary-empty"]`).dblclick();
        await wait(page, `assign-compare-${changed.id}`);
        // 비교는 글쓰기 창의 왼쪽에 선다(사용자 결정 2026-12-30) - 쓰는 칸과 저장이 낮은 창에서도 함께 보인다
        const [compareBox, areaBox, saveBox] = [await getBox(page, `assign-compare-${changed.id}`), await getBox(page, "assign-edit-change_summary"), await getBox(page, "assign-edit-save")];
        const view = page.viewportSize();
        check("a double click opens the comparison beside the text to write, with Save in view", compareBox.x + compareBox.width <= areaBox.x && saveBox.y + saveBox.height <= view.height && saveBox.x + saveBox.width <= view.width, JSON.stringify({ compareBox, areaBox, saveBox }));
        const readKinds = () => page.locator(`[data-testid^="assign-compare-${changed.id}-row-"]`).evaluateAll((items) => items.map((item) => item.dataset.kind));
        const short = await readKinds();
        check("Compare shows only the changed lines first", short.length >= 1 && !short.includes("same"), JSON.stringify(short));
        check("the removed or added words are marked", (await page.locator(`[data-testid="assign-compare-${changed.id}"] .sv-seg:is([data-kind="del"], [data-kind="add"])`).count()) >= 1);
        await takeShot("assign-compare.png");
        await page.locator(`[data-testid="assign-compare-${changed.id}-all"]`).click();
        const all = await readKinds();
        check("All lines adds the same lines", all.length > short.length && all.includes("same"), JSON.stringify(all));

        await page.locator('[data-testid="assign-compare-mark-unchanged"]').click();
        check("the flip waits for Save", (await readMappings(page, bundleId)).rows.find((row) => row.id === changed.id)?.unchanged_override === null);
        await page.locator('[data-testid="assign-edit-save"]').click();
        await page.locator(`[data-testid="assign-target-${changed.id}-unchanged"][data-state="same"]`).waitFor({ timeout: T });
        check("the window closes after the flip", (await page.locator('[data-testid="assign-edit-texts"]').count()) === 0);
        check("the flipped chip is marked as set by hand", (await page.locator(`[data-testid="assign-target-${changed.id}-unchanged-human"]`).count()) === 1);
        check("the strip has no changed row left", (await count(page, "changed")) === 0);
        const flipped = (await readMappings(page, bundleId)).rows.find((row) => row.id === changed.id);
        check("the flip is saved as the human's override", flipped?.unchanged_override === "unchanged", JSON.stringify(flipped));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 여러 To-be로 간 As-is(사용자 결정 2026-12-30) - 인스펙터는 카드 하나, 창에서 한 글로 쓰거나 To-be마다 따로 쓰고, 저장 한 번 · 되돌리기 한 번이다
  await runStep("assign: one As-is sent to two places is one card, written together or apart", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const source = groups["7.2"].id;
        await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: source }], targets: [{ kind: "paragraph", id: nodes["ch1/1.1"] }, { kind: "paragraph", id: nodes["ch1/1.2"] }] }] },
        });
        const cards = await readCards(page, bundleId, source);
        check("the server gives both places one row", cards.length === 2 && cards[0].row_id === cards[1].row_id, JSON.stringify(cards));
        const [first, second] = cards;
        await openAssign(page, bundleId);
        await clickAsis(page, source);
        await wait(page, `assign-place-${second.id}`);
        const label = page.locator(`[data-testid="assign-target-${first.id}-label"]`);
        check("one document is named once above its two section numbers", (await label.locator(".asg-doc-h > b").count()) === 1 && (await label.locator(".asg-step").allInnerTexts()).map((text) => text.trim().split(" ").pop()).join() === "1.1,1.2", await label.innerText());
        check("both places are in one card with one pair of texts", (await page.locator('[data-testid="assign-targets"] > li').count()) === 1 && (await page.locator('[data-testid="assign-targets"] .asg-tf').count()) === 2);

        const revision = (await readMappings(page, bundleId)).revision;
        await page.keyboard.press("e");
        await page.locator('[data-testid="assign-edit-change_summary"]').fill("SYNTHETIC one text");
        await page.keyboard.press("Control+Enter");
        await page.locator(`[data-testid="assign-target-${first.id}-summary-text"]`).filter({ hasText: "SYNTHETIC one text" }).waitFor({ timeout: T });
        const together = await readCards(page, bundleId, source);
        check("one Save writes the text for both", (await readMappings(page, bundleId)).revision === revision + 1 && together.every((card) => card.change_summary?.text === "SYNTHETIC one text"));

        await page.keyboard.press("e");
        await page.locator('[data-testid="assign-edit-mode-each"]').click();
        await page.locator(`[data-testid="assign-edit-change_summary-${second.id}"]`).fill("SYNTHETIC second only");
        await page.locator('[data-testid="assign-edit-texts"] .cmp-g[data-active]').first().waitFor({ timeout: T }); // 비교는 창이 열린 뒤에 받는다
        const active = await page.locator('[data-testid="assign-edit-texts"] .cmp-g[data-active]').evaluateAll((items) => items.map((item) => item.dataset.testid));
        check("the place being written is marked in the comparison", active.length === 1 && active[0].endsWith(`-place-${second.id}`), JSON.stringify(active));
        await takeShot("assign-edit-each.png");
        await page.locator('[data-testid="assign-edit-save"]').click();
        await page.locator(`[data-testid="assign-target-${first.id}-summary-text"] dt`).nth(1).waitFor({ timeout: T });
        const apart = await readCards(page, bundleId, source);
        check("a separate text changes only its place", apart[0].change_summary.text === "SYNTHETIC one text" && apart[1].change_summary.text === "SYNTHETIC second only", JSON.stringify(apart.map((card) => card.change_summary)));
        await page.keyboard.press("Control+z");
        await page.locator(`[data-testid="assign-target-${first.id}-summary-text"] dt`).first().waitFor({ state: "detached", timeout: T });

        const shown = page.locator(`[data-testid="assign-para-${nodes["ch1/1.2"]}"]`);
        const show = page.locator(`[data-testid="assign-target-${second.id}-show"]`);
        // 한 글자 번호("5")도 가운데를 누르면 보기다 - ×가 덮으면 보려다 뺀다
        const pressed = await show.evaluate((el) => {
          const text = el.textContent;
          el.textContent = "5";
          const box = el.parentElement.getBoundingClientRect();
          const hits = [0.25, 0.5, 0.75].map((at) => document.elementFromPoint(box.left + box.width * at, box.top + box.height / 2)?.closest("button") === el);
          el.textContent = text;
          return hits;
        });
        check("the remove button does not cover a one-letter section number", pressed.every(Boolean), JSON.stringify(pressed));
        await show.click();
        await page.locator(`[data-testid="assign-para-${nodes["ch1/1.2"]}"][data-flash]`).waitFor({ timeout: T });
        check(
          "pressing a section number shows it in the To-be Tree and changes nothing picked or sent",
          (await page.locator(`[data-testid="assign-para-${source}"][data-cursor]`).count()) === 1 && (await shown.getAttribute("data-picked")) === null && (await readCards(page, bundleId, source)).length === 2,
        );
        const picture = page.locator('[data-testid="assign-sent-picture"]');
        check("the same press opens one picture with both places, the pressed one in the accent line", (await picture.count()) === 1 && (await picture.locator("svg g").count()) === 2 && (await picture.locator("svg g[data-main]").count()) === 1 && (await show.getAttribute("aria-expanded")) === "true");
        await takeShot("assign-sent-picture.png");
        // 찾기로 그 문서째 빠졌으면 갈 줄이 없다 - 말없이 있지 않고 알린다
        await page.keyboard.press("/");
        await page.keyboard.type("zzqq synthetic nothing");
        await page.locator(`[data-testid="assign-para-${nodes["ch1/1.2"]}"]`).waitFor({ state: "detached", timeout: T });
        await show.click();
        await page.locator('[data-testid="toast-info"]').filter({ hasText: "Hidden by the find or a filter" }).waitFor({ timeout: T });
        check("a section hidden by the find says so when its number is pressed", (await readCards(page, bundleId, source)).length === 2);
        check("pressing the number again closes the picture", (await picture.count()) === 0);
        await page.keyboard.press("/");
        await page.keyboard.press("Escape");
        await shown.waitFor({ timeout: T });

        await page.locator(`[data-testid="assign-place-${second.id}"]`).hover();
        await page.locator(`[data-testid="assign-target-${second.id}-remove"]`).click();
        await page.locator(`[data-testid="assign-place-${second.id}"]`).waitFor({ state: "detached", timeout: T });
        check("a place is taken out on its own", (await readCards(page, bundleId, source)).length === 1);

        // 나중에 더 보낸 곳은 글이 비어 있다 - 카드가 그 자리를 짚고, 고치지 않은 한 글의 Save가 그곳만 채운다(사용자 결정 2026-12-30)
        await clickTobe(page, nodes["ch2/2.1"]);
        await page.keyboard.press("Control+Enter");
        const blank = page.locator('[data-testid="assign-targets"] [data-testid$="-change_summary-blank"]');
        await blank.waitFor({ timeout: T });
        check("a place sent to later says it has no text yet", (await blank.locator("dt").innerText()).includes("2.1") && (await blank.locator(".sv-todo").count()) === 1, await blank.innerText());
        await takeShot("assign-card-blank-place.png");
        const sent = (await readMappings(page, bundleId)).revision;
        await page.keyboard.press("e");
        await page.locator('[data-testid="assign-edit-mode-one"][aria-pressed="true"]').waitFor({ timeout: T });
        await page.locator('[data-testid="assign-edit-save"]').click();
        await blank.waitFor({ state: "detached", timeout: T });
        const filled = await readCards(page, bundleId, source);
        check("Save fills the blank place with the one text in one save", (await readMappings(page, bundleId)).revision === sent + 1 && filled.length === 2 && filled.every((card) => card.change_summary?.text === "SYNTHETIC one text"), JSON.stringify(filled.map((card) => card.change_summary)));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 두 칸(사용자 결정 2026-12-11) - 관리자가 넣은 문구를 글쇠로 고르고, 빈칸 문구는 창에서 채우고, 창의 Save는 한 번에 저장하고, Compare를 글로 넣고, 되돌린다
  await runStep("assign: the sent card takes a Change summary and a justification", {}, async ({ page, takeShot }) => {
    const stamp = Date.now();
    const [plain, blank] = [`SYNTHETIC wording ${stamp}`, `SYNTHETIC '__' is added ${stamp}`];
    for (const text of [plain, blank]) {
      const added = await callApi(page, "POST", "/admin/pick-lists", { devUser: "dev.admin", data: { field: "change_summary", text, lang: "en" } });
      check("an admin adds a text to the Change summary list", added.status() === 201, String(added.status()));
    }
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: groups["7.2"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] }] },
        });
        check("the group is sent", saved.status() === 200, String(saved.status()));
        const [{ id }] = await readCards(page, bundleId, groups["7.2"].id);
        const card = (part) => page.locator(`[data-testid="assign-target-${id}-${part}"]`);
        const item = (text) => page.locator('[data-testid^="assign-fly-item-"]').filter({ hasText: text }).first();
        const readSummary = async () => (await readCards(page, bundleId, groups["7.2"].id))[0].change_summary;
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.2"].id);
        await card("summary-empty").waitFor({ timeout: T });
        const tips = await Promise.all(["summary-pick", "summary-edit", "justification-pick", "justification-edit"].map((part) => card(part).getAttribute("data-tip")));
        check("the buttons of the card tell their keys", ["(I)", "(E)", "(⇧I)", "(⇧E)"].every((key, at) => tips[at].endsWith(key)), JSON.stringify(tips));

        await page.keyboard.press("i");
        await item(plain).waitFor({ timeout: T });
        const fly = await getBox(page, "assign-fly-pick");
        const anchor = await card("summary-pick").boundingBox();
        check("the Pick list opens next to its button", Math.min(Math.abs(fly.y - (anchor.y + anchor.height)), Math.abs(anchor.y - (fly.y + fly.height))) <= 12, JSON.stringify({ fly, anchor }));
        await takeShot("assign-pick-list.png");
        // 낮은 창에서 카드 칸을 굴린다 - 연 채로 단추가 나가도, 단추가 안 보일 때 글쇠로 열어도 플라이아웃은 화면 안에 온전히 있다
        const fullSize = page.viewportSize();
        await page.setViewportSize({ width: fullSize.width, height: 480 });
        const readFly = async () => {
          const [box, button] = [await getBox(page, "assign-fly-pick"), await card("summary-pick").boundingBox()];
          return { box, button, isInside: box.x >= 0 && box.y >= 0 && box.x + box.width <= fullSize.width && box.y + box.height <= 480 && box.height >= 120 };
        };
        const scrollPanel = async (edge) => {
          const moved = await card("summary-pick").evaluate((button, to) => {
            const pane = button.closest(".asg-ibd");
            pane.scrollTop = to === "top" ? 0 : pane.scrollHeight;
            return pane.scrollHeight - pane.clientHeight;
          }, edge);
          await page.waitForTimeout(150);
          return moved;
        };
        for (const edge of ["top", "bottom"]) {
          const room = await scrollPanel(edge);
          const now = await readFly();
          check(`the open Pick list stays inside the window with its panel scrolled to the ${edge}`, room > 100 && now.isInside, JSON.stringify({ room, ...now }));
        }
        await page.keyboard.press("Escape");
        for (const edge of ["top", "bottom"]) {
          await scrollPanel(edge);
          const before = await card("summary-pick").boundingBox();
          await page.keyboard.press("i");
          await item(plain).waitFor({ timeout: T });
          const now = await readFly();
          check(`the key opens the Pick list inside the window from a panel scrolled to the ${edge}`, now.isInside && now.button.y >= 0 && now.button.y + now.button.height <= 480, JSON.stringify({ before, ...now }));
          await page.keyboard.press("Escape");
        }
        await page.setViewportSize(fullSize);
        await page.keyboard.press("i");
        await item(plain).waitFor({ timeout: T });
        const revision = (await readMappings(page, bundleId)).revision;
        await page.keyboard.press("Delete");
        await page.waitForTimeout(300);
        check("the send keys rest while the Pick list is open", (await readMappings(page, bundleId)).revision === revision);
        const number = (await item(plain).getAttribute("data-testid")).split("-").pop();
        if (Number(number) <= 9) await page.keyboard.press(number);
        else await item(plain).click();
        await card("summary-text").filter({ hasText: plain }).waitFor({ timeout: T });
        check("the picked text is entered in one save and the list closes", (await readMappings(page, bundleId)).revision === revision + 1 && (await page.locator('[data-testid="assign-fly-pick"]').count()) === 0 && (await readSummary()).source === "picklist");
        check("the strip has no changed row without a Change summary", (await count(page, "noSummary")) === 0 && (await count(page, "noJustification")) === 1);

        // 빈칸이 든 문구 - 바로 넣지 않고 창을 연다, 첫 빈칸이 골라져 있어 치면 채워진다
        await page.keyboard.press("i");
        await item(`is added ${stamp}`).click(); // 빈칸(__)은 글자가 아니라 밑줄 자리로 그린다
        await wait(page, "assign-edit-texts");
        check("a text with a blank is not saved yet", (await readSummary()).text === plain);
        await page.keyboard.type("Step D");
        const filled = blank.replace("__", "Step D");
        check("typing fills the blank", (await page.locator('[data-testid="assign-edit-change_summary"]').inputValue()) === filled, await page.locator('[data-testid="assign-edit-change_summary"]').inputValue());
        await page.locator('[data-testid="assign-edit-justification"]').fill("SYNTHETIC split by task.\nSecond line.");
        await takeShot("assign-edit-texts.png");
        await page.keyboard.press("Control+Enter");
        await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached", timeout: T });
        await card("justification-text").waitFor({ timeout: T });
        check("Save writes both texts at once", (await readMappings(page, bundleId)).revision === revision + 2 && (await readSummary()).text === filled);

        // Compare를 글로 - 서식이 남고, 되돌리면 앞 글이 온다
        await page.keyboard.press("c");
        await page.locator('[data-testid="assign-compare-enter"]').click();
        check("the entered comparison is shown with its colours before Save", (await page.locator('[data-testid="assign-edit-change_summary-colored"] .sv-seg:is([data-kind="add"], [data-kind="del"])').count()) >= 1 && (await readSummary()).text === filled);
        await page.locator('[data-testid="assign-edit-save"]').click();
        await card("summary-text").locator('.sv-seg[data-kind="add"], .sv-seg[data-kind="del"]').first().waitFor({ timeout: T });
        check("the comparison is entered with its colours", (await readSummary()).source === "compare");
        await takeShot("assign-card-texts.png");
        await page.keyboard.press("Control+z");
        await card("summary-text").filter({ hasText: filled }).waitFor({ timeout: T });
        check("Ctrl+Z brings the old text back", (await readSummary()).text === filled);

        // 입력 뒤에도 초점이 칸에 갇히지 않는다 - 글쇠 이동이 그대로 듣는다
        await page.keyboard.press("k");
        await waitCursor(page, groups["7.1"].id);
        check("K still moves after the texts are entered", (await cursorId(page)) === groups["7.1"].id);
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 카드의 AI 제안 - 가짜 AI가 켜진 개발 스택에서만. 청할 때만 쓰고, 번호로 넣으면 AI 글로 남는다
  await runStep("assign:ai the card asks the AI for a Change summary", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, groups, nodes }) => {
        await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: groups["7.2"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] }] },
        });
        const [{ id }] = await readCards(page, bundleId, groups["7.2"].id);
        const state = await json(await callApi(page, "GET", `/bundles/${bundleId}/mappings/${id}/change-summary`));
        if (state.state === "off") {
          console.log("SKIP assign:ai Change summary - AI is off (AI_ENABLED with the fake AI turns it on)");
          return;
        }
        check("the AI is not asked before a person does", state.state === "none", state.state);
        await openAssign(page, bundleId);
        await clickAsis(page, groups["7.2"].id);
        await wait(page, `assign-target-${id}-summary`);
        await page.keyboard.press("Shift+C");
        await wait(page, "assign-edit-ai-waiting");
        await takeShot("assign-ai-writing.png");
        await page.locator('[data-testid="assign-edit-ai-item-3"]').waitFor({ timeout: 4 * T });
        check("the three styles come at once", (await page.locator('[data-testid="assign-edit-ai"] [data-testid^="assign-edit-ai-item-"]:not([data-testid$="-numbers"])').count()) === 3);
        check("a number the documents do not have is called out", (await getText(page, "assign-edit-ai-item-1-numbers")).includes("777"));
        // 한 번 청한 글이 빈 Justification에도 함께 선다(사용자 결정 2026-12-30) - 모델 · 다시 쓰기는 누른 칸에만
        check("the empty Justification gets its AI text from the same ask", (await getText(page, "assign-edit-ai-also-item-1")) !== "" && (await page.locator('[data-testid="assign-edit-ai-again"]').count()) === 1);
        await takeShot("assign-ai-texts.png");
        // AI로 쓰기는 글쓰기 창에 있다(사용자 결정 2026-12-30) - 누른 글은 칸에 들어가고 Save까지 저장하지 않는다
        await page.locator('[data-testid="assign-edit-ai-item-3"]').click();
        check("the AI text waits in the box for Save", (await page.locator('[data-testid="assign-edit-change_summary"]').inputValue()) !== "" && (await readCards(page, bundleId, groups["7.2"].id))[0].change_summary === null);
        await page.locator('[data-testid="assign-edit-save"]').click();
        await wait(page, `assign-target-${id}-summary-ai`);
        const [card] = await readCards(page, bundleId, groups["7.2"].id);
        check("the text is saved as AI text in its style", card.change_summary.source === "ai" && card.change_summary.style === "standard", JSON.stringify(card.change_summary));

        // 이미 쓴 글(저장 전도)을 실어 다시 쓰고, 창을 닫아도 끝까지 써서 다 되면 알린다 - 알림의 Open이 그 창을 연다(사용자 요청 2026-12-30)
        const askAndClose = async (reason, isFirst = false) => {
          await page.keyboard.press("Shift+C");
          await page.locator('[data-testid="assign-edit-ai-item-3"]').waitFor({ timeout: 4 * T });
          await page.locator('[data-testid="assign-edit-justification"]').fill(reason);
          if (isFirst) await wait(page, "assign-edit-ai-unused"); // 그 뒤로는 받아 둔 제안이 이미 이 칸을 참고한 것이다
          await page.locator('[data-testid="assign-edit-ai-again"]').click();
          await wait(page, "assign-edit-ai-waiting");
          await page.locator('[data-testid="assign-edit-cancel"]').click();
          await page.locator('[data-testid="discard-text-confirm"]').click();
          await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached" });
        };
        const openFromNotice = async () => {
          await page.locator('[data-testid="toast-ok"] .toast-action').click({ timeout: 6 * T });
          await page.locator('[data-testid="assign-edit-ai"][data-state="done"]').waitFor({ timeout: 4 * T });
        };
        await askAndClose("Audit finding.", true);
        await page.locator('[data-testid="toast-ok"] .toast-action').waitFor({ timeout: 6 * T });
        await takeShot("assign-ai-ready.png");
        await openFromNotice();
        check("the AI read the text written in the box", (await getText(page, "assign-edit-ai-item-1")).includes("justification") && (await getText(page, "assign-edit-ai-used")).includes("Justification"));
        await takeShot("assign-ai-used.png");
        await page.locator('[data-testid="assign-edit-cancel"]').click();
        await page.locator('[data-testid="assign-edit-texts"]').waitFor({ state: "detached" });
        // 다른 화면에 가 있어도 - 결과 표에 그 행이 있으면 거기서, 아니면 배정 화면으로 데려가 연다
        for (const [step, ready, lands] of [["export", "export-top", "export"], ["documents", "documents-board", "assign"]]) {
          await openAssign(page, bundleId);
          await clickAsis(page, groups["7.2"].id);
          await wait(page, `assign-target-${id}-summary`);
          await askAndClose(`Audit finding, ${step}.`);
          await page.locator(`[data-testid="stage-nav-${step}"]`).click();
          if (step === "export") await page.locator('[data-testid="stage-nav-export-menu-open"]').click(); // 빈 글이 남아 배지 메뉴가 먼저 열린다
          await wait(page, ready);
          await openFromNotice();
          check(`the notice opens the window from ${step}`, new URL(page.url()).pathname.endsWith(`/${lands}`) && (await page.locator('[data-testid="assign-edit-texts"]').count()) === 1, page.url());
        }
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 답하지 않는 모델은 그 자리에서 다음 모델로 넘어간다(사용자 결정 2026-12-16, 그전에는 "다른 모델로 다시 할까요?" 창이었다) - 가짜 AI를
  // FAKE_AI_FAIL_MODEL=fake-b로 띄우고 스모크에도 같은 값을 줄 때만. 고른 모델(fake-b)로 청해 503 → 창 없이 다른 모델이 쓰고, 쓴 모델 아래에
  // "fake-b가 답하지 않아…" 한 줄. 켜진 모델이 모두 답하지 않을 때만 창이 뜬다 - 다른 모델을 끄고 다시 청해 그 창과 Retry까지 본다
  await runStep("assign:ai a model that fails falls over to the next one", { devUser: "qa.member" }, async ({ page, takeShot }) => {
    const failModel = process.env.FAKE_AI_FAIL_MODEL ?? "";
    const switchModel = (selector, isEnabled) => callApi(page, "PUT", `/admin/ai/models/${encodeURIComponent(selector)}`, { devUser: "dev.admin", data: { is_enabled: isEnabled } });
    const listed = failModel === "" ? [] : ((await json(await callApi(page, "GET", "/admin/ai/models", { devUser: "dev.admin" }))).models ?? []);
    const failing = listed.find((item) => item.model === failModel);
    const working = listed.filter((item) => item.model !== failModel);
    if (failing === undefined || working.length === 0) {
      console.log("SKIP assign:ai fall over - needs the fake AI with FAKE_AI_FAIL_MODEL=fake-b and the same value for the smoke");
      return;
    }
    // 주기 점검이 그새 실패하는 모델을 껐을 수 있다 - 켠 채로 시작한다(관리자가 켜면 연속 실패 수를 처음부터 센다)
    for (const model of listed) await switchModel(model.selector, true);
    try {
      await withAssignBundle(
        page,
        async ({ bundleId, groups, nodes }) => {
          await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
            data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: groups["7.2"].id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] }] },
          });
          const [{ id }] = await readCards(page, bundleId, groups["7.2"].id);
          await openAssign(page, bundleId); // 이 탭의 sessionStorage에 고른 모델을 둔 뒤 다시 연다(칩이 처음부터 그 모델)
          await page.evaluate((selector) => {
            sessionStorage.setItem("sopa.aiModel.change_summary", selector);
            sessionStorage.setItem("sopa.aiModel.section_rank", selector);
          }, failing.selector);
          await openAssign(page, bundleId);
          // AI 순위도 같다 - 고른 모델이 답하지 않으면 다른 모델이 순위를 매기고, 칩 앞에 전환 표시(올리면 어느 모델이 답하지 않았는지)
          await clickAsis(page, groups["7.1"].id);
          const mark = page.locator('[data-testid="assign-recommend-ai-switched"]');
          await mark.waitFor({ timeout: 30 * T });
          const markLabel = (await mark.getAttribute("aria-label")) ?? "";
          check("the AI rank chip marks that another model ranked", markLabel.includes(failModel), markLabel);
          await mark.hover();
          await takeShot("assign-ai-rank-switched.png");
          await clickAsis(page, groups["7.2"].id);
          await wait(page, `assign-target-${id}-summary`);
          await page.keyboard.press("Shift+C");
          await page.locator('[data-testid="assign-edit-ai"][data-state="done"]').waitFor({ timeout: 20 * T });
          const state = await json(await callApi(page, "GET", `/bundles/${bundleId}/mappings/${id}/change-summary`));
          check(
            "another model wrote it and the suggestion names the one that failed",
            state.state === "done" && state.suggestion?.model !== failing.selector && state.suggestion?.switched_from === failing.selector,
            JSON.stringify({ state: state.state, model: state.suggestion?.model, from: state.suggestion?.switched_from }),
          );
          check("no retry window came up", (await page.locator('[data-testid="ai-retry"]').count()) === 0);
          const note = await getText(page, "assign-edit-ai-switched");
          check("the window says which model did not answer", note.includes(failModel), note);
          await takeShot("assign-ai-switched.png");

          // 켜진 모델이 모두 답하지 않을 때만 창 - 답하는 모델을 꺼 두고 다시 쓰게 한다
          for (const model of working) await switchModel(model.selector, false);
          await page.locator('[data-testid="assign-edit-ai-again"]').click();
          await page.locator('[data-testid="ai-retry"]').waitFor({ timeout: 20 * T });
          const body = await getText(page, "ai-retry-body");
          check("the window names the model that was tried", body.includes(failModel), body);
          check("the window no longer asks for another model", (await page.locator('[data-testid="ai-retry-model"]').count()) === 0);
          await takeShot("assign-ai-retry.png");
          for (const model of working) await switchModel(model.selector, true); // 다시 켠 뒤 Retry - 같은 차례로 다시 묻고 이번에는 다음 모델이 답한다
          await page.locator('[data-testid="ai-retry-confirm"]').click();
          await page.locator('[data-testid="ai-retry"]').waitFor({ state: "detached" });
          let again = null;
          for (let tries = 0; tries < 60 && !(again?.state === "done" && again.suggestion?.created_at !== state.suggestion?.created_at); tries += 1) {
            await page.waitForTimeout(500);
            again = await json(await callApi(page, "GET", `/bundles/${bundleId}/mappings/${id}/change-summary`));
          }
          check("Retry asks in the same order again and the next model answers", again?.state === "done" && again.suggestion?.switched_from === failing.selector, JSON.stringify({ state: again?.state, model: again?.suggestion?.model }));
          // 다시 하기 창은 카드 창 위에 뜬다 - 그 창을 누른 것이 바깥 누르기로 쳐져 카드 창이 닫히면 새 글을 볼 곳이 없었다(재점검 2026-12-15)
          const shown = await page.locator('[data-testid="assign-edit-ai"][data-state="done"]').waitFor({ timeout: 4 * T }).then(() => "done", async () => ((await page.locator('[data-testid="assign-edit-ai"]').count()) === 0 ? "closed" : "not done"));
          check("the card window stays open and shows the new text", shown === "done", shown);
        },
        { asisFiles: RECOMMEND_FILES },
      );
    } finally {
      for (const model of listed) await switchModel(model.selector, true);
    }
  });

  // 실은 To-be 행의 AI 제안(새로 더함 설계 §11) - As-is 없이도 같은 글쇠로 청하고, 넣으면 저절로 들어간 To-be 글을 갈아 끼운다
  await runStep("assign:ai an added row asks the AI too", {}, async ({ page, takeShot }) => {
    await withAssignBundle(
      page,
      async ({ bundleId, order, nodes }) => {
        const tobeId = nodes["ch1/1.2"];
        // 싣기는 한 저장에 홀로 선다
        for (const op of [{ op: "set", sources: order.map((id) => ({ kind: "paragraph", id })), targets: [{ kind: "deleted" }] }, { op: "mark", mark: "added", paragraph_ids: [tobeId] }]) {
          const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, { data: { revision: (await readMappings(page, bundleId)).revision, ops: [op] } });
          check(`the ${op.op} is saved`, saved.status() === 200, String(saved.status()));
        }
        const readCard = async () => (await json(await callApi(page, "GET", `/bundles/${bundleId}/to-be-only`))).added[0].card;
        const { id } = await readCard();
        const state = await json(await callApi(page, "GET", `/bundles/${bundleId}/mappings/${id}/change-summary`));
        if (state.state === "off") {
          console.log("SKIP assign:ai an added row - AI is off (AI_ENABLED with the fake AI turns it on)");
          return;
        }
        check("an added row can be asked", state.state === "none", state.state);
        await openAssign(page, bundleId);
        await page.keyboard.press("n");
        await wait(page, "assign-new-list");
        await page.locator('[data-testid="assign-new-view-decided"]').click();
        await wait(page, `assign-target-${id}-summary`);
        await page.keyboard.press("Shift+C");
        await page.locator('[data-testid="assign-edit-ai-item-3"]').waitFor({ timeout: 4 * T });
        await takeShot("assign-ai-added.png");
        await page.locator('[data-testid="assign-edit-ai-item-3"]').click();
        await page.locator('[data-testid="assign-edit-save"]').click();
        await wait(page, `assign-target-${id}-summary-ai`);
        const card = await readCard();
        check("the AI text takes the place of the To-be text", card.change_summary.source === "ai" && card.change_summary.style === "standard", JSON.stringify(card.change_summary));
      },
      { asisFiles: RECOMMEND_FILES },
    );
  });

  // 관리자가 준 모델 이름(사용자 결정 2026-12-14) - 추천 머리 칩이 그 이름을 보이고, 요청 · 기억은 실제 선택자 그대로. 가짜 AI가 켜진 개발 스택에서만, 준 이름은 끝에 지운다
  await runStep("assign:ai the model chip shows the admin's display name", {}, async ({ page }) => {
    const probe = await (await callApi(page, "POST", `/bundles/${enBundleId}/recommendations`, { data: { paragraph_ids: [], tobe_doc_ids: [] } })).json();
    const models = await json(await callApi(page, "GET", "/ai/models"));
    const selector = models.features?.section_rank ?? "";
    if (probe.ai?.state === "off" || selector === "") {
      console.log("SKIP assign:ai model chip name - the AI section rank is off (AI_ENABLED + AI_SECTION_RANK_ENABLED with the fake AI turn it on)");
      return;
    }
    const path = `/admin/ai/models/${encodeURIComponent(selector)}`;
    const named = await callApi(page, "PUT", path, { devUser: "dev.admin", data: { display_name: "Smoke chip" } });
    check("the admin names the model", named.status() === 200, String(named.status()));
    try {
      await withAssignBundle(
        page,
        async ({ bundleId, groups }) => {
          await openAssign(page, bundleId);
          await clickAsis(page, groups["7.1"].id);
          await wait(page, "assign-recommend-ai-model");
          const chip = await getText(page, "assign-recommend-ai-model");
          check("the chip shows the display name, without the server", chip.includes("Smoke chip") && !chip.includes(" / "), chip);
        },
        { asisFiles: RECOMMEND_FILES },
      );
    } finally {
      await callApi(page, "PUT", path, { devUser: "dev.admin", data: { display_name: null } });
    }
  });

  // 관리 > Pick lists(사용자 결정 2026-12-10) - 갈래 둘, 넣기 · 고치기 · 끄기
  await runStep("assign: an admin manages the Pick lists", { devUser: "dev.admin" }, async ({ page, takeShot }) => {
    const text = `SYNTHETIC list text ${Date.now()}`;
    await page.goto(`${BASE}/admin?tab=justifications`);
    await wait(page, "picklists-panel"); // 옛 주소도 이 화면을 연다
    await page.locator('[data-testid="picklists-tab-justification"]').click();
    await page.locator('[data-testid="picklists-add"]').click();
    await page.locator('[data-testid="picklists-form-text"]').fill(text);
    await page.locator('[data-testid="picklists-form-save"]').click();
    const row = page.locator('[data-testid^="picklists-row-"]').filter({ hasText: text }).first();
    await row.waitFor({ timeout: T });
    const read = async () => (await json(await callApi(page, "GET", "/pick-lists"))).justification.map((item) => item.text);
    check("the added text is offered to everyone", (await read()).includes(text));
    await takeShot("admin-pick-lists.png");
    await row.locator('[data-testid$="-active"]').click();
    await row.locator('[data-testid$="-active"]:not(:checked)').waitFor({ timeout: T });
    check("switched off, it is no longer offered", !(await read()).includes(text));
    await page.locator('[data-testid="picklists-tab-change_summary"]').click();
    check("the other field does not list it", (await page.locator('[data-testid^="picklists-row-"]').filter({ hasText: text }).count()) === 0);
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
        data: { revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: groups["7.5"].id }], targets: [{ kind: "deleted" }] }] },
      });
      check("the other save went in", other.status() === 200, String(other.status()));

      await clickAsis(page, groups["7.1"].id);
      await clickTobe(page, nodes["ch1/1.1"]);
      await page.keyboard.press("Enter");
      await waitChip(page, groups["7.1"].id, "node");
      await waitChip(page, groups["7.5"].id, "deleted");
      check("the screen says it reloaded", (await getText(page, "toast-info")).includes("Someone else changed this bundle. Reloaded."), await getText(page, "toast-info"));
      const saved = await readMappings(page, bundleId);
      check("both saves are on the server", saved.rows.length === 2 && saved.revision === revision + 2, `${saved.rows.length} rows, revision ${saved.revision - revision}`);
    });
  });

  // 번호 튐을 바로 찾아가기(P6, 사용자 요청 2026-12-05) - 읽기만 한다. 칩 = 번호 튐 문단만 + 조상, J/K는 번호 튐 사이, ⚠는 툴팁만(띠 알림은 v3 스텝 5에서 걷었다)
  await runStep("assign: the Number jumps chip shows only the jump groups, J walks them, and the ⚠ is a tooltip only", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const jumps = [groups["1.4"].id, groups["2.5"].id];
      check("the server flags exactly those two paragraphs as order breaks and draws a ⚠ on each", groups["1.4"].order_break === true && groups["2.5"].order_break === true && Object.values(groups).filter((paragraph) => paragraph.order_break).length === 2 && (await page.locator('[data-testid^="assign-para-"][data-testid$="-break"]').count()) === 2);
      // 번호 튐 거름은 ▾ 목록 안에 있고(Q3), 번호 튐이 있으면 ▾에 ⚠가 붙는다
      const more = page.locator('[data-testid="assign-filter-more"]');
      check("the ▾ of the filters carries a ⚠ while there are number jumps", (await more.locator(".asg-fmore-warn").count()) === 1);
      await more.click();
      const chip = page.locator('[data-testid="assign-filter-breaks"]');
      await chip.waitFor({ state: "visible", timeout: T }); // 목록은 자리를 잰 다음 프레임에 보인다 - 그 전의 innerText는 빈 글이다
      const chipCount = (await chip.locator("b").innerText()).trim();
      check("the Number jumps chip counts the two order breaks", chipCount === "2", chipCount);
      const tip = await page.locator(`[data-testid="assign-para-${groups["1.4"].id}-break"]`).getAttribute("data-tip");
      check("the ⚠ is a tooltip that tells the number does not follow the one before", (tip ?? "").includes("The number does not follow the one before"), tip);
      // 서버가 견준 앞 번호 → 이 번호(order_break_from - 옛 "15.0 → 1"과 같은 꼴)
      check("the ⚠ tells the jump the server found (earlier number → this number)", (tip ?? "").includes("2.2 → 1.4") && groups["1.4"].order_break_from === "2.2", tip);

      /** 거름 보기의 줄 - 맞는 줄(match) id와, 맞지 않는데 그려진 줄의 톤 */
      const readView = () =>
        page.locator(".asg-para[data-side='asis']").evaluateAll((rows) => ({
          match: rows.filter((row) => row.dataset.tone === "match").map((row) => Number(row.dataset.testid.replace("assign-para-", ""))),
          others: rows.filter((row) => row.dataset.tone !== "match").map((row) => row.dataset.tone ?? "none"),
        }));
      const isJumpView = (view) => view.match.join(",") === jumps.join(",") && view.others.every((tone) => tone === "ancestor" || tone === "kept");
      await chip.click();
      const view = await readUntil(readView, isJumpView);
      check("the chip shows only the jump groups and their ancestors", (await more.getAttribute("aria-pressed")) === "true" && (await more.getAttribute("data-filter")) === "breaks" && isJumpView(view), JSON.stringify(view));
      check("the other groups fold into ⋯ n hidden rows", (await page.locator('[data-testid^="assign-asis-gap-"]').count()) >= 1);

      await page.locator('[data-testid="assign-asis-list"]').focus();
      await page.keyboard.press("j");
      const first = await readUntil(() => cursorId(page), (id) => id === jumps[0]);
      await page.keyboard.press("j");
      const second = await readUntil(() => cursorId(page), (id) => id === jumps[1]);
      check("J goes from one jump group to the next", first === jumps[0] && second === jumps[1], `${first} → ${second}`);

      await pickFilter(page, "all");
      await page.locator(`[data-testid="assign-para-${groups["1.4"].id}-break"]`).click();
      check("a ⚠ opens no dialog", (await page.locator('[role="dialog"]').count()) === 0);
    }, { asisFiles: JUMP_FILES });
  });

  // 공용 문단 도구(한 문단 모델) - 두 기둥의 줄 메뉴는 같은 문단 항목을 같은 차례로 낸다
  await runStep("assign: both columns' line menus have the same paragraph items", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, asis, tobe }) => {
      await openAssign(page, bundleId);
      const readItems = async (paragraph) => {
        await clickPara(page, paragraph.id);
        const line = bodyLinesOf(paragraph)[0];
        const row = page.locator(`[data-testid="assign-line-${line.id}"]`);
        await row.waitFor({ timeout: T });
        await row.hover();
        await page.locator(`[data-testid="assign-line-${line.id}-menu"]`).click();
        const menu = page.locator(`[data-testid="assign-menu-line-${line.id}"]`);
        await menu.waitFor({ timeout: T });
        const items = await menu.locator('[data-testid*="-para-"]').evaluateAll((nodes) => nodes.map((node) => node.dataset.testid.split("-para-").at(-1)));
        await page.keyboard.press("Escape");
        await menu.waitFor({ state: "detached", timeout: T });
        return items;
      };
      const asisParagraph = asis.flatMap((document) => document.paragraphs).find((paragraph) => !paragraph.hidden && contentLinesOf(paragraph).length >= 1);
      const tobeParagraph = tobe.flatMap((document) => document.paragraphs).find((paragraph) => !paragraph.hidden && contentLinesOf(paragraph).length >= 1);
      const clickPara = (target, id) => (asis.some((document) => document.paragraphs.some((paragraph) => paragraph.id === id)) ? clickAsis(target, id) : clickTobe(target, id));
      const asisItems = await readItems(asisParagraph);
      const tobeItems = await readItems(tobeParagraph);
      check("an As-is line menu lists the paragraph items", asisItems.includes("new_paragraph") && asisItems.includes("attach_up") && asisItems.includes("split_line"), JSON.stringify(asisItems));
      check("the To-be line menu lists the same paragraph items in the same order", JSON.stringify(asisItems) === JSON.stringify(tobeItems), JSON.stringify({ asisItems, tobeItems }));
    });
  });

  // 설명서에 묻기를 문단 메뉴 · 막힘 알림에서(사용자 결정 2026-12-16 S2) - 그 문단의 상황으로, 문단을 덮지 않게, 고름을 바꾸면 풀린다
  await runStep("assign: Ask about this paragraph opens the manual chat with that paragraph, and a notice's Ask sends the notice", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, tobe, order }) => {
      await openAssign(page, bundleId);
      const summary = page.locator('[data-testid="manual-chat-situation-summary"]');
      // To-be 줄에서 묻는다 - As-is 고름은 그대로다
      const target = tobe.flatMap((document) => document.paragraphs).find((paragraph) => !paragraph.hidden && paragraph.label !== "");
      const row = page.locator(`[data-testid="assign-para-${target.id}"]`);
      await row.hover();
      await page.locator(`[data-testid="assign-para-${target.id}-menu"]`).click();
      await page.locator('[role="menuitem"][data-testid$="-ask"]').click();
      await summary.waitFor({ timeout: T });
      check("the chat opens with that To-be paragraph", (await summary.textContent()).includes(`To-be ${target.label}`), await summary.textContent());
      check("its input has the focus", await page.locator('[data-testid="manual-chat-input"]').evaluate((node) => node === document.activeElement));
      const [chat, asked] = [await page.locator('[data-testid="manual-chat"]').boundingBox(), await row.boundingBox()];
      check("the window does not cover the row", chat.x >= asked.x + asked.width || chat.x + chat.width <= asked.x || chat.y >= asked.y + asked.height || chat.y + chat.height <= asked.y, JSON.stringify({ chat, asked }));
      await takeShot("assign-ask-paragraph.png");
      // As-is Tree는 창에 덮였을 수 있어 To-be 줄을 고른다 - 물은 문단을 고르는 것도 고름이 바뀐 것이다
      await clickTobe(page, target.id);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector('[data-testid="manual-chat-situation-summary"]')?.textContent.includes("nothing picked"), null, { timeout: T });
      check("picking something else lets that paragraph go for good, even with nothing picked again", !(await summary.textContent()).includes("To-be"), await summary.textContent());
      await page.keyboard.press("Control+/");
      await page.locator('[data-testid="manual-chat"]').waitFor({ state: "detached", timeout: T });
      await clickAsis(page, order[1]);

      // 번호 문단의 F2는 이름을 못 넣는다는 알림 - 그 글이 질문 제안과 상황에 든다
      await page.keyboard.press("F2");
      await page.locator('[data-testid="toast-info"] .toast-action').click();
      await page.locator('[data-testid="manual-chat-question-0"]').filter({ hasText: "Why did this notice come up?" }).waitFor({ timeout: T });
      const sent = page.waitForRequest((request) => request.url().endsWith("/api/manual/ask"));
      await page.locator('[data-testid="manual-chat-question-0"]').click();
      const body = (await sent).postDataJSON();
      check("the notice goes with the question", body.situation?.codes[0] === "notice" && body.situation.lines.some((line) => line.label === "Notice"), JSON.stringify(body.situation ?? null));
      await page.locator('[data-testid="manual-chat-link-assign-notices"]').waitFor({ timeout: T });
    });
  });

  // 새 문단 - 둘째 본문 줄에서 열면 문단이 하나 늘고 그 줄이 대표 줄이다
  await runStep("assign: New paragraph here makes one more row and that line is its head", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const group = groups["7.1"];
      const body = bodyLinesOf(group);
      check("the paragraph has two body lines", body.length >= 2, String(body.length));
      const countParagraphs = async () => (await readSide(page, bundleId, "asis")).reduce((sum, document) => sum + document.paragraphs.length, 0);
      const before = await countParagraphs();
      await clickAsis(page, group.id);
      const line = page.locator(`[data-testid="assign-line-${body[1].id}"]`);
      await line.waitFor({ timeout: T });
      await line.hover();
      await page.locator(`[data-testid="assign-line-${body[1].id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-line-${body[1].id}-para-new_paragraph"]`).click();
      const after = await readUntil(countParagraphs, (n) => n === before + 1);
      check("the As-is side has one more paragraph", after === before + 1, `${before} -> ${after}`);
      const made = (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.head_line_id === body[1].id);
      check("the line is the head of the new paragraph", made !== undefined && made.id !== group.id, JSON.stringify(made?.id));
      const madeRow = page.locator(`[data-testid="assign-para-${made.id}"][data-side="asis"]`);
      await madeRow.waitFor({ timeout: T });
      const madeText = await madeRow.locator(".tree-tx").innerText();
      // 새 문단의 행 글은 대표 줄(고른 줄)의 글이고, 그 줄은 원래 문단의 줄 목록에서 빠졌다
      check("the new paragraph is drawn as a row of its own, titled by that line", madeText.trim() !== "" && body[1].text.includes(madeText.trim().slice(0, 12)) && (await page.locator(`[data-testid="assign-para-${group.id}-lines"] [data-testid="assign-line-${body[1].id}"]`).count()) === 0, madeText);
    });
  });

  // 고른 줄마다 새 문단(사용자 결정 2026-12-29) - 두 쪽 같게, 올리면 나뉠 자리가 보이고 되돌리기 한 번에 돌아온다
  await runStep("assign: Each line as a new paragraph opens one per picked line on both sides, and one undo takes all back", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, asis, tobe }) => {
      await openAssign(page, bundleId);
      for (const [side, documents, click] of [["asis", asis, clickAsis], ["tobe", tobe, clickTobe]]) {
        const group = documents.flatMap((document) => document.paragraphs).find((paragraph) => !paragraph.hidden && bodyLinesOf(paragraph).filter((line) => line.can_start && !line.hidden && line.is_content).length >= 2);
        check(`${side}: a paragraph has two lines that can start one`, group !== undefined);
        const [first, second] = bodyLinesOf(group).filter((line) => line.can_start && !line.hidden && line.is_content);
        const readShape = async () => JSON.stringify((await readSide(page, bundleId, side)).flatMap((document) => document.paragraphs).map((paragraph) => [paragraph.id, paragraph.head_line_id]));
        const before = await readShape();
        await click(page, group.id);
        const row = (line) => page.locator(`[data-testid="assign-line-${line.id}"]`);
        await row(first).waitFor({ timeout: T });
        await row(first).click();
        if ((await row(first).getAttribute("aria-selected")) !== "true") await row(first).click();
        await row(second).click({ modifiers: ["ControlOrMeta"] });
        await row(second).hover();
        await page.locator(`[data-testid="assign-line-${second.id}-menu"]`).click();
        const item = page.locator(`[data-testid="assign-menu-line-${second.id}-para-new_each"]`);
        check(`${side}: the item counts the picked lines`, (await item.textContent()).includes("(2)"), await item.textContent());
        await item.hover();
        check(`${side}: pointing at it marks where the paragraphs start`, (await row(first).getAttribute("data-cut")) === "New 1" && (await row(second).getAttribute("data-cut")) === "New 2");
        await takeShot(`assign-new-each-${side}.png`);
        await item.click();
        const heads = async () => (await readSide(page, bundleId, side)).flatMap((document) => document.paragraphs).map((paragraph) => paragraph.head_line_id);
        const made = await readUntil(heads, (ids) => ids.includes(first.id) && ids.includes(second.id));
        check(`${side}: both lines head a paragraph of their own`, made.includes(first.id) && made.includes(second.id));
        check(`${side}: the marks are gone`, (await page.locator("[data-cut]").count()) === 0);
        await page.locator(`[data-testid="assign-para-${group.id}"]`).waitFor({ timeout: T });
        await page.keyboard.press("Control+z");
        check(`${side}: one undo takes all back`, (await readUntil(readShape, (shape) => shape === before)) === before);
      }
    });
  });

  // 번호 없는 문단 이름(줄 단위 매핑 설계 L-name) - 새로 연 문단의 번호 자리 · 를 눌러 이름 → ✎ 이름, Export As-is Step No. "Sample prep (7.1)", F2는 같은 입력을 연다
  await runStep("assign: a numberless paragraph takes a name at its number spot (· then ✎), Export reads it, F2 opens the same input", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const group = groups["7.1"];
      const body = bodyLinesOf(group);
      await clickAsis(page, group.id);
      const line = page.locator(`[data-testid="assign-line-${body[1].id}"]`);
      await line.waitFor({ timeout: T });
      await line.hover();
      await page.locator(`[data-testid="assign-line-${body[1].id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-line-${body[1].id}-para-new_paragraph"]`).click();
      const findMade = async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.head_line_id === body[1].id && paragraph.id !== group.id);
      const made = await readUntil(findMade, (value) => value !== undefined);
      check("the new paragraph has no number and can take a name", made?.label === "" && made?.can_name === true, JSON.stringify(made));
      const spot = page.locator(`[data-testid="assign-para-${made.id}-name"]`);
      await spot.waitFor({ timeout: T });
      check("its number spot shows ·", (await spot.innerText()).trim() === "·");

      await spot.click();
      const input = page.locator(`[data-testid="assign-para-${made.id}-name-input"]`);
      await input.waitFor({ timeout: T });
      await input.fill("Sample prep");
      await input.press("Enter");
      const named = await readUntil(findMade, (value) => value?.name === "Sample prep");
      check("Enter saves the name", named?.name === "Sample prep", JSON.stringify(named?.name));
      await readUntil(async () => (await spot.innerText()).trim(), (text) => text === "Sample prep");
      check("the number spot shows ✎ and the name", (await spot.innerText()).trim() === "Sample prep" && (await spot.locator("svg").count()) === 1);
      const preview = await json(await callApi(page, "GET", `/bundles/${bundleId}/export/preview`));
      const cells = preview.sheets.find((sheet) => sheet.name === "Restructuring").rows.map((row) => row.cells[2]);
      check("Export As-is Step No. reads Name (number above)", cells.includes("Sample prep (7.1)"), JSON.stringify(cells));
      await takeShot("assign-name-numberless.png");

      await clickAsis(page, made.id);
      await page.keyboard.press("F2");
      await input.waitFor({ timeout: T });
      check("F2 opens the name input with the name in it", (await input.inputValue()) === "Sample prep");
      await input.press("Escape");
      await input.waitFor({ state: "detached", timeout: T });
      check("Esc closes it and keeps the name", (await findMade())?.name === "Sample prep");
    });
  });

  // 오브젝트 시작 줄 고르기(줄 단위 매핑 설계 L-objline) - 표 밖 그림 줄은 흐리지 않고 두 번 눌러 고르며, Shift+N이 오브젝트 이름 창을 연다
  await runStep("assign: an As-is figure line is pickable (not dimmed, no chip) and Shift+N on it opens the object name dialog", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      await openAssign(page, bundleId);
      const lines = (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs.filter((item) => !item.hidden).map((paragraph) => ({ paragraph, line: paragraph.lines.find((item) => item.kind === "figure" && !item.hidden && item.object?.can_pick === true) })));
      const figure = lines.find((item) => item.line !== undefined);
      check("the server marks an As-is figure line pickable", figure !== undefined);
      await clickAsis(page, figure.paragraph.id);
      const row = page.locator(`[data-testid="assign-line-${figure.line.id}"]`);
      await row.waitFor({ timeout: T });
      check("the figure line is not dimmed", (await row.getAttribute("data-dim")) === null);
      await row.click();
      await row.click();
      await readUntil(() => row.getAttribute("aria-selected"), (value) => value === "true");
      check("two clicks pick the figure line", (await row.getAttribute("aria-selected")) === "true");
      check("a picked figure line shows no send chip", (await row.locator('[data-testid^="assign-line-"][data-testid$="-chip"]').count()) === 0);
      await page.keyboard.press("Shift+N");
      const dialog = page.locator('[data-testid="assign-object-dialog"]');
      await dialog.waitFor({ timeout: T });
      check("Shift+N on the picked figure line opens the object name dialog", await dialog.isVisible());
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached", timeout: T });
      await takeShot("assign-pick-figure.png");
      await page.keyboard.press("Shift+N");
      await dialog.waitFor({ timeout: T });
      await takeShot("assign-pick-figure-dialog.png");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached", timeout: T });
    });
  });

  // 표 · 그림 오브젝트(설계 2026-12-10) - As-is 그림 줄 ⋯, To-be 표 상자 머리 ⋯에서 New paragraph here → 이름 창(미리 채운 이름) → Create →
  // 원래 문단 아래 오브젝트 행, Export 미리보기에 "Figure 1 (7.3)" 행, Ctrl+Z 한 번이 되돌린다
  await runStep("assign: a figure (line menu) and a table (box head menu) become named object rows on both sides, Export reads them, Ctrl+Z undoes", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      await openAssign(page, bundleId);
      const countSide = async (side) => (await readSide(page, bundleId, side)).reduce((sum, document) => sum + document.paragraphs.length, 0);
      const findStart = async (side, kind) => {
        for (const document of await readSide(page, bundleId, side)) {
          for (const paragraph of document.paragraphs.filter((item) => !item.hidden)) {
            const line = paragraph.lines.find((item) => item.kind === kind && item.object?.can_make === true && (kind === "table" || !item.hidden));
            if (line !== undefined) return { paragraph, line };
          }
        }
        return null;
      };
      const create = async (side, expectName) => {
        const dialog = page.locator('[data-testid="assign-object-dialog"]');
        await dialog.waitFor({ timeout: T });
        const name = await page.locator('[data-testid="assign-object-name"]').inputValue();
        check(`the ${side} name dialog is prefilled from the caption or left for a person`, expectName === null || name === expectName, JSON.stringify(name));
        if (name.trim() === "") await page.locator('[data-testid="assign-object-name"]').fill("Table 9");
        const typed = await page.locator('[data-testid="assign-object-name"]').inputValue();
        await page.locator('[data-testid="assign-object-create"]').click();
        await dialog.waitFor({ state: "detached", timeout: T });
        return typed.trim();
      };

      // As-is - 표 밖 그림 줄의 ⋯ → New paragraph here(고른 뒤 Shift+N도 같은 창 - 위 단계)
      const figure = await findStart("asis", "figure");
      check("an As-is figure outside tables can become an object", figure !== null);
      const asisBefore = await countSide("asis");
      await clickAsis(page, figure.paragraph.id);
      const figureRow = page.locator(`[data-testid="assign-line-${figure.line.id}"]`);
      await figureRow.waitFor({ timeout: T });
      await figureRow.hover();
      await page.locator(`[data-testid="assign-line-${figure.line.id}-menu"]`).click();
      const makeItem = page.locator(`[data-testid="assign-menu-line-${figure.line.id}-para-make_object"]`);
      check("the figure line's New paragraph here makes an object", await makeItem.isEnabled());
      await makeItem.click();
      const figureName = await create("asis", null);
      check("the As-is name is prefilled from the figure caption", /^(Figure|그림) 1$/.test(figureName), JSON.stringify(figureName));
      const asisAfter = await readUntil(() => countSide("asis"), (n) => n === asisBefore + 1);
      check("the As-is side has one more paragraph - the object", asisAfter === asisBefore + 1, `${asisBefore} -> ${asisAfter}`);
      const asisObject = (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.name === figureName);
      check("the object is a figure paragraph with its name", asisObject?.label_kind === "figure", JSON.stringify(asisObject?.label_kind));
      const objectMark = page.locator(`[data-testid="assign-para-${asisObject.id}-object"]`);
      await objectMark.waitFor({ timeout: T });
      check("the object row shows its name with the figure icon", (await objectMark.innerText()).trim() === figureName && (await objectMark.getAttribute("data-kind")) === "figure");
      const preview = await json(await callApi(page, "GET", `/bundles/${bundleId}/export/preview`));
      const rows = preview.sheets.find((sheet) => sheet.name === "Restructuring").rows;
      const objectRow = rows.find((row) => row.cells[2] === `${figureName} (${figure.paragraph.label})`);
      check("Export has the object row as Name (host number), unassigned", objectRow !== undefined && objectRow.cells[4] === "", JSON.stringify(rows.map((row) => row.cells[2])));
      await takeShot("assign-object-asis.png");

      // To-be - 표 상자 머리 ⋯(표 자리 줄 메뉴)의 New paragraph here
      const table = await findStart("tobe", "table");
      check("a To-be table can become an object", table !== null);
      const tobeBefore = await countSide("tobe");
      await clickTobe(page, table.paragraph.id);
      const boxMenu = page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}-menu"]`);
      await boxMenu.waitFor({ timeout: T });
      // 머리 글 누르기 = 그 표의 줄 고르기(접지 않는다), 접기 · 펴기는 쉐브론만(사용자 요청 2026-12-10)
      const tableBox = page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}"]`);
      await page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}-head"]`).click();
      await tableBox.and(page.locator("[data-picked]")).waitFor({ timeout: T });
      check("clicking the table box head picks the table's lines and does not fold it", (await tableBox.getAttribute("data-folded")) === null && (await page.locator('[data-testid="assign-tobe"] .asg-line[data-selected]').count()) > 0);
      const chevron = page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}-toggle"]`);
      await chevron.click();
      await tableBox.and(page.locator("[data-folded]")).waitFor({ timeout: T });
      await chevron.click();
      check("the chevron folds and unfolds the table box", (await readUntil(() => tableBox.getAttribute("data-folded"), (value) => value === null)) === null);
      // 상자 머리의 오른쪽 클릭도 ⋯과 같은 표 메뉴다(사용자 보고 2026-12-10)
      await page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}-toggle"]`).click({ button: "right" });
      const tableMake = page.locator(`[data-testid="assign-menu-line-${table.line.id}-para-make_object"]`);
      await tableMake.waitFor({ timeout: T });
      check("right-clicking the table box head opens the table menu", await tableMake.isEnabled());
      await tableMake.click();
      const tableName = await create("tobe", null);
      const tobeAfter = await readUntil(() => countSide("tobe"), (n) => n === tobeBefore + 1);
      check("the To-be side has one more paragraph - the table object", tobeAfter === tobeBefore + 1, `${tobeBefore} -> ${tobeAfter}`);
      const tobeObject = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.name === tableName);
      check("the To-be object is a table paragraph", tobeObject?.label_kind === "table", JSON.stringify(tobeObject?.label_kind));
      await page.locator(`[data-testid="assign-para-${tobeObject.id}-object"]`).waitFor({ timeout: T });
      // 오브젝트 행 글은 캡션(없으면 이름)이라 표 첫 행은 펼친 줄에 남는다 - 첫 행이 대표 줄로 빠져 사라졌다(사용자 보고 2026-12-10)
      const rowsOf = tobeObject.lines.filter((line) => !line.hidden && line.kind !== "caption");
      check("the table object keeps its first row as a line (the row head is a caption or none)", rowsOf.length > 0 && rowsOf.every((line) => !line.is_head), JSON.stringify(rowsOf.map((line) => [line.text, line.is_head])));
      const objectToggle = page.locator(`[data-testid="assign-para-${tobeObject.id}-toggle"]`);
      if ((await objectToggle.getAttribute("aria-expanded")) !== "true") await objectToggle.click();
      await page.locator(`[data-testid="assign-line-${rowsOf[0].id}"]`).waitFor({ timeout: T });
      // 오브젝트 안 표는 머리 없이 칸만 - 행이 이미 이름을 그린다(제목이 겹쳐 보였다, 사용자 요청 2026-12-10)
      const objectBox = page.locator(`[data-testid^="assign-table-box-${tobeObject.id}-"][data-bare]`);
      check("the table inside the object has no head of its own", (await objectBox.count()) === 1 && (await page.locator(`[data-testid^="assign-table-box-${tobeObject.id}-"][data-testid$="-head"]`).count()) === 0);

      // Ctrl+Z 두 번 - 표, 그다음 그림이 원래 문단으로 돌아간다
      await page.keyboard.press("Control+z");
      check("one Ctrl+Z takes the To-be object back", (await readUntil(() => countSide("tobe"), (n) => n === tobeBefore)) === tobeBefore);
      await page.keyboard.press("Control+z");
      check("a second Ctrl+Z takes the As-is object back", (await readUntil(() => countSide("asis"), (n) => n === asisBefore)) === asisBefore);
    });
  });

  // 뼈대 표(제품 명세 §2.3 "보이는 상자 = 빠지는 단위") - 단계를 행으로 쓴 큰 표는 상자 없이 줄로, 그 안의 내용 표만 상자로. 칸 안 그림은 표 밖 그림처럼
  // 그림째(칸 안 캡션과 함께) 오브젝트가 된다
  await runStep("assign: a figure inside a step table becomes a figure object with its in-cell caption, and only the tables inside keep a box", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      await openAssign(page, bundleId);
      const findParagraph = async (label) => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.label === label);
      const boxesOf = (paragraph) => page.locator(`[data-testid^="assign-table-box-${paragraph.id}-"][data-table-index]`).evaluateAll((boxes) => boxes.map((box) => Number(box.dataset.tableIndex)));

      // 7.2 - 띠 표 · 단계 표는 상자가 없고 Process | Flow(1) · 제목 카드(3)만 상자
      const section = await findParagraph("7.2");
      await clickAsis(page, section.id);
      await page.locator(`[data-testid="assign-para-${section.id}-lines"]`).waitFor({ timeout: T });
      check("7.2 boxes only its content tables, not the band or the step table", JSON.stringify(await boxesOf(section)) === "[1,3]", JSON.stringify(await boxesOf(section)));
      for (const index of await boxesOf(section)) {
        await page.locator(`[data-testid="assign-table-box-${section.id}-${index}-menu"]`).click();
        const slot = section.lines.find((line) => line.kind === "table" && line.table_index === index);
        const make = page.locator(`[data-testid="assign-menu-line-${slot.id}-para-make_object"]`);
        await make.waitFor({ timeout: T });
        check(`the head menu of box ${index} always offers New paragraph here`, await make.isEnabled());
        await page.keyboard.press("Escape");
        await make.waitFor({ state: "detached", timeout: T });
      }
      await takeShot("assign-step-table-section.png");

      // 7.2.1 - 그림 줄은 흐리지 않고, ⋯ → New paragraph here가 캡션과 함께 그림 오브젝트를 만든다
      const step = await findParagraph("7.2.1");
      const figure = step.lines.find((line) => line.kind === "figure");
      await clickAsis(page, step.id);
      const row = page.locator(`[data-testid="assign-line-${figure.id}"]`);
      await row.waitFor({ timeout: T });
      check("7.2.1 has no box", (await boxesOf(step)).length === 0);
      check("the figure inside the step table is not dimmed", (await row.getAttribute("data-dim")) === null);
      await row.hover();
      await page.locator(`[data-testid="assign-line-${figure.id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-line-${figure.id}-para-make_object"]`).click();
      const name = page.locator('[data-testid="assign-object-name"]');
      await name.waitFor({ timeout: T });
      check("the name dialog starts with Figure (the caption has no number)", (await name.inputValue()).trim() === "Figure", JSON.stringify(await name.inputValue()));
      await takeShot("assign-step-table-dialog.png");
      await page.locator('[data-testid="assign-object-create"]').click();
      const made = await readUntil(async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((paragraph) => paragraph.name === "Figure"), (paragraph) => paragraph !== undefined);
      check("the object holds the in-cell caption and the figure only", JSON.stringify(made?.lines.map((line) => [line.kind, line.text])) === JSON.stringify([["cell", "Figure. Synthetic spool"], ["figure", ""]]), JSON.stringify(made?.lines.map((line) => [line.kind, line.text])));
      const left = await findParagraph("7.2.1");
      check("7.2.1 keeps its text lines", left.lines.every((line) => line.kind === "cell") && left.lines.length === 2, JSON.stringify(left.lines.map((line) => line.text)));
      const objectRow = page.locator(`[data-testid="assign-para-${made.id}"]`);
      await page.locator(`[data-testid="assign-para-${made.id}-object"]`).waitFor({ timeout: T });
      check("the object row reads its caption", (await objectRow.innerText()).includes("Figure. Synthetic spool"), JSON.stringify(await objectRow.innerText()));
      await takeShot("assign-step-table-object.png");
      await page.keyboard.press("Control+z");
      check("one Ctrl+Z puts the figure back", (await readUntil(() => findParagraph("7.2.1"), (paragraph) => paragraph.lines.length === 4)).lines.length === 4);
    }, { asisFiles: STEP_TABLE_FILES });
  });

  // 표 · 그림 게이트(설계 2026-12-10 table-figure-gate) - As-is 표 상자 머리로 표 전체를 고르고 To-be 문단으로 Enter → 이름 창(미리 채운 이름) → Send →
  // 표가 오브젝트가 되고 그 오브젝트가 보내진다. Ctrl+Z 한 번이 오브젝트와 매핑을 함께 되돌린다
  await runStep("assign: sending a whole As-is table opens the gate, Send makes the object and maps it, one Ctrl+Z undoes both", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      await openAssign(page, bundleId);
      const countSide = async (side) => (await readSide(page, bundleId, side)).reduce((sum, document) => sum + document.paragraphs.length, 0);
      const table = (await readSide(page, bundleId, "asis"))
        .flatMap((document) => document.paragraphs.filter((item) => !item.hidden).map((paragraph) => ({ paragraph, line: paragraph.lines.find((item) => item.kind === "table" && item.object?.can_make === true) })))
        .find((item) => item.line !== undefined);
      check("an As-is table can become an object", table !== undefined);
      const target = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.paragraphs).find((item) => !item.hidden && item.label !== "" && item.label_kind !== "table");
      const before = await countSide("asis");
      const mappedBefore = (await readMappings(page, bundleId)).rows.length;
      await clickAsis(page, table.paragraph.id);
      const head = page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}-head"]`);
      await head.waitFor({ timeout: T });
      await head.click();
      await page.locator(`[data-testid="assign-table-box-${table.paragraph.id}-${table.line.table_index}"][data-picked]`).waitFor({ timeout: T });
      await clickTobe(page, target.id);
      await page.keyboard.press("Enter");
      const gate = page.locator('[data-testid="assign-gate"]');
      await gate.waitFor({ timeout: T });
      const name = await page.locator('[data-testid="assign-gate-name-asis"]').inputValue();
      check("the gate opens with the name prefilled (prefix, caption number)", /^(Table|표)( \d+)?$/.test(name), JSON.stringify(name));
      await takeShot("assign-gate.png");
      await page.locator('[data-testid="assign-gate-send"]').click();
      await gate.waitFor({ state: "detached", timeout: T });
      // 창이 닫히면 쓰기가 줄에 선 것뿐이다 - 화면이 오브젝트 행을 그린 뒤(쓰기 · 다시 읽기 끝) API를 읽는다
      await page.locator('[data-testid="assign-asis"] [data-testid^="assign-para-"][data-testid$="-object"]', { hasText: name }).first().waitFor({ timeout: T });
      const after = await readUntil(() => countSide("asis"), (n) => n === before + 1);
      check("Send makes the table an object paragraph", after === before + 1, `${before} -> ${after}`);
      const made = (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((item) => item.label_kind === "table" && item.name === name);
      check("the object carries the gate name", made !== undefined);
      const rows = await readUntil(async () => (await readMappings(page, bundleId)).rows, (list) => list.some((row) => row.source_kind === "paragraph" && row.source_id === made?.id));
      const sent = rows.filter((row) => row.source_kind === "paragraph" && row.source_id === made.id);
      check("the object itself is sent to the picked To-be paragraph", sent.length === 1 && sent[0].target_paragraph_id === target.id, JSON.stringify(sent));
      await page.locator(`[data-testid="assign-para-${made.id}-object"]`).waitFor({ timeout: T });
      await takeShot("assign-gate-sent.png");
      await page.keyboard.press("Control+z");
      check("one Ctrl+Z takes the object back", (await readUntil(() => countSide("asis"), (n) => n === before)) === before);
      check("and its mapping with it", (await readUntil(async () => (await readMappings(page, bundleId)).rows.length, (n) => n === mappedBefore)) === mappedBefore);
    });
  });

  // 게이트 고침(검토 G2 · G3 · G6) - As-is 그림 줄만 골라도 게이트가 열리고(보내는 출발인 내용 줄이 비어도), 창을 닫으면 덧붙일 사유가 칸에 돌아오며,
  // 이름 칸에서 Enter가 Send다. 보낸 매핑에는 그 사유가 실린다
  // 다시 들어온 뒤의 Ctrl+Z는 매핑 되돌리기부터 묻는다 - 서버가 게이트 안 저장이라 409로 알리면 화면이 게이트 되돌리기로 넘긴다(그 거절 하나)
  const gateSaveUndo = { method: "POST", path: /^\/api\/bundles\/\d+\/mappings\/undo$/, status: 409, count: 1 };
  await runStep("assign: an As-is figure alone opens the gate, closing it gives the note back, Enter in the name box sends", { expectedFailedRequests: [gateSaveUndo] }, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId }) => {
      await openAssign(page, bundleId);
      const figure = (await readSide(page, bundleId, "asis"))
        .flatMap((document) => document.paragraphs.filter((item) => !item.hidden).map((paragraph) => ({ paragraph, line: paragraph.lines.find((item) => item.kind === "figure" && item.object?.can_make === true) })))
        .find((item) => item.line !== undefined);
      check("an As-is figure can become an object", figure !== undefined);
      const target = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.paragraphs).find((item) => !item.hidden && item.label !== "" && item.label_kind !== "table");
      await clickAsis(page, figure.paragraph.id);
      const line = page.locator(`[data-testid="assign-line-${figure.line.id}"]`);
      if (!(await line.isVisible())) {
        await page.locator('[data-testid="assign-asis-list"]').focus();
        await page.keyboard.press("ArrowRight");
      }
      await line.click();
      await page.locator(`[data-testid="assign-line-${figure.line.id}"][data-armed]`).waitFor({ timeout: T });
      await line.click();
      await page.locator(`[data-testid="assign-line-${figure.line.id}"][aria-selected="true"]`).waitFor({ timeout: T });
      const note = `SYNTHETIC gate note ${Date.now()}`;
      await writeNextJustification(page, note);
      const shown = page.locator('[data-testid="assign-extra-next-text"]');
      check("the note waits for the next send", (await shown.innerText()).trim() === note);
      await clickTobe(page, target.id);
      const gate = page.locator('[data-testid="assign-gate"]');
      await page.locator('[data-testid="assign-do-assign"]').click();
      await gate.waitFor({ timeout: T });
      check("picking only the figure line opens the gate (the content sources are empty)", (await gate.count()) === 1);
      check("the note leaves the box while the gate asks", (await shown.count()) === 0);
      await page.locator('[data-testid="assign-gate-cancel"]').click();
      await gate.waitFor({ state: "detached", timeout: T });
      check("closing the gate gives the note back", (await shown.count()) === 1 && (await shown.innerText()).trim() === note);
      await page.locator('[data-testid="assign-do-assign"]').click();
      await gate.waitFor({ timeout: T });
      const name = page.locator('[data-testid="assign-gate-name-asis"]');
      await name.press("Enter");
      await gate.waitFor({ state: "detached", timeout: T });
      const made = await readUntil(
        async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((item) => item.label_kind === "figure"),
        (item) => item !== undefined,
      );
      check("Enter in the name box sends - the figure is an object", made !== undefined);
      const rows = await readUntil(async () => (await readMappings(page, bundleId)).rows, (list) => list.some((row) => row.source_kind === "paragraph" && row.source_id === made?.id));
      const sent = rows.filter((row) => row.source_kind === "paragraph" && row.source_id === made.id);
      check("the figure object is sent with the note", sent.length === 1 && sent[0].target_paragraph_id === target.id && sent[0].justification_extra === note, JSON.stringify(sent));

      // 검토 F5 - 다시 들어온 화면(차례 기억 없음)의 Ctrl+Z도 게이트를 통째로 되돌린다 - 매핑만 되돌려 오브젝트가 남지 않게
      await openAssign(page, bundleId);
      await clickAsis(page, figure.paragraph.id);
      await page.keyboard.press("Control+z");
      const objects = await readUntil(
        async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).filter((item) => item.label_kind === "figure").length,
        (n) => n === 0,
      );
      const left = (await readMappings(page, bundleId)).rows.filter((row) => row.source_id === made.id);
      check("after reopening, Ctrl+Z takes the figure object and its mapping back together", objects === 0 && left.length === 0, JSON.stringify({ objects, left }));
    });
  });

  // 위 문단에 붙이기가 문단을 지우면(매핑이 딸려 지워질 때) 먼저 묻는다 - 취소하면 그대로, 확인하면 지워지고 Ctrl+Z가 되살린다
  await runStep("assign: Attach to paragraph above that would delete a paragraph asks first, cancel keeps everything", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes }) => {
      const target = groups["7.2"];
      const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
        devUser: "qa.member",
        data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: target.id }], targets: [{ kind: "paragraph", id: nodes["ch1/1.2"] }] }] },
      });
      check("the paragraph is sent first so it has a mapping", saved.status() === 200, String(saved.status()));
      await openAssign(page, bundleId);
      const mapped = await readMappings(page, bundleId);
      const nMappings = mapped.rows.filter((row) => row.source_id === target.id).length;
      const row = page.locator(`[data-testid="assign-para-${target.id}"]`);
      const attach = async () => {
        await clickParagraphMenu(page, target.id);
        await page.locator(`[data-testid="assign-menu-paragraph-${target.id}-para-attach_up"]`).click();
        await wait(page, "assign-para-confirm");
      };
      await attach();
      check("the confirm says how many mappings will be removed", (await getText(page, "assign-para-confirm")).includes(`${nMappings} mappings will be removed`), await getText(page, "assign-para-confirm"));
      await page.locator('[data-testid="assign-para-confirm-cancel"]').click();
      await page.locator('[data-testid="assign-para-confirm"]').waitFor({ state: "detached", timeout: T });
      const kept = await readMappings(page, bundleId);
      check("cancel keeps the paragraph row and every mapping as they were", (await row.count()) === 1 && kept.revision === mapped.revision && JSON.stringify(kept.rows.map((item) => item.id)) === JSON.stringify(mapped.rows.map((item) => item.id)));

      await attach();
      await page.locator('[data-testid="assign-para-confirm-confirm"]').click();
      await row.waitFor({ state: "detached", timeout: T });
      const applied = await readMappings(page, bundleId);
      check("confirm removes the paragraph and its mapping", (await row.count()) === 0 && applied.rows.every((item) => item.source_id !== target.id), JSON.stringify(applied.rows.map((item) => item.source_id)));

      await page.locator('[data-testid="assign-asis-list"]').focus();
      await page.keyboard.press("Control+z");
      await row.waitFor({ timeout: T });
      const back = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.some((item) => item.source_id === target.id));
      check("Ctrl+Z brings the row and its mapping back", (await row.count()) === 1 && back.rows.some((item) => item.source_id === target.id && item.target_paragraph_id === nodes["ch1/1.2"]), JSON.stringify(back.rows));
    });
  });

  // 줄 숨기기 - 숨기면 나무에서 빠지고, H를 누르고 있는 동안 흐리게(data-hidden) 보인다
  await runStep("assign: Hide line, then H shows it dimmed", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups }) => {
      await openAssign(page, bundleId);
      const group = groups["7.1"];
      const body = bodyLinesOf(group);
      await clickAsis(page, group.id);
      const line = page.locator(`[data-testid="assign-line-${body[1].id}"]`);
      await line.waitFor({ timeout: T });
      await line.hover();
      await page.locator(`[data-testid="assign-line-${body[1].id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-line-${body[1].id}-para-hide"]`).click();
      check("a hidden line leaves the tree", (await readUntil(() => line.count(), (n) => n === 0)) === 0);
      await page.locator('[data-testid="assign-asis-list"]').focus();
      await page.keyboard.down("h");
      const shown = await readUntil(() => page.locator(`[data-testid="assign-line-${body[1].id}"][data-hidden]`).count(), (n) => n === 1);
      check("held H draws the hidden line dimmed (data-hidden)", shown === 1, String(shown));
      await page.keyboard.up("h");
      check("letting H go takes it out again", (await readUntil(() => line.count(), (n) => n === 0)) === 0);
      // 숨은 줄 보기를 켠 채 고른 문단을 다시 누르면 접히고 접힌 채 남는다 - 보기가 고른 문단을 다시 펴 접혔다 바로 펴지며 튀었다(사용자 보고 2026-12-10)
      await page.locator('[data-testid="assign-hidden"]').click();
      const groupLines = page.locator(`[data-testid="assign-para-${group.id}-lines"]`);
      await groupLines.waitFor({ timeout: T });
      await page.locator(`[data-testid="assign-para-${group.id}"] .tree-tx`).click();
      await groupLines.waitFor({ state: "detached", timeout: T });
      await page.waitForTimeout(600);
      check("with hidden lines shown, clicking the picked paragraph again folds it and it stays folded", (await groupLines.count()) === 0);
      await page.locator('[data-testid="assign-hidden"]').click();
    });
  });

  // Shift 범위 줄 손질(옛 "a Shift range of lines moves to a new group"을 문단 조작으로) - 줄 둘을 Shift로 골라 숨기기 한 번이 그 둘만 숨기고, 이어 셋째 줄에서
  // 새 문단, Ctrl+Z 두 번이 나무를 처음 모양으로 돌린다. 매핑 저장은 되돌리지도 만들지도 않는다(차례 기억 - 마지막 쓰기가 문단 조작이면 그 문서의 조작)
  await runStep("assign: a Shift range of lines is hidden in one edit, a new paragraph after it, and two Ctrl+Z restore the tree without touching mappings", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, asis }) => {
      const paragraph = asis.flatMap((document) => document.paragraphs).find((item) => !item.hidden && contentLinesOf(item).length >= 3 && contentLinesOf(item).every((line) => line.can_start));
      if (paragraph === undefined) throw new Error("the As-is demo has no paragraph with three content lines below its head");
      const body = contentLinesOf(paragraph);
      /** 문단 · 줄의 모양(id · 라벨 · 숨김 · 어느 문단) - 되돌리기 뒤 처음과 같아야 한다 */
      const readShape = async () => JSON.stringify((await readSide(page, bundleId, "asis")).map((document) => [document.paragraphs.map((item) => [item.id, item.label, item.hidden]), document.lines.map((line) => [line.id, line.paragraph_id, line.hidden])]));
      const start = await readShape();
      const startMappings = await readMappings(page, bundleId);
      await openAssign(page, bundleId);
      await clickAsis(page, paragraph.id);
      const lineOf = (line) => page.locator(`[data-testid="assign-line-${line.id}"]`);
      await lineOf(body[0]).click();
      await lineOf(body[0]).click(); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
      await lineOf(body[1]).click({ modifiers: ["Shift"] });
      check("Shift+click picks the two lines", (await page.locator('[data-testid="assign-asis"] .asg-line[data-selected]').count()) === 2);
      await lineOf(body[1]).click({ button: "right" });
      check("the menu opened on the picked range keeps the pick", (await page.locator('[data-testid="assign-asis"] .asg-line[data-selected]').count()) === 2);
      // 줄 메뉴는 길다(보내기 다섯 + 문단 항목) - 줄 한가운데에서 열어도 화면 안에 다 들어와야 아래 항목을 누를 수 있다. 자리를 잡아 보인 뒤에 잰다
      const lineMenu = page.locator(`[data-testid="assign-menu-line-${body[1].id}"]`);
      await lineMenu.waitFor({ state: "visible", timeout: T });
      const menuBox = await lineMenu.boundingBox();
      check("the whole line menu is inside the window", menuBox !== null && menuBox.y >= 0 && menuBox.y + menuBox.height <= page.viewportSize().height, JSON.stringify(menuBox));
      await page.locator(`[data-testid="assign-menu-line-${body[1].id}-para-hide"]`).click();
      const readHidden = async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.lines).filter((line) => body.some((one) => one.id === line.id)).map((line) => line.hidden);
      const hidden = await readUntil(readHidden, (value) => value[0] && value[1]);
      check("one Hide sends only the picked range - the third line stays", hidden.join() === [true, true, ...body.slice(2).map(() => false)].join(), hidden.join());

      // 새 문단 - 셋째 줄에서
      await lineOf(body[2]).hover();
      await page.locator(`[data-testid="assign-line-${body[2].id}-menu"]`).click();
      await page.locator(`[data-testid="assign-menu-line-${body[2].id}-para-new_paragraph"]`).click();
      const made = await readUntil(async () => (await readSide(page, bundleId, "asis")).flatMap((document) => document.paragraphs).find((item) => item.head_line_id === body[2].id && item.id !== paragraph.id), (item) => item !== undefined);
      check("the third line heads a new paragraph", made !== undefined, JSON.stringify(made?.id));

      // 되돌리기 둘 - 새 문단, 그다음 숨기기
      await page.locator('[data-testid="assign-asis-list"]').focus();
      await page.keyboard.press("Control+z");
      await page.locator(`[data-testid="assign-para-${made?.id}"]`).waitFor({ state: "detached", timeout: T });
      await page.keyboard.press("Control+z");
      const back = await readUntil(readShape, (value) => value === start);
      check("two undos restore the tree", back === start);
      const endMappings = await readMappings(page, bundleId);
      check("no mapping save was undone or made", endMappings.rows.length === startMappings.rows.length && endMappings.rows.length === 0);
    });
  });

  // To-be 줄 고르기(두 손질 도구는 같다 - 사용자 결정 2026-12-10) - 누르기 · Shift+J · Shift+누르기로 고른 줄 범위가 문단 메뉴의 대상이고 보낼 곳은 그대로,
  // 숨기기 한 번이 그 범위만 숨기고 Ctrl+Z가 To-be 조작을 되돌린다
  await runStep("assign: To-be lines are picked like As-is lines for the menu, the send target stays, and Ctrl+Z undoes the To-be edit", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, tobe }) => {
      // 표 칸이 아닌 글 줄이 넷 이상인 문단을 먼저(표 첫 줄은 짚기 손잡이라 누르면 Preview 짚기도 한다), 없으면 아무 넷
      const candidates = tobe.flatMap((document) => document.paragraphs).filter((item) => !item.hidden && contentLinesOf(item).length >= 4);
      const paragraph = candidates.find((item) => contentLinesOf(item).slice(0, 4).every((line) => line.table_index === null)) ?? candidates[0];
      if (paragraph === undefined) throw new Error("the To-be demo has no paragraph with four content lines below its head");
      const body = contentLinesOf(paragraph);
      const readTobeHidden = async () => (await readSide(page, bundleId, "tobe")).flatMap((document) => document.lines).filter((line) => body.some((one) => one.id === line.id)).map((line) => line.hidden);
      await openAssign(page, bundleId);
      await clickTobe(page, paragraph.id);
      await page.locator(`[data-testid="assign-para-${paragraph.id}"][data-picked]`).waitFor({ timeout: T });
      const lineOf = (line) => page.locator(`[data-testid="assign-line-${line.id}"]`);
      const picked = () => page.locator('[data-testid="assign-tobe"] .asg-line[data-selected]').count();
      check("To-be content lines are not dimmed", (await lineOf(body[0]).getAttribute("data-dim")) === null);
      // 두 번 누르기(사용자 결정 2026-12-10, 줄 단위 매핑 설계 L-click) - 첫 누르기는 줄을 겨누기만, 두 번째에 그 줄을 고른다
      await lineOf(body[0]).click();
      check("the first click on a To-be line only arms it", (await lineOf(body[0]).getAttribute("data-armed")) !== null && (await picked()) === 0);
      await lineOf(body[0]).click();
      check("the second click picks the To-be line", (await readUntil(picked, (n) => n === 1)) === 1);
      await page.keyboard.press("Shift+J");
      check("Shift+J grows the To-be line range by one", (await readUntil(picked, (n) => n === 2)) === 2);
      await lineOf(body[2]).click({ modifiers: ["Shift"] });
      check("Shift+click makes it a range of three", (await readUntil(picked, (n) => n === 3)) === 3);
      check("picking To-be lines keeps the send target", (await page.locator(`[data-testid="assign-para-${paragraph.id}"][data-picked]`).count()) === 1);
      await lineOf(body[1]).click({ button: "right" });
      await page.locator(`[data-testid="assign-menu-line-${body[1].id}-para-hide"]`).click();
      const hidden = await readUntil(readTobeHidden, (value) => value[0] && value[1] && value[2]);
      check("one Hide on the To-be range hides only those three lines", hidden.join() === [true, true, true, ...body.slice(3).map(() => false)].join(), hidden.join());
      await page.locator('[data-testid="assign-tobe-list"]').focus();
      await page.keyboard.press("Control+z");
      const back = await readUntil(readTobeHidden, (value) => value.every((one) => !one));
      check("Ctrl+Z undoes the To-be edit", back.every((one) => !one), back.join());
      check("no mapping save was undone or made", (await readMappings(page, bundleId)).rows.length === 0);
    });
  });

  // 숨기기는 고른 것 전부에(사용자 결정 2026-12-30) - 한 문단의 줄과 다른 문단을 함께 골라 Shift+H 한 번이 둘 다 숨기고 Ctrl+Z 한 번이 되살린다. 두 Tree가 같다
  await runStep("assign: Shift+H hides a picked line and another picked paragraph in one edit, and one Ctrl+Z restores both, in both Trees", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, asis, tobe }) => {
      await openAssign(page, bundleId);
      for (const [side, documents] of [["asis", asis], ["tobe", tobe]]) {
        const pair = documents.flatMap((document) => {
          const shown = document.paragraphs.filter((item) => !item.hidden);
          const first = shown.find((item) => contentLinesOf(item).some((line) => line.table_index === null));
          const second = shown[shown.indexOf(first) + 1];
          return first === undefined || second === undefined ? [] : [{ first, second }];
        })[0];
        if (pair === undefined) throw new Error(`the ${side} demo has no paragraph with a text line and a paragraph after it`);
        const line = contentLinesOf(pair.first).find((one) => one.table_index === null);
        const readHidden = async () => (await readSide(page, bundleId, side)).flatMap((document) => document.lines).filter((one) => one.id === line.id || one.paragraph_id === pair.second.id).map((one) => one.hidden);
        const before = await readHidden();
        await page.locator(`[data-testid="assign-para-${pair.first.id}"] .tree-tx`).click();
        const lineOf = page.locator(`[data-testid="assign-line-${line.id}"]`);
        await lineOf.click();
        await lineOf.click();
        await page.locator(`[data-testid="assign-line-${line.id}"][data-selected]`).waitFor({ timeout: T });
        await page.locator(`[data-testid="assign-para-${pair.second.id}"] .tree-tx`).click({ modifiers: ["ControlOrMeta"] }); // 맥 Control+클릭은 오른쪽 클릭이다
        await page.keyboard.press("Shift+H");
        const hidden = await readUntil(readHidden, (value) => value.every(Boolean));
        check(`${side}: one Shift+H hides the line and the other paragraph`, hidden.every(Boolean), hidden.join());
        await page.locator(`[data-testid="assign-${side}-list"]`).focus();
        await page.keyboard.press("Control+z");
        const back = await readUntil(readHidden, (value) => value.join() === before.join());
        check(`${side}: one Ctrl+Z brings both back`, back.join() === before.join(), back.join());
      }
    });
  });

  const back0 = (mapped) => mapped.rows[0].id;
  // 줄 단위 매핑(설계 2026-12-10-line-target-mapping-design.md) - To-be 줄을 두 번 눌러 고르고 Enter로 그 줄에 보낸다.
  // 칩 · SENT TO 카드가 줄을 말하고 그 줄 끝에 ← 7.2, 줄을 숨기면 묻지 않고 매핑을 지우며 알림의 Undo가 둘 다 되살린다(사용자 결정 2026-12-10)
  await runStep("assign: a To-be line takes a mapping (double-click), chip shows the line, hiding it removes the mapping with an Undo toast", {}, async ({ page, takeShot }) => {
    await withAssignBundle(page, async ({ bundleId, groups, tobe }) => {
      // 윗 문단이 있는 문단 - 윗 문단과 함께 여럿 고른 채 줄을 고르는 경우까지 본다(검토 지적: 여럿 고름이 칠만 남고 보내기에서 빠지던 것)
      const withAbove = tobe.flatMap((document) => document.paragraphs.map((item, at) => ({ item, above: document.paragraphs.slice(0, at).reverse().find((one) => one.level < item.level && !one.hidden) })));
      const candidates = withAbove.filter(({ item, above }) => above !== undefined && !item.hidden && contentLinesOf(item).length >= 2);
      const found = candidates.find(({ item }) => contentLinesOf(item).slice(0, 2).every((one) => one.table_index === null)) ?? candidates[0];
      if (found === undefined) throw new Error("the To-be demo has no paragraph with two content lines below its head and a paragraph above it");
      const { item: paragraph, above } = found;
      const [line] = contentLinesOf(paragraph);
      const source = groups["7.2"];
      const lineOf = page.locator(`[data-testid="assign-line-${line.id}"]`);
      await openAssign(page, bundleId);
      await clickAsis(page, source.id);
      await clickTobe(page, above.id);
      await page.locator(`[data-testid="assign-para-${paragraph.id}"] .tree-tx`).click({ modifiers: ["ControlOrMeta"] }); // 맥 Control+클릭은 오른쪽 클릭이다
      const multi = () => page.locator('[data-testid="assign-tobe"] [data-sel-block]').count();
      check("Ctrl/Cmd+click picks two To-be paragraphs", (await readUntil(multi, (n) => n === 2)) === 2);
      await page.keyboard.press("ArrowRight"); // 여럿 고름은 줄을 저절로 열지 않는다 - →로 커서 문단의 줄을 연다
      await lineOf.waitFor({ timeout: T });
      await lineOf.click();
      await lineOf.click();
      await page.locator(`[data-testid="assign-line-${line.id}"][data-selected]`).waitFor({ timeout: T });
      check("picking a To-be line drops the other picked paragraphs - the line is the only send target", (await readUntil(multi, (n) => n === 0)) === 0);
      await page.keyboard.press("Enter");
      const sent = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 1);
      check("Enter sends 7.2 to the picked To-be line", sent.rows.length === 1 && sent.rows[0].target_kind === "line" && sent.rows[0].target_line_id === line.id, JSON.stringify(sent.rows));
      await waitChip(page, source.id, "node");
      const chip = await nodeChipText(page, source.id);
      const mark = line.marker || line.text.slice(0, 12);
      check("the chip names the line after its paragraph", chip.includes(` · ${mark}`), `${chip} / ${mark}`);
      await clickAsis(page, source.id);
      await page.locator(`[data-testid="assign-line-${line.id}-follow"]`).waitFor({ timeout: T });
      check("the To-be line row says where it came from", (await getText(page, `assign-line-${line.id}-follow`)).includes("7.2"), await getText(page, `assign-line-${line.id}-follow`));
      const card = await getText(page, `assign-target-${back0(sent)}-label`);
      check("the SENT TO card names the line", card.includes(` · ${mark}`), card);
      await takeShot("assign-line-target.png");

      await lineOf.click({ button: "right" });
      await page.locator(`[data-testid="assign-menu-line-${line.id}-para-hide"]`).click();
      const toast = page.locator('[data-testid="toast-info"]').filter({ hasText: "1 mappings removed" });
      await toast.waitFor({ timeout: T });
      check("hiding the line asks nothing", (await page.locator('[data-testid="assign-para-confirm"]').count()) === 0);
      await takeShot("assign-hide-toast.png");
      const gone = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 0);
      check("hiding the line removes its mapping", gone.rows.length === 0, JSON.stringify(gone.rows));
      await toast.locator(".toast-action").click();
      const back = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 1);
      check("the toast's Undo brings the mapping back", back.rows.length === 1 && back.rows[0].target_line_id === line.id, JSON.stringify(back.rows));
      const shown = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.lines).find((one) => one.id === line.id);
      check("and the line is shown again", shown !== undefined && !shown.hidden);

      // 검토 F2 - 알림의 Undo는 그 숨기기만 되돌린다: 숨긴 뒤 다른 보내기가 받아들여졌으면 그 보내기를 지우지 않고 알린다
      await lineOf.click({ button: "right" });
      await page.locator(`[data-testid="assign-menu-line-${line.id}-para-hide"]`).click();
      const again = page.locator('[data-testid="toast-info"]').filter({ hasText: "1 mappings removed" }).last();
      await again.waitFor({ timeout: T });
      await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 0);
      await clickAsis(page, groups["7.1"].id);
      await clickTobe(page, above.id);
      await page.locator('[data-testid="assign-do-assign"]').click();
      const later = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.length === 1);
      check("a later send is saved after the hide", later.rows.length === 1 && later.rows[0].source_id === groups["7.1"].id, JSON.stringify(later.rows));
      await again.locator(".toast-action").click();
      await page.locator('[data-testid="toast-info"]').filter({ hasText: "after this hide" }).waitFor({ timeout: T });
      const kept = await readMappings(page, bundleId);
      const still = (await readSide(page, bundleId, "tobe")).flatMap((document) => document.lines).find((one) => one.id === line.id);
      check("the hide toast's Undo then undoes nothing - the later send stays, the line stays hidden", kept.rows.length === 1 && kept.rows[0].source_id === groups["7.1"].id && still?.hidden === true, JSON.stringify({ rows: kept.rows, hidden: still?.hidden }));
    });
  });

  // 검토 F3 - 글쇠의 대상은 마지막으로 누른 Tree다: To-be 줄을 고른 뒤 As-is 줄을 한 번 누르면(같은 As-is 문단 - 고름은 그대로) Shift+H는 As-is 줄을 숨긴다
  await runStep("assign: after a To-be line pick, a press on As-is takes the keys back to As-is", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, asis, tobe }) => {
      const paragraph = tobe.flatMap((document) => document.paragraphs).find((item) => !item.hidden && contentLinesOf(item).length >= 2 && contentLinesOf(item).every((one) => one.table_index === null));
      const [tobeLine] = contentLinesOf(paragraph);
      const source = asis.flatMap((document) => document.paragraphs).find((item) => !item.hidden && contentLinesOf(item).length >= 2 && contentLinesOf(item).every((one) => one.table_index === null));
      const [asisLine] = contentLinesOf(source);
      await openAssign(page, bundleId);
      await clickAsis(page, source.id);
      await clickTobe(page, paragraph.id);
      const tobeLineOf = page.locator(`[data-testid="assign-line-${tobeLine.id}"]`);
      await tobeLineOf.waitFor({ timeout: T });
      await tobeLineOf.click();
      await tobeLineOf.click();
      await page.locator(`[data-testid="assign-line-${tobeLine.id}"][data-selected]`).waitFor({ timeout: T });
      const asisLineOf = page.locator(`[data-testid="assign-line-${asisLine.id}"]`);
      await asisLineOf.click();
      await page.locator(`[data-testid="assign-line-${asisLine.id}"][data-armed]`).waitFor({ timeout: T });
      await page.keyboard.press("Shift+H");
      const readHidden = async (side, id) => (await readSide(page, bundleId, side)).flatMap((document) => document.lines).find((one) => one.id === id)?.hidden;
      const asisHidden = await readUntil(() => readHidden("asis", asisLine.id), (hidden) => hidden === true);
      const tobeHidden = await readHidden("tobe", tobeLine.id);
      check("Shift+H hides the As-is line pressed last, not the picked To-be line", asisHidden === true && tobeHidden === false, JSON.stringify({ asisHidden, tobeHidden }));
    });
  });

  // 검토 초점 3 - As-is가 보낸 To-be 문단을 행 메뉴로 위 문단에 붙이면 문단이 통째로 합쳐져(행 메뉴는 문단의 줄 전부를 보낸다 - §6.1) 그 매핑이
  // 지워지니 먼저 묻는다: 취소는 그대로, 확인은 지우고, Ctrl+Z가 문단과 매핑을 되살린다. 대표 줄이 끝 줄인 글자 문단과 대표 줄 뒤에 줄이 더 있는 문단 둘 다
  await runStep("assign: attaching a To-be paragraph that As-is was sent to merges the whole paragraph after a confirm, cancel keeps it and Ctrl+Z brings the mapping back", {}, async ({ page }) => {
    await withAssignBundle(page, async ({ bundleId, groups, nodes, tobe }) => {
      const all = tobe.flatMap((document) => document.paragraphs.map((paragraph, at) => ({ paragraph, document, next: document.paragraphs[at + 1], prev: document.paragraphs[at - 1] })));
      const letter = all.find((item) => item.paragraph.id === nodes["ch1/1.2/B"]);
      check("WI 1.2/B is a letter paragraph whose head is its last line and can attach up", letter !== undefined && letter.paragraph.head_line_id === letter.paragraph.lines.at(-1)?.id && letter.paragraph.can_attach_up, JSON.stringify(letter?.paragraph.lines.map((line) => line.id)));
      // 대표 줄 뒤에 보이는 내용 줄이 더 있는 문단 - 아래 문단이 없는 것을 먼저(행이 늘 보인다)
      const longer = all.filter((item) => !item.paragraph.hidden && item.paragraph.can_attach_up && item.prev !== undefined && !item.prev.hidden && item.paragraph.head_line_id !== item.paragraph.lines.at(-1)?.id && contentLinesOf(item.paragraph).length >= 1);
      const rest = longer.find((item) => item.next === undefined || item.next.level <= item.paragraph.level) ?? longer[0];
      if (letter === undefined || rest === undefined) throw new Error("the To-be demo lacks a letter paragraph 1.2/B or a paragraph with lines after its representative");
      const source = groups["7.2"];
      for (const { paragraph: target, prev } of [letter, rest]) {
        const targetId = target.id;
        const lineIds = target.lines.map((line) => line.id);
        const saved = await callApi(page, "POST", `/bundles/${bundleId}/mappings/save`, {
          devUser: "qa.member",
          data: { revision: (await readMappings(page, bundleId)).revision, ops: [{ op: "set", sources: [{ kind: "paragraph", id: source.id }], targets: [{ kind: "paragraph", id: targetId }] }] },
        });
        check(`7.2 is sent to To-be ${target.key} first`, saved.status() === 200, String(saved.status()));
        await openAssign(page, bundleId);
        const mapped = await readMappings(page, bundleId);
        const row = page.locator(`[data-testid="assign-para-${targetId}"]`);
        const attach = async () => {
          await row.locator(".tree-tx").hover();
          await clickParagraphMenu(page, targetId);
          await page.locator(`[data-testid="assign-menu-paragraph-${targetId}-para-attach_up"]`).click();
          await wait(page, "assign-para-confirm");
        };
        await attach();
        check(`the confirm for ${target.key} counts the As-is mapping that goes with it`, (await getText(page, "assign-para-confirm")).includes("1 mappings will be removed"), await getText(page, "assign-para-confirm"));
        await page.locator('[data-testid="assign-para-confirm-cancel"]').click();
        await page.locator('[data-testid="assign-para-confirm"]').waitFor({ state: "detached", timeout: T });
        const kept = await readMappings(page, bundleId);
        check(`cancel keeps the To-be row ${target.key} and the mapping`, (await row.count()) === 1 && kept.revision === mapped.revision && kept.rows.some((item) => item.target_paragraph_id === targetId));

        await attach();
        await page.locator('[data-testid="assign-para-confirm-confirm"]').click();
        await row.waitFor({ state: "detached", timeout: T });
        const owners = async () => (await readSide(page, bundleId, "tobe")).flatMap((document) => document.lines).filter((line) => lineIds.includes(line.id)).map((line) => line.paragraph_id);
        const merged = await readUntil(owners, (value) => value.every((id) => id === prev.id));
        check(`confirm merges every line of ${target.key} into the paragraph above`, merged.length === lineIds.length && merged.every((id) => id === prev.id), merged.join());
        const applied = await readMappings(page, bundleId);
        check(`confirm removes the mapping to ${target.key}`, applied.rows.every((item) => item.target_paragraph_id !== targetId), JSON.stringify(applied.rows.map((item) => item.target_paragraph_id)));
        await waitChip(page, source.id, "unassigned");

        await page.locator('[data-testid="assign-tobe-list"]').focus();
        await page.keyboard.press("Control+z");
        await row.waitFor({ timeout: T });
        const back = await readUntil(() => readMappings(page, bundleId), (value) => value.rows.some((item) => item.target_paragraph_id === targetId));
        check(`Ctrl+Z brings ${target.key} and the mapping back`, back.rows.some((item) => item.source_id === source.id && item.target_paragraph_id === targetId) && (await owners()).every((id) => id === targetId), JSON.stringify(back.rows));
        await waitChip(page, source.id, "node");
      }
    });
  });
}
