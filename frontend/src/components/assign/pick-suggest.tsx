// 한글로 쓴 글 아래의 영문 추천(사용자 결정 2026-12-29) - 두 칸은 영어로 내는 자리라, 한글로 쓰다 멈추면 등록된 영문 문구를 뜻이 가까운 차례로 셋 보인다.
// 누르거나 글 끝에서 ↓ · Enter로 넣으면 한글이 그 영문으로 바뀐다. 맞는 문구가 없으면 사내 모델로 바꾼다 - 그 단추(TranslateButton)는 추천과 따로 늘 보인다.
// 차례는 서버가 정한다(임베딩). 임베딩이 꺼졌거나 받지 못하면 조용히 비고, 저장은 어디까지나 창의 Save다.
"use client";

import { Languages, Loader2, Undo2 } from "lucide-react";
import { useState } from "react";

import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { suggestPicks, translatePick, type PickField, type PickSuggestions } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { buildListItem, isWrittenInKorean, type PickItem, type TextDraft } from "@/lib/row-card-model";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useLoaded } from "@/lib/use-loaded";

const SETTLE_MS = 450; // 글쇠가 이만큼 멈추면 묻는다 - 줄이면 글자마다 임베딩을 부른다
const MAX_ASKED = 1000; // 서버가 받는 글자 수(backend pick_suggest.ENTERED_MAX)

export interface PickSuggest {
  suggestions: PickSuggestions | null;
  /** ↓로 가리킨 문구 - 없으면 null(Enter는 줄바꿈 그대로) */
  active: number | null;
  /** 영문으로 바뀌기 전의 한글 - 바뀐 글을 더 고치지 않은 동안만 */
  before: string | null;
  isTranslating: boolean;
  /** 부를 사내 모델이 있다 - 한글을 쓰기 전에는 모델 목록, 쓴 뒤에는 추천 답의 can_translate */
  hasModel: boolean;
  /** 지금 영문으로 바꿀 수 있다 - 모델이 있고 한글로 쓴 글이 있다 */
  canTranslate: boolean;
  pick: (item: PickItem) => void;
  translate: () => void;
  restore: () => void;
  /** 글 칸의 글쇠 - 추천이 받았으면 참 */
  handleKey: (event: { key: string; atEnd: boolean }) => boolean;
}

export function usePickSuggest(field: PickField, text: string, onChange: (update: (draft: TextDraft) => TextDraft) => void): PickSuggest {
  const { t } = useI18n();
  const asked = text.trim().slice(0, MAX_ASKED);
  const isKorean = isWrittenInKorean(text);
  const isSettled = useDelayedFlag(isKorean, SETTLE_MS, asked);
  const loaded = useLoaded((signal) => suggestPicks({ field, text: asked }, signal), isSettled ? asked : null);
  const model = useAiModelChoice("change_summary");
  const [pointed, setPointed] = useState<{ text: string; index: number } | null>(null);
  const [swap, setSwap] = useState<{ before: string; after: string } | null>(null);
  const [isTranslating, setTranslating] = useState(false);
  const suggestions = isKorean ? loaded.data : null;
  const hasModel = suggestions?.can_translate ?? (model.models?.enabled === true && model.models.models.length > 0);
  const active = pointed !== null && pointed.text === text && suggestions !== null && pointed.index < suggestions.items.length ? pointed.index : null;

  function replaceWith(next: TextDraft) {
    setSwap({ before: text, after: next.text });
    onChange(() => next);
  }

  async function translate() {
    setTranslating(true);
    try {
      const reply = await translatePick({ text: asked, model: model.requestModel });
      const english = reply.text;
      if (english === null) {
        showToast(t("assign.suggest.translateFailed", { reason: t(`ai.error.${reply.failure === "off" ? "no_model" : (reply.failure ?? "bad_reply")}`) }), "error");
        return;
      }
      // 기다리는 동안 더 쓴 글은 덮지 않는다
      onChange((draft) => (draft.text === text ? { text: english, picked: null } : draft));
      setSwap({ before: text, after: english });
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setTranslating(false);
    }
  }

  const pick = (item: PickItem) => replaceWith({ text: item.text, picked: item });
  return {
    suggestions,
    active,
    before: swap !== null && swap.after === text ? swap.before : null,
    isTranslating,
    hasModel,
    canTranslate: hasModel && isKorean,
    pick,
    translate: () => void translate(),
    restore: () => {
      if (swap !== null) onChange(() => ({ text: swap.before, picked: null }));
      setSwap(null);
    },
    handleKey: ({ key, atEnd }) => {
      const items = suggestions?.items ?? [];
      if (items.length === 0) return false;
      if (key === "ArrowDown" && (active !== null || atEnd)) {
        setPointed({ text, index: active === null ? 0 : Math.min(items.length - 1, active + 1) });
        return true;
      }
      if (active === null) return false;
      if (key === "ArrowUp") {
        setPointed(active === 0 ? null : { text, index: active - 1 });
        return true;
      }
      if (key !== "Enter") return false;
      pick(buildListItem(items[active]));
      return true;
    },
  };
}

/** 영문으로 바꾸기 - 늘 그 자리에 있고 한글로 쓴 글이 있을 때만 켜진다(사용자 결정 2026-12-29). 바꾼 뒤에는 같은 자리가 되돌리기가 된다. 꺼진 까닭은 툴팁으로 */
export function TranslateButton({ suggest, testId }: { suggest: PickSuggest; testId: string }) {
  const { t } = useI18n();
  if (suggest.before !== null)
    return (
      <button type="button" className="btn asg-mini" data-testid={`${testId}-restore`} onClick={suggest.restore}>
        <Undo2 size={13} strokeWidth={1.75} aria-hidden />
        {t("assign.suggest.restore")}
      </button>
    );
  return (
    <Tooltip label={t(suggest.canTranslate ? "assign.suggest.translateTip" : suggest.hasModel ? "assign.suggest.needKorean" : "assign.suggest.noModel")}>
      <button type="button" className="btn asg-mini" disabled={!suggest.canTranslate || suggest.isTranslating} data-testid={`${testId}-translate`} onClick={suggest.translate}>
        {suggest.isTranslating ? <Loader2 size={13} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <Languages size={13} strokeWidth={1.75} aria-hidden />}
        {t("assign.suggest.translate")}
      </button>
    </Tooltip>
  );
}

// 낮은 바닥 시트에서는 추천이 다 보이지 않는다 - 가리킨 문구는 보이게 민다
const revealActive = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest", inline: "nearest" });

export function PickSuggestList({ suggest, testId }: { suggest: PickSuggest; testId: string }) {
  const { t } = useI18n();
  const items = suggest.suggestions?.items ?? [];
  if (items.length === 0) return null;
  return (
    <div className="edt-sug" data-testid={testId}>
      <div className="edt-sug-h">
        <span>{t("assign.suggest.title")}</span>
        <span className="edt-sug-keys" aria-hidden>
          <kbd>↓</kbd> <kbd>Enter</kbd>
        </span>
      </div>
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={index === suggest.active ? revealActive : undefined}
          type="button"
          className="edt-sug-item"
          data-active={index === suggest.active ? "" : undefined}
          data-testid={`${testId}-${index + 1}`}
          onClick={() => suggest.pick(buildListItem(item))}
        >
          {item.text}
        </button>
      ))}
    </div>
  );
}
