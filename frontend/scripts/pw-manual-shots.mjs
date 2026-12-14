// 설명서 화면 그림을 찍는다. 화면이 바뀌면 이 스크립트로 그림(과 번호 위치)을 새로 뽑는다.
// 전제: backend에서 reset_db → seed_v2_demo → seed_v2_showcase 직후의 DB로 uvicorn(AUTH_MODE=dev, DEV_ENFORCE_PERMISSIONS=true, APP_SYSADMINS=dev.admin),
//       frontend에서 npm run dev. 실행은 frontend/에서: BASE_URL=http://localhost:3777 MANUAL=app node scripts/pw-manual-shots.mjs
// 시드 기준은 scripts.seed_v2_showcase(시연 묶음 하나 - 미리 저장한 매핑 · Batch 후보 · 찾기 Similar 짝 · 잘못 읽힌 To-be 구조, 문서는 scripts/showcase_docs.py)다.
//       Documents · Assign · Export 장면은 그 묶음을 제목(SHOWCASE_TITLE)으로 목록에서 찾고, 묶음 · 마디 id는 API로 읽는다(id를 박지 않는다).
//       seed_v2_demo는 목록 장면(home)에 묶음이 여럿 보이게 함께 돌린다. 시연 묶음이 없으면 그 장면들만 FAIL로 남는다
// MANUAL=app이면 앱 안 사용 설명서(frontend/public/manual/user-manual.md)의 그림을 찍는다: `app`이 붙은 장면만, 1120x720(장면이 폭을 따로 정하면 그 폭), 번호 표시 없이
//       frontend/public/manual/img/<app.name>.png로. 묶음을 바꾸는 장면이 없어 같은 DB에서 여러 번 돌려도 된다.
//       찍은 그림은 설명서 글에 그림 줄을 넣을 때만 남긴다(그림 줄이 없는 그림이 남으면 manual-content.test.ts가 실패한다).
// MANUAL을 비우면 번호 표시용 그림과 자리(docs/manual/img/<장면>.png · marks.js, 1440x900)를 낸다.
//       개발 서버에만 있는 것(dev 사용자 고르기, Next 개발 표시)은 가리고 찍는다 - 실제 사용자가 보는 화면과 같게.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const APP_MANUAL = process.env.MANUAL === "app";
const OUT_DIR = APP_MANUAL ? resolve(SCRIPT_DIR, "../public/manual/img") : resolve(SCRIPT_DIR, "../../docs/manual/img");
const BASE = process.env.BASE_URL ?? "http://localhost:3777";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// 앱 안 설명서는 글 폭(700~860px)에 줄여 넣으니 좁은 창으로 찍어 글자가 덜 줄게 한다. 앱의 최소 폭은 1080(src/lib/width-stage.ts WIDTH_MIN, 2026-12-05)이지만
// 그림은 전부터 찍어 온 1120으로 둔다 - 폭을 바꾸면 설명서 그림 전부의 크기가 달라진다(바꿀 때는 정식 업데이트의 그림 갱신과 함께)
const VIEWPORT = APP_MANUAL ? { width: 1120, height: 720 } : { width: 1440, height: 900 };
const APP_HIDE_CSS = 'nextjs-portal, .tb span:has([data-testid="dev-user-switcher"]) { display: none !important; }';
const T = 15000;
// 장면이 찍은 뒤 되돌릴 일(합성 묶음 지우기, 늦춘 저장 풀기) - prep이 더하고 장면이 끝나면 돌린다
const cleanup = [];
// 시연 묶음 제목 - backend scripts/seed_v2_showcase.py SHOWCASE_BUNDLE과 같은 글
const SHOWCASE_TITLE = "SYNTHETIC 시연 — 배치 · 찾기 · 문단 수준";
// 원본 보기는 그리개(docx-preview)를 처음 불러와 그린다 - 개발 서버에서 처음 짓느라 오래 걸린다(스모크 assign.mjs ORIGINAL_T와 같음)
const ORIGINAL_T = 60000;
// Assign 판 장면의 화면 폭 - 배치 B(As-is │ 선 띠 │ To-be │ 오른쪽 칸)가 1120에서는 칸마다 좁아 글이 잘린다
const ASSIGN_WIDTH = 1440;
// 마우스를 둘 곳 - 오른쪽 아래 구석은 Assign에서 판단 단추(툴팁) · 바닥 시트 위라 상단 막대 왼쪽 구석으로 치운다
const TOP_LEFT = [1, 1];


// 로컬에는 배치 기록이 없어 관리 > 배치 작업은 예시 응답으로 찍는다(설명서 캡션에 예시라고 적는다)
const SAMPLE_BATCH_RUNS = [
  { job: "db_backup", outcome: "success", ran_at: "2026-11-09T04:00:12+09:00", detail: "sop_archivist_20261109_0400.dump · 14 kept" },
  { job: "hr_sync", outcome: "success", ran_at: "2026-11-09T04:00:03+09:00", detail: "scanned=1240 created=3 deactivated=1" },
  { job: "db_backup", outcome: "failure", ran_at: "2026-11-07T04:00:09+09:00", detail: "pg_dump exited with 1" },
];

const id = (value) => `[data-testid="${value}"]`;

async function click(page, selector) {
  const target = page.locator(selector).first();
  await target.waitFor({ state: "visible", timeout: T });
  await target.click();
}

async function getJson(path) {
  const response = await fetch(`${BASE}/api${path}`, { headers: { "X-Dev-User": "qa.member" } });
  if (!response.ok) throw new Error(`GET ${BASE}/api${path} → ${response.status}`);
  return response.json();
}

// 시연 묶음의 id와 그 안의 문단 · 문서 id - 스모크 runSetup처럼 목록에서 제목으로 찾는다. 장면이 처음 쓸 때 한 번 읽는다(두 쪽 같은 문단 읽기)
let showcasePromise = null;
function loadShowcase() {
  showcasePromise ??= (async () => {
    const row = (await getJson("/bundles")).find((bundle) => bundle.title === SHOWCASE_TITLE);
    if (!row) throw new Error(`showcase bundle "${SHOWCASE_TITLE}" not found - run scripts.seed_v2_showcase in backend/ with its venv python`);
    const [{ documents: asis }, { documents: tobe }] = await Promise.all([getJson(`/bundles/${row.id}/paragraphs?side=asis`), getJson(`/bundles/${row.id}/paragraphs?side=tobe`)]);
    const pickDoc = (docNo) => {
      const found = [...asis, ...tobe].find((document) => document.doc_no === docNo);
      if (!found) throw new Error(`showcase document ${docNo} not found`);
      return found;
    };
    return {
      id: row.id,
      doc: (docNo) => pickDoc(docNo).id,
      // 문단 id - 번호(label)로, 숨은 문단(다른 언어 짝)은 건너뛴다. 두 쪽 같다
      paragraph: (docNo, label) => {
        const found = pickDoc(docNo).paragraphs.find((paragraph) => paragraph.label === label && !paragraph.hidden);
        if (!found) throw new Error(`showcase paragraph ${docNo} ${label} not found`);
        return found.id;
      },
    };
  })();
  return showcasePromise;
}

// Assign을 그 As-is 문단에 커서를 둔 채 연 뒤 - 판과 커서 줄이 설 때까지
async function waitAssign(page, paragraphId) {
  await page.locator(id("assign-board")).waitFor({ timeout: T });
  if (paragraphId !== undefined) await page.locator(`${id(`assign-para-${paragraphId}`)}[data-cursor]`).waitFor({ timeout: T });
}

// 추천 카드가 나타날 때까지(점 넷이 0.4초 움직인 뒤 페이드) - AI 순위가 켜져 있으면 20초까지 기다린다
async function waitSuggestions(page, count = 1) {
  await page.locator(id(`assign-recommend-${count}`)).waitFor({ state: "visible", timeout: 30000 });
  await page.waitForTimeout(500);
}

const assignPath = (paragraphKey) => (s) => `/bundles/${s.id}/assign?paragraph=${s.paragraph(...paragraphKey)}`;

// 장면 목록 - marks는 번호 순서대로 가리킬 요소(Playwright 선택자)다.
// app: 앱 안 사용 설명서에도 쓰는 장면 - name(그림 이름, 비우면 장면 이름), clip(이 요소만), clipTo(요소들을 감싼 상자), height(화면 위쪽 이만큼만),
//      width(세 칸 화면처럼 1120에서는 답답한 장면의 화면 폭). clipTo는 시연 묶음의 id가 필요하면 (s) => [선택자…] 함수로 둔다. appOnly는 앱 안 설명서에만 쓴다
// path는 글이거나 (s) => 글 - s는 loadShowcase()의 시연 묶음({ id, doc(번호), paragraph(번호, 문단 번호) }). prep(page, s)도 같은 s를 받는다.
// mouseAt: [x, y] - 찍기 전에 마우스를 둘 곳(없으면 오른쪽 아래 구석, keepMouse면 prep이 둔 자리 그대로)
// 그림을 설명서에 넣는 것은 정식 업데이트 때다(장면을 더하면 설명서의 그림 줄도 같은 커밋에서)
const SCENES = [
  { name: "home", app: { height: 380 }, user: "qa.member", path: "/", marks: [id("bundles-new"), id("bundles-list"), id("bundles-view")] },
  {
    name: "new-bundle", app: { clip: id("new-bundle") }, user: "qa.member", path: "/",
    prep: async (page) => {
      await click(page, id("bundles-new"));
      await page.locator(id("new-bundle")).waitFor({ timeout: T });
    },
    marks: [id("new-bundle-title"), id("new-bundle-lang-ko"), id("new-bundle-justification"), id("new-bundle-create")],
  },
  { name: "account", app: {}, user: "qa.member", path: "/account", marks: [] },
  // --- 시연 묶음(scripts.seed_v2_showcase) 장면 - 앱 안 설명서에만. 묶음을 바꾸지 않는다(가리키기 · 찾기 · 탭 · 메뉴 열기 · 시트 열기만) ---
  {
    name: "documents", appOnly: true, app: { width: 1280 }, user: "qa.member", mouseAt: TOP_LEFT,
    path: (s) => `/bundles/${s.id}`,
    prep: async (page) => {
      await page.locator(`${id("documents-list-tobe")} [data-testid^="documents-row-"][data-ready]`).first().waitFor({ timeout: T });
    },
  },
  {
    // Template 점수 칩에 올린 풀이(항목마다 ✓ · ✗) - SOP-QA-2001 줄
    name: "documents-template", appOnly: true, app: { width: 1280, clipTo: (s) => [id(`documents-row-${s.doc("SOP-QA-2001")}`), '[role="tooltip"]'] },
    user: "qa.member", keepMouse: true,
    path: (s) => `/bundles/${s.id}`,
    prep: async (page, s) => {
      const chip = page.locator(id(`documents-row-${s.doc("SOP-QA-2001")}-template`));
      await chip.waitFor({ timeout: T });
      await chip.hover();
      await page.locator('[role="tooltip"]').first().waitFor({ state: "visible", timeout: T });
    },
  },
  {
    // 배치 B 전체 - 아직 보내지 않은 묶음(Batch 후보이기도 한 SOP-QA-1001 7.2)에 커서, 추천 카드 셋과 두 Tree 사이의 선
    name: "assign", appOnly: true, app: { width: ASSIGN_WIDTH }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.2"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.2"));
      await waitSuggestions(page);
    },
  },
  {
    // 추천 카드 2를 가리킨 모습(2 한 번 - 보내지 않는다) - 가리킨 카드의 실선 테, To-be Tree에 펼쳐 짚힌 섹션, 그리로 옮긴 흐르는 선
    name: "assign-recommend", appOnly: true, app: { width: ASSIGN_WIDTH, clipTo: [id("assign-links"), id("assign-panel")] }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.2"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.2"));
      await waitSuggestions(page, 2);
      await page.keyboard.press("2");
      await page.locator(`${id("assign-recommend-2")}[data-pointed]`).waitFor({ timeout: T });
      await page.waitForTimeout(1200); // 펼침과 판 가운데로의 굴림(부드럽게)이 끝날 때까지
    },
  },
  {
    // 찾기 - showcase_docs SIMILAR_ASIS_LINE의 뒤 조각으로 찾으면 As-is SOP-QA-1004 3.5 줄은 Exact, To-be SOP-QA-2001 5의 줄은 Similar(≈)
    name: "assign-find", appOnly: true, app: { width: ASSIGN_WIDTH, clipTo: [id("assign-tree-search"), id("assign-asis"), id("assign-tobe")] },
    user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1004", "3.5"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1004", "3.5"));
      await page.locator(id("assign-tree-search")).fill("에탄올 70%로 닦는다");
      // To-be 줄의 Similar 표지(≈)가 설 때까지
      await page.locator('[data-testid="assign-tobe"] [data-testid^="assign-line-"][data-testid$="-similar"]').first().waitFor({ timeout: T });
      await page.waitForTimeout(800);
    },
  },
  {
    // Batch 탭 - 섹션 하나 안에 글이 그대로 있는 후보(시연 묶음 11)와 애매 수, 위쪽의 Same text | Justification 갈래 단추
    name: "assign-batch", appOnly: true, app: { width: ASSIGN_WIDTH, clip: id("assign-panel") }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.1"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.1"));
      await click(page, id("assign-tab-batch"));
      await page.locator('[data-testid^="assign-batch-item-"]').first().waitFor({ timeout: T });
    },
  },
  {
    // 보낸 문단의 Send 탭 - 시드가 바뀐 글로 미리 보낸 SOP-QA-1001 7.7: Sent to 카드 · 바뀌지 않음 칩 · Compare · 사유 칸 · Get suggestions
    name: "assign-sent", appOnly: true, app: { width: ASSIGN_WIDTH, clip: id("assign-panel") }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.7"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.7"));
      await page.locator('[data-testid^="assign-target-"][data-testid$="-unchanged"]').first().waitFor({ timeout: T });
    },
  },
  {
    // 문단 조작 - To-be SOP-QA-2001 6.1.2 문단 행의 ⋯ 메뉴(두 쪽 같은 항목: New paragraph here · Attach to paragraph above · Send to paragraph below · Hide …)
    name: "assign-paragraph-fix", appOnly: true,
    app: { width: ASSIGN_WIDTH, clipTo: [id("assign-tobe"), '[data-testid^="assign-menu-paragraph-"]'] }, user: "qa.member", mouseAt: TOP_LEFT,
    path: (s) => `/bundles/${s.id}/assign?doc=${s.doc("SOP-QA-2001")}`,
    prep: async (page, s) => {
      await page.locator(id("assign-board")).waitFor({ timeout: T });
      const paragraphId = s.paragraph("SOP-QA-2001", "6.1.2");
      const row = page.locator(id(`assign-para-${paragraphId}`));
      await row.waitFor({ timeout: T });
      await row.scrollIntoViewIfNeeded();
      await row.locator(".tree-tx").first().hover();
      await click(page, id(`assign-para-${paragraphId}-menu`));
      await page.locator('[data-testid^="assign-menu-paragraph-"][data-testid$="-para-new_paragraph"]').first().waitFor({ timeout: T });
    },
  },
  {
    // Preview 탭 - 같은 글로 보낸 SOP-QA-1001 7.6: 위 As-is 원본(묶음 칠), 아래 To-be 원본(보낸 섹션 WI-QA-2101 3.1 칠)
    name: "assign-preview", appOnly: true, app: { width: ASSIGN_WIDTH, clip: id("assign-panel") }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.6"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.6"));
      await click(page, id("assign-tab-preview"));
      await page.locator(`${id("assign-original")}[data-state="ready"]`).waitFor({ timeout: ORIGINAL_T });
      await page.locator(`${id("assign-preview-tobe-original")}[data-state="ready"]`).waitFor({ timeout: ORIGINAL_T });
      await page.waitForTimeout(1500); // 칠한 자리로 굴러가기가 끝날 때까지
    },
  },
  {
    // 바닥 시트 Result preview(Space 탁) - 바뀐 글로 보낸 SOP-QA-1001 7.7 행이 진하고 Change summary가 빨강 취소선 · 초록
    name: "assign-sheet", appOnly: true, app: { width: ASSIGN_WIDTH, clip: id("assign-sheet") }, user: "qa.member", mouseAt: TOP_LEFT,
    path: assignPath(["SOP-QA-1001", "7.7"]),
    prep: async (page, s) => {
      await waitAssign(page, s.paragraph("SOP-QA-1001", "7.7"));
      await page.keyboard.press("Space");
      await page.locator(`${id("assign-sheet-result-sheet")} tbody tr`).first().waitFor({ timeout: T });
      await page.waitForTimeout(800); // 시트가 올라오고 고른 행으로 따라가기까지
    },
  },
  {
    // Export - 남은 일 카드(묶음 줄 · Assign →)와 Restructuring 시트 미리보기(Change summary 색 · 흐린 같은 칸)
    name: "export", appOnly: true, app: { width: 1280 }, user: "qa.member", mouseAt: TOP_LEFT,
    path: (s) => `/bundles/${s.id}/export`,
    prep: async (page) => {
      await page.locator(id("export-remaining-toggle")).click(); // 남은 일 목록은 접혀 있다 - 설명서 그림은 편 모습
      await page.locator(id("export-remaining")).waitFor({ timeout: T });
      await page.locator(`${id("export-panel-restructuring")} tbody tr`).first().waitFor({ timeout: T });
    },
  },
  { name: "admin-roles", app: {}, user: "dev.admin", path: "/admin?tab=access&sub=roles", marks: [id("admin-tab-access"), id("access-sub-roles")] },
  { name: "admin-batch", user: "dev.admin", path: "/admin?tab=batch", sampleBatch: true, marks: [id("admin-tab-batch"), id("batch-table")] },
  { name: "admin-ai", user: "dev.admin", path: "/admin?tab=ai", marks: [id("admin-tab-ai"), id("ai-ping"), id("ai-usage-table")] },
];

async function measureMarks(page, selectors, name) {
  const marks = [];
  for (const [index, selector] of selectors.entries()) {
    const target = page.locator(selector).first();
    const box = (await target.count()) ? await target.boundingBox() : null;
    if (!box || box.width === 0) {
      console.warn(`  ! ${name}: mark ${index + 1} not found or hidden - ${selector}`);
      continue;
    }
    // 화면 밖으로 잘린 상자는 보이는 부분만 남긴다
    const x = Math.max(0, box.x);
    const y = Math.max(0, box.y);
    const w = Math.min(VIEWPORT.width, box.x + box.width) - x;
    const h = Math.min(VIEWPORT.height, box.y + box.height) - y;
    if (w <= 0 || h <= 0) {
      console.warn(`  ! ${name}: mark ${index + 1} is off screen - ${selector}`);
      continue;
    }
    const pct = (value, total) => Math.round((value / total) * 10000) / 100;
    marks.push({ n: index + 1, x: pct(x, VIEWPORT.width), y: pct(y, VIEWPORT.height), w: pct(w, VIEWPORT.width), h: pct(h, VIEWPORT.height) });
  }
  return marks;
}

// 앱 안 설명서 그림 한 장 - 요소 하나(clip), 여러 요소를 감싼 상자(clipTo), 화면 위쪽(height), 아니면 화면 전체
async function shootForApp(page, scene, showcase) {
  const { name = scene.name, clip, height } = scene.app;
  const clipTo = typeof scene.app.clipTo === "function" ? scene.app.clipTo(showcase) : scene.app.clipTo;
  const path = resolve(OUT_DIR, `${name}.png`);
  const view = page.viewportSize();
  if (clip) {
    await page.locator(clip).first().screenshot({ path });
    return;
  }
  if (clipTo) {
    const boxes = [];
    for (const selector of clipTo) boxes.push(await page.locator(selector).first().boundingBox());
    if (boxes.some((box) => box === null)) throw new Error(`clip target not found: ${clipTo.join(", ")}`);
    const PAD = 12;
    const left = Math.max(0, Math.min(...boxes.map((box) => box.x)) - PAD);
    const top = Math.max(0, Math.min(...boxes.map((box) => box.y)) - PAD);
    const right = Math.min(view.width, Math.max(...boxes.map((box) => box.x + box.width)) + PAD);
    const bottom = Math.min(view.height, Math.max(...boxes.map((box) => box.y + box.height)) + PAD);
    await page.screenshot({ path, clip: { x: left, y: top, width: right - left, height: bottom - top } });
    return;
  }
  await page.screenshot({ path, clip: { x: 0, y: 0, width: view.width, height: height ?? view.height } });
}

mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
// 고쳐 보는 동안에는 묶음을 바꾸는 장면(mutates)을 건너뛴다(SKIP_MUTATING=1) - DB를 다시 만들지 않고 여러 번 찍는다
const skipMutating = process.env.SKIP_MUTATING === "1";
const result = {};
let failures = 0;
for (const scene of SCENES) {
  if (only && !only.has(scene.name)) continue;
  if (skipMutating && scene.mutates) continue;
  if (APP_MANUAL ? !scene.app : scene.appOnly) continue;
  const viewport = APP_MANUAL && scene.app.width ? { ...VIEWPORT, width: scene.app.width } : VIEWPORT;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript(({ user }) => {
    if (location.protocol === "about:") return;
    localStorage.setItem("sopa.devUser", user);
    localStorage.setItem("sopa.theme", "light");
    localStorage.setItem("sopa.practice.seen", "1"); // Assign 첫 진입의 연습 권하기 창을 띄우지 않는다
  }, { user: scene.user });
  if (scene.sampleBatch) await context.route("**/api/admin/batch-runs", (route) => route.fulfill({ json: SAMPLE_BATCH_RUNS }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  try {
    const needsShowcase = typeof scene.path === "function" || typeof scene.app?.clipTo === "function";
    const showcase = needsShowcase ? await loadShowcase() : null;
    const path = typeof scene.path === "function" ? scene.path(showcase) : scene.path;
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    // Next dev 표시(N)는 시스템 설명서 그림에도 찍히면 안 된다
    await page.addStyleTag({ content: APP_MANUAL ? APP_HIDE_CSS : "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(600);
    if (scene.prep) {
      await scene.prep(page, showcase);
      await page.waitForTimeout(600);
    }
    // 마우스가 남긴 호버 표시가 그림에 찍히지 않게 구석으로 치운다
    if (scene.mouseAt) await page.mouse.move(...scene.mouseAt);
    else if (!scene.keepMouse) await page.mouse.move(viewport.width - 2, viewport.height - 2);
    await page.waitForTimeout(200);
    if (APP_MANUAL) {
      await shootForApp(page, scene, showcase);
      console.log(`ok ${scene.app.name ?? scene.name}${errors.length ? ` errors: ${errors.join(" | ")}` : ""}`);
      for (const undo of cleanup.splice(0)) await undo();
      await context.close();
      continue;
    }
    const marks = await measureMarks(page, scene.marks ?? [], scene.name);
    await page.screenshot({ path: resolve(OUT_DIR, `${scene.name}.png`) });
    result[scene.name] = marks;
    console.log(`ok ${scene.name} (${marks.length} marks)${errors.length ? ` errors: ${errors.join(" | ")}` : ""}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL ${scene.name}: ${err.message.split("\n")[0]}`);
  }
  for (const undo of cleanup.splice(0)) await undo().catch((err) => console.error(`cleanup failed for ${scene.name}: ${err.message.split("\n")[0]}`));
  await context.close();
}
await browser.close();

if (!APP_MANUAL && !only && !skipMutating) {
  const body = `// pw-manual-shots.mjs가 만든 파일 - 손으로 고치지 않는다. 장면마다 번호 표시 자리(화면 대비 %, 1440x900 기준).\nwindow.MANUAL_MARKS = ${JSON.stringify(result, null, 1)};\n`;
  writeFileSync(resolve(OUT_DIR, "marks.js"), body);
}
console.log(failures ? `${failures} scene(s) failed` : "all scenes captured");
process.exit(failures ? 1 : 0);
