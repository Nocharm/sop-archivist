// 한글로 쓴 글 아래의 영문 추천(사용자 결정 2026-12-29) - 두 칸은 영어로 내는 자리라, 한글로 쓰다 멈추면 등록된 영문 문구를 뜻이 가까운 차례로 셋 보인다.
// 셋 가운데 맞는 것이 없으면 아래 단추나 셋째에서 ↓로 나머지를 모두 편다(사용자 요청 2026-12-31).
// 누르거나 글 끝에서 ↓ · Enter로 넣으면 한글이 그 영문으로 바뀐다. 맞는 문구가 없으면 사내 모델로 바꾼다 - 그 단추(TranslateButton)는 추천과 따로 늘 보인다.
// 바꾸는 동안 칸을 떠나도 이어지고(lib/translations.ts), 도착한 영문은 TranslationCard로 보여 주기만 한다 - 넣기를 눌러야 글이 바뀐다(사용자 결정 2026-12-30).
// 차례는 서버가 정한다(임베딩). 임베딩이 꺼졌거나 받지 못하면 조용히 비고, 저장은 어디까지나 창의 Save다.
"use client";

import { ChevronDown, Languages, Loader2, Undo2 } from "lucide-react";
import { useState, type Ref } from "react";

import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { suggestPicks, translatePick, type PickField, type PickSuggestions } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { buildListItem, isWrittenInKorean, type PickItem, type TextDraft } from "@/lib/row-card-model";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { dropTranslation, getTranslationKey, readAskedText, startTranslation, useTranslations, type Translation } from "@/lib/translations";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useLoaded } from "@/lib/use-loaded";

const SETTLE_MS = 450; // 글쇠가 이만큼 멈추면 묻는다 - 줄이면 글자마다 임베딩을 부른다
const FIRST_COUNT = 3; // 펴기 전에 보이는 문구 수
const MAX_CARDS = 200; // 서버가 받는 카드 수(backend pick_suggest.MAX_CARDS)

/** 글이 들어갈 곳 - 카드가 없으면(다음에 보낼 것의 사유) 빈 목록 */
export interface PickPlace {
  bundleId: number;
  cardIds: readonly number[];
}

/** 사내 모델이 못 바꾼 까닭 - 문구 열쇠의 끝(ai.error.<code>) */
class TranslateRefused extends Error {}

export interface PickSuggest {
  /** 지금 보이는 문구 - 가까운 셋이나 모두 */
  shown: PickSuggestions["items"];
  /** 등록된 영문 문구 수 */
  total: number;
  isAll: boolean;
  toggleAll: () => void;
  /** ↓로 가리킨 문구 - 없으면 null(Enter는 줄바꿈 그대로) */
  active: number | null;
  /** 영문으로 바뀌기 전의 한글 - 바뀐 글을 더 고치지 않은 동안만 */
  before: string | null;
  isTranslating: boolean;
  /** 도착해 넣기를 기다리는 영문 - 한글로 쓴 글이 있는 동안만 */
  arrived: Translation | null;
  /** 도착한 영문이 지금 글보다 앞서 쓴 글의 것이다 */
  isStale: boolean;
  /** 부를 사내 모델이 있다 - 한글을 쓰기 전에는 모델 목록, 쓴 뒤에는 추천 답의 can_translate */
  hasModel: boolean;
  /** 지금 영문으로 바꿀 수 있다 - 모델이 있고 한글로 쓴 글이 있다 */
  canTranslate: boolean;
  pick: (item: PickItem) => void;
  translate: () => void;
  /** 도착한 영문을 넣는다 */
  put: () => void;
  /** 한글을 그대로 둔다 */
  dismiss: () => void;
  restore: () => void;
  /** 글 칸의 글쇠 - 추천이 받았으면 참 */
  handleKey: (event: { key: string; atEnd: boolean }) => boolean;
}

export function usePickSuggest(field: PickField, text: string, place: PickPlace, onChange: (update: (draft: TextDraft) => TextDraft) => void): PickSuggest {
  const { t } = useI18n();
  const asked = readAskedText(text);
  const translationKey = getTranslationKey(place.bundleId, field, place.cardIds);
  const translation = useTranslations().get(translationKey) ?? null;
  const isKorean = isWrittenInKorean(text);
  const isSettled = useDelayedFlag(isKorean, SETTLE_MS, asked);
  const loaded = useLoaded((signal) => suggestPicks({ field, text: asked }, signal), isSettled ? asked : null);
  const model = useAiModelChoice("change_summary");
  const [pointed, setPointed] = useState<{ text: string; index: number } | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null); // 모두 편 글 - 글을 더 쓰면 차례가 바뀌니 다시 셋만
  const [swap, setSwap] = useState<{ before: string; after: string } | null>(null);
  const arrived = isKorean && translation !== null && translation.english !== null ? translation : null;
  const suggestions = isKorean ? loaded.data : null;
  const hasModel = suggestions?.can_translate ?? (model.models?.enabled === true && model.models.models.length > 0);
  const items = suggestions?.items ?? [];
  const isAll = openedFor === asked;
  const shown = isAll ? items : items.slice(0, FIRST_COUNT);
  const active = pointed !== null && pointed.text === text && pointed.index < shown.length ? pointed.index : null;

  function replaceWith(next: TextDraft) {
    setSwap({ before: text, after: next.text });
    onChange(() => next);
  }

  async function translate() {
    try {
      await startTranslation(translationKey, asked, async () => {
        const reply = await translatePick(place.bundleId, { field, text: asked, mapping_ids: place.cardIds.slice(0, MAX_CARDS), model: model.requestModel });
        if (reply.text === null) throw new TranslateRefused(reply.failure === "off" ? "no_model" : (reply.failure ?? "bad_reply"));
        return { english: reply.text, wording: reply.wording };
      });
    } catch (error) {
      showToast(error instanceof TranslateRefused ? t("assign.suggest.translateFailed", { reason: t(`ai.error.${error.message}`) }) : humanizeApiError(error, t), "error");
    }
  }

  const pick = (item: PickItem) => replaceWith({ text: item.text, picked: item });
  return {
    shown,
    total: items.length,
    isAll,
    toggleAll: () => setOpenedFor(isAll ? null : asked),
    active,
    before: swap !== null && swap.after === text ? swap.before : null,
    isTranslating: translation !== null && translation.english === null,
    arrived,
    isStale: arrived !== null && arrived.source !== asked,
    hasModel,
    canTranslate: hasModel && isKorean,
    pick,
    translate: () => void translate(),
    put: () => {
      if (arrived?.english != null) replaceWith({ text: arrived.english, picked: null });
      dropTranslation(translationKey);
    },
    dismiss: () => dropTranslation(translationKey),
    restore: () => {
      if (swap !== null) onChange(() => ({ text: swap.before, picked: null }));
      setSwap(null);
    },
    handleKey: ({ key, atEnd }) => {
      if (items.length === 0) return false;
      if (key === "ArrowDown" && (active !== null || atEnd)) {
        const next = active === null ? 0 : Math.min(items.length - 1, active + 1);
        if (next >= shown.length) setOpenedFor(asked);
        setPointed({ text, index: next });
        return true;
      }
      if (active === null) return false;
      if (key === "ArrowUp") {
        if (active === 0) setOpenedFor(null); // 글로 돌아오면 다시 셋만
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
    <Tooltip label={t(suggest.isTranslating ? "assign.suggest.translatingTip" : suggest.canTranslate ? "assign.suggest.translateTip" : suggest.hasModel ? "assign.suggest.needKorean" : "assign.suggest.noModel")}>
      <button type="button" className="btn asg-mini" disabled={!suggest.canTranslate || suggest.isTranslating} data-testid={`${testId}-translate`} onClick={suggest.translate}>
        {suggest.isTranslating ? <Loader2 size={13} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <Languages size={13} strokeWidth={1.75} aria-hidden />}
        {t(suggest.isTranslating ? "assign.suggest.translating" : "assign.suggest.translate")}
      </button>
    </Tooltip>
  );
}

interface TranslationCardProps {
  translation: Translation;
  isStale?: boolean;
  testId: string;
  onPut: () => void;
  onDismiss: () => void;
}

/** 도착한 영문 - 무엇을 참고했는지 한 줄과 넣기 · 한글 그대로 */
export function TranslationCard({ translation, isStale = false, testId, onPut, onDismiss }: TranslationCardProps) {
  const { t } = useI18n();
  const { wording } = translation;
  const parts = wording === null ? [] : (["used", "listed", "titles"] as const).filter((kind) => wording[kind] > 0).map((kind) => t(`assign.suggest.wording.${kind}`, { n: wording[kind] }));
  return (
    <div className="edt-en" role="status" data-testid={testId}>
      <p>{translation.english}</p>
      {isStale && <small>{t("assign.suggest.stale")}</small>}
      {parts.length > 0 && <small data-testid={`${testId}-wording`}>{t("assign.suggest.wording", { parts: parts.join(" · ") })}</small>}
      <div>
        <button type="button" className="btn pri asg-mini" data-testid={`${testId}-put`} onClick={onPut}>
          {t("assign.suggest.put")}
        </button>
        <button type="button" className="btn asg-mini" data-testid={`${testId}-keep`} onClick={onDismiss}>
          {t("assign.suggest.keep")}
        </button>
      </div>
    </div>
  );
}

// 낮은 바닥 시트에서는 추천이 다 보이지 않는다 - 가리킨 문구는 보이게 민다
const revealActive = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest", inline: "nearest" });

interface PickSuggestListProps {
  suggest: PickSuggest;
  testId: string;
  /** 모두 폈을 때 보이게 미는 법 - 결과 표의 칸은 글 칸까지 함께 보이게 스스로 민다(null) */
  openRef?: Ref<HTMLDivElement> | null;
}

export function PickSuggestList({ suggest, testId, openRef = revealActive }: PickSuggestListProps) {
  const { t } = useI18n();
  if (suggest.total === 0) return null;
  return (
    <div ref={suggest.isAll ? openRef : null} className="edt-sug" data-testid={testId}>
      <div className="edt-sug-h">
        <span>{t("assign.suggest.title")}</span>
        <span className="edt-sug-keys" aria-hidden>
          <kbd>↓</kbd> <kbd>Enter</kbd>
        </span>
      </div>
      <div className="edt-sug-list">
        {suggest.shown.map((item, index) => (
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
      {suggest.total > FIRST_COUNT && (
        <button type="button" className="edt-sug-more" aria-expanded={suggest.isAll} data-testid={`${testId}-all`} onClick={suggest.toggleAll}>
          <ChevronDown size={13} strokeWidth={1.75} aria-hidden />
          {suggest.isAll ? t("assign.suggest.few", { n: FIRST_COUNT }) : t("assign.suggest.all", { n: suggest.total })}
        </button>
      )}
    </div>
  );
}
