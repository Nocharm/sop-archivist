// 묶음 구성원 창 - 사람을 찾아 owner · editor로 넣고, 역할을 바꾸고, 뺀다(owner만 고친다, 나머지는 보기만).
// 한 번의 동작이 한 번의 저장이다(더하기 · 역할 바꾸기 · 빼기마다 요청 하나). 규칙(owner 1명 이상)은 서버가 판정한다.
"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { SubjectPicker, type PickedSubject } from "@/components/subject-picker";
import { Collapse, Truncate } from "@/components/ui/motion";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { MEMBER_ROLES, putBundleMember, removeBundleMember, type Bundle, type MemberRole } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, putBundle } from "@/lib/bundle-store";
import { getDisplayName } from "@/lib/display-name";
import { useI18n } from "@/lib/i18n";

export function MembersModal({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const { t, lang } = useI18n();
  const canEdit = bundle.can_manage_members;
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PickedSubject | null>(null);
  const [pickedRole, setPickedRole] = useState<MemberRole>("editor");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const roleOptions = MEMBER_ROLES.map((role) => ({ value: role, label: t(`role.${role}`) }));

  // 저장 응답(묶음 전체)을 캐시에 넣어 창과 화면이 함께 따라온다. 실패하면(409 포함) 새 값을 다시 받는다
  async function run(request: () => Promise<Bundle>): Promise<boolean> {
    setIsBusy(true);
    setError(null);
    try {
      putBundle(await request());
      return true;
    } catch (err) {
      void loadBundle(bundle.id);
      setError(err);
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function addPicked() {
    if (!picked) return;
    const added = await run(() => putBundleMember(bundle.id, { revision: bundle.revision, login_id: picked.id, role: pickedRole }));
    if (added) {
      setPicked(null);
      setAdding(false);
    }
  }

  return (
    <Modal title={t("members.title")} onClose={onClose} testId="members" size="md" isBusy={isBusy}>
      <ul className="grid gap-1" data-testid="members-list">
        {bundle.members.map((member) => (
          <li key={member.login_id} className="grid grid-cols-[minmax(0,1fr)_140px_32px] items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover" data-testid={`members-row-${member.login_id}`}>
            <span className="min-w-0">
              <span className="block truncate">{getDisplayName(member, lang)}</span>
              <small className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] leading-4 text-ink-3">
                <Truncate text={member.login_id} />
                {!member.active && <span className="pill danger shrink-0">{t("members.noAccess")}</span>}
              </small>
            </span>
            {canEdit ? (
              <Select
                testId={`members-role-${member.login_id}`}
                ariaLabel={t("members.role")}
                size="sm"
                value={member.role}
                options={roleOptions}
                onChange={(role) => void run(() => putBundleMember(bundle.id, { revision: bundle.revision, login_id: member.login_id, role }))}
              />
            ) : (
              <span className="text-sm text-ink-2" data-testid={`members-role-${member.login_id}`}>
                {t(`role.${member.role}`)}
              </span>
            )}
            {/* 마지막 칸(32px)은 아이콘만 - 라벨이 펼쳐지면 옆 역할 칸을 덮으므로 펼치지 않고 툴팁으로 설명한다 */}
            {canEdit ? (
              <Tooltip label={t("members.remove")} align="end">
                <button
                  type="button"
                  className="mbtn danger"
                  aria-label={t("members.remove")}
                  data-testid={`members-remove-${member.login_id}`}
                  disabled={isBusy}
                  onClick={() => void run(() => removeBundleMember(bundle.id, member.login_id, bundle.revision))}
                >
                  <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </Tooltip>
            ) : (
              <span aria-hidden />
            )}
          </li>
        ))}
      </ul>
      {canEdit && !adding && (
        <button type="button" className="btn ghost" data-testid="members-add" onClick={() => setAdding(true)}>
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          {t("members.add")}
        </button>
      )}
      {canEdit && (
        <Collapse open={adding}>
          <div className="grid gap-2 rounded-md border border-line p-3">
            <SubjectPicker testId="members-picker" subjectType="user" value={picked} onChange={setPicked} />
            <div className="flex items-center gap-2">
              <Select testId="members-new-role" ariaLabel={t("members.role")} value={pickedRole} options={roleOptions} onChange={setPickedRole} />
              <span className="flex-1" />
              <button type="button" className="btn ghost" data-testid="members-add-cancel" onClick={() => setAdding(false)}>
                <X size={16} strokeWidth={1.5} aria-hidden />
                {t("common.cancel")}
              </button>
              <button type="button" className="btn" data-testid="members-add-confirm" disabled={!picked || isBusy} onClick={() => void addPicked()}>
                {t("members.addConfirm")}
              </button>
            </div>
          </div>
        </Collapse>
      )}
      {error !== null && (
        <InlineNotice testId="members-error" tone="error">
          {humanizeApiError(error, t)}
        </InlineNotice>
      )}
    </Modal>
  );
}
