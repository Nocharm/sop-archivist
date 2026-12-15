// Batch 조절값 셋(사용자 결정 2026-12-15 Q1 · d1 · d2) - 낱말 적중률 · 글자 하한은 끌어 고르는 슬라이더(놓을 때 목록을 다시 받는다), 뜻 거름은 넷 중 하나.
// 값은 사람마다 브라우저에 기억한다(ui-prefs batchHit · batchMinChars · batchMeaning). 임베딩을 쓸 수 없으면 뜻 고르기만 흐리고 까닭을 툴팁으로 보인다.
"use client";

import { useState } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { Tooltip } from "@/components/ui/tooltip";
import type { BatchParams } from "@/lib/api-assign";
import { BATCH_HIT, BATCH_MEANINGS, BATCH_MIN_CHARS } from "@/lib/batch-model";
import { useI18n } from "@/lib/i18n";
import type { UiPrefValue } from "@/lib/ui-prefs";
import { setUiPref } from "@/lib/use-ui-pref";

interface BatchKnobsProps {
  params: BatchParams;
  /** 서버가 뜻으로 거를 수 있다(임베딩 설정 · 벡터가 있다) */
  isMeaningOn: boolean;
}

export function BatchKnobs({ params, isMeaningOn }: BatchKnobsProps) {
  const { t } = useI18n();
  const meaningGroup = (
    <span className="asg-pvseg asg-bat-meaning" role="group" aria-label={t("assign.batch.knob.meaning")} data-testid="assign-batch-meaning" data-off={isMeaningOn ? undefined : ""}>
      {BATCH_MEANINGS.map((meaning) => (
        <button
          key={meaning}
          type="button"
          aria-pressed={params.meaning === meaning}
          disabled={!isMeaningOn}
          data-testid={`assign-batch-meaning-${meaning}`}
          onClick={() => setUiPref("batchMeaning", meaning)}
        >
          {meaning === "off" ? t("assign.batch.knob.meaningOff") : t(`assign.search.similarLevel.${meaning}`)}
        </button>
      ))}
    </span>
  );
  return (
    <div className="asg-bat-knobs" data-testid="assign-batch-knobs">
      <BatchSlider
        label={t("assign.batch.knob.hit")}
        tip={t("assign.batch.knob.hitTip")}
        value={params.hit}
        min={BATCH_HIT.min}
        max={BATCH_HIT.max}
        step={BATCH_HIT.step}
        format={(value) => `${value}%`}
        testId="assign-batch-hit"
        onCommit={(value) => setUiPref("batchHit", String(value) as UiPrefValue<"batchHit">)}
      />
      <BatchSlider
        label={t("assign.batch.knob.minChars")}
        tip={t("assign.batch.knob.minCharsTip", { n: BATCH_MIN_CHARS.basis })}
        value={params.min_chars}
        min={BATCH_MIN_CHARS.min}
        max={BATCH_MIN_CHARS.max}
        step={BATCH_MIN_CHARS.step}
        format={(value) => t("assign.batch.knob.chars", { n: value })}
        testId="assign-batch-min-chars"
        onCommit={(value) => setUiPref("batchMinChars", String(value) as UiPrefValue<"batchMinChars">)}
      />
      <div className="asg-bat-knob">
        <span className="asg-bat-knob-name">
          {t("assign.batch.knob.meaning")}
          <InfoTip text={t("assign.batch.knob.meaningTip")} testId="assign-batch-meaning-tip" />
        </span>
        {isMeaningOn ? meaningGroup : <Tooltip label={t("assign.batch.knob.meaningUnavailable")}>{meaningGroup}</Tooltip>}
      </div>
    </div>
  );
}

interface BatchSliderProps {
  label: string;
  tip: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  testId: string;
  onCommit: (value: number) => void;
}

/** 끄는 동안은 숫자만 바뀌고, 놓거나(포인터 · 글쇠) 칸을 떠날 때 값을 기억한다 - 끌 때마다 목록을 다시 받지 않게 */
function BatchSlider({ label, tip, value, min, max, step, format, testId, onCommit }: BatchSliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft !== value) onCommit(draft);
  };
  return (
    <label className="asg-bat-knob">
      <span className="asg-bat-knob-name">
        {label}
        <InfoTip text={tip} testId={`${testId}-tip`} />
      </span>
      <input
        type="range"
        className="asg-bat-range"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-valuetext={format(shown)}
        data-testid={testId}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <b className="asg-bat-knob-value tabular-nums" data-testid={`${testId}-value`}>{format(shown)}</b>
    </label>
  );
}

