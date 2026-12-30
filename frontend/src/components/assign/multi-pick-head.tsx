// Send 탭의 여럿 고름 띠(제품 명세 §2.3 "여럿:여럿 짝 보내기", 시안 톤 B - 사용자 결정 2026-12-15): 한쪽이라도 둘 이상 고르면 머리 대신
// 진한 chrome 띠 - 큰 수(As-is → To-be), 쪽마다 문서별로 고른 목록(이미 보낸 As-is에 sent), 끝 줄에 Enter · Ctrl+Enter가 무엇을 하는지. 내용은 lib/multi-pick-model.ts가 짓는다.
"use client";

import type { ReactNode } from "react";

import { JustificationToggle } from "@/components/assign/justification-box";
import type { TFunc } from "@/lib/api-errors";
import { formatAssignKey } from "@/lib/assign-keys";
import type { MultiPick, MultiPickItem, MultiPickSide, SendBlock } from "@/lib/multi-pick-model";
import { formatCount } from "@/lib/admin-format";

const ENTER_MARK = "\x01"; // 문구 속 {enter} 자리 - 글쇠 상자로 바꾼다
const ADD_MARK = "\x02"; // 문구 속 {add} 자리
const NAME_CHARS = 28; // 끝 줄에 넣는 문단 이름의 글자 상한 - 긴 제목이 끝 줄을 여러 줄로 밀지 않게

/** 문구 속 글쇠 자리를 글쇠 상자로 */
function renderWithKeys(text: string): ReactNode[] {
  return text.split(/([\x01\x02])/).map((part, at) => {
    if (part === ENTER_MARK) return <kbd key={at}>{formatAssignKey("assign")}</kbd>;
    if (part === ADD_MARK) return <kbd key={at}>{formatAssignKey("also")}</kbd>;
    return part;
  });
}

/** 끝 줄의 이름 - 번호가 있으면 번호, 없으면 제목 앞부분 */
function formatItemName(item: MultiPickItem | undefined): string {
  if (item === undefined) return "";
  if (item.label !== "") return item.label;
  return item.title.length > NAME_CHARS ? `${item.title.slice(0, NAME_CHARS)}…` : item.title;
}

function readFirstItem(side: MultiPickSide): MultiPickItem | undefined {
  return side.groups[0]?.items[0];
}

/** 수에 붙는 말 - 문단(섹션)과 줄이 섞였으면 "문단 2 + 줄 3"처럼 둘을 센다 */
function readWord(side: MultiPickSide, isTobe: boolean, isWholeTable: boolean, t: TFunc): string {
  if (isWholeTable) return t("assign.multi.word.table");
  const nParagraphs = side.n - side.nLines;
  const word = (unit: "line" | "section" | "paragraph", n: number) => t(`assign.multi.word.${unit}${n === 1 ? "One" : "Many"}`);
  const unit = isTobe ? "section" : "paragraph";
  if (side.nLines === 0) return word(unit, side.n);
  if (nParagraphs === 0) return word("line", side.n);
  return t("assign.multi.word.mixed", { paragraphs: formatCount(nParagraphs), paragraphWord: word(unit, nParagraphs), lines: formatCount(side.nLines), lineWord: word("line", side.nLines) });
}

/** 보이는 수 - 표 전체는 하나 */
function countSide(pick: MultiPick, side: "asis" | "tobe"): number {
  return pick.wholeTable[side] ? 1 : pick[side].n;
}

function readNote(pick: MultiPick, t: TFunc): string {
  const keys = { enter: ENTER_MARK, add: ADD_MARK };
  const { wholeTable } = pick;
  const nameOf = (side: "asis" | "tobe") => (wholeTable[side] ? t("assign.multi.word.table") : formatItemName(readFirstItem(pick[side])));
  if ((wholeTable.asis || wholeTable.tobe) && countSide(pick, "asis") === 1 && countSide(pick, "tobe") === 1) return t("assign.multi.note.table", keys);
  if (pick.shape === "one_many") return t("assign.multi.note.oneMany", { ...keys, from: nameOf("asis"), n: formatCount(pick.tobe.n) });
  if (pick.shape === "many_one") return t("assign.multi.note.manyOne", { ...keys, n: formatCount(pick.asis.n), to: nameOf("tobe") });
  if (pick.shape === "many_many") return t("assign.multi.note.manyMany", { ...keys, a: formatCount(pick.asis.n), b: formatCount(pick.tobe.n), rows: formatCount(pick.asis.n * pick.tobe.n) });
  return t("assign.multi.note.manyNone", keys);
}

/** 상한을 넘은 고름의 한 줄 - 무엇이 몇 개까지인지, 무엇을 하면 되는지 */
export function formatSendBlock(block: SendBlock, t: TFunc): string {
  return t(`assign.multi.block.${block.kind === "asis_over" ? "asisOver" : "tobeOver"}`, { limit: formatCount(block.limit) });
}

function SideList({ side, count, isTobe, t }: { side: MultiPickSide; count: number; isTobe: boolean; t: TFunc }) {
  const sideKey = isTobe ? "tobe" : "asis";
  const isOneGroup = side.groups.length === 1;
  return (
    <div className="asg-mh-col" data-testid={`assign-multi-${sideKey}`}>
      <h4>
        <span>{isTobe ? "To-be" : "As-is"}</span>
        <b data-testid={`assign-multi-${sideKey}-count`}>{formatCount(count)}</b>
        {isOneGroup && <span className="asg-ellipsis asg-mh-doc">{side.groups[0].documentName}</span>}
      </h4>
      {side.n === 0 ? (
        <p className="asg-mh-none">{t("assign.multi.toNone")}</p>
      ) : (
        <div className="asg-mh-list">
          {side.groups.map((group) => (
            <div key={group.documentId} role="group" aria-label={group.documentName}>
              {!isOneGroup && <p className="asg-mh-group asg-ellipsis">{group.documentName}</p>}
              {group.items.map((item) => (
                <p key={`${item.kind}${item.id}`} className="asg-mh-item" data-kind={item.kind} data-testid={`assign-multi-${sideKey}-${item.kind === "line" ? "line-" : ""}${item.id}`} data-sent={item.isSent ? "" : undefined}>
                  {item.within !== "" && <small className="asg-mh-within">{item.within}</small>}
                  {item.label !== "" && <code>{item.label}</code>}
                  <span className="asg-ellipsis">{item.title}</span>
                  {item.isTableRow === true && <small className="asg-mh-row">{t("assign.multi.tableRow")}</small>}
                  {item.nRest !== null && <small className="asg-mh-rest">{item.nRest === 0 ? t("assign.multi.titleOnly") : t(item.nRest === 1 ? "assign.multi.restOne" : "assign.multi.restMany", { n: formatCount(item.nRest) })}</small>}
                  {item.isSent && <em>{t("assign.multi.sentTag")}</em>}
                </p>
              ))}
            </div>
          ))}
          {side.nMore > 0 && <p className="asg-mh-more">{t("assign.multi.more", { n: formatCount(side.nMore) })}</p>}
        </div>
      )}
    </div>
  );
}

export function MultiPickHead({ pick, isNoteShown, onToggleNote, t }: { pick: MultiPick; isNoteShown: boolean; onToggleNote: () => void; t: TFunc }) {
  return (
    <header className="asg-mh" data-testid="assign-multi-head" data-shape={pick.shape}>
      <div className="asg-mh-eye">
        <span>{t("assign.multi.eyebrow")}</span>
        <span className="flex-1" />
        <JustificationToggle shown={isNoteShown} onToggle={onToggleNote} />
      </div>
      <div className="asg-mh-big">
        <b data-testid="assign-multi-count">
          {formatCount(countSide(pick, "asis"))} → {formatCount(countSide(pick, "tobe"))}
        </b>
        <span>
          {readWord(pick.asis, false, pick.wholeTable.asis, t)} → {readWord(pick.tobe, true, pick.wholeTable.tobe, t)}
        </span>
        <span className="flex-1" />
        {pick.nSent > 0 && <small data-testid="assign-multi-sent">{t("assign.multi.sent", { n: pick.nSent })}</small>}
      </div>
      <div className="asg-mh-cols">
        <SideList side={pick.asis} count={countSide(pick, "asis")} isTobe={false} t={t} />
        <SideList side={pick.tobe} count={countSide(pick, "tobe")} isTobe t={t} />
      </div>
      {pick.block !== null && (
        <p className="asg-mh-block" role="status" data-testid="assign-multi-block" data-kind={pick.block.kind}>
          {formatSendBlock(pick.block, t)}
        </p>
      )}
      {pick.block === null && (
        <p className="asg-mh-note" data-testid="assign-multi-note">
          {renderWithKeys(readNote(pick, t))}
        </p>
      )}
      {pick.block === null && pick.nSent > 0 && pick.tobe.n > 0 && (
        <p className="asg-mh-note" data-testid="assign-multi-note-sent">
          {renderWithKeys(t("assign.multi.note.sent", { enter: ENTER_MARK, add: ADD_MARK }))}
        </p>
      )}
    </header>
  );
}
