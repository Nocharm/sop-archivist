// Change summary · Justification의 Pick list 플라이아웃 - 관리자가 정한 Pick list와 이 묶음에서 쓴 글뿐이다(AI로 쓰기는 글쓰기 창에 있다 - ai-texts.tsx, 사용자 결정 2026-12-30).
// 항목을 누르거나 1~9면 그 글이 들어가고 닫힌다. 빈칸(`__`)이 든 문구는 부르는 쪽이 창을 열어 채우게 한다. 무엇을 어떤 차례로 보일지는 lib/row-card-model.ts listPickItems다.
// 카드 · 글쓰기 창 · 결과 표가 같은 것을 쓴다.
"use client";

import { ListChecks, RotateCcw } from "lucide-react";

import { Flyout } from "@/components/ui/flyout";
import type { PickField, TextLang } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { listPickItems, splitBlanks, type PickItem, type PickSection, type PickSources } from "@/lib/row-card-model";

const LANGS: readonly TextLang[] = ["en", "ko"];
const LIST_WIDTH = 560; // 문구 대부분이 한 줄에 들어가는 폭(px, 사용자 요청 2026-12-29)
const MAX_NUMBERED = 9; // 글쇠 1~9 - 그 뒤 항목은 번호 없이

interface PickFlyoutProps {
  anchor: string;
  field: PickField;
  sources: Omit<PickSources, "suggestion">;
  lang: TextLang;
  onLang: (lang: TextLang) => void;
  onPick: (item: PickItem) => void;
  onClose: () => void;
}

/** 문구 글 - 빈칸은 밑줄 자리로 */
export function PickText({ text }: { text: string }) {
  return splitBlanks(text).map((part, at) => (part.isBlank ? <i key={at} className="fly-blank" aria-label="__" /> : <span key={at}>{part.text}</span>));
}

/** 쓰는 언어 - Pick list와 AI 글이 함께 쓴다(묶음마다 기억) */
export function LangSwitch({ lang, onLang, testId }: { lang: TextLang; onLang: (lang: TextLang) => void; testId: string }) {
  const { t } = useI18n();
  return (
    <span className="view-seg fly-langs" role="group" aria-label={t("assign.fly.lang")}>
      {LANGS.map((option) => (
        <button key={option} type="button" aria-pressed={lang === option} data-testid={`${testId}-${option}`} onClick={() => onLang(option)}>
          {option.toUpperCase()}
        </button>
      ))}
    </span>
  );
}

export function PickFlyout({ anchor, field, sources, lang, onLang, onPick, onClose }: PickFlyoutProps) {
  const { t } = useI18n();
  const items = listPickItems(field, { ...sources, suggestion: null }, lang);

  function renderItems(section: PickSection, skipRestore: () => void) {
    return items.map((item, index) =>
      item.section !== section ? null : (
        <button
          key={`${section}-${index}`}
          type="button"
          className="fly-item"
          data-fly-item=""
          data-fly-n={index < MAX_NUMBERED ? index + 1 : undefined}
          data-testid={`assign-fly-item-${index + 1}`}
          onClick={() => {
            skipRestore();
            onPick(item);
          }}
        >
          {index < MAX_NUMBERED ? <kbd aria-hidden>{index + 1}</kbd> : <span />}
          <span className="fly-text">
            <PickText text={item.text} />
          </span>
          <span className="fly-tag">{item.isBlank ? t("assign.fly.fillIn") : item.rows > 0 ? t("assign.extra.rows", { n: item.rows }) : ""}</span>
        </button>
      ),
    );
  }

  return (
    <Flyout
      anchor={anchor}
      title={t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title")}
      hint={t("assign.fly.hint")}
      headEnd={<LangSwitch lang={lang} onLang={onLang} testId="assign-fly-lang" />}
      width={LIST_WIDTH}
      onClose={onClose}
      testId="assign-fly-pick"
    >
      {({ skipRestore }) => (
        <>
          <section className="fly-sec">
            <h4>
              <ListChecks size={13} strokeWidth={1.75} aria-hidden />
              {t("assign.card.pickList")}
            </h4>
            {!items.some((item) => item.section === "list") && <p className="fly-none">{t("assign.fly.listEmpty")}</p>}
            {renderItems("list", skipRestore)}
          </section>
          {items.some((item) => item.section === "bundle") && (
            <section className="fly-sec" data-testid="assign-fly-bundle">
              <h4>
                <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
                {t("assign.fly.usedHere")}
              </h4>
              {renderItems("bundle", skipRestore)}
            </section>
          )}
        </>
      )}
    </Flyout>
  );
}
