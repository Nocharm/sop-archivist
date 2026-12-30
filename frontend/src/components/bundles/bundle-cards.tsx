// Bundle 목록의 카드형 - 번호 · 언어 · 내 역할 · ⋯ / 제목 두 줄 / 진행 막대 · 수 · 문서 수 / 멤버 이름 · 바꾼 날. 목록형(표)과 같은 testid를 둔다.
"use client";

import { Users } from "lucide-react";
import Link from "next/link";

import { BundleRowMenu } from "@/components/bundles/bundle-row-menu";
import { RoleTag } from "@/components/status";
import { Tooltip } from "@/components/ui/tooltip";
import type { BundleListItem } from "@/lib/api-bundles";
import { formatKst } from "@/lib/datetime";
import { getDisplayName } from "@/lib/display-name";
import { useI18n } from "@/lib/i18n";

const NAMES_SHOWN = 2; // 카드에 이름으로 보이는 구성원 수 - 나머지는 +n, 전부는 호버 글

interface BundleCardsProps {
  rows: BundleListItem[] | null;
  onOpen: (bundle: BundleListItem) => void;
  /** 카드의 ⋯에서 고치거나 지운 뒤 - 목록을 다시 읽는다 */
  onChanged: () => void;
  more?: { hasMore: boolean; sentinelRef: (node: Element | null) => void; testId: string };
  testId: string;
}

export function BundleCards({ rows, onOpen, onChanged, more, testId }: BundleCardsProps) {
  return (
    <div className="bcards" data-testid={testId}>
      {rows === null
        ? Array.from({ length: 6 }, (_, index) => <span key={index} className="bcard sk" style={{ height: 150 }} aria-hidden />)
        : rows.map((bundle) => <BundleCard key={bundle.id} bundle={bundle} onOpen={onOpen} onChanged={onChanged} />)}
      {rows !== null && more?.hasMore && <CardSentinel sentinelRef={more.sentinelRef} testId={more.testId} />}
    </div>
  );
}

function CardSentinel({ sentinelRef, testId }: { sentinelRef: (node: Element | null) => void; testId: string }) {
  return <span ref={sentinelRef} data-testid={testId} className="bcard sk" style={{ height: 150 }} aria-hidden />;
}

function BundleCard({ bundle, onOpen, onChanged }: { bundle: BundleListItem; onOpen: (bundle: BundleListItem) => void; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const { paragraphs, assigned } = bundle.progress;
  const percent = paragraphs === 0 ? 0 : Math.round((assigned / paragraphs) * 100);
  const names = bundle.member_names.map((member) => getDisplayName(member, lang));
  const shown = names.slice(0, NAMES_SHOWN).join(", ");
  const rest = names.length - NAMES_SHOWN;

  return (
    <article className="bcard" data-link="" data-testid={`bundles-row-${bundle.id}`} onClick={() => onOpen(bundle)}>
      <div className="bcard-r1">
        <span className="bcard-code" data-testid={`bundles-code-${bundle.id}`}>
          {bundle.code}
        </span>
        <span className="tag" data-testid={`bundles-lang-${bundle.id}`}>
          {t(`bundles.lang.${bundle.output_lang}`)}
        </span>
        <span className="flex-1" />
        {bundle.my_role ? <RoleTag role={bundle.my_role} /> : <span className="text-ink-4">–</span>}
        <BundleRowMenu bundle={bundle} onChanged={onChanged} />
      </div>
      <Link
        href={`/bundles/${bundle.id}`}
        data-testid={`bundles-link-${bundle.id}`}
        className="bcard-title"
        onClick={(event) => event.stopPropagation()}
      >
        {bundle.title}
      </Link>
      <div className="bcard-bar" aria-hidden>
        <i style={{ width: `${percent}%` }} />
      </div>
      <div className="bcard-meta">
        <span data-testid={`bundles-assigned-${bundle.id}`}>
          {paragraphs === 0 ? (
            <span className="text-ink-4">{t("bundles.cardNoGroups")}</span>
          ) : (
            <>
              <b>{`${assigned} / ${paragraphs}`}</b> {t("bundles.cardAssigned")}
              {assigned === paragraphs && ` · ${t("bundles.cardReady")}`}
            </>
          )}
        </span>
        <span data-testid={`bundles-docs-${bundle.id}`}>{t("bundles.docCounts", { asis: bundle.n_asis_docs, tobe: bundle.n_tobe_docs })}</span>
      </div>
      {/* 구성원 · 날짜 줄은 한 줄 - 이름이 길면 이름이 줄고 날짜는 늘 오른쪽(카드 높이가 176 · 200px로 갈리던 것, 극단 자료 점검 L8) */}
      <div className="bcard-meta bcard-meta-people">
        <Tooltip label={names.join(", ")} shrinks>
          <span className="bcard-people" data-testid={`bundles-members-${bundle.id}`}>
            <Users size={12} strokeWidth={1.5} className="flex-none" aria-hidden />
            <span className="truncate">{shown}</span>
            {rest > 0 && <span className="flex-none">{`+${rest}`}</span>}
          </span>
        </Tooltip>
        <span className="ml-auto flex-none tabular-nums">{formatKst(bundle.updated_at)}</span>
      </div>
    </article>
  );
}
