// 관리 > 같은 글 제외 문구 - '같은 글' 제안에서 뺄 문구("해당 없음" · "Not applicable")를 보고, 더하고, 뺀다(F6, 사용자 결정 D6).
// 문구는 서버가 정규화해 담는다(번호 · 글머리 · 공백 · 끝 마침표 · 대소문자를 뗀 꼴) - 목록에는 그 꼴이 보인다. 짧은 글(4자 이하)과 숫자 · 기호뿐인 글은 목록 없이도 늘 빠진다.
"use client";

import { ListX, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { PanelTitle } from "@/components/admin/panel-title";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { MorphButton } from "@/components/ui/morph-button";
import { BusyLabel } from "@/components/ui/motion";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { addStopPhrase, listStopPhrases, removeStopPhrase, type StopPhrase } from "@/lib/api-manage";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useLoaded } from "@/lib/use-loaded";

// 백엔드 sop_stop_phrases.MAX_PHRASE_CHARS와 같은 값이어야 한다 - 넘기면 422로 돌아온다
const PHRASE_MAX = 200;

export function IdentityStopPhrasesPanel() {
  const { t } = useI18n();
  const { data, error, isLoading, reload } = useLoaded(listStopPhrases);
  const showSkeleton = useDelayedFlag(isLoading && data === null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    const phrase = draft.trim();
    if (phrase === "" || adding) return;
    setAdding(true);
    try {
      const added = await addStopPhrase(phrase);
      showToast(t("stopPhrases.added", { phrase: added.phrase }));
      setDraft("");
      reload();
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
    } finally {
      setAdding(false);
    }
  }

  async function remove(item: StopPhrase) {
    setRemoving(item.id);
    try {
      await removeStopPhrase(item.id);
      showToast(t("stopPhrases.removed", { phrase: item.phrase }));
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
    } finally {
      setRemoving(null);
      // 실패해도 다시 읽는다 - 다른 관리자가 먼저 뺀 문구(404)가 목록에서 사라진다
      reload();
    }
  }

  const columns: DataColumn<StopPhrase>[] = [
    { key: "phrase", header: t("stopPhrases.colPhrase"), card: "title", grow: true, minWidth: 200, cell: (item) => <span className="break-words">{item.phrase}</span> },
    { key: "by", header: t("stopPhrases.colBy"), nowrap: true, cell: (item) => item.created_by },
    { key: "at", header: t("stopPhrases.colAt"), nowrap: true, cell: (item) => <span className="tabular-nums text-ink-2">{formatKst(item.created_at)}</span> },
    {
      key: "actions",
      header: <span className="sr-only">{t("stopPhrases.remove")}</span>,
      card: "actions",
      align: "end",
      cell: (item) => <MorphButton icon={Trash2} label={t("stopPhrases.remove")} tone="danger" testId={`stop-phrase-remove-${item.id}`} disabled={removing !== null} onClick={() => void remove(item)} />,
    },
  ];

  return (
    <section data-testid="admin-stop-phrases" className="space-y-4">
      <PanelTitle title={t("admin.tab.phrases")} info={t("stopPhrases.intro")} testId="stop-phrases-info" />
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void add(event)}>
        <label className="flex h-8 min-w-[260px] max-w-[480px] flex-1 items-center gap-2 rounded-md border border-line-2 bg-surface px-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
          <input
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none focus-visible:outline-none"
            placeholder={t("stopPhrases.placeholder")}
            aria-label={t("stopPhrases.placeholder")}
            value={draft}
            maxLength={PHRASE_MAX}
            disabled={adding}
            data-testid="stop-phrase-input"
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button type="submit" className="btn pri" data-testid="stop-phrase-add" disabled={adding || draft.trim() === ""}>
          <BusyLabel busy={adding} label={t("stopPhrases.add")} icon={<Plus size={14} strokeWidth={1.5} aria-hidden />} />
        </button>
      </form>
      {error !== null && data === null ? (
        <LoadError error={error} onRetry={reload} testId="admin-stop-phrases" compact />
      ) : data !== null && data.length === 0 ? (
        <EmptyState icon={ListX} testId="stop-phrases-empty" title={t("stopPhrases.empty")} compact />
      ) : (
        <DataList
          view="table"
          rows={data}
          columns={columns}
          getRowKey={(item) => item.id}
          testId="stop-phrases-list"
          rowTestId={(item) => `stop-phrase-${item.id}`}
          showSkeleton={showSkeleton}
          skeletonRows={4}
          framed
        />
      )}
    </section>
  );
}
