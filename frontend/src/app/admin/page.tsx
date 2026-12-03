// 관리 화면 - 왼쪽 세로 메뉴(권한 아래 역할·부여·기록·조회를 펼쳐 둔다)와 오른쪽 본문. 권한 없는 탭은 렌더하지 않고, 탭이 하나도 없으면 홈으로 보낸다.
"use client";

import { Activity, Bot, Database, Factory, FileStack, Gauge, MessageSquareText, RefreshCw, Shapes, ShieldCheck, type LucideIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { AccessAudit } from "@/components/admin/access-audit";
import { AccessGrants } from "@/components/admin/access-grants";
import { AccessRoles } from "@/components/admin/access-roles";
import { AiPanel } from "@/components/admin/ai-panel";
import { AxisPanel } from "@/components/admin/axis-panel";
import { BatchRunsPanel } from "@/components/admin/batch-runs-panel";
import { EvalPanel } from "@/components/admin/eval-panel";
import { HrSyncPanel } from "@/components/admin/hr-sync-panel";
import { IconsPanel } from "@/components/admin/icons-panel";
import { JustificationsPanel } from "@/components/admin/justifications-panel";
import { SeedsPanel } from "@/components/admin/seeds-panel";
import { TemplatesPanel } from "@/components/admin/templates-panel";
import { hasPermission, type PermissionKey } from "@/lib/access";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";

type AdminTabKey = "access" | "directory" | "batch" | "ai" | "justifications" | "axis" | "templates" | "icons" | "seeds" | "eval";
type AccessSubKey = "roles" | "grants" | "audit";

interface AdminTab {
  key: AdminTabKey;
  permission: PermissionKey;
  Icon: LucideIcon;
}

// 화면 순서 = 탭 순서. 실제 차단은 각 API의 require_permission이 하고 여기서는 보이는 것만 거른다.
const ADMIN_TABS: AdminTab[] = [
  { key: "access", permission: "permission.manage", Icon: ShieldCheck },
  { key: "directory", permission: "directory.sync", Icon: RefreshCw },
  { key: "batch", permission: "system.view", Icon: Activity },
  { key: "ai", permission: "ai.admin", Icon: Bot },
  { key: "justifications", permission: "reference.manage", Icon: MessageSquareText },
  { key: "axis", permission: "reference.manage", Icon: Factory },
  { key: "templates", permission: "reference.manage", Icon: FileStack },
  { key: "icons", permission: "reference.manage", Icon: Shapes },
  { key: "seeds", permission: "reference.manage", Icon: Database },
  { key: "eval", permission: "reference.manage", Icon: Gauge },
];

// 왼쪽 메뉴의 묶음 - 권한 · 운영 · 참조 자료. 참조 자료에는 사유 목록 · 공장/기기 · 템플릿 · 아이콘 사전 · 정답표 씨앗 · 추천 점검(N13)이 있다
type NavGroup = "people" | "ops" | "reference";
const NAV_GROUPS: readonly { group: NavGroup; tabs: readonly AdminTabKey[] }[] = [
  { group: "people", tabs: ["access"] },
  { group: "ops", tabs: ["directory", "batch", "ai"] },
  { group: "reference", tabs: ["justifications", "axis", "templates", "icons", "seeds", "eval"] },
];

const ACCESS_SUBS: AccessSubKey[] = ["roles", "grants", "audit"];

// 주소의 하위 항목 - 모르는 값이면 null(기본 항목으로 떨어진다). 유효 권한 조회(lookup)는 부여 화면에 들어가 옛 주소를 부여로 연다
function readSub(value: string | null): AccessSubKey | null {
  if (value === "lookup") return "grants";
  return ACCESS_SUBS.find((key) => key === value) ?? null;
}

function AccessPanel({ sub, grantsRole, onOpenGrants }: { sub: AccessSubKey; grantsRole: string; onOpenGrants: (roleId: number) => void }) {
  return (
    <>
      {sub === "roles" && <AccessRoles onOpenGrants={onOpenGrants} />}
      {sub === "grants" && <AccessGrants initialRole={grantsRole} />}
      {sub === "audit" && <AccessAudit />}
    </>
  );
}

function AdminContent() {
  const { t } = useI18n();
  const me = useMe();
  const router = useRouter();
  const searchParams = useSearchParams();
  // 하위 항목은 주소(?sub=)가 정한다 - 다른 탭에 다녀오면 마지막에 본 항목으로 돌아온다
  const [lastSub, setLastSub] = useState<AccessSubKey>(() => readSub(searchParams.get("sub")) ?? "roles");
  // 부여를 거를 역할(?role=) - 역할 표의 받은 대상에서 넘어올 때만
  const [grantsRole, setGrantsRole] = useState(() => searchParams.get("role") ?? "");
  const sub = readSub(searchParams.get("sub")) ?? lastSub;

  const allowedTabs = ADMIN_TABS.filter((tab) => hasPermission(me, tab.permission));
  // 숨겨진 탭을 가리키는 딥링크(?tab=)는 허용된 첫 탭으로 떨어진다
  const activeTab = allowedTabs.find((tab) => tab.key === searchParams.get("tab")) ?? allowedTabs[0];

  useEffect(() => {
    if (allowedTabs.length === 0) router.replace("/");
  }, [allowedTabs.length, router]);

  if (!activeTab) return null;

  // 주소만 바꾼다(서버 왕복 없이 useSearchParams가 따라온다) - 새로고침·링크 공유에서 같은 탭이 열린다
  const selectTab = (key: AdminTabKey, nextSub: AccessSubKey = sub) => {
    window.history.replaceState(null, "", key === "access" ? `/admin?tab=access&sub=${nextSub}` : `/admin?tab=${key}`);
  };

  // 권한 하위 항목을 누르면 권한 탭으로 옮기면서 그 항목을 연다
  const selectSub = (key: AccessSubKey) => {
    setLastSub(key);
    setGrantsRole("");
    selectTab("access", key);
  };

  // 역할의 받은 대상에서 부여 화면으로 - 그 역할로 거른 채 연다(부여 화면이 주소의 role을 읽는다)
  const openGrantsOfRole = (roleId: number) => {
    setLastSub("grants");
    setGrantsRole(String(roleId));
    window.history.replaceState(null, "", `/admin?tab=access&sub=grants&role=${roleId}`);
  };

  return (
    <div className="flex min-h-full flex-col bg-surface">
      <div className="flex h-[52px] shrink-0 items-center border-b border-line px-[var(--pad)]">
        <h1 className="page-title ul">{t("nav.admin")}</h1>
      </div>
      <div className="grid flex-1 grid-cols-[208px_minmax(0,1fr)]">
        {/* 세로 탭 - 식별자(admin-tab-*·access-sub-*)와 ?tab= 주소는 이전 가로 탭과 같다 */}
        <div className="border-r border-line">
          <div role="tablist" aria-orientation="vertical" aria-label={t("nav.admin")} className="side-nav">
            {NAV_GROUPS.map(({ group, tabs }) => {
              const shown = allowedTabs.filter((tab) => tabs.includes(tab.key));
              if (shown.length === 0) return null;
              return (
                <div key={group} className="grid gap-[2px]" role="presentation">
                  <div className="adm-nav-group" data-testid={`admin-nav-${group}`} aria-hidden>
                    {t(`admin.group.${group}`)}
                  </div>
                        {shown.map(({ key, Icon }) => (
                    <div key={key} className="grid gap-px">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab.key === key}
                        data-testid={`admin-tab-${key}`}
                        className="side-nav-item"
                        onClick={() => selectTab(key)}
                      >
                        <Icon size={16} strokeWidth={1.5} aria-hidden />
                        {t(`admin.tab.${key}`)}
                      </button>
                      {key === "access" &&
                        ACCESS_SUBS.map((subKey) => (
                          <button
                            key={subKey}
                            type="button"
                            role="tab"
                            aria-selected={activeTab.key === "access" && sub === subKey}
                            data-testid={`access-sub-${subKey}`}
                            className="side-nav-item sub"
                            onClick={() => selectSub(subKey)}
                          >
                            {t(`admin.sub.${subKey}`)}
                          </button>
                        ))}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        {/* 사용자를 바꾸거나 탭을 옮기면 패널을 새로 마운트해 이전 사용자의 데이터·오류가 남지 않게 한다 */}
        <div
          key={`${me.login_id}:${activeTab.key}:${activeTab.key === "access" ? sub : ""}`}
          className="adm-scope fade-in min-w-0 px-6 py-5"
          role="tabpanel"
          data-testid={`admin-panel-${activeTab.key}`}
        >
          {activeTab.key === "access" && <AccessPanel sub={sub} grantsRole={grantsRole} onOpenGrants={openGrantsOfRole} />}
          {activeTab.key === "directory" && <HrSyncPanel />}
          {activeTab.key === "batch" && <BatchRunsPanel />}
          {activeTab.key === "ai" && <AiPanel />}
          {activeTab.key === "justifications" && <JustificationsPanel />}
          {activeTab.key === "axis" && <AxisPanel />}
          {activeTab.key === "templates" && <TemplatesPanel />}
          {activeTab.key === "icons" && <IconsPanel />}
          {activeTab.key === "seeds" && <SeedsPanel />}
          {activeTab.key === "eval" && <EvalPanel />}
        </div>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <AdminContent />
    </Suspense>
  );
}
