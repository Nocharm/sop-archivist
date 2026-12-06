// 관리 > 정답표 씨앗 - 씨앗 묶음 만들기 · 목록 · 지우기와 정답표 가져오기(`reference.manage`, N13-R1 · R3). 씨앗 묶음은 보통 묶음과 같아
// 문서는 그 묶음의 Documents 화면에서 올리고, 가져온 뒤 배정 화면에서 고칠 수 있다. 정답표는 고르는 순간 읽어 두고(K3) 미리보기 창을 연다.
"use client";

import { Database, FileUp, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { SeedImportModal, type PickedSheet } from "@/components/admin/seed-import-modal";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { MorphButton } from "@/components/ui/morph-button";
import { Select } from "@/components/ui/select";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { listBundles } from "@/lib/api-bundles";
import { createSeed, deleteSeed, listSeeds, previewSeedSheet, type SeedBundle } from "@/lib/api-seeds";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";

const XLSX_ACCEPT = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const TITLE_MAX = 200; // 가져오기 제목의 글자 수 상한 - 서버 SeedTitle(max_length=200)과 같다. 서버만 바꾸면 긴 제목이 서버에서 거절된다
type LangChoice = "" | "ko" | "en";

export function SeedsPanel() {
  const { t } = useI18n();
  // 묶음 읽기 권한은 구성원 · bundle.admin이라(아니면 404) 묶음 목록(GET /bundles)에 든 씨앗만 링크로 연다
  const loaded = useLoaded(async (signal) => {
    // 묶음 목록을 못 읽어도 Seed 목록은 그린다 - 그때는 링크를 모두 두고 못 여는 묶음은 서버가 404로 막는다(openableIds null)
    const [list, bundles] = await Promise.all([listSeeds(signal), listBundles().catch(() => null)]);
    return { seeds: list.seeds, openableIds: bundles === null ? null : new Set(bundles.map((bundle) => bundle.id)) };
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [lang, setLang] = useState<LangChoice>("");
  const [isCreating, setIsCreating] = useState(false);
  // 파일을 고르려는 씨앗 묶음 - 숨은 파일 칸 하나를 줄마다 함께 쓴다
  const [target, setTarget] = useState<SeedBundle | null>(null);
  const [picked, setPicked] = useState<{ seed: SeedBundle; sheet: PickedSheet } | null>(null);
  const [isReading, setIsReading] = useState(false);
  // 지우기는 확인 창을 거친다 - 운영에서는 실사례 문서 · 매핑 · 예시가 묶음째 지워진다
  const [pendingDelete, setPendingDelete] = useState<SeedBundle | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const seeds = loaded.data?.seeds ?? null;

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (title.trim() === "" || lang === "" || isCreating) return;
    setIsCreating(true);
    try {
      await createSeed({ title: title.trim(), output_lang: lang });
      setTitle("");
      setLang("");
      showToast(t("admin.seeds.created"));
      loaded.reload();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsCreating(false);
    }
  }

  async function remove(seed: SeedBundle) {
    setIsDeleting(true);
    try {
      await deleteSeed(seed.id, seed.revision);
      showToast(t("admin.seeds.deleted"));
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsDeleting(false);
      setPendingDelete(null);
      loaded.reload();
    }
  }

  function pickSheet(seed: SeedBundle) {
    setTarget(seed);
    inputRef.current?.click();
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || target === null) return;
    setIsReading(true);
    try {
      const bytes = await file.arrayBuffer(); // 고른 자리에서 바로 읽는다(K3) - 가져오기도 이 바이트를 다시 보낸다
      const preview = await previewSeedSheet(target.id, { bytes, fileName: file.name });
      setPicked({ seed: target, sheet: { bytes, fileName: file.name, preview } });
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsReading(false);
    }
  }

  const columns: DataColumn<SeedBundle>[] = [
    {
      key: "bundle",
      header: t("admin.seeds.colBundle"),
      card: "title",
      grow: true,
      minWidth: 220,
      cell: (seed) =>
        loaded.data?.openableIds?.has(seed.id) === false ? (
          <span className="grid" data-testid={`seeds-row-${seed.id}-closed`}>
            <span className="font-mono text-xs text-ink-3">{seed.code}</span>
            <span className="break-words">{seed.title}</span>
            <span className="text-xs text-ink-3">{t("admin.seeds.notMember")}</span>
          </span>
        ) : (
          <Link href={`/bundles/${seed.id}`} className="grid hover:underline" data-testid={`seeds-row-${seed.id}-open`}>
            <span className="font-mono text-xs text-ink-3">{seed.code}</span>
            <span className="break-words">{seed.title}</span>
          </Link>
        ),
    },
    { key: "lang", header: t("bundles.field.outputLang"), nowrap: true, cell: (seed) => t(`bundles.lang.${seed.output_lang}`) },
    {
      key: "docs",
      header: t("admin.seeds.colDocs"),
      nowrap: true,
      cell: (seed) => <span className="tabular-nums" data-testid={`seeds-row-${seed.id}-docs`}>{t("admin.seeds.docs", { asis: seed.n_asis_docs, tobe: seed.n_tobe_docs })}</span>,
    },
    {
      key: "import",
      header: t("admin.seeds.colImport"),
      grow: true,
      minWidth: 200,
      cell: (seed) => {
        const last = seed.imports[0];
        if (last === undefined) return <span className="text-ink-3">{t("admin.seeds.never")}</span>;
        return (
          <span className="grid text-xs" data-testid={`seeds-row-${seed.id}-last-import`} data-matched={last.matched}>
            <span>{t("admin.seeds.importSummary", { matched: last.matched, rows: last.rows })}</span>
            <span className="break-all text-ink-3">
              {last.file_name} · {formatKst(last.imported_at)}
            </span>
          </span>
        );
      },
    },
    { key: "examples", header: t("admin.seeds.colExamples"), align: "end", nowrap: true, cell: (seed) => <span className="tabular-nums" data-testid={`seeds-row-${seed.id}-examples`}>{seed.n_examples}</span> },
    {
      key: "actions",
      header: "",
      nowrap: true,
      card: "actions",
      cell: (seed) => (
        <span className="inline-flex items-center gap-1">
          <button type="button" className="btn" data-testid={`seeds-row-${seed.id}-import`} disabled={isReading} onClick={() => pickSheet(seed)}>
            <FileUp size={14} strokeWidth={1.5} aria-hidden />
            {t("admin.seeds.import")}
          </button>
          <MorphButton icon={Trash2} label={t("admin.seeds.delete")} tone="danger" testId={`seeds-row-${seed.id}-delete`} onClick={() => setPendingDelete(seed)} />
        </span>
      ),
    },
  ];

  return (
    <section data-testid="seeds-panel" className="space-y-4">
      <PanelTitle title={t("admin.tab.seeds")} info={t("admin.seeds.hint")} testId="seeds-info" />
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void handleCreate(event)} data-testid="seeds-new-form">
        <input
          className="asg-field w-72"
          data-testid="seeds-new-title"
          aria-label={t("admin.seeds.titlePlaceholder")}
          placeholder={t("admin.seeds.titlePlaceholder")}
          maxLength={TITLE_MAX}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Select<LangChoice>
          testId="seeds-new-lang"
          ariaLabel={t("bundles.field.outputLang")}
          size="sm"
          value={lang}
          options={[
            { value: "", label: t("admin.seeds.pickLang"), disabled: true },
            { value: "ko", label: t("bundles.lang.ko") },
            { value: "en", label: t("bundles.lang.en") },
          ]}
          onChange={setLang}
        />
        <button type="submit" className="btn" data-testid="seeds-new-submit" disabled={title.trim() === "" || lang === "" || isCreating}>
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.seeds.create")}
        </button>
      </form>
      <input ref={inputRef} type="file" accept={XLSX_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden data-testid="seeds-file" onChange={(event) => void handleFile(event)} />
      {loaded.error !== null && (
        <InlineNotice testId="seeds-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {seeds !== null && seeds.length === 0 && <EmptyState icon={Database} testId="seeds-empty" title={t("admin.seeds.empty")} body={t("admin.seeds.emptyBody")} compact />}
      {(seeds === null || seeds.length > 0) && loaded.error === null && (
        <DataList view="table" rows={seeds} columns={columns} getRowKey={(seed) => seed.id} testId="seeds-table" rowTestId={(seed) => `seeds-row-${seed.id}`} framed />
      )}
      {pendingDelete !== null && (
        <ConfirmModal
          title={t("admin.seeds.deleteTitle")}
          target={`${pendingDelete.code} · ${pendingDelete.title}`}
          summary={t("admin.seeds.deleteSummary", {
            asis: pendingDelete.n_asis_docs, tobe: pendingDelete.n_tobe_docs, mappings: pendingDelete.n_mappings, examples: pendingDelete.n_examples,
          })}
          confirmLabel={t("admin.seeds.delete")}
          confirmIcon={Trash2}
          danger
          busy={isDeleting}
          testId="seeds-delete-confirm"
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => setPendingDelete(null)}
        />
      )}
      {picked !== null && <SeedImportModal seed={picked.seed} sheet={picked.sheet} onClose={() => setPicked(null)} onImported={() => loaded.reload()} />}
    </section>
  );
}
