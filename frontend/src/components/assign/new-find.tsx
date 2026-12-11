// 남은 것 한 칸의 "맞는 As-is" 플라이아웃(설계 §10) - 이 To-be 글에 맞는 As-is 다섯을 거꾸로 찾는다. As-is가 다른 곳으로 잘못 가 있어 남은 문단을 바로잡는 길이다.
// 순위와 근거는 서버가 정한다(GET /to-be-only/{id}/asis). 번호 · 글 · 지금 보낸 곳은 화면이 가진 문단 표와 매핑에서 - As-is Tree의 칩과 같은 글이다.
// 누르거나 1~5면 Send 탭에서 두 쪽이 골라질 뿐, 보내는 것은 사람이다.
"use client";

import { StatusChip } from "@/components/assign/status-chip";
import { Flyout } from "@/components/ui/flyout";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import type { ParagraphState } from "@/lib/api-assign";
import { getAsisCandidates } from "@/lib/api-tobe-only";
import { buildParagraphChip } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { formatParagraphLabelWithDoc, listBodyLines, type ParagraphIndex } from "@/lib/paragraph-model";
import { useLoaded } from "@/lib/use-loaded";

const SKELETONS = 3; // 찾는 동안의 빈 줄 수

/** 붙을 단추의 data-fly 값 */
export function getFindAnchor(paragraphId: number): string {
  return `new-find-${paragraphId}`;
}

interface NewFindProps {
  bundleId: number;
  /** 매핑을 읽은 때의 revision - 바뀌면 다시 찾는다 */
  revision: number;
  paragraphId: number;
  asisIndex: ParagraphIndex;
  tobeIndex: ParagraphIndex;
  states: ReadonlyMap<number, ParagraphState>;
  onPick: (asisId: number) => void;
  onClose: () => void;
}

export function NewFind({ bundleId, revision, paragraphId, asisIndex, tobeIndex, states, onPick, onClose }: NewFindProps) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getAsisCandidates(bundleId, paragraphId, signal), `${paragraphId}@${revision}`);
  // 문단 조작 뒤 다시 읽는 사이에는 없는 문단이 올 수 있다
  const items = (loaded.data?.items ?? []).flatMap((item) => {
    const info = asisIndex.get(item.paragraph_id);
    return info === undefined ? [] : [{ ...item, info }];
  });

  return (
    <Flyout
      anchor={getFindAnchor(paragraphId)}
      title={t("assign.new.find")}
      hint={t("assign.new.findHint")}
      footer={loaded.data === null ? undefined : <span className="ml-auto text-xs text-ink-3">{t(loaded.data.used_meaning ? "assign.new.foundByBoth" : "assign.new.foundByText")}</span>}
      onClose={onClose}
      testId="assign-new-find"
    >
      {({ skipRestore }) => (
        <>
          {loaded.data === null && loaded.error === null && (
            <div className="grid gap-2 p-3" aria-busy="true" data-testid="assign-new-find-loading">
              {Array.from({ length: SKELETONS }, (_, at) => (
                <span key={at} className="sk h-9" aria-hidden />
              ))}
            </div>
          )}
          {loaded.error !== null && <LoadError error={loaded.error} onRetry={loaded.reload} testId="assign-new-find" compact />}
          {loaded.data !== null && loaded.error === null && items.length === 0 && <p className="p-3 text-xs text-ink-3">{t("assign.new.findNone")}</p>}
          {items.map(({ paragraph_id: asisId, basis, info }, at) => {
            const testId = `assign-new-find-item-${at + 1}`;
            const text = listBodyLines(info, false).find((line) => line.is_content)?.text.trim() ?? "";
            return (
              <button
                key={asisId}
                type="button"
                className="fly-item asg-nf"
                data-fly-item=""
                data-fly-n={at + 1}
                data-paragraph={asisId}
                data-testid={testId}
                onClick={() => {
                  skipRestore();
                  onPick(asisId);
                }}
              >
                <kbd aria-hidden>{at + 1}</kbd>
                <span className="asg-nf-b">
                  <span className="asg-nf-t">
                    <b>{formatParagraphLabelWithDoc(asisId, asisIndex)}</b>
                    {info.paragraph.label !== "" && info.paragraph.title}
                    {basis === "meaning" && (
                      <Tooltip label={t("assign.new.byMeaning")}>
                        <span className="asg-nf-m" role="img" aria-label={t("assign.new.byMeaning")} data-kind="meaning">
                          ✦
                        </span>
                      </Tooltip>
                    )}
                  </span>
                  {text !== "" && <span className="asg-nf-x">{text}</span>}
                </span>
                <StatusChip chip={buildParagraphChip(states.get(asisId), undefined, tobeIndex)} testId={`${testId}-sent`} t={t} />
              </button>
            );
          })}
        </>
      )}
    </Flyout>
  );
}
