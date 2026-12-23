// 관리 > Pick lists - 배정 화면의 Change summary · Justification에서 고르는 문구를 관리자가 정한다(`reference.manage`, 사용자 결정 2026-12-10). 갈래 둘이 같은 꼴이다:
// 위 표는 목록에 든 문구(고치기 · 끄기), 아래 표는 사람들이 직접 쓴 글 가운데 아직 목록에 없는 것 - Add to list로 올린다. 새 글은 저절로 목록에 들지 않는다.
// 고치거나 꺼도 이미 저장된 행의 글은 바뀌지 않는다. `__`는 고른 뒤 채울 빈칸이다.
"use client";

import { Check, ListChecks, ListPlus, PenLine, Plus, X } from "lucide-react";
import { useState } from "react";

import { PanelTitle } from "@/components/admin/panel-title";
import { PickText } from "@/components/assign/pick-flyout";
import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { Checkbox } from "@/components/ui/checkbox";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { ShowMore } from "@/components/ui/show-more";
import { showToast } from "@/components/ui/toast";
import { createAdminPick, listAdminPicks, PICK_FIELDS, updateAdminPick, type AdminPick, type PickField, type TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";

const PICK_MAX = 1000; // 문구 글자 상한 - backend app/sop/pick_lists.py MAX_PICK_CHARS와 같다

/** 열린 창 - pick이 null이면 새 문구 */
interface PickForm {
  pick: AdminPick | null;
}

export function PickListsPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listAdminPicks(signal));
  const [field, setField] = useState<PickField>("change_summary");
  const [form, setForm] = useState<PickForm | null>(null);
  // 고친 줄 · 새 줄은 다시 읽지 않고 응답으로 바꾼다 - 다시 읽으면 줄 차례가 바뀌어 보던 줄이 달아난다
  const [changed, setChanged] = useState<ReadonlyMap<number, AdminPick>>(new Map());
  const known = loaded.data?.items ?? null;
  const items = known === null ? null : [...known.map((item) => changed.get(item.id) ?? item), ...[...changed.values()].filter((item) => !known.some((other) => other.id === item.id))].filter((item) => item.field === field);
  const listed = items?.filter((item) => item.listed) ?? null;
  const written = items?.filter((item) => !item.listed && item.active) ?? [];

  async function apply(request: Promise<AdminPick>, message: string): Promise<boolean> {
    try {
      const out = await request;
      setChanged((prev) => new Map(prev).set(out.id, out));
      showToast(message);
      return true;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return false;
    }
  }

  const textColumn: DataColumn<AdminPick> = {
    key: "text",
    header: t("admin.picklists.colText"),
    card: "title",
    grow: true,
    minWidth: 280,
    // 문구는 관리자가 읽고 고르는 글 - 세 줄 + 더 보기
    cell: (item) => (
      <ShowMore lines={3}>
        <span className="whitespace-pre-line" data-testid={`picklists-row-${item.id}-text`}>
          <PickText text={item.text} />
        </span>
      </ShowMore>
    ),
  };
  const langColumn: DataColumn<AdminPick> = { key: "lang", header: t("admin.picklists.colLang"), nowrap: true, cell: (item) => t(`bundles.lang.${item.lang}`) };
  const usedColumn: DataColumn<AdminPick> = { key: "used", header: t("admin.picklists.colUsed"), align: "end", nowrap: true, cell: (item) => <span className="tabular-nums">{item.use_count}</span> };
  const listColumns: DataColumn<AdminPick>[] = [
    textColumn,
    langColumn,
    usedColumn,
    {
      key: "active",
      header: t("admin.picklists.colActive"),
      nowrap: true,
      cell: (item) => <Checkbox checked={item.active} testId={`picklists-row-${item.id}-active`} ariaLabel={t("admin.picklists.colActive")} onChange={(active) => void apply(updateAdminPick(item.id, { active }), t("admin.picklists.saved"))} />,
    },
    {
      key: "edit",
      header: "",
      align: "end",
      nowrap: true,
      cell: (item) => (
        <button type="button" className="btn" data-testid={`picklists-row-${item.id}-edit`} onClick={() => setForm({ pick: item })}>
          <PenLine size={14} strokeWidth={1.5} aria-hidden />
          {t("assign.card.edit")}
        </button>
      ),
    },
  ];
  const writtenColumns: DataColumn<AdminPick>[] = [
    textColumn,
    langColumn,
    usedColumn,
    { key: "by", header: t("admin.picklists.colBy"), nowrap: true, cell: (item) => <span className="font-mono text-xs text-ink-2">{item.created_by}</span> },
    {
      key: "add",
      header: "",
      align: "end",
      nowrap: true,
      cell: (item) => (
        <button type="button" className="btn" data-testid={`picklists-row-${item.id}-add`} onClick={() => void apply(updateAdminPick(item.id, { listed: true }), t("admin.picklists.added"))}>
          <ListPlus size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.picklists.addToList")}
        </button>
      ),
    },
  ];

  return (
    <section data-testid="picklists-panel" className="space-y-4">
      <PanelTitle title={t("admin.tab.picklists")} info={t("admin.picklists.hint")} testId="picklists-info" />
      <div className="adm-picktabs">
        <div role="tablist" aria-label={t("admin.tab.picklists")}>
          {PICK_FIELDS.map((key) => (
            <button key={key} type="button" role="tab" aria-selected={field === key} data-testid={`picklists-tab-${key}`} onClick={() => setField(key)}>
              {t(key === "change_summary" ? "assign.card.summary" : "assign.extra.title")}
            </button>
          ))}
        </div>
        <button type="button" className="btn pri" data-testid="picklists-add" onClick={() => setForm({ pick: null })}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t("admin.picklists.add")}
        </button>
      </div>
      {loaded.error !== null && (
        <InlineNotice testId="picklists-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {listed !== null && listed.length === 0 && <EmptyState icon={ListChecks} testId="picklists-empty" title={t("admin.picklists.empty")} body={t("admin.picklists.emptyBody")} compact />}
      {(listed === null || listed.length > 0) && loaded.error === null && (
        <DataList view="table" rows={listed} columns={listColumns} getRowKey={(item) => item.id} testId="picklists-table" rowTestId={(item) => `picklists-row-${item.id}`} framed />
      )}
      {written.length > 0 && (
        <div className="space-y-3 pt-4" data-testid="picklists-written">
          <h3 className="text-sm font-semibold text-ink">
            {t("admin.picklists.written")} <span className="font-normal text-ink-3 tabular-nums">{written.length}</span>
          </h3>
          <DataList view="table" rows={written} columns={writtenColumns} getRowKey={(item) => item.id} testId="picklists-written-table" rowTestId={(item) => `picklists-row-${item.id}`} framed />
        </div>
      )}
      {form !== null && (
        <PickFormDialog
          pick={form.pick}
          onClose={() => setForm(null)}
          onSave={async (text, lang) => {
            const request = form.pick === null ? createAdminPick({ field, text, lang }) : updateAdminPick(form.pick.id, { text });
            if (await apply(request, t(form.pick === null ? "admin.picklists.added" : "admin.picklists.saved"))) setForm(null);
          }}
        />
      )}
    </section>
  );
}

interface PickFormDialogProps {
  pick: AdminPick | null;
  onSave: (text: string, lang: TextLang) => Promise<void>;
  onClose: () => void;
}

function PickFormDialog({ pick, onSave, onClose }: PickFormDialogProps) {
  const { t } = useI18n();
  const [text, setText] = useState(pick?.text ?? "");
  const [lang, setLang] = useState<TextLang>(pick?.lang ?? "en");
  const [isBusy, setBusy] = useState(false);
  const guard = useDiscardGuard(text !== (pick?.text ?? ""), onClose);

  async function save() {
    setBusy(true);
    await onSave(text.trim(), lang);
    setBusy(false);
  }

  return (
    <>
      <Modal
        title={t(pick === null ? "admin.picklists.add" : "admin.picklists.edit")}
        size="lg"
        testId="picklists-form"
        isBusy={isBusy}
        onClose={guard.requestClose}
        footer={
          <>
            <button type="button" className="btn" disabled={isBusy} data-testid="picklists-form-cancel" onClick={guard.requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
              {t("common.cancel")}
            </button>
            <button type="button" className="btn pri" disabled={isBusy || text.trim() === ""} data-testid="picklists-form-save" onClick={() => void save()}>
              <Check size={16} strokeWidth={1.5} aria-hidden />
              {t("common.save")}
            </button>
          </>
        }
      >
        <label className="grid gap-1 text-[13px] text-ink-2">
          {t("admin.picklists.colText")}
          <textarea className="asg-field edt-area" rows={4} maxLength={PICK_MAX} value={text} autoFocus data-testid="picklists-form-text" onChange={(event) => setText(event.target.value)} />
        </label>
        <p className="text-xs text-ink-3">{t("admin.picklists.blankHint")}</p>
        {pick === null && (
          <Select
            testId="picklists-form-lang"
            ariaLabel={t("admin.picklists.colLang")}
            value={lang}
            options={[
              { value: "en", label: t("bundles.lang.en") },
              { value: "ko", label: t("bundles.lang.ko") },
            ]}
            onChange={(value) => setLang(value === "ko" ? "ko" : "en")}
          />
        )}
      </Modal>
      {guard.confirm}
    </>
  );
}
