// 백엔드 REST 호출 공용 래퍼 — 인증 헤더 선택·FastAPI detail 추출·ApiError. 화면별 API 함수는 이 파일에 얹는다.
// 경로는 `/api` 뒤만 적는다(`apiFetch("/me")` → `/api/me`). 개발 서버는 next.config rewrites, 운영은 nginx가 backend로 넘긴다.

import { getStoredDevUser } from "./dev-auth";
import { reportServerError, shouldReportServerError } from "./server-error";

// 인증 토큰 — Providers가 Keycloak 로그인 후 주입한다. dev 모드면 null로 두고 X-Dev-User를 쓴다.
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

/** 조용히 토큰을 다시 받는 쪽 - 새 access token, 받지 못하면 null이나 예외. Keycloak 모드에서만 Providers가 꽂는다 */
export type TokenRenewer = () => Promise<string | null>;

let tokenRenewer: TokenRenewer | null = null;
// 같은 때 401을 받은 요청들이 함께 기다리는 한 번의 갱신 - 끝나면 비워 다음 401은 새로 받는다
let renewal: Promise<string | null> | null = null;
const RENEW_RETRY_MS = 30_000; // 조용한 갱신이 실패한 뒤 다시 해 보기까지(ms) - 줄이면 세션이 끝난 탭의 주기 요청(AI 작업 · 알림)마다 Keycloak을 두드린다
let renewalFailedAt: number | null = null;
// 갱신해 받았는데 서버가 또 401을 낸 토큰 - 만료가 아닌 까닭이라 이 토큰으로 나간 요청은 다시 갱신하지 않는다(요청마다 갱신이 되풀이되지 않게)
let rejectedToken: string | null = null;

export function setTokenRenewer(renewer: TokenRenewer | null): void {
  if (renewer === tokenRenewer) return; // Providers가 렌더마다 같은 것을 꽂는다 - 아래 상태를 그때마다 지우지 않게
  tokenRenewer = renewer;
  renewalFailedAt = null;
  rejectedToken = null;
}

/**
 * 서버 대신 답하는 것(Assign 연습, lib/practice/player.ts) - 요청마다 먼저 묻고, null이면 그 요청은 서버로 간다.
 * 모든 요청이 sendToServer 한 곳을 지나므로 끼운 동안에는 답하는 쪽이 놓아 준 것만 서버에 닿는다.
 */
export type ApiStandIn = (path: string, method: string, body: unknown) => Promise<Response> | null;

let apiStandIn: ApiStandIn | null = null;

export function setApiStandIn(standIn: ApiStandIn | null): void {
  apiStandIn = standIn;
}

/** HTTP 오류 응답. status 0은 서버에 닿지 못한 네트워크 오류, detail은 사람이 읽을 수 있게 정리한 서버 사유. */
export class ApiError extends Error {
  /** SOP API의 업무 규칙 거절 - detail이 {code, ...문맥} 모양일 때만 있다(backend app/sop/errors.raise_rule) */
  rule: ApiRule | null = null;
  /** 서버가 붙인 요청 번호(X-Request-Id) - 서버 로그 · Usage 오류 목록에서 이 요청을 찾는다. 서버에 닿지 못했으면 null */
  requestId: string | null = null;

  constructor(
    readonly status: number,
    readonly detail: string,
    message: string = `API request failed: ${status}${detail ? ` - ${detail}` : ""}`,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiRule {
  code: string;
  [context: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// FastAPI는 문자열 detail(업무 오류) 또는 {msg} 배열(422 검증 실패)을 준다. JSON이 아니면(프록시 오류 등) 원문 그대로.
function extractRule(bodyText: string): ApiRule | null {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (isRecord(parsed) && isRecord(parsed.detail) && typeof parsed.detail.code === "string") {
      return { ...parsed.detail, code: parsed.detail.code };
    }
  } catch {
    // JSON 아님 - 규칙 거절이 아니다
  }
  return null;
}

function extractDetail(bodyText: string): string {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (isRecord(parsed)) {
      const { detail } = parsed;
      if (typeof detail === "string") return detail;
      if (Array.isArray(detail)) {
        const msgs = detail.flatMap((item: unknown) =>
          isRecord(item) && typeof item.msg === "string" ? [item.msg] : [],
        );
        if (msgs.length > 0) return msgs.join("; ");
      }
    }
  } catch {
    // JSON 아님 - 원문 폴백
  }
  return bodyText;
}

/**
 * `/api` 아래 엔드포인트 호출. 토큰이 있으면 Bearer, 없고 dev 사용자가 저장돼 있으면 X-Dev-User.
 * init.headers는 일반 객체로 넘긴다(Headers 인스턴스는 펼쳐지지 않는다).
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await sendRequest(path, init);
  if (response.status === 204) {
    // 본문 없음 - 호출자는 T를 void로 둔다
    return undefined as T;
  }
  return (await response.json()) as T;
}

/** 파일 내려받기(Excel 등) - 인증 헤더가 필요해 <a href>로는 받지 못한다. 오류는 apiFetch와 같은 ApiError */
export async function apiFetchBlob(path: string, init?: RequestInit): Promise<Blob> {
  const response = await sendRequest(path, init);
  return response.blob();
}

/** Content-Disposition에서 저장 이름 - filename*=UTF-8''…(퍼센트 인코딩)을 먼저, 없으면 filename="…", 둘 다 없으면 null */
export function readDispositionFileName(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // 깨진 인코딩 - 아래 ASCII 이름으로 넘어간다
    }
  }
  const plain = /filename\s*=\s*"([^"]*)"/i.exec(header);
  return plain ? plain[1] : null;
}

/** 파일과 서버가 지은 저장 이름 · 응답 머리를 함께 받는다 - 이름 헤더가 없으면 fileName은 null */
export async function apiFetchBlobWithName(path: string): Promise<{ blob: Blob; fileName: string | null; headers: Headers }> {
  const response = await sendRequest(path);
  return { blob: await response.blob(), fileName: readDispositionFileName(response.headers.get("Content-Disposition")), headers: response.headers };
}

async function sendToServer(path: string, method: string, token: string | null, init?: RequestInit): Promise<Response> {
  const answer = apiStandIn?.(path, method, typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : (init?.body ?? null)) ?? null;
  if (answer !== null) return answer;
  const headers: Record<string, string> = {};
  // multipart 같은 비문자열 body에는 브라우저가 Content-Type을 직접 정해야 하므로 문자열 body에만 JSON을 선언한다.
  if (typeof init?.body === "string") {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    // 요청마다 읽는다 - 모듈 변수에 캐시하면 사용자 전환 직후 첫 요청이 이전 사용자로 나간다.
    const devUser = getStoredDevUser();
    if (devUser) headers["X-Dev-User"] = devUser;
  }
  try {
    return await fetch(`/api${path}`, { ...init, headers: { ...headers, ...init?.headers } });
  } catch (e) {
    // 호출자가 일부러 취소한 요청은 오류가 아니다.
    // (이름으로 판별 - jsdom처럼 DOMException이 Error 하위 타입이 아닌 환경에서도 같게 동작한다)
    if (isRecord(e) && e.name === "AbortError") throw e;
    throw new ApiError(0, e instanceof Error ? e.message : String(e), `API ${method} ${path} failed: network error`);
  }
}

// 다시 보내도 같은 본문이 나가는 것만 - 스트림은 한 번 읽으면 비어 다시 보낼 수 없다
function isReplayableBody(body: RequestInit["body"]): boolean {
  return (
    body === undefined ||
    body === null ||
    typeof body === "string" ||
    body instanceof FormData ||
    body instanceof URLSearchParams ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body)
  );
}

async function renewToken(renewer: TokenRenewer): Promise<string | null> {
  try {
    const token = await renewer();
    if (!token) {
      renewalFailedAt = Date.now();
      return null;
    }
    renewalFailedAt = null;
    // AuthGate가 새 사용자로 다시 그려지기 전에 나가는 요청도 새 토큰을 싣게 바로 바꿔 둔다
    authToken = token;
    return token;
  } catch (e) {
    renewalFailedAt = Date.now();
    console.warn("silent token renewal failed", e);
    return null;
  }
}

/** 401을 받은 요청이 다시 보낼 토큰 - 받지 못하면 null(그러면 처음 401을 그대로 알린다) */
function getRenewedToken(sentToken: string): Promise<string | null> {
  // 이 요청이 나간 뒤 토큰이 바뀌었으면 다시 받지 않는다 - 다른 요청의 갱신이 끝났으면 그 토큰으로 보내고,
  // 로그아웃했으면(null) 다시 보내지 않는다(여기서 갱신하면 로그아웃한 사람이 조용히 다시 로그인된다)
  if (authToken !== sentToken) return Promise.resolve(authToken);
  if (tokenRenewer === null || sentToken === rejectedToken) return Promise.resolve(null);
  if (renewal === null && renewalFailedAt !== null && Date.now() - renewalFailedAt < RENEW_RETRY_MS) return Promise.resolve(null);
  // .finally는 늘 다음 차례에 돌아 renewal에 담긴 뒤에 비운다(갱신이 동기로 던져도)
  renewal ??= renewToken(tokenRenewer).finally(() => {
    renewal = null;
  });
  return renewal;
}

async function sendRequest(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  const sentToken = authToken;
  let response = await sendToServer(path, method, sentToken, init);

  // 백그라운드 갱신이 한 번 실패하면(덮개 닫음 · 네트워크 끊김) 새로고침 전까지 모든 요청이 401이고, 다시 로그인하면 쓰던 글이 사라진다.
  // 토큰으로 보낸 요청만 한 번 조용히 다시 받아 한 번 다시 보낸다 - dev 모드(토큰 없음)와 갱신 실패는 지금처럼 401을 알린다.
  if (response.status === 401 && sentToken !== null && isReplayableBody(init?.body) && !init?.signal?.aborted) {
    const renewedToken = await getRenewedToken(sentToken);
    if (renewedToken !== null && !init?.signal?.aborted) {
      response = await sendToServer(path, method, renewedToken, init);
      if (response.status === 401) rejectedToken = renewedToken;
    }
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    const rule = extractRule(bodyText);
    const detail = rule ? rule.code : extractDetail(bodyText);
    const error = new ApiError(
      response.status,
      detail,
      `API ${method} ${path} failed: ${response.status}${detail ? ` - ${detail}` : ""}`,
    );
    error.rule = rule;
    error.requestId = response.headers.get("X-Request-Id");
    // 5xx는 화면마다의 문구와 따로 번호를 알린다 - 번호가 없으면(프록시가 대신 답함) 찾을 길이 없어 띄우지 않는다
    if (error.requestId && shouldReportServerError(response.status, path)) reportServerError(error.requestId);
    throw error;
  }
  return response;
}

/** GET /api/me - 로그인한 사람의 신원과 유효 권한. 직원 행이 없으면(HR 동기화 전 첫 로그인) 신원 칸은 빈 문자열, permissions는 빈 배열. */
export interface Me {
  login_id: string;
  name: string;
  korean_name: string;
  department: string;
  dept_path: string;
  is_sysadmin: boolean;
  permissions: string[];
  /** 권한 키 → 출처(유효 권한 조회와 같은 모양). sysadmin이면 빈 객체다. */
  sources: Record<string, EffectiveSource[]>;
  auth_mode: "keycloak" | "dev";
  ai_enabled: boolean;
  /** 오늘 이전 마지막 접속일의 첫 접속 시각(KST 하루 단위). 처음 쓰는 날은 null */
  last_login_at: string | null;
  /** FEEDBACK_URL(http(s)만) - 비면 사용자 메뉴의 Send feedback을 숨긴다 */
  feedback_url: string;
}

export function getMe(): Promise<Me> {
  return apiFetch<Me>("/me");
}

// ── 관리 화면 API (Task 10) - 필드 이름은 backend 응답 모델(routers/access.py·admin.py·directory.py) 그대로 ──

/** 부여 대상 종류 - user는 login_id, dept는 dept_code가 subject_id다. */
export type SubjectType = "user" | "dept";

/** GET /api/access/roles 한 줄 - permissions는 이름순(표시 순서는 화면이 카탈로그 순서로 다시 정한다). */
export interface Role {
  id: number;
  name: string;
  description: string;
  permissions: string[];
  grant_count: number;
}

export interface RoleInput {
  name: string;
  description: string;
  permissions: string[];
}

/** 대상이 사라진 부여(조직 개편·퇴직)는 지워지지 않고 subject_missing=true, subject_name=""로 온다. */
export interface Grant {
  id: number;
  subject_type: SubjectType;
  subject_id: string;
  subject_name: string;
  subject_missing: boolean;
  role_id: number | null;
  role_name: string | null;
  permission: string | null;
  created_by: string;
  created_at: string;
}

/** role_id와 permission 중 정확히 하나만 보낸다(둘 다·둘 다 없음은 422). */
export interface GrantInput {
  subject_type: SubjectType;
  subject_id: string;
  role_id?: number;
  permission?: string;
}

export interface GrantBatchInput {
  add?: GrantInput[];
  remove?: number[];
}

/** added·removed는 실제로 바뀐 것, skipped는 이미 있던 추가, unknown은 대상·역할·권한이 없는 추가, missing은 이미 없던 회수. */
export interface GrantBatchResult {
  added: Grant[];
  removed: number[];
  skipped: GrantInput[];
  unknown: GrantInput[];
  missing: number[];
}

/** 사내 AI가 읽은 지시 한 줄 - 대상 글마다 맞은 직원·부서(0개면 목록에 없음, 2개 이상이면 동명이인), 역할·권한은 없으면 null. */
export interface GrantAiLine {
  line: number;
  action: "add" | "remove";
  subjects: { written: string; matches: { subject_type: SubjectType; subject_id: string }[] }[];
  roles: { written: string; role_id: number | null }[];
  permissions: { written: string; permission: string | null }[];
}

export interface GrantAiResult {
  lines: GrantAiLine[];
  /** 실제로 읽은 모델 */
  model: string;
  /** 먼저 불렀지만 답하지 못해 model이 대신 읽었다 - 넘기지 않았으면 빈 글 */
  switched_from: string;
}

/** 변경 기록 한 줄 - action은 role.create|update|delete, grant.add|remove. detail 모양은 action마다 다르다. */
export interface AuditEvent {
  id: number;
  occurred_at: string;
  actor: string;
  action: string;
  detail: Record<string, unknown>;
}

export interface EffectiveSource {
  kind: SubjectType;
  subject_id: string;
  subject_name: string;
  /** 역할로 받았으면 역할 이름, 권한 직접 부여면 null */
  role: string | null;
}

/** 유효 권한 조회 - sysadmin이면 sources가 비고 permissions는 카탈로그 전부다. */
export interface EffectiveAccess {
  login_id: string;
  known: boolean;
  active: boolean;
  is_sysadmin: boolean;
  permissions: string[];
  sources: Record<string, EffectiveSource[]>;
}

export interface DirectoryUser {
  login_id: string;
  name: string;
  korean_name: string;
  department: string;
  dept_code: string | null;
  dept_path: string;
}

export interface Department {
  dept_code: string;
  parent_dept_code: string | null;
  name: string;
  name_ko: string;
  level: number;
}

export interface HrSyncSummary {
  scanned: number;
  upserted: number;
  deactivated: number;
  deleted: number;
  skipped: number;
  org_mismatches: number;
  truncated_levels: number;
  departments_upserted: number;
  aborted_reason: string | null;
  created: number;
  reactivated: number;
  duplicates: number;
  managed: number;
  mass_departure: boolean;
}

export interface HrSyncPreview {
  scanned: number;
  skipped: number;
  would_upsert: number;
  would_deactivate: number;
  would_delete: number;
  org_mismatches: number;
  truncated_levels: number;
  korean_overwrites: number;
  new_login_ids: string[];
  delete_login_ids: string[];
  case_mismatches: string[];
}

export interface HrSyncRun {
  id: number;
  ran_at: string;
  outcome: string;
  detail: string | null;
  scanned: number;
  created: number;
  deactivated: number;
  reactivated: number;
  deleted: number;
  skipped: number;
  duplicates: number;
  managed: number;
  mass_departure: boolean;
}

/** (job, outcome)별 최신 1행 */
export interface BatchRun {
  job: string;
  outcome: string;
  ran_at: string;
  detail: string | null;
}

export interface AiPing {
  ok: boolean;
  model: string;
  latency_ms: number;
  reply_ok: boolean;
}

/** KST 하루치 AI 호출 집계 - date는 YYYY-MM-DD */
export interface AiUsageDay {
  date: string;
  calls: number;
  failed: number;
  prompt_tokens: number;
  completion_tokens: number;
}

export function listRoles(): Promise<Role[]> {
  return apiFetch<Role[]>("/access/roles");
}

export function createRole(body: RoleInput): Promise<Role> {
  return apiFetch<Role>("/access/roles", { method: "POST", body: JSON.stringify(body) });
}

export function updateRole(id: number, body: RoleInput): Promise<Role> {
  return apiFetch<Role>(`/access/roles/${id}`, { method: "PUT", body: JSON.stringify(body) });
}

export function deleteRole(id: number): Promise<void> {
  return apiFetch<void>(`/access/roles/${id}`, { method: "DELETE" });
}

export function listGrants(): Promise<Grant[]> {
  return apiFetch<Grant[]>("/access/grants");
}

export function addGrant(body: GrantInput): Promise<Grant> {
  return apiFetch<Grant>("/access/grants", { method: "POST", body: JSON.stringify(body) });
}

/** 회수를 먼저, 추가를 나중에 한 트랜잭션으로 - 이미 있는 것·없는 것은 거절하지 않고 결과로 온다. 요청당 추가·회수 각 200개까지. */
export function batchGrants(body: GrantBatchInput): Promise<GrantBatchResult> {
  return apiFetch<GrantBatchResult>("/access/grants/batch", { method: "POST", body: JSON.stringify(body) });
}

/** 지시를 사내 AI로 읽기만 한다 - 아무것도 바꾸지 않는다. 반영은 batchGrants로. AI가 꺼져 있으면 503. */
export function readGrantsWithAi(text: string): Promise<GrantAiResult> {
  return apiFetch<GrantAiResult>("/access/grants/ai-read", { method: "POST", body: JSON.stringify({ text }) });
}

export function removeGrant(id: number): Promise<void> {
  return apiFetch<void>(`/access/grants/${id}`, { method: "DELETE" });
}

/** limit을 생략하면 서버 기본(100). 서버는 500으로 자른다. before(기록 id)를 주면 그보다 먼저 남은 기록부터 이어 받는다. */
export function listAudit(limit?: number, before?: number): Promise<AuditEvent[]> {
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (before !== undefined) params.set("before", String(before));
  const query = params.toString();
  return apiFetch<AuditEvent[]>(query ? `/access/audit?${query}` : "/access/audit");
}

export function getEffective(loginId: string): Promise<EffectiveAccess> {
  return apiFetch<EffectiveAccess>(`/access/effective/${encodeURIComponent(loginId)}`);
}


/** 재직자 전원 - 피커가 한 번 받아 브라우저에서 순위를 매긴다(directory-cache) */
export function listDirectoryAll(): Promise<DirectoryUser[]> {
  return apiFetch<DirectoryUser[]>("/directory/all");
}

export function listDepartments(): Promise<Department[]> {
  return apiFetch<Department[]>("/departments");
}

export function runHrSync(): Promise<HrSyncSummary> {
  return apiFetch<HrSyncSummary>("/admin/hr-sync", { method: "POST" });
}

export function getHrSyncPreview(): Promise<HrSyncPreview> {
  return apiFetch<HrSyncPreview>("/admin/hr-sync/preview");
}

export function listHrSyncRuns(): Promise<HrSyncRun[]> {
  return apiFetch<HrSyncRun[]>("/admin/hr-sync/runs");
}

export function listBatchRuns(): Promise<BatchRun[]> {
  return apiFetch<BatchRun[]>("/admin/batch-runs");
}

/** model을 주면 그 모델로(꺼 둔 모델도 점검할 수 있다), 없으면 env 기본 모델로 */
export function pingAi(model?: string): Promise<AiPing> {
  return apiFetch<AiPing>("/admin/ai/ping", model === undefined ? { method: "POST" } : { method: "POST", body: JSON.stringify({ model }) });
}

/** 모델 상태 - 사람이 쓴 호출의 사용량 행에서 읽는다(주기 점검의 호출은 섞이지 않는다). dot: 마지막 호출 성공 ok · 실패 down · 기록 없음 none, latency_ms는 최근 성공 10건의 중간값 */
export interface AiModelStatus {
  dot: "ok" | "down" | "none";
  last_ok_at: string | null;
  last_failed_at: string | null;
  failed_24h: number;
  latency_ms: number | null;
}

/** AI를 쓰는 기능 - 백엔드 AI_MODEL_FEATURES와 같은 차례 */
export type AiFeatureKey = "section_rank" | "change_summary" | "grant_ai" | "manual_chat";

/** 주기 점검이 마지막으로 본 결과 - 서버를 다시 띄운 뒤 첫 점검까지는 없다. latency_ms가 null이면 방금 쓰인 모델이라 점검을 건너뛴 것 */
export interface AiModelCheck {
  checked_at: string;
  is_ok: boolean;
  latency_ms: number | null;
  /** 실패 코드(성공이면 빈 글) - 화면 글은 i18n ai.error.<code> */
  code: string;
}

/** 모델을 켜거나 끈 관리자 - 이름이 없으면(직원 명부에 없음) login_id를 보인다 */
export interface AiActor {
  login_id: string;
  name: string;
  korean_name: string;
}

/** 선택자(selector): 서버가 여럿이면 "서버::모델", 하나면 모델 이름 */
export interface AiModel {
  selector: string;
  endpoint: string;
  model: string;
  /** 관리자가 준 보일 이름(없으면 null - "서버 / 모델"). 화면에만, 요청에는 selector */
  display_name: string | null;
  is_enabled: boolean;
  /** 꺼져 있으면 끈 쪽 - admin 관리자(저절로 켜지지 않는다) · auto 주기 점검(다시 답하면 켜진다) */
  off_by: "admin" | "auto" | null;
  /** 자동으로 꺼진 까닭(실패 코드) */
  off_cause: string | null;
  /** 켜짐 · 꺼짐이 마지막으로 바뀐 때 */
  state_at: string | null;
  state_by: AiActor | null;
  /** 이 모델을 부르기로 한 기능(지정 · 기본) - 꺼져 있어도 남는다 */
  used_by: AiFeatureKey[];
  /** 다른 모델이 꺼져 지금 이 모델이 대신 답하는 기능 */
  standing_in_for: AiFeatureKey[];
  /** 이 모델을 끄면 대신 답할 모델 선택자 - 없으면 빈 글(끄면 AI가 멈춘다) */
  stand_in: string;
  status: AiModelStatus;
  check: AiModelCheck | null;
}

/** is_missing: 지정한 모델이 env에서 빠졌다 - wanted는 기본 모델. is_switched: wanted가 꺼져 있어 effective가 대신 답한다(effective가 빈 글이면 켜진 모델이 없다) */
export interface AiFeature {
  feature: AiFeatureKey;
  assigned: string | null;
  wanted: string;
  effective: string;
  is_missing: boolean;
  is_switched: boolean;
}

/** 켜짐 · 꺼짐이 바뀐 기록 한 줄 - cause: 실패 코드 · recovered(다시 답함) · checked(관리자가 점검해 켬) · 빈 글(관리자가 직접) */
export interface AiModelEvent {
  at: string;
  model: string;
  is_enabled: boolean;
  is_auto: boolean;
  by: AiActor | null;
  cause: string;
}

/** 주기 점검 설정(서버 env) - is_running이 거짓이면 점검이 돌지 않는다 */
export interface AiHealth {
  is_running: boolean;
  interval_seconds: number;
  fail_threshold: number;
  ok_threshold: number;
}

export interface AiModels {
  enabled: boolean;
  default: string;
  models: AiModel[];
  features: AiFeature[];
  embed: { model: string; status: AiModelStatus } | null;
  health: AiHealth;
  /** 최근 켜짐 · 꺼짐 기록(새것부터) */
  events: AiModelEvent[];
}

export function getAiModels(): Promise<AiModels> {
  return apiFetch<AiModels>("/admin/ai/models");
}

/** 쓰는 모델도 바로 꺼진다 - 그 기능은 차례의 다음 모델이 답한다(지정은 그대로). 선택자에 "/" · ":"가 있어 주소에 싣기 전에 감싼다 */
export function setAiModelEnabled(selector: string, isEnabled: boolean): Promise<AiModels> {
  return apiFetch<AiModels>(`/admin/ai/models/${encodeURIComponent(selector)}`, { method: "PUT", body: JSON.stringify({ is_enabled: isEnabled }) });
}

/** 지금 점검 - 자동으로 꺼진 모델을 바로 불러 보고 답하면 켠다. 답하지 않으면 422 ai_model_unreachable(그대로 꺼져 있다) */
export function checkAiModel(selector: string): Promise<AiModels> {
  return apiFetch<AiModels>("/admin/ai/model-check", { method: "POST", body: JSON.stringify({ model: selector }) });
}

/** 보일 이름 최대 글자 수 - 백엔드 ai_models.DISPLAY_NAME_MAX와 같다 */
export const AI_MODEL_NAME_MAX = 40;

/** 보일 이름 - null(또는 빈 글)이면 지워 "서버 / 모델"로. 다른 모델의 이름 · 기본 이름과 겹치면 409 ai_model_name_taken. 켜짐은 그대로 */
export function setAiModelName(selector: string, name: string | null): Promise<AiModels> {
  return apiFetch<AiModels>(`/admin/ai/models/${encodeURIComponent(selector)}`, { method: "PUT", body: JSON.stringify({ display_name: name }) });
}

/** 서버가 저장 전에 그 모델로 한 번 ping 한다 - 답하지 않으면 422 ai_model_unreachable. null은 기본 모델로 */
export function setAiFeatureModel(feature: AiFeatureKey, model: string | null): Promise<{ features: AiFeature[]; reply_ok: boolean }> {
  return apiFetch<{ features: AiFeature[]; reply_ok: boolean }>(`/admin/ai/features/${feature}`, { method: "PUT", body: JSON.stringify({ model }) });
}

export interface EmbedPing {
  model: string;
  latency_ms: number;
}

/** 임베딩 서버(뜻으로 찾기) 연결 확인 - 답하면 꺼져 있던 뜻으로 찾기가 바로 켜진다 */
export function pingEmbed(): Promise<EmbedPing> {
  return apiFetch<EmbedPing>("/admin/ai/embed-ping", { method: "POST" });
}

/** days를 생략하면 서버 기본(30), 범위는 1~365. */
export function getAiUsage(days?: number): Promise<AiUsageDay[]> {
  return apiFetch<AiUsageDay[]>(days === undefined ? "/admin/ai/usage" : `/admin/ai/usage?days=${days}`);
}
