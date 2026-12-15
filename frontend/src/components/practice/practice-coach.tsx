// 연습의 안내 층 - 밝힌 자리만 남긴 흐린 막과 그 옆의 안내 상자. 막은 보이기만 하고(누르기 막기는 lib/use-practice.ts) 상자에는 할 일 · 글쇠 · 건너뛰기 · 그만두기가 있다.
// 상자에 aria-modal을 달지 않는다 - 배정 화면의 글쇠는 창이 떠 있으면 쉰다.
// 글은 맨 위 한 줄(지금 할 일, 글쇠는 그 줄의 칩) + 아이콘 줄 · 번호 줄이다(사용자 결정 2026-12-16 - 꼴은 lib/practice/coach-text.ts).
"use client";

import { ArrowRight, BookOpen, Check, EqualApproximately, EyeOff, Info, LogOut, Minus, Plus, Send, Table2, Trash2, TriangleAlert, Undo2, type LucideIcon } from "lucide-react";
import type { RefObject } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { parseCoachText, splitCoachSpans, type CoachIcon, type CoachLine } from "@/lib/practice/coach-text";
import { SCENES } from "@/lib/practice/scenes";
import type { Practice } from "@/lib/use-practice";

const HOLE_PAD = 4; // px - 밝힌 자리 둘레의 틈. 늘리면 이웃 줄까지 밝아진다

/** 아이콘 줄의 그림 - 앱이 그 일에 쓰는 아이콘 그대로(보내기 · Deleted · 숨은 줄 · 되돌리기) */
const ROW_ICONS: Record<CoachIcon, LucideIcon> = {
  ok: Check, info: Info, warn: TriangleAlert, next: ArrowRight, send: Send, deleted: Trash2, hide: EyeOff, excel: Table2, undo: Undo2,
  similar: EqualApproximately, minus: Minus, plus: Plus,
};

/** 줄 안의 꾸밈 - **굵게**(화면 글자 이름) · `글쇠` · ~~줄 그은 말~~ */
function CoachSpans({ text }: { text: string }) {
  return splitCoachSpans(text).map((span, at) =>
    span.kind === "bold" ? <b key={at}>{span.text}</b> : span.kind === "key" ? <kbd key={at}>{span.text}</kbd> : span.kind === "strike" ? <s key={at}>{span.text}</s> : span.text,
  );
}

/** 할 일 아래의 줄 하나 - 아이콘 줄 · 번호 줄(글쇠 차례) · 문장 */
function CoachRow({ line }: { line: CoachLine }) {
  if (line.kind === "line") {
    return (
      <li className="prac-row" data-kind="line">
        <CoachSpans text={line.text} />
      </li>
    );
  }
  const Icon = line.kind === "row" ? ROW_ICONS[line.icon] : null;
  return (
    <li className="prac-row" data-kind={line.kind} data-icon={line.kind === "row" ? line.icon : undefined}>
      {Icon === null ? <i aria-hidden>{line.kind === "num" ? line.n : ""}</i> : <Icon size={14} strokeWidth={1.5} aria-hidden />}
      <span>
        <CoachSpans text={line.text} />
      </span>
    </li>
  );
}

interface PracticeCoachProps {
  guide: Omit<Practice, "deskRef" | "coachRef">;
  /** 상자의 크기를 재고 그 안의 글쇠를 가르는 자리 */
  coachRef: RefObject<HTMLDivElement | null>;
  onQuit: () => void;
}

export function PracticeCoach({ guide, coachRef, onQuit }: PracticeCoachProps) {
  const { t } = useI18n();
  const { scene, step, place, spots } = guide;
  const text = parseCoachText(t(step.textKey));
  const isLast = place.scene === SCENES.length - 1 && place.step === scene.steps.length - 1;
  return (
    <>
      <svg className="prac-veil" data-over-menu={spots?.isOverMenu ? "" : undefined} aria-hidden>
        <defs>
          <mask id="prac-holes">
            <rect width="100%" height="100%" fill="white" />
            {spots?.holes.map((hole, at) => (
              <rect key={at} x={hole.left - HOLE_PAD} y={hole.top - HOLE_PAD} width={hole.width + HOLE_PAD * 2} height={hole.height + HOLE_PAD * 2} rx={4} fill="black" />
            ))}
          </mask>
        </defs>
        <rect className="prac-dim" width="100%" height="100%" mask="url(#prac-holes)" />
        {spots?.holes.map((hole, at) => (
          <rect key={at} className="prac-ring" x={hole.left - HOLE_PAD} y={hole.top - HOLE_PAD} width={hole.width + HOLE_PAD * 2} height={hole.height + HOLE_PAD * 2} rx={4} />
        ))}
      </svg>
      <div
        ref={coachRef}
        className="prac-coach"
        role="region"
        aria-label={t("practice.title")}
        data-testid="practice-coach"
        data-scene={scene.id}
        data-step={place.step}
        // 누른 단추에 초점을 남기지 않는다 - 다음 스텝의 Enter · Space가 배정 화면 대신 그 단추를 또 누른다
        onClick={() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        }}
        style={spots === null ? { visibility: "hidden" } : { left: spots.coach.left, top: spots.coach.top }}
      >
        <div className="prac-head">
          <span>{t("practice.title")}</span>
          <span className="prac-count" data-testid="practice-count">
            {place.scene + 1} / {SCENES.length}
          </span>
        </div>
        <div aria-live="polite">
          <h2 className="prac-name">{t(scene.titleKey)}</h2>
          <div className="prac-text" data-testid="practice-text">
            <p className="prac-lead">
              <CoachSpans text={text.lead} />
            </p>
            {text.lines.length > 0 && (
              <ul className="prac-rows">
                {text.lines.map((line, at) => (
                  <CoachRow key={at} line={line} />
                ))}
              </ul>
            )}
          </div>
        </div>
        {step.link !== undefined && (
          <a className="prac-link" href={step.link.href} target="_blank" rel="noreferrer" data-testid="practice-manual">
            <BookOpen size={14} strokeWidth={1.5} aria-hidden />
            {t(step.link.textKey)}
          </a>
        )}
        <div className="prac-acts">
          <Tooltip label={t("practice.quit")}>
            <button type="button" className="btn ghost icon prac-quit" aria-label={t("practice.quit")} data-testid="practice-quit" onClick={onQuit}>
              <LogOut size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
          <span className="flex-1" />
          {!isLast && (
            <button type="button" className="prac-skip" data-testid="practice-skip" onClick={guide.skipScene}>
              {t("practice.skip")}
            </button>
          )}
          {step.until === "next" && (
            <button type="button" className="btn pri" data-testid="practice-next" onClick={guide.goNext}>
              {isLast ? <Check size={14} strokeWidth={1.5} aria-hidden /> : <ArrowRight size={14} strokeWidth={1.5} aria-hidden />}
              {t(isLast ? "practice.finish" : "practice.next")}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
