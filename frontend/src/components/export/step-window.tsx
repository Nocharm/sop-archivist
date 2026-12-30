// Step 창(사용자 결정 2026-12-29 · 2026-12-30) - 결과 표의 To-be Step No.를 어디까지 쓸지 고른다. 선택지는 표에 놓일 필 그대로이고, 올리면 표의 필이 그 글로 미리 바뀐다.
// 필 하나면 그 번호의 단계, 여럿이 한 필을 나눠 쓰면 전부와 문서마다, 여럿을 골랐으면 규칙 넷 - 규칙마다 바뀌는 몫은 파란 칸, 그대로인 몫은 회색 빗금 칸이고 바뀔 것이 없으면 누르지 못한다.
"use client";

import { ArrowRight, Check, GripVertical, X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { STEP_RULES, type StepCounts, type StepPlace, type StepRule, type TargetStep } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { buildLevelMap, buildRuleMap, isPickable, readLevelName, readRuleEffect, type LevelMap } from "@/lib/step-level-model";
import { useStepWindow } from "@/lib/use-step-window";

const SEARCH_FROM = 6; // 문서가 이만큼 되면 찾기 칸을 둔다
const STAY_NAMES = 3; // 아래 줄에 적는 그대로인 필의 수

export interface StepPick {
  ids: readonly string[];
  steps: readonly TargetStep[];
  /** 표에 안 실린 행까지 전부 - 500행이 넘는 묶음의 머리 단추 */
  all: StepCounts | null;
}

interface StepWindowProps {
  pick: StepPick;
  /** 문서 id → 번호 · 제목 */
  documents: ReadonlyMap<number, { docNo: string; title: string }>;
  onPreview: (map: LevelMap | null) => void;
  onChoose: (map: LevelMap, rule: StepRule | null) => void;
  onClose: () => void;
  onShown: () => void;
  onGone: () => void;
}

export function StepWindow({ pick, documents, onPreview, onChoose, onClose, onShown, onGone }: StepWindowProps) {
  const { t } = useI18n();
  const { ref, pos, headProps } = useStepWindow(pick.ids, onClose, onShown, onGone);
  const [note, setNote] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const only = pick.all === null && pick.steps.length === 1 ? pick.steps[0] : null;
  const places = only?.places ?? [];
  const isSingle = places.length === 1;
  const isAlike = places.every((place) => isPickable(place) && place.levels.join("\n") === places[0].levels.join("\n"));
  const wanted = find.trim().toLowerCase();
  const describe = (place: StepPlace) => documents.get(place.document_id) ?? { docNo: "", title: "" };

  const show = (map: LevelMap | null, text: string | null = null) => {
    onPreview(map);
    setNote(text);
  };
  const hover = (map: LevelMap, text: string | null = null) => ({
    onPointerEnter: () => show(map, text),
    onPointerLeave: () => show(null),
    onFocus: () => show(map, text),
    onBlur: () => show(null),
  });
  const nameLevel = (place: StepPlace, level: number) => {
    const name = readLevelName(place, level);
    if (name === null) return "";
    const { key, n } = name;
    return key === "up" && n > 1 ? t("export.step.upMany", { n }) : t(`export.step.${key}`);
  };

  const renderChips = (levels: readonly string[], current: number, build: (level: number) => LevelMap, testId: string) => (
    <span className="stw-chips">
      {levels.map((text, level) => (
        <button key={level} type="button" className="stw-pill" aria-pressed={level === current} data-testid={`${testId}-${level}`} {...hover(build(level))} onClick={() => onChoose(build(level), null)}>
          {text}
        </button>
      ))}
    </span>
  );

  const renderRules = (steps: readonly TargetStep[]) => (
    <div className="stw-rules">
      {STEP_RULES.map((rule, at) => {
        const map = buildRuleMap(steps, rule);
        const effect = readRuleEffect(steps, map);
        const changes = pick.all?.changes[at] ?? effect.changes;
        const stays = pick.all === null ? effect.stays : pick.all.total - changes;
        const names = effect.stayTexts.slice(0, STAY_NAMES).join(", ");
        const text = stays === 0 ? t("export.step.changeAll", { n: changes }) : t("export.step.changeSome", { n: changes, m: stays, names });
        return (
          <button key={rule} type="button" className="stw-rule" disabled={changes === 0} data-testid={`step-window-rule-${rule}`} {...(changes === 0 ? {} : hover(map, text))} onClick={() => onChoose(map, rule)}>
            {changes > 0 && (
              <span className="stw-share" data-share="on" style={{ flexGrow: changes }}>
                <strong>{t(`export.step.${rule}`)}</strong>
                {effect.sample !== null && (
                  <span className="stw-swap">
                    <span className="stw-pill">{effect.sample.from}</span>
                    <ArrowRight size={13} strokeWidth={2} aria-hidden />
                    <span className="stw-pill" data-on="">{effect.sample.to}</span>
                  </span>
                )}
              </span>
            )}
            {stays > 0 && (
              <span className="stw-share" data-share="off" style={{ flexGrow: stays }}>
                <strong>{changes > 0 ? t("export.step.stays") : t(`export.step.${rule}`)}</strong>
                <span className="stw-swap">
                  {changes > 0 && effect.stayTexts.length > 0 ? (
                    <>
                      <span className="stw-pill" data-same="">{effect.stayTexts[0]}</span>
                      {stays > 1 && <em>+{stays - 1}</em>}
                    </>
                  ) : (
                    changes === 0 && <em>{t("export.step.already")}</em>
                  )}
                </span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const subtitle = pick.all !== null ? t("export.step.all", { n: pick.all.total }) : only === null ? t("export.step.picked", { n: pick.steps.length }) : isSingle ? "" : t("export.step.shared", { n: places.length });
  const found = places.filter((place) => wanted === "" || `${describe(place).docNo} ${describe(place).title}`.toLowerCase().includes(wanted));

  return createPortal(
    <div
      ref={ref}
      className="stw"
      role="dialog"
      aria-label={t("export.step.title")}
      tabIndex={-1}
      data-testid="step-window"
      style={pos ?? { left: 0, top: 0, opacity: 0 }} // visibility로 숨기면 포커스가 들어가지 않는다
      // 창 안의 Enter · Space가 뒤 화면의 보내기로 새지 않게
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >
      <header className="stw-head" data-tip={t("export.step.move")} data-testid="step-window-head" {...headProps}>
        <GripVertical size={14} strokeWidth={1.75} aria-hidden />
        <b>{t("export.step.title")}</b>
        <span>{subtitle}</span>
        <button type="button" aria-label={t("export.step.close")} data-testid="step-window-close" onClick={onClose}>
          <X size={15} strokeWidth={1.75} aria-hidden />
        </button>
      </header>
      {isSingle && (
        <>
          <p className="stw-doc">
            <b>{describe(places[0]).docNo}</b>
            <span>{describe(places[0]).title}</span>
          </p>
          <div className="stw-list">
            {places[0].levels.map((text, level) => {
              const isNow = level === places[0].level;
              const map = buildLevelMap(places, level);
              return (
                <button key={level} type="button" className="stw-option" aria-pressed={isNow} data-testid={`step-window-level-${level}`} {...hover(map)} onClick={() => onChoose(map, null)}>
                  <span className="stw-pill" data-on={isNow ? "" : undefined}>
                    {isNow && <Check size={12} strokeWidth={2.5} aria-hidden />}
                    {text}
                  </span>
                  <small>{isNow ? t("export.step.now") : nameLevel(places[0], level)}</small>
                </button>
              );
            })}
          </div>
        </>
      )}
      {!isSingle && only !== null && (
        <>
          {isAlike ? (
            <div className="stw-all">
              <strong>{t("export.step.allPlaces", { n: places.length })}</strong>
              {renderChips(places[0].levels, places.every((place) => place.level === places[0].level) ? places[0].level : -1, (level) => buildLevelMap(places, level), "step-window-all")}
            </div>
          ) : (
            renderRules([only])
          )}
          {places.length >= SEARCH_FROM && (
            <input type="search" className="stw-find" value={find} placeholder={t("export.step.find")} aria-label={t("export.step.find")} data-testid="step-window-find" onChange={(event) => setFind(event.target.value)} />
          )}
          <div className="stw-docs">
            {found.map((place, at) => (
              <div key={`${place.card_id ?? "document"}-${place.document_id}-${at}`} className="stw-place" data-testid={`step-window-place-${at}`}>
                <p className="stw-doc">
                  <b>{describe(place).docNo}</b>
                  <span>{describe(place).title}</span>
                </p>
                {isPickable(place) ? renderChips(place.levels, place.level, (level) => buildLevelMap([place], level), `step-window-place-${at}`) : <small>{t(place.card_id === null ? "export.step.document" : "export.step.fixed")}</small>}
              </div>
            ))}
          </div>
        </>
      )}
      {only === null && renderRules(pick.steps)}
      <p className="stw-foot" data-testid="step-window-note">
        {note ?? (
          <>
            <kbd>Shift</kbd> {t("export.step.hint")}
          </>
        )}
      </p>
    </div>,
    document.body,
  );
}
