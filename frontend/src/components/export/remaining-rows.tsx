// Export 남은 일의 묶음 줄 - Assign의 As-is Tree와 같은 줄 부품(ui/tree-row.tsx: 번호 · 글 · 칩 하나 + n)에 오른쪽 "Assign →" / "Write justification →"를 얹는다(D29, 시안 층 5).
// 줄 · 칩 · 어느 묶음인가는 서버가 계산해 보낸 값(남은 일 항목의 paragraphs)이고 여기서 다시 세지 않는다. 두 칸으로 나누는 기준은 lib/export-model.ts splitInHalf.

import { StatusChips } from "@/components/assign/status-chip";
import { TreeDot, TreeRow } from "@/components/ui/tree-row";
import type { UnresolvedItem } from "@/lib/api-export";
import { sortChips, type Chip } from "@/lib/assign-model";
import { buildRemainingModel, splitInHalf, type RemainingRow } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

const buildAssignHref = (bundleId: number, paragraphId: number) => `/bundles/${bundleId}/assign?paragraph=${paragraphId}`;

export function RemainingRows({ bundleId, items, remaining }: { bundleId: number; items: readonly UnresolvedItem[]; remaining: number }) {
  const { t } = useI18n();
  const { rows, moreKeys, shown } = buildRemainingModel(items);
  const counted = items.filter((item) => !item.notice && item.count > 0);
  const [left, right] = splitInHalf(rows);
  const first = rows[0];
  return (
    <div className="exp-remain" data-testid="export-remaining">
      <div className="exp-remain-head">
        <b data-testid="export-remaining-hint">{t("export.remaining.headline", { n: remaining })}</b>
        <span className="exp-remain-kinds">
          {counted.map((item, index) => (
            <span key={item.key} data-testid={`export-remaining-kind-${item.key}`} data-count={item.count}>
              {index > 0 && " · "}
              {t(`export.unresolved.${item.key}`)} {item.count}
            </span>
          ))}
        </span>
        <span className="flex-1" />
        {first !== undefined && (
          <button type="button" className="btn h-[26px] px-3 text-xs" data-testid="export-remaining-go-assign" onClick={() => navigate(buildAssignHref(bundleId, first.paragraph.paragraph_id))}>
            {t("export.remaining.goAssign")}
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <div className="exp-remain-cols">
          <RemainingColumn bundleId={bundleId} rows={left} />
          <RemainingColumn bundleId={bundleId} rows={right} />
        </div>
      )}
      {moreKeys.length > 0 && (
        <p className="exp-remain-more" data-testid="export-remaining-capped">
          {t("export.remaining.capped", { n: shown })}
        </p>
      )}
    </div>
  );
}

function RemainingColumn({ bundleId, rows }: { bundleId: number; rows: readonly RemainingRow[] }) {
  const { t } = useI18n();
  return (
    <div className="exp-remain-col">
      {rows.map(({ paragraph, tones, action }) => {
        const chips: Chip[] = sortChips(tones.map((tone) => ({ tone, label: "", more: 0, inherited: null, isPending: false })));
        const go = () => navigate(buildAssignHref(bundleId, paragraph.paragraph_id));
        return (
          <TreeRow
            key={paragraph.paragraph_id}
            depth={0}
            toggle={<TreeDot />}
            number={paragraph.label}
            text={
              <>
                {paragraph.title}
                {paragraph.doc_no !== "" && <span className="exp-remain-doc"> {paragraph.doc_no}</span>}
              </>
            }
            right={
              <>
                <StatusChips chips={chips} testId={`export-remaining-row-${paragraph.paragraph_id}-chip`} t={t} />
                <button type="button" className="exp-remain-go" data-testid={`export-remaining-go-${paragraph.paragraph_id}`} data-action={action}>
                  {t(action === "justification" ? "export.remaining.justification" : "export.remaining.assign")}
                </button>
              </>
            }
            data-testid={`export-remaining-row-${paragraph.paragraph_id}`}
            data-action={action}
            onClick={go}
          />
        );
      })}
    </div>
  );
}
