// Usage 탭 순수 규칙 - 지난 기간 대비 글 · 주말 · 막대 높이 · 꺼진 항목 띠 · 기록 창의 갈래와 고치기. 수 · 꺼짐 판정은 서버 값을 그대로 읽는다.
import { buildAuditSummary, formatCount, translateOrRaw } from "@/lib/admin-format";
import type { TFunc } from "@/lib/api-errors";
import type { Recording, RecordingFeature, RecordingGroup, RecordingInput, WriteRow } from "@/lib/api-usage";

export type Trend = "up" | "down" | "flat";

/** 사내 AI · 임베딩 서버를 부르는 기능 - 막대를 AI 색(--st-ai-fill)으로 그린다 */
const AI_FEATURES: ReadonlySet<string> = new Set(["ai.change_summary", "meaning.find", "admin.ai_ping"]);

/** 기록 창의 갈래 차례 - problems에는 기능이 없다 */
export const RECORDING_GROUPS: readonly RecordingGroup[] = ["problems", "write", "read"];

export function formatDelta(value: number, previous: number): { text: string; trend: Trend } {
  const diff = value - previous;
  if (diff === 0) return { text: "0", trend: "flat" };
  return diff > 0 ? { text: `+${formatCount(diff)}`, trend: "up" } : { text: `-${formatCount(-diff)}`, trend: "down" };
}

/** KST 날짜 문자열(YYYY-MM-DD) - 달력 날 그대로 읽는다(UTC 자정으로 두면 요일이 시간대에 흔들리지 않는다) */
export function isWeekend(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** 가장 큰 값을 height로 - 0이 아닌 값은 최소 1(작은 수도 막대가 보이게) */
export function scaleBars(values: readonly number[], height: number): number[] {
  const max = Math.max(0, ...values);
  if (max === 0) return values.map(() => 0);
  return values.map((value) => (value <= 0 ? 0 : Math.max(1, (value / max) * height)));
}

/** today(YYYY-MM-DD)까지 n일 - 사람 표의 14칸 막대가 어느 날인지(서버 last_14와 같은 차례, 오래된 날 먼저) */
export function listLastDays(today: string, count: number): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => new Date(end - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10));
}

/** YYYY-MM-DD → MM-DD(축 · 툴팁의 짧은 날짜) */
export function formatShortDay(day: string): string {
  return day.slice(5);
}

export function isAiFeature(key: string): boolean {
  return AI_FEATURES.has(key);
}

/** 띠 재료 - 서버 off_since를 꺼진 시각 차례로 세우기만 한다 */
export function listOffItems(recording: Recording): { key: string; since: string }[] {
  return Object.entries(recording.off_since)
    .map(([key, since]) => ({ key, since }))
    .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
}

/** off_since 키("group:read" · "feature:original.view") → 문구 키 */
export function getOffItemLabelKey(key: string): string {
  const cut = key.indexOf(":");
  const kind = key.slice(0, cut);
  const name = key.slice(cut + 1);
  return kind === "group" ? `usage.group.${name}` : `usage.feature.${name}`;
}

/** 창의 갈래 - 서버가 보낸 group으로 나누기만 한다(차례는 서버 것) */
export function groupFeatures(features: readonly RecordingFeature[]): Record<"write" | "read", string[]> {
  return {
    write: features.filter((feature) => feature.group === "write").map((feature) => feature.key),
    read: features.filter((feature) => feature.group === "read").map((feature) => feature.key),
  };
}

export function countOffItems(recording: Pick<Recording, "disabled_groups" | "disabled_features">): number {
  return recording.disabled_groups.length + recording.disabled_features.length;
}

/** 창에서 고치는 중인 설정 */
export interface RecordingDraft {
  groups: ReadonlySet<string>;
  features: ReadonlySet<string>;
}

export function readRecordingDraft(recording: Pick<Recording, "disabled_groups" | "disabled_features">): RecordingDraft {
  return { groups: new Set(recording.disabled_groups), features: new Set(recording.disabled_features) };
}

function toggle(set: ReadonlySet<string>, key: string, isOff: boolean): Set<string> {
  const next = new Set(set);
  if (isOff) next.add(key);
  else next.delete(key);
  return next;
}

export function setGroupOn(draft: RecordingDraft, group: string, isOn: boolean): RecordingDraft {
  return { ...draft, groups: toggle(draft.groups, group, !isOn) };
}

export function setFeatureOn(draft: RecordingDraft, key: string, isOn: boolean): RecordingDraft {
  return { ...draft, features: toggle(draft.features, key, !isOn) };
}

export function buildRecordingInput(draft: RecordingDraft): RecordingInput {
  return { disabled_groups: [...draft.groups].sort(), disabled_features: [...draft.features].sort() };
}

export function isSameRecording(draft: RecordingDraft, recording: Pick<Recording, "disabled_groups" | "disabled_features">): boolean {
  const input = buildRecordingInput(draft);
  const saved = buildRecordingInput(readRecordingDraft(recording));
  return input.disabled_groups.join("|") === saved.disabled_groups.join("|") && input.disabled_features.join("|") === saved.disabled_features.join("|");
}

/** 쓰기 기록 한 줄의 "무엇" - 활동 줄은 기능 이름, 권한 줄은 옛 변경 기록과 같은 글(작업 · 역할이나 권한 · 대상) */
export function readWriteLabel(row: WriteRow, t: TFunc): string {
  if (row.kind === "access") {
    const action = row.action ?? "";
    const event = { id: 0, occurred_at: row.at, actor: row.login_id, action, detail: row.detail ?? {} };
    return `${translateOrRaw(t, `audit.action.${action}`, action)} · ${buildAuditSummary(event, t)}`;
  }
  const feature = row.feature ?? "other";
  return translateOrRaw(t, `usage.feature.${feature}`, feature);
}

/** 걸린 시간 - 1초 아래는 ms, 그 위는 소수 한 자리 초 */
export function formatDuration(ms: number): string {
  return ms < 1000 ? `${formatCount(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** CSV 받기 달 목록 - 이번 달(KST)부터 거슬러 count달, 최신 먼저. 서버 상한(24달 · 미래 달 없음)과 같다 */
export function listExportMonths(thisMonth: string, count: number): string[] {
  const [year, month] = thisMonth.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const total = year * 12 + (month - 1) - index;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

/** "YYYY-MM" 두 개 - 문자열 비교가 곧 달 순서다 */
export function isExportRangeValid(from: string, to: string): boolean {
  return from <= to;
}

/** 거름 고르기(Bundle · 사람)의 한 칸 */
export interface PickedOption {
  value: string;
  label: string;
}

/** 고른 칸의 이름을 기억한다 - 이번 목록에 있으면 그 이름, 없으면(기간을 좁혀 목록에서 빠짐) 지난 기억 그대로. 같으면 remembered 자체를 돌려준다(렌더 중 setState 가드) */
export function rememberPicked(options: readonly PickedOption[], value: string, remembered: PickedOption | null): PickedOption | null {
  const found = value === "" ? undefined : options.find((option) => option.value === value);
  if (found === undefined) return remembered;
  if (remembered !== null && remembered.value === found.value && remembered.label === found.label) return remembered;
  return { value: found.value, label: found.label };
}

/** 고른 값이 응답 목록에 없어도 고른 칸은 남긴다 - 이름은 기억한 것, 본 적이 없으면 fallback(맨 id를 보이지 않는다) */
export function keepPicked(options: PickedOption[], value: string, remembered: PickedOption | null, fallback: string): PickedOption[] {
  if (value === "" || options.some((option) => option.value === value)) return options;
  return [...options, { value, label: remembered?.value === value ? remembered.label : fallback }];
}
