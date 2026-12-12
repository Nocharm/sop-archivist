// 관리 > Updates의 그리기 모양 - 서버가 판정한 기록을 흐름(줄)과 소개(이정표)로 묶는다. 운영 · 대기 판정은 하지 않는다(backend app/changelog.py).
import type { UpdateBuild, UpdateEntry, UpdateLog } from "./api-updates";
import type { Lang } from "./i18n-messages";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** YYYY-MM-DD를 짧게 - ko "12월 7일", en "Dec 7". 연도를 넘는 기록이 생기면 withYear로 */
export function formatUpdateDay(date: string, lang: Lang, withYear = false): string {
  const [year, month, day] = date.split("-").map(Number);
  if (lang === "ko") return `${withYear ? `${year}년 ` : ""}${month}월 ${day}일`;
  return `${MONTHS_EN[month - 1]} ${day}${withYear ? `, ${year}` : ""}`;
}

/** 칩으로 보일 주제 - 아직 정식 업데이트 전이면 요약이 없어 최근 빌드 제목 몇 개 */
export function readTopics(entry: UpdateEntry, max: number): string[] {
  const topics = entry.topics.length > 0 ? entry.topics : entry.builds.map((build) => build.title);
  return topics.slice(0, max);
}

export type TimelineItem =
  | { kind: "entry"; entry: UpdateEntry }
  /** 잇달아 나온 급한 수정(main에서 바로) 둘 이상 - 한 덩어리로 */
  | { kind: "hotfixes"; entries: UpdateEntry[] }
  /** MAJOR 0(첫 운영 전후의 기반) - 접어 둔다 */
  | { kind: "early"; entries: UpdateEntry[] };

export function buildTimeline(entries: readonly UpdateEntry[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  const early = entries.filter((entry) => entry.version.startsWith("v0."));
  for (const entry of entries) {
    if (entry.version.startsWith("v0.")) continue;
    const last = items.at(-1);
    if (entry.kind === "hotfix" && last?.kind === "hotfixes") last.entries.push(entry);
    else if (entry.kind === "hotfix" && last?.kind === "entry" && last.entry.kind === "hotfix") items[items.length - 1] = { kind: "hotfixes", entries: [last.entry, entry] };
    else items.push({ kind: "entry", entry });
  }
  if (early.length > 0) items.push({ kind: "early", entries: early });
  return items;
}

export interface BuildDay {
  date: string;
  builds: UpdateBuild[];
}

/** 날짜마다 한 덩어리(받은 순서 그대로 - 최신 먼저) */
export function groupBuildsByDate(builds: readonly UpdateBuild[]): BuildDay[] {
  const days: BuildDay[] = [];
  for (const build of builds) {
    const last = days.at(-1);
    if (last?.date === build.date) last.builds.push(build);
    else days.push({ date: build.date, builds: [build] });
  }
  return days;
}

/** 소개 화면의 이정표(오래된 것 먼저) - 첫 기록 · 운영에 올린 번호 · 마지막 태그(대기 중일 때) · 개발 중. 손으로 고르지 않는다 */
export function pickMilestones(log: UpdateLog): UpdateEntry[] {
  const oldest = log.entries.at(-1);
  const picked = log.entries.filter(
    (entry) =>
      entry === oldest ||
      entry.status === "production" ||
      entry.status === "deployed" ||
      entry.status === "in_development" ||
      (entry.status === "waiting" && entry.version === log.tagged),
  );
  return picked.reverse();
}

export interface UpdateOverview {
  firstDate: string;
  lastDate: string;
  /** 첫 기록부터 마지막 기록까지, 양 끝 날 포함 */
  days: number;
  releases: number;
  deploys: number;
  builds: number;
}

const DAY_MS = 86_400_000;

export function readOverview(log: UpdateLog): UpdateOverview | null {
  if (log.entries.length === 0) return null;
  const dates = log.entries.flatMap((entry) => [entry.date, ...entry.builds.map((build) => build.date)]).sort();
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  return {
    firstDate,
    lastDate,
    days: Math.round((Date.parse(lastDate) - Date.parse(firstDate)) / DAY_MS) + 1,
    releases: log.entries.filter((entry) => entry.kind === "release" || entry.kind === "hotfix").length,
    deploys: log.entries.filter((entry) => entry.status === "production" || entry.status === "deployed").length,
    builds: log.entries.reduce((sum, entry) => sum + entry.build_count, 0),
  };
}

/** 날짜 축 위 자리(0~100) - 첫 기록이 0, 마지막이 100 */
export function readAxisPosition(date: string, overview: UpdateOverview): number {
  const span = Date.parse(overview.lastDate) - Date.parse(overview.firstDate);
  if (span <= 0) return 0;
  return Math.round(((Date.parse(date) - Date.parse(overview.firstDate)) / span) * 1000) / 10;
}
