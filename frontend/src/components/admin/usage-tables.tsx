// 관리 > Usage 표 둘(아래 판의 탭 둘, 판은 usage-logs.tsx) - 사람별(활동 날 · 저장 · 14일 작은 막대 · 마지막 활동)과 묶음별(사람 · 쓰기 · 진행). 지운 묶음은 Deleted, 못 여는 묶음은 No access(제목 · 진행 없음).
"use client";

import { Archive, Users } from "lucide-react";
import { PersonChip } from "@/components/admin/usage-person-card";
import { Spark } from "@/components/admin/usage-spark";
import { UsageScroll } from "@/components/admin/usage-scroll";

import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { formatCount } from "@/lib/admin-format";
import type { UsageBundle, UsagePerson } from "@/lib/api-usage";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useListView } from "@/lib/use-list-view";

export const USAGE_PEOPLE_LIST_KEY = "admin-usage-people";
export const USAGE_BUNDLES_LIST_KEY = "admin-usage-bundles";
type ListView = ReturnType<typeof useListView>;

interface PeopleTableProps {
  people: readonly UsagePerson[];
  today: string;
  view: ListView;
  /** 거름을 바꿔 다시 받는 중 - 지난 표를 흐리게 둔다 */
  isStale: boolean;
}

export function PeopleTable({ people, today, view, isStale }: PeopleTableProps) {
  const { t, lang } = useI18n();
  const columns: DataColumn<UsagePerson>[] = [
    {
      key: "person",
      header: t("usage.people.column.person"),
      card: "title",
      grow: true,
      minWidth: 260,
      // 이름 · 아이디는 칩 하나로(누르면 사람 창), 부서는 그 아래 한 줄
      cell: (person) => (
        <span className="adm-two items-start">
          <PersonChip loginId={person.login_id} person={person} />
          {person.department && <span className="adm-t2">{(lang === "ko" && person.korean_dept) || person.department}</span>}
        </span>
      ),
    },
    { key: "days", header: t("usage.people.column.activeDays"), align: "end", nowrap: true, cell: (person) => formatCount(person.active_days) },
    { key: "saves", header: t("usage.people.column.saves"), align: "end", nowrap: true, cell: (person) => formatCount(person.saves) },
    { key: "last14", header: t("usage.people.column.last14"), nowrap: true, cell: (person) => <Spark values={person.last_14} today={today} testId={`usage-person-${person.login_id}-spark`} /> },
    { key: "last", header: t("usage.people.column.lastAt"), nowrap: true, cell: (person) => <span className="tabular-nums text-ink-2">{formatKstShort(person.last_at)}</span> },
  ];

  return (
    <UsageScroll label={t("usage.people.title")} testId="usage-people" isStale={isStale}>
      {people.length === 0 ? (
        <EmptyState icon={Users} testId="usage-people-empty" title={t("usage.people.empty")} compact />
      ) : (
        <DataList
          view={view}
          rows={people}
          columns={columns}
          getRowKey={(person) => person.login_id}
          testId="usage-people-table"
          rowTestId={(person) => `usage-person-${person.login_id}`}
          cardMinWidth={260}
        />
      )}
    </UsageScroll>
  );
}

function BundleName({ bundle }: { bundle: UsageBundle }) {
  const { t } = useI18n();
  if (bundle.is_deleted) {
    return (
      <span className="adm-two">
        <span className="adm-t1 adm-usage-muted">{t("usage.bundles.deleted")}</span>
        <span className="adm-id">#{bundle.bundle_id}</span>
      </span>
    );
  }
  if (bundle.is_hidden || bundle.title === null) {
    return (
      <span className="adm-two">
        <span className="adm-t1 adm-usage-muted" data-tip={t("usage.bundles.hiddenTip")} tabIndex={0}>
          {t("usage.bundles.hidden")}
        </span>
        <span className="adm-id">#{bundle.bundle_id}</span>
      </span>
    );
  }
  return (
    <span className="adm-two">
      <span className="adm-t1">{bundle.title}</span>
      <span className="adm-id">#{bundle.bundle_id}</span>
    </span>
  );
}

function BundleProgress({ bundle }: { bundle: UsageBundle }) {
  const { t } = useI18n();
  const { progress } = bundle;
  if (progress === null) return <span className="text-ink-3">–</span>;
  const share = progress.paragraphs === 0 ? 0 : (progress.assigned / progress.paragraphs) * 100;
  const tip = t("usage.bundles.progressTip", {
    assigned: formatCount(progress.assigned),
    partial: formatCount(progress.partial),
    split: formatCount(progress.split),
    unassigned: formatCount(progress.unassigned),
  });
  return (
    <span className="adm-progress" data-tip={tip} tabIndex={0} data-testid={`usage-bundle-${bundle.bundle_id}-progress`}>
      <span className="adm-t2 tabular-nums">{t("usage.bundles.progress", { assigned: formatCount(progress.assigned), total: formatCount(progress.paragraphs) })}</span>
      <span className="adm-bar-track">
        <span style={{ width: `${share}%` }} />
      </span>
    </span>
  );
}

interface BundlesTableProps {
  bundles: readonly UsageBundle[];
  view: ListView;
  isStale: boolean;
}

export function BundlesTable({ bundles, view, isStale }: BundlesTableProps) {
  const { t } = useI18n();
  const columns: DataColumn<UsageBundle>[] = [
    { key: "bundle", header: t("usage.bundles.column.bundle"), card: "title", grow: true, minWidth: 200, cell: (bundle) => <BundleName bundle={bundle} /> },
    { key: "people", header: t("usage.bundles.column.people"), align: "end", nowrap: true, cell: (bundle) => formatCount(bundle.people) },
    { key: "writes", header: t("usage.bundles.column.writes"), align: "end", nowrap: true, cell: (bundle) => formatCount(bundle.writes) },
    { key: "progress", header: t("usage.bundles.column.progress"), nowrap: true, cell: (bundle) => <BundleProgress bundle={bundle} /> },
  ];

  return (
    <UsageScroll label={t("usage.bundles.title")} testId="usage-bundles" isStale={isStale}>
      {bundles.length === 0 ? (
        <EmptyState icon={Archive} testId="usage-bundles-empty" title={t("usage.bundles.empty")} compact />
      ) : (
        <DataList
          view={view}
          rows={bundles}
          columns={columns}
          getRowKey={(bundle) => bundle.bundle_id}
          testId="usage-bundles-table"
          rowTestId={(bundle) => `usage-bundle-${bundle.bundle_id}`}
          getRowData={(bundle) => ({ "data-state": bundle.is_deleted ? "deleted" : bundle.is_hidden ? "hidden" : "open" })}
          cardMinWidth={260}
        />
      )}
    </UsageScroll>
  );
}

