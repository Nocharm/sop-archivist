// 관리 > 공장 · 기기 - 문서에 고르는 공장 · 기기 값의 공용 목록. 더하고, 이름과 별칭을 고치고, 끄고, 쓰이지 않은 값은 지운다(`reference.manage`).
// 별칭은 표 · 제목에 적히는 다른 꼴(쉼표로 나눠 쓴다) - To-be 자동 읽기와 As-is 제목 짐작이 이름과 같이 맞춘다. 목록이 바뀌면 서버가
// 사람이 고치지 않은 To-be 문서를 다시 읽는다. 문서 줄의 "목록에 더하기"가 `?add=<날값>`으로 와 이름 칸을 미리 채운다.
"use client";

import { Factory, Plus, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { Checkbox } from "@/components/ui/checkbox";
import { EditText } from "@/components/ui/edit-field";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MorphButton } from "@/components/ui/morph-button";
import { Select } from "@/components/ui/select";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AXIS_ALIAS_MAX,
  AXIS_KINDS,
  AXIS_MAX_ALIASES,
  AXIS_NAME_MAX,
  createAxisValue,
  deleteAxisValue,
  listAdminAxisValues,
  updateAxisValue,
  type AdminAxisValue,
  type AxisKind,
} from "@/lib/api-axis";
import { humanizeApiError } from "@/lib/api-errors";
import { formatAliases, parseAliases } from "@/lib/axis-admin-model";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";

export function AxisPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listAdminAxisValues(signal));
  const prefill = useSearchParams().get("add") ?? "";
  // 바꾼 행은 다시 읽지 않고 응답으로 · 더한 행은 끝에 · 지운 행은 뺀다 - 다시 읽으면 줄 차례가 흔들린다
  const [edited, setEdited] = useState<ReadonlyMap<number, AdminAxisValue>>(new Map());
  const [added, setAdded] = useState<readonly AdminAxisValue[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [kind, setKind] = useState<AxisKind>("plant");
  const [name, setName] = useState(prefill);
  const [aliases, setAliases] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const values = loaded.data === null ? null : [...loaded.data.values, ...added].filter((value) => !removed.has(value.id)).map((value) => edited.get(value.id) ?? value);

  async function save(value: AdminAxisValue, change: { name?: string; aliases?: string[]; active?: boolean }): Promise<boolean> {
    try {
      const out = await updateAxisValue(value.id, change);
      setEdited((prev) => new Map(prev).set(out.id, out));
      showToast(t("admin.axis.saved"));
      return true;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return false;
    }
  }

  async function remove(value: AdminAxisValue) {
    try {
      await deleteAxisValue(value.id);
      setRemoved((prev) => new Set(prev).add(value.id));
      showToast(t("admin.axis.deleted"));
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    }
  }

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === "" || isAdding) return;
    setIsAdding(true);
    try {
      const out = await createAxisValue({ kind, name: name.trim(), aliases: parseAliases(aliases) });
      setAdded((prev) => [...prev, out]);
      setName("");
      setAliases("");
      showToast(t("admin.axis.saved"));
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsAdding(false);
    }
  }

  const columns: DataColumn<AdminAxisValue>[] = [
    {
      key: "name",
      header: t("admin.axis.colName"),
      card: "title",
      grow: true,
      minWidth: 200,
      cell: (value) => (
        <EditText value={value.name} testId={`axis-row-${value.id}-name`} className="w-full max-w-[320px]" placeholder={t("admin.axis.namePlaceholder")} ariaLabel={t("admin.axis.colName")} maxLength={AXIS_NAME_MAX} onCommit={(next) => save(value, { name: next })} onEmpty={() => undefined} />
      ),
    },
    { key: "kind", header: t("admin.axis.colKind"), nowrap: true, cell: (value) => t(`documents.axis.${value.kind}`) },
    {
      key: "aliases",
      header: t("admin.axis.colAliases"),
      grow: true,
      minWidth: 220,
      cell: (value) => (
        <EditText value={formatAliases(value.aliases)} testId={`axis-row-${value.id}-aliases`} className="w-full" ariaLabel={t("admin.axis.colAliases")} placeholder={t("admin.axis.aliasesPlaceholder")} onCommit={(next) => save(value, { aliases: parseAliases(next) })} />
      ),
    },
    { key: "used", header: t("admin.axis.colUsed"), align: "end", nowrap: true, cell: (value) => <span className="tabular-nums" data-testid={`axis-row-${value.id}-used`}>{value.used_by}</span> },
    {
      key: "active",
      header: t("admin.axis.colActive"),
      nowrap: true,
      cell: (value) => <Checkbox checked={value.active} testId={`axis-row-${value.id}-active`} ariaLabel={t("admin.axis.colActive")} onChange={(active) => void save(value, { active })} />,
    },
    {
      key: "delete",
      header: "",
      nowrap: true,
      card: "actions",
      cell: (value) => (
        <Tooltip label={value.used_by > 0 ? t("admin.axis.deleteInUse", { n: value.used_by }) : t("admin.axis.delete")}>
          <span className="inline-flex">
            <MorphButton icon={Trash2} label={t("admin.axis.delete")} tone="danger" testId={`axis-row-${value.id}-delete`} disabled={value.used_by > 0} onClick={() => void remove(value)} />
          </span>
        </Tooltip>
      ),
    },
  ];

  return (
    <section data-testid="axis-panel" className="space-y-4" data-edit-scope="">
      <PanelTitle title={t("admin.tab.axis")} info={t("admin.axis.hint")} testId="axis-info" />
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void handleAdd(event)} data-testid="axis-add-form">
        <Select<AxisKind> testId="axis-add-kind" ariaLabel={t("admin.axis.colKind")} value={kind} options={AXIS_KINDS.map((item) => ({ value: item, label: t(`documents.axis.${item}`) }))} onChange={setKind} />
        <input className="asg-field h-[var(--ctl)] w-56" data-testid="axis-add-name" aria-label={t("admin.axis.colName")} placeholder={t("admin.axis.namePlaceholder")} maxLength={AXIS_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} />
        <input className="asg-field h-[var(--ctl)] w-72" data-testid="axis-add-aliases" aria-label={t("admin.axis.colAliases")} placeholder={t("admin.axis.aliasesPlaceholder")} maxLength={AXIS_ALIAS_MAX * AXIS_MAX_ALIASES} value={aliases} onChange={(event) => setAliases(event.target.value)} />
        <button type="submit" className="btn" data-testid="axis-add-submit" disabled={name.trim() === "" || isAdding}>
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.axis.add")}
        </button>
      </form>
      {loaded.error !== null && (
        <InlineNotice testId="axis-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {values !== null && values.length === 0 && <EmptyState icon={Factory} testId="axis-empty" title={t("admin.axis.empty")} body={t("admin.axis.emptyBody")} compact />}
      {(values === null || values.length > 0) && loaded.error === null && (
        <DataList view="table" rows={values} columns={columns} getRowKey={(value) => value.id} testId="axis-table" rowTestId={(value) => `axis-row-${value.id}`} framed />
      )}
    </section>
  );
}
