// 관리 > Updates - CHANGELOG에서 읽은 업데이트 기록(system.view). 흐름은 정식 업데이트마다 한 덩어리(주제 칩 · 날짜별 개발 빌드), 소개는 보고 · 발표 때 띄우는 한 장(날짜 축 · 이정표 · 화면 가득).
// 운영 · 대기 · 접음 판정은 서버(app/changelog.py)가 보낸 status를 그대로 그린다.
"use client";

import { ChevronRight, GitBranch, Maximize2, Presentation, Rows3 } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";

import { PanelTitle } from "@/components/admin/panel-title";
import { InlineNotice } from "@/components/inline-notice";
import { EmptyState } from "@/components/ui/empty-state";
import { humanizeApiError } from "@/lib/api-errors";
import { fetchUpdateLog, type UpdateBuild, type UpdateEntry, type UpdateLog } from "@/lib/api-updates";
import { useI18n } from "@/lib/i18n";
import { BUTTON_SECONDARY } from "@/lib/ui-classes";
import { buildTimeline, formatUpdateDay, groupBuildsByDate, pickMilestones, readAxisPosition, readOverview, readTopics } from "@/lib/updates-model";
import { useLoaded } from "@/lib/use-loaded";

type View = "timeline" | "overview";

const TIMELINE_TOPICS = 6; // 흐름의 칩 - 서버가 이보다 많이 보내지 않는다(TOPIC_MAX)
const CARD_TOPICS = 4; // 소개 카드 - 발표 화면에서 넷을 넘으면 읽히지 않는다

export function UpdatesPanel() {
  const { t } = useI18n();
  const loaded = useLoaded(fetchUpdateLog);
  const [view, setView] = useState<View>("timeline");
  const log = loaded.data;

  return (
    <section data-testid="updates-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PanelTitle title={t("updates.title")} info={t("updates.intro")} testId="updates-info" />
        <div className="view-seg upd-switch" role="group" aria-label={t("updates.view")} data-testid="updates-view">
          <button type="button" aria-pressed={view === "timeline"} data-testid="updates-view-timeline" onClick={() => setView("timeline")}>
            <Rows3 size={14} strokeWidth={1.75} aria-hidden />
            {t("updates.view.timeline")}
          </button>
          <button type="button" aria-pressed={view === "overview"} data-testid="updates-view-overview" onClick={() => setView("overview")}>
            <Presentation size={14} strokeWidth={1.75} aria-hidden />
            {t("updates.view.overview")}
          </button>
        </div>
      </div>
      {loaded.error !== null && (
        <InlineNotice testId="updates-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {log !== null && log.entries.length === 0 && <EmptyState icon={GitBranch} testId="updates-empty" title={t("updates.empty")} compact />}
      {log !== null && log.entries.length > 0 && (view === "timeline" ? <Timeline log={log} /> : <Overview log={log} />)}
    </section>
  );
}

function StatusPill({ entry }: { entry: UpdateEntry }) {
  const { t, lang } = useI18n();
  const day = entry.deployed_on === null ? "" : formatUpdateDay(entry.deployed_on, lang);
  const label =
    entry.status === "production" || entry.status === "deployed"
      ? t(`updates.status.${entry.status}`, { date: day })
      : t(`updates.status.${entry.status}`, { version: entry.deployed_with ?? "" });
  return (
    <span className="upd-pill" data-status={entry.status}>
      {label}
    </span>
  );
}

function Heads({ log }: { log: UpdateLog }) {
  const { t, lang } = useI18n();
  const production = log.entries.find((entry) => entry.version === log.production);
  const tagged = log.entries.find((entry) => entry.version === log.tagged);
  const unreleased = log.entries.find((entry) => entry.kind === "unreleased");
  const heads = [
    {
      key: "production",
      version: log.production,
      note: production?.deployed_on ? t("updates.deployedOn", { date: formatUpdateDay(production.deployed_on, lang) }) : "",
    },
    {
      key: "tagged",
      version: log.tagged,
      note: tagged === undefined ? "" : tagged.status === "waiting" ? t("updates.status.waiting") : formatUpdateDay(tagged.date, lang),
    },
    { key: "dev", version: log.dev, note: unreleased ? t("updates.builds", { count: unreleased.build_count }) : t("updates.head.devClean") },
  ];
  return (
    <div className="upd-heads">
      {heads.map((head) => (
        <div key={head.key} className="upd-head" data-tone={head.key} data-testid={`updates-head-${head.key}`}>
          <span className="upd-head-label">{t(`updates.head.${head.key}`)}</span>
          <span className="upd-head-version">{head.version ?? t("updates.head.none")}</span>
          <span className="upd-head-note">{head.note}</span>
        </div>
      ))}
    </div>
  );
}

function Timeline({ log }: { log: UpdateLog }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Heads log={log} />
      <ol className="upd-line" data-testid="updates-timeline" aria-label={t("updates.view.timeline")}>
        {buildTimeline(log.entries).map((item) => {
          if (item.kind === "entry") return <EntryItem key={item.entry.version} entry={item.entry} />;
          if (item.kind === "hotfixes") return <HotfixItem key={item.entries[0].version} entries={item.entries} />;
          return <EarlyItem key="early" entries={item.entries} />;
        })}
      </ol>
    </div>
  );
}

function EntryRow({ entry, children }: { entry: UpdateEntry; children?: ReactNode }) {
  const { t, lang } = useI18n();
  const isUnreleased = entry.kind === "unreleased";
  const topics = readTopics(entry, TIMELINE_TOPICS).join(" · ");
  return (
    <>
      <span className="upd-version" data-words={isUnreleased ? "" : undefined}>
        {isUnreleased ? t("updates.unreleased") : entry.version}
      </span>
      <span className="upd-date">{formatUpdateDay(entry.date, lang)}</span>
      <StatusPill entry={entry} />
      <span className="upd-topics-line">
        {topics}
      </span>
      {children}
    </>
  );
}

function EntryItem({ entry }: { entry: UpdateEntry }) {
  const { t } = useI18n();
  const count = t("updates.buildsShort", { count: entry.build_count });
  return (
    <li className="upd-item" data-status={entry.status} data-testid={`updates-entry-${entry.version}`}>
      <span className="upd-node" aria-hidden />
      {entry.builds.length > 0 ? (
        // 줄 전체가 개발 빌드 펼치기 - 한 줄로 훑고, 궁금한 업데이트만 연다
        <details className="upd-fold" data-testid={`updates-builds-${entry.version}`}>
          <summary className="upd-row">
            <EntryRow entry={entry}>
              <span className="upd-count">
                {count}
                <ChevronRight size={14} strokeWidth={1.75} className="upd-chevron" aria-hidden />
              </span>
            </EntryRow>
          </summary>
          <BuildDays builds={entry.builds} />
        </details>
      ) : (
        <div className="upd-row">
          <EntryRow entry={entry}>{entry.build_count > 0 && (
            <span className="upd-count" data-summary="">
              {count}
            </span>
          )}</EntryRow>
        </div>
      )}
    </li>
  );
}

function BuildDays({ builds }: { builds: readonly UpdateBuild[] }) {
  const { lang } = useI18n();
  return (
    <div className="upd-days">
      {groupBuildsByDate(builds).map((day) => (
        <section key={day.date} className="upd-day">
          <h4 className="upd-day-date">{formatUpdateDay(day.date, lang)}</h4>
          <ul>
            {day.builds.map((build) => (
              <li key={build.version}>
                {build.text ? (
                  <details className="upd-build">
                    <summary>
                      <span className="upd-build-version">{build.version}</span>
                      <span className="upd-build-title">{build.title}</span>
                    </summary>
                    <p className="upd-build-text">{build.text}</p>
                  </details>
                ) : (
                  <div className="upd-build">
                    <span className="upd-build-version">{build.version}</span>
                    <span className="upd-build-title">{build.title}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function HotfixItem({ entries }: { entries: readonly UpdateEntry[] }) {
  const { t, lang } = useI18n();
  const newest = entries[0];
  const titles = entries.map((entry) => entry.builds[0]?.title ?? entry.topics[0] ?? "").join(" · ");
  return (
    <li className="upd-item" data-status={newest.status} data-kind="hotfix" data-testid={`updates-hotfixes-${newest.version}`}>
      <span className="upd-node" aria-hidden />
      <details className="upd-fold">
        <summary className="upd-row">
          <span className="upd-version">{`${entries.at(-1)?.version}–${newest.version}`}</span>
          <span className="upd-date">{formatUpdateDay(newest.date, lang)}</span>
          <StatusPill entry={newest} />
          <span className="upd-topics-line">
            {titles}
          </span>
          <span className="upd-count">
            {t("updates.hotfix", { count: entries.length })}
            <ChevronRight size={14} strokeWidth={1.75} className="upd-chevron" aria-hidden />
          </span>
        </summary>
        <ul className="upd-compact">
          {entries.map((entry) => (
            <li key={entry.version}>
              <span className="upd-build-version">{entry.version}</span>
              <span className="upd-build-title">{entry.builds[0]?.title ?? entry.topics[0] ?? ""}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function EarlyItem({ entries }: { entries: readonly UpdateEntry[] }) {
  const { t, lang } = useI18n();
  return (
    <li className="upd-item" data-status="early" data-testid="updates-early">
      <span className="upd-node" aria-hidden />
      <details className="upd-fold">
        <summary className="upd-row">
          <span className="upd-version">{`${entries.at(-1)?.version}–${entries[0].version}`}</span>
          <span className="upd-date">{`${formatUpdateDay(entries.at(-1)?.date ?? "", lang)}~`}</span>
          <span />
          <span className="upd-topics-line">{t("updates.early")}</span>
          <span className="upd-count">
            {t("updates.releases", { count: entries.length })}
            <ChevronRight size={14} strokeWidth={1.75} className="upd-chevron" aria-hidden />
          </span>
        </summary>
        <ul className="upd-compact">
          {entries.map((entry) => (
            <li key={entry.version}>
              <span className="upd-build-version">{entry.version}</span>
              <span className="upd-date">{formatUpdateDay(entry.date, lang)}</span>
              <span className="upd-build-title">{entry.topics[0] ?? ""}</span>
              {(entry.status === "deployed" || entry.status === "shipped_with") && <StatusPill entry={entry} />}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function Overview({ log }: { log: UpdateLog }) {
  const { t, lang } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const overview = readOverview(log);
  if (overview === null) return null;
  const milestones = pickMilestones(log);

  return (
    <div ref={frame} className="upd-overview" data-testid="updates-overview">
      <div className="upd-hero">
        <div className="min-w-0">
          <p className="upd-hero-title">{t("updates.overview.title", { days: overview.days })}</p>
          <p className="upd-hero-sub">{t("updates.overview.sub", { releases: overview.releases, deploys: overview.deploys, builds: overview.builds })}</p>
        </div>
        {/* 화면 가득을 브라우저가 거절해도(정책 · 이미 가득) 그대로 보면 된다 - 알릴 것이 없다 */}
        <button type="button" className={`${BUTTON_SECONDARY} upd-fullscreen`} data-testid="updates-fullscreen" onClick={() => void frame.current?.requestFullscreen?.().catch(() => undefined)}>
          <Maximize2 size={15} strokeWidth={1.5} aria-hidden />
          {t("updates.fullscreen")}
        </button>
      </div>
      <div className="upd-axis" aria-hidden>
        <span className="upd-axis-bar" />
        {milestones.map((entry) => (
          <span
            key={entry.version}
            className="upd-axis-dot"
            data-status={entry.status}
            style={{ "--at": `${readAxisPosition(entry.deployed_on ?? entry.date, overview)}%` } as CSSProperties}
          />
        ))}
        <span className="upd-axis-tick" data-edge="start">
          {formatUpdateDay(overview.firstDate, lang, true)}
        </span>
        <span className="upd-axis-tick" data-edge="end">
          {formatUpdateDay(overview.lastDate, lang, true)}
        </span>
      </div>
      <ol className="upd-cards">
        {milestones.map((entry) => (
          <li key={entry.version} className="upd-card" data-status={entry.status} data-testid={`updates-card-${entry.version}`}>
            <div className="upd-card-head">
              <span className="upd-card-version" data-words={entry.kind === "unreleased" ? "" : undefined}>
                {entry.kind === "unreleased" ? t("updates.unreleased") : entry.version}
              </span>
              <StatusPill entry={entry} />
            </div>
            <p className="upd-card-date">{formatUpdateDay(entry.date, lang)}</p>
            <ul className="upd-card-topics">
              {readTopics(entry, CARD_TOPICS).map((topic, at) => (
                <li key={`${at}:${topic}`}>{topic}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
