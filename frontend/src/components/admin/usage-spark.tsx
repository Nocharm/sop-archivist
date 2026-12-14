// 관리 > Usage 사람 14칸 작은 막대 - 사람 표와 사람 창이 함께 쓴다(칸마다 날짜 툴팁, 0인 날은 바닥 1px).
"use client";

import { formatCount } from "@/lib/admin-format";
import { useI18n } from "@/lib/i18n";
import { formatShortDay, listLastDays, scaleBars } from "@/lib/usage-model";

const SPARK_HEIGHT = 18; // px - 사람 표 14칸 막대 높이
const SPARK_BAR = 4; // px - 막대 폭
const SPARK_GAP = 2; // px - 막대 사이

interface SparkProps {
  values: readonly number[];
  /** 마지막 칸의 날(오늘) - 칸마다 날짜 툴팁 */
  today: string;
  testId: string;
}

export function Spark({ values, today, testId }: SparkProps) {
  const { t } = useI18n();
  const heights = scaleBars(values, SPARK_HEIGHT);
  const days = listLastDays(today, values.length);
  const width = values.length * (SPARK_BAR + SPARK_GAP) - SPARK_GAP;
  return (
    <svg className="adm-usage-spark" width={width} height={SPARK_HEIGHT} data-testid={testId} aria-hidden>
      {values.map((value, index) => (
        <g key={days[index]} data-tip={t("usage.people.dayTip", { day: formatShortDay(days[index]), n: formatCount(value) })}>
          <rect className="adm-usage-hit" x={index * (SPARK_BAR + SPARK_GAP)} y={0} width={SPARK_BAR + SPARK_GAP} height={SPARK_HEIGHT} />
          {/* 0인 날은 바닥에 1px 자리만 - 빈 칸과 "없음"을 가른다 */}
          <rect className="adm-usage-bar" data-zero={value === 0 ? "" : undefined} x={index * (SPARK_BAR + SPARK_GAP)} y={SPARK_HEIGHT - Math.max(1, heights[index])} width={SPARK_BAR} height={Math.max(1, heights[index])} />
        </g>
      ))}
    </svg>
  );
}
