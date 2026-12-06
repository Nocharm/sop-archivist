// 설명서 화면 그림을 찍는다. 화면이 바뀌면 이 스크립트로 그림(과 번호 위치)을 새로 뽑는다.
// 전제: backend에서 reset_db → seed_v2_demo 직후의 DB(합성 묶음 둘)로 uvicorn(AUTH_MODE=dev, DEV_ENFORCE_PERMISSIONS=true, APP_SYSADMINS=dev.admin),
//       frontend에서 npm run dev. 실행은 frontend/에서: BASE_URL=http://localhost:3777 MANUAL=app node scripts/pw-manual-shots.mjs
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

// 장면 목록 - marks는 번호 순서대로 가리킬 요소(Playwright 선택자)다.
// app: 앱 안 사용 설명서에도 쓰는 장면 - name(그림 이름, 비우면 장면 이름), clip(이 요소만), clipTo(요소들을 감싼 상자), height(화면 위쪽 이만큼만),
//      width(세 칸 화면처럼 1120에서는 답답한 장면의 화면 폭). appOnly는 앱 안 설명서에만 쓴다
// v2 화면이 열리는 대로 그 모듈이 장면을 더한다(문서 · 배정 · 내보내기). 그림을 설명서에 넣는 것은 정식 업데이트 때다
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
  { name: "admin-roles", user: "dev.admin", path: "/admin?tab=access&sub=roles", marks: [id("admin-tab-access"), id("access-sub-roles")] },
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
async function shootForApp(page, scene) {
  const { name = scene.name, clip, clipTo, height } = scene.app;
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
  }, { user: scene.user });
  if (scene.sampleBatch) await context.route("**/api/admin/batch-runs", (route) => route.fulfill({ json: SAMPLE_BATCH_RUNS }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  try {
    await page.goto(BASE + scene.path, { waitUntil: "networkidle" });
    // Next dev 표시(N)는 시스템 설명서 그림에도 찍히면 안 된다
    await page.addStyleTag({ content: APP_MANUAL ? APP_HIDE_CSS : "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(600);
    if (scene.prep) {
      await scene.prep(page);
      await page.waitForTimeout(600);
    }
    // 마우스가 남긴 호버 표시가 그림에 찍히지 않게 구석으로 치운다
    if (!scene.keepMouse) await page.mouse.move(viewport.width - 2, viewport.height - 2);
    await page.waitForTimeout(200);
    if (APP_MANUAL) {
      await shootForApp(page, scene);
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
