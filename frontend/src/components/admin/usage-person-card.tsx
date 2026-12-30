// 관리 > Usage 사람 칩과 사람 창 - 칩(이름 · 아이디)을 누르면 창: 이름 두 언어 · 아이디 복사 · 부서 경로 · 퇴사 표시 · 이 기간 숫자(사람 표에 있으면) · 채팅창 · 메일 쓰기 · 이 사람만 보기. 프로필은 GET /admin/usage/people/{login}.
"use client";

import { Building2, Copy, Filter, Mail, MessageCircle, UserRound } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { Spark } from "@/components/admin/usage-spark";
import { showToast } from "@/components/ui/toast";
import { formatCount } from "@/lib/admin-format";
import { getUsagePersonCard, type UsagePerson } from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { copyText } from "@/lib/clipboard";
import { formatKstShort } from "@/lib/datetime";
import { getPersonName } from "@/lib/display-name";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";

/** 사내 메신저 프로토콜(bpm 사람 카드와 같다) - 메신저가 깔린 PC에서 그 사람 대화창이 열린다 */
function buildMessengerHref(loginId: string): string {
  return `mysingleim://token=&ids=${encodeURIComponent(loginId)}`;
}

const OpenPersonContext = createContext<(loginId: string) => void>(() => {});

interface PersonCardProviderProps {
  /** 사람 표 줄 - 창에 이 기간 숫자를 싣는다(없는 사람은 프로필만) */
  people: readonly UsagePerson[];
  today: string;
  /** 머리 줄 사람 거름을 이 사람으로 */
  onShowOnly: (loginId: string) => void;
  children: ReactNode;
}

/** 아래 판 전체에 창 하나 - 사람 표와 기록 두 탭의 칩이 같은 창을 연다 */
export function PersonCardProvider({ people, today, onShowOnly, children }: PersonCardProviderProps) {
  const [openLogin, setOpenLogin] = useState<string | null>(null);
  return (
    <OpenPersonContext value={setOpenLogin}>
      {children}
      {openLogin !== null && (
        <PersonCardModal
          loginId={openLogin}
          person={people.find((person) => person.login_id === openLogin) ?? null}
          today={today}
          onClose={() => setOpenLogin(null)}
          onShowOnly={() => {
            onShowOnly(openLogin);
            setOpenLogin(null);
          }}
        />
      )}
    </OpenPersonContext>
  );
}

export function PersonChip({ loginId, person }: { loginId: string; person: { name: string; korean_name: string } }) {
  const { t, lang } = useI18n();
  const name = getPersonName(person, lang);
  const open = use(OpenPersonContext);
  return (
    <button type="button" className="adm-person-chip" aria-label={t("usage.card.open", { name: name || loginId })} data-testid={`usage-person-chip-${loginId}`} onClick={() => open(loginId)}>
      <UserRound size={13} strokeWidth={1.75} aria-hidden />
      <span className="adm-person-chip-name">{name || loginId}</span>
      {name && <span className="adm-person-chip-id">{loginId}</span>}
    </button>
  );
}

interface PersonCardModalProps {
  loginId: string;
  person: UsagePerson | null;
  today: string;
  onClose: () => void;
  onShowOnly: () => void;
}

function PersonCardModal({ loginId, person, today, onClose, onShowOnly }: PersonCardModalProps) {
  const { t, lang } = useI18n();
  const card = useLoaded((signal) => getUsagePersonCard(loginId, signal), loginId);
  const data = card.data;
  // 화면 언어의 이름이 먼저, 다른 언어 이름은 옆에 작게(비면 다른 쪽으로)
  const english = data?.name || person?.name || "";
  const korean = data?.korean_name || person?.korean_name || "";
  const primary = (lang === "ko" ? korean || english : english || korean) || loginId;
  // 다른 언어 이름이 없으면(제목이 이미 그 이름) 부제를 비운다 - 같은 이름이 두 번 서지 않게
  const secondary = lang === "ko" ? (korean ? english : "") : english ? korean : "";
  const leafDept = lang === "ko" ? data?.korean_dept || data?.dept_path.at(-1) || data?.department : data?.dept_path.at(-1) || data?.department;
  const copyId = () => {
    void copyText(loginId).then((copied) => {
      if (copied) showToast(t("usage.card.copied", { id: loginId }), "ok");
    });
  };
  return (
    <Modal
      title={primary}
      subtitle={secondary || undefined}
      testId="usage-person-card"
      size="md"
      onClose={onClose}
      footer={
        <>
          <a className={BUTTON_SECONDARY} href={buildMessengerHref(loginId)} data-testid="usage-person-card-chat">
            <MessageCircle size={15} strokeWidth={1.5} aria-hidden />
            {t("usage.card.chat")}
          </a>
          {data?.mail && (
            <a className={BUTTON_SECONDARY} href={`mailto:${data.mail}`} data-testid="usage-person-card-mail">
              <Mail size={15} strokeWidth={1.5} aria-hidden />
              {t("usage.card.mail")}
            </a>
          )}
          <button type="button" className={BUTTON_PRIMARY} data-testid="usage-person-card-only" onClick={onShowOnly}>
            <Filter size={15} strokeWidth={1.5} aria-hidden />
            {t("usage.card.only")}
          </button>
        </>
      }
    >
      <div className="adm-person-id">
        <span className="font-mono" data-testid="usage-person-card-login">{loginId}</span>
        <button type="button" className="adm-icon-btn" aria-label={t("usage.card.copyId")} data-tip={t("usage.card.copyId")} data-testid="usage-person-card-copy" onClick={copyId}>
          <Copy size={14} strokeWidth={1.5} aria-hidden />
        </button>
        {data !== null && !data.is_known && <span className="adm-person-flag" data-testid="usage-person-card-unknown">{t("usage.card.unknown")}</span>}
        {data !== null && data.is_known && !data.is_active && <span className="adm-person-flag" data-bad="" data-testid="usage-person-card-left">{t("usage.card.left")}</span>}
      </div>
      {card.error !== null && <InlineNotice testId="usage-person-card-error" tone="error">{humanizeApiError(card.error, t)}</InlineNotice>}
      {leafDept && (
        <div className="adm-person-dept" data-testid="usage-person-card-dept">
          <Building2 size={14} strokeWidth={1.5} aria-hidden />
          <div className="min-w-0">
            <div className="adm-person-dept-leaf">{leafDept}</div>
            {data !== null && data.dept_path.length > 1 && (
              <ol className="adm-person-path">
                {data.dept_path.map((segment, index) => (
                  <li key={`${segment}-${index}`} style={{ paddingLeft: index * 10 }}>{segment}</li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
      {person !== null && (
        <section className="adm-person-stats" aria-label={t("usage.card.period")} data-testid="usage-person-card-stats">
          <h3>{t("usage.card.period")}</h3>
          <dl>
            <div><dt>{t("usage.people.column.activeDays")}</dt><dd>{formatCount(person.active_days)}</dd></div>
            <div><dt>{t("usage.people.column.saves")}</dt><dd>{formatCount(person.saves)}</dd></div>
            <div><dt>{t("usage.people.column.lastAt")}</dt><dd>{formatKstShort(person.last_at)}</dd></div>
          </dl>
          <div className="adm-person-spark">
            <span>{t("usage.people.column.last14")}</span>
            <Spark values={person.last_14} today={today} testId="usage-person-card-spark" />
          </div>
        </section>
      )}
    </Modal>
  );
}
