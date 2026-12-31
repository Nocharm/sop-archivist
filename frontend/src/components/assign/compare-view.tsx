// 한 행의 비교(글쓰기 창의 왼쪽) - 어느 문서에도 없는 줄이 맨 앞, 그다음 문서마다 번호 · 제목 한 번과 그 안의 자리들(맺은 문단 한 줄씩 ~ 바뀜 · + 더함 · − 빠짐), 빠진 글 빨강 취소선 · 더한 글 초록.
// 오른쪽에서 따로 쓰는 중인 자리(activeCard)는 테를 두르고 보이게 민다(사용자 결정 2026-12-30).
// 큰 문단에서도 바뀐 것만 보이게 처음엔 바뀐 줄의 바뀐 곳 둘레만, All lines면 온 글에 이어진 같은 줄을 접어서(사용자 결정 2026-12-11 "비교는 좀더 압축").
// 줄과 조각은 서버가 계산한다(넣는 Change summary와 같은 계산, G15).
"use client";

import { useState } from "react";

import { DocName } from "@/components/assign/doc-name";
import { Segments } from "@/components/assign/text-block";
import { LoadError } from "@/components/ui/load-error";
import type { CompareLine, MappingCompare } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { groupPlaces, type PlaceLabel } from "@/lib/place-label";
import { listCompareItems } from "@/lib/row-card-model";
import type { Loaded } from "@/lib/use-loaded";

const MARKS: Record<CompareLine["kind"], string> = { changed: "~", added: "+", removed: "−", same: "" };
const COUNT_KINDS = ["changed", "added", "removed", "same"] as const;

/** 줄들 - 접은 같은 줄은 눌러 편다 */
function CompareRows({ lines, showAll, testId }: { lines: readonly CompareLine[]; showAll: boolean; testId: string }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const items = listCompareItems(lines, showAll, opened);
  if (items.length === 0) return <p className="cmp-none">{t(lines.length === 0 ? "assign.compare.empty" : "assign.compare.noChange")}</p>;
  return items.map((item) =>
    item.type === "fold" ? (
      <button key={item.at} type="button" className="cmp-fold" data-testid={`${testId}-fold-${item.at}`} onClick={() => setOpened(new Set(opened).add(item.at))}>
        {t("assign.compare.sameLines", { n: item.n })}
      </button>
    ) : (
      <div key={item.at} className="cmp-row" data-kind={item.kind} data-testid={`${testId}-row-${item.at}`}>
        <span className="cmp-mark" aria-label={t(`assign.compare.kind.${item.kind}`)}>
          {MARKS[item.kind]}
        </span>
        <p>
          <Segments segments={item.segments} />
        </p>
      </div>
    ),
  );
}

interface CompareViewProps {
  loaded: Loaded<MappingCompare>;
  /** 창이 쓰는 To-be - 결과 표를 To-be마다 한 행으로 두었으면 그 하나 */
  places: readonly PlaceLabel[];
  /** 오른쪽에서 쓰고 있는 자리 - 없으면 null */
  activeCard?: number | null;
  testId: string;
}

const revealActive = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });

export function CompareView({ loaded, places, activeCard = null, testId }: CompareViewProps) {
  const { t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  if (loaded.data === null) {
    if (loaded.error !== null) return <LoadError error={loaded.error} onRetry={loaded.reload} testId={testId} compact />;
    return <span className="sk m-3 h-12" aria-hidden data-testid={`${testId}-loading`} />;
  }
  const { missing } = loaded.data;
  const { places: compared } = loaded.data;
  const found = places.filter((label) => compared.some((item) => item.card_id === label.cardId));

  function renderPlace(label: PlaceLabel) {
    const compare = compared.find((item) => item.card_id === label.cardId);
    if (compare === undefined) return null;
    const id = found.length === 1 ? testId : `${testId}-${label.cardId}`;
    const isActive = activeCard === label.cardId;
    return (
      <section key={label.cardId} ref={isActive ? revealActive : undefined} className="cmp-g" aria-label={label.path} data-active={isActive ? "" : undefined} data-testid={`${testId}-place-${label.cardId}`}>
        <h5 className="cmp-gh">
          {label.step !== "" && <span className="edw-step">{label.step}</span>}
          <span className="asg-ellipsis">{label.title}</span>
          <span className="cmp-counts" data-testid={`${id}-counts`}>
            {COUNT_KINDS.filter((kind) => compare.counts[kind] > 0).map((kind) => (
              <span key={kind} data-kind={kind}>
                {t(`assign.compare.count.${kind}`, { n: compare.counts[kind] })}
              </span>
            ))}
          </span>
        </h5>
        {(compare.lines.length > 0 || compare.elsewhere === 0) && <CompareRows lines={compare.lines} showAll={showAll} testId={id} />}
        {compare.elsewhere > 0 && <p className="cmp-none">{t("assign.compare.elsewhere", { n: compare.elsewhere })}</p>}
      </section>
    );
  }

  return (
    <div className="cmp" data-testid={testId}>
      <div className="cmp-head">
        <h3>{t("assign.compare.title")}</h3>
        <div className="view-seg cmp-seg" role="group" aria-label={t("assign.compare.show")}>
          <button type="button" aria-pressed={!showAll} data-testid={`${testId}-changed-only`} onClick={() => setShowAll(false)}>
            {t("assign.compare.changedOnly")}
          </button>
          <button type="button" aria-pressed={showAll} data-testid={`${testId}-all`} onClick={() => setShowAll(true)}>
            {t("assign.compare.allLines")}
          </button>
        </div>
      </div>
      {missing.length > 0 && (
        <section className="cmp-g" data-missing="" data-testid={`${testId}-missing`}>
          <h4 className="cmp-gh">
            <b>{t("assign.compare.missing")}</b>
            <span className="cmp-counts">
              <span data-kind="removed">{t("assign.compare.count.removed", { n: missing.length })}</span>
            </span>
          </h4>
          <CompareRows lines={missing} showAll={showAll} testId={`${testId}-missing`} />
        </section>
      )}
      {groupPlaces(found).map((doc) => (
        <div key={doc.places[0].cardId} className="cmp-doc">
          <h4>
            <DocName docNo={doc.docNo} title={doc.docTitle} />
          </h4>
          {doc.places.map(renderPlace)}
        </div>
      ))}
    </div>
  );
}
