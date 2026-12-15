// 차례대로 짝지어 보내기 창(설계 docs/superpowers/specs/2026-12-15-pair-send-design.md 4.3, 사용자 결정 P1~P11) - As-is · To-be를 둘 이상씩 고르고 보내면 뜬다.
// 기본은 Tree 차례로 1:1(Enter 두 번이면 보낸다), 다른 하나는 모두에게(지금의 N×M). 짝 표는 lib/pair-send-model.ts의 순수 함수로 바꾸고, 움직임은 useFlip(밀기는 미끄러지고 스왑은 엇갈린다).
// 글쇠: Enter 보내기 · Esc 닫기 · ↑/↓ 행 · Space 체크 · [ / ] As-is · To-be 밀기(Shift는 당기기) · S 스왑. 줄이 수천이어도 단추 · 툴팁은 맡겨 두는 툴팁 하나와 커서 · 호버 행에만 그린다.
"use client";

import { ArrowDown, ArrowRight, ArrowUpDown, CornerDownRight, Send, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type UIEvent } from "react";

import { Modal } from "@/components/modal";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { useFlip } from "@/components/ui/motion";
import { Select } from "@/components/ui/select";
import { formatCount } from "@/lib/admin-format";
import type { SourceRef, TargetInput } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import {
  buildPairRows, canJoin, checkEvery, checkPairItems, listPairItems, PAIR_LIMITS, planPairs, pullUp, pushRows, readPairMode, setJoined, startSentChoice, swapTobe,
  type PairBlock, type PairRow, type PairSendResult, type PairSide, type SentChoice,
} from "@/lib/pair-send-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";

/** 창의 칸 하나 - 글은 부르는 쪽이 서버 값에서 만든다(now는 이미 보낸 곳, 보내지 않았으면 null) */
export interface PairSendEntry {
  key: string;
  label: string;
  title: string;
  now: string | null;
}

interface PairSendDialogProps {
  asis: readonly PairSendEntry[];
  tobe: readonly PairSendEntry[];
  sources: readonly SourceRef[];
  targets: readonly TargetInput[];
  /** 창을 연 단추 - Send/Enter면 set, Also to…/Ctrl+Enter면 add(이미 보냄의 기본, P5) */
  buttonMode: "set" | "add";
  /** 고른 줄에 표 · 그림이 있다 - 짝은 끄고 모두에게만(게이트는 그대로 묻는다, 사용자 결정 A) */
  isObjectPicked: boolean;
  onSend: (result: PairSendResult) => void;
  onClose: () => void;
}

type Way = "pairs" | "every";

/** 움직임을 붙일 행 수 - 밀기가 아래 행을 모두 옮겨도 보이는 몫만 잰다(1,000행 넘는 표에서 전부 재지 않게) */
const FLIP_SPAN = 40;
/** 짝 표를 한 번에 그리는 행 수 - 굴려 끝에 닿거나 커서가 가까이 가면 이만큼 더 그린다. 1,300행을 다 그리면 밀기 한 번이 150ms를 넘는다(최악 묶음 실측) */
const ROW_STEP = 150;
/** 모두에게 보기에서 그리는 As-is 행 · 행마다 칩 수 */
const EVERY_ROWS = 200;
const EVERY_CHIPS = 4;

/** 위로 묶인 사슬의 머리 행 - 묶기 메뉴의 "⟨위⟩"와 묶인 행의 "with ⟨위⟩"가 읽는다 */
function findGroupHead(rows: readonly PairRow[], at: number): PairRow | undefined {
  let head = at - 1;
  while (head > 0 && rows[head]?.isJoined) head -= 1;
  return rows[head];
}

/** 짝 수(1:2 꼬리표) - 머리 행에서 아래로 묶인 행을 센다 */
function readGroupShape(rows: readonly PairRow[], at: number): string | null {
  if (rows[at]?.isJoined || rows[at + 1]?.isJoined !== true) return null;
  let nAsis = 0;
  let nTobe = 0;
  for (let row = at; row < rows.length && (row === at || rows[row].isJoined); row += 1) {
    if (rows[row].asis !== null) nAsis += 1;
    if (rows[row].tobe !== null) nTobe += 1;
  }
  return `${nAsis}:${nTobe}`;
}

export function PairSendDialog({ asis, tobe, sources, targets, buttonMode, isObjectPicked, onSend, onClose }: PairSendDialogProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const tableRef = useRef<HTMLDivElement>(null);
  const flip = useFlip(tableRef);
  // 열리면 표가 글쇠를 받는다 - Enter 두 번이면 보낸다(P1). 모달은 이미 안에 포커스가 있으면 옮기지 않는다
  const attachTable = useCallback((element: HTMLDivElement | null) => {
    tableRef.current = element;
    element?.focus({ preventScroll: true });
  }, []);
  const [way, setWay] = useState<Way>(isObjectPicked ? "every" : "pairs");
  const [rows, setRows] = useState<PairRow[]>(() => buildPairRows(asis.length, tobe.length));
  const [cursor, setCursor] = useState(0);
  const [checked, setChecked] = useState<ReadonlySet<number>>(() => new Set());
  const [hovered, setHovered] = useState<number | null>(null);
  const [rowLimit, setRowLimit] = useState(ROW_STEP);
  const nSent = useMemo(() => asis.reduce((sum, entry) => sum + (entry.now === null ? 0 : 1), 0), [asis]);
  const [choice, setChoice] = useState<SentChoice>(() => startSentChoice(buttonMode));
  const sentChoice = nSent > 0 ? choice : null;
  const mode = readPairMode(sentChoice, buttonMode);
  const skipped = useMemo(() => new Set(sentChoice === "skip" ? asis.flatMap((entry, at) => (entry.now === null ? [] : [at])) : []), [asis, sentChoice]);

  const plan = useMemo(() => planPairs(rows), [rows]);
  const items = useMemo(() => listPairItems(plan, sources, targets, skipped), [plan, sources, targets, skipped]);
  const everySources = useMemo(() => sources.filter((_, at) => !skipped.has(at)), [sources, skipped]);
  const block: PairBlock | null = way === "pairs" ? checkPairItems(items) : checkEvery(everySources.length, targets.length);
  const nEveryRows = everySources.length * targets.length;

  function send() {
    if (block !== null) return;
    onSend(way === "pairs" ? { way, mode, items } : { way, mode, sources: everySources });
  }

  /** 표를 바꾼다 - 바뀔 칸을 먼저 재 둔다(움직임 줄이기면 useFlip이 아무것도 하지 않는다) */
  function changeRows(next: PairRow[], flipKeys: readonly string[]) {
    flip.capture(flipKeys);
    setRows(next);
  }

  function listFlipKeys(side: PairSide, from: number): string[] {
    const keys: string[] = [];
    for (let at = Math.max(0, from - 1); at < Math.min(rows.length, from + FLIP_SPAN); at += 1) {
      const cell = rows[at]?.[side];
      if (cell !== null && cell !== undefined) keys.push(`${side}-${cell}`);
    }
    return keys;
  }

  /** 밀기 · 당기기 - 체크한 행이 있으면 그 행 전부, 없으면 커서 행 */
  function moveSide(side: PairSide, isPull: boolean, only?: number) {
    const targetsAt = only !== undefined ? [only] : checked.size > 0 ? [...checked].sort((a, b) => a - b) : [cursor];
    let next: PairRow[] = rows;
    if (isPull) {
      // 위에서부터 당기면 아래 행이 한 칸씩 올라온다 - 앞서 당긴 만큼 번호를 줄인다
      targetsAt.forEach((at, order) => {
        next = pullUp(next, at - order, side);
      });
    } else next = pushRows(rows, targetsAt, side);
    if (next.length === rows.length && next.every((row, at) => row === rows[at])) return;
    changeRows(next, listFlipKeys(side, targetsAt[0]));
    if (only === undefined && checked.size > 0) setChecked(new Set());
  }

  /** 스왑 - 체크한 행이 둘이면 그 둘, 아니면 그 행과 아래 행의 To-be */
  function swap(only?: number) {
    const pair = only === undefined && checked.size === 2 ? [...checked].sort((a, b) => a - b) : [only ?? cursor, (only ?? cursor) + 1];
    const [a, b] = pair;
    if (rows[b] === undefined) return;
    const keys = [rows[a].tobe, rows[b].tobe].flatMap((cell) => (cell === null ? [] : [`tobe-${cell}`]));
    changeRows(swapTobe(rows, a, b), keys);
    if (only === undefined && checked.size > 0) setChecked(new Set());
  }

  function toggleCheck(at: number) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(at)) next.delete(at);
      else next.add(at);
      return next;
    });
  }

  function moveCursor(next: number) {
    const at = Math.max(0, Math.min(rows.length - 1, next));
    setCursor(at);
    if (at >= rowLimit - 5) setRowLimit(at + ROW_STEP);
    tableRef.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }

  /** 끝에 가까이 굴리면 다음 몫을 그린다 */
  function handleTableScroll(event: UIEvent<HTMLDivElement>) {
    const box = event.currentTarget;
    if (rowLimit < rows.length && box.scrollTop + box.clientHeight > box.scrollHeight - 400) setRowLimit((prev) => prev + ROW_STEP);
  }

  function handleTableKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (way !== "pairs" || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (key === "ArrowDown" || key === "ArrowUp") moveCursor(cursor + (key === "ArrowDown" ? 1 : -1));
    else if (key === " ") toggleCheck(cursor);
    else if (event.code === "BracketLeft") moveSide("asis", event.shiftKey);
    else if (event.code === "BracketRight") moveSide("tobe", event.shiftKey);
    else if (key === "s" || key === "S") swap();
    else return;
    event.preventDefault();
  }

  /** 창 어디서든 Enter = 보내기 - 단추 · 메뉴 위의 Enter는 그 단추의 것 */
  function handleKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, [role=menu], [role=listbox], input, textarea") !== null) return;
    event.preventDefault();
    send();
  }

  const handleCellButton = (event: ReactMouseEvent, action: () => void) => {
    event.stopPropagation();
    action();
    tableRef.current?.focus({ preventScroll: true });
  };

  const fmt = formatCount;
  const warnings = way === "pairs" ? listPairWarnings() : listEveryWarnings();

  function listPairWarnings(): string[] {
    const lines: string[] = [];
    const splits = plan.groups.filter((group) => group.tobe.length > 1 && group.asis.some((at) => !skipped.has(at)));
    if (splits.length === 1) lines.push(t("assign.pair.warn.split1", { label: asis[splits[0].asis[0]].label || asis[splits[0].asis[0]].title, n: splits[0].tobe.length }));
    else if (splits.length > 1) lines.push(t("assign.pair.warn.splitN", { n: fmt(splits.length) }));
    const leftAsis = plan.leftAsis.filter((at) => !skipped.has(at));
    if (leftAsis.length === 1) lines.push(t("assign.pair.warn.leftAsis1", { label: asis[leftAsis[0]].label || asis[leftAsis[0]].title }));
    else if (leftAsis.length > 1) lines.push(t("assign.pair.warn.leftAsisN", { n: fmt(leftAsis.length) }));
    if (plan.leftTobe.length === 1) lines.push(t("assign.pair.warn.leftTobe1", { label: tobe[plan.leftTobe[0]].label || tobe[plan.leftTobe[0]].title }));
    else if (plan.leftTobe.length > 1) lines.push(t("assign.pair.warn.leftTobeN", { n: fmt(plan.leftTobe.length) }));
    return lines;
  }

  function listEveryWarnings(): string[] {
    return targets.length > 1 && everySources.length > 0 ? [t("assign.pair.warn.every", { n: fmt(targets.length), rows: fmt(nEveryRows) })] : [];
  }

  const blockText =
    block === null
      ? null
      : block === "nothing"
        ? t("assign.pair.block.nothing")
        : block === "items_over"
          ? t("assign.pair.block.itemsOver", { limit: fmt(PAIR_LIMITS.items) })
          : block === "side_over"
            ? t(way === "pairs" ? "assign.pair.block.sideOver" : "assign.pair.block.everyOver", { limit: fmt(PAIR_LIMITS.side) })
            : t("assign.pair.block.rowsOver", { rows: fmt(items.reduce((sum, item) => sum + item.sources.length * item.targets.length, 0)), limit: fmt(PAIR_LIMITS.rows) });

  const nPairs = items.length;
  const sendLabel = way === "pairs" ? t("assign.pair.send.pairs", { n: fmt(nPairs) }) : t("assign.pair.send.every", { n: fmt(nEveryRows) });

  function renderNow(entry: PairSendEntry) {
    if (entry.now === null) return null;
    return (
      <span className="asg-ps-now" data-choice={sentChoice ?? undefined}>
        {t("assign.pair.now")} <ArrowRight size={11} strokeWidth={2} aria-hidden /> <s>{entry.now || t("assign.chip.deleted")}</s>
      </span>
    );
  }

  function renderCell(side: PairSide, at: number, row: PairRow, isActive: boolean) {
    const cell = row[side];
    const entries = side === "asis" ? asis : tobe;
    if (cell === null) {
      return (
        <div className="asg-ps-cell" data-side={side} data-empty="">
          <span className="asg-ps-gap">{t("assign.pair.noPartner")}</span>
        </div>
      );
    }
    const entry = entries[cell];
    const isOneSided = (row.asis === null) !== (row.tobe === null);
    const head = isOneSided ? findGroupHead(rows, at) : undefined;
    const headLabel = head === undefined ? "" : (side === "tobe" ? (head.asis === null ? "" : asis[head.asis].label || asis[head.asis].title) : head.tobe === null ? "" : tobe[head.tobe].label || tobe[head.tobe].title);
    return (
      <div className="asg-ps-cell" data-side={side} data-flip-key={`${side}-${cell}`} data-testid={`assign-pair-${side}-${cell}`}>
        {row.isJoined && (
          <span className="asg-ps-joined">
            <CornerDownRight size={12} strokeWidth={1.75} aria-hidden />
            {t("assign.pair.joined", { label: headLabel })}
          </span>
        )}
        <span className="asg-ps-text">
          {entry.label !== "" && <b>{entry.label}</b>}
          <span className="asg-ps-title" data-tip={entry.title} data-tip-clip="">
            {entry.title}
          </span>
        </span>
        {side === "asis" && renderNow(entry)}
        {isOneSided && (row.isJoined || canJoin(rows, at)) && (
          <Select
            size="sm"
            className="max-w-full"
            value={row.isJoined ? "join" : "none"}
            testId={`assign-pair-gap-${at}`}
            ariaLabel={t("assign.pair.gap.aria")}
            options={[
              { value: "none", label: t(side === "asis" ? "assign.pair.gap.none.asis" : "assign.pair.gap.none.tobe") },
              { value: "join", label: t("assign.pair.gap.join", { label: headLabel }), disabled: !canJoin(rows, at) },
            ]}
            onChange={(value) => setRows(setJoined(rows, at, value === "join"))}
          />
        )}
        {isActive && (
          <span className="asg-ps-acts">
            <button
              type="button"
              tabIndex={-1}
              className="asg-ps-btn"
              aria-label={t("assign.pair.push")}
              data-tip={t("assign.pair.push")}
              data-testid={`assign-pair-push-${side}-${at}`}
              onClick={(event) => handleCellButton(event, () => moveSide(side, event.shiftKey, at))}
            >
              <ArrowDown size={14} strokeWidth={1.75} aria-hidden />
            </button>
            {side === "tobe" && rows[at + 1] !== undefined && (
              <button
                type="button"
                tabIndex={-1}
                className="asg-ps-btn"
                aria-label={t("assign.pair.swap")}
                data-tip={t("assign.pair.swap")}
                data-testid={`assign-pair-swap-${at}`}
                onClick={(event) => handleCellButton(event, () => swap(at))}
              >
                <ArrowUpDown size={14} strokeWidth={1.75} aria-hidden />
              </button>
            )}
          </span>
        )}
      </div>
    );
  }

  const pairsTable = (
    <div
      ref={attachTable}
      className="asg-ps-table"
      tabIndex={0}
      aria-label={t("assign.pair.way.pairs")}
      data-testid="assign-pair-table"
      onKeyDown={handleTableKey}
      onScroll={handleTableScroll}
      onMouseLeave={() => setHovered(null)}
    >
      <div className="asg-ps-row asg-ps-headrow">
        <span />
        <span>{t("assign.pair.col.asis")}</span>
        <span />
        <span>{t("assign.pair.col.tobe")}</span>
      </div>
      {rows.slice(0, rowLimit).map((row, at) => {
        const isActive = at === cursor || at === hovered;
        const shape = readGroupShape(rows, at);
        const isSkipped = row.asis !== null && skipped.has(row.asis);
        return (
          <div
            key={at}
            className="asg-ps-row"
            data-row={at}
            data-cursor={at === cursor ? "" : undefined}
            data-checked={checked.has(at) ? "" : undefined}
            data-joined={row.isJoined ? "" : undefined}
            data-skipped={isSkipped ? "" : undefined}
            data-testid={`assign-pair-row-${at}`}
            onMouseEnter={() => setHovered(at)}
            onMouseDown={() => setCursor(at)}
          >
            <span
              role="checkbox"
              aria-checked={checked.has(at)}
              aria-label={t("assign.pair.check")}
              className="asg-ps-check"
              data-testid={`assign-pair-check-${at}`}
              onClick={() => toggleCheck(at)}
            />
            {renderCell("asis", at, row, isActive)}
            <span className="asg-ps-arrow" aria-hidden>
              {shape !== null ? <b className="asg-ps-shape">{shape}</b> : row.asis !== null && row.tobe !== null ? <ArrowRight size={13} strokeWidth={1.75} /> : null}
            </span>
            {renderCell("tobe", at, row, isActive)}
          </div>
        );
      })}
      {rows.length > rowLimit && <p className="asg-ps-more">{t("assign.pair.moreRows", { n: fmt(rows.length - rowLimit) })}</p>}
    </div>
  );

  const everyList = (
    <div className="asg-ps-table" data-testid="assign-pair-every">
      {everySources.slice(0, EVERY_ROWS).map((_, order) => {
        const at = sources.indexOf(everySources[order]);
        const entry = asis[at];
        return (
          <div key={entry.key} className="asg-ps-row asg-ps-every">
            <div className="asg-ps-cell" data-side="asis">
              <span className="asg-ps-text">
                {entry.label !== "" && <b>{entry.label}</b>}
                <span className="asg-ps-title" data-tip={entry.title} data-tip-clip="">
                  {entry.title}
                </span>
              </span>
              {renderNow(entry)}
            </div>
            <span className="asg-ps-arrow" aria-hidden>
              <ArrowRight size={13} strokeWidth={1.75} />
            </span>
            <div className="asg-ps-chips">
              {tobe.slice(0, EVERY_CHIPS).map((item) => (
                <span key={item.key} className="asg-ps-chip">
                  {item.label || item.title}
                </span>
              ))}
              {tobe.length > EVERY_CHIPS && <span className="asg-ps-chip" data-more="">{t("assign.pair.more", { n: fmt(tobe.length - EVERY_CHIPS) })}</span>}
            </div>
          </div>
        );
      })}
      {everySources.length > EVERY_ROWS && <p className="asg-ps-more">{t("assign.pair.moreRows", { n: fmt(everySources.length - EVERY_ROWS) })}</p>}
    </div>
  );

  const pairsSub = t("assign.pair.way.pairs.sub", { n: fmt(plan.groups.length) });
  return (
    <Modal
      testId="assign-pair"
      size="xl"
      title={t("assign.pair.title", { asis: fmt(asis.length), tobe: fmt(tobe.length) })}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-xs text-ink-3">{t("assign.pair.undoHint")}</span>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-pair-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
            <kbd>Esc</kbd>
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={block !== null} data-testid="assign-pair-send" onClick={send}>
            <Send size={16} strokeWidth={1.5} aria-hidden />
            {sendLabel}
            <kbd>{formatAssignKey("assign")}</kbd>
          </button>
        </>
      }
    >
      <div className="asg-ps" onKeyDown={handleKey} {...tip.handlers} data-way={way}>
        <div className="asg-ps-ways" role="radiogroup" aria-label={t("assign.pair.way.aria")}>
          <button
            type="button"
            role="radio"
            aria-checked={way === "pairs"}
            disabled={isObjectPicked}
            className="asg-ps-way"
            data-testid="assign-pair-way-pairs"
            onClick={() => setWay("pairs")}
          >
            <b>{t("assign.pair.way.pairs")}</b>
            <span>{isObjectPicked ? t("assign.pair.way.objectBlocked") : pairsSub}</span>
          </button>
          <button type="button" role="radio" aria-checked={way === "every"} className="asg-ps-way" data-testid="assign-pair-way-every" onClick={() => setWay("every")}>
            <b>{t("assign.pair.way.every")}</b>
            <span>{t("assign.pair.way.every.sub", { rows: fmt(asis.length * tobe.length), n: fmt(tobe.length) })}</span>
          </button>
        </div>
        {nSent > 0 && (
          <div className="asg-ps-sent" data-testid="assign-pair-sent">
            <span>{t("assign.pair.sent.count", { n: fmt(nSent) })}</span>
            <span className="asg-ps-seg" role="radiogroup" aria-label={t("assign.pair.sent.count", { n: fmt(nSent) })}>
              {(["replace", "skip", "add"] as const).map((value) => (
                <button key={value} type="button" role="radio" aria-checked={choice === value} data-testid={`assign-pair-sent-${value}`} onClick={() => setChoice(value)}>
                  {t(`assign.pair.sent.${value}`)}
                </button>
              ))}
            </span>
          </div>
        )}
        {way === "pairs" ? (
          pairsTable
        ) : (
          everyList
        )}
        {way === "pairs" && (
          <p className="asg-ps-legend">
            {checked.size > 0 && <b>{t("assign.pair.checked", { n: fmt(checked.size) })} · </b>}
            {t("assign.pair.legend")}
          </p>
        )}
        {(warnings.length > 0 || blockText !== null) && (
          <div className="asg-ps-warn" data-block={blockText !== null ? "" : undefined} data-testid="assign-pair-warn">
            {blockText !== null && <p>{blockText}</p>}
            {warnings.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {tip.node}
      </div>
    </Modal>
  );
}
