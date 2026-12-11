// Shared parts of the screen smoke: settings, check/runStep, browser, helpers used by more than one screen, and the setup step.
// Screen steps live in ./<screen>.mjs; the runner is ../pw-smoke-sop.mjs.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";


export const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = resolve(SCRIPT_DIR, "../../../backend");
export const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const BASE = process.env.BASE_URL ?? "http://localhost:3777";
export const SHOT_DIR = resolve(SCRIPT_DIR, "../../../.shots");
export const T = 15000;
// 지난 실행에서 실패한 단계 이름(.dev/는 git 밖) - ONLY_FAILED=1이면 그 단계만 다시 돈다.
// 하나 고치고 화면 전체를 다시 돌지 않게(2026-11-20~22 세션 기록: 스모크가 도구 시간의 38%, 실패 뒤 다시 돌기가 잦았다)
export const FAILED_FILE = resolve(SCRIPT_DIR, "../../../.dev/smoke-failed.txt");
const ONLY_FAILED = process.env.ONLY_FAILED === "1";

function readFailedSteps() {
  return existsSync(FAILED_FILE) ? readFileSync(FAILED_FILE, "utf8").split("\n").map((line) => line.trim()).filter(Boolean) : [];
}

function readOnly() {
  if (!ONLY_FAILED) return (process.env.ONLY ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  const steps = readFailedSteps();
  if (steps.length === 0) {
    console.error(`ONLY_FAILED=1 but ${FAILED_FILE} lists no failed step (the last runs passed). Run the screen you changed instead: QUIET=1 ONLY="<screen>:" node scripts/pw-smoke-sop.mjs`);
    process.exit(2);
  }
  return steps;
}

export const ONLY = readOnly();

// 전부 돌리는 것은 정식 업데이트 전 · 공용 부품을 고쳤을 때만(사용자 결정 2026-11-16) - 규칙만으로는 ONLY 없는 실행이 이어져(11-20~22 세션 217번 중 71번) 실행기가 막는다
if (ONLY.length === 0 && process.env.FULL !== "1") {
  console.error(
    'Pick what to run. One screen changed: QUIET=1 ONLY="<screen>:" (bundles:). ' +
      "Before dev→main, or after changing parts several screens share (common components, API layer, this runner): FULL=1.",
  );
  process.exit(2);
}
// 시안의 모든 수치는 1248 × 720 프레임 기준이다(디자인 문서 15절)
export const VIEWPORT = { width: 1248, height: 720 };

mkdirSync(SHOT_DIR, { recursive: true });

// backend 파이썬 찾기는 부작용 없는 모듈에 둔다(pw-manual-shots도 가져온다)
export { findBackendPython } from "./backend-python.mjs";

// 시드 지문 - scripts/dev-worktree.sh가 DB를 시드 스냅숏으로 되돌릴 때마다 묶음별 "updated_at#revision"을 여기에 적는다(.dev/는 git 밖).
// 묶음 아래의 쓰기는 모두 bundles.revision을 올린다 - revision이 그대로면 그 묶음은 시드 그대로다
const SEED_FINGERPRINT = resolve(SCRIPT_DIR, "../../../.dev/seed-fingerprint.json");

/** 스모크는 시드 직후 DB를 전제한다 - 되돌린 뒤 무엇이든(앞선 스모크 · 화면 확인) 묶음을 바꿨으면 몇 분 뒤 거짓 실패 대신 처음에 멈춘다(B1 · B4에서 두 번, 2026-11-20).
 *  지문이 없거나(스크립트 없이 손으로 띄운 DB) 다른 BASE_URL의 지문이면 검사하지 않는다 */
export async function checkSeedFingerprint() {
  if (!existsSync(SEED_FINGERPRINT)) return;
  const saved = JSON.parse(readFileSync(SEED_FINGERPRINT, "utf8"));
  if (saved.base !== BASE) return;
  if (process.env.DIRTY_DB_OK === "1") {
    console.log("note: DIRTY_DB_OK=1 - running on a DB changed since the last seed reset");
    return;
  }
  const getJson = async (path) => {
    const response = await fetch(`${BASE}/api${path}`, { headers: { "X-Dev-User": "qa.member" } });
    if (!response.ok) throw new Error(`seed check: GET ${BASE}/api${path} → ${response.status}`);
    return response.json();
  };
  const now = {};
  for (const row of await getJson("/bundles")) {
    const bundle = await getJson(`/bundles/${row.id}`);
    now[bundle.code] = `${bundle.updated_at}#${bundle.revision}`;
  }
  const changed = [...new Set([...Object.keys(saved.bundles), ...Object.keys(now)])].filter((code) => saved.bundles[code] !== now[code]);
  if (changed.length === 0) return;
  console.error(
    `The DB is no longer the fresh seed - changed since the last reset: ${changed.join(", ")}.\n` +
      "Fix: run scripts/dev-worktree.sh reset at the worktree root, then run the smoke again. To run on this DB anyway (e.g. re-running one step you are writing): DIRTY_DB_OK=1",
  );
  process.exit(2);
}

export const QUIET = process.env.QUIET === "1";
// 묶음 id를 잡아 두는 단계 - 뒤 단계가 모두 여기에 기댄다
export const SETUP_STEP = "bundle list";
export let failures = 0;
export let passes = 0;
let currentStep = null;
const ranSteps = new Set();
const failedSteps = new Set();
export const check = (name, ok, detail = "") => {
  if (ok) passes += 1;
  else {
    failures += 1;
    if (currentStep) failedSteps.add(currentStep);
  }
  if (ok && QUIET) return;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${String(detail).replace(/\s+/g, " ").trim()}` : ""}`);
};

export const browser = await chromium.launch({ executablePath: CHROME, headless: true });

/** devUser - 이 단계가 로그인한 dev 사용자(시드의 owner가 기본). allowConsoleErrors - 일부러 거절(403 · 404)을 보는 단계는 콘솔 오류를 세지 않는다.
 *  expectedFailedRequests - 단계가 일부러 부르는 거절 요청만 콘솔 오류에서 뺀다(나머지 오류는 그대로 센다): [{ method, path: RegExp, status, count }].
 *  그 요청이 정확히 count번 거절됐는지도 확인한다 - 거절이 사라지거나 늘면 실패다 */
export async function runStep(name, { devUser = "qa.member", storage = {}, showPracticeInvite = false, allowConsoleErrors = false, expectedFailedRequests = [] } = {}, run) {
  // ONLY_FAILED는 적어 둔 이름 그대로만 - 조각 맞추기면 이름이 겹치는 다른 단계까지 돈다
  const picked = ONLY_FAILED ? ONLY.includes(name) : ONLY.some((part) => name.includes(part));
  if (ONLY.length > 0 && name !== SETUP_STEP && !picked) return;
  if (!QUIET) console.log(`\n# ${name}`);
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2 });
  await ctx.addInitScript(
    ({ loginId, extra }) => {
      if (location.protocol === "about:") return;
      if (!window.localStorage.getItem("sopa.devUser")) window.localStorage.setItem("sopa.devUser", loginId);
      for (const [key, value] of Object.entries(extra)) {
        if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value);
      }
    },
    // Assign 첫 진입의 연습 권하기 창은 본 것으로 - 그 창을 보는 단계(smoke/practice.mjs)만 showPracticeInvite로 푼다
    { loginId: devUser, extra: { ...(showPracticeInvite ? {} : { "sopa.practice.seen": "1" }), ...storage } },
  );
  const page = await ctx.newPage();
  const consoleErrors = [];
  // 개발 서버 전용 잡음 - 옛 주소를 넘기는 서버 컴포넌트(redirect)의 실행 시간을 React 개발 도구가 재다가 가끔 음수 시각으로 실패한다.
  // 빌드한 앱에는 없는 측정이라 화면 오류로 세지 않는다
  const isDevTimingNoise = (text) => text.includes("Failed to execute 'measure' on 'Performance'");
  // 일부러 부른 거절 요청 - 브라우저가 "Failed to load resource: … status of 409" 한 줄을 콘솔에 남긴다(주소는 메시지 위치에 있다)
  const failedSeen = expectedFailedRequests.map(() => 0);
  const findExpected = (url, status) =>
    expectedFailedRequests.findIndex((expected) => expected.status === status && expected.path.test(new URL(url, BASE).pathname));
  page.on("response", (response) => {
    const index = findExpected(response.url(), response.status());
    if (index >= 0 && response.request().method() === expectedFailedRequests[index].method) failedSeen[index] += 1;
  });
  const isExpectedFailure = (msg) => {
    const status = Number(/status of (\d{3})/.exec(msg.text())?.[1]);
    return msg.text().startsWith("Failed to load resource") && findExpected(msg.location().url ?? "", status) >= 0;
  };
  page.on("console", (msg) => {
    if (msg.type() === "error" && !isDevTimingNoise(msg.text()) && !isExpectedFailure(msg)) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    if (!isDevTimingNoise(String(err))) consoleErrors.push(String(err));
  });
  currentStep = name;
  ranSteps.add(name);
  try {
    await run({ page, takeShot: (file) => page.screenshot({ path: resolve(SHOT_DIR, file) }) });
    if (!allowConsoleErrors) check(`${name}: no console errors`, consoleErrors.length === 0, consoleErrors.join(" | "));
    expectedFailedRequests.forEach((expected, index) => {
      const label = `${expected.method} ${expected.path} → ${expected.status}`;
      check(`${name}: the deliberate refusal happened ${expected.count} time(s) (${label})`, failedSeen[index] === expected.count, String(failedSeen[index]));
    });
  } catch (err) {
    check(`${name}: completed`, false, err instanceof Error ? err.message : String(err));
  } finally {
    currentStep = null;
    await ctx.close();
  }
}

/** 실패한 단계 이름을 적는다 - 이번에 돈 단계는 결과로 바꾸고, 돌지 않은 단계의 지난 실패는 남긴다(다른 화면을 ONLY로 돌려도 지워지지 않게).
 *  ONLY_FAILED 실행은 적힌 이름을 모두 찾아봤으니 맞는 단계가 없던 이름(이름을 바꾼 단계)도 지운다 */
export function saveFailedSteps() {
  const earlier = ONLY_FAILED ? [] : readFailedSteps().filter((step) => !ranSteps.has(step));
  const steps = [...earlier, ...failedSteps];
  if (steps.length === 0) {
    rmSync(FAILED_FILE, { force: true });
    return;
  }
  mkdirSync(dirname(FAILED_FILE), { recursive: true });
  writeFileSync(FAILED_FILE, `${steps.join("\n")}\n`);
  const what = failedSteps.size > 0 ? `${failedSteps.size} failed step(s) saved` : `${earlier.length} step(s) that failed in an earlier run (not run this time) are still listed`;
  console.log(`\n${what} in ${FAILED_FILE}. After fixing: scripts/dev-worktree.sh reset (from the repo root), then QUIET=1 ONLY_FAILED=1 node scripts/pw-smoke-sop.mjs`);
}

export const wait = (page, testId) => page.locator(`[data-testid="${testId}"]`).first().waitFor({ timeout: T });
export const getText = (page, testId) => page.locator(`[data-testid="${testId}"]`).first().innerText();
export const getBox = (page, testId) => page.locator(`[data-testid="${testId}"]`).first().boundingBox();
export const readStyle = (locator, prop) => locator.evaluate((el, name) => getComputedStyle(el)[name], prop);
/** API를 그 dev 사용자로 부른다(화면을 거치지 않는 확인 · 뒷정리) */
export const callApi = (page, method, path, { devUser = "qa.member", data } = {}) =>
  page.request.fetch(`${BASE}/api${path}`, { method, headers: { "X-Dev-User": devUser }, data });

// --- 시나리오 ---

// 시드 묶음 둘(scripts.seed_v2_demo DEMO_BUNDLES) - 첫 단계가 찾아 두고 뒤 단계들이 쓴다
export const SEED_KO_TITLE = "SYNTHETIC 원심분리기 재구성";
export const SEED_EN_TITLE = "SYNTHETIC Balance restructuring";
export let koBundleId = null;
export let enBundleId = null;

// Setup step: finds the seed bundles every screen uses (always runs, even with ONLY).
export async function runSetup() {

await runStep("bundle list", {}, async ({ page, takeShot }) => {
  await page.goto(`${BASE}/`);
  await page.locator('[data-testid^="bundles-row-"]').first().waitFor({ timeout: T });
  const rows = page.locator('[data-testid^="bundles-row-"]');
  check("the two seeded bundles are listed", (await rows.count()) === 2, String(await rows.count()));
  const readId = async (title) => Number((await page.locator('[data-testid^="bundles-row-"]', { hasText: title }).getAttribute("data-testid")).replace("bundles-row-", ""));
  // ONLY로 고른 단계도 쓰니 이 단계에서 잡는다
  koBundleId = await readId(SEED_KO_TITLE);
  enBundleId = await readId(SEED_EN_TITLE);
  check("each row shows its output language", (await getText(page, `bundles-lang-${koBundleId}`)) === "Korean" && (await getText(page, `bundles-lang-${enBundleId}`)) === "English");
  check("the owner's role is shown", (await getText(page, `bundles-row-${koBundleId}`)).includes("Owner"), await getText(page, `bundles-row-${koBundleId}`));
  check("the code is shown before the title", /^BND-\d{4}$/.test((await getText(page, `bundles-code-${koBundleId}`)).trim()), await getText(page, `bundles-code-${koBundleId}`));
  check("no stage strip outside a bundle", (await page.locator('[data-testid="stage-nav"]').count()) === 0);
  check("the top bar shows the version", /^v\d+\.\d+\.\d+$/.test((await getText(page, "top-bar-version")).trim()), await getText(page, "top-bar-version"));
  await takeShot("bundle-list.png");
});
}
