// 겹침 감사(Playwright + 시스템 Chrome) - 호버로 펼치거나 떠서 보이는 UI가 옆 글자·입력을 덮는지 잰다.
// 모핑 단추(.mbtn — 라벨 폭은 px로 손으로 맞춘 값이라 번역이 길어지면 조용히 겹친다)와 묶음 머리 줄. v2 화면이 열리는 대로 그 모듈이 장면을 더한다.
// 전제: reset_db → seed_v2_demo 직후 backend 8777(DEV_ENFORCE_PERMISSIONS=true) + frontend 3777. DB를 바꾸지 않는다.
// 실행(frontend/ 에서): node scripts/pw-overlap-audit.mjs — 겹침이 하나라도 있으면 종료 코드 1, 그 화면은 ../.shots/overlap-*.png
// 선택 env: WIDTHS(기본 1080,1280,1728,1920,2560 - src/lib/width-stage.ts의 경계를 양쪽에서 밟는 다섯 폭, 사용자 결정 2026-12-05 D1 · D2) · LANGS(en,ko) · THEMES(light) · ONLY(장면 이름, 쉼표) · LONG=1(긴 이름·제목을 넣어 본다) · BUNDLE(기본 1 = 첫 시드 묶음)
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE_URL ?? "http://localhost:3777";
const SHOTS = resolve(process.cwd(), "../.shots");
const T = 15000;
const BUNDLE = Number(process.env.BUNDLE ?? 1);
const widths = (process.env.WIDTHS ?? "1080,1280,1728,1920,2560").split(",").map(Number);
const langs = (process.env.LANGS ?? "en,ko").split(",");
const themes = (process.env.THEMES ?? "light").split(",");
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
const LONG = process.env.LONG === "1";
const HOVER_SETTLE_MS = 950; // 모핑 지연(--morph-delay 180ms)과 전환(폭·투명도)이 끝날 때까지

mkdirSync(SHOTS, { recursive: true });

// 요소 상자와 겹치는 보이는 글자·입력 - 요소 자신·조상·투명한 것·말줄임으로 잘린 부분은 뺀다
async function findCovered(locator) {
  return locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const isVisible = (node) => {
      for (let cur = node; cur && cur !== document.documentElement; cur = cur.parentElement) {
        const style = getComputedStyle(cur);
        if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) < 0.05) return false;
      }
      return true;
    };
    const overlaps = (r) => r.width > 0 && r.height > 0 && Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1;
    // 넘침을 자르는 조상 밖은 보이지 않는다
    const clip = (rect, parent) => {
      let { left, top, right, bottom } = rect;
      for (let cur = parent; cur && cur !== document.body; cur = cur.parentElement) {
        const style = getComputedStyle(cur);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") {
          const c = cur.getBoundingClientRect();
          left = Math.max(left, c.left); top = Math.max(top, c.top); right = Math.min(right, c.right); bottom = Math.min(bottom, c.bottom);
        }
      }
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const hits = [];
    // 창 안의 단추는 창 뒤(가려진 화면)의 글자와 견주지 않는다
    const root = el.closest('[role="dialog"]') ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.textContent.trim() || el.contains(node) || !parent || !isVisible(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].map((rect) => clip(rect, parent)).some(overlaps)) hits.push(`text "${node.textContent.trim().slice(0, 30)}"`);
    }
    for (const other of root.querySelectorAll("input, textarea, select, [role=combobox], button")) {
      if (other === el || other.contains(el) || el.contains(other) || !isVisible(other)) continue;
      // 글자와 같이 넘침을 자르는 조상 밖은 보이지 않는다 - 스크롤 칸 아래로 굴러 내려간 칸을 겹침으로 잡지 않는다
      if (overlaps(clip(other.getBoundingClientRect(), other.parentElement))) hits.push(`${other.tagName.toLowerCase()} ${other.getAttribute("data-testid") ?? ""}`);
    }
    return { hits: [...new Set(hits)], width: Math.round(box.width) };
  });
}

// 요소 안 글자가 제 상자를 넘치는지(잘려 보이는 라벨)와 화면 밖으로 나갔는지. skip은 일부러 잘라 둔 자리(접힌 모핑 라벨 - 펼침은 올려서 재는 단추 감사의 몫)
async function findSpill(locator, skip = null) {
  return locator.evaluate((el, skipSelector) => {
    const box = el.getBoundingClientRect();
    const hits = [];
    if (box.left < 0 || box.top < 0 || box.right > window.innerWidth || box.bottom > window.innerHeight) hits.push("outside the viewport");
    for (const node of [el, ...el.querySelectorAll("*")]) {
      if (skipSelector && node.matches(skipSelector)) continue;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== "visible") hits.push(`clipped "${node.textContent.trim().slice(0, 30)}"`);
    }
    return hits;
  }, skip);
}

// 펼치는 단추를 하나씩 올려 본다(앞 6개)
async function auditHover(page, selector, report) {
  const buttons = await page.locator(selector).all();
  if (buttons.length === 0) report("no element matched", selector);
  for (const button of buttons.slice(0, 6)) {
    await button.scrollIntoViewIfNeeded();
    await button.hover();
    await page.waitForTimeout(HOVER_SETTLE_MS);
    const { hits, width } = await findCovered(button);
    if (hits.length > 0) report(`${await button.getAttribute("data-testid")} (${width}px)`, hits.join(", "));
    await page.mouse.move(0, 0);
  }
}

const mbtnScenes = [
  { name: "members-modal", user: "qa.member", url: `/bundles/${BUNDLE}`, ready: '[data-testid="top-bar-bundle-title"]', prepare: async (page) => {
    // 좁은 창(1280 아래)은 막대의 Members를 걷고 제목 판에서 연다
    if ((await page.locator('[data-testid="bundle-members"]').count()) > 0) await page.locator('[data-testid="bundle-members"]').click();
    else {
      await page.locator('[data-testid="top-bar-bundle-title"]').click();
      await page.locator('[data-testid="bundle-info-members"]').click();
    }
    await page.locator('[data-testid^="members-remove-"]').first().waitFor({ timeout: T });
  }, buttons: '[data-testid^="members-remove-"]', long: async (page) => {
    await page.locator('[data-testid^="members-row-"] .truncate').evaluateAll((els) => els.forEach((el) => { el.textContent = "Extremely Long Employee Display Name Example (QA Team Department Of Quality)"; }));
  } },
  { name: "admin-roles", user: "dev.admin", url: "/admin?tab=access", ready: '[data-testid="access-sub-roles"]', prepare: async (page) => {
    await page.locator('[data-testid="access-sub-roles"]').click();
    await page.locator('[data-testid^="role-edit-"]').first().waitFor({ timeout: T });
  }, buttons: '[data-testid^="role-edit-"], [data-testid^="role-delete-"]' },
  { name: "admin-grants", user: "dev.admin", url: "/admin?tab=access", ready: '[data-testid="access-sub-grants"]', prepare: async (page) => {
    await page.locator('[data-testid="access-sub-grants"]').click();
    await page.locator('[data-testid^="grant-remove-"]').first().waitFor({ timeout: T });
  }, buttons: '[data-testid^="grant-remove-"]', long: async (page) => {
    await page.locator('[data-testid^="grant-remove-"]').first().evaluate((btn) => {
      const row = btn.closest("tr");
      for (const cell of row ? [...row.cells].slice(0, -1) : []) for (const node of cell.querySelectorAll("span, div")) if (!node.children.length && node.textContent.trim()) node.textContent = "Very long subject name or department path for the layout check";
    });
  } },
].map((scene) => ({
  ...scene,
  run: async (page, report) => {
    if (scene.route) await page.route(...scene.route);
    await page.goto(`${BASE}${scene.url}`);
    await page.locator(scene.ready).first().waitFor({ timeout: T });
    await page.waitForTimeout(400);
    if (scene.prepare) await scene.prepare(page);
    if (LONG && scene.long) await scene.long(page);
    await auditHover(page, scene.buttons, report);
  },
}));

// 상단 막대의 묶음 자리(제목 단추 · 출력 언어 · Members · Edit bundle, 사용자 결정 2026-12-11 Q2) - 긴 제목에서도 언어 · 단추가 잘리거나 화면 밖으로 나가지 않고 서로 덮지 않는다.
// 제목 단추는 일부러 말줄임이라 잘림으로 세지 않는다(그 안의 글만 넘친다)
const bundleHeadScene = {
  name: "bundle-head",
  user: "qa.member",
  run: async (page, report) => {
    await page.goto(`${BASE}/bundles/${BUNDLE}`);
    await page.locator('[data-testid="top-bar-bundle-title"]').waitFor({ timeout: T });
    if (LONG) await page.locator('[data-testid="top-bar-bundle-title"] .truncate').evaluate((el) => { el.textContent = "SYNTHETIC extremely long bundle title that goes on and on to see how the top bar behaves when it runs out of room"; });
    await page.waitForTimeout(300);
    // 좁은 창(1280 아래)에는 Members · Edit bundle 대신 ⋯ 단추가 선다 - 있는 것만 잰다
    for (const testId of ["bundle-members", "bundle-edit", "top-bar-more", "top-bar-output-lang", "top-bar-user"]) {
      const target = page.locator(`[data-testid="${testId}"]`);
      if ((await target.count()) === 0) continue;
      const spill = await findSpill(target, ".tb-members-label");
      if (spill.length > 0) report(testId, spill.join(", "));
      const { hits } = await findCovered(target);
      if (hits.length > 0) report(testId, hits.join(", "));
    }
  },
};

// Assign 배치 B(As-is Tree 머리의 진행 · 거름, 찾기 줄 끝 도구, 오른쪽 칸, 접은 레일 - 진행 띠는 2026-12-11 Q1에 걷었다) - 단추와 판단 단추가 창 밖으로 나가거나 서로 덮지 않고, 접은 레일의 툴팁이 안쪽(왼쪽)으로 떠 창 안에 있다. 읽기만 한다
// 좁은 창의 진행 막대는 일부러 감춘다(수만, 값은 툴팁) - 잘림으로 세지 않는다
const STRIP_SKIP = ".sr-only, .sr-only *, .asg-prog-track, .asg-prog-track *";
const assignScene = {
  name: "assign-layout",
  user: "qa.member",
  run: async (page, report) => {
    await page.goto(`${BASE}/bundles/${BUNDLE}/assign`);
    await page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T });
    await page.keyboard.press("j");
    await page.waitForTimeout(300);
    const audit = async (selector, skip = null) => {
      for (const target of await page.locator(selector).all()) {
        if (!(await target.isVisible())) continue;
        const name = (await target.getAttribute("data-testid")) ?? selector;
        const spill = await findSpill(target, skip);
        if (spill.length > 0) report(name, spill.join(", "));
        const { hits } = await findCovered(target);
        if (hits.length > 0) report(name, hits.join(", "));
      }
    };
    await audit('[data-testid="assign-progress-meter"], [data-testid="assign-filter-unassigned"], [data-testid="assign-filter-more"], [data-testid="assign-hidden"], [data-testid="assign-undo"]', STRIP_SKIP);
    await audit('[data-testid="assign-tab-send"], [data-testid="assign-tab-preview"], [data-testid="assign-fold"], [data-testid^="assign-do-"]');
    await audit('[data-testid="assign-tree-search"], [data-testid^="assign-search-scope-"], [data-testid="assign-search-prev"], [data-testid="assign-search-next"]');
    // 단계 띠 Export의 알림 배지(번호 칸 옆 수)와 As-is Tree 머리의 도구(2L/1L · 문단 Excel)
    await audit('[data-testid="stage-nav-export-badge"]', STRIP_SKIP);
    await audit('[data-testid="assign-asis-lines"], [data-testid="assign-excel"]');
    try {
      await page.keyboard.press("]");
      await page.locator('[data-testid="assign-rail"]').waitFor({ timeout: T });
      await audit('[data-testid^="assign-rail-"], [data-testid="assign-unfold"]');
      // 꺼진 단추(보낼 곳이 없는 Assign · Also)는 포인터를 받지 않아 툴팁을 재지 않는다
      for (const icon of await page.locator('[data-testid^="assign-rail-"]:not(:disabled)').all()) {
        await icon.hover();
        const tip = page.locator('[role="tooltip"]').first();
        await tip.waitFor({ timeout: T });
        const [tipBox, iconBox] = [await tip.boundingBox(), await icon.boundingBox()];
        if (tipBox.x < 0 || tipBox.x + tipBox.width > iconBox.x + 1) report(await icon.getAttribute("data-testid"), `tooltip does not open to the left of the rail (${Math.round(tipBox.x)}..${Math.round(tipBox.x + tipBox.width)} against ${Math.round(iconBox.x)})`);
        await page.mouse.move(0, 0);
        await tip.waitFor({ state: "detached", timeout: T });
      }
    } finally {
      // 접힘은 이 브라우저에 남는다 - 컨텍스트는 장면마다 새로 열지만 남기지 않는다
      await page.evaluate(() => window.localStorage.removeItem("sopa.assign.rightFolded"));
    }
  },
};

const scenes = [...mbtnScenes, bundleHeadScene, assignScene].filter((scene) => !only || only.includes(scene.name));
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let problems = 0;
let runs = 0;
for (const scene of scenes) {
  for (const width of widths) {
    for (const lang of langs) {
      for (const theme of themes) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        await ctx.addInitScript(({ user, lang, theme }) => {
          if (location.protocol === "about:") return;
          localStorage.setItem("sopa.devUser", user);
          localStorage.setItem("sopa.lang", lang);
          localStorage.setItem("sopa.theme", theme);
          localStorage.setItem("sopa.practice.seen", "1"); // Assign 첫 진입의 연습 권하기 창을 띄우지 않는다
        }, { user: scene.user, lang, theme });
        const page = await ctx.newPage();
        const tag = `${scene.name} ${width} ${lang} ${theme}${LONG ? " long" : ""}`;
        const found = [];
        const report = (what, detail) => found.push(`${what}: ${detail}`);
        runs += 1;
        try {
          await scene.run(page, report);
        } catch (err) {
          found.push(`error: ${String(err).split("\n")[0]}`);
        }
        if (found.length > 0) {
          problems += found.length;
          for (const line of found) console.log(`FAIL  ${tag} ${line}`);
          await page.screenshot({ path: resolve(SHOTS, `overlap-${scene.name}-${width}-${lang}-${theme}${LONG ? "-long" : ""}.png`) }).catch(() => {});
        } else {
          console.log(`ok    ${tag}`);
        }
        await ctx.close();
      }
    }
  }
}
await browser.close();
console.log(problems === 0 ? `\nALL PASS (${runs} runs)` : `\n${problems} problem(s) in ${runs} runs`);
process.exit(problems === 0 ? 0 : 1);
