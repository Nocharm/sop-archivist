// 관리 > Usage 그림 둘 - 일별 활동 사람 세로 막대(주말 흐림)와 기능별 가로 막대(AI 기능은 AI 색, 꺼진 기능은 빗금 + Off). 막대마다 data-tip(패널의 useDelegatedTip이 띄운다).
// 두 그림은 한 줄에 같은 높이로 선다 - 일별 그림은 칸 높이를 채우고(viewBox를 늘린다), 높이는 기능 그림의 줄 수가 정한다.
"use client";

import { CalendarDays, ChartBar } from "lucide-react";
import { useId } from "react";

import { formatCount, translateOrRaw } from "@/lib/admin-format";
import type { UsageDay, UsageFeature } from "@/lib/api-usage";
import { useI18n } from "@/lib/i18n";
import { formatShortDay, isAiFeature, isWeekend, scaleBars } from "@/lib/usage-model";

const DAILY_PLOT = 100; // viewBox 높이 단위 - 칸 높이에 맞춰 늘어난다(preserveAspectRatio none)
const DAILY_HEADROOM = 4; // viewBox 단위 - 가장 큰 막대 위 여유
const BAR_FILL = 0.7; // 날 한 칸에서 막대가 차지하는 몫 - 나머지는 막대 사이 틈
const FEATURE_ROWS = 8; // 접힌 기능 그림의 줄 수 - 꺼진 기능은 늘 함께 보인다. 늘리면 그림 줄이 높아져 아래 판이 준다(1280x800에서 한 화면)
const OTHER_FEATURE = "other"; // 기능 표에 없는 요청(backend activity/summary.py OTHER_FEATURE)
const OFF_SEGMENT = 16; // % - 꺼진 기능 막대 끝에 붙이는 빗금 길이

interface DailyChartProps {
  daily: readonly UsageDay[];
}

export function DailyChart({ daily }: DailyChartProps) {
  const { t } = useI18n();
  const values = daily.map((day) => day.active_users);
  const heights = scaleBars(values, DAILY_PLOT - DAILY_HEADROOM);
  const slot = 100 / Math.max(1, daily.length);
  const peak = Math.max(0, ...values);
  const first = daily.at(0);
  const last = daily.at(-1);

  return (
    <figure className="adm-usage-card" data-testid="usage-daily">
      <figcaption className="adm-usage-card-head">
        <span className="adm-usage-card-title">
          <CalendarDays size={15} strokeWidth={1.5} aria-hidden />
          {t("usage.daily.title")}
        </span>
        <span className="adm-meta">{t("usage.daily.peak", { n: formatCount(peak) })}</span>
      </figcaption>
      <div className="adm-usage-plot">
      <svg className="adm-usage-daily" viewBox={`0 0 100 ${DAILY_PLOT}`} preserveAspectRatio="none" role="img" aria-label={t("usage.daily.label", { days: daily.length, n: formatCount(peak) })}>
        {daily.map((day, index) => (
          <g key={day.day} data-tip={t("usage.daily.tip", { day: day.day, n: formatCount(day.active_users) })} data-testid={`usage-daily-${day.day}`} data-value={day.active_users}>
            {/* 0인 날도 올리면 툴팁이 뜨게 - 칸 전체 높이의 투명 상자 */}
            <rect className="adm-usage-hit" x={index * slot} y={0} width={slot} height={DAILY_PLOT} />
            <rect
              className="adm-usage-bar"
              data-weekend={isWeekend(day.day) ? "" : undefined}
              x={index * slot + (slot * (1 - BAR_FILL)) / 2}
              y={DAILY_PLOT - heights[index]}
              width={slot * BAR_FILL}
              height={heights[index]}
            />
          </g>
        ))}
        {/* 늘린 viewBox에서도 1px - 선 굵기는 늘리지 않는다 */}
        <line className="adm-usage-base" x1="0" x2="100" y1={DAILY_PLOT} y2={DAILY_PLOT} vectorEffect="non-scaling-stroke" />
      </svg>
      </div>
      {first && last && (
        <div className="adm-usage-axis" aria-hidden>
          <span>{formatShortDay(first.day)}</span>
          <span>{formatShortDay(last.day)}</span>
        </div>
      )}
    </figure>
  );
}

interface FeatureChartProps {
  features: readonly UsageFeature[];
  /** 모두 보기 - 패널이 쥔다(펴면 한 화면 틀을 풀고 아래로 늘어난다) */
  isAll: boolean;
  onToggleAll: () => void;
}

/** 접힌 동안 보일 줄 - 많은 순(기타는 맨 아래) FEATURE_ROWS개와 꺼진 기능(0이어도 "꺼짐"이 보이게) */
function pickShownFeatures(features: readonly UsageFeature[], isAll: boolean): readonly UsageFeature[] {
  const named = features.filter((feature) => feature.key !== OTHER_FEATURE);
  const other = features.filter((feature) => feature.key === OTHER_FEATURE);
  if (isAll) return [...named, ...other];
  return [...named.filter((feature, index) => index < FEATURE_ROWS - other.length || feature.is_off), ...other];
}

export function FeatureChart({ features, isAll, onToggleAll }: FeatureChartProps) {
  const { t } = useI18n();
  // useId의 글자(«» 등)는 url(#…) 안에서 깨질 수 있어 글자 · 숫자만 남긴다
  const hatchId = `usage-hatch-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  // 이름 있는 기능을 견주는 그림이다 - 막대 기준에서 기타를 빼고, 기타는 맨 아래에 수만 적는다(가장 많아 다른 막대가 다 눌렸다)
  const max = Math.max(0, ...features.filter((feature) => feature.key !== OTHER_FEATURE).map((feature) => feature.count));
  const shown = pickShownFeatures(features, isAll);
  const hiddenCount = features.length - shown.length;

  return (
    <figure className="adm-usage-card" data-testid="usage-features">
      <figcaption className="adm-usage-card-head">
        <span className="adm-usage-card-title">
          <ChartBar size={15} strokeWidth={1.5} aria-hidden />
          {t("usage.features.title")}
        </span>
      </figcaption>
      {features.length === 0 ? (
        <p className="adm-note" data-testid="usage-features-empty">
          {t("usage.features.empty")}
        </p>
      ) : (
        <div className="adm-usage-hbars">
          {/* 빗금 무늬 한 벌 - 줄마다의 svg가 이 id를 가리킨다 */}
          <svg width="0" height="0" className="adm-usage-defs" aria-hidden>
            <defs>
              <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect className="adm-usage-hatch-bg" width="6" height="6" />
                <line className="adm-usage-hatch-line" x1="0" y1="0" x2="0" y2="6" />
              </pattern>
            </defs>
          </svg>
          {shown.map((feature) => {
            const name = translateOrRaw(t, `usage.feature.${feature.key}`, feature.key);
            const width = max === 0 || feature.count === 0 || feature.key === OTHER_FEATURE ? 0 : Math.max(0.5, (feature.count / max) * 100);
            const offStart = Math.min(width, 100 - OFF_SEGMENT);
            const tip = feature.is_off ? t("usage.features.tipOff", { name, n: formatCount(feature.count) }) : t("usage.features.tip", { name, n: formatCount(feature.count) });
            return (
              <div key={feature.key} className="adm-usage-hrow" data-tip={tip} data-testid={`usage-feature-${feature.key}`} data-off={feature.is_off ? "" : undefined}>
                <span className="adm-usage-hlabel">{name}</span>
                <svg className="adm-usage-htrack" width="100%" height="12" aria-hidden>
                  <rect className="adm-usage-track" width="100%" height="12" />
                  {width > 0 && <rect className="adm-usage-bar" data-ai={isAiFeature(feature.key) ? "" : undefined} width={`${width}%`} height="12" />}
                  {feature.is_off && <rect x={`${offStart}%`} width={`${OFF_SEGMENT}%`} height="12" fill={`url(#${hatchId})`} />}
                </svg>
                <span className="adm-usage-hvalue">
                  {feature.is_off ? (
                    <>
                      {feature.count > 0 && `${formatCount(feature.count)} · `}
                      <span className="adm-usage-off">{t("usage.features.off")}</span>
                    </>
                  ) : (
                    formatCount(feature.count)
                  )}
                </span>
              </div>
            );
          })}
          {(hiddenCount > 0 || isAll) && features.length > FEATURE_ROWS && (
            <button type="button" className="adm-link adm-usage-more" data-testid="usage-features-more" aria-expanded={isAll} onClick={onToggleAll}>
              {isAll ? t("usage.features.fewer") : t("usage.features.all", { n: features.length })}
            </button>
          )}
        </div>
      )}
    </figure>
  );
}
