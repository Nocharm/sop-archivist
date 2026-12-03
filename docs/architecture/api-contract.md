# API 계약 (v2)

프런트와 백엔드가 맞춘 v2 API 계약이다. **지금은 묶음 API 절만 있고, API를 더하거나 바꾸는 모듈이 같은 커밋에서 그 절을 더한다**(착수 결정 K8). 옛 v1 AI 계약은 태그 `v1-final`의 이 파일에 있다.

공통:

- 경로 앞은 모두 `/api`다(nginx와 Next rewrites가 backend로 넘긴다). 본문은 JSON, 시각은 KST(`+09:00`) ISO 문자열.
- 인증: Keycloak Bearer 토큰, 로컬 dev 모드는 `X-Dev-User: <login_id>` 헤더.
- 업무 규칙 거절은 `detail = {"code": "<code>", ...문맥}` 한 가지 모양이다(backend `app/sop/errors.raise_rule`). 화면은 `rule.<code>` 문구(en · ko)로 보인다. 입력 형식 오류는 FastAPI 기본 422(`detail = [{type, loc, msg}]`)다.
- **쓰기는 읽은 `revision`을 싣는다.** 묶음 아래의 쓰기는 모두 `bundles.revision`을 하나 올리고, 요청이 든 값이 지금과 다르면 409 `revision_conflict`다 — 화면은 묶음을 다시 읽고 알린다. 겹치는 대상만 가리는 더 정교한 장치는 두지 않는다(착수 결정 K1).

```json
{"detail": {"code": "revision_conflict", "conflicts": [{"entity": "bundle", "id": 12, "current_revision": 7}]}}
```

## 1. 묶음 — `/api/bundles`

묶음 경로(`/api/bundles/{id}…`)는 **구성원이거나 `bundle.admin`일 때만** 열린다. 아니면 있는 묶음도 없는 묶음과 같은 404 `bundle_not_found`다(있는지도 알리지 않는다). 판정 차례는 계정 활성(403 `inactive_account`) → 구성원(404) → 역할(403 `role_required`, `roles`에 필요한 역할).

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles` | 로그인(활성 계정) | — | `BundleListItem[]` — 내가 구성원인 묶음, `bundle.admin`이면 전부. 최근에 고친 것부터. 씨앗 묶음(`is_seed`)은 `reference.manage`에게만 |
| `POST /bundles` | `bundle.create` | `{title, output_lang, default_justification?}` | 201 `Bundle` — 만든 사람이 `owner` |
| `GET /bundles/{id}` | 구성원 · `bundle.admin` | — | `Bundle` |
| `PATCH /bundles/{id}` | owner | `{revision, title?, default_justification?}` (둘 중 하나는 있어야 한다) | `Bundle` |
| `DELETE /bundles/{id}?revision=N` | owner · `bundle.admin` | — | 204 — 묶음과 그 아래 전부(CASCADE) |
| `GET /bundles/{id}/members` | 구성원 · `bundle.admin` | — | `Member[]` |
| `POST /bundles/{id}/members` | owner | `{revision, login_id, role}` | `Bundle` — 없으면 더하고, 있으면 역할을 바꾼다(같은 역할이면 아무것도 바꾸지 않고 `revision`도 그대로) |
| `DELETE /bundles/{id}/members/{login_id}?revision=N` | owner | — | `Bundle` |

입력:

- `title`: 앞뒤 공백을 걷고 1~200자. `default_justification`: 0~2,000자(빈 글자 허용). 둘 다 NUL · 짝 없는 서로게이트는 422.
- `output_lang`: `"ko"` | `"en"`, **기본값 없음**(빠지면 422). **만든 뒤에는 바꾸지 못한다** — `PATCH`는 모르는 칸을 받지 않아 `output_lang`을 보내면 422다.
- `role`: `"owner"` | `"editor"`. `revision`: 1 이상 정수.

응답 꼴:

```ts
interface BundleListItem {
  id: number;
  code: string;              // "BND-0012" — id에서 만든 순차 코드, 유일
  title: string;
  output_lang: "ko" | "en";
  my_role: "owner" | "editor" | null;   // 구성원이 아닌 채 보는 묶음(bundle.admin)이면 null
  n_asis_docs: number;       // 올린 As-is 문서 수
  n_tobe_docs: number;       // 올린 To-be 문서 수
  progress: { groups: number; assigned: number };   // As-is 번호 묶음 수와 그 가운데 To-be가 정해진 수
  updated_at: string;
}

interface Bundle extends BundleListItem {
  default_justification: string;
  members: Member[];         // owner 먼저, 그 안에서는 login_id 순
  revision: number;
}

interface Member {
  login_id: string;
  role: "owner" | "editor";
  name: string;
  korean_name: string;
  active: boolean;           // 직원 목록에 없거나 퇴직자면 false — 묶음을 열지 못하는 구성원
}
```

- `n_asis_docs` · `n_tobe_docs` · `progress`는 문서와 매핑의 표가 생기기 전이라 지금은 모두 0이다. 그 표를 만드는 모듈이 채우고 이 줄을 지운다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 403 | `inactive_account` | 직원 목록에 없거나 퇴직한 계정 | — |
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin`을 받지 않는 길에서는 관리자도 같다) | — |
| 403 | `role_required` | 구성원이지만 역할이 모자람 | `roles` |
| 409 | `revision_conflict` | 요청의 `revision`이 지금과 다름 | `conflicts[{entity: "bundle", id, current_revision}]` |
| 409 | `last_owner` | 묶음을 열 수 있는 마지막 owner를 빼거나 editor로 내리려 함(퇴직했거나 직원 목록에 없는 owner는 세지 않는다) | — |
| 422 | `unknown_member` | 더하려는 사람이 직원 목록에 없거나 퇴직함 | `login_ids` |
| 422 | `too_many_members` | 구성원이 상한(200명)에 닿음 | `limit` |
| 404 | `member_not_found` | 빼려는 사람이 구성원이 아님 | — |

- `POST /bundles`에 권한이 없으면 403이고 `detail`은 문자열 `missing permission: bundle.create`다(권한 의존성의 공통 꼴).
- 쓰기 기록: 묶음 아래의 쓰기마다 `bundle_events` 한 줄이 남는다(`kind` — `bundle.create` · `bundle.update` · `member.add` · `member.role` · `member.remove`, `payload`에는 ID와 대상만). 읽는 API는 아직 없다 — 되돌리기를 만드는 모듈이 더한다.

## 2. 그대로인 API

인증 · 내 정보 · 디렉터리 · 권한 · 관리 API(`/api/auth/*` · `/api/me` · `/api/directory/*` · `/api/access/*` · `/api/admin/*` · `/api/health`)는 v1과 같다. 응답 타입은 `frontend/src/lib/api.ts`, 구조는 `docs/architecture/backend.md` 2~4절.

## 3. 없어진 API

v1의 문서 · 단위 · 판단 · 결과물 · 검토 · To-Be 목록 · 참조 지도 · EQUIS · AI 작업 · AI 지침 · 표준 골격 API(`/api/bundles/{id}/documents…` · `/units` · `/groups` · `/outputs` · `/review` · `/tobe` · `/ai/*`, `/api/ai/jobs/recent`, `/api/map…`, `/api/admin/guidelines` · `/outline` · `/bundles` 등)는 모두 404다.
