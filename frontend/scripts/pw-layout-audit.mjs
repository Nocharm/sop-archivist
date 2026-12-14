// 배치 감사(Playwright + 시스템 Chrome) - 좁은/넓은 창에서 화면이 무너지는지 숫자로 잰다. 화면 검토 반영 작업의 회귀 가드.
// 전제: reset_db → seed_v2_demo(= DS=demo, 합성 묶음 둘)를 돌린 DB로 backend(DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin), frontend를 띄운다.
//   DB를 바꾸지 않는다(읽기만 한다). 극단 자료(긴 문서 · 넓은 표)는 그 화면을 만드는 모듈이 시드와 항목을 함께 더한다.
// 실행(frontend/ 에서): ONLY=X0 WIDTHS=1080,1920 LANGS=ko,en THEMES=light,dark BASE_URL=http://localhost:3777 node scripts/pw-layout-audit.mjs
//   실패가 하나라도 있으면 종료 코드 1, 실패 화면은 ../.shots/layout-<id>[-<경로 이름>]-<width>[-<lang>-<theme>].png (기본 ko·light는 접미 없음)
// env: DS(기본 demo) · ONLY(항목 id, 쉼표) · WIDTHS(기본은 항목마다 views) · LANGS(기본 ko) · THEMES(기본 light) · BASE_URL(기본 3777) · CHROME_PATH
// 창 폭 다섯(사용자 결정 2026-12-05 D1 · D2 - 경계는 src/lib/width-stage.ts): 1080(최소 · 좁은 모드) · 1280(기본의 시작) · 1728(16") · 1920(24") · 2560(최대, 2240부터 글자 한 단계)
// A3만 2880(본문이 2560px에서 멈추는지 보는 폭)을 하나 더 잰다.
// 창 높이: 1080→720, 1280→800, 1728→1117, 1920→1080, 2560→1440, 2880→1620, 그 밖은 900. (pw-overlap-audit는 모든 너비에 900 — 여기는 너비별로 다르다)
//
// 항목 등록 형식(뒤 작업은 AUDIT_ENTRIES에 더하기만 한다):
//   { id: "A1", ds: "demo", user: "qa.member", path: (ids) => string | Item[], views: VIEWS,
//     open?: async (page) => void, measure: async (page) => number | boolean, expect: (value) => boolean, note: string }
//   path가 배열이면 항목마다 한 번씩 잰다(Item = 주소 문자열 또는 { url, user }). 주소는 BASE_URL 뒤에 붙는다.
//   open은 주소로 들어가 화면이 선 뒤(networkidle + 안정화 0.8초)에 불린다. measure 값이 expect를 통과하지 못하면 FAIL.
//
// ids 지도 모양(Bundle 목록 API를 훑어 만든다): { bundles: number[] }  // qa.member에게 보이는 묶음 id(작은 것부터)
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, request as pwRequest } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE_URL ?? "http://localhost:3777";
const SHOTS = resolve(process.cwd(), "../.shots");
const DS = process.env.DS ?? "demo";
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
const widthsOverride = process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : null;
const langs = (process.env.LANGS ?? "ko").split(",");
const themes = (process.env.THEMES ?? "light").split(",");
const SETTLE_MS = 800;
const T = 20000;
const VIEWS = [1080, 1280, 1728, 1920, 2560]; // src/lib/width-stage.ts의 경계(1080 · 1280 · 2240 · 2560)를 양쪽에서 밟는 다섯 폭
const HEIGHTS = { 1080: 720, 1120: 800, 1280: 800, 1440: 900, 1728: 1117, 1920: 1080, 2560: 1440, 2880: 1620 };

mkdirSync(SHOTS, { recursive: true });

// ---------- 공통 측정 도우미 ----------

// 표 한 개(data-testid)의 가장 큰 행 높이(px)
export async function maxRowHeight(page, tableTestId) {
  return page.locator(`[data-testid="${tableTestId}"]`).first().evaluate((table) => {
    const rows = [...table.querySelectorAll("tr, [role=row]")];
    return Math.round(Math.max(0, ...rows.map((row) => row.getBoundingClientRect().height)));
  });
}

// 선택자가 가리키는 첫 요소가 가로로 넘치는가(scrollWidth > clientWidth + 1). "html"이면 문서 전체
export async function overflowsX(page, selector) {
  return page.locator(selector).first().evaluate((el) => el.scrollWidth > el.clientWidth + 1);
}

export async function widthOf(page, selector) {
  return page.locator(selector).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
}

// 요소 상자가 창 안에 완전히 들어오는가
export async function isInViewport(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
  });
}

// ---------- 항목 ----------

const MEMBER = "qa.member";
const ADMIN_TABS = ["access", "directory", "batch", "ai", "picklists"];
const BUNDLE_TAILS = ["", "/assign", "/export"];
const PLAIN_SCENES = ["/", "/manual", "/account"];

const AUDIT_ENTRIES = [
  {
    // X0: 어느 화면에서도 문서가 가로로 넘치지 않는다(가로 스크롤이 생기지 않는다)
    id: "X0", ds: "demo", user: MEMBER, views: VIEWS,
    path: (ids) => [
      ...PLAIN_SCENES,
      ...ids.bundles.flatMap((id) => BUNDLE_TAILS.map((tail) => `/bundles/${id}${tail}`)),
      { url: "/", user: "dev.admin" },
      ...ADMIN_TABS.map((tab) => ({ url: `/admin?tab=${tab}`, user: "dev.admin" })),
    ],
    measure: (page) => overflowsX(page, "html"),
    expect: (value) => value === false,
    note: "document does not overflow horizontally on any scene",
  },
  {
    // B2: 묶음 머리 줄의 Members 단추는 창 안에 있다(좁은 창에서 밀려 나가지 않는다) - 좁은 창(1280 아래)은 Members를 제목 판으로 옮기고 ⋯ 단추를 둔다, 그 단추가 창 안에 있다
    id: "B2", ds: "demo", user: MEMBER, views: VIEWS,
    path: (ids) => ids.bundles.map((id) => `/bundles/${id}`),
    measure: (page) => isInViewport(page, '[data-testid="bundle-members"], [data-testid="top-bar-more"]'),
    expect: (value) => value === true,
    note: "the Members button (or the narrow window's More button) of the bundle head stays inside the viewport",
  },
  {
    // X1: 상단 막대의 언어 단추(맨 오른쪽)가 창 안에 있다 - 1080에서 EN | KO가 잘리던 자리
    id: "X1", ds: "demo", user: MEMBER, views: VIEWS,
    path: (ids) => ["/", ...ids.bundles.flatMap((id) => BUNDLE_TAILS.map((tail) => `/bundles/${id}${tail}`))],
    measure: (page) => isInViewport(page, '[data-testid="top-bar-lang"]'),
    expect: (value) => value === true,
    note: "the language toggle of the top bar stays inside the viewport",
  },
  {
    // A1: Assign 배치 B - As-is · To-be Tree와 오른쪽 칸이 겹치지 않고 나란하며 오른쪽 칸(판단 단추까지)이 창 안에 있다
    id: "A1", ds: "demo", user: MEMBER, views: VIEWS,
    path: (ids) => ids.bundles.map((id) => `/bundles/${id}/assign`),
    open: (page) => page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T }),
    measure: (page) =>
      page.evaluate(() => {
        const box = (testId) => document.querySelector(`[data-testid="${testId}"]`)?.getBoundingClientRect();
        const [asis, tobe, panel, actions] = ["assign-asis", "assign-tobe", "assign-panel", "assign-actions"].map(box);
        if (!asis || !tobe || !panel || !actions) return { missing: true };
        return {
          inOrder: asis.right <= tobe.left + 1 && tobe.right <= panel.left + 1,
          inView: panel.right <= window.innerWidth + 1 && actions.bottom <= window.innerHeight + 1,
          asis: Math.round(asis.width), tobe: Math.round(tobe.width), panel: Math.round(panel.width),
        };
      }),
    expect: (value) => value.inOrder === true && value.inView === true && value.asis >= 240 && value.tobe >= 240 && value.panel >= 320,
    note: "both Trees and the right column stand side by side, each at least its minimum width, with the decision buttons inside the viewport",
  },
  {
    // A2: 진행 띠를 걷고(사용자 결정 2026-12-11 Q1) 진행 막대 · 거름은 As-is Tree 머리, 숨은 줄 · 되돌리기는 찾기 줄 끝 - 두 줄 모두 한 줄을 지킨다(좁은 창에서는 막대를 접는다)
    id: "A2", ds: "demo", user: MEMBER, views: VIEWS,
    path: (ids) => ids.bundles.map((id) => `/bundles/${id}/assign`),
    open: (page) => page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T }),
    measure: (page) =>
      page.evaluate(() => ({
        head: Math.round(document.querySelector('[data-testid="assign-asis"] .asg-col-head')?.getBoundingClientRect().height ?? 0),
        sbar: Math.round(document.querySelector(".asg-sbar")?.getBoundingClientRect().height ?? 0),
      })),
    expect: (value) => value.head > 0 && value.head <= 48 && value.sbar > 0 && value.sbar <= 44,
    note: "the As-is Tree head (progress · filters) and the find bar (hidden lines · undo) each stay on one row",
  },
  {
    // A3: 본문은 2560px에서 멈추고 그보다 넓은 자리에서는 가운데에 선다(D1) - 그 아래에서는 옆 여백 없이 자리를 채운다.
    // 다섯 폭에서는 본문 자리(창 - 레일)가 2560px을 넘지 않아 "멈춘다"를 볼 수 없다 - 2880 창을 하나 더해 실제로 멈추고 양옆 여백이 같은지 본다
    id: "A3", ds: "demo", user: MEMBER, views: [...VIEWS, 2880],
    path: (ids) => ids.bundles.slice(0, 1).map((id) => `/bundles/${id}/assign`),
    open: (page) => page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T }),
    measure: (page) =>
      page.evaluate(() => {
        const wrap = document.querySelector('.page-wrap[data-width="desk"]');
        const board = document.querySelector('[data-testid="assign-board"]');
        const outer = wrap?.parentElement;
        if (!wrap || !board || !outer) return { missing: true };
        // 바깥 자리는 스크롤바를 뺀 안쪽 폭으로 잰다
        const [box, outerBox] = [wrap.getBoundingClientRect(), outer.getBoundingClientRect()];
        const outerLeft = outerBox.left + outer.clientLeft;
        return {
          room: outer.clientWidth,
          width: Math.round(box.width),
          board: Math.round(board.getBoundingClientRect().width),
          left: Math.round(box.left - outerLeft),
          right: Math.round(outerLeft + outer.clientWidth - box.right),
        };
      }),
    expect: (value) => value.board <= 2560 && Math.abs(value.left - value.right) <= 2 && (value.room <= 2560 ? Math.abs(value.width - value.room) <= 1 : value.width === 2560 && value.left > 0),
    note: "the Assign page fills its room up to 2560px, then stops there and stands in the middle",
  },
];

// ---------- ids 지도 ----------

async function loadIds() {
  const api = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { "X-Dev-User": MEMBER } });
  const response = await api.get("/api/bundles");
  if (!response.ok()) throw new Error(`GET /api/bundles -> ${response.status()}`);
  const bundles = await response.json();
  await api.dispose();
  return { bundles: bundles.map((bundle) => bundle.id).sort((a, b) => a - b) };
}

function checkIds(ids) {
  if (ids.bundles.length === 0) throw new Error("seed data not found (no bundle for qa.member) - run scripts.reset_db and scripts.seed_v2_demo on this DB first");
}

// ---------- 실행 ----------

const slug = (url) => url.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "home";

async function main() {
  const ids = await loadIds();
  checkIds(ids);
  const entries = AUDIT_ENTRIES.filter((entry) => entry.ds === DS && (!only || only.includes(entry.id)));
  if (entries.length === 0) throw new Error(`no audit entry for DS=${DS}${only ? ` ONLY=${only}` : ""}`);
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const contexts = new Map();
  const getContext = async (user, width, lang, theme) => {
    const key = `${user}|${width}|${lang}|${theme}`;
    if (!contexts.has(key)) {
      const ctx = await browser.newContext({ viewport: { width, height: HEIGHTS[width] ?? 900 }, deviceScaleFactor: 1 });
      await ctx.addInitScript((init) => {
        if (location.protocol === "about:") return;
        localStorage.setItem("sopa.devUser", init.user);
        localStorage.setItem("sopa.lang", init.lang);
        localStorage.setItem("sopa.theme", init.theme);
        localStorage.setItem("sopa.practice.seen", "1"); // Assign 첫 진입의 연습 권하기 창을 띄우지 않는다
      }, { user, lang, theme });
      contexts.set(key, ctx);
    }
    return contexts.get(key);
  };
  let problems = 0;
  let runs = 0;
  let skips = 0;
  for (const entry of entries) {
    const raw = entry.path(ids);
    const items = (Array.isArray(raw) ? raw : [raw]).map((item) => (typeof item === "string" ? { url: item, user: entry.user } : item));
    for (const width of widthsOverride ?? entry.views) {
      for (const lang of langs) {
        for (const theme of themes) {
          for (const item of items) {
            const ctx = await getContext(item.user, width, lang, theme);
            const page = await ctx.newPage();
            const tag = `${entry.id} ${width} ${lang} ${theme} ${item.url}`;
            runs += 1;
            let failure = null;
            let skipped = null;
            try {
              await page.goto(`${BASE}${item.url}`, { timeout: T });
              await page.waitForLoadState("networkidle", { timeout: T }).catch(() => {});
              await page.waitForTimeout(SETTLE_MS);
              if (entry.open) await entry.open(page);
              // 연 주소도 넘긴다 - 화면이 쿼리를 지운 뒤에도 항목이 처음 연 주소를 알게
              const value = await entry.measure(page, item.url);
              if (value !== null && typeof value === "object" && typeof value.skip === "string") skipped = value.skip;
              else if (!entry.expect(value)) failure = `measured ${JSON.stringify(value)} (${entry.note})`;
            } catch (err) {
              failure = `error: ${String(err).split("\n")[0]}`;
            }
            if (failure) {
              problems += 1;
              console.log(`FAIL  ${tag} ${failure}`);
              const suffix = `${items.length > 1 ? `-${slug(item.url)}${item.user === entry.user ? "" : `-${item.user}`}` : ""}-${width}${lang === "ko" && theme === "light" ? "" : `-${lang}-${theme}`}`;
              await page.screenshot({ path: resolve(SHOTS, `layout-${entry.id}${suffix}.png`) }).catch(() => {});
            } else if (skipped !== null) {
              skips += 1;
              console.log(`skip  ${tag} ${skipped}`);
            } else {
              console.log(`ok    ${tag}`);
            }
            await page.close();
          }
        }
      }
    }
  }
  await browser.close();
  console.log(problems === 0 ? `\nALL PASS (${runs - skips} runs${skips ? `, ${skips} skipped` : ""})` : `\n${problems} problem(s) in ${runs} runs`);
  process.exit(problems === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(String(err));
  process.exit(1);
});
