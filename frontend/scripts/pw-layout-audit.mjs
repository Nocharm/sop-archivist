// 배치 감사(Playwright + 시스템 Chrome) - 극단 자료·좁은/넓은 창에서 화면이 무너지는지 숫자로 잰다. 화면 검토 반영 작업의 회귀 가드.
// 전제: reset_db → seed_sop_demo(= DS=mid) → seed_sop_worst(= DS=worst)를 같은 DB에 돌린 뒤 그 DB로 backend, frontend를 띄운다(보통 8787/3787).
//   DB를 바꾸지 않는다(읽기만 한다). 극단 자료 만드는 법: docs/lessons/browser-verification.md "⚠️ 함정" 9번.
// 실행(frontend/ 에서): DS=worst|mid ONLY=X0,A1 WIDTHS=1120,1920 LANGS=ko,en THEMES=light,dark BASE_URL=http://localhost:3787 node scripts/pw-layout-audit.mjs
//   실패가 하나라도 있으면 종료 코드 1, 실패 화면은 ../.shots/layout-<id>[-<경로 이름>]-<width>[-<lang>-<theme>].png (기본 ko·light는 접미 없음)
// env: DS(기본 worst) · ONLY(항목 id, 쉼표) · WIDTHS(기본은 항목마다 views) · LANGS(기본 ko) · THEMES(기본 light) · BASE_URL(기본 3787) · CHROME_PATH
// 창 높이: 1120→800, 1440→900, 1920→1080, 2560→1440, 그 밖은 900. (pw-overlap-audit는 모든 너비에 900 — 여기는 너비별로 다르다)
//
// 항목 등록 형식(뒤 작업은 AUDIT_ENTRIES에 더하기만 한다):
//   { id: "A1", ds: "worst" | "mid", user: "qa.member", path: (ids) => string | Item[], views: [1120, 1920],
//     open?: async (page) => void, measure: async (page) => number | boolean, expect: (value) => boolean, note: string }
//   path가 배열이면 항목마다 한 번씩 잰다(Item = 주소 문자열 또는 { url, user }). 주소는 BASE_URL 뒤에 붙는다.
//   open은 주소로 들어가 화면이 선 뒤(networkidle + 안정화 0.8초)에 불린다. measure 값이 expect를 통과하지 못하면 FAIL.
//
// ids 지도 모양(seed가 만든 제목 접두로 Bundle 목록 API와 문서 목록 API를 훑어 만든다):
//   {
//     mid:   { 1..5: 데모 묶음 id }                 // "SYNTHETIC 1 …" ~ "SYNTHETIC 4 …"(쪼개기 직후·분류 절반·검토 대기·AI 제안) · 5 지도용 UV 분광광도계
//                                                  // (데모 6 문서 관리는 prod.member 혼자라 qa.member 목록에 없다)
//     w:     { 1..7: 극단 묶음 id }                 // W1 worst · W2 in-review · W3 returned · W4 done · W5 reopened · W6 ready · W7 empty
//     m:     { 1..8: 지도용 묶음 id }               // "SYNTHETIC M1 map" ~ "M8" — qa.member가 구성원인 M1~M5만 값이 있다(M6~M8은 prod.member 혼자)
//     light: number[]                              // 위 mid·w·m 말고 qa.member에게 보이는 나머지 36개(극단 제목 11 + "SYNTHETIC light NN" 25)
//     docs:  { big, tables, longName, longNameEn, pdf, failed, captions }   // W1의 문서 id — 372 Unit 문서 · 14열 표+120행 표 문서 · 이름 246자 ko · 255자 en · 6쪽 PDF · 거절된 docx · 18열 표+600자 칸 표 캡션 문서
//   }
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, request as pwRequest } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE_URL ?? "http://localhost:3787";
const SHOTS = resolve(process.cwd(), "../.shots");
const DS = process.env.DS ?? "worst";
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
const widthsOverride = process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : null;
const langs = (process.env.LANGS ?? "ko").split(",");
const themes = (process.env.THEMES ?? "light").split(",");
const SETTLE_MS = 800;
const T = 20000;
const HEIGHTS = { 1120: 800, 1440: 900, 1920: 1080, 2560: 1440 };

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
const ADMIN_TABS = ["access", "directory", "batch", "ai", "bundles", "guidelines", "phrases", "outline"];

// X0: 어느 화면에서도 문서가 가로로 넘치지 않는다(가로 스크롤이 생기지 않는다)
const sceneUrls = (bundle) => ["", "/documents", "/assign?edit=first", "/assign", "/order", "/outputs", "/history"].map((tail) => `/bundles/${bundle}${tail}`);
const PLAIN_SCENES = ["/", "/manual", "/account"];
// C3: 분류 절반 묶음의 첫 SOP(SOP-CF)를 펼친 칸 상태 표의 높이 - 1920에서 잰 339px(en · ko, 2026-11-17)에 글꼴 차이 여유 21px
const C3_MAX_HEIGHT = 360;
const AUDIT_ENTRIES = [
  {
    id: "X0", ds: "mid", user: MEMBER, views: [1120, 1920],
    path: (ids) => [
      ...PLAIN_SCENES,
      ...[1, 2, 3, 4].flatMap((n) => sceneUrls(ids.mid[n])),
      { url: "/", user: "dev.admin" },
      ...ADMIN_TABS.map((tab) => ({ url: `/admin?tab=${tab}`, user: "dev.admin" })),
    ],
    measure: (page) => overflowsX(page, "html"),
    expect: (value) => value === false,
    note: "document does not overflow horizontally on any scene",
  },
  {
    id: "X0", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => [
      ...PLAIN_SCENES,
      ...[1, 2, 3, 4, 5, 6, 7].flatMap((n) => sceneUrls(ids.w[n])),
      ...ids.light.slice(0, 4).map((id) => `/bundles/${id}`),
      { url: "/", user: "dev.admin" },
      ...ADMIN_TABS.map((tab) => ({ url: `/admin?tab=${tab}`, user: "dev.admin" })),
    ],
    measure: (page) => overflowsX(page, "html"),
    expect: (value) => value === false,
    note: "document does not overflow horizontally on any scene",
  },
  // ---- Task 2: 관리 목록·History 표 줄 높이 ----
  {
    id: "A5", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=bundles",
    measure: async (page) => {
      const frameOverflows = await page.locator('[data-testid="admin-bundles-list"]').first().evaluate((table) => {
        const frame = table.parentElement;
        return frame.scrollWidth > frame.clientWidth + 1;
      });
      const button = page.locator('[data-testid^="admin-bundle-members-"]').first();
      await button.locator("xpath=ancestor::tr").hover();
      const inView = await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= window.innerWidth;
      });
      return { frameOverflows, inView };
    },
    expect: (value) => value.frameOverflows === false && value.inView === true,
    note: "bundle table stays inside its frame; members button inside viewport on row hover",
  },
  {
    id: "A6", ds: "worst", user: "dev.admin", views: [1120, 1920],
    path: () => "/admin?tab=access",
    open: async (page) => {
      await page.getByTestId("access-sub-grants").click();
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.locator('[data-testid^="grant-row-"]').evaluateAll((rows) => {
      const heights = rows.map((row) => row.getBoundingClientRect().height).sort((a, b) => a - b);
      return Math.round(heights[Math.floor(heights.length / 2)] ?? 0);
    }),
    expect: (value) => value > 0 && value <= 56,
    note: "grants-table row height median <= 56px",
  },
  {
    id: "A7", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=guidelines",
    measure: (page) => maxRowHeight(page, "guideline-versions"),
    expect: (value) => value > 0 && value <= 80,
    note: "guideline-versions largest row <= 80px",
  },
  {
    id: "A8", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=access",
    open: async (page) => {
      await page.getByTestId("access-sub-audit").click();
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => maxRowHeight(page, "audit-table"),
    expect: (value) => value > 0 && value <= 56,
    note: "audit-table largest row <= 56px",
  },
  {
    id: "A9", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/history`,
    measure: (page) => maxRowHeight(page, "history-list"),
    expect: (value) => value > 0 && value <= 60,
    note: "history-list largest row <= 60px",
  },
  {
    id: "A11", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=access",
    measure: (page) => page.locator('[data-testid^="role-row-"]').evaluateAll((rows) => Math.round(Math.max(0, ...rows.map((row) => row.getBoundingClientRect().height)))),
    expect: (value) => value > 0 && value <= 140,
    note: "role-row-* largest <= 140px",
  },
  {
    id: "C6", ds: "mid", user: MEMBER, views: [1440],
    path: () => "/",
    measure: (page) => page.locator('[data-testid^="bundles-row-"]').first().evaluate((row) => {
      const pill = row.querySelector("td:nth-child(2) .pill").getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return Math.round(Math.abs((pill.top + pill.bottom) / 2 - (box.top + box.bottom) / 2) * 10) / 10;
    }),
    expect: (value) => value <= 2,
    note: "status pill vertical centre within 2px of row centre",
  },
  {
    id: "A1", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/documents`,
    open: (page) => page.locator('[data-testid="tobe-list"] .doc-row[data-testid]').first().waitFor({ timeout: T }),
    measure: (page) => page.locator('[data-testid="tobe-list"]').evaluate((list) => {
      const box = list.getBoundingClientRect();
      const rows = [...list.querySelectorAll(".doc-row[data-testid]")];
      const inside = rows.every((row) => {
        const rect = row.getBoundingClientRect();
        return rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && row.scrollWidth <= row.clientWidth + 1;
      });
      const idW = Math.min(...rows.map((row) => row.querySelector(".doc-id").getBoundingClientRect().width));
      return { rows: rows.length, fits: rows.length > 0 && inside && box.right <= window.innerWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1, idW: Math.round(idW) };
    }),
    expect: (value) => value.fits && value.idW >= 172,
    note: "every tobe-list row stays inside the list frame without sideways scroll, and the identity column (--doc-id-w) is >= 172px - 14-char number one line from 166px (measured 2026-11-17)",
  },
  {
    id: "C3", ds: "mid", user: MEMBER, drafting: true, views: [1920],
    path: (ids) => `/bundles/${ids.mid[2]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid^="tobe-"][data-testid$="-toggle"]').first().click();
      await page.locator('[data-testid^="tobe-"][data-testid$="-slots"]').first().waitFor({ timeout: T });
      await page.waitForTimeout(500);
    },
    measure: (page) => page.locator('[data-testid^="tobe-"][data-testid$="-slots"]').first().evaluate((el) => ({
      columns: new Set([...el.querySelectorAll(".slot-col")].map((col) => Math.round(col.getBoundingClientRect().left))).size,
      height: Math.round(el.getBoundingClientRect().height),
    })),
    expect: (value) => value.columns === 2 && value.height > 0 && value.height <= C3_MAX_HEIGHT,
    note: `one expanded SOP's Sections table is two columns at 1920 and <= ${C3_MAX_HEIGHT}px tall (measured 339px, 2026-11-17)`,
  },
  {
    id: "Focus2", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=guidelines",
    open: async (page) => {
      const memo = page.locator('[data-testid^="guideline-note-"] [tabindex="0"]').filter({ hasText: /^[\s\S]{200,}$/ }).first();
      await memo.focus();
      await page.waitForTimeout(500);
    },
    measure: async (page) => {
      const tip = page.locator('[role="tooltip"]').first();
      return (await tip.count()) === 0 ? 0 : (await tip.innerText()).length;
    },
    expect: (value) => value >= 200,
    note: "focusing a guideline memo shows its full 200 characters in a tooltip",
  },
  // ---- Task 4: Split ----
  {
    id: "A2", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/assign?edit=${ids.docs.tables}`,
    measure: (page) => page.locator(".ptbl").first().evaluate((table) => {
      const widths = [...table.querySelectorAll("td")].map((td) => td.getBoundingClientRect().width);
      const wide = [...document.querySelectorAll(".ptbl")].sort((a, b) => b.rows[0].cells.length - a.rows[0].cells.length)[0];
      const wideWidths = [...wide.querySelectorAll("td")].map((td) => td.getBoundingClientRect().width);
      const overlaps = [...document.querySelectorAll(".cell-piece")].some((piece) => {
        const marks = piece.querySelector(".cell-marks");
        const text = piece.querySelector(":scope > p");
        if (!marks || !text || marks.children.length === 0) return false;
        const m = marks.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(text);
        return [...range.getClientRects()].some((r) => r.right > m.left + 0.5 && r.left < m.right && r.bottom > m.top && r.top < m.bottom);
      });
      return { minCell: Math.round(Math.min(...widths, ...wideWidths)), overlaps };
    }),
    expect: (value) => value.minCell >= 100 && value.overlaps === false,
    note: "narrowest table cell >= 100px and cell marks do not overlap cell text",
  },
  {
    id: "A3", ds: "worst", user: MEMBER, views: [1920],
    path: (ids) => `/bundles/${ids.w[1]}/assign?edit=${ids.docs.big}`,
    measure: (page) => page.evaluate(() => {
      const inspector = document.querySelector('[data-testid="assign-inspector"]').getBoundingClientRect().left;
      const rights = [...document.querySelectorAll(".pg")].map((pg) => pg.getBoundingClientRect().right);
      return { maxRight: Math.round(Math.max(...rights)), inspector: Math.round(inspector) };
    }),
    expect: (value) => value.maxRight <= value.inspector,
    note: "every .pg right edge <= assign-inspector left edge (the old edit address opens the document wide, in the one-document view)",
  },
  {
    id: "R8", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/assign?edit=${ids.docs.big}`,
    measure: (page) => page.evaluate(() => {
      const long = [...document.querySelectorAll(".strip > p")].find((p) => (p.textContent ?? "").length >= 1790);
      return long ? Math.round(long.getBoundingClientRect().width) : 0;
    }),
    expect: (value) => value >= 340,
    note: "1,800-character paragraph text box >= 340px wide at 1120",
  },
  // ---- Task 5: 결과물 A·B·C ----
  {
    id: "A4", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-a").click();
      await page.locator('[data-testid="output-a"] tbody tr').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: async (page) => {
      // 줄(tr)만 - 줄 번호 칸(output-a-row-no-*)도 같은 접두라 빼야 펼친 줄 하나만 커지는지 볼 수 있다
      const measureRows = () => page.locator('tr[data-testid^="output-a-row-"]').evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
      const frameOverflows = await page.locator('[data-testid="output-a"]').evaluate((table) => {
        const frame = table.parentElement;
        return frame.scrollWidth > frame.clientWidth + 1 || table.getBoundingClientRect().right > window.innerWidth + 1;
      });
      const maxRow = Math.max(...(await measureRows()));
      // 펼치기 단추가 있는 첫 줄을 눌러 그 줄만 커지는지 본다(단추 있는 줄이 하나도 없으면 expandOk=false)
      const rows = page.locator('tr[data-testid^="output-a-row-"]');
      // 6줄에서 잘린 글이 있는 줄 - 확정한 사람만 더 보이는 줄은 다른 칸이 더 높으면 커지지 않는다. 넓은 창에서는 첫 묶음에 없을 수 있어 이어 그린다
      const findClamped = () => rows.evaluateAll((els) => els.findIndex((row) => row.querySelector('[data-testid$="-expand"]') !== null && [...row.querySelectorAll(".clamp-6")].some((el) => el.scrollHeight > el.clientHeight + 1)));
      let withButton = await findClamped();
      for (let step = 0; step < 30 && withButton < 0 && (await page.locator('[data-testid="output-a-more"]').count()) > 0; step += 1) {
        await page.locator('[data-testid="output-a-more"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        withButton = await findClamped();
      }
      const before = await measureRows();
      let expandOk = false;
      if (withButton >= 0) {
        await rows.nth(withButton).locator('[data-testid$="-expand"]').first().click();
        await page.waitForTimeout(400);
        // 높은 창에서는 그 사이에 이어 그린 줄이 뒤에 붙는다 - 처음 잰 줄까지만 견준다
        const after = (await measureRows()).slice(0, before.length);
        expandOk = after.every((height, i) => (i === withButton ? height > before[i] : height === before[i]));
      }
      return { frameOverflows, maxRow, expandOk };
    },
    expect: (value) => value.frameOverflows === false && value.maxRow <= 220 && value.expandOk === true,
    note: "output-a inside its frame, largest row <= 220px, expand grows only that row",
  },
  {
    // 줄 끝 단추는 3단계(Order) 화면에만 있다 - 결과 화면의 C는 읽기 전용. 호버·포커스 때만 용지 바깥에 뜬다(1120 ⋯ 하나, 2560 한 줄 묶음)
    id: "C8", ds: "worst", user: MEMBER, drafting: true, views: [1120, 2560],
    path: (ids) => `/bundles/${ids.w[1]}/order`,
    open: async (page) => {
      await page.locator('[data-testid^="output-c-item-"]').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: async (page) => {
      // 2줄 이상으로 접히는 글 줄의 오른쪽 남는 폭 - 번호·들여쓰기는 줄의 일부라 row 폭 대신 줄 오른쪽 끝 차이로 잰다
      const { gap: worstGap, wrapped } = await page.locator('[data-testid^="output-c-row-"]').evaluateAll((rows) => {
        let worst = 0;
        let wrapped = 0;
        for (const row of rows) {
          const item = row.querySelector('[data-testid^="output-c-item-"]');
          if (!item) continue;
          const range = document.createRange();
          range.selectNodeContents(item);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
          if (lines.size < 2) continue;
          wrapped += 1;
          worst = Math.max(worst, row.getBoundingClientRect().right - item.getBoundingClientRect().right);
        }
        return { gap: Math.round(worst), wrapped };
      });
      const rows = page.locator('[data-testid^="output-c-row-"]');
      const total = Math.min(await rows.count(), 16);
      let overlap = 0;
      let restOpacity = null;
      let hoverOpacity = null;
      const modes = new Set();
      // 보이는 쪽(넓으면 묶음 .c-acts, 좁으면 ⋯ .c-more)을 잰다
      const overlapOf = (row) => row.evaluate((el) => {
        const actions = [...el.querySelectorAll(":scope > .c-acts, :scope > .c-more")].find((node) => getComputedStyle(node).display !== "none").getBoundingClientRect();
        let worst = 0;
        for (const box of document.querySelectorAll('[data-testid^="output-c-item-"]')) {
          const b = box.getBoundingClientRect();
          const h = Math.min(actions.bottom, b.bottom) - Math.max(actions.top, b.top);
          const w = Math.min(actions.right, b.right) - Math.max(actions.left, b.left);
          if (h > 0.5 && w > 0.5) worst = Math.max(worst, h);
        }
        return Math.round(worst);
      });
      const shownOf = (row) => row.evaluate((el) => {
        const shown = [...el.querySelectorAll(":scope > .c-acts, :scope > .c-more")].find((node) => getComputedStyle(node).display !== "none");
        return { mode: shown.classList.contains("c-more") ? "more" : "group", opacity: Math.round(Number(getComputedStyle(shown).opacity) * 100) / 100 };
      });
      for (let i = 0; i < total; i += 1) {
        const row = rows.nth(i);
        if ((await row.locator('[data-testid^="output-c-acts-"]').count()) === 0) continue;
        await row.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        await page.waitForTimeout(300);
        // 쉬는 단추는 보이지 않아(불투명도 0) 겹침은 올렸을 때만 잰다
        restOpacity = Math.max(restOpacity ?? 0, (await shownOf(row)).opacity);
        await row.hover({ position: { x: 8, y: 4 } });
        await page.waitForTimeout(300);
        overlap = Math.max(overlap, await overlapOf(row));
        const shown = await shownOf(row);
        modes.add(shown.mode);
        hoverOpacity = Math.min(hoverOpacity ?? 1, shown.opacity);
      }
      return { worstGap, wrapped, overlap, restOpacity, hoverOpacity, modes: [...modes].join("/") };
    },
    expect: (value) => value.wrapped > 0 && value.worstGap <= 24 && value.overlap === 0 && value.restOpacity === 0 && value.hoverOpacity === 1 && (value.modes === "more" || value.modes === "group"),
    note: "wrapped lines fill the row (right gap <= 24px); the hovered group or more button overlaps no text box; opacity 0 at rest, 1 on hover; one mode per width",
  },
  {
    id: "C9", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-b").click();
      await page.locator('[data-testid="output-b"] section').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.locator('[data-testid="output-b"] section').evaluateAll((cards) => {
      let duplicates = 0;
      for (const card of cards) {
        const labels = [...card.querySelectorAll("li > span:nth-child(2)")].map((el) => el.textContent.trim());
        duplicates += labels.length - new Set(labels).size;
      }
      return { duplicates, maxCard: Math.round(Math.max(0, ...cards.map((card) => card.getBoundingClientRect().height))) };
    }),
    expect: (value) => value.duplicates === 0 && value.maxCard <= 320,
    note: "visible target labels distinct within a card; largest card <= 320px",
  },
  {
    id: "I1", ds: "mid", user: MEMBER, views: [1440],
    path: (ids) => `/bundles/${ids.mid[2]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-a").click();
      await page.locator('[data-testid="output-a"] tbody tr').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    // 손으로 짠 dtable(Output A)의 칸 첫 줄이 모두 위에 붙어야 한다(DataList의 가운데 정렬이 새면 줄 높이만큼 어긋난다)
    measure: (page) => page.locator('[data-testid="output-a"] tbody tr').evaluateAll((rows) => {
      let spread = 0;
      for (const row of rows) {
        const tops = [...row.cells].map((td) => {
          const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && node.textContent.trim() === "") node = walker.nextNode();
          if (!node) return null;
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects()[0].top - row.getBoundingClientRect().top;
        }).filter((top) => top !== null);
        if (tops.length > 1) spread = Math.max(spread, Math.max(...tops) - Math.min(...tops));
      }
      return Math.round(spread * 10) / 10;
    }),
    expect: (value) => value <= 2,
    note: "output-a cells' first lines start at the same height within 2px (top-aligned)",
  },
  {
    id: "I2", ds: "mid", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.mid[2]}/assign`,
    // 넓은 표는 좌우로 스크롤한다(표·그림 캡션 Task 5) - 표가 넘치는 것은 감싼 .ptbl-scroll 안뿐이고, 그 상자는 조각을 넘지 않는다
    measure: (page) => page.locator(".ptbl").evaluateAll((tables) => {
      let worst = 0;
      let unwrapped = 0;
      for (const table of tables) {
        const box = table.closest(".ptbl-scroll");
        if (!box || getComputedStyle(box).overflowX !== "auto") {
          unwrapped += 1;
          continue;
        }
        worst = Math.max(worst, box.getBoundingClientRect().right - box.parentElement.getBoundingClientRect().right);
      }
      return { tables: tables.length, unwrapped, worst: Math.round(worst) };
    }),
    expect: (value) => value.tables > 0 && value.unwrapped === 0 && value.worst <= 1,
    note: "every Assign .ptbl sits in a horizontal .ptbl-scroll box that stays inside its strip",
  },
  // ---- Task 6: Assign ----
  {
    // A10: 오른쪽 패널의 목적지 트리 - 노드 한 줄(<=32px), 개수 칸이 패널 안
    id: "A10", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
      if ((await page.getByTestId("assign-acc-all").count()) === 0) await page.locator('[data-testid="assign-old"] .su[data-unit]').first().click();
      await page.getByTestId("assign-acc-all").click();
      // 안쪽 노드는 바깥을 펼쳐야 생긴다 - 더 펼칠 것이 없을 때까지
      for (let round = 0; round < 4; round += 1) {
        const closed = page.locator('.tree-node[aria-expanded="false"]');
        const n = await closed.count();
        if (n === 0) break;
        for (let i = n - 1; i >= 0; i -= 1) await closed.nth(i).click();
      }
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.evaluate(() => {
      const nodes = [...document.querySelectorAll(".tree-node")];
      const inspector = document.querySelector('[data-testid="assign-inspector"]').getBoundingClientRect();
      const outside = nodes.flatMap((node) => [...node.children]).filter((el) => el.getBoundingClientRect().right > inspector.right + 0.5).length;
      return { nodes: nodes.length, maxHeight: Math.round(Math.max(0, ...nodes.map((node) => node.getBoundingClientRect().height))), outside };
    }),
    expect: (value) => value.nodes > 0 && value.maxHeight <= 32 && value.outside === 0,
    note: "assign tree-node one line (<= 32px), count cells inside the inspector",
  },
  {
    // C1: 1120에서 문서 칸이 좁아지지 않고, 2560에서 작업면 폭이 1920
    id: "C1", ds: "mid", user: MEMBER, views: [1120, 2560],
    path: (ids) => `/bundles/${ids.mid[2]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
    },
    measure: (page) => page.evaluate(() => {
      const w = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().width);
      return { vw: window.innerWidth, wrap: w(".page-wrap"), old: w('[data-testid="assign-old"]'), inspector: w('[data-testid="assign-inspector"]') };
    }),
    expect: (value) => (value.vw <= 1200 ? value.old >= 350 : value.wrap === 1920),
    note: "1120: Old pane >= 350px; 2560: page-wrap width = 1920",
  },
  {
    // C11/F1: 도구 줄이 한 줄(1440 <= 44px), 좁은 창은 <= 80px
    id: "C11", ds: "mid", user: MEMBER, views: [1440, 1120],
    path: (ids) => `/bundles/${ids.mid[2]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
    },
    measure: (page) => page.getByTestId("assign-bar").evaluate((bar) => ({ vw: window.innerWidth, h: Math.round(bar.getBoundingClientRect().height) })),
    expect: (value) => (value.vw >= 1440 ? value.h <= 44 : value.h <= 80),
    note: "assign-bar height <= 44px at 1440, <= 80px at 1120",
  },
  {
    // AI를 켠 backend에서 같은 도구 줄(AI 메뉴가 더해진다) - AI 꺼진 backend에서는 C11과 같은 값을 잰다
    id: "F1", ds: "mid", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.mid[2]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
    },
    measure: async (page) => {
      // AI 꺼진 backend에는 AI 메뉴가 없어 C11과 같은 값을 재게 되므로 통과로 세지 않고 건너뛴다
      await page.getByTestId("assign-more").click();
      const hasAi = (await page.locator('[data-testid^="assign-ai-menu-"]').count()) > 0;
      await page.keyboard.press("Escape");
      if (!hasAi) return { skip: "AI items absent from the More menu (AI-off backend)" };
      return page.getByTestId("assign-bar").evaluate((bar) => Math.round(bar.getBoundingClientRect().height));
    },
    expect: (value) => value <= 80,
    note: "assign-bar height <= 80px at 1120 (needs an AI-on backend, SKIP otherwise)",
  },
  {
    // R1: 표 칸 글의 마지막 낱말이 줄 끝 아이콘 상자와 겹치지 않는다
    id: "R1", ds: "mid", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.mid[3]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
    },
    measure: (page) => page.evaluate(() => {
      let checked = 0;
      let overlaps = 0;
      for (const piece of document.querySelectorAll('[data-pane] .cell-piece, [data-testid="assign-old"] .cell-piece')) {
        const marks = [...piece.querySelectorAll(".pmark-host")];
        const text = piece.querySelector(":scope > p");
        if (marks.length === 0 || !text) continue;
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        let last = null;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent.trim()) last = node;
        if (!last) continue;
        const body = last.textContent.replace(/\s+$/, "");
        const start = Math.max(body.lastIndexOf(" ") + 1, 0);
        const range = document.createRange();
        range.setStart(last, start);
        range.setEnd(last, body.length);
        const word = range.getClientRects();
        checked += 1;
        if (marks.some((mark) => { const m = mark.getBoundingClientRect(); return [...word].some((r) => r.right > m.left + 0.5 && r.left < m.right && r.bottom > m.top + 0.5 && r.top < m.bottom - 0.5); })) overlaps += 1;
      }
      return { checked, overlaps };
    }),
    expect: (value) => value.checked > 0 && value.overlaps === 0,
    note: "last word of a table-cell piece does not overlap its row-end icons",
  },
  {
    // R2: 1,200자 사유가 든 Unit(OLD-91 보류)을 고르면 사유 칸이 한 줄로 줄고 확정 단추가 화면 안
    id: "R2", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/assign`,
    open: async (page) => {
      await page.getByTestId("assign-bar").waitFor({ timeout: T });
      const found = await page.evaluate(async () => {
        const id = location.pathname.split("/")[2];
        const response = await fetch(`/api/bundles/${id}/units?limit=1000&offset=0`, { headers: { "X-Dev-User": localStorage.getItem("sopa.devUser") ?? "" } });
        const unit = (await response.json()).items.find((item) => (item.decision.hold_reason ?? "").length >= 1000 || (item.decision.reason ?? "").length >= 1000);
        return unit ? { unit: unit.unit_id, doc: unit.document_id } : null;
      });
      if (!found) throw new Error("no unit with a 1,200-char reason");
      await page.getByTestId("assign-old-doc").click();
      await page.getByTestId(`assign-old-doc-option-${found.doc}`).click();
      await page.locator(`[data-testid="assign-old"] .su[data-unit="${found.unit}"]`).first().click();
      await page.waitForTimeout(SETTLE_MS);
    },
    // Remark는 창에서 쓰고 결정 칸의 Remark 줄은 두 줄까지 읽기 보기다(v1.1.18, ClampText clamp-2 · 20px 줄 — 전체 글은 툴팁·Edit remark 창) - 확정 단추가 화면 안에 남는지도 본다
    measure: (page) => page.evaluate(() => {
      const el = document.querySelector('[data-testid="assign-reason"]');
      const confirm = document.querySelector('[data-testid="assign-primary"]')?.getBoundingClientRect();
      return { tag: el?.tagName, h: Math.round(el?.getBoundingClientRect().height ?? 0), len: (el?.textContent ?? "").length, confirmBottom: Math.round(confirm?.bottom ?? 9999), vh: innerHeight };
    }),
    expect: (value) => value.len >= 1000 && value.h >= 39 && value.h <= 41 && value.confirmBottom <= value.vh,
    note: "a 1,200-char reason reads as two clamped lines (39-41px) in the Decide area and Confirm stays on screen",
  },
  // ---- Task 7: 개요 ----
  {
    // A12: 극단 묶음 개요에서 검토 요청 단추가 첫 화면(y <= 800) 안
    id: "A12", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}`,
    open: async (page) => { await page.getByTestId("overview-request-review").waitFor({ timeout: T }); },
    measure: (page) => page.getByTestId("overview-request-review").evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
    expect: (value) => value > 0 && value <= 800,
    note: "request-review button bottom edge is inside the first 800px at 1120",
  },
  {
    // B5: 문서 0개 묶음 개요에 빨강 조건 묶음이 없고 본문이 낮다
    id: "B5", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[7]}`,
    open: async (page) => { await page.getByTestId("overview").waitFor({ timeout: T }); },
    measure: (page) => page.evaluate(() => ({
      fail: document.querySelectorAll(".gate-group.fail").length,
      idle: document.querySelectorAll('[data-testid="overview-gate-idle"]').length,
      h: Math.round(document.querySelector('[data-testid="overview"]').getBoundingClientRect().height),
      body: (() => { const col = document.querySelector('[data-testid="overview"] > div'); return Math.round(col.lastElementChild.getBoundingClientRect().bottom - col.getBoundingClientRect().top); })(),
    })),
    expect: (value) => value.fail === 0 && value.idle === 1 && value.body <= 520,
    note: "empty bundle overview: no .gate-group.fail, neutral idle line, content column <= 520px",
  },
  {
    // R4: 되돌림 사유가 접힌 채 "더 보기" 단추가 보이고, 누르면 사유가 scrollHeight만큼 자라며 안쪽 스크롤이 없다
    id: "R4", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[3]}`,
    open: async (page) => { await page.getByTestId("overview-return-reason").waitFor({ timeout: T }); },
    measure: async (page) => {
      const reason = page.getByTestId("overview-return-reason");
      const more = page.getByTestId("overview-return-more");
      const visible = await more.isVisible();
      if (!visible) return { visible };
      const before = await reason.evaluate((el) => ({ h: el.getBoundingClientRect().height, sh: el.scrollHeight }));
      await more.click();
      await page.waitForTimeout(600);
      const after = await reason.evaluate((el) => ({ h: el.getBoundingClientRect().height, sh: el.scrollHeight, ch: el.clientHeight }));
      return { visible, before, after };
    },
    expect: (value) => value.visible && value.after.h > value.before.h && Math.abs(value.after.h - value.after.sh) <= 2 && value.after.sh <= value.after.ch + 1,
    note: "collapsed reason shows a more button; expanding grows it to its scrollHeight with no inner scroll",
  },
  {
    id: "Focus4", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}`,
    open: async (page) => { await page.getByTestId("overview-request-review").waitFor({ timeout: T }); },
    measure: (page) => page.getByTestId("overview-request-review").evaluate((el) => Math.round(el.getBoundingClientRect().height)),
    expect: (value) => value > 0 && value <= 36,
    note: "request-review button is one line (<= 36px) at 1120 in English (run with LANGS=en)",
  },
  // ---- Task 8: 없는 주소·못 여는 Bundle ----
  {
    // B1: 없는 주소가 앱 틀 안의 빈 화면 - 다크에서 body 배경이 --bg, 목록으로 돌아가는 단추, 한국어에 영어 기본 문구 없음
    id: "B1", ds: "mid", user: MEMBER, views: [1120],
    path: () => "/no-such-page",
    open: async (page) => { await page.getByTestId("not-found").waitFor({ timeout: T }); },
    measure: (page) => page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.background = "var(--bg)";
      document.body.appendChild(probe);
      const token = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const back = document.querySelector('[data-testid="not-found-back"]');
      const box = back?.getBoundingClientRect();
      return {
        bodyBg: getComputedStyle(document.body).backgroundColor,
        token,
        back: Boolean(box && box.width > 0 && box.height > 0),
        english: document.body.innerText.includes("This page could not be found"),
      };
    }),
    expect: (value) => value.bodyBg === value.token && value.back && !value.english,
    note: "not-found renders in the shell: body background equals --bg, not-found-back visible, no default English copy",
  },
  {
    // B2·R6: 멤버가 아닌 Bundle(mid[1]은 prod.member가 아니다 - API 404) 네 주소에서 목록으로 돌아가는 길이 있고 다시 시도는 없으며, 단계 레일 링크와 상단 바 뒤로·구분선이 없다
    id: "B2", ds: "mid", user: "prod.member", views: [1120],
    path: (ids) => ["documents", "assign", "outputs", "history"].map((s) => ({ url: `/bundles/${ids.mid[1]}/${s}`, user: "prod.member", stage: s })),
    open: async (page) => {
      await page.locator('[data-testid$="-missing"]').first().waitFor({ timeout: T });
    },
    measure: async (page) => {
      const stage = new URL(page.url()).pathname.split("/").pop();
      return page.evaluate((s) => ({
        missing: document.querySelectorAll(`[data-testid="${s}-missing"]`).length,
        back: document.querySelectorAll(`[data-testid="${s}-back"]`).length,
        retry: document.querySelectorAll(`[data-testid="${s}-retry"]`).length,
        railLinks: document.querySelectorAll('[data-testid="stage-nav"] a').length,
        rail: document.querySelectorAll('[data-testid="stage-nav"]').length,
        topBack: document.querySelectorAll('[data-testid="top-bar-back"]').length,
        sep: document.querySelectorAll(".tb-sep").length,
      }), stage);
    },
    expect: (value) => value.missing === 1 && value.back === 1 && value.retry === 0 && value.railLinks === 0 && value.rail === 0 && value.sep === 0 && value.topBack === 0,
    note: "four stage URLs of a bundle prod.member cannot open: <id>-missing + <id>-back, no -retry, no stage rail, no top-bar divider or back arrow",
  },
  {
    // B2b: 상단 바 뒤로 화살표는 묶음 밖 화면과 정상 Bundle에는 남는다(못 여는 Bundle에서만 숨긴다)
    id: "B2b", ds: "mid", user: MEMBER, views: [1120],
    path: (ids) => ["/account", "/manual", "/no-such-page", `/bundles/${ids.mid[2]}/documents`],
    open: async (page) => { await page.getByTestId("top-bar").waitFor({ timeout: T }); await page.waitForTimeout(600); },
    measure: (page) => page.locator('[data-testid="top-bar-back"]').count(),
    expect: (value) => value === 1,
    note: "top-bar-back is present on /account, /manual, /no-such-page and a normally loading bundle",
  },
  // ---- Task 9: 검토 화면 되돌림 쪽지 ----
  {
    // B3: 되돌린 Bundle(W3)의 검토 화면에 쪽지가 보이고 사유 첫 20자가 화면 안에 있다 - 작성자와 검토자 둘 다
    id: "B3", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => [MEMBER, "qa.lead"].map((user) => ({ url: `/bundles/${ids.w[3]}/outputs`, user })),
    open: async (page) => { await page.getByTestId("review-return-note").waitFor({ timeout: T }); await page.waitForTimeout(600); },
    measure: (page) => page.evaluate(() => {
      const note = document.querySelector('[data-testid="review-return-note"]');
      const reason = document.querySelector('[data-testid="review-return-reason"]');
      const noteBox = note.getBoundingClientRect();
      const textNode = reason?.firstChild;
      const range = document.createRange();
      if (textNode) { range.setStart(textNode, 0); range.setEnd(textNode, Math.min(20, textNode.textContent.length)); }
      const rects = textNode ? [...range.getClientRects()] : [];
      const inView = (box) => box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
      return {
        note: inView(noteBox),
        reason: rects.length > 0 && rects.every(inView),
        noteLeft: Math.round(noteBox.left),
        noteTop: Math.round(noteBox.top),
      };
    }),
    expect: (value) => value.note && value.reason,
    note: "returned bundle (W3) review screen shows review-return-note with the first 20 characters of the reason inside the viewport",
  },
  {
    // B3b: 검토 중인 Bundle(W2)의 검토 화면에는 쪽지가 없다
    id: "B3b", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[2]}/outputs`,
    open: async (page) => { await page.getByTestId("review").waitFor({ timeout: T }); await page.waitForTimeout(1200); },
    measure: (page) => page.locator('[data-testid="review-return-note"]').count(),
    expect: (value) => value === 0,
    note: "in-review bundle (W2) has no return note on the review screen",
  },
  // ---- Task 10: Bundle 목록·목록 폭 ----
  {
    // B7: 제목이 빈 Bundle 줄의 높이 = 제목 있는 줄의 높이(표), 빈 자리에는 흐린 "이름 없음"
    id: "B7", ds: "worst", user: MEMBER, views: [1440, 1920],
    path: () => "/",
    open: async (page) => { await page.getByTestId("bundles-list").waitFor({ timeout: T }); await page.waitForTimeout(800); },
    measure: (page) => page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-testid^="bundles-row-"]')];
      const empty = rows.filter((row) => row.querySelector('[data-testid^="bundles-untitled-"]'));
      const noTitle = rows.filter((row) => !row.querySelector('[data-testid^="bundles-untitled-"]'));
      const height = (row) => Math.round(row.getBoundingClientRect().height);
      const emptyHeights = empty.map(height);
      const titledHeights = noTitle.map(height);
      return { empty: emptyHeights.length, emptyMax: Math.max(0, ...emptyHeights), titledMin: Math.min(...titledHeights) };
    }),
    expect: (value) => value.empty >= 2 && Math.abs(value.emptyMax - value.titledMin) <= 1,
    note: "untitled bundles (W7 + empty-title ones) show bundles-untitled-<id> and their table row is as tall as the shortest titled row (a one-line row, +-1px)",
  },
  {
    // C5: 카드 보기에서 같은 줄 카드의 .dcard-meta 아래 끝이 같고, 합성 칩의 왼쪽 끝이 카드마다 같다
    id: "C5", ds: "worst", user: MEMBER, views: [1440, 1920],
    path: () => "/",
    open: async (page) => {
      await page.evaluate(() => localStorage.setItem("sopa.listView.bundles", "cards"));
      await page.reload({ waitUntil: "networkidle" });
      await page.locator(".dcard").first().waitFor({ timeout: T });
      await page.waitForTimeout(800);
    },
    measure: (page) => page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-testid^="bundles-row-"]')];
      const byTop = new Map();
      for (const card of cards) {
        const top = Math.round(card.getBoundingClientRect().top);
        byTop.set(top, [...(byTop.get(top) ?? []), card]);
      }
      let metaSpread = 0;
      let chipSpread = 0;
      let multi = 0;
      for (const group of byTop.values()) {
        if (group.length < 2) continue;
        multi += 1;
        const bottoms = group.map((card) => card.querySelector(".dcard-meta").getBoundingClientRect().bottom);
        metaSpread = Math.max(metaSpread, Math.max(...bottoms) - Math.min(...bottoms));
      }
      const chipLefts = cards.map((card) => {
        const chip = card.querySelector('[data-testid^="bundles-synthetic-"]');
        return chip ? chip.getBoundingClientRect().left - card.getBoundingClientRect().left : null;
      }).filter((v) => v !== null);
      chipSpread = chipLefts.length ? Math.max(...chipLefts) - Math.min(...chipLefts) : 0;
      return { multi, metaSpread: Math.round(metaSpread * 10) / 10, chips: chipLefts.length, chipSpread: Math.round(chipSpread * 10) / 10 };
    }),
    expect: (value) => value.multi > 0 && value.metaSpread <= 1 && value.chips > 0 && value.chipSpread <= 1,
    note: "bundle cards: dcard-meta bottoms within 1px per grid row, synthetic chip left edge identical across cards",
  },
  {
    // C7: 목록 화면은 1600, 개요·계정·설명서는 1280, 배정 화면 안의 원문 고치기는 배정과 같은 1920 (본문 폭)
    id: "C7", ds: "worst", user: MEMBER, views: [2560],
    path: (ids) => [
      "/", `/bundles/${ids.w[1]}/documents`, `/bundles/${ids.w[1]}/history`, `/bundles/${ids.w[1]}/assign?edit=first`,
      `/bundles/${ids.w[1]}`, "/account", "/manual",
    ],
    open: async (page) => { await page.locator(".page-wrap").first().waitFor({ timeout: T }); await page.waitForTimeout(1000); },
    measure: (page) => page.evaluate(() => {
      const path = location.pathname;
      const width = Math.round(document.querySelector(".page-wrap").getBoundingClientRect().width);
      const wide = path === "/" || /\/(documents|tobe|history)$/.test(path);
      // 원문 고치기는 배정 화면 자리에 열려 같은 틀을 쓴다 - 오갈 때 폭이 바뀌지 않는다
      const desk = /\/assign$/.test(path);
      return { path, width, want: desk ? 1920 : wide ? 1600 : 1280 };
    }),
    expect: (value) => value.width === value.want,
    note: "2560: bundle list, Documents, History = 1600; Edit original (inside Assign) = 1920; overview, account, manual = 1280",
  },
  {
    // C7b: 1920에서 Documents Old 줄의 제목 자리(.doc-title) 폭 >= 420px
    id: "C7b", ds: "worst", user: MEMBER, views: [1920],
    path: (ids) => `/bundles/${ids.w[1]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid="documents-list"] .doc-row .doc-title').first().waitFor({ timeout: T });
      await page.waitForTimeout(1000);
    },
    measure: (page) => page.evaluate(() => {
      const title = document.querySelector('[data-testid="documents-list"] .doc-row .doc-title');
      return title ? Math.round(title.getBoundingClientRect().width) : -1;
    }),
    expect: (value) => value >= 420,
    note: "1920 Documents (W1): Old row title box (.doc-title) width >= 420px",
  },
  // ---- Task 11: 관리 화면 나머지와 창 ----
  {
    // B6: HR 미설정(503)이면 안내가 단추 줄 위에 서고 두 단추는 꺼지며 표·카드 토글이 숨는다(로컬은 HR 미설정이라 mid에서 잰다)
    id: "B6", ds: "mid", user: "dev.admin", views: [1440],
    path: () => "/admin?tab=directory",
    open: async (page) => { await page.getByTestId("hr-sync-run").waitFor({ timeout: T }); },
    measure: (page) => page.evaluate(() => {
      const run = document.querySelector('[data-testid="hr-sync-run"]');
      const preview = document.querySelector('[data-testid="hr-sync-preview"]');
      const notice = document.querySelector('[data-testid="hr-sync-not-configured"]');
      return {
        disabled: run.disabled && preview.disabled,
        noticeAbove: notice !== null && notice.getBoundingClientRect().top < run.getBoundingClientRect().top,
        toggles: document.querySelectorAll('[data-testid="hr-sync-runs-view"]').length,
      };
    }),
    expect: (value) => value.disabled && value.noticeAbove && value.toggles === 0,
    note: "HR not configured: notice above the buttons, both disabled, no table/card toggle",
  },
  {
    // C12: 관리 Bundle 카드는 메타 줄 오른쪽 끝에 구성원 단추를 두어 한 줄을 더 쓰지 않는다
    id: "C12", ds: "mid", user: "dev.admin", views: [1440],
    path: () => "/admin?tab=bundles",
    open: async (page) => {
      await page.getByTestId("admin-bundles-view-cards").click();
      await page.locator('[data-testid="admin-bundles-list"] article').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.locator('[data-testid="admin-bundles-list"] article').evaluateAll((cards) => {
      const mid = cards.filter((card) => /SYNTHETIC [1-4] /.test(card.textContent));
      return Math.round(Math.max(0, ...mid.map((card) => card.getBoundingClientRect().height)));
    }),
    expect: (value) => value > 0 && value <= 116,
    note: "1440 admin Bundle cards (mid bundles) <= 116px",
  },
  {
    // D1: 하위 항목을 고르면 그 항목이 --sel-bg, 부모 "권한"은 투명
    id: "D1", ds: "mid", user: "dev.admin", views: [1440],
    path: () => "/admin?tab=access",
    measure: async (page) => {
      const selBg = await page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.background = "var(--sel-bg)";
        document.body.appendChild(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });
      const result = {};
      for (const sub of ["roles", "grants", "audit"]) {
        await page.getByTestId(`access-sub-${sub}`).click();
        await page.waitForTimeout(400);
        result[sub] = await page.evaluate(({ expected, sub }) => {
          const subBg = getComputedStyle(document.querySelector(`[data-testid="access-sub-${sub}"]`)).backgroundColor;
          const parentBg = getComputedStyle(document.querySelector('[data-testid="admin-tab-access"]')).backgroundColor;
          return { sub: subBg === expected, parent: parentBg === "rgba(0, 0, 0, 0)" };
        }, { expected: selBg, sub });
      }
      return result;
    },
    expect: (value) => Object.values(value).every((one) => one.sub && one.parent),
    note: "selected access sub-item has the --sel-bg background (roles, grants, audit) and the parent tab stays transparent",
  },
  {
    // R5: 멤버 창 모든 줄의 역할 선택 칸은 왼쪽 끝과 폭이 같다(W1 묶음 = 제목 146자, 멤버 5명)
    id: "R5", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=bundles",
    open: async (page) => {
      await page.getByTestId("admin-bundles-search").fill("W1 worst");
      await page.waitForTimeout(600);
      await page.locator('[data-testid^="admin-bundle-members-"]').first().click();
      await page.locator('[data-testid="admin-bundle-members-modal"] [data-testid*="-remove-"]').first().waitFor({ timeout: T });
      await page.waitForTimeout(400);
    },
    measure: (page) => page.locator('[data-testid^="admin-bundle-members-modal-role-"]').evaluateAll((selects) => ({
      rows: selects.length,
      lefts: [...new Set(selects.map((el) => Math.round(el.getBoundingClientRect().left)))],
      widths: [...new Set(selects.map((el) => Math.round(el.getBoundingClientRect().width)))],
    })),
    expect: (value) => value.rows >= 2 && value.lefts.length === 1 && value.widths.length === 1 && value.widths[0] === 140,
    note: "members dialog: every role select has the same left edge and is 140px wide",
  },
  {
    // A13: 긴 제목 창 머리는 2줄로 접히고 "멤버"로 시작한다
    id: "A13", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=bundles",
    open: async (page) => {
      await page.getByTestId("admin-bundles-search").fill("W1 worst");
      await page.waitForTimeout(600);
      await page.locator('[data-testid^="admin-bundle-members-"]').first().click();
      await page.getByTestId("admin-bundle-members-modal").waitFor({ timeout: T });
      await page.waitForTimeout(400);
    },
    measure: (page) => page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="admin-bundle-members-modal"]');
      const head = dialog.querySelector("h2");
      return { height: Math.round(head.parentElement.getBoundingClientRect().height), text: head.textContent.trim().slice(0, 4) };
    }),
    expect: (value) => value.height <= 72 && /^(멤버|Memb)/.test(value.text),
    note: "1120 members dialog header <= 72px and the title starts with 멤버",
  },
  {
    // Focus 2: A13 창 머리에 키보드 포커스가 가면 툴팁이 146자 제목 전체를 보인다
    id: "Focus2b", ds: "worst", user: "dev.admin", views: [1120],
    path: () => "/admin?tab=bundles",
    open: async (page) => {
      await page.getByTestId("admin-bundles-search").fill("W1 worst");
      await page.waitForTimeout(600);
      await page.locator('[data-testid^="admin-bundle-members-"]').first().click();
      await page.getByTestId("admin-bundle-members-modal").waitFor({ timeout: T });
      await page.waitForTimeout(400);
      await page.keyboard.press("Shift"); // 방금 마우스로 눌렀으니 키보드 사용으로 바꿔 :focus-visible이 맞게 한다
      await page.locator('[data-testid="admin-bundle-members-modal"] h2[tabindex="0"]').focus();
      await page.waitForTimeout(500);
    },
    measure: async (page) => {
      const tip = page.locator('[role="tooltip"]').first();
      return (await tip.count()) === 0 ? 0 : (await tip.innerText()).length;
    },
    expect: (value) => value >= 146,
    note: "focusing the clamped members-dialog header shows the full 146+ character title in a tooltip",
  },
  {
    // C4: 끝난 AI 작업(진행 중 아님·실패 0)은 한 줄, 실패가 있으면 진행 수는 "성공 / 전체"
    // /api/ai/jobs/recent를 가짜 목록으로 바꾼다(AI가 꺼진 DB에서도 같은 값으로 잰다)
    id: "C4", ds: "worst", user: MEMBER, views: [1120],
    path: () => "/",
    open: async (page) => {
      const makeRequest = (id, kind, counts, total, now, finishedAt, title) => ({
        request_id: id, bundle_id: 1, bundle_code: "BND-0001", bundle_title: "SYNTHETIC audit bundle", kind, kinds: [kind], requested_by_me: true, total,
        jobs: { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0, ...counts },
        error_counts: counts.failed ? { timeout: counts.failed } : {}, created_at: now, started_at: now,
        running_started_at: counts.running ? now : null, finished_at: finishedAt, document_id: null, document_title: title, document_file_name: title,
      });
      const now = new Date().toISOString();
      const requests = [
        makeRequest("c4-done", "classify", { done: 5 }, 5, now, now, "SYNTHETIC_a_very_long_document_file_name_for_the_one_line_check_of_finished_jobs.docx"),
        makeRequest("c4-run", "translate", { running: 2, done: 1 }, 3, now, null, "SYNTHETIC_running.docx"),
        makeRequest("c4-fail", "classify", { done: 12, failed: 2 }, 14, now, now, "SYNTHETIC_failed.docx"),
        makeRequest("c4-done2", "translate", { done: 4 }, 4, now, now, "SYNTHETIC_last.docx"),
      ];
      await page.route("**/api/ai/jobs/recent", (route) => route.fulfill({ json: { server_time: now, requests, requests_total: requests.length } }));
      await page.reload();
      await page.waitForLoadState("networkidle", { timeout: T }).catch(() => {});
      await page.locator('[data-testid="top-bar-ai"]').click();
      await page.locator('[data-testid="ai-jobs-popover"]').waitFor({ timeout: T });
      await page.waitForTimeout(500);
    },
    measure: (page) => page.evaluate(() => {
      const body = document.querySelector('[data-testid="ai-jobs-popover"] .ai-pop-body');
      body.scrollTop = body.scrollHeight;
      const doneRows = [...document.querySelectorAll('[data-outcome="done"]')];
      const rows = [...document.querySelectorAll(".ai-pop-req")];
      const last = rows[rows.length - 1].getBoundingClientRect();
      const bodyBox = body.getBoundingClientRect();
      return {
        doneMax: Math.round(Math.max(0, ...doneRows.map((row) => row.getBoundingClientRect().height))),
        doneCount: doneRows.length,
        lastCut: Math.round(last.bottom - bodyBox.bottom),
        failedProgress: document.querySelector('[data-testid="ai-jobs-request-c4-fail-progress"]')?.textContent.trim(),
      };
    }),
    expect: (value) => value.doneCount >= 2 && value.doneMax <= 36 && value.lastCut <= 0 && value.failedProgress === "12 / 14",
    note: "finished AI job rows <= 36px, the last row is not clipped, a failed row reads 12 / 14",
  },
  {
    // D2: 다크에서 창 뒤 가림막이 충분히 어둡다(알파 >= 0.6)
    id: "D2", ds: "mid", user: "dev.admin", views: [1440],
    path: () => "/admin?tab=bundles",
    open: async (page) => {
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      await page.locator('[data-testid^="admin-bundle-members-"]').first().click();
      await page.getByTestId("admin-bundle-members-modal").waitFor({ timeout: T });
      await page.waitForTimeout(400);
    },
    measure: (page) => page.evaluate(() => {
      const scrim = document.querySelector('[data-testid="admin-bundle-members-modal"]').closest(".fixed");
      const match = getComputedStyle(scrim).backgroundColor.match(/[\d.]+/g).map(Number);
      return { theme: document.documentElement.dataset.theme, alpha: match.length > 3 ? match[3] : 1 };
    }),
    expect: (value) => value.theme === "dark" && value.alpha >= 0.6,
    note: "dark modal scrim background alpha >= 0.6",
  },
  {
    // D4: 계정 화면 제목 밑줄은 글 폭 + 8px 이하, 권한 목록은 권한마다 44px 이하
    id: "D4", ds: "mid", user: MEMBER, views: [1120],
    path: () => "/account",
    measure: (page) => page.evaluate(() => {
      const h1 = document.querySelector('[data-testid="account-identity"] h1');
      const range = document.createRange();
      range.selectNodeContents(h1);
      const list = document.querySelector('[data-testid="account-permissions"]');
      const count = document.querySelectorAll('[data-testid^="account-permission-"]:not([data-testid^="account-permission-source-"]):not([data-testid="account-permissions"]):not([data-testid="account-permissions-empty"])').length;
      return {
        h1: Math.round(h1.getBoundingClientRect().width), text: Math.round(range.getBoundingClientRect().width),
        listHeight: list ? Math.round(list.getBoundingClientRect().height) : 0, count,
      };
    }),
    expect: (value) => value.h1 <= value.text + 8 && value.count > 0 && value.listHeight <= value.count * 44,
    note: "account title width <= text width + 8px, permission list height <= count x 44px",
  },
  {
    // R3: 도움말 패널 글의 왼쪽 끝이 패널 내용의 왼쪽 끝과 같다
    id: "R3", ds: "mid", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.mid[2]}/assign`,
    open: async (page) => {
      const toggle = page.getByTestId("assign-help-toggle");
      await toggle.waitFor({ timeout: T });
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      await page.waitForTimeout(400);
    },
    measure: async (page) => {
      const result = {};
      for (const tab of ["keys", "marks"]) {
        await page.getByTestId(`assign-help-tab-${tab}`).click();
        await page.waitForTimeout(300);
        result[tab] = await page.evaluate(() => {
          const panel = document.querySelector('[data-testid="assign-help"]');
          const content = panel.getBoundingClientRect().left + parseFloat(getComputedStyle(panel).paddingLeft);
          const body = panel.querySelector(".help-panel-body");
          const first = body.querySelector("dt, .help-panel-row > :first-child") ?? body.firstElementChild;
          const range = document.createRange();
          range.selectNodeContents(first);
          const bodyBox = body.getBoundingClientRect();
          return { content: Math.round(content), text: Math.round(range.getBoundingClientRect().left), bodyLeft: Math.round(bodyBox.left), scrolls: body.scrollHeight > body.clientHeight };
        });
      }
      return result;
    },
    expect: (value) => Object.values(value).every((one) => Math.abs(one.text - one.content) <= 1),
    note: "help panel text left edge equals the panel content left edge (tab strip left)",
  },
  {
    // R7: 개발 전환 칸은 로그인 ID와 DEV 표시만이라 좁다
    id: "R7", ds: "mid", user: MEMBER, views: [1120],
    path: () => "/",
    measure: (page) => page.locator('[data-testid="dev-user-switcher"]').first().evaluate((el) => Math.round(el.getBoundingClientRect().width)),
    expect: (value) => value <= 160,
    note: "dev user switcher width <= 160px",
  },
  {
    // R9: 공통 선택 칸의 화살표가 가만히 있을 때도 보인다
    id: "R9", ds: "mid", user: MEMBER, views: [1120],
    path: () => "/",
    measure: (page) => page.locator('[data-testid="dev-user-switcher"] .select-chevron, .select-trigger .select-chevron').first().evaluate((el) => Number(getComputedStyle(el).opacity)),
    expect: (value) => value > 0,
    note: "select chevron opacity > 0 at rest",
  },
  // ---- Task 13: Documents 정상 상태 아이콘·늘 보이는 흐린 단추 (C10) ----
  {
    // C10a: 1120에서 Old 줄이 틀 안이다 - 모든 줄이 넘치지 않고(scrollWidth <= clientWidth) 목록 틀 안, 딸린 정보 줄이 한 줄(18px), 줄 끝 단추 자리의 오른쪽 끝 x가 줄마다 같다(±1px), 경고 칩 숫자가 보인다
    id: "C10a", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid="documents-list"] .doc-row').first().waitFor({ timeout: T });
      await page.waitForTimeout(1000);
    },
    measure: (page) => page.evaluate(() => {
      const list = document.querySelector('[data-testid="documents-list"]');
      const listRight = list.getBoundingClientRect().right;
      const rows = [...list.querySelectorAll(".doc-row")];
      const overflowing = rows.filter((row) => row.scrollWidth > row.clientWidth || row.getBoundingClientRect().right > listRight + 0.5).length;
      const metaHeights = rows.map((row) => row.querySelector(".doc-meta")?.getBoundingClientRect().height ?? 0);
      const rights = [...list.querySelectorAll('[data-testid$="-acts"]')].map((el) => el.getBoundingClientRect().right);
      const chips = [...list.querySelectorAll('.doc-row [data-testid^="documents-"][data-testid$="-warnings"]')];
      return {
        rows: rows.length,
        overflowing,
        maxMeta: Math.round(Math.max(0, ...metaHeights)),
        rightSpread: rights.length === 0 ? -1 : Math.round((Math.max(...rights) - Math.min(...rights)) * 10) / 10,
        chips: chips.length,
        chipsWithDigit: chips.filter((el) => /\d/.test(el.textContent ?? "")).length,
      };
    }),
    expect: (value) => value.rows > 0 && value.overflowing === 0 && value.maxMeta <= 18 && value.rightSpread >= 0 && value.rightSpread <= 1 && value.chips > 0 && value.chips === value.chipsWithDigit,
    note: "1120 Documents (W1): every Old row inside the list frame without overflow, meta line one line (<= 18px), row-end button group right edge identical (+-1px), warning chip shows its count",
  },
  {
    // C10b: 줄 끝 단추 묶음은 평소 opacity 0, 줄 호버 때 1, 단추에 포커스가 있어도 1(보통 1440, Documents 화면 설계 §4)
    id: "C10b", ds: "mid", user: MEMBER, views: [1440],
    path: (ids) => `/bundles/${ids.mid[2]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid="documents-list"] .doc-row').first().waitFor({ timeout: T });
      await page.waitForTimeout(800);
    },
    measure: async (page) => {
      const row = page.locator('[data-testid="documents-list"] .doc-row', { has: page.locator(".doc-acts") }).first();
      const group = row.locator(".doc-acts").first();
      const opacity = () => group.evaluate((el) => Number(getComputedStyle(el).opacity));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      const rest = await opacity();
      await row.hover();
      await page.waitForTimeout(400);
      const hover = await opacity();
      await page.mouse.move(0, 0);
      await group.locator("button").first().focus();
      await page.waitForTimeout(400);
      const focus = await opacity();
      return { rest, hover, focus };
    },
    expect: (value) => value.rest === 0 && value.hover === 1 && value.focus === 1,
    note: "Documents Old row-end buttons: opacity 0 at rest, 1 on row hover, 1 when a button has focus",
  },
  {
    // C10c: 받지 못한 줄(펼치지 않아 화살표가 없다)의 제목 글도 보통 줄의 제목 글과 같은 왼쪽 x와 굵기(W1)
    id: "C10c", ds: "worst", user: MEMBER, views: [1440],
    path: (ids) => `/bundles/${ids.w[1]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid="documents-list"] .doc-row .doc-title').first().waitFor({ timeout: T });
      await page.waitForTimeout(1000);
    },
    measure: async (page) => page.evaluate(() => {
      const textLeft = (el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && !node.textContent.trim()) node = walker.nextNode();
        if (!node) return null;
        const range = document.createRange();
        range.selectNodeContents(node);
        return { left: Math.round(range.getBoundingClientRect().left * 10) / 10, weight: getComputedStyle(node.parentElement).fontWeight };
      };
      // 빈 제목(No title, 보통 굵기)은 견주지 않는다
      const rows = [...document.querySelectorAll('[data-testid="documents-list"] .doc-row')].filter((row) => !row.querySelector(".doc-title .doc-title-empty"));
      const rejected = rows.find((row) => row.querySelector('[data-testid$="-reason"]'))?.querySelector(".doc-title");
      const normal = rows.find((row) => !row.querySelector('[data-testid$="-reason"]'))?.querySelector(".doc-title");
      if (!rejected || !normal) return { missing: true };
      const left = { rejected: textLeft(rejected), normal: textLeft(normal) };
      return left.rejected && left.normal ? left : { missing: true };
    }),
    expect: (value) => !value.missing && Math.abs(value.rejected.left - value.normal.left) <= 1 && value.rejected.weight === value.normal.weight,
    note: "rejected Old row title text left x equals normal Old row title text left x, same font-weight",
  },
  {
    // C10d: 정상 상태 아이콘에 포커스하면 툴팁이 뜨고(Ready), aria-label이 비어 있지 않다. 글자 알약이 아니라 아이콘이다
    id: "C10d", ds: "mid", user: MEMBER, views: [1440],
    path: (ids) => `/bundles/${ids.mid[2]}/documents`,
    open: async (page) => {
      await page.locator('[data-testid$="-status"]').first().waitFor({ timeout: T });
    },
    measure: async (page) => {
      const status = page.locator('[data-testid$="-status"][data-state="ok"]').first();
      const aria = (await status.getAttribute("aria-label")) ?? "";
      const text = ((await status.textContent()) ?? "").trim();
      await status.focus();
      await page.waitForTimeout(500);
      const tip = ((await page.locator('[role="tooltip"]').first().textContent().catch(() => "")) ?? "").trim();
      return { aria, text, tip };
    },
    expect: (value) => value.aria.length > 0 && value.text === "" && value.tip.includes("Ready"),
    note: "normal status icon: non-empty aria-label, no text, focus shows 'Ready' tooltip",
  },
  // ---- 결과물 한 벌: Excel 미리보기 창 · 칸 제목 · 긴 C의 끝 표지 · 개요 검토 조건 아홉 줄 ----
  {
    // P1: W1 미리보기 창이 화면 안(받기 단추까지)이고, 쪽·창·시트 어디에도 스크롤 상자가 없으며(시트 보기는 transform으로 옮긴다 - MD 2 S1),
    //     표는 폭에 맞춘 한 장이라 틀이 1,000px 이상이면 마지막(9번째) 열 머리가 틀 안에 보이고 좁으면 표가 최소 폭 1,000px로 남아 가로로 끌어 본다.
    //     탭 넷(C 시트는 숨김, 1a §14 - 전에는 다섯)이 잘리거나 겹치지 않고, 휠로 아래로 옮겨도 머리 표는 제자리이며 가로로는 본문과 같이 옮겨진다.
    //     종이 색은 화면 테마와 무관하다(THEMES=light,dark로 돌려 같은 값인지 본다). 파일 이름으로 W1을 찍었는지 확인한다
    id: "P1", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-export-open").click();
      await page.locator('[data-testid="export-preview-sheet"] tbody tr').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.evaluate(async () => {
      const dialog = document.querySelector('[data-testid="export-preview"]');
      const sheet = document.querySelector('[data-testid="export-preview-sheet"]');
      const box = dialog.getBoundingClientRect();
      const download = document.querySelector('[data-testid="export-preview-download"]').getBoundingClientRect();
      const tabs = [...document.querySelectorAll('[data-testid^="export-preview-tab-"]')];
      const tabBoxes = tabs.map((tab) => tab.getBoundingClientRect());
      const headTable = document.querySelector('[data-testid="export-preview-head"]');
      const body = document.querySelector('[data-testid="export-preview-body"]');
      const clip = body.parentElement;
      const heads = [...headTable.querySelectorAll("td[data-head]")];
      const frameBox = sheet.getBoundingClientRect();
      const lastHead = heads.at(-1).getBoundingClientRect();
      const headTop = headTable.getBoundingClientRect().top;
      // 스크롤바가 없으니 휠로 옮긴다 - 아래로 600, 오른쪽으로 400(옮길 수 있는 만큼만 간다)
      const settle = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      sheet.dispatchEvent(new WheelEvent("wheel", { deltaY: 600, bubbles: true, cancelable: true }));
      sheet.dispatchEvent(new WheelEvent("wheel", { deltaX: 400, bubbles: true, cancelable: true }));
      await settle();
      const moved = new DOMMatrixReadOnly(getComputedStyle(body).transform);
      const headMoved = new DOMMatrixReadOnly(getComputedStyle(headTable).transform);
      const headDrift = Math.round(headTable.getBoundingClientRect().top - headTop);
      sheet.dispatchEvent(new WheelEvent("wheel", { deltaX: -5000, deltaY: -50000, bubbles: true, cancelable: true }));
      await settle();
      // 시트 안에 스크롤 상자(overflow auto · scroll)가 하나도 없다
      const scrollBoxes = [sheet, ...sheet.querySelectorAll("*")].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflow)).length;
      const head = getComputedStyle(heads[0]);
      return {
        file: document.querySelector('[data-testid="export-preview-file-name"]').textContent.slice(0, 22),
        inView: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && download.bottom <= innerHeight,
        pageX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        dialogX: dialog.scrollWidth > dialog.clientWidth + 1,
        sheetX: sheet.scrollWidth > sheet.clientWidth + 1,
        scrollBoxes,
        heads: heads.length,
        // 틀이 1,180px 이상이면 표가 틀 폭과 같고 마지막(9번째) 머리가 틀 안 - 좁으면 표가 최소 폭 1,180px로 남는다(가로로 끌어 본다)
        fits: clip.clientWidth >= 1000 ? body.offsetWidth <= clip.clientWidth + 1 && lastHead.right <= frameBox.right + 1 : body.offsetWidth === 1000,
        movedY: -Math.round(moved.m42),
        movedX: -Math.round(moved.m41),
        headX: -Math.round(headMoved.m41),
        canMoveX: Math.max(0, body.offsetWidth - clip.clientWidth),
        tabs: tabs.length,
        // 글 상자가 단추 밖으로 나가는가(넘친 글은 보이는 채로 옆 탭을 덮는다 - scrollWidth로는 안 잡힌다)
        tabsClipped: tabs.some((tab) => {
          const range = document.createRange();
          range.selectNodeContents(tab);
          const text = range.getBoundingClientRect();
          const own = tab.getBoundingClientRect();
          return text.left < own.left - 1 || text.right > own.right + 1 || text.top < own.top - 1 || text.bottom > own.bottom + 1;
        }),
        tabsOverlap: tabBoxes.some((b, i) => i > 0 && Math.abs(b.top - tabBoxes[i - 1].top) < 1 && b.left < tabBoxes[i - 1].right - 1),
        headDrift,
        colors: `${getComputedStyle(sheet).backgroundColor}|${head.backgroundColor}|${head.color}`,
      };
    }),
    expect: (value) => /^BND-\d{4}_SYNTHETIC W1 /.test(value.file) && value.inView && !value.pageX && !value.dialogX && !value.sheetX && value.scrollBoxes === 0
      && value.heads === 9 && value.fits && value.tabs === 5 &&!value.tabsClipped && !value.tabsOverlap
      && value.movedY > 0 && Math.abs(value.headDrift) <= 2 && value.movedX === Math.min(400, value.canMoveX) && value.headX === value.movedX
      && value.colors === "rgb(255, 255, 255)|rgb(43, 47, 54)|rgb(255, 255, 255)",
    note: "W1 Excel preview: window and Download inside the viewport, no scroll box anywhere (sheet moves by transform), 9 heads fit the frame or the table keeps its 1000px floor, 5 tabs unclipped, head stays put on vertical moves and follows sideways, Graphite paper in every theme",
  },
  {
    // T1: W1 Assign 나무의 칸 제목 자리(코드가 가장 긴 SOP) - 항목 글이 상자를 넘치지 않고 나무가 가로로 넘치지 않으며, 고른 칸 제목의 보낼 곳 카드가 넘치지 않는다
    id: "T1", ds: "worst", user: MEMBER, drafting: true, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/assign`,
    open: async (page) => {
      await page.locator('[data-testid="assign-bar"]').waitFor({ timeout: T });
      // 첫 줄은 제목(칸 제목 자리가 보이는 줄)
      await page.keyboard.press("j");
      await page.locator('[data-testid="assign-row-id"]').waitFor({ timeout: T });
      await page.getByTestId("assign-acc-all").click();
      const bundleId = /bundles\/(\d+)/.exec(page.url())[1];
      const tobe = await (await page.request.get(`${BASE}/api/bundles/${bundleId}/tobe`, { headers: { "X-Dev-User": MEMBER } })).json();
      const longest = tobe.docs.filter((doc) => doc.doc_type === "sop" && doc.entrance === "assign").map((doc) => doc.code).sort((a, b) => b.length - a.length)[0];
      await page.locator(`[data-testid="assign-tree-p${longest}"]`).click();
      await page.locator('[data-testid^="assign-tree-place-heading:"]').first().waitFor({ timeout: T });
    },
    measure: async (page) => {
      const tree = await page.evaluate(() => {
        const root = document.querySelector(".dest-tree");
        const leaves = [...root.querySelectorAll(".tree-leaf")];
        const rootBox = root.getBoundingClientRect();
        return {
          title: document.querySelector('[data-testid="top-bar-bundle-title"]').textContent.slice(0, 12),
          headings: root.querySelectorAll('[data-testid^="assign-tree-place-heading:"]').length,
          leafSpill: leaves.filter((leaf) => leaf.scrollWidth > leaf.clientWidth + 1 || leaf.getBoundingClientRect().right > rootBox.right + 1).length,
          treeX: root.scrollWidth > root.clientWidth + 1,
        };
      });
      await page.locator('[data-testid^="assign-tree-place-heading:"]').first().click();
      await page.locator('[data-testid="assign-primary"][data-state="confirm"]').waitFor({ timeout: T });
      const chosen = await page.locator('[data-testid="assign-chosen"]').evaluate((el) => ({ text: el.textContent, spill: el.scrollWidth > el.clientWidth + 1 }));
      return { ...tree, chosenSpill: chosen.spill, chosenIsHeading: /Slot heading|칸 제목/.test(chosen.text) };
    },
    expect: (value) => value.title === "SYNTHETIC W1" && value.headings > 0 && value.leafSpill === 0 && !value.treeX && !value.chosenSpill && value.chosenIsHeading,
    note: "W1 Assign tree: slot heading items fit their box, tree does not overflow, chosen slot heading card reads 'Slot heading' and fits",
  },
  {
    // C13: W1 결과물 C를 이어 그리는 끝 - 마지막 줄이 끝 표지(output-c-more) 위에 있고, 이어 그리면 줄이 는다.
    // 결과 화면의 C는 읽기 전용이라 줄 끝 단추가 없다 - 단추 겹침은 Order 화면에서 잰다(C8, 겹침 감사의 outputs-c-rows·outputs-c-end-rows)
    id: "C13", ds: "worst", user: MEMBER, drafting: true, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-c").click();
      await page.locator('[data-testid="output-c-more"]').waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: async (page) => {
      const measureEdge = () => page.evaluate(() => {
        const more = document.querySelector('[data-testid="output-c-more"]')?.getBoundingClientRect() ?? null;
        const rows = [...document.querySelectorAll('[data-testid^="output-c-row-"]')];
        const last = rows.at(-1)?.getBoundingClientRect();
        // 읽기 전용 C에 줄 끝 단추가 생기면 알 수 있게 센다(있으면 안 된다)
        return { rows: rows.length, buttons: document.querySelectorAll('[data-testid="output-c"] :is(.c-acts, .c-more)').length, lastAboveMore: !more || !last || last.bottom <= more.top + 0.5 };
      });
      const first = await measureEdge();
      await page.locator('[data-testid="output-c-more"]').scrollIntoViewIfNeeded();
      await page.waitForFunction((count) => document.querySelectorAll('[data-testid^="output-c-row-"]').length > count, first.rows, { timeout: T });
      await page.waitForTimeout(400);
      const second = await measureEdge();
      const title = await page.locator('[data-testid="top-bar-bundle-title"]').evaluate((el) => el.textContent.slice(0, 12));
      return { title, first, second };
    },
    expect: (value) => value.title === "SYNTHETIC W1" && value.second.rows > value.first.rows && value.first.buttons === 0 && value.second.buttons === 0 && value.first.lastAboveMore && value.second.lastAboveMore,
    note: "W1 output C (read-only, no row buttons): the last row sits above the end marker before and after the next rows are drawn",
  },
  {
    // N1: Assign New 칸의 엮은 문서 - 칸 머리의 칸 제목 출처가 길어도(여러 옛 문서) 칸 이름을 덮지 않고 한 줄에서 말줄임된다.
    //     W1에는 칸 제목이 없어 엮은 문서 응답의 칸마다 긴 출처 글을 넣어 그린다(DB는 그대로)
    id: "N1", ds: "worst", user: MEMBER, drafting: true, views: [1120, 1440],
    path: (ids) => `/bundles/${ids.w[1]}/assign`,
    open: async (page) => {
      const note = `← ${Array.from({ length: 14 }, (_, i) => `OLD-${90 + i} §${i + 1}`).join(", ")}`;
      await page.route("**/outputs/c/docs/**", async (route) => {
        const response = await route.fetch();
        const doc = await response.json();
        for (const section of doc.sections ?? []) section.heading_note = note;
        await route.fulfill({ response, json: doc });
      });
      await page.locator('[data-testid="assign-bar"]').waitFor({ timeout: T });
      // 코드가 가장 긴 아직 안 쓴 SOP(칸 머리가 있는 문서) - 고르기 칸이 길어져도 칸 머리가 칸 안에 있어야 한다
      const bundleId = /bundles\/(\d+)/.exec(page.url())[1];
      const tobe = await (await page.request.get(`${BASE}/api/bundles/${bundleId}/tobe`, { headers: { "X-Dev-User": MEMBER } })).json();
      const sop = tobe.docs.filter((doc) => doc.doc_type === "sop" && doc.entrance === "assign").sort((a, b) => b.code.length - a.code.length)[0];
      await page.locator('[data-testid="assign-new-doc"]').click();
      await page.locator(`[data-testid="assign-new-doc-option-${sop.id}"]`).click();
      await page.locator('[data-testid^="assign-new-heading-note-"]').first().waitFor({ timeout: T });
      await page.waitForTimeout(SETTLE_MS);
    },
    measure: (page) => page.evaluate(() => {
      const pane = document.querySelector('[data-testid="assign-new"]');
      const paneRight = pane.getBoundingClientRect().right;
      const headSpill = [...pane.querySelector(".pane-head").children].filter((el) => el.getBoundingClientRect().right > paneRight + 1).length;
      const notes = [...document.querySelectorAll('[data-testid^="assign-new-heading-note-"]')];
      let covers = 0;
      let spillOut = 0;
      let multiLine = 0;
      for (const note of notes) {
        // 엮은 문서의 칸 머리는 제목 박스(시안 2 D6) - 박스 글 줄의 첫 요소가 칸 이름
        const head = note.closest(".new-head-text");
        const label = head.firstElementChild.getBoundingClientRect();
        const box = note.getBoundingClientRect();
        if (box.left < label.right - 0.5) covers += 1;
        if (box.right > head.getBoundingClientRect().right + 0.5) spillOut += 1;
        if (box.height > parseFloat(getComputedStyle(note).lineHeight) * 1.5) multiLine += 1;
      }
      return { notes: notes.length, covers, spillOut, multiLine, truncated: notes.filter((note) => note.scrollWidth > note.clientWidth + 1).length, headSpill };
    }),
    expect: (value) => value.notes > 0 && value.covers === 0 && value.spillOut === 0 && value.multiLine === 0 && value.truncated > 0 && value.headSpill === 0,
    note: "composed New pane (longest SOP code): pane head stays inside the pane; long slot heading notes stay on one line after the slot name, truncated, never over the name",
  },
  {
    // A4b: W1 결과물 A를 끝까지 이어 그려 네 자리 Row 번호가 한 줄인지 본다.
    //     규칙 2(문단 박스, v1.6.3) 뒤 W1 옛 줄이 1,000개 아래(738)라 네 자리가 없으면, 번호 칸 마지막 20개에 네 자리를 넣어 잰다(기준 그대로)
    id: "A4b", ds: "worst", user: MEMBER, views: [1120],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-a").click();
      await page.locator('tr[data-testid^="output-a-row-"]').first().waitFor({ timeout: T });
      const more = page.locator('[data-testid="output-a-more"]');
      for (let step = 0; step < 300 && (await more.count()) > 0; step += 1) {
        await more.scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
      }
    },
    measure: (page) => page.evaluate(() => {
      const numbered = [...document.querySelectorAll('[data-testid^="output-a-row-no-"]')].filter((td) => /^\d+$/.test(td.textContent.trim()));
      if (!numbered.some((td) => /^\d{4,}$/.test(td.textContent.trim()))) numbered.slice(-20).forEach((td, i) => { td.textContent = String(1000 + i); });
      const cells = numbered.filter((td) => /^\d{4,}$/.test(td.textContent.trim()));
      const lineCount = (td) => {
        const range = document.createRange();
        range.selectNodeContents(td);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      };
      return { title: document.querySelector('[data-testid="top-bar-bundle-title"]').textContent.slice(0, 12), fourDigit: cells.length, wrapped: cells.filter((td) => lineCount(td) > 1).length };
    }),
    expect: (value) => value.title === "SYNTHETIC W1" && value.fourDigit > 0 && value.wrapped === 0,
    note: "W1 output A: four-digit Row numbers stay on one line",
  },
  {
    // O1: 개요 검토 조건 아홉 줄(버전 채우기 포함) - 펼친 목록의 줄이 상자를 넘치지 않고 아홉 줄이다. W1(모자란 조건이 많음)·W6(요청 직전)
    id: "O1", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => [`/bundles/${ids.w[1]}`, `/bundles/${ids.w[6]}`],
    open: async (page) => {
      await page.locator('[data-testid="overview-gate-list"]').waitFor({ timeout: T });
      const more = page.locator('[data-testid="overview-gate-more"]');
      if (await more.count()) await more.click();
      await page.waitForTimeout(400);
    },
    measure: (page) => page.evaluate(() => {
      const box = document.querySelector('[data-testid="overview-gate"]');
      const cards = [...box.querySelectorAll(".gate-card")];
      return {
        title: document.querySelector('[data-testid="top-bar-bundle-title"]').textContent.slice(0, 12),
        lines: cards.length,
        spill: cards.filter((card) => card.scrollWidth > card.clientWidth + 1 || card.getBoundingClientRect().right > box.getBoundingClientRect().right + 1).length,
        boxX: box.scrollWidth > box.clientWidth + 1,
        maxLine: Math.round(Math.max(...cards.map((card) => card.getBoundingClientRect().height))),
        canRequest: !document.querySelector('[data-testid="overview-request-review"]')?.disabled,
      };
    }),
    expect: (value) => /^SYNTHETIC W[16]$/.test(value.title) && value.lines === 8 && value.spill === 0 && !value.boxX && value.maxLine <= 120 && (value.title !== "SYNTHETIC W6" || value.canRequest),
    note: "overview gate list: eight lines when expanded (boundary checks are no longer a condition), none spills its box (W1 and W6); W6 can still request review",
  },
  // ---- 표·그림·캡션 Task 5: 넓은 표는 세로로 늘지 않고 좌우로 스크롤한다(OLD-89 캡션 극단 문서). 기존 T1과 겹치지 않게 TW ----
  {
    // TW1: Assign Old 칸에서 18열 표·600자 칸 표 - 한 단(?edit=)과 양 단 둘 다
    id: "TW1", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/assign?edit=${ids.docs.captions}`,
    open: async (page) => {
      await page.locator(".ptbl").first().waitFor({ timeout: T });
    },
    measure: async (page, url) => {
      const scroller = ".assign-panes [data-pane='old'] .pane-body";
      const groupId = await findDeletedLongCellGroup(page, url);
      await scrollUntilWideTable(page, scroller);
      const single = await measureWithLongCell(page, scroller, groupId);
      await page.getByTestId("assign-view-two").click();
      await page.waitForTimeout(SETTLE_MS);
      await scrollUntilWideTable(page, scroller);
      const two = await measureWithLongCell(page, scroller, groupId);
      return { single, two };
    },
    expect: (value) => [value.single, value.two].every(isWideTableOk),
    note: "Assign old pane (one and two panes): no page scroll, 18-col table rows <= 66px, 600-char cell folds at 32.4-36ch, tables scroll inside their own box",
  },
  {
    // TW2: 결과물 C - 시드가 OLD-89의 첫 표 셋(18열 표 포함)을 한 칸에 확정해 둔다. 600자 칸 표는 C에 없다
    id: "TW2", ds: "worst", user: MEMBER, drafting: true, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/outputs`,
    open: async (page) => {
      await page.getByTestId("outputs-tab-c").click();
      await page.locator('[data-testid^="output-c-section-"]').first().waitFor({ timeout: T });
    },
    measure: async (page) => {
      await scrollUntilWideTable(page, null);
      return measureWideTables(page);
    },
    expect: (value) => isWideTableOk({ ...value, cell600: value.cell600 ?? { width: 1, limit: 1 } }),
    note: "output C: no page scroll, 18-col table rows <= 66px, the table scrolls inside its own box",
  },
  {
    // TW3: Assign Old 머리 줄 - 420자 캡션은 두 줄에서 말줄임, 표를 고르면 펼친다. 머리 줄이 조각 밖으로 넘치지 않는다. 문서 id는 주소 #doc=로 넘긴다
    id: "TW3", ds: "worst", user: MEMBER, views: [1120, 1920],
    path: (ids) => `/bundles/${ids.w[1]}/assign#doc=${ids.docs.captions}`,
    open: async (page) => {
      const docId = /#doc=(\d+)/.exec(page.url())[1];
      await page.locator('[data-testid="assign-old-doc"]').click();
      await page.locator(`[data-testid="assign-old-doc-option-${docId}"]`).click();
      await scrollUntilWideTable(page, ".assign-panes [data-pane='old'] .pane-body");
    },
    measure: async (page) => {
      const read = () =>
        page.evaluate(() => {
          const table = [...document.querySelectorAll(".ptbl")].find((one) => one.rows[0]?.cells.length === 18);
          const strip = table?.closest(".strip");
          const head = strip?.querySelector(".bundle-head");
          const caption = head?.querySelector(".bundle-head-caption");
          if (!strip || !head || !caption) return null;
          const lineHeight = parseFloat(getComputedStyle(head).lineHeight);
          return {
            lines: Math.round(caption.getBoundingClientRect().height / lineHeight),
            headSpill: Math.round(head.getBoundingClientRect().right - strip.getBoundingClientRect().right),
            pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
      const before = await read();
      await page.locator(".strip:has(.ptbl tr:first-child > td:nth-child(18)) .bundle-head-id").click();
      await page.waitForTimeout(SETTLE_MS);
      return { before, after: await read() };
    },
    expect: (value) => value.before !== null && value.after !== null && value.before.lines === 2 && value.after.lines > 2 && value.before.headSpill <= 0 && value.after.headSpill <= 0 && value.before.pageScroll === 0 && value.after.pageScroll === 0,
    note: "Assign old head row: a 420-char caption stays at two lines, opens fully when the table is picked, never spills its strip, and no page scroll before or after the pick",
  },
];

// 18열 표가 그려질 때까지 스크롤한다 - 긴 문서·긴 C는 화면 밖 줄을 늦게 그린다. scroller가 null이면 C의 끝 표지(output-c-more)를 화면에 끌어온다
async function scrollUntilWideTable(page, scroller) {
  for (let step = 0; step < 80; step += 1) {
    const found = await page.evaluate(() => [...document.querySelectorAll(".ptbl")].some((table) => table.rows[0]?.cells.length === 18));
    if (found) break;
    await page.evaluate((selector) => {
      if (!selector) {
        document.querySelector('[data-testid="output-c-more"]')?.scrollIntoView({ block: "end" });
        return;
      }
      const el = document.querySelector(selector);
      el.scrollTop += el.clientHeight * 0.8;
    }, scroller);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => [...document.querySelectorAll(".ptbl")].find((table) => table.rows[0]?.cells.length === 18)?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
}

// 600자 칸 표의 묶음 Unit id - 칸 문장 하나가 590자 넘는 표(삭제 줄 testid가 이 id를 쓴다). 묶음은 Unit이 1,000개를 넘으니 그 문서의 줄만 받는다
async function findDeletedLongCellGroup(page, url) {
  const opened = new URL(url, BASE);
  const [, , bundleId] = opened.pathname.split("/");
  const docId = Number(opened.searchParams.get("edit"));
  const res = await page.request.get(`${BASE}/api/bundles/${bundleId}/units?limit=1000&offset=0&document_id=${docId}`, { headers: { "X-Dev-User": MEMBER } });
  if (!res.ok()) throw new Error(`units list ${res.status()} for ${url}`);
  const body = await res.json();
  const cell = body.items.find((unit) => unit.group_unit_id !== null && unit.text.length >= 590);
  if (!cell) throw new Error(`no table cell of 590+ chars in document ${docId} (units ${body.items.length}/${body.total})`);
  return cell.group_unit_id;
}

// 삭제된 표는 시안 1부터 흐린 한 줄로 접혀 칸이 그려지지 않는다 - 사람처럼 그 줄을 눌러 펼친 뒤 600자 칸을 잰다. 18열 표는 펼치기 전에 먼저 재고, 같은 값 모양에 600자 칸만 합친다
async function measureWithLongCell(page, scroller, groupId) {
  const base = await measureWideTables(page);
  const line = page.locator(`.assign-panes [data-pane='old'] [data-testid$="-deleted-u${groupId}"]`);
  // 고른 삭제 박스는 접히지 않는다 - 그 표가 이미 골라져 펼쳐져 있으면 누르지 않고 잰다
  const isOpen = () => page.evaluate(() => [...document.querySelectorAll(".ptbl td")].some((td) => td.textContent.trim().length >= 590));
  for (let step = 0; step < 120 && (await line.count()) === 0 && !(await isOpen()); step += 1) {
    await page.evaluate((selector) => {
      const el = document.querySelector(selector);
      el.scrollTop += el.clientHeight * 0.8;
    }, scroller);
    await page.waitForTimeout(150);
  }
  if (!(await isOpen())) {
    if ((await line.count()) === 0) throw new Error(`deleted line for table group ${groupId} never rendered`);
    await line.first().scrollIntoViewIfNeeded();
    await line.first().click();
  }
  await page.waitForFunction(() => [...document.querySelectorAll(".ptbl td")].some((td) => td.textContent.trim().length >= 590), null, { timeout: T });
  await page.evaluate(() => [...document.querySelectorAll(".ptbl td")].find((td) => td.textContent.trim().length >= 590)?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const opened = await measureWideTables(page);
  return { ...base, cell600: opened.cell600 };
}

// 18열 표의 가장 높은 행, 600자 칸의 글 폭과 36ch, 표가 제 스크롤 상자 밖으로 나가는지
async function measureWideTables(page) {
  return page.evaluate(() => {
    const tables = [...document.querySelectorAll(".ptbl")];
    const wide = tables.find((table) => table.rows[0]?.cells.length === 18);
    const longCell = [...document.querySelectorAll(".ptbl td")].find((td) => td.textContent.trim().length >= 590);
    let cell600 = null;
    if (longCell) {
      const style = getComputedStyle(longCell);
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;visibility:hidden;width:36ch";
      longCell.appendChild(probe);
      const limit = probe.getBoundingClientRect().width;
      probe.remove();
      const width = longCell.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      cell600 = { width: Math.round(width), limit: Math.round(limit) };
    }
    // 표를 감싼 .ptbl-scroll이 조각(용지) 오른쪽을 넘지 않는다 - 넘치는 것은 상자 안 스크롤뿐
    const boxOut = Math.round(Math.max(0, ...tables.map((table) => {
      const box = table.closest(".ptbl-scroll");
      const frame = box?.parentElement;
      return box && frame ? box.getBoundingClientRect().right - frame.getBoundingClientRect().right : 0;
    })));
    const wideBox = wide?.closest(".ptbl-scroll");
    return {
      docX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      viewport: window.innerWidth,
      wideRow: wide ? Math.round(Math.max(...[...wide.rows].map((row) => row.getBoundingClientRect().height))) : null,
      wideScrolls: wideBox ? wideBox.scrollWidth > wideBox.clientWidth : null,
      // 스크롤 상자 없이 그려진 표 - 넘치면 조각·용지를 민다
      unwrapped: tables.filter((table) => !table.closest(".ptbl-scroll")).length,
      cell600,
      boxOut,
    };
  });
}

// 1120에서는 18열 표가 반드시 상자 안에서 가로로 스크롤한다(넓은 창은 다 들어갈 수도 있다)
function isWideTableOk(value) {
  return value.docX === false && value.unwrapped === 0 && value.wideRow !== null && value.wideRow <= 66 && (value.viewport > 1120 || value.wideScrolls === true)
    && value.cell600 !== null && value.cell600.width <= value.cell600.limit + 1 && value.cell600.width >= value.cell600.limit * 0.9 && value.boxOut <= 1;
}
// B5는 새(문서 0개) Bundle이면 되므로 mid에서도 W7로 한 번 더 잰다(W7은 같은 DB에 있다)
AUDIT_ENTRIES.push({ ...AUDIT_ENTRIES.find((entry) => entry.id === "B5"), ds: "mid" });

// ---------- ids 지도 ----------

async function loadIds() {
  const api = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { "X-Dev-User": MEMBER } });
  const getJson = async (url) => {
    const response = await api.get(url);
    if (!response.ok()) throw new Error(`GET ${url} -> ${response.status()}`);
    return response.json();
  };
  const bundles = await getJson("/api/bundles");
  const findByPrefix = (prefix) => bundles.find((b) => b.title.startsWith(prefix))?.id;
  const ids = { mid: {}, w: {}, m: {}, light: [], docs: {} };
  for (let n = 1; n <= 5; n += 1) ids.mid[n] = findByPrefix(`SYNTHETIC ${n} `);
  const wPrefixes = ["W1 worst", "W2 in-review", "W3 returned", "W4 done", "W5 reopened", "W6 ready", "W7 empty"];
  wPrefixes.forEach((name, i) => { ids.w[i + 1] = findByPrefix(`SYNTHETIC ${name}`); });
  // 지도용 M1~M8 — qa.member가 구성원인 M1~M5만 목록에 있다(M6~M8은 undefined)
  for (let n = 1; n <= 8; n += 1) ids.m[n] = findByPrefix(`SYNTHETIC M${n} map`);
  const known = new Set([...Object.values(ids.mid), ...Object.values(ids.w), ...Object.values(ids.m)]);
  ids.light = bundles.filter((b) => !known.has(b.id)).map((b) => b.id).sort((a, b) => a - b);
  if (ids.w[1]) {
    const documents = await getJson(`/api/bundles/${ids.w[1]}/documents`);
    const docPrefixes = { big: "SYNTHETIC_OLD-90_", tables: "SYNTHETIC_OLD-92_", longName: "SYNTHETIC_OLD-93_", longNameEn: "SYNTHETIC_OLD-94_", pdf: "SYNTHETIC_OLD-96_", failed: "SYNTHETIC_corrupt", captions: "SYNTHETIC_OLD-89_" };
    for (const [key, prefix] of Object.entries(docPrefixes)) ids.docs[key] = documents.find((d) => d.file_name.startsWith(prefix))?.id;
  }
  await api.dispose();
  return ids;
}

function checkIds(ids) {
  const missing = DS === "mid"
    ? [1, 2, 3, 4, 5].filter((n) => !ids.mid[n]).map((n) => `mid ${n}`)
    : [
      ...[1, 2, 3, 4, 5, 6, 7].filter((n) => !ids.w[n]).map((n) => `w ${n}`),
      ...(ids.m[1] ? [] : ["m 1"]),
      ...Object.entries(ids.docs).filter(([, v]) => !v).map(([k]) => `docs.${k}`),
    ];
  if (missing.length > 0) throw new Error(`seed data not found (${missing.join(", ")}) - run scripts.seed_sop_demo and scripts.seed_sop_worst on this DB first`);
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
  const getContext = async (user, width, lang, theme, drafting) => {
    const key = `${user}|${width}|${lang}|${theme}|${drafting}`;
    if (!contexts.has(key)) {
      const ctx = await browser.newContext({ viewport: { width, height: HEIGHTS[width] ?? 900 }, deviceScaleFactor: 1 });
      await ctx.addInitScript((init) => {
        if (location.protocol === "about:") return;
        localStorage.setItem("sopa.devUser", init.user);
        localStorage.setItem("sopa.lang", init.lang);
        localStorage.setItem("sopa.theme", init.theme);
        // ?edit= 주소는 한 단 보기를 기억시킨다 - 뒤 항목이 그 상태를 물려받지 않게 문서를 읽을 때마다 지운다(양 단이 기본)
        localStorage.removeItem("sopa.assign.single");
        // 숨긴 기능(새 문서를 만드는 쪽)의 항목만 켠다 - 나머지는 실사용 화면 그대로
        if (init.drafting) localStorage.setItem("sopa.drafting", "1");
      }, { user, lang, theme, drafting });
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
            const ctx = await getContext(item.user, width, lang, theme, entry.drafting === true);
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
              // 연 주소도 넘긴다 - 화면이 ?edit= 같은 쿼리를 지운 뒤에도 항목이 처음 연 문서를 알게(TW1)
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
