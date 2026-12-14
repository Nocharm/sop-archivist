// 글자 대비 감사(Playwright + 시스템 Chrome) - 토큰 쌍이 아니라 화면의 실제 글자마다 실제 배경과 대비를 잰다(디자인 문서 15절).
// 기준 4.5:1, 큰 글자(24px 이상 또는 18.66px 이상 굵게) 3:1. 비활성·숨김 요소는 뺀다. 라이트와 다크를 모두 돈다.
// 전제: reset_db → seed_v2_demo 직후 backend 8777(DEV_ENFORCE_PERMISSIONS=true) + frontend 3777. 실행(frontend/ 에서): node scripts/pw-contrast-audit.mjs
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE_URL ?? "http://localhost:3777";
const T = 15000;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

// fadedWithin - 이 선택자에 맞는 흐린 조상(opacity < 1) 안의 글은 글과 그 바탕을 함께 조상 바깥 바탕 위에 섞어 잰다(장면의 options로 넘긴다).
// 다른 장면과 다른 조상은 지금 계산 그대로다
async function auditPage(page, { fadedWithin = null } = {}) {
  return page.evaluate((fadedWithin) => {
    // oklch·color-mix 같은 값을 sRGB로 - 1×1 캔버스에 칠해 읽는다
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const toRgba = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const getLuminance = ([r, g, b]) => {
      const f = (v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const blend = (top, bottom) => top.slice(0, 3).map((v, i) => v * top[3] + bottom[i] * (1 - top[3]));
    // 겹친 배경을 아래부터 쌓아 실제 배경을 만든다
    const findBackground = (el) => {
      const layers = [];
      for (let node = el; node; node = node.parentElement) {
        const bg = toRgba(getComputedStyle(node).backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 1) break;
      }
      let color = [255, 255, 255];
      for (const layer of layers.reverse()) color = blend(layer, color);
      return color;
    };
    const failures = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const el = node.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      if (el.closest("[disabled],[aria-disabled='true'],:disabled,.sk,option,select")) continue;
      if (Number(getComputedStyle(el.closest("*")).opacity) < 1 || el.closest("button:disabled")) continue;
      let fg = blend(toRgba(style.color), findBackground(el));
      let bg = findBackground(el);
      let faded = null;
      let alpha = 1;
      for (let node = el.parentElement; fadedWithin && node; node = node.parentElement) {
        const opacity = Number(getComputedStyle(node).opacity);
        if (opacity < 1 && node.matches(fadedWithin)) {
          alpha *= opacity;
          faded = node;
        }
      }
      if (faded) {
        const outer = findBackground(faded.parentElement);
        fg = blend([...fg, alpha], outer);
        bg = blend([...bg, alpha], outer);
      }
      const [hi, lo] = [getLuminance(fg), getLuminance(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 600);
      const need = large ? 3 : 4.5;
      if (ratio < need) failures.push(`${ratio.toFixed(2)} < ${need}  "${node.textContent.trim().slice(0, 40)}"  <${el.tagName.toLowerCase()} ${el.getAttribute("data-testid") ?? el.className.toString().slice(0, 40)}>`);
    }
    return failures;
  }, fadedWithin);
}

let total = 0;
for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1248, height: 720 } });
  await ctx.addInitScript((value) => {
    if (location.protocol === "about:") return;
    window.localStorage.setItem("sopa.devUser", "qa.member");
    window.localStorage.setItem("sopa.theme", value);
    window.localStorage.setItem("sopa.practice.seen", "1"); // Assign 첫 진입의 연습 권하기 창을 띄우지 않는다
  }, theme);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`);
  await page.locator('[data-testid^="bundles-row-"]').first().waitFor({ timeout: T });
  // 시드 묶음 하나(owner qa.member) - 묶음 안 화면의 머리 줄 · 단계 띠 · 빈 화면을 본다
  const id = Number((await page.locator('[data-testid^="bundles-row-"]').first().getAttribute("data-testid")).replace("bundles-row-", ""));
  async function openNewBundle(page) {
    await page.locator('[data-testid="bundles-new"]').click();
    await page.locator('[data-testid="new-bundle"]').waitFor({ timeout: T });
    await page.locator('[data-testid="new-bundle-lang-ko"]').check();
  }
  // 좁은 창(1280 아래)은 막대의 Members를 걷고 제목 판에서 연다(components/bundles/bundle-bar.tsx) - 이 감사는 1248이다
  async function openMembers(page) {
    await page.locator('[data-testid="top-bar-bundle-title"]').click();
    await page.locator('[data-testid="bundle-info-members"]').click();
    await page.locator('[data-testid="members"]').waitFor({ timeout: T });
  }
  // 문서 줄의 부수 자료(파일 이름 · 템플릿 점수 · 빈 + Plant/+ Instrument · 출처 아이콘)는 줄에 올릴 때만 보인다(2026-12-11 Q5) - 올린 줄 바탕에서 잰다
  async function hoverDocumentRow(page) {
    await page.locator('[data-testid="documents-list-tobe"] li.doc-row[data-ready]').first().hover();
    await page.waitForTimeout(300);
  }
  async function markManualPieces(page) {
    const firstId = (await page.locator('[data-testid^="manual-toc-"]').first().getAttribute("data-testid")).replace("manual-toc-", "");
    await page.evaluate((id) => window.localStorage.setItem("sopa.manual.read", JSON.stringify({ [id]: "stale" })), firstId);
    await page.reload();
    await page.locator('[data-testid^="manual-unit-"]').first().waitFor({ timeout: T });
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await page.locator('.manual-unit[data-state="read"]').waitFor({ timeout: T });
  }
  // v2 화면이 열리는 대로 그 모듈이 장면을 더한다
  const screens = [
    ["bundles", "/", '[data-testid^="bundles-row-"]'],
    ["new-bundle", "/", '[data-testid="bundles-new"]', openNewBundle],
    ["bundle-documents", `/bundles/${id}`, '[data-testid="documents-board"], [data-testid="documents-empty"]'],
    ["bundle-documents-hover", `/bundles/${id}`, '[data-testid="documents-list-tobe"] li.doc-row[data-ready]', hoverDocumentRow],
    ["bundle-members", `/bundles/${id}`, '[data-testid="top-bar-bundle-title"]', openMembers],
    ["bundle-assign", `/bundles/${id}/assign`, '[data-testid="assign-board"], [data-testid="assign-empty"]'],
    ["bundle-export", `/bundles/${id}/export`, '[data-testid="export-board"], [data-testid="export-empty"]'],
    ["manual", "/manual", '[data-testid^="manual-unit-"]'],
    // 읽음 표시의 세 모양을 함께 본다 - 첫 조각은 글이 바뀐 것(Updated), 둘째는 방금 읽은 것(Read), 나머지는 Unread
    ["manual-marked", "/manual", '[data-testid^="manual-unit-"]', markManualPieces],
  ];
  // 감사가 실제로 잡는지 먼저 본다 - 일부러 흐린 글자 하나를 넣는다
  await page.evaluate(() => {
    const probe = document.createElement("p");
    probe.textContent = "contrast probe";
    probe.style.cssText = "position:fixed;top:0;left:0;color:#bbb;background:#fff;font-size:13px";
    document.body.append(probe);
  });
  const probe = await auditPage(page);
  if (!probe.some((line) => line.includes("contrast probe"))) {
    console.log("FAIL audit did not flag the low-contrast probe");
    total += 1;
  }
  for (const [name, path, ready, prep, options] of screens) {
    // before - 이동 전에 응답을 가로채는 장면(처음 받는 응답을 바꿔야 한다). 정리 함수를 돌려주면 감사 뒤에 부른다
    const undo = options?.before ? await options.before(page) : null;
    await page.goto(`${BASE}${path}`);
    await page.locator(ready).first().waitFor({ timeout: T });
    if (prep) {
      await prep(page);
      await page.waitForLoadState("networkidle");
    }
    await page.waitForTimeout(300);
    const failures = await auditPage(page, options);
    if (undo) await undo();
    total += failures.length;
    console.log(`${failures.length === 0 ? "PASS" : "FAIL"} ${theme} ${name}${failures.length ? `\n    ${failures.slice(0, 8).join("\n    ")}` : ""}`);
  }
  await ctx.close();
}
await browser.close();
console.log(total === 0 ? "\nALL PASS" : `\n${total} low-contrast text element(s)`);
process.exit(total === 0 ? 0 : 1);
