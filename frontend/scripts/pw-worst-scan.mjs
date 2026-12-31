// Worst-case screen scan (Playwright + system Chrome) - opens every screen on the extremes seed and measures generic breakage:
// page scrolling sideways, controls pushed out of the window, text spilling out of or silently cut by its box, text overlapping
// other visible text or controls, one-character columns and runaway table rows. Each run also leaves a screenshot for a human pass.
// Premise: reset_db → seed_v2_demo → seed_v2_extremes on the DB the backend runs (DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin).
//   Read only - scenes open menus, tabs and windows but never save.
//   RIGHT_WIDTH=360 opens the Assign right column at its narrowest - look at the assign-* scenes with and without it.
// Run (from frontend/): BASE_URL=http://localhost:3787 WIDTHS=1080,2560 LANGS=en,ko ONLY=home,documents node scripts/pw-worst-scan.mjs
//   Writes ../.shots/worst/<scene>-<width>-<lang>-<theme>.png and ../.shots/worst/report.json; exit 1 when anything was flagged.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE_URL ?? "http://localhost:3787";
const OUT = resolve(process.cwd(), "../.shots/worst");
const T = 20000;
const widths = (process.env.WIDTHS ?? "1080,1280,1728,1920,2560").split(",").map(Number);
const langs = (process.env.LANGS ?? "en,ko").split(",");
const themes = (process.env.THEMES ?? "light").split(",");
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
// SHARD=i/n scans every n-th scene from i (parallel runs), each with its own report file
const [shardIndex, shardCount] = (process.env.SHARD ?? "0/1").split("/").map(Number);
const HEIGHTS = { 1080: 720, 1280: 800, 1728: 1117, 1920: 1080, 2560: 1440 };
const SETTLE_MS = 900;
// 360 is the narrowest a person can drag it to (lib/assign-layout.ts)
const rightWidth = process.env.RIGHT_WIDTH ?? null;

mkdirSync(OUT, { recursive: true });

const id = (value) => `[data-testid="${value}"]`;

async function getJson(path, user = "qa.member") {
  const response = await fetch(`${BASE}/api${path}`, { headers: { "X-Dev-User": user } });
  if (!response.ok) throw new Error(`GET /api${path} -> ${response.status}`);
  return response.json();
}

// Extreme bundles are found by title prefix (seed_v2_extremes) - the scan never hard-codes ids
async function loadIds() {
  const bundles = await getJson("/bundles");
  const find = (test, label) => {
    const row = bundles.find(test);
    if (!row) throw new Error(`extremes bundle not found: ${label} - run scripts.seed_v2_extremes on this DB`);
    return row.id;
  };
  // without the extremes seed the scan still runs on the first bundle (to try the scan itself)
  const main = bundles.some((b) => b.title === "EXT UI") ? find((b) => b.title === "EXT UI", "EXT UI") : (console.warn("! no EXT UI bundle - scanning the first bundle"), bundles[0].id);
  const longest = [...bundles].sort((a, b) => b.title.length - a.title.length);
  const token = longest.find((b) => !/\s/.test(b.title))?.id ?? main;
  const words = longest.find((b) => /\s/.test(b.title))?.id ?? main;
  const asis = (await getJson(`/bundles/${main}/paragraphs?side=asis`)).documents;
  // seed_v2_extremes sends SOP-QA-7001 7.1 to 20 targets with the longest texts
  const mapped = asis.find((doc) => doc.doc_no === "SOP-QA-7001")?.paragraphs.find((paragraph) => paragraph.label === "7.1" && !paragraph.hidden);
  return { main, token, words, mappedParagraph: mapped?.id ?? null };
}

async function click(page, selector) {
  const target = page.locator(selector).first();
  await target.waitFor({ state: "visible", timeout: T });
  await target.click();
}

const waitAssign = (page) => page.locator('[data-testid^="assign-para-"]').first().waitFor({ timeout: T });

// Scenes: path (ids) => url, prep(page, ids) opens the part to look at
const SCENES = [
  { name: "home", path: () => "/" },
  { name: "new-bundle", path: () => "/", prep: async (page) => click(page, id("bundles-new")) },
  { name: "account", path: () => "/account" },
  { name: "manual", path: () => "/manual" },
  { name: "user-menu", path: () => "/", prep: async (page) => click(page, id("top-bar-user")) },
  { name: "documents", path: (s) => `/bundles/${s.main}` },
  { name: "documents-token-title", path: (s) => `/bundles/${s.token}` },
  { name: "documents-words-title", path: (s) => `/bundles/${s.words}` },
  { name: "bundle-title-panel", path: (s) => `/bundles/${s.token}`, prep: async (page) => click(page, id("top-bar-bundle-title")) },
  { name: "members", path: (s) => `/bundles/${s.main}`, prep: async (page) => click(page, id("bundle-members")) },
  { name: "edit-bundle", path: (s) => `/bundles/${s.token}`, prep: async (page) => click(page, id("bundle-edit")) },
  { name: "assign", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: waitAssign },
  { name: "assign-preview", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: async (page) => { await waitAssign(page); await click(page, id("assign-tab-preview")); await page.waitForTimeout(2500); } },
  { name: "assign-batch", path: (s) => `/bundles/${s.main}/assign`, prep: async (page) => { await waitAssign(page); await click(page, id("assign-tab-batch")); await page.waitForTimeout(800); } },
  { name: "assign-new", path: (s) => `/bundles/${s.main}/assign`, prep: async (page) => { await waitAssign(page); await click(page, id("assign-tab-new")); await page.waitForTimeout(1200); } },
  { name: "assign-sheet", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: async (page) => { await waitAssign(page); await page.keyboard.press("Space"); await page.waitForTimeout(1200); } },
  { name: "assign-match", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: async (page) => { await waitAssign(page); await page.keyboard.press("m"); await page.waitForTimeout(1200); } },
  { name: "export", path: (s) => `/bundles/${s.main}/export`, prep: async (page) => { await click(page, id("export-remaining-toggle")); await page.waitForTimeout(600); } },
  { name: "icon-names", path: (s) => `/bundles/${s.main}/export`, prep: async (page) => click(page, id("export-icon-names")) },
  { name: "documents-original", path: (s) => `/bundles/${s.main}`, prep: async (page) => { const row = page.locator('[data-testid^="documents-row-"][data-testid$="-original"]').first(); await row.click({ force: true }); await page.waitForTimeout(3000); } },
  { name: "documents-reread", path: (s) => `/bundles/${s.main}`, prep: async (page) => { await page.locator('[data-testid^="documents-row-"][data-testid$="-more"]').first().click({ force: true }); await page.locator('[data-testid^="documents-row-"][data-testid$="-reread"]').first().click(); await page.waitForTimeout(1000); } },
  { name: "assign-para-menu", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: async (page, s) => { await waitAssign(page); const row = page.locator(id(`assign-para-${s.mappedParagraph}`)); await row.hover(); await page.locator(id(`assign-para-${s.mappedParagraph}-menu`)).click({ force: true }); await page.waitForTimeout(800); } },
  { name: "assign-rail", path: (s) => `/bundles/${s.main}/assign`, prep: async (page) => { await waitAssign(page); await page.keyboard.press("]"); await page.waitForTimeout(800); } },
  { name: "assign-find", path: (s) => `/bundles/${s.main}/assign`, prep: async (page) => { await waitAssign(page); await page.locator(id("assign-tree-search")).fill("a"); await page.waitForTimeout(1500); } },
  { name: "practice", path: () => "/practice", prep: async (page) => page.waitForTimeout(2500) },
  { name: "not-found", path: () => "/no-such-page" },
  { name: "login", path: () => "/login" },
  { name: "assign-compare", path: (s) => `/bundles/${s.main}/assign${s.mappedParagraph ? `?paragraph=${s.mappedParagraph}` : ""}`, prep: async (page) => { await waitAssign(page); await page.locator('[data-testid$="-summary-edit"]').first().click({ timeout: T, force: true }); await page.waitForTimeout(1200); } },
  { name: "notices-window", path: () => "/", prep: async (page) => { await click(page, id("notice-button")); await page.waitForTimeout(800); } },
  ...["roles", "grants"].map((sub) => ({ name: `admin-access-${sub}`, user: "dev.admin", path: () => `/admin?tab=access&sub=${sub}` })),
  { name: "admin-role-form", user: "dev.admin", path: () => "/admin?tab=access&sub=roles", prep: async (page) => click(page, id("role-create")) },
  { name: "admin-role-edit", user: "dev.admin", path: () => "/admin?tab=access&sub=roles", prep: async (page) => { await page.locator('[data-testid^="role-row-"]').last().click(); await page.waitForTimeout(800); } },
  { name: "admin-grant-form", user: "dev.admin", path: () => "/admin?tab=access&sub=grants", prep: async (page) => click(page, id("grant-create")) },
  { name: "admin-grant-ai", user: "dev.admin", path: () => "/admin?tab=access&sub=grants", prep: async (page) => click(page, id("grant-ai-open")) },
  { name: "admin-grant-detail", user: "dev.admin", path: () => "/admin?tab=access&sub=grants", prep: async (page) => { await page.locator('[data-testid^="grants-subject-"]').first().click(); await page.waitForTimeout(1000); } },
  ...["directory", "batch", "usage", "ai", "notices", "picklists", "axis", "templates", "icons"].map((tab) => ({ name: `admin-${tab}`, user: "dev.admin", path: () => `/admin?tab=${tab}` })),
  ...["usage-tables-tab-bundles", "usage-logs-tab-problems", "usage-logs-tab-writes"].map((tab) => ({ name: `admin-${tab.replace(/^usage-(tables|logs)-tab-/, "usage-")}`, user: "dev.admin", path: () => "/admin?tab=usage", prep: async (page) => { await click(page, id(tab)); await page.waitForTimeout(1200); } })),
  { name: "admin-usage-person", user: "dev.admin", path: () => "/admin?tab=usage", prep: async (page) => { await page.locator('[data-testid^="usage-person-chip-"]').first().click(); await page.waitForTimeout(1000); } },
  { name: "admin-usage-export", user: "dev.admin", path: () => "/admin?tab=usage", prep: async (page) => click(page, id("usage-export-open")) },
  { name: "admin-usage-recording", user: "dev.admin", path: () => "/admin?tab=usage", prep: async (page) => click(page, id("usage-recording-open")) },
  { name: "admin-notice-edit", user: "dev.admin", path: () => "/admin?tab=notices", prep: async (page) => { await page.locator('[data-testid^="notice-row-"]').first().click(); await page.waitForTimeout(800); } },
  { name: "admin-notice-edit-long", user: "dev.admin", path: () => "/admin?tab=notices", prep: async (page) => { await page.locator('tr', { hasText: "EXT important notice with the longest" }).first().locator('[data-testid$="-edit"]').click({ force: true }); await page.waitForTimeout(1000); } },
  { name: "notices-window-long", path: () => "/", prep: async (page) => { await click(page, id("notice-button")); await page.locator('[data-testid^="notice-item-"]', { hasText: "EXT important notice with the longest" }).first().click(); await page.waitForTimeout(800); } },
  { name: "home-list", path: () => "/", prep: async (page) => { await page.locator('[data-testid="bundles-view"] button').first().click(); await page.waitForTimeout(800); } },
  { name: "admin-updates", user: "dev.admin", path: () => "/admin?tab=updates" },
  { name: "admin-updates-builds", user: "dev.admin", path: () => "/admin?tab=updates", prep: async (page) => { await page.locator('[data-testid^="updates-builds-"] summary').first().click(); await page.waitForTimeout(1000); } },
  { name: "admin-updates-overview", user: "dev.admin", path: () => "/admin?tab=updates", prep: async (page) => { await click(page, id("updates-view-overview")); await page.waitForTimeout(1000); } },
  { name: "admin-updates-full", user: "dev.admin", path: () => "/admin?tab=updates", prep: async (page) => { await click(page, id("updates-fullscreen")); await page.waitForTimeout(1000); } },
  { name: "admin-notice-new", user: "dev.admin", path: () => "/admin?tab=notices", prep: async (page) => click(page, id("notice-new")) },
  { name: "admin-picklists-form", user: "dev.admin", path: () => "/admin?tab=picklists", prep: async (page) => click(page, id("picklists-add")) },
];

// Everything measured inside the page - returns findings with a short label of the element
function measureInPage() {
  const W = window.innerWidth;
  const label = (el) => {
    const testId = el.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
    const text = (el.innerText ?? el.value ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${el.tagName.toLowerCase()}${testId ? `@${testId}` : ""}${text ? ` "${text}"` : ""}`;
  };
  const isShown = (el) => {
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") return false;
    for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) if (Number(getComputedStyle(cur).opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    // screen-reader-only text (1px box) is not on screen
    return r.width > 2 && r.height > 2;
  };
  // the element is what the user sees at its own centre (not under a scrim, not scrolled away inside a box)
  const isOnTop = (el) => {
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 0), W - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
    if (r.bottom < 0 || r.top > window.innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };
  // the part of the element its clipping ancestors leave on screen
  const clipRect = (el) => {
    const r = el.getBoundingClientRect();
    let { left, top, right, bottom } = r;
    for (let cur = el.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
      const style = getComputedStyle(cur);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const c = cur.getBoundingClientRect();
        if (style.overflowX !== "visible") { left = Math.max(left, c.left); right = Math.min(right, c.right); }
        if (style.overflowY !== "visible") { top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
      }
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const scrollsX = (el) => {
    for (let cur = el.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
      const ox = getComputedStyle(cur).overflowX;
      if ((ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") && cur.scrollWidth > cur.clientWidth + 1) return true;
    }
    return false;
  };
  const findings = [];
  const add = (kind, el, extra = "") => findings.push({ kind, what: label(el) + (extra ? ` ${extra}` : "") });

  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) findings.push({ kind: "page-scrolls-x", what: `${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}` });

  const controls = [...document.querySelectorAll("button, a[href], input, textarea, [role=button], [role=tab], [role=combobox]")].filter(isShown);
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if ((r.right > W + 1 || r.left < -1) && !scrollsX(el)) add("control-off-window", el, `[${Math.round(r.left)}..${Math.round(r.right)}]`);
  }

  // elements that own text directly
  const texty = [...document.querySelectorAll("body *")].filter((el) => !["SCRIPT", "STYLE", "SVG", "PATH"].includes(el.tagName.toUpperCase()) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && isShown(el));
  for (const el of texty) {
    const style = getComputedStyle(el);
    const spill = el.scrollWidth - el.clientWidth;
    if (spill > 2 && el.clientWidth > 0 && style.display !== "inline") {
      if (style.overflowX === "visible") add("text-spills", el, `+${spill}px`);
      else if (style.textOverflow !== "ellipsis" && !["auto", "scroll"].includes(style.overflowX)) add("text-cut-silently", el, `+${spill}px`);
    }
    const r = el.getBoundingClientRect();
    const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
    if (r.width > 0 && r.width < 28 && r.height > lh * 3.5 && el.innerText.trim().length > 3) add("narrow-column", el, `${Math.round(r.width)}x${Math.round(r.height)}`);
  }

  // text or controls past the right edge of a box around them - a row that neither shrinks nor wraps (each element fits its own box,
  // so text-spills does not see it). Stops at the first scrolling ancestor; an ancestor that clips counts as cut
  for (const el of new Set([...texty, ...controls])) {
    const style = getComputedStyle(el);
    if (style.position === "absolute" || style.position === "fixed") continue;
    const right = el.getBoundingClientRect().right + Math.min(parseFloat(style.marginRight) || 0, 0); // a negative margin is a wider press area, not an escape
    for (let cur = el.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
      const box = getComputedStyle(cur);
      if (["auto", "scroll"].includes(box.overflowX) || box.position === "absolute" || box.position === "fixed") break;
      if (box.display === "inline" || box.display === "contents") continue;
      const over = right - cur.getBoundingClientRect().right;
      if (over > 2) {
        if (box.overflowX === "visible" || box.textOverflow !== "ellipsis") add(box.overflowX === "visible" ? "escapes-box" : "cut-by-box", el, `+${Math.round(over)}px past ${cur.tagName.toLowerCase()}.${String(cur.className).split(" ")[0]}`);
        break;
      }
      if (box.overflowX !== "visible") break;
    }
  }

  // text over text/controls - only pairs both visible at their own centre, neither containing the other
  const atoms = [...new Set([...texty, ...controls])].filter(isOnTop).slice(0, 1500);
  const boxes = atoms.map((el) => ({ el, r: clipRect(el) })).filter((b) => b.r.width > 3 && b.r.height > 3).sort((a, b) => a.r.left - b.r.left);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length && boxes[j].r.left < boxes[i].r.right; j += 1) {
      const [a, b] = [boxes[i], boxes[j]];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const dx = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const dy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (dx > 3 && dy > 3) findings.push({ kind: "overlap", what: `${label(a.el)}  ×  ${label(b.el)} (${Math.round(dx)}x${Math.round(dy)})` });
    }
  }

  for (const row of document.querySelectorAll("tr, [role=row]")) {
    const h = row.getBoundingClientRect().height;
    if (h > 360 && isShown(row)) add("tall-row", row, `${Math.round(h)}px`);
  }
  // one line per (kind, what) - long lists repeat the same element
  const seen = new Set();
  return findings.filter((f) => (seen.has(`${f.kind}|${f.what}`) ? false : seen.add(`${f.kind}|${f.what}`)));
}

async function main() {
  const ids = await loadIds();
  console.log("ids", JSON.stringify(ids));
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const report = [];
  let flagged = 0;
  for (const scene of SCENES.filter((s, index) => (!only || only.has(s.name)) && index % shardCount === shardIndex)) {
    for (const width of widths) {
      for (const lang of langs) {
        for (const theme of themes) {
          const user = scene.user ?? "qa.member";
          const ctx = await browser.newContext({ viewport: { width, height: HEIGHTS[width] ?? 900 }, deviceScaleFactor: 1 });
          await ctx.addInitScript((init) => {
            if (location.protocol === "about:") return;
            localStorage.setItem("sopa.devUser", init.user);
            localStorage.setItem("sopa.lang", init.lang);
            localStorage.setItem("sopa.theme", init.theme);
            localStorage.setItem("sopa.practice.seen", "1");
            if (init.rightWidth !== null) localStorage.setItem("sopa.assign.rightWidth", init.rightWidth);
          }, { user, lang, theme, rightWidth });
          const page = await ctx.newPage();
          const tag = `${scene.name}-${width}-${lang}-${theme}`;
          let entry;
          try {
            await page.goto(`${BASE}${scene.path(ids)}`, { timeout: T });
            await page.waitForLoadState("networkidle", { timeout: T }).catch(() => {});
            await page.waitForTimeout(SETTLE_MS);
            if (scene.prep) await scene.prep(page, ids);
            await page.waitForTimeout(400);
            await page.mouse.move(width - 2, (HEIGHTS[width] ?? 900) - 2);
            const findings = await page.evaluate(measureInPage);
            entry = { tag, findings };
          } catch (err) {
            entry = { tag, findings: [{ kind: "error", what: String(err).split("\n")[0] }] };
          }
          await page.screenshot({ path: resolve(OUT, `${tag}.png`) }).catch(() => {});
          report.push(entry);
          if (entry.findings.length) flagged += 1;
          console.log(`${entry.findings.length ? "FLAG" : "ok  "}  ${tag}${entry.findings.length ? ` (${entry.findings.length})` : ""}`);
          for (const f of entry.findings.slice(0, 12)) console.log(`      ${f.kind}: ${f.what}`);
          if (entry.findings.length > 12) console.log(`      … ${entry.findings.length - 12} more`);
          await ctx.close();
        }
      }
    }
  }
  await browser.close();
  writeFileSync(resolve(OUT, `report-${shardIndex}.json`), JSON.stringify(report, null, 2));
  console.log(`\n${flagged} of ${report.length} runs flagged`);
  process.exit(flagged ? 1 : 0);
}

main().catch((err) => {
  console.error(String(err));
  process.exit(1);
});
