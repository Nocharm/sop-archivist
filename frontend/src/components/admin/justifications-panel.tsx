// 관리 > 사유 목록 - 배정 화면에서 매핑 행에 덧붙인 사유의 공용 목록. 글을 고치거나 목록에서 끈다(`reference.manage`).
// 고치거나 꺼도 이미 저장된 매핑의 사유 글은 바뀌지 않는다 - 고르는 목록만 바뀐다.
"use client";

import { MessageSquareText } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { Checkbox } from "@/components/ui/checkbox";
import { CommitInput } from "@/components/ui/commit-input";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { JUSTIFICATION_EXTRA_MAX, listAdminPhrases, updateAdminPhrase, type AdminPhrase } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";

export function JustificationsPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listAdminPhrases(signal));
  // 고친 행은 다시 읽지 않고 응답으로 바꾼다 - 다시 읽으면 줄 차례가 바뀌어 고치던 줄이 달아난다
  const [edited, setEdited] = useState<ReadonlyMap<number, AdminPhrase>>(new Map());
  const phrases = loaded.data?.phrases.map((phrase) => edited.get(phrase.id) ?? phrase) ?? null;

  async function save(phrase: AdminPhrase, change: { text?: string; active?: boolean }): Promise<boolean> {
    try {
      const out = await updateAdminPhrase(phrase.id, change);
      setEdited((prev) => new Map(prev).set(out.id, out));
      showToast(t("admin.justifications.saved"));
      return true;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return false;
    }
  }

  const columns: DataColumn<AdminPhrase>[] = [
    {
      key: "text",
      header: t("admin.justifications.colText"),
      card: "title",
      grow: true,
      minWidth: 280,
      cell: (phrase) => (
        <CommitInput
          value={phrase.text}
          testId={`justifications-row-${phrase.id}-text`}
          className="asg-field w-full"
          ariaLabel={t("admin.justifications.colText")}
          maxLength={JUSTIFICATION_EXTRA_MAX}
          onCommit={(text) => save(phrase, { text })}
        />
      ),
    },
    { key: "lang", header: t("admin.justifications.colLang"), nowrap: true, cell: (phrase) => t(`bundles.lang.${phrase.lang}`) },
    { key: "used", header: t("admin.justifications.colUsed"), align: "end", nowrap: true, cell: (phrase) => <span className="tabular-nums">{phrase.use_count}</span> },
    { key: "last", header: t("admin.justifications.colLast"), nowrap: true, cell: (phrase) => <span className="tabular-nums text-ink-2">{formatKst(phrase.last_used_at)}</span> },
    { key: "by", header: t("admin.justifications.colBy"), nowrap: true, cell: (phrase) => <span className="font-mono text-xs text-ink-2">{phrase.created_by}</span> },
    {
      key: "active",
      header: t("admin.justifications.colActive"),
      nowrap: true,
      cell: (phrase) => (
        <Checkbox checked={phrase.active} testId={`justifications-row-${phrase.id}-active`} ariaLabel={t("admin.justifications.colActive")} onChange={(active) => void save(phrase, { active })} />
      ),
    },
  ];

  return (
    <section data-testid="justifications-panel" className="space-y-4">
      <PanelTitle title={t("admin.tab.justifications")} info={t("admin.justifications.hint")} testId="justifications-info" />
      {loaded.error !== null && (
        <InlineNotice testId="justifications-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {phrases !== null && phrases.length === 0 && <EmptyState icon={MessageSquareText} testId="justifications-empty" title={t("admin.justifications.empty")} body={t("admin.justifications.emptyBody")} compact />}
      {(phrases === null || phrases.length > 0) && loaded.error === null && (
        <DataList view="table" rows={phrases} columns={columns} getRowKey={(phrase) => phrase.id} testId="justifications-table" rowTestId={(phrase) => `justifications-row-${phrase.id}`} framed />
      )}
    </section>
  );
}
