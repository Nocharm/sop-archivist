// 한 사람의 유효 권한 - 가진 권한은 카드마다 출처(개인·부서, 역할·직접), 없는 권한은 아래 한 줄(사용자 결정 2026-12-11 Q6 - 카드 넷이 칸 절반을 썼다).
// 판정은 서버(getEffective)가 하고 여기는 그대로 그린다.
import { InlineNotice } from "@/components/inline-notice";
import { SourceLine } from "@/components/permission-source-line";
import { orderPermissions, PERMISSIONS } from "@/lib/access";
import { getEffectiveNotices, translateOrRaw } from "@/lib/admin-format";
import type { EffectiveAccess } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { SubjectNames } from "@/lib/subject-label";

interface EffectivePermissionsProps {
  access: EffectiveAccess;
  /** 출처의 이름을 화면 언어로(디렉터리) */
  names: SubjectNames;
}

export function EffectivePermissions({ access, names }: EffectivePermissionsProps) {
  const { t } = useI18n();
  const held = orderPermissions(access.permissions);
  const missing = PERMISSIONS.filter((key) => !access.permissions.includes(key));
  return (
    <div data-testid="effective-result" className="space-y-2">
      {getEffectiveNotices(access).map((notice) => (
        <InlineNotice key={notice.testId} testId={notice.testId} tone="info">
          {t(notice.key)}
        </InlineNotice>
      ))}
      {held.length === 0 && (
        <p data-testid="effective-none" className="adm-note">
          {t("effective.none")}
        </p>
      )}
      {held.length > 0 && (
        <ul className="adm-perms">
          {held.map((key) => (
            <li key={key} data-testid={`effective-perm-${key}`} className="adm-perm">
              <span className="adm-t1">{translateOrRaw(t, `permission.${key}`, key)}</span>
              {(access.sources[key] ?? []).length > 0 && (
                <ul className="space-y-1">
                  {(access.sources[key] ?? []).map((source, index) => (
                    <SourceLine key={`${source.kind}-${source.subject_id}-${source.role ?? "direct"}-${index}`} source={{ ...source, subject_name: names.get(source.kind, source.subject_id, source.subject_name) }} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {held.length > 0 && missing.length > 0 && (
        <p className="adm-note" data-testid="effective-not-held">
          {t("grants.detail.notHeld")}: {missing.map((key) => t(`permission.${key}`)).join(" · ")}
        </p>
      )}
    </div>
  );
}
