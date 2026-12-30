// 결과 표에서 마우스가 있는 자리의 표시(사용자 요청 2026-12-30) - 행은 파랑, 열은 회색, 같은 To-be 문서는 그 행과 다른 행을 다른 색으로(styles/sheet.css의 --sv-*).
// 500행을 호버마다 다시 그리지 않게 표의 표시만 바꾼다 - React는 이 속성들을 모른다.

const HELD = "held"; // 메뉴가 열려 있는 동안 - 마우스가 메뉴로 가도 짚은 자리가 남는다

function swap(table: HTMLTableElement, attribute: string, next: string | undefined, selector: string): void {
  for (const element of table.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
  if (next === undefined) return;
  for (const element of table.querySelectorAll(selector)) element.setAttribute(attribute, "");
}

/** 짚은 칸을 표에 표시한다 - null이면 걷는다 */
export function markPointer(table: HTMLTableElement, target: EventTarget | null): void {
  if (table.dataset[HELD] !== undefined) return;
  const cell = target instanceof Element ? target.closest<HTMLElement>("[data-c]") : null;
  const row = cell?.closest<HTMLElement>("tr[data-r]")?.dataset.r;
  const column = cell?.dataset.c;
  const doc = cell?.dataset.doc;
  if (table.dataset.atRow !== row) swap(table, "data-over", row, `tr[data-r="${row}"]`);
  if (table.dataset.atColumn !== column) swap(table, "data-over-col", column, `[data-c="${column}"]`);
  if (table.dataset.atDoc !== doc || (doc !== undefined && table.dataset.atRow !== row)) {
    for (const item of table.querySelectorAll("td[data-same]")) item.removeAttribute("data-same");
    if (doc !== undefined) {
      for (const item of table.querySelectorAll<HTMLElement>(`td[data-doc="${doc}"]`)) item.dataset.same = item.closest<HTMLElement>("tr")?.dataset.r === row ? "here" : "other";
    }
  }
  const at = { atRow: row, atColumn: column, atDoc: doc };
  for (const [key, value] of Object.entries(at)) {
    if (value === undefined) delete table.dataset[key];
    else table.dataset[key] = value;
  }
}

export function holdPointer(table: HTMLTableElement, isHeld: boolean): void {
  if (isHeld) table.dataset[HELD] = "";
  else delete table.dataset[HELD];
}

/** 그 행으로 굴리고 한 번 반짝인다 */
export function showRow(table: HTMLTableElement, index: number): void {
  const rows = [...table.querySelectorAll<HTMLElement>(`tr[data-r="${index}"]`)];
  rows[0]?.scrollIntoView({ block: "center", inline: "nearest" });
  for (const row of rows) {
    row.removeAttribute("data-flash");
    void row.offsetWidth; // 같은 행으로 다시 가도 처음부터 반짝인다
    row.setAttribute("data-flash", "");
    row.addEventListener("animationend", () => row.removeAttribute("data-flash"), { once: true });
  }
}
