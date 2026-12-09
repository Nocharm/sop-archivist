# API 계약 (v2)

프런트와 백엔드가 맞춘 v2 API 계약이다. **API를 더하거나 바꾸는 모듈이 같은 커밋에서 그 절을 더한다**(착수 결정 K8). 지금은 묶음 · 문서 · As-is · To-be 섹션 나무 · 매핑 · 결과 Excel · 섹션 추천(AI 보조 순위 포함) · AI 작업 목록 · 정답표 씨앗 · 추천 점검 절이 있다. 옛 v1 AI 계약은 태그 `v1-final`의 이 파일에 있다.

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
| `PATCH /bundles/{id}` | owner | `{revision, title?, default_justification?}` (둘 중 하나는 있어야 한다) | `Bundle` (값이 모두 같으면 revision · 기록 그대로) |
| `DELETE /bundles/{id}?revision=N` | owner · `bundle.admin` | — | 204 — 묶음과 그 아래 전부(CASCADE: 문서 · 매핑 · AI 작업 · 제안 · 예시 · Seed 기록 · 점검 · 기록). 휴지통 없음. `revision`이 낡았으면 409 |
| `GET /bundles/{id}/members` | 구성원 · `bundle.admin` | — | `Member[]` |
| `POST /bundles/{id}/members` | owner · `bundle.admin` | `{revision, login_id, role}` | `Bundle` — 없으면 더하고, 있으면 역할을 바꾼다(같은 역할이면 아무것도 바꾸지 않고 `revision`도 그대로) |
| `DELETE /bundles/{id}/members/{login_id}?revision=N` | owner · `bundle.admin` | — | `Bundle` |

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
  member_names: { login_id: string; name: string; korean_name: string }[];   // owner 먼저, 그 안에서는 login_id 순 — Bundle 카드의 멤버 줄(이름이 비면 login_id). 상세 응답에서는 `members`와 같은 구성원을 줄인 꼴로 따로 담는다(둘은 같은 순서)
}

interface Bundle extends BundleListItem {
  default_justification: string;
  members: Member[];         // owner 먼저, 그 안에서는 login_id 순
  revision: number;
  can_manage_members: boolean; // owner이거나 bundle.admin(구성원 넣고 빼기)
  can_delete: boolean;         // 삭제 라우트와 같은 판정(owner · bundle.admin) — 화면은 이 값으로 묶음 지우기를 연다
  n_documents: number;         // 지울 때 함께 사라지는 문서 수(읽히지 않은 행까지)
  n_mappings: number;          // 지울 때 함께 사라지는 매핑 행 수
}

interface Member {
  login_id: string;
  role: "owner" | "editor";
  name: string;
  korean_name: string;
  active: boolean;           // 직원 목록에 없거나 퇴직자면 false — 묶음을 열지 못하는 구성원
}
```

- `n_asis_docs` · `n_tobe_docs`는 읽힌(`ready`) 문서 수다(받지 않았거나 실패한 행은 세지 않는다). `progress.groups`는 내용 줄이 있는 번호 묶음 수, `assigned`는 그 가운데 배정이 끝난(상태 `assigned`, 5절) 수다 — 갈라지거나 일부만 보낸 묶음은 세지 않는다.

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
- 쓰기 기록: 묶음 아래의 쓰기마다 `bundle_events` 한 줄이 남는다(`kind` — `bundle.create` · `bundle.update` · `member.add` · `member.role` · `member.remove` · `document.upload` · `document.update` · `document.delete` · `document.tobe_reread` · `mappings.save` · `mappings.undo`, `payload`에는 ID와 대상만). 기록을 읽는 API는 없다 — 매핑 되돌리기(5절)가 `mappings.save` 줄을 재료로 쓴다.

## 2. 문서 — `/api/bundles/{id}/documents` · `/api/documents/{id}`

묶음 아래의 문서는 그 묶음의 구성원만 연다(묶음 절과 같은 판정). 문서 경로(`/documents/{id}…`)에서 구성원이 아니면 있는 문서도 404 `document_not_found`다. 쓰기(업로드 · 고치기 · 지우기)는 owner · editor이고 묶음 쓰기라 `bundles.revision`을 하나 올리며 `bundle_events`에 한 줄을 남긴다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/documents` | 구성원 · `bundle.admin` | — | `{documents: Document[], bundle_revision, max_file_bytes}` — As-is 먼저, 그 안에서 올린 차례. `max_file_bytes`는 업로드 상한(Settings `SOP_MAX_FILE_MB`) — 화면은 넘는 파일을 읽지도 보내지도 않고 그 줄에서 거절한다 |
| `POST /bundles/{id}/documents` | owner · editor | multipart `file`(파일 하나) · `side`(`"asis"` \| `"tobe"`) | 201 `{document: Document, bundle_revision}` |
| `PATCH /documents/{id}` | owner · editor | `{revision, doc_no?, version?, title?, kind?, axis_plants?: id[], axis_instruments?: id[]}` (하나는 있어야 한다, 모르는 칸은 422). 공장 · 기기(N07)는 값 목록의 id이고 빈 목록은 "공통"(거르지 않음) — 없는 값 · 종류가 다른 값 · 꺼진 새 값은 422 `axis_value_unknown`, 저장하면 `axis.source`가 `human`이 되고 날값이 비워진다 | `{document, bundle_revision}` |
| `POST /documents/{id}/side-answer` | owner · editor | `{revision, answer: "keep" \| "move"}` | `{document, bundle_revision}` — 옛 꼴 물음의 답(N5-R6, 아래). 읽은 To-be가 아니면 409 `document_not_tobe` |
| `POST /documents/{id}/tobe-reread` | owner · editor | `{revision, apply: bool}` | `{changed, applied, bundle_revision, counts, rows, more_rows, document}` — 저장된 추출로 To-be 나무를 다시 짓는다(1차 B4, 아래 "다시 읽기"). 읽은 To-be가 아니면 409 `document_not_tobe`, 추출기 11 전 추출이면 409 `reread_old_extraction`(다시 올리기) |
| `GET /documents/{id}/impact` | owner · editor | — | `{mappings: n}` — 지우면 함께 지워지는 매핑 수 |
| `DELETE /documents/{id}?revision=N` | owner · editor | — | `{bundle_revision}` — 문서와 원본 · 추출 · 블록 · 표 · 그림 행 · To-be 마디와 줄, 그 문서를 가리키는 매핑까지(CASCADE). To-be 문서면 함께 지운 매핑의 As-is 대상이 기록에 남아 그 묶음에 Target removed(5절)가 보인다 |
| `GET /documents/{id}/images/{md5}` | 구성원 | `If-None-Match` 선택 | 그림 바이트 그대로(`ETag: "<md5>"`, `Cache-Control: private, max-age=86400`, 304). 래스터(png · jpeg · gif · bmp · tiff · webp)는 그 형식, 그 밖(EMF · WMF · SVG …)은 `application/octet-stream` — 화면이 EMF · WMF를 바꿔 그린다 |
| `GET /documents/{id}/file` | 구성원 | — | 올린 원본 파일 바이트 그대로(docx, `Content-Disposition: attachment` — 올린 파일 이름, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`). 원본 보기(Assign의 **Original** · Documents 행의 **Original**)가 화면에서 종이 모양으로 그린다 — 칠할 자리는 따로 묻지 않고 As-is 줄 응답의 `xml_path`를 쓴다(3절). 원문이라 `bundle.admin`에게는 열지 않고(404 `document_not_found`), 받지 않았거나 읽지 못한 문서는 바이트가 없어 404 `file_not_found` |
| `GET /documents/{id}/drawings` | 구성원 | — | `[{key, xml_path, index, w, h}]` — 문서 마지막 추출의 도형 흐름도 그림(캔버스 · 묶음) 목록, `key`는 그 그림 블록의 `seq`(문서 안에서 하나), `index`는 같은 `xml_path` 문단 안 차례(0부터), `w` · `h`는 EMU. 도형 그림이 없으면 `[]`. `bundle.admin`에게는 열지 않는다(404 `document_not_found`) |
| `GET /documents/{id}/drawings/{key}.png` | 구성원 | — | 그 도형 흐름도를 서버가 간이 흑백 PNG로 그려 보낸다(`image/png`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, 저장 · 캐시 없음). 목록에 없거나 그릴 수 없으면 404 `drawing_not_found`. Preview의 **Simplified** 그림이 쓴다 |

`Document.axis`(N07, 읽은 문서만 — rejected · failed는 `null`): `{plants: [{id, name}], instruments: [{id, name}], source: "template"|"title"|"both"|"human"|null, raw: string|null, needs_review: boolean}`. 업로드가 끝나면 To-be는 표(WI 문서 정보 표의 `Building` 칸 오른쪽 값 · SOP 범위 표의 `Building` 열 · `Manufacturer` · `Model Name` 열)와 제목 · 파일 이름에서, As-is는 제목에서만 값 목록(`axis_values`)의 이름 · 별칭을 낱말 경계로 맞춰 채운다(`axis.compute_tobe_axis` · `compute_asis_axis`). `raw`는 표에 값이 있는데 목록에 없는 To-be의 날값(100자 상한, 로그에 남기지 않는다), `needs_review`는 As-is의 제목 짐작이 아직 사람이 저장하기 전인 것. 사람이 저장한 문서(`human`)는 목록이 바뀌어도 다시 읽지 않는다.

업로드:

- **파일 하나에 요청 하나.** 화면은 여러 파일을 고르면 고르는 순간 모두 읽어 메모리에 두고(착수 결정 K3) 그 바이트로 하나씩 차례로 보낸다. 서버는 동시에 둘까지 파싱하고 나머지는 기다린다.
- **요청에 `revision`을 싣지 않는다.** 업로드는 행을 더하기만 해 덮어쓸 것이 없고, 여러 파일을 차례로 보내는 화면이 매번 다시 읽지 않게 한다. 다만 검사하지 않으므로 응답의 `bundle_revision`이 화면이 아는 값 + 1이 아니면 그 사이에 다른 사람이 쓴 것이다 — 화면은 그 값을 받지 않고 묶음과 목록을 다시 읽는다(그 값을 받으면 남의 쓰기를 건너뛴 채 다음 `PATCH`가 409 없이 덮어쓴다, 프런트 `upload-model.decideUploadRevision`).
- **받지 않는 파일과 추출 실패도 문서 행으로 남는다** — `status`가 `rejected` · `failed`이고 `reject_code`가 까닭이다(원본 · 추출은 `ready`만 저장). 같은 묶음 **같은 쪽**에 같은 파일(sha256)은 409 `duplicate_document`(행 없음, 거절 · 실패 행도 같은 파일로 본다). 다른 쪽의 같은 파일은 받는다.
- docx만 받는다. `reject_code`: `unsupported_file_type`(확장자가 `.docx`가 아님 — PDF 포함) · `too_large`(Settings `SOP_MAX_FILE_MB`) · `not_a_zip_or_encrypted` · `drm_protected` · `unsafe_zip` · `invalid_format` · `alt_chunk` · `too_many_chars` · `empty_document`, 실패(`failed`): `timeout` · `crashed` · `parse_error`. 화면 문구는 `rule.<reject_code>`(실패는 `documents.failed.<code>`).
- **변경 추적은 거절하지 않는다** — 모두 수락한 모습으로 읽고(추출기 10) 문서에 경고 `tracked_changes_accepted`를 붙인다. 문단 기호 · 행 표지만 바뀐 변경(빈 줄을 지움 등)도 센다. 참조가 지워진 각주 · 미주는 읽지 않는다.
- 번호 · 판 · 제목의 첫 값은 파일 이름(`filename.parse_file_name`)이 먼저, 비면 본문 첫 장(`doc_meta.detect_header_fields`)에서. 종류(`kind`)의 첫 값은 To-be면 템플릿 점수로 짐작하고(`template_rules.guess_doc_kind` — 파일 이름에 WI 번호 · `Work Instruction`이 있으면 `WI`, 아니면 WI · SOP 점수를 견준다, N5-R5) As-is면 파일 이름의 `WI-` → `WI`, `SOP-` → `SOP`, 그 밖 → `other`(`ingest.read_kind_from_file_name`). `kind_source`는 `guess`이고, `PATCH`로 종류를 고치면 `human`이 되며 템플릿 점수를 그 종류로 다시 매긴다. 모두 `PATCH`로 고친다. 쪽(`side`)은 고치지 못한다 — 지우고 다시 올리거나, 옛 꼴 물음에서 **Move to As-is**로 옮긴다.

입력(`PATCH`): `doc_no` 0~100자 · `version` 0~50자 · `title` 0~500자(앞뒤 공백을 걷는다, NUL · 짝 없는 서로게이트는 422), `kind` `"SOP"` \| `"WI"` \| `"other"`.

응답 꼴:

```ts
interface Document {
  id: number;
  side: "asis" | "tobe";
  kind: "SOP" | "WI" | "other";
  doc_no: string;            // 비면 ""
  version: string;
  title: string;
  file_name: string;
  status: "ready" | "rejected" | "failed";
  reject_code: string | null;          // ready면 null
  warnings: DocumentWarning[];
  lang_layout: "ko_en_interleaved" | "ko_en_separate" | "en_only" | "ko_only" | null;   // 읽지 못한 문서는 null
  uploaded_by: string;
  uploaded_at: string;
  kind_source: "guess" | "human";      // 종류가 짐작인지 사람이 고친 것인지(N5-R5)
  template: TemplateScore | null;      // 템플릿 점수(N05) — 읽은 To-be만(As-is도 서버에 계산은 해 둔다)
  ask_side: boolean;                   // "To-be가 맞나요?"를 물을 문서 — 읽은 To-be, score < 50, 아직 묻지 않음(template_rules.should_ask_side)
  axis: DocumentAxis | null;           // 공장 · 기기(N07, 위)
  counts: DocumentCounts | null;   // 읽은 As-is 문서는 {lines, groups}, 읽은 To-be 문서는 {nodes}. 이름 없는 아이콘 수는 묶음 단위로 `GET /bundles/{id}/mappings`의 `unnamed_icons`
}

type DocumentCounts = AsisCounts | { nodes: number };   // nodes: To-be 섹션 나무의 마디 수(4절)

interface TemplateScore {
  score: number | null;      // 구조 항목 통과 수 / 항목 수 × 100(반올림) — WI 6항목 · SOP 5항목, other는 null
  checks: Record<string, boolean>;   // WI: summary_table · doc_info_table · toc_table · chapter_tables · two_sets · relationships_table
                                     // SOP: summary_table · required_sections · scope_table · definition_tables · two_sets
  style_share: number | null;        // 비지 않은 문단 가운데 활성 SOP · WI 템플릿 스타일 문단의 비율(0~1) — 활성 템플릿이 없으면 null
  odd_icons: number | null;          // 활성 템플릿의 작은 그림에도 아이콘 사전(N06)에도 없는 아이콘 종류 수 — 활성 템플릿이 없으면 null
  old_format: boolean;               // 옛 꼴 점수(score < 50, template_rules.is_old_format) — 화면의 Old format? 칩
}

interface AsisCounts {
  lines: number;             // Bundle 출력 언어로 보이는 내용 줄 수(묶음마다 n_content_lines의 합)
  groups: number;            // 번호 묶음 수
}

type DocumentWarning =
  | { kind: "tracked_changes_accepted"; detail: { insertions: number; deletions: number; moves: number; format_changes: number; total: number } }
  | { kind: "no_output_language_lines"; detail: { output_lang: "ko" | "en"; shown_lang: "ko" | "en" } }
  | { kind: "duplicate_path"; detail: { count: number; paths: string[] } }   // To-be: 같은 언어에 같은 경로가 또 나온 마디 수와 그 경로(다섯까지)
  | { kind: "no_sections"; detail: {} }                                       // To-be: 조항 · Chapter 표가 없어 문서 전체가 마디 하나
  | { kind: "suspicious_section_number"; detail: { count: number; paths: string[] } };   // To-be: 본문 글 앞의 숫자가 열었을 수 있는 마디 수와 그 경로(다섯까지, 글은 없다)
```

- `no_output_language_lines`: 문서에 묶음 출력 언어의 줄이 하나도 없다(`ingest.find_output_language_warning`). As-is는 잡음 아닌 줄의 언어로 본다 — `/asis`가 묶음을 다른 언어로 대신 보이는 조건(`asis_groups.find_fallback_lang`)과 같다. To-be는 아직 언어 배치로 본다(`lang_layout`이 `en_only`인데 묶음이 `ko`, 또는 그 반대). 그 문서는 다른 언어 줄로 대신 보인다.
- **템플릿 점수(N05)**: 업로드 때 추출 자식이 템플릿 사실(사용자 정의 스타일 · 문단 · 바깥 표 칸 · 작은 그림)을 읽어 문서에 저장하고(추출기 12) 점수를 매긴다(`template_rules.score_template` — 항목 판정 `check_template` 한 곳). 템플릿이 없어도 점수는 나온다(참고 값만 `null`). 활성 템플릿이나 아이콘 사전(§3.1)이 바뀌면 `GET /bundles/{id}/documents`가 업로드 때 점수와 함께 저장한 재료(비지 않은 문단의 스타일별 수 · 작은 그림 MD5 — 사실 전체는 읽지 않는다)로 참고 값(`style_share` · `odd_icons`)만 다시 매겨 저장한다(N5-R8, revision은 그대로) — 문서 행을 잠그고 지금 값을 다시 읽어 아직 옛 템플릿 기준일 때만 참고 값 칸만 바꾸므로, 그 사이 종류를 고쳐 다시 매긴 점수 · 항목 결과를 덮지 않는다. 템플릿 사실을 읽다 실패하면 문서는 그대로 `ready`이고 점수가 없다(`template: null`). 점수는 참고이고 아무것도 막지 않는다.
- **옛 꼴 물음(N5-R6)**: `ask_side`가 참인 문서를 화면이 올린 직후 한 번 묻는다. `keep`은 `side_asked`만 켠다(이미 답한 문서에 다시 보내면 바뀐 것이 없어 revision · 기록 없음). `move`는 그 문서를 가리키는 매핑과 To-be 마디 · 줄을 지우고, 저장된 추출에서 업로드와 같은 함수(`asis_lines.build_asis_lines` · `asis.write_asis_build`)로 As-is 줄 · 번호 묶음을 만든 뒤 `side`를 `asis`로 바꾼다(To-be 나무 경고는 떼고 출력 언어 경고를 다시 본다, 공장 · 기기는 As-is 규칙으로 다시 짐작 — 사람이 저장한 값은 그대로). 같은 파일이 이미 As-is에 있으면 409 `duplicate_document`. 기록은 `document.side_answer`(`{document_id, answer, mappings?}`).
- `impact.mappings`는 그 문서를 가리키는 매핑 수다 — As-is 문서면 그 문서 · 그 문서의 번호 묶음 · 줄에서 나간 매핑, To-be 문서면 그 문서의 마디로 간 매핑. 문서를 지우면 이 매핑도 함께 지워진다(되돌리기 없음).

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `document_not_found` | 없는 문서이거나 그 묶음의 구성원이 아님 | — |
| 409 | `duplicate_document` | 같은 묶음 같은 쪽에 같은 파일이 있음 | `document_id` |
| 422 | `file_name_too_long` | 파일 이름이 255자를 넘음 | `max_chars` |
| 422 | `invalid_file_name` | 파일 이름에 NUL · 짝 없는 서로게이트 | — |
| 404 | `image_not_found` | 그 문서에 없는 그림(MD5) | — |
| 409 | `revision_conflict` | `PATCH` · `DELETE` · `side-answer`의 `revision`이 지금과 다름 | 묶음 절과 같다 |
| 409 | `document_not_tobe` | 읽은 To-be가 아닌 문서에 옛 꼴 물음의 답을 보냄 | — |

**다시 읽기(1차 B4)** — 읽기 규칙이 나아진 뒤 이미 올린 To-be 문서를 원본을 다시 올리지 않고 저장된 추출로 다시 읽는다. 같은 경로의 마디는 id를 지켜(매핑 · AI 제안 · 매핑 되돌리기 그대로) 고쳐 쓰고, 새 경로는 더하고, 사라지는 마디의 매핑은 그 마디 첫 줄(바로 아래 줄 가운데 차례가 가장 앞, 옛 줄 ↔ 새 줄은 `(block_seq, lang)`)이 새 나무에서 든 섹션으로 옮긴다 — 그 섹션에 같은 As-is 대상이 이미 있으면 합치고(옮기는 행을 지움), 줄이 없거나 섹션 밖이면 지운다(Target removed 재료). 그 문서의 줄은 새로 짓고 To-be 구조 고침은 모두 지운다(숨긴 마디도 되살아난다). 나무 경고(`duplicate_path` · `no_sections` · `suspicious_section_number`)만 새로 단다.

- `apply: false`는 미리 보기 — 아무것도 쓰지 않는다. `apply: true`는 묶음 쓰기(revision 대조 → +1 → `bundle_events` `document.tobe_reread`). 새 나무가 지금과 같고 구조 고침이 없으면 `changed: false`이고 쓰지 않는다(revision 그대로). 쓴 뒤에만 `applied: true`와 `document`(문서 줄)가 온다.
- `counts`: `{sections_before, sections_after, mappings_kept, mappings_moved, mappings_merged, mappings_removed, edits_removed}` — 섹션 수는 보이는 섹션 마디.
- `rows`: 바뀌는 마디만, 새 나무 차례(사라지는 마디는 옛 나무에서 바로 앞의 남는 마디 뒤) — `{change: "added" | "removed" | "changed", before: {path, label, title, mappings, moved_out} | null, after: {path, label, title, mappings, moved_in} | null}`. `title`은 묶음 출력 언어(없으면 다른 언어), `before.mappings`는 지금 그 마디로 간 매핑 수, `after.mappings`는 다시 읽은 뒤의 수(옮겨 온 것 포함), `moved_in` · `moved_out`은 옮겨 오고 나가는 수. 앞 200행까지, 넘친 수는 `more_rows`.

### 2.1 공식 템플릿 — `/api/admin/templates`

관리자가 올리는 회사 템플릿(SOP · WI · General, N5-R2). 종류마다 가장 최근 것이 활성이고 옛 것은 남는다. 파일은 DB에만 둔다(저장소에 넣지 않는다). 템플릿은 스타일 이름 집합(`styles` — 템플릿 문단이 실제로 쓰는 사용자 정의 스타일, 쓰지 않는 것은 뺀다) · 작은 그림(아이콘 사전 N06의 씨앗) · 자기 점검만 준다 — 항목 규칙은 코드에 있다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /admin/templates` | `reference.manage` | — | `{templates: Template[]}` — 종류 차례(SOP · WI · General), 그 안에서 최근 것이 먼저 |
| `POST /admin/templates` | `reference.manage` | multipart `kind`(`"SOP"` \| `"WI"` \| `"general"`) · `file` | 201 `Template` — 문서 업로드와 같은 격리 자식 · 동시 실행 자리로 읽는다(보조 변환 없음, 본문이 빈 General도 받는다). 받지 않는 파일은 문서 업로드와 같은 코드(`unsupported_file_type` · `too_large` · `drm_protected` …, 422), 읽다 실패하면 422 `template_unreadable`(`reason`). 자기 점검이 100점이 아니어도 저장한다 |
| `DELETE /admin/templates/{id}` | `reference.manage` | — | 204 — 없으면 404 `template_not_found`. 활성 것을 지우면 그 종류의 바로 앞 것이 활성이다 |

```ts
interface Template {
  id: number;
  kind: "SOP" | "WI" | "general";
  file_name: string;
  size_bytes: number;
  uploaded_by: string;
  uploaded_at: string;
  active: boolean;
  checks: Record<string, boolean>;   // 자기 점검(문서 점수와 같은 항목) — General은 {}
  score: number | null;              // 자기 점검 점수 — General은 null
  styles: string[];
  small_images: { md5: string; content_type: string }[];   // 두 변 모두 1cm 미만인 그림(종류마다 하나)
}
```

## 3. As-is 줄 · 번호 묶음 · 손질 — `/api/bundles/{id}/asis`

As-is 문서는 Ready가 되는 업로드 트랜잭션에서 줄로 쪼개지고(v1 쪼개기 규칙 2를 옮긴 `asis_lines.build_asis_line_rows`) 번호 묶음으로 묶인다(`asis_groups.derive_group_keys`). 묶음 열쇠는 번호 앞 세 마디(`7.4.1.2` → `7.4.1`)이고, 번호 없는 줄은 언어 · 표 안팎 · 표 깊이와 상관없이 문서 차례로 바로 앞 열쇠를 이어받는다. 첫 여는 번호 앞은 `(front)`. 같은 열쇠는 문서 어디에서 나와도 한 묶음이다(한/영 반쪽 문서도 `#2` 없음). 글머리표 · 지역 목록 번호(`1)` `a.` `가.` `(1)` `①`) · 칸 라벨(`A-1`)은 묶음을 열지 않는다. 잡음 줄(목차 · 표지 앞부분 · 개정 이력)과 머리말 · 꼬리말 · 각주 · 미주 줄(추출기가 본문 뒤에 읽는다)은 어느 묶음에도 들지 않는다(`asis_groups.is_outside_flow`) — 각주 글도 묶음 · Excel에 가지 않는다.

| 경로 | 누가 | 입력 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/asis` | 구성원(owner · editor) — 원문 글이라 `bundle.admin`에게도 열지 않는다 | `?with_hidden=1` 선택 | `{documents: AsisDocument[]}` — 읽은(ready) As-is 문서 전부, 올린 차례. 배정 화면 첫 그림이 이 응답 하나로 그려진다 |

```ts
interface AsisDocument {
  id: number;
  doc_no: string;
  version: string;
  title: string;
  last_edit_id: number | null;   // 이 문서의 마지막 손질 id — 다음 손질 · 되돌리기가 base_edit_id로 싣는다
  tables: AsisTable[];        // 표마다 읽는 방식(표 순번 차례)
  groups: AsisGroup[];        // 문서 안 차례(열쇠가 처음 나온 자리)
  ungrouped_lines?: AsisLine[];   // with_hidden일 때만 — 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주, hidden: true, noise_kind · part)
  hidden_numbers?: { id: number; xml_path: string; number: string }[];  // with_hidden이 아닐 때만 — 싣지 않은 숨은 줄(다른 언어 · 잡음 · 묶음 밖) 가운데 번호가 있는 줄의 자리 · 번호. Preview가 그 자동 번호 문단에 번호를 건다(1차 N1 — 한글 묶음의 영문 6.1.1.1.)
}

interface AsisGroup {
  id: number;                 // 같은 (문서, 열쇠)는 다시 셈해도 id가 그대로다(rebuild_groups)
  key: string;                // "7.4.1" · "(front)" · 사람이 연 글(N16)
  heading_text: string;       // 보이는 첫 글 줄에서 번호를 뺀 글, 200자까지
  heading_line_id: number | null;  // heading_text를 뽑은 줄 — 그 글이 줄을 다 담을 때만(200자에서 잘렸으면 null). 화면은 펼친 줄 목록에서 이 줄을 뺀다(묶음 행이 보인다, asis.find_heading_line)
  n_content_lines: number;    // 보이는 내용 줄 수 — 그림 · 캡션 · 잡음 · 표 자리 줄은 세지 않는다
  lines: AsisLine[];          // 문서 차례
  breaks?: AsisBreak[];       // 이 묶음의 줄에서 번호 차례가 튄 자리(⚠) — 있을 때만. 서버가 센다(asis_groups.find_order_breaks)
}

interface AsisTable {
  index: number;              // 표 순번(줄의 table_index)
  parent_index: number | null;   // 칸 안의 표면 바깥 표
  n_rows: number;
  n_cols: number;
  read_as: "paragraphs" | "rows" | "heading";   // 칸 안 문단마다 한 줄 · 행마다 한 줄 · 띠 표(제목 줄 하나)
  read_as_auto: "paragraphs" | "rows" | "heading";   // 처음 자동 값 — heading이면 띠 표(heading ↔ paragraphs), 아니면 paragraphs ↔ rows
  xml_path: string;           // 원본의 그 표 자리(마지막 추출의 표, 줄의 xml_path와 같은 꼴 — "document/body/tbl[3]"). 표 머리 줄을 누르면 Preview가 이 표로 간다(사용자 요청 2026-12-06). 모르면 ""
}

interface AsisBreak {
  line_id: number;            // 앞 열쇠보다 작은 새 숫자 열쇠를 연 줄(이 묶음의 줄)
  text: string;
  table_index: number | null;
  prev_line_id: number;       // 바로 앞에 같은 언어로 숫자 열쇠를 연 줄
  prev_text: string;
  prev_key: string;
  prev_table_index: number | null;
}

interface AsisLine {
  id: number;
  kind: "heading" | "sentence" | "cell" | "figure" | "caption";
  lang: "ko" | "en" | "neutral";
  text: string;               // 번호를 품은 원문(행으로 읽는 표는 행마다 언어별로 그 언어 칸과 글자 없는 칸을 " | "로 이은 줄)
  number: string | null;      // 번호 칸 값("7.4.1.2" · "•" · "1)")
  icon_tokens: IconToken[];   // 글 속 아이콘 — at은 text 안 자리(§3.1). 아이콘(두 변 1cm 미만) 그림은 줄이 아니라 토큰이다
  block_seq: number;          // 첫 블록 — 원본 보기(N9-R14)가 그 문단으로 간다
  xml_path: string;           // 첫 블록의 문서 안 자리
  is_content?: false;         // 내용 줄이 아닌 줄(그림 · 캡션 · 글 없는 줄)에만 — 화면이 흐리게 보이고, 묶음 상태 · 진행 수 · 줄 단위 배정에서 빠진다
  hidden?: true;              // with_hidden일 때 기본 보기에서 빠지는 줄(다른 언어 · 잡음)
  noise_kind?: "toc" | "front" | "history" | null;   // ungrouped_lines의 줄만
  part?: "body" | "header" | "footer" | "footnote" | "endnote" | "textbox";   // ungrouped_lines의 줄만
  // 아래는 손질(3.2)이 읽는 값 — 있을 때만 싣는다
  table_index?: number;       // 표 안 줄(띠 표의 제목 줄 포함)
  key_start?: string;         // 사람이 정한 묶음 시작 — "" = 여기서 묶음을 열지 않음, 글 = 이 열쇠로 엶
  key_pin?: string;           // 사람이 이 줄만 옮긴 묶음
  is_noise?: true;            // 잡음 줄(with_hidden일 때만 보인다)
  edited?: true;              // 나누거나 붙인 줄
  can_hide?: true;            // 이 줄을 숨길 수 있나(3.2절 lang — 검사와 같은 판정 line_hide.can_hide_lines, To-be /lines의 can_hide와 같은 함수). 보이는 글 줄 · 캡션이고 숨겨도 그 묶음에 보이는 출력 언어 줄이 남을 때만 온다 — 묶음의 마지막 출력 언어 줄 · 대신 보인 다른 언어 줄(출력 언어 줄이 없는 묶음) · 숨은 줄 · 그림 줄에는 없다
}
```

- **보이는 줄**(`asis_groups.pick_visible_lines`): 묶음 출력 언어 줄과 `neutral` 줄. 묶음 안에 출력 언어 줄이 없고 다른 언어 줄만 있으면 그 묶음만 다른 언어 줄이 보통 줄로 보인다 — 줄에 대신 보임 표시는 없다(1차 D6 "보이는 것 = Excel에 나가는 것", 원칙 4 — 화면에 언어 꼬리표를 두지 않는다)(문서에 출력 언어 줄이 하나도 없으면 모든 묶음이 그렇다 — 문서 경고 `no_output_language_lines`와 같은 조건). 잡음 줄과 데이터 표 자리 줄(글 없음)은 늘 뺀다.
- `with_hidden=1`: 묶음마다 다른 언어 줄을 문서 차례대로 끼워 싣고(`hidden: true`), 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주)은 문서의 `ungrouped_lines`에 싣는다. 다른 언어 보기를 켤 때 쓴다.
- 문서 줄(`Document.counts`)의 `{lines, groups}`가 같은 묶음 표를 센다.
- 최악 합성 묶음(As-is 약 7,200줄 · 묶음 1,310개, `scripts/synthetic_worst.py`)에서 로컬 sqlite 기준 약 0.08초 · 0.9MB(`with_hidden` 약 0.09초 · 1.7MB) — `tests/test_asis_scale.py`(slow)가 500ms · 5MB를 지킨다.

### 3.1 아이콘 — `/api/bundles/{id}/icons` · `/api/admin/icons`

두 변이 모두 1cm(360,000 EMU) 미만인 그림이 아이콘이다(`extract.template_read.is_icon_size` 한 곳, 크기를 모르면 아님). 아이콘 그림 블록은 As-is · To-be 줄이 아니라 글 줄의 토큰이다 — 글 속 아이콘은 그 자리, 아이콘을 품는 줄은 두 쪽이 같은 `icon_rules.can_host_icon` 하나로 정한다 — 글 줄(문장 · 칸 · Key Point)만, 제목 줄과 묶음을 여는 줄(To-be에서는 마디 제목이라 줄이 없다) · 잡음 줄은 품지 않는다. 그림만 든 문단의 아이콘과 품지 못하는 줄의 글 속 아이콘은 뒤 글 줄 앞에, 문서(As-is는 그 부분) 끝까지 뒤 글 줄이 없으면 마지막 글 줄 끝에 붙는다 — 같은 문서를 두 쪽에 올리면 아이콘 자리가 같다. 종류는 그림 바이트의 MD5. 이름은 묶음 출력 언어로 고른다(`icon_rules.resolve_icon_name`): ① 그 묶음의 이름 ② 사전(active) 이름 ③ 다른 묶음에서 가장 최근에 붙인 이름(제안만 — 토큰 이름으로 쓰지 않는다) ④ 없음. 그 언어 이름이 비면 같은 단계의 다른 언어 이름.

```ts
interface IconToken {
  at: number;            // 줄 글 안 자리
  md5: string;           // 그림 — GET /documents/{id}/images/{md5}
  name: string | null;   // 묶음 > 사전 이름(출력 언어), 없으면 null — 화면은 점선 칩 + "?"
}
```

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/icons` | 구성원(owner · editor) — 원문 자리를 보이므로 `bundle.admin`에게도 열지 않는다 | — | `BundleIcons` |
| `PUT /bundles/{id}/icons/{md5}` | 구성원 | `{revision, name_ko?, name_en?}`(각 100자, 앞뒤 빈칸은 뗀다) | `BundleIcons` — 묶음 쓰기(409 `revision_conflict`, `bundle_events` `icons.name` 한 줄, revision +1). 두 언어가 모두 비면 묶음 이름을 지운다. 묶음에 나오지 않는 MD5는 404 `icon_not_found`. 같은 그림의 토큰은 모두 다시 읽을 때 새 이름이다 |
| `GET /admin/icons` | `reference.manage` | — | `{dictionary: IconDictionaryEntry[], candidates: IconCandidate[], dismissed: IconDismissed[]}` |
| `POST /admin/icons` | `reference.manage` | `{md5, name_ko?, name_en?}` | 201 `IconDictionaryEntry` — 후보를 사전에 올린다(Add to dictionary). 묶음 이름은 그대로 둔다(묶음 이름이 이긴다). 이름이 둘 다 비면 422 `icon_name_required`, 이미 사전이면 409 `icon_exists`, 템플릿 씨앗 · 뺀 후보 · 묶음 이름 어디에도 없으면 404 `icon_not_found` |
| `PATCH /admin/icons/{md5}` | `reference.manage` | `{name_ko?, name_en?}`(하나 이상) | `IconDictionaryEntry` — 사전에 없으면 404 `icon_not_found` |
| `DELETE /admin/icons/{md5}` | `reference.manage` | — | 204 — 사전에서 뺀다(묶음 이름이 남아 있으면 다시 후보로 나온다) |
| `POST /admin/icons/{md5}/dismiss` | `reference.manage` | — | 204 — 후보에서 뺀다(Restore하거나 그 그림이 든 템플릿을 올릴 때까지 다시 나오지 않는다) |
| `POST /admin/icons/{md5}/restore` | `reference.manage` | — | 204 — 뺀 종류를 후보로 되돌린다(U-e, 판정 `icon_dictionary.restore_icon_kind`). 템플릿 씨앗은 후보로, 묶음 후보는 Dismiss가 남긴 표지를 지워 묶음 이름 후보로 돌아간다(묶음 이름이 남아 있을 때만 다시 보인다). 뺀 것이 아니면(후보 · 사전 · 없는 MD5) 404 `icon_not_found` |
| `GET /admin/icons/{md5}/image` | `reference.manage` | — | 그림 바이트 — 사전 · 후보 · 뺀 행에 담은 것(64KB 이하), 없으면 그 이름을 붙인 묶음의 문서에서 읽는다(구성원이 아니어도 그림만, 문서 글은 없다). 사전 · 묶음 이름 어디에도 없는 MD5는 404 `image_not_found` |

```ts
interface BundleIcons {
  unnamed: number;        // 이름(묶음 · 사전) 없는 종류 수 — 매핑 읽기의 unnamed_icons와 같은 셈
  kinds: BundleIcon[];    // 이름 없는 것 먼저, 각각 나온 수가 많은 차례
  bundle_revision: number;
}

interface BundleIcon {
  md5: string;
  count: number;          // 흐름 안 줄(묶음에 드는 As-is 줄 · To-be 글 줄 — 잡음 · 머리말 · 꼬리말 · 각주 빼고)에 나온 수. 출력 언어 줄에서 세고, 다른 언어 줄에만 나오면 그 줄로
  document_id: number;    // 그림을 읽을 문서(처음 나온 곳)
  places: string[];       // 처음 나온 자리 둘 — "SOP-QA-0111 › 7.1" · "WI-QA-0201 › Chapter 1 › 1.1"(문서 칸은 Excel처럼 번호, 없으면 확장자 뗀 파일 이름)
  name: string | null;
  source: "bundle" | "dictionary" | null;
  name_ko: string;        // 이 묶음에서 붙인 이름(고치기 칸) — 없으면 ""
  name_en: string;
  suggestion: { name: string; name_ko: string; name_en: string } | null;   // 이름이 없을 때만, 다른 묶음의 가장 최근 이름
}

interface IconDictionaryEntry { md5: string; name_ko: string; name_en: string; origin: "template" | "admin"; created_by: string; created_at: string }

interface IconCandidate {
  md5: string;
  origin: "template" | "bundle";   // 템플릿 씨앗 | 묶음에서 붙인 이름
  name_ko: string;                 // 미리 채운 이름 — 템플릿은 Key Symbol 칸 글(영어), 묶음 후보는 가장 많이 쓴 갈래
  name_en: string;
  bundles: number;                 // 이 종류에 이름을 붙인 묶음 수
  variants: { name_ko: string; name_en: string; bundles: number }[];   // 이름 갈래(쓴 묶음 수가 많은 차례)
}

interface IconDismissed {
  md5: string;
  origin: "template" | "bundle";   // 뺀 것이 템플릿 씨앗이었나 묶음 후보였나
  name_ko: string;                 // 템플릿은 Key Symbol 칸 글, 묶음 후보는 가장 많이 쓴 갈래
  name_en: string;
  bundles: number;
  dismissed_by: string | null;     // 뺀 사람 · 때 — 묶음 후보만 안다(Dismiss가 그 행을 만든다). 템플릿 씨앗 행은 올린 사람 · 때만 남아 null
  dismissed_at: string | null;
}
```

- **템플릿 씨앗**: 공식 템플릿을 올리면(§2.1) 작은 그림이 후보(`origin: "template"`)로 들어온다. Key Symbol 행(첫 칸 글이 Key Symbol)의 칸 그림은 같은 칸 글에서 `:`와 앞뒤 빈칸을 뗀 것이 영어 이름으로 미리 찬다(`Quality/Process Precautions` · `Safety` · `Why`). 그 밖의 작은 그림은 이름 없이 후보다. 사전(active)에 있는 종류는 건드리지 않는다. 뺀(dismissed) 종류는 관리자가 명시적으로 올린 템플릿이라 후보로 되살리고(U-e), 후보 · 뺀 행의 빈 이름(`name_en`) · 그림(`sample` · `content_type`)을 템플릿 것으로 채운다(`origin`은 `template`이 된다).
- **견줄 글**(바뀌지 않음 §5): `icon_rules.build_compare_text`가 줄 글의 아이콘 자리마다 `[이름]`(없으면 `[#<MD5 앞 8자>]`)을 끼운 글로 견준다. 섹션 추천(§7)은 토큰을 뗀 글(줄 글 그대로)로 견준다.

### 3.2 As-is 손질 — `POST /bundles/{id}/asis/edits` · `POST /bundles/{id}/asis/undo`

자동 묶기는 규칙 다섯으로 단순하게 두고, 맞지 않는 곳은 사람이 범용 도구로 바로잡는다(사용자 결정 U19). 손질은 줄의 사람 손질 값(`key_start` · `key_pin` · 언어 · 잡음)이나 줄 자체(나누기 · 붙이기 · 표 읽는 방식)를 바꾸고, 같은 트랜잭션에서 묶음을 다시 맞춘다(`asis.rebuild_groups`).

| 경로 | 누가 | 입력 | 응답 |
|---|---|---|---|
| `POST /bundles/{id}/asis/edits` | 구성원(owner · editor) | `AsisEditIn`, `?with_hidden=1` 선택(응답의 문서를 그 보기로) | `AsisEditOut` |
| `POST /bundles/{id}/asis/undo` | 구성원 | `{revision, document_id, base_edit_id}`, `?with_hidden=1` 선택 | `AsisEditOut` — 그 문서의 마지막 손질을 되돌린 모습 |
| `GET /bundles/{id}/asis/lines/{line_id}/sentence-cuts` | 구성원 | — | `{cuts: number[]}` — 문장마다 나누기(C5)의 자리: 줄 글 안에서 둘째 문장부터의 시작 자리(오름차순). 경계는 `segment.split_sentences` 하나(줄바꿈도 경계 — As-is 줄을 만들 때와 같은 `split_lines`), 범위(`spans`) 안 자리만. 문장이 하나뿐이거나 나눌 수 없는 줄(그림 · 표 자리 · 캡션 · 잡음 · 행 줄)이면 `[]`. 이 묶음의 As-is 줄이 아니면 404(`asis_line_not_found` · `document_not_found`). 나누기 창을 열 때만 읽는다 — 줄 목록(`/asis`)에는 싣지 않는다(내용 줄이 2만 줄을 넘는 묶음) |

```ts
interface AsisEditIn {
  revision: number;           // 묶음 revision(매핑 화면이 읽은 값)
  document_id: number;        // 이 묶음의 읽은 As-is 문서 — 아니면 404 document_not_found
  base_edit_id: number | null;   // AsisDocument.last_edit_id — 다르면 409 revision_conflict(entity "asis_document")
  op: "key_start" | "key_pin" | "reset" | "dismiss" | "lang" | "noise" | "split" | "join" | "read_as";
  // 대상 — 셋을 더한 것. 화면에 보이지 않는 다른 언어 줄도 범위 · 묶음 · 표에는 함께 든다. 이 문서 것이 아니면 404 asis_line_not_found
  line_ids?: number[];        // 줄들. span이면 그 줄들의 처음부터 끝까지 가운데 그 줄들과 같은 묶음에 든 줄 전부(한 묶음 안의 Shift+클릭 범위)
  span?: boolean;             // 다른 묶음의 줄로는 번지지 않는다(같은 열쇠가 떨어진 곳에 다시 나와 사이에 다른 묶음이 끼어 있어도). lang은 span을 받지 않는다(422)
  group_ids?: number[];       // 그 묶음의 모든 줄
  table_index?: number;       // 그 표와 안쪽 표의 모든 줄(표 머리 줄)
  value?: string | boolean;   // op마다 아래
  at?: number;                // split: 줄 글(text) 안에서 뒤 조각이 시작하는 자리
  cuts?: number[];            // split: 뒤 조각들이 시작하는 자리 여럿(1~1,000개, 오름차순 · 중복 없음) — at과 둘 중 하나만(둘 다 · 둘 다 없음 · 다른 op는 422). 문장마다 나누기가 sentence-cuts 값을 그대로 보낸다
  keep?: "front" | "back";    // join: 두 줄의 매핑이 다를 때 남길 쪽
  confirm?: boolean;          // 매핑이 옮겨지거나 지워지는 손질을 확인하고 보낸다
}

interface AsisEditOut {
  applied: boolean;           // false면 확인이 필요해 쓰지 않았다 — moved_mappings · question을 보이고 confirm(붙이기는 keep)을 실어 다시 보낸다
  changed: boolean;           // false면 바뀐 것이 없다(revision · 기록 그대로)
  revision: number;           // 묶음의 새 revision
  document: AsisDocument | null;   // 바뀐 문서의 묶음 전체(3절 꼴) — applied가 false면 null
  moved_mappings: MovedMapping[];  // 열쇠가 사라진 묶음의 매핑이 어디로 갔는지
  question: { kind: "join"; front: Target[]; back: Target[] } | { kind: "table"; lines: number } | null;
}

interface MovedMapping {
  from_key: string;           // 사라진 묶음
  to_key: string | null;      // 그 묶음 첫 줄이 새로 든 묶음(없으면 null)
  mode: "moved" | "same" | "lines" | "dropped";
  targets: { kind: "node" | "deleted" | "na"; node_id: number | null }[];
  lines: number;              // mode lines일 때 줄 단위 매핑을 받은 줄 수
}
```

| op | value | 하는 일 |
|---|---|---|
| `key_start` | 열쇠 글 | **Start group here** — 대상의 첫 줄이 그 열쇠로 묶음을 연다(다음 번호를 만날 때까지 뒤 줄이 이어받는다). 앞뒤 빈 글자는 다듬고, 비면 422 `group_key_empty` |
| `key_start` | `""` | **Not a group start** — 대상 가운데 묶음을 여는 줄(번호 줄)만 닫는다. 표를 고르면 그 표 안 번호 줄 전부 |
| `key_pin` | 열쇠 글 | **Move to group** — 대상 줄만 그 묶음에 넣는다(뒤로 번지지 않는다). 있던 열쇠면 그 묶음에 합쳐진다 |
| `reset` | — | 대상 줄의 `key_start` · `key_pin`을 비운다 |
| `dismiss` | 참거짓 | 그 줄의 ⚠를 끄거나 켠다(묶기는 그대로) |
| `lang` | `ko` · `en` · `neutral` | 고른 글 줄 · 캡션(`line_ids` 그대로 — 범위는 받지 않는다, 사이의 숨은 번역 줄까지 바뀌면 안 된다)의 언어를 바꾼다 — 보이는 언어가 곧바로 바뀌고 문서 경고 `no_output_language_lines`도 다시 본다. 숨기면(value가 출력 언어의 다른 언어) 고른 보이는 줄이 든 번호 묶음마다 보이는 출력 언어 줄이 하나 이상 남아야 한다 — 아니면 422 `asis_line_hide_last`(`line_ids`, 줄의 `can_hide`와 같은 `line_hide.can_hide_lines` — To-be 4.1절 lang과 같은 함수, 지금 숨은 줄만 바꾸는 것은 막지 않는다). 화면은 언어 말 없이 **Hide line**(출력 언어의 반대 언어로 — 켜짐은 메뉴를 연 줄의 `can_hide`) · **Show line**(숨은 줄을 출력 언어로)으로만 보낸다(1차 LG, `neutral`은 보내지 않는다) |
| `noise` | 참거짓 | 잡음 표시를 붙이거나 걷는다(사람이 붙인 잡음은 `noise_kind`가 null). 표의 칸 줄이 모두 잡음이면 그 표의 자리 줄도 따른다 |
| `split` | — (`at` 또는 `cuts`) | 줄 하나를 `at`에서 둘로, 또는 `cuts`의 자리마다 n+1조각으로 — 범위(`spans`)를 가르고 조각마다 번호를 다시 읽는다(번호는 첫 조각에). 첫 조각이 줄 id를 지키고 뒤 조각들은 새 줄이다(뒤 자리부터 자른다). 조각 모두 원래 줄의 줄 단위 매핑을 물려받고, 뒤 조각은 사람이 정한 열쇠 중 `key_pin`만 잇는다. 자리가 여럿이어도 손질 한 번 · 되돌리기 한 번이다. 한 자리라도 글 끝이거나 빈 조각을 남기면 전부 422 `split_at_edge`(`at`에 그 자리) |
| `join` | — | 앞 줄(`line_ids[0]`)과 그다음 같은 언어 글 줄을 붙인다(`line_ids[1]`을 주면 그 줄이어야 한다) — 앞 줄의 번호 · id. 사이에 다른 언어(ko ↔ en) 글 줄만 끼어 있을 수 있고 칸 줄은 같은 칸 안에서만: 아니면 422 `join_not_adjacent`, 언어가 다르면 422 `join_language_differs` |
| `read_as` | `paragraphs` · `rows` · `heading` | 표(`table_index`)의 줄을 업로드와 같은 규칙으로 다시 세운다(안쪽 표는 그대로). 띠 표는 `heading` ↔ `paragraphs`, 그 밖의 표는 `paragraphs` ↔ `rows`만 — 아니면 422 `table_read_not_allowed` |

- **쓰기의 꼴(착수 결정 K1):** 묶음 잠금 → 문서의 마지막 손질 id 대조 → `revision` 대조(둘 다 409 `revision_conflict`, 둘 다 어긋나면 `entity: "asis_document"`) → 바꾸기 → `revision + 1` → `bundle_events` 한 줄(`asis.edit` · `asis.undo`) + `asis_edits` 한 줄. 바뀐 것이 없으면 `changed: false`이고 아무것도 남기지 않는다.
  - **화면(B3):** 손질 · 손질 되돌리기는 대기열에 설 때 본 `last_edit_id`를 `base_edit_id`로 싣는다(앞에 선 내 손질이 받아들여지면 그 결과의 `last_edit_id`를 이어받는다). 409의 대상이 `asis_document`면 다른 사람이 그 문서를 먼저 손질한 것이라 다시 보내지 않고(같은 문서 · 같은 판으로 뒤에 선 손질도 함께 버린다), 다시 읽어 토스트 한 줄로 알린다. 그렇게 거절된 Ctrl+Z는 되돌리기 기억에서 빼지 않는다 — 새 판을 붙여 다시 보내면 사람이 보지 못한 남의 손질 위에 이 손질이 앉는다. 대상이 `bundle`뿐이면 매핑 저장처럼 다시 읽고 새 `revision`으로 이어 보낸다(판은 그대로).
- **매핑(N16-R4):** 줄 단위 매핑은 줄을 따라간다. 열쇠가 사라지는 묶음에 묶음 단위 매핑이 있으면 `confirm` 없이는 쓰지 않고 `applied: false`와 `moved_mappings`를 낸다. 확인하면 그 매핑을 그 묶음 첫 줄이 새로 든 묶음으로 옮긴다(`moved`) — 받는 묶음에 같은 대상이 이미 있으면 버리고(`same`), 다른 매핑이 있으면 옮겨 온 내용 줄에 줄 단위 매핑으로 남기고(`lines`), 첫 줄이 어느 묶음에도 들지 않게 됐으면(잡음) 지운다(`dropped`).
  - 붙이는 두 줄의 줄 단위 매핑이 다르면 `question.kind = "join"` — `keep`을 실어 다시 보낸다. 표 안 줄의 줄 단위 매핑이 서로 다르면 `question.kind = "table"` — `confirm`하면 그 매핑을 지운다(같으면 묻지 않고 새 줄에 다시 붙인다).
- **되돌리기:** 손질 하나가 되돌리기 한 번이다. 문서마다 쌓이고, 그 문서의 마지막 손질부터 끝없이 거슬러 간다. **내 손질만** 되돌린다 — 그 문서의 마지막 손질이 다른 사람의 것이면 409 `undo_conflict`(`reason: "other_editor"`, `edit_id`)이고 아무것도 바꾸지 않는다(그 사람이 되돌리거나 내가 다시 손질한다). 이 검사는 `base_edit_id` · `revision` 대조보다 먼저라 화면이 낡았어도 같은 사유를 받는다. 줄 · 표 · 묶음(제 id로) · 옮겨진 매핑(제 id로)을 손질 앞의 모습으로 되살리고 그 기록을 지운다. 그 손질이 남긴 매핑 행이 그사이 바뀌었거나, 되돌리면 사라질 줄 · 묶음에 그 뒤에 준 매핑이 있으면 409 `undo_conflict`(`reason: "mappings"`) — 매핑을 먼저 되돌린다. 기록의 매핑이 가리키는 To-be 마디가 그사이 앞 섹션에 합쳐졌으면(숨김 — 매핑은 합치기가 앞 섹션으로 옮겼다) 409 `undo_conflict`(`reason: "tobe_merged"`, `node_ids`) — 그 To-be 구조 고침을 먼저 되돌린다. 되돌릴 손질이 없으면 422 `nothing_to_undo`. 그사이 대상 To-be 마디가 지워진(To-be 문서를 지움 · As-is로 옮김) 매핑 행은 충돌로 치지 않고 되살리지도 않는다 — 줄 · 표 · 묶음은 그대로 되돌린다.
- 나누거나 붙일 수 없는 줄(그림 · 표 자리 · 캡션 · 잡음 줄, 행으로 읽는 표의 행 줄 `reason: "row_line"`)은 422 `line_not_editable`.
- 숨기면 번호 묶음에 보이는 출력 언어 줄이 남지 않는 `lang`은 422 `asis_line_hide_last`(`line_ids`) — 묶음째 빼려면 N/A로 보낸다(화면 문구).
- 기록(`asis_edits.payload`)에는 줄 id와 바꾸기 전 값, 매핑 이동만 담는다(원문 글 없음) — 되살릴 줄의 글은 범위로 블록에서 다시 읽는다.

### 3.3 문단 Excel — `GET /bundles/{id}/asis/paragraph-excel` · `POST …/paragraph-excel/preview` · `POST …/paragraph-excel/apply`

As-is 문서의 줄을 한 줄씩 내려받고, 같은 파일의 **Group** · **Noise** 칸만 되받아 묶음 열쇠와 잡음 표시를 한꺼번에 고친다(수백 줄을 Excel 거름 · 채우기로). 글은 되읽지 않는다 — 줄은 Line ID로 찾는다.

| 경로 | 누가 | 입력 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/asis/paragraph-excel` | 구성원 | `?document_id=` 선택(없으면 묶음의 읽은 As-is 전부 — 문서마다 시트 하나, 시트 이름은 문서 번호) | `.xlsx` 파일(`BND-0004_Paragraphs_<KST 시각>.xlsx`). `bundle_events` `asis.paragraph_excel` 한 줄(revision은 그대로) |
| `POST …/paragraph-excel/preview` | 구성원 | multipart `file` | `ParagraphImportOut` — 써 본 뒤 물린다(아무것도 바뀌지 않는다) |
| `POST …/paragraph-excel/apply` | 구성원 | multipart `file` · `revision` | `ParagraphImportOut` — 바뀐 문서마다 손질 기록 한 줄(`op: "excel_import"`, 되돌리기 한 번) |

- **시트(8열)**: `Line ID`(잠금) · `Group`(지금 묶음 열쇠, 글 서식) · `Noise`(`Y`/`N`) · `Section No.`(`numbering.build_section_numbers`, 점 기호 줄은 `5.1 •`) · `Text`(번호를 뺀 글) · `Lang`(`KO`/`EN`/빈칸) · `Number note`(글 앞 타자 번호를 번호로 읽었으면 `Read from text`) · `Remark`(잡음의 까닭, `Group start` · `Not a group start` · `Moved to group`, `Split or joined`). 잡음 줄은 회색 취소선이고 번호까지 글이다. 표 자리 줄(글 없음)과 머리말 · 꼬리말 · 각주 · 미주 줄은 싣지 않는다. 머리 줄 고정 · 자동 거름, Line ID 열만 잠근 시트 보호(거름 · 정렬 · 서식은 열어 둔다).
- **숨긴 열**(사용자 결정 2026-12-07): `Line ID` · `Number note` · `Remark`는 파일에서 숨긴 열이다(값 · Line ID 잠금은 그대로, 되받기는 머리 글로 열을 찾아 영향이 없다).
- **앱 안 보기** `GET /bundles/{id}/asis/paragraph-sheet?document_id=&around_group_id=`(구성원, 읽기만 — 기록 없음): 문서 하나의 문단 시트를 Export 미리보기 시트와 같은 꼴(`PreviewSheetOut` — `name` · `headers` · `rows[]`(`cells` · `meta` · `indents`) · `total` · `widths` · `bands` · `column_keys`)로 낸다. 칸은 `Group` · `Section No.` · `Text` · `Lang`, 잡음 줄은 줄째 뺀다. 시트 짓기는 파일과 같은 `build_paragraph_sheet`(줄 차례 · 들여쓰기 · 섹션 번호가 같다). 행 `meta`는 `group_id`(그 줄의 묶음) · `mapping_id: null` · `shared_cols`(윗행과 같은 Group · Section No. · Lang 칸 — 시트 전체에서), `indents`는 0이 아닌 칸의 들여쓰기 단계(`{"2": 1}`, Text 칸). 앞 500행, `around_group_id`면 그 묶음 첫 행을 가운데로 한 창. 다른 묶음의 문서는 404 `document_not_found`.
- **파일 속성** `sopa.asis_edits`: `{"<문서 id>": 그 문서의 마지막 손질 id(없으면 0)}`.
- **되받기**: 문서마다 잡음 표시를 먼저 고치고, 고정(`key_pin`)을 뺀 흐름 열쇠와 Group 칸을 견주어 다르면 그 값으로 고정하고 같으면(또는 칸이 비었으면) 고정을 푼다. `key_start` · 글은 건드리지 않는다. 머리 글(`Line ID` · `Group` · `Noise`)로 열을 찾고, Line ID가 없는 줄(이어 쓴 줄)은 건너뛴다.
- **거절**: 받은 뒤 그 문서를 손질했으면(파일 속성의 손질 id가 지금과 다르거나 Line ID가 없거나 남으면) 409 `excel_lines_changed` — 다시 내려받는다. 파일 속성을 잃은 사본은 Line ID로만 대조한다. 읽지 못하는 파일은 422 `excel_unreadable`(`reason`: `not_xlsx` · `no_columns` · `no_lines` · `bad_stamp` · `group_too_long` · `too_many_lines`), 20MiB를 넘으면 413 `too_large`. 풀면 부푸는 파일(풀린 크기 64MiB 초과 · 항목 2,000개 초과 · 압축 비율 200배 초과 — DOCX 업로드와 같은 검사 `open_safe_zip`)은 openpyxl에 넘기기 전에 422 `unsafe_zip`, DRM이 걸린 파일은 422 `drm_protected`. 읽는 양도 묶는다 — 묶음의 As-is 문서 수만큼의 앞 시트, 앞 여덟 열, 묶음의 줄 수 + 100개까지의 Line ID. 문서 하나라도 거절이면 아무것도 쓰지 않는다.

```ts
interface ParagraphImportOut {
  applied: boolean;           // preview는 false
  revision: number;
  documents: {
    document_id: number; doc_no: string; title: string;
    changed_lines: number;    // 묶음 열쇠가 바뀌는 줄
    noise_lines: number;      // 잡음 표시가 바뀌는 줄
    new_groups: number;
    vanishing_groups: number;
    vanishing_with_mappings: number;   // 그 가운데 매핑이 있는 것 — moved_mappings의 길이
    moved_mappings: MovedMapping[];    // 3.2와 같은 꼴
  }[];
}
```

## 4. To-be 섹션 나무 — `/api/bundles/{id}/tobe` · `/api/bundles/{id}/tobe/lines` · `/api/tobe-nodes/{id}/lines` · `/api/documents/{id}/tobe-places`

To-be 문서는 **Ready가 되는 업로드 트랜잭션에서** 섹션 나무(마디 `tobe_nodes`, 줄 `tobe_lines`)로 읽힌다 — 따로 만드는 요청은 없고, 문서를 지우면 함께 지워진다. 그 뒤로 나무를 바꾸는 길은 구조 고침(4.1절) 하나다. **구성원(owner · editor)만** 연다: 원문 글이라 `bundle.admin`에게도 열지 않는다(그림 내려받기와 같다). 구성원이 아니면 있는 묶음은 404 `bundle_not_found`, 있는 마디는 404 `tobe_node_not_found`다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/tobe` | 구성원 | — | `{documents: TobeDocument[]}` — 묶음의 Ready인 To-be 문서 전부(올린 차례)와 그 나무 |
| `GET /bundles/{id}/tobe/lines` | 구성원 | — | `{lines: {node_id, line_id, text, order}[]}` — 찾기용(사용자 요청 2026-12-06): 나무에 보이는 마디(줄 마디가 아닌 것)마다 그 마디의 글 — `/tobe-nodes/{id}/lines`의 숨지 않은 줄(`hidden: false`)과 같은 범위 · 같은 언어 고르기(출력 언어, 없으면 다른 언어), 글이 빈 줄은 빼고, 숨긴 마디(앞 섹션에 합침)는 싣지 않는다. 문서 · 나무 · 줄 차례. `line_id`는 펼친 글 줄의 `id`와 같다. 화면은 To-be에 찾기가 걸릴 때 한 번 받고 To-be 문서 · 마지막 구조 고침이 바뀌면 다시 받는다(최악 1,500섹션 약 0.08초 · 0.6MB) |
| `GET /tobe-nodes/{id}/lines` | 구성원 | — | `TobeLines` — 그 마디의 글, 두 언어 줄을 문서 차례로 싣고 줄마다 `hidden`. 화면이 섹션을 펼칠 때 한 번 부르고, 숨은 줄을 보는 동안(띠의 숨은 줄 단추 · `H` 누르고 있기)에만 `hidden` 줄을 흐리게 그린다 — 켜고 끌 때 다시 받지 않는다(v2.3.4). 옛 질의 `?all_langs`는 지웠다(붙여 보내도 무시) |
| `GET /documents/{id}/tobe-places` | 구성원 | — | `TobePlaces` — 그 To-be 문서의 마디마다 원본 자리(Preview의 To-be 판이 원본을 그리기 전에 문서마다 한 번, U7). As-is 문서면 `places: []` |

나무를 읽는 법(backend `app/sop/tobe_tree.py`, 판정은 서버에만 있다):

- **읽기 길**: 첫 칸이 `Chapter <n>`인 본문 표가 하나라도 있으면 WI 읽기, 아니면 조항 읽기(`pick_tree_reader`). 문서 종류(`kind`)와는 상관없다.
- **WI**: Chapter 표가 `ch<n>`, 그 안 자동 · 타자 번호 `n.m` 행이 단계 `ch<n>/<n.m>`, 첫 칸이 줄 글자(`A` · `A-1`)인 행이 줄 마디 `ch1/1.2/A` · `ch1/1.2/A/A-1`(단계가 없으면 `ch3/A`). 몸통 밖 부분은 `part:docinfo` · `part:flow` · `part:app<n>` · `part:rel`. 변경 요약 표 · 목차 표 · `Instruction` 표는 마디가 아니다(목차 표는 빈 Chapter 제목을 채우는 데만 쓴다).
- **조항(SOP · 옛 꼴)**: 번호가 붙은 제목 문단이 조항 `6.1.2`(윗마디는 `6.1` → `6`), `Appendix <n>` 문단이 `part:app<n>`. 조항이 하나도 없으면 문서 전체가 `part:doc` 하나이고 문서 경고 `no_sections`.
- **두 언어 세트는 한 마디**: 국문 · 영문 세트에서 경로가 같으면 한 마디다. 제목은 언어마다, 줄은 그 세트의 언어와 함께 둔다. 같은 언어에 같은 경로가 또 나오면 둘째부터 `#2`가 붙고(`ch1#2`) 문서 경고 `duplicate_path`.
- **확인할 번호**: 타자로 친 단계 번호의 앞 마디가 Chapter 번호와 다르거나(Chapter 1 안의 `2.5 mL를 …`), 제목 스타일 없이 번호 꼴만으로 열린 조항의 앞 마디가 0이거나 윗조항이 없으면(`0.5 M …`) 본문 글의 숫자일 수 있다. 마디는 적힌 대로 두고 문서 경고 `suspicious_section_number`로 알리기만 한다.
- 글 없이 자동 번호뿐인 Chapter 머리 칸(`Chapter 2.`) · 단계 칸(`1.1.`) · 부록 제목(`Appendix 1.`)도 읽는다(추출 신호 `empty_labels` · `labels_before`).
- **섹션**(`is_section`, 1단계 배정의 기본 깊이): WI는 단계 · 단계 없는 Chapter · 부분, 조항 읽기는 조항 전부와 부분. 줄 마디의 섹션은 위로 가장 가까운 섹션이다(`find_section_node`).

응답 꼴:

```ts
interface TobeDocument {
  id: number;
  doc_no: string;
  version: string;
  title: string;             // 문서 제목(문서 줄과 같은 값)
  kind: "SOP" | "WI" | "other";
  nodes: TobeNode[];         // 나무 차례 — 윗마디가 아랫마디보다 먼저 온다. 앞 섹션에 합쳐 숨긴 마디는 싣지 않는다(4.1절)
  last_edit: TobeEditMark | null;  // 그 문서의 마지막 구조 고침 — id가 다음 고침 · 되돌리기의 base_edit_id
}

interface TobeEditMark { id: number; actor: string; at: string /* ISO 시각 */; op: "move_lines" | "promote" | "demote" | "relabel" | "start_group" | "drop_group" | "lang" }

interface TobeNode {
  id: number;
  parent_id: number | null;
  path: string;              // 문서 안에서 하나뿐 — "ch2/2.1/B" · "6.1.2" · "part:docinfo" · "ch1#2"
  level: "chapter" | "step" | "line" | "clause" | "part";
  label: string;             // 화면 라벨: "Chapter 2" · "2.1" · "B" · "A-1" · "6.1.2" · "Appendix 1"(겹친 마디는 "Chapter 1 #2")
  title: string;             // 묶음 출력 언어의 제목, 없으면 다른 언어의 제목. 부분(level part)의 제목이 라벨과 같으면 ""(라벨이 곧 제목 — 행에 한 번만, 1차 T2)
  title_fallback: boolean;   // 출력 언어 제목이 없어 다른 언어로 대신했다
  is_section: boolean;
  n_lines: number;           // 그 마디의 글의 줄 수(아래 설명)
  head_text: string;         // 그 글의 첫 줄의 첫 조각(칸 안 줄바꿈 앞까지), 120자에서 "…"로 줄임 · 뒤 조각이 더 있으면 끝에 " …"(그림 줄뿐이면 "")
  can_demote: boolean;       // 합칠 곳이 있다 — 늘 demote_into != null과 같다(옛 화면 호환으로 남김, 화면은 demote_into를 읽는다)
  demote_into: { node_id: number; kind: "previous" | "parent" } | null;  // 합칠 곳(서버 판정 tobe_structure.map_merge_targets) — previous = 같은 부모의 바로 앞 형제가 같은 수준 섹션, parent = 앞 형제가 아예 없는 첫 자식이고 윗마디가 섹션. 앞 형제가 섹션이 아니거나 수준이 다르면 null(건너뛰지도 윗섹션으로 가지도 않는다). 화면은 kind로 메뉴 글을 고르고 윗섹션 번호는 마디 지도에서 읽는다
  edited: TobeEditMark | null;  // 이 마디를 건드린 마지막 구조 고침(화면의 "고침" 표시)
  hand_start: boolean;       // 사람이 연 묶음(4.1절 start_group — level "line"이고 경로 끝이 "edit:<고침 id>", 서버 판정 tobe_structure.is_hand_group). 화면은 묶음 줄에 꼬리표 "▸ 열쇠"
}

interface TobeLines {
  node_id: number;
  lines: TobeLine[];         // 문서 차례
}

interface TobePlaces {
  document_id: number;
  places: { node_id: number; xml_paths: string[] }[];  // 나무 차례, 자리가 없는 마디는 빠진다. xml_paths는 문서 차례(머리 블록을 찾았으면 맨 앞)
  numbers: { xml_path: string; number: string }[];     // 자동 번호 문단의 서버가 읽은 번호(문서 차례, As-is 줄의 number와 같은 읽기 — "6.1." · 칸 첫 문단의 "Chapter 2.")
  line_paths: string[];      // 그림 · 표 줄의 자리(TobeLine.place.xml_path)를 한 번씩, 문서 차례 — 원본 그리개가 그릴 때 함께 표지를 심는다(줄을 눌러도 다시 그리지 않게)
}

interface TobeLine {
  id: number | null;         // 합친 제목 줄(kind "merged_title")만 null — 저장된 줄이 아니다
  node_id: number;           // 이 줄이 바로 든 마디(섹션 아래의 줄 마디일 수 있다). 합친 제목 줄은 받는 산 마디
  lang: "ko" | "en";         // 줄이 든 세트의 언어(글자가 아니라 세트로 정한다). 합친 제목 줄은 그 제목 칸의 언어
  kind: "sentence" | "cell" | "heading" | "figure" | "caption" | "key_point" | "merged_title";  // merged_title = 아래 "합친 섹션의 제목"
  text: string;              // 그림 줄은 ""
  icon_tokens: IconToken[];  // 이 줄에 든 그림의 글자 자리 · MD5 · 이름(§3.1). 그림 줄은 at 0인 큰 그림 하나, 아이콘은 줄이 아니라 글 줄의 토큰
  edge: "first" | "last" | null;  // 섹션 경계에 닿았나(4.1절 경계 옮기기) — first는 앞 섹션으로, last는 뒤 섹션으로 보낼 수 있다. 그 언어에서 섹션의 마지막 남은 줄은 null
  can_promote: boolean;      // 이 줄에서 새 섹션을 시작할 수 있나(4.1절 promote — promote 검사와 같은 판정, 번호 꼴은 보내 봐야 안다)
  promote_reason: "section" | "nested" | "first_line" | "too_deep" | null;  // 못 하면 까닭 — 보내면 받을 tobe_promote_not_allowed의 reason과 같다
  can_start_group: boolean;  // 이 줄에서 섹션 안 묶음을 열 수 있나(4.1절 start_group — start_group 검사와 같은 판정, 열쇠가 겹치나는 보내 봐야 안다)
  start_group_reason: "section" | "nested" | "lang" | "first_line" | "too_deep" | null;  // 못 하면 까닭 — 보내면 받을 tobe_group_not_allowed의 reason과 같다
  starts_group: boolean;     // 묶음(줄 마디)의 그 언어 첫 줄 — 화면의 Not a group start가 node_id의 묶음을 닫는다(drop_group)
  front_key: string | null;  // 줄 앞 번호의 열쇠(G3 — `1.` · `1.1.` · `1.1` · `①`~`⑳`, 끝 점 뗌. backend tobe_tree.read_line_front_number, 나무 짓기가 묶음을 저절로 여는 판정과 같은 함수). 없으면 null — 화면은 Start group here… 창의 열쇠 칸을 이 값으로 미리 채운다. 합친 제목 줄은 null
  can_hide: boolean;         // 이 줄을 숨길 수 있나(4.1절 lang — 검사와 같은 판정 line_hide.can_hide_lines, As-is /asis 줄의 can_hide와 같은 함수). 출력 언어 줄이고 그 줄이 바로 든 마디(섹션의 제 줄은 섹션, 섹션 안 묶음의 줄은 그 묶음 — 매핑 대상)에 다른 출력 언어 줄이 남을 때만 — 숨은 줄 · 대신 보인 줄(출력 언어 줄이 없는 글)은 false
  place: { kind: "figure" | "table"; xml_path: string } | null;  // 그림 · 표 줄의 원본 자리(아래 "줄 자리") — 그 밖의 줄은 null
  hidden: boolean;           // 숨은 줄 — 기본 보기에서 빠진다(아래 "언어"). 판정은 서버 load_node_lines 한 곳
  merged_from: number | null;  // 합친 제목 줄이면 그 숨긴 마디 id, 아니면 null
}
```

- **마디의 글**: 그 마디의 줄에 그 아래 마디의 줄을 문서 차례로 더한 것 — 아래에 있는 다른 섹션 마디(와 그 아래)는 뺀다(`build_section_text`, 추천과 "바뀌지 않음"이 같은 글을 쓴다). 단계 `1.1`의 글은 제 설명 행과 줄 마디 `A` · `A-1` · `B`의 글이고, 조항 `6`의 글에 `6.1`의 글은 들지 않는다. `n_lines` · `head_text`와 `/lines`가 모두 이 글이다. **제목 줄은 빠진다**(1차 T2, `tobe.load_title_line_ids` → `tobe_tree.is_title_line`): 마디의 그 언어 첫 줄이 heading이고 그 글(앞 번호 뗀)이 그 언어 제목과 같으면 — 새 섹션 시작이 머리 줄을 제목으로 옮긴 줄 — 섹션 행 제목으로만 보이고 `/lines` · `n_lines` · `head_text` · `/tobe/lines`(찾기) · 바뀌지 않음 비교에 다시 들지 않는다(저장은 그대로, 되돌리기가 되살린다). WI 줄 마디(A · B)는 1차 T2부터 제목을 두지 않는다(행 글은 그 마디의 줄로 한 번만 — 옛 업로드의 줄 마디 제목은 바뀌지 않음이 계속 건너뛴다).
- **합친 섹션의 제목**(1차 C4, backend `tobe_live.select_merged_titles` 한 길): 섹션 합치기(demote)로 숨긴 마디의 제목(`title_ko` · `title_en`, 빈 것은 빼고)은 읽을 때 받는 산 섹션(사슬이면 끝까지 따라간 곳)의 글에 `kind: "merged_title"` 줄로 든다 — 자리는 그 마디가 옮긴 그 언어 첫 줄 바로 앞(받는 마디는 그 줄이 지금 든 섹션 — 줄이 새 섹션 시작 · 경계 옮기기로 옮겨 가면 제목도 따라간다), 옮긴 줄이 없으면(제목뿐인 섹션) 나무 차례로 뒤 마디의 첫 그 언어 줄 앞, 없으면 끝(`tobe_tree.place_merged_titles`). `id: null` · `merged_from` · `edge: null` · `can_promote: false` · `place: null` · `icon_tokens: []`, `hidden`은 보통 줄과 같은 규칙(보일 언어는 저장된 줄로만 고른다 — 합친 제목은 언어 고르기에 들지 않는다). 저장하지 않으니 되돌리면 사라진다. 그 마디의 첫 줄이 제목을 낸 줄(위 T2)이면 그 줄이 보통 줄로 보이므로 넣지 않는다. 바뀌지 않음 비교 · 추천 점수 글 · Batch 같은 글 · AI 예시도 같은 줄을 본다. `n_lines` · `head_text` · `/tobe/lines`(찾기)에는 들지 않는다.
- **언어**: 화면은 묶음 출력 언어 한 세트만 본다. 그 마디에 출력 언어 줄이 하나도 없으면(한 언어 세트뿐인 문서, 국문 세트 앞에 한 번만 있는 문서 정보 표) 다른 언어 줄로 대신한다(그 줄은 hidden이 아닌 보통 줄 — 표시는 없다). `/lines`는 늘 두 언어를 문서 차례로 내고, 보이는 언어(출력 언어, 대신했으면 다른 언어)가 아닌 줄에 `hidden: true`를 단다.
- `label`은 그 마디만의 이름이다. 화면은 단계를 앞마디와 이어 `Chapter 2 › 2.1`처럼 보인다. Excel의 Step No. 꼴은 결과 Excel 모듈이 따로 정한다.
- **원본 자리**(`/tobe-places`, backend `tobe_places.build_node_places`): 읽을 때 셈하고 저장하지 않는다(스키마 없음) — 줄의 `block_seq` → 그 문서 마지막 추출의 블록 `xml_path`(As-is 줄의 `xml_path`와 같은 꼴, 화면은 같은 원본 그리개로 칠한다). 마디 하나의 자리 = 마디의 글(위, 출력 언어 — 없으면 다른 언어)의 블록들, 그 앞에 마디 제목 · 라벨이 든 머리 블록(첫 줄 블록 앞 세 블록 안, 앞 마디의 줄을 만나기 전)을 찾으면 맨 앞. 글이 없는 마디(단계만 든 Chapter · 제목뿐인 조항)는 머리 블록 하나, 그것도 없으면 아래 마디 전부의 첫 줄 블록 하나. 한/영 두 반쪽 문서는 출력 언어 반쪽만. 원본 그리개는 자동 번호를 세지 않으니(As-is 원본 보기와 같은 규칙) `numbers`가 그 값을 준다(`tobe_places.read_block_numbers` → `numbering.read_number_range`). `/tobe` 응답(최악 1.28MB)에 싣지 않고 따로 둔 것은 화면이 보는 문서만 받게 하려는 것이다. 구성원이 아니면 404 `document_not_found`.
- **줄 자리**(`TobeLine.place` · `TobePlaces.line_paths`, backend `tobe_places.find_line_place` 한 곳, 사용자 요청 2026-12-06 — 그림 · 표 줄을 누르면 Preview의 그 자리로): 그림 줄(`kind: "figure"`)은 그 블록의 `xml_path`, 내용 표의 칸 줄은 그 칸이 든 표 전체의 자리(마지막 추출의 표 `xml_path`). WI 꼴(Chapter 마디가 있는 문서)의 바깥 표는 Chapter 표 · 단계 행이라는 문서의 틀이라 그 칸의 줄은 표 줄이 아니고, 칸 안의 표만 표 줄이다. 저장하지 않고 읽을 때 셈한다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin` 포함) | — |
| 404 | `tobe_node_not_found` | 없는 마디이거나 그 묶음의 구성원이 아님(앞 섹션에 합쳐 숨긴 마디도) | — |

### 4.1 To-be 구조 고침 — `POST /bundles/{id}/tobe/edits` · `POST /bundles/{id}/tobe/undo`

섹션 경계 · 머리가 잘못 읽힌 To-be를 원본을 다시 올리지 않고 바로잡는다(제품 명세 §2.3 "To-be 구조 바로잡기", 사용자 결정 2026-12-06). 매핑 단위는 그대로 섹션이다. **문서 안 줄 차례는 바뀌지 않는다** — 고침은 줄이 든 마디, 마디의 부모 · 나무 차례 · 번호 · 제목 · 숨김만 바꾼다. 쓰기 꼴은 As-is 손질(3.2절)과 같다: 묶음 잠금 → 그 문서의 마지막 고침 id 대조(`base_edit_id`, 다르면 409 `revision_conflict` entity `tobe_document`) → `revision` 대조(entity `bundle`) → 바꾸기 → revision + 1 → `bundle_events` 한 줄(`tobe.edit` · `tobe.undo`, id와 수만) + 고침 기록 `tobe_edits` 한 줄(되돌리기 한 번). 판정(경계인가 · 합칠 섹션이 있나 · 새 섹션을 열 수 있나 · 묶음을 열고 닫을 수 있나 · 줄을 숨길 수 있나)은 서버가 `/tobe`의 `demote_into` · `/lines`의 `edge` · `can_promote`(+ `promote_reason`) · `can_start_group`(+ `start_group_reason`) · `starts_group` · `can_hide`로 보낸다(backend `tobe_structure.py` · 숨기기는 As-is와 함께 쓰는 `line_hide.py` — 고침 검사와 같은 함수). 화면은 이 값만 읽고, 꺼진 항목의 까닭은 거절 코드의 세부 문구(`rule.<code>.<reason>`)와 같다. 변경은 묶음 출력 언어 줄에만 닿는다 — 화면은 보이는 언어의 줄 하나만 보내고 다른 언어 세트의 경계 · 제목은 그대로다(제품 명세 §2.3 "하지 않는다").

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `POST /bundles/{id}/tobe/edits` | owner · editor | `TobeEditIn` | `TobeEditOut` |
| `POST /bundles/{id}/tobe/undo` | owner · editor | `{revision, document_id, base_edit_id, confirm?}` | `TobeEditOut` — 그 문서의 마지막 고침(내 것)을 거꾸로 적용하고 기록을 지운다 |

```ts
interface TobeEditIn {
  revision: number; document_id: number; base_edit_id: number | null;   // base_edit_id = /tobe의 last_edit?.id
  op: "move_lines" | "promote" | "demote" | "relabel" | "start_group" | "drop_group" | "lang";
  line_ids?: number[];               // move_lines: 경계에 닿은 연속 줄(언어마다, 2,000개까지) · promote: 새 섹션 머리 줄(언어마다 하나, 첫 줄의 언어가 아랫마디를 가른다) · start_group: 묶음을 열 줄 하나 · lang: 바꿀 줄(고른 줄 그대로, 하나 이상)
  value?: "ko" | "en";               // lang — 바꿀 언어(보이기는 묶음 출력 언어, 숨기기는 다른 언어)
  direction?: "prev" | "next";       // move_lines
  node_id?: number;                  // demote: 합쳐질 섹션 · relabel: 고칠 마디 · drop_group: 닫을 묶음
  key?: string;                      // start_group — 묶음 열쇠(Excel Step No. 앞 글자), 60자. As-is 열쇠와 같은 손질(asis_edit.clean_group_key — 앞뒤 떼기 · 사이 하나로), 비면 422 group_key_empty
  label?: string;                    // promote(없으면 머리 줄 앞 번호를 읽는다) · relabel — 그 수준의 번호 꼴(Chapter 3 · 2.2 · 6.1.3, 부분은 글 그대로), 60자
  title_ko?: string; title_en?: string;  // relabel, 500자
  confirm?: boolean;                 // 매핑이 옮겨지는 고침을 확인하고 보낸다
}
interface TobeEditOut {
  applied: boolean;                  // false = 확인이 필요해 쓰지 않음(트랜잭션을 물렸다). confirm: true로 다시 보낸다
  changed: boolean;                  // false = 바뀐 것 없음(revision · 기록 그대로)
  revision: number;
  moved_mappings: { source_kind: "document" | "group" | "line"; source_id: number; from_node_id: number; to_node_id: number; mode: "moved" | "same" }[];
  document: TobeDocument | null;     // 고친 문서의 나무(/tobe 꼴) — applied false면 null
}
```

- **move_lines**(경계 옮기기): 고른 줄은 모두 한 섹션 것이고, 언어 줄 차례에서 이어져 있고, 그 끝이 섹션 경계에 닿아야 한다(앞으로면 그 앞 줄, 뒤로면 그 뒤 줄이 다른 섹션). 줄은 그 이웃 줄이 든 마디로 간다. 섹션이 없는 줄(단계가 있는 Chapter의 Key Point)은 옮기지 않고 그쪽으로도 옮기지 않는다. 매핑은 그대로.
- **promote**(새 섹션 시작): 그 줄부터 섹션 끝까지가 새 섹션이다 — 같은 부모 · 같은 수준의 새 마디(경로 `<부모 경로>/edit:<고침 id>`, 화면 · Excel은 경로를 보이지 않는다), 나무 차례는 원래 섹션의 남는 아랫마디 다음. 새 섹션으로 가는 것은 머리 줄과 같은 마디 · 같은 언어의 뒤 줄들과, 머리 줄 뒤에서 시작하는 아랫마디 전부(그 아래 줄은 마디를 따라간다). 머리 줄은 `heading`이 되고 제목은 그 줄 글(앞 번호를 뗀 것). 머리 줄은 섹션 자신의 줄이거나 아랫마디 없는 바로 아래 줄 마디(WI A · B)의 줄이어야 하고(`reason: "nested"`), 섹션의 그 언어 첫 줄은 안 된다(`first_line`) — 줄마다의 판정(`section` · `nested` · `first_line` · `too_deep`)은 `/lines`의 `can_promote` · `promote_reason`과 같은 함수(`tobe_structure.map_promote_blocks`)다. 매핑은 원래 섹션(앞쪽 절반)에 남는다. 머리 줄이 든 줄 마디(WI B — To-be 묶음, G1)의 줄이 모든 언어에서 다 옮겨 가면(머리 줄이 그 마디의 첫 줄) 그 마디는 id째 새 섹션 아래로 간다 — 머리 줄만 새 섹션의 줄이 되고 나머지 줄은 마디에 남으며, 그 마디로 보낸 매핑도 그대로 따라간다(되돌리면 원래 섹션 아래로).
- **demote**(섹션 합치기): 합칠 곳은 `demote_into`와 같다 — 같은 부모의 바로 앞 형제가 같은 수준의 섹션이면 그 섹션, 앞 형제가 아예 없는 첫 자식이고 윗마디가 섹션이면 윗섹션(새 op 없음, 기록 `into_node_id` 꼴도 같다). 줄과 직계 아랫마디는 그 섹션으로 가고(윗섹션이면 그 글 끝에 이어진다 — 줄 차례는 그대로), 마디는 지우지 않고 숨긴다(`retired_edit_id` — `/tobe` · 추천 · Excel · 아이콘 · 매핑 저장 대상 어디에도 보이지 않는다). 합쳐지는 섹션의 매핑은 받는 섹션으로 옮기고(같은 As-is 대상이 받는 섹션에도 보내져 있으면 `same` — 받는 섹션 것만 남긴다), 옮길 매핑이 있으면 `confirm` 없이는 `applied: false` + `moved_mappings`(화면의 확인 창 "이 섹션에 보낸 묶음 n개가 섹션 …로 옮겨집니다").
- **start_group**(섹션 안 묶음 시작, G2): 섹션은 그대로 두고 그 줄부터 같은 언어 줄 차례에서 같은 마디(섹션 자신 또는 나뉘는 묶음)의 이어진 줄까지 — 다음 묶음 시작이나 섹션 끝까지 — 를 새 줄 마디(level `line`, 경로 `<섹션 경로>/edit:<고침 id>`, `label` · `number_parts`는 열쇠 `[key]`)로 옮긴다. 새 마디는 섹션 바로 아래이고(묶음 안에 묶음은 두지 않는다 — 묶음 안 줄에서 열면 그 묶음이 둘로 나뉜다), 나무 차례는 그 줄 뒤에서 시작하는 첫 아랫마디 자리(없으면 섹션 아래 끝). 시작은 묶음 출력 언어 줄에만 — 다른 언어 줄은 섹션 · 묶음에 남는다(Excel이 한 언어). 줄마다 열 수 있나(`section` · `nested` · `lang` · `first_line` · `too_deep`)는 `/lines`의 `can_start_group` · `start_group_reason`과 같은 함수(`tobe_structure.map_group_start_blocks`)이고, 같은 섹션 바로 아래에 같은 라벨의 묶음이 있으면 422 `group_key_taken`(읽기가 처음부터 겹쳐 놓은 글자 묶음은 그대로 — `duplicate_path` 경고만). 매핑은 옮기지 않는다. Excel Step No.는 `4 (Appendix 4)` 꼴(`format_step_no` 그대로).
- **drop_group**(묶음 시작 아님, G2): 묶음(섹션 안 줄 마디 — 읽은 WI 글자 묶음도)을 닫는다. 줄은 언어마다 그 묶음 첫 줄 바로 앞 줄이 든 같은 단계의 앞 묶음(같은 윗마디 아래 줄 마디 — 앞 줄이 그 아래 묶음 A-1에 들었으면 A)으로, 그런 묶음이 없으면 윗마디(첫 묶음이면 섹션)로 간다(`tobe_structure.map_group_drop_targets`). 아랫마디와 매핑은 출력 언어 줄이 간 곳으로, 마디는 합치기처럼 숨긴다(`retired_edit_id`, 기록 꼴도 demote와 같다). 옮길 매핑이 있으면 `confirm` 없이는 `applied: false`. 묶음이 아니면 422 `tobe_group_not_allowed` reason `not_group`.
- **lang**(줄 숨기기 · 보이기, C2 — As-is 손질 3.2절 lang과 같은 뜻 · 같은 화면 항목 **Hide line** · **Show line**, 원칙 4): 고른 줄의 `lang`을 `value`로 바꾼다 — 줄 차례 · 마디 · 매핑 · 제목은 그대로, 숨은 줄은 읽을 때(`/lines`의 `hidden`) 정해지니 Excel · 바뀌지 않음 · 추천 · Batch가 저절로 따른다. 줄은 그 문서의 보이는 마디에 있어야 한다(404 `tobe_line_not_found`). 숨기면 그 줄이 바로 든 마디(섹션 · 섹션 안 묶음 — 매핑 대상, As-is가 번호 묶음마다 세는 것과 같다)에 출력 언어 줄이 하나도 남지 않으면 422 `tobe_line_hide_last`(`/lines`의 `can_hide`와 같은 `line_hide.can_hide_lines` — As-is 손질 lang 검사와 같은 함수 — 남은 줄 수에 제목 줄은 세지 않고, 고른 제목 줄은 숨길 줄로 센다). 바뀔 줄이 없으면 `changed: false`. 기록은 줄마다 앞 언어(`lines: [{id, lang}]`) · `value` — 되돌리기는 그 값으로 돌린다(매핑을 건드리지 않아 `tobe_mappings` 충돌이 없다). 고침 표시는 그 섹션에.
- **relabel**(번호 · 제목 고치기): `label`(→ `number_parts`) · `title_ko` · `title_en`. 경로는 그대로(문서 안 열쇠). 줄 마디(A · B)는 고치지 않는다. Excel Step No.는 고친 번호로 나온다. 같은 값이면 `changed: false`.
- **다시 읽기**(1차 B4 · G2): 문서 다시 읽기는 고침 기록을 모두 지우지만 사람이 연 묶음은 새 나무에 다시 놓는다 — 그 묶음의 첫 줄을 (블록, 언어, 차례)로 새 줄과 짝지어 그 줄이 새 나무에서 든 섹션에서(지금 윗마디가 아니다 — 섹션을 합쳐 묶음이 앞 섹션 아래로 갔어도 다시 읽기가 합치기를 지워 섹션을 되살린다) 열 수 있으면(같은 판정 · 열쇠가 겹치지 않음) 같은 경로로 열어 id · 매핑을 지키고, 못 놓으면 그 묶음만 빠지고 매핑은 그 섹션으로 간다(첫 줄을 못 찾으면 묶음을 열었던 섹션 — 경로 앞부분). 다만 그 첫 줄이 새 나무에서 읽은 묶음(줄 앞 번호 · WI 글자 — G3)의 첫 줄이면 매핑은 섹션이 아니라 그 묶음으로 간다(같은 자리의 묶음이다). 닫은 묶음 · 합친 섹션은 되살아나고 옮겼던 매핑도 돌아온다. 닫은 묶음은 합친 섹션의 제목 줄(`merged_title`)로 끼우지 않는다 — 합치기(demote)만 그렇다.
- **되돌리기**: 문서마다 마지막 고침부터, 내 고침만(남의 것이면 409 `undo_conflict` reason `tobe_other_editor`). 합치기를 되돌리면 숨긴 마디 · 줄 · 아랫마디와 옮긴 매핑이 그 앞 모습으로 — 옮긴 매핑의 As-is 대상마다 지금 행이 고친 직후와 다르면(옮긴 행을 바꿈 · 앞 섹션에도 있어 지운 행의 대상을 Deleted로 저장하거나 비움) 409 `undo_conflict` reason `tobe_mappings`. 새 섹션을 되돌리면 그 마디를 지운다 — 그 섹션에 그 뒤 보낸 매핑이 있으면 원래 섹션으로 옮기므로 `confirm` 없이는 `applied: false`. 묶음 시작 · 묶음 닫기의 되돌리기는 각각 새 섹션 · 합치기의 되돌리기와 같다(묶음에 보낸 매핑은 줄이 온 마디로, confirm). 매핑의 Ctrl+Z(5절 되돌리기)와는 따로다.
- 추천 색인은 그 묶음 To-be 문서들의 고침 id 목록 전부를 해시에 넣어 고치거나 되돌리면 다시 짓는다(7절). "바뀌지 않음" · 추천 · AI 순위는 읽을 때 계산하므로 고친 구조를 그대로 따른다. To-be 문서를 As-is로 옮기면(`side-answer` move) 그 문서의 고침 기록도 지운다.

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `document_not_found` | 이 묶음의 읽은 To-be 문서가 아님 | — |
| 404 | `tobe_line_not_found` · `tobe_node_not_found` | 그 문서의 줄 · 보이는 마디가 아님 | `line_ids` · `node_id` |
| 409 | `revision_conflict` | 문서의 마지막 고침 id(entity `tobe_document`)나 묶음 revision이 다름 | `conflicts` |
| 409 | `undo_conflict` | 남의 고침(`tobe_other_editor`) · 옮긴 매핑의 대상 행이 바뀜(`tobe_mappings`) | `edit_id`, `reason` |
| 422 | `tobe_line_not_at_edge` | move_lines가 경계에 닿지 않음 · 보내면 섹션에 그 언어 줄이 남지 않음 | `line_ids`, `reason`: `section` · `not_contiguous` · `edge` · `empty_section` |
| 422 | `tobe_promote_not_allowed` | promote 머리 줄이 안 됨 | `line_ids`, `reason`: `lang` · `section` · `nested` · `first_line` · `too_deep` |
| 422 | `tobe_group_not_allowed` | start_group 줄이 묶음을 열 수 없음 · drop_group 마디가 묶음이 아님 | `line_ids` · `node_id`, `reason`: `section` · `nested` · `lang` · `first_line` · `too_deep` · `not_group` |
| 422 | `group_key_taken` | start_group 열쇠의 묶음이 그 섹션에 이미 있음 | `key` |
| 422 | `group_key_empty` | start_group 열쇠가 빔 | — |
| 422 | `tobe_line_hide_last` | lang으로 숨기면 그 마디(섹션 · 섹션 안 묶음)에 출력 언어 줄이 남지 않음 | `line_ids` |
| 422 | `tobe_no_previous_section` | 합칠 섹션이 없음(바로 앞 같은 수준 형제 섹션도, 첫 자식의 윗섹션도 아님) | `node_id` |
| 422 | `tobe_label_invalid` | 번호가 그 수준 꼴이 아님 · promote에 번호가 없고 머리 줄에서도 못 읽음 · 줄 마디를 relabel | `level`, `reason`: `shape` · `missing` · `line` |
| 422 | `nothing_to_undo` | 되돌릴 고침이 없음 | — |

## 5. 매핑 — `/api/bundles/{id}/mappings` · `/api/justification-phrases`

사람이 확정한 "As-is 대상 → To-be 대상"이다. As-is 대상은 **문서 · 번호 묶음 · 줄** 셋이고 아래 것이 이긴다(줄 > 묶음 > 문서): 자기 행이 없는 줄은 그 묶음의 행을, 그것도 없으면 그 문서의 행을 물려받는다. To-be 대상은 **마디 · `deleted`(삭제) · `na`(범위 밖)** 셋이다. 한 As-is 대상이 여러 마디로 갈 수 있다(1:다). **물려받기와 묶음 상태는 서버가 풀어 보낸다**(backend `mapping_rules.resolve_targets` · `read_group_state`) — 화면은 그 값을 그리고 다시 풀지 않는다. 매핑은 구성원(owner · editor)만 읽고 쓴다(`bundle.admin`은 404).

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/mappings` | owner · editor | — | `Mappings` |
| `GET /bundles/{id}/mappings/{mapping_id}/compare` | owner · editor | — | `Compare` — 그 행의 두 단 비교(바뀌지 않음, N10-R5). 이 묶음의 행이 아니면 404 `mapping_not_found` |
| `POST /bundles/{id}/mappings/save` | owner · editor | `{revision, ops: MappingOp[]}` | `MappingWrite` — 한 요청이 한 트랜잭션이고 되돌리기 한 번 |
| `POST /bundles/{id}/mappings/undo` | owner · editor | `{revision}` | `MappingWrite` — 부른 사람의 마지막 저장을 되돌린다 |
| `GET /bundles/{id}/exact-matches` | owner · editor | — | `ExactMatches` — Batch 탭: 보내지 않은 묶음 가운데 To-be 섹션 하나와 글자까지 같은 것(아래 "Batch") |
| `POST /bundles/{id}/exact-matches/send` | owner · editor | `{revision, items: {group_id, node_id}[]}` | `ExactSend` — 고른 후보를 한 번의 저장으로(되돌리기 한 번) |
| `GET /bundles/{id}/justifications` | owner · editor | — | `{items: {text, rows, groups}[], revision}` — 이 묶음 행들의 Justification 고유값(아래 "Justification 고유값 · 일괄 바꾸기") |
| `POST /bundles/{id}/justifications/replace` | owner · editor | `{revision, from, to}` | `MappingWrite` — 사유가 `from`과 같은 행 전부를 `to`로(빈 글이면 지우기), 한 번의 저장 · 되돌리기 한 번 |
| `GET /justification-phrases` | 로그인(활성 계정) | — | `{phrases: Phrase[]}` — 켜진 사유, 최근에 쓴 것부터 200개까지(전사 공용) |
| `GET /admin/justification-phrases` | `reference.manage` | — | `{phrases: AdminPhrase[]}` — 꺼진 것까지 |
| `PATCH /admin/justification-phrases/{id}` | `reference.manage` | `{text?, active?}` | `AdminPhrase` — 이미 저장된 매핑의 사유 글은 바뀌지 않는다 |

요청:

```ts
type Source = { kind: "document" | "group" | "line"; id: number };
type TargetIn = { kind: "node"; node_id: number } | { kind: "deleted" | "na" };   // node_id는 섹션이든 그 안의 줄 마디(WI A · B · C-1 = 화면의 To-be 묶음, G1)든 된다
type Origin = "human" | "recommended" | "ai" | "seed";   // 사람이 무엇을 눌러 받았는지(기본 human)

type MappingOp =
  | { op: "set"; sources: Source[]; targets: TargetIn[]; justification_extra?: string; origin?: Origin }
  | { op: "add"; sources: Source[]; targets: TargetIn[]; justification_extra?: string; origin?: Origin }
  | { op: "clear"; sources: Source[] }
  | { op: "edit"; mapping_id: number; justification_extra?: string; change_summary?: string; unchanged_override?: "changed" | "unchanged" | null };
```

- `set`: 그 대상의 대상 목록을 `targets`로 바꾼다. 목록에 없는 행은 지우고 새 대상은 더하며 차례(`position`)는 목록 차례다. **이미 있던 대상의 행은 남긴다**(그 행의 사유 · 요약이 그대로다 — 1:다에서 대상 하나를 뺄 때 쓴다). 남는 행의 `origin`은 이번 요청의 값으로 바뀐다(마지막으로 무엇을 눌러 골랐는지). `justification_extra`를 보내면 그 대상의 모든 행에 쓴다.
- `add`: 대상을 더한다(1:다). 이미 있는 대상은 그대로 둔다. `justification_extra`는 새 행에만 쓴다.
- `clear`: 그 대상 **자신의** 행을 지운다 — 그러면 위(묶음 · 문서)에서 물려받는다. 씨앗 묶음(`is_seed`)에서 행이 있던 대상을 지우면 "사람이 지움" 표시(`seed_clears`)가 남아 정답표를 다시 가져와도 그 대상에 씨앗 답을 쓰지 않는다(7.2절). 그 저장을 되돌리면 표시도 걷힌다. 보통 묶음에는 남기지 않는다.
- `edit`: 행 하나의 글 칸을 고친다. 보낸 칸만 바뀐다(글 칸을 비우려면 빈 글, `unchanged_override: null`은 뒤집은 값을 걷는다). **`change_summary`는 받아도 쓰지 않는다**(사용자 결정 2026-12-06 — Change summary는 결과 Excel이 기계로 계산한다, 6절. 옛 화면이 보내도 422가 되지 않게 칸만 남긴 것이고, 그 칸만 보낸 요청은 바뀐 것이 없는 저장이다). `justification_extra`는 그 행의 **사람 Justification 전체**다(전에는 묶음 사유 뒤에 덧붙이는 글).
- op는 차례대로 적용된다 — 한 요청의 여러 op가 같은 As-is 대상을 건드려도 된다(뒤 op가 앞 op의 결과 위에서 돈다).
- **바뀐 것이 없는 저장**(같은 대상을 또 보냄)은 `revision`을 올리지 않고 기록도 남기지 않는다 — 응답의 `changed`가 `false`이고 `revision`은 그대로다. 빈 저장이 되돌리기 한 번을 먹지 않는다.
- 한계: `ops` 1~10개, op마다 `sources` 1~2,000개 · `targets` 1~20개, `justification_extra` 0~1,000자, `change_summary` 0~2,000자(쓰지 않지만 꼴은 본다). 모르는 칸은 422.
- 저장 때 `justification_extra`가 있으면 사유 목록에 적는다 — 빈 글자를 접어 같은 글이면 `use_count`가 늘고, 새 글이면 행이 생긴다(저장 한 번에 글마다 한 번).

**Justification 고유값 · 일괄 바꾸기**(사용자 결정 2026-12-06 — Batch 탭 "사유" 갈래):

- `GET /bundles/{id}/justifications` → `{items: {text: string; rows: number; groups: number}[]; revision: number}` — 이 묶음 매핑 행들의 `justification_extra` 고유값(빈 글은 싣지 않는다). 같은 글 판정은 서버 `mappings.normalize_justification` 하나(앞뒤 공백만 무시, 가운데 빈 글자 · 대소문자는 다른 글). `rows`는 그 글을 가진 매핑 행 수, `groups`는 그 행들이 덮는 번호 묶음 수(묶음 행은 그 묶음, 줄 행은 그 줄의 묶음, 문서 행은 그 문서의 묶음 전부). 차례는 대소문자를 접은 글 차례 — 오름 · 내림차순 · 거름은 화면이 한다.
- `POST /bundles/{id}/justifications/replace` `{revision, from, to}` → `MappingWrite` — 사유가 `from`과 같은 행 전부에 `edit`(`justification_extra = to`)을 한 번의 저장으로(`apply_mapping_ops` — revision 하나, `mappings.save` 기록 한 줄, Ctrl+Z 한 번). `to`가 빈 글이면 지우기, `to`는 사유 목록에 적힌다(저장과 같게). `from` 1~1,000자(앞뒤 공백을 걷어 비면 422), `to` 0~1,000자. 낡은 `revision`은 409 `revision_conflict`, 그 글을 가진 행이 없으면 404 `justification_not_found`, `from`과 `to`가 같으면 바뀐 것이 없는 저장(`changed: false`).

응답 꼴:

```ts
interface Mappings {
  revision: number;                    // 읽은 때의 묶음 revision — 다음 쓰기에 싣는다
  rows: MappingRow[];                  // 행 전부(id 차례)
  documents: { id: number; targets: Target[] }[];   // As-is 문서마다 문서째 보낸 대상(없으면 [])
  groups: GroupState[];                // 문서 · 묶음 차례
  progress: { groups: number; assigned: number; split: number; partial: number; unassigned: number };   // empty 묶음은 세지 않는다
  axis_undecided_asis: number;         // 공장을 정하지 않은 As-is 문서 수(N07) — 위쪽 알림
  unnamed_icons: number;               // 이름 없는 아이콘 종류 수(N06 §3.1, 가벼운 셈) — 위쪽 알림. 판은 창을 열 때 GET /icons로
}

interface MappingRow {
  id: number;
  source_kind: "document" | "group" | "line";
  source_id: number;
  target_kind: "node" | "deleted" | "na";
  target_node_id: number | null;       // node일 때만
  position: number;                    // 한 As-is 대상 안 차례(0부터)
  justification_extra: string;         // 사람 Justification 전체(묶음 사유는 Excel Info에만 — 2026-12-06)
  change_summary: string;              // 옛 사람 요약 — 더 쓰지 않는다(새로 쓰이지 않고 Excel · 판정이 읽지 않는다)
  unchanged_override: "changed" | "unchanged" | null;
  origin: Origin;
  updated_by: string;
  updated_at: string;
  unchanged: Unchanged | null;         // 바뀌지 않음(N10-R4) — 읽을 때 계산한다. Deleted · N/A 행은 null
}

interface Unchanged {
  state: "same" | "changed";           // 실효 상태 — 사람이 뒤집은 값이 있으면 그것, 없으면 기계 판정(판정할 줄이 없으면 same)
  matched: number;                     // 기계 판정: 같은 글로 맺은 As-is 줄 수
  total: number;                       // 기계 판정: 견준 As-is 줄 수(약한 글은 빼고)
  override: "changed" | "unchanged" | null;
  no_justification: boolean;           // 바뀐 행(state changed)인데 justification_extra가 비었다 — 거름 "사유 없음" · 칩 "No justification"(판정 unchanged_rules.is_changed_without_justification)
}

interface Target {
  kind: "node" | "deleted" | "na";
  node_id: number | null;
  via: "line" | "group" | "document";  // 어느 대상의 행에서 왔나 — 묶음 머리에서 via가 document면 물려받은 것
  mapping_id: number;
}

interface GroupState {
  id: number;
  document_id: number;
  state: "unassigned" | "assigned" | "split" | "partial" | "empty";
  targets: Target[];                   // 묶음 머리의 대상 — 묶음 자신의 행, 없으면 문서의 행
  line_targets: Record<number, Target[]> | null;   // 그 묶음 안에 줄 자신의 행이 있을 때만: 내용 줄마다의 풀이. null이면 모든 내용 줄이 targets와 같다
  target_removed: TargetRemoved | null;   // 보낸 곳의 To-be 문서가 지워져 할 일로 돌아온 묶음만(D25, 아래 "Target removed")
}

interface TargetRemoved {
  document_name: string;               // 지울 때의 문서 번호(없으면 제목 · 파일 이름)
  at: string;                          // 지운 때(KST ISO)
  actor: string;                       // 지운 사람의 로그인 ID
}

interface MappingWrite {
  revision: number;                    // 새 묶음 revision(바뀐 것이 없으면 그대로)
  changed: boolean;                    // false면 아무 행도 바뀌지 않았다 — revision · 기록 그대로
  rows_changed: MappingRow[];          // 새로 생겼거나 값이 바뀐 행
  rows_deleted: number[];              // 지워진 행의 id
  documents: { id: number; targets: Target[] }[];   // 문서째 쓴 문서만
  groups: GroupState[];                // 그 쓰기가 닿은 묶음만(문서째 쓰면 그 문서의 묶음 전부, 줄에 쓰면 그 줄의 묶음)
  unchanged: Record<number, Unchanged | null>;   // 그 쓰기가 닿은 문서 · 묶음에 걸친 행마다 다시 계산한 바뀌지 않음(바뀌지 않은 행도 견줄 줄이 달라졌을 수 있다)
}

interface Compare {
  state: "same" | "changed" | null;    // 실효 상태 — Deleted · N/A 행은 null(목록도 빈다)
  machine_state: "same" | "changed" | "empty" | null;
  override: "changed" | "unchanged" | null;
  matched: number;
  total: number;
  asis: { line_id: number; document_id: number; text: string; icon_tokens: IconToken[] }[];   // 견준 As-is 줄(문서 차례)
  tobe: { line_id: number | null; node_id: number; node_label: string; document_id: number; text: string; icon_tokens: IconToken[] }[];   // 대상 마디 아래 전부(마디 제목이면 line_id null)
  // icon_tokens는 판정이 견준 이름을 실은 토큰(§3.1) — 아이콘만 다른 줄이 같은 글로 보이지 않게 화면이 칩으로 그린다. document_id는 그림을 읽을 문서
  pairs: { asis_index: number | null; tobe_index: number | null; asis_line_id: number | null; tobe_line_id: number | null;
           basis: "same" | "contained" | "order" | "none" }[];   // 보일 차례 — 자리는 asis · tobe 목록의 차례(0부터)
}

interface ExactMatches {
  revision: number;                    // 읽은 때의 묶음 revision — 화면은 revision이 바뀌면 다시 묻는다
  items: { group_id: number; group_key: string; heading: string; document_id: number;   // As-is 묶음(heading = /asis의 heading_text)
           node_id: number; tobe_document_id: number; node_label: string;               // 같은 글의 섹션 하나(node_label = 마디 라벨 "2.1")
           n_lines: number }[];                                                         // 견준 As-is 줄 수(머리 줄 뺌). As-is 문서 → 묶음 차례
  counts: { candidates: number; ambiguous: number };   // ambiguous = 같은 글의 섹션이 둘 이상이라 목록에 싣지 않은 묶음 수
}

interface ExactSend extends MappingWrite {
  sent: number;                        // 보낸 묶음 수
  skipped: number;                     // 보내는 순간 다시 판정해 더는 그 섹션의 후보가 아니라(그새 배정됨 · 글이 바뀜) 건너뛴 수
}

interface Phrase { id: number; text: string; lang: "ko" | "en"; use_count: number }
interface AdminPhrase extends Phrase { last_used_at: string; created_by: string; active: boolean }
```

- **바뀌지 않음**(N10, `unchanged_rules.judge_unchanged` 하나): 그 행의 As-is 대상 아래 내용 줄 가운데 물려받기 결과에 그 행의 대상 마디가 든 줄(갈라진 묶음이면 그리로 간 줄만, 출력 언어로 보이는 줄)을, 대상 마디와 그 아래 마디 전부(아래 섹션 포함 — Chapter면 그 Chapter 전부)의 마디 제목 · 줄과 견준다. 같은 언어끼리, 같은 글(`normalize_identity` — 번호 · 글머리 · 공백 · 따옴표 · 끝 마침표만 다르면 같음)을 차례로 한 번씩 맺고, 못 맺은 15자 이상 줄은 To-be 줄을 이은 글 안에 낱말 경계로 통째로 있으면 맺은 것으로 센다(문단 경계만 다름, "log"는 "logbook" 안에서 맺히지 않는다). 약한 글(5자 미만 · 글자 없음)은 세지 않는다. `matched == total`이면 같음, `total == 0`이면 기계 판정 `empty`. 실효 상태는 뒤집은 값 > 적은 Change summary(있으면 바뀜) > 기계 판정(`empty`는 same). To-be에 더 있는 줄은 따지지 않는다. 비교 보기의 쌍은 `align_lines`(같은 글의 가장 긴 차례 줄을 닻, 닻 사이는 차례로)에서 판정이 같은 글로 맺은 짝으로 고친 것이고(차례만 바뀐 같은 글도 `same`), 경계 관대 맞추기로 맺은 As-is 줄의 쌍은 `contained`다.
- **Batch**(사용자 결정 2026-12-06, backend `exact_match.match_exact_sections` 하나): 후보는 자기 행도 물려받은 행도 없는 묶음(문서째 보낸 묶음 · 줄 하나라도 보낸 묶음은 빠진다) 가운데 견줄 글이 To-be 섹션(`is_section` 마디) **하나**의 견줄 글과 같은 것이다. 견줄 글 = 줄마다 `normalize_identity`(번호 · 글머리 · 공백 · 따옴표 · 줄 끝 마침표만 다르면 같음, 아이콘은 이름째 — 바뀌지 않음과 같은 줄 글)를 차례대로 빈칸 하나로 이은 것, 같은 언어끼리. As-is 쪽은 출력 언어로 보이는 내용 줄에서 맨 앞에 이어진 제목 줄(머리 — To-be에서는 마디 제목이라 견주지 않는다)을 뺀 것, To-be 쪽은 섹션 글(그 마디와 아래의 섹션 아닌 마디의 줄, 그림 · 캡션 빼고 — 마디 제목은 들지 않는다). 본문이 비는 쪽은 제목으로 견준다(1차 I): 그 언어의 섹션 글이 빈 섹션은 그 언어 마디 제목(라벨 · 번호뿐인 제목 `Appendix 1` · `6.2` 제외), 머리 줄을 빼면 줄이 없는 묶음은 머리 줄들. 한 글자 · 줄 차례가 달라도 다르다. 약한 글(5자 미만 · 글자 없음)의 묶음은 빼고, 같은 글의 섹션이 묶음의 To-be 문서 전체에서 둘 이상이면 `ambiguous`로 수만 센다. 보내기는 묶음을 잠그고 다시 판정해 **지금도 그 섹션의 후보인 것만** 매핑 저장 길(`apply_mapping_ops`, `set` · origin `human`)로 한 번에 쓴다 — revision + 1, `mappings.save` 한 줄이라 `POST /mappings/undo` 한 번이 모두 되돌린다. 보낼 것이 없으면 바뀐 것 없는 저장(`changed: false`, revision 그대로)이고 모두 `skipped`다. 같은 글이라 바뀌지 않음은 `same`이고 Change summary는 빈다. 한계: `items` 1~2,000개. 거절은 저장과 같다(`revision_conflict` 등).
- **묶음 상태**는 그 묶음의 내용 줄(출력 언어로 보이는 제목 · 문장 · 칸 줄)마다 푼 대상으로 정한다. `unassigned` 모두 미배정 · `assigned` 모두 같은 대상 집합 · `split` 대상 집합이 둘 이상 · `partial` 일부만 미배정 · `empty` 내용 줄이 없음(그림만 — 진행 수와 Excel에서 빠진다).
- **되돌리기**는 부른 사람의 아직 되돌리지 않은 마지막 `save` 하나를 되돌린다(다시 하기는 없다). 그 저장이 건드린 As-is 대상의 행을 저장 앞의 값으로 되살린다(행 id도 그대로). 그 대상의 지금 행이 그 저장이 남긴 값과 다르거나(다른 사람이 그 뒤에 고침) 되살릴 행의 마디 · 대상이 지워졌으면 409 `undo_conflict`다 — `revision_conflict`와 달리 다시 보내도 같으므로 화면은 알리기만 한다.
- 쓰기마다 `bundles.revision`이 하나 오르고 `bundle_events`에 `mappings.save`(건드린 대상의 행 앞뒤 값, 원문 글 없음) · `mappings.undo` 한 줄이 남는다.
- **Target removed**(D25, `mapping_rules.find_target_removal` 하나): To-be 문서를 지우면(`DELETE /documents/{id}`) 함께 지운 매핑의 As-is 대상(`[종류, id]`)과 문서 이름이 그 `document.delete` 기록의 `removed_sources` · `document_name`에 남는다(As-is 문서 지우기에는 없다). 읽을 때(`GET /mappings` · 저장 · 되돌리기 응답의 `groups`) 묶음이 할 일(`unassigned` · `partial`)이고 그 묶음에 닿는 대상(묶음 · 그 문서 · 그 안 줄) 가운데 지우기로 행을 잃은 뒤 매핑 쓰기(`mappings.save` · `mappings.undo` — set · add · clear · 되돌리기 모두)가 그 대상을 한 번도 건드리지 않은(지금 행도 없는) 것이 있으면 가장 나중의 지우기를 `target_removed`로 싣는다. 새로 보내면 사라지고, 그 뒤 Clear하거나 되돌려 할 일로 돌아가도 옛 까닭은 다시 뜨지 않는다. 열쇠 단위라 문서째 대상을 다시 보냈다 비워도 그 문서의 다른 묶음에는 옛 까닭이 붙지 않고, 손대지 않은 묶음 · 줄 자신의 대상이 잃은 까닭은 남는다. 다른 묶음의 저장은 까닭을 끝내지 않는다. 묶음을 지우면 기록도 함께 지워진다. 저장하는 값은 기록뿐이다(스키마 · 기존 행 그대로).

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin` 포함) | — |
| 409 | `revision_conflict` | 요청의 `revision`이 지금과 다름 — 화면은 다시 읽고 이어 보낸다 | `conflicts[…]` |
| 422 | `target_node_not_in_bundle` | 대상 마디가 이 묶음 To-be 문서의 마디가 아님 — 화면은 나무를 다시 읽는다 | `node_ids` |
| 422 | `target_node_merged` | 대상 마디가 앞 섹션에 합쳐 숨긴 마디(4.1절) — 화면은 나무를 다시 읽는다 | `node_ids` |
| 422 | `target_node_required` | `node`인데 `node_id`가 없거나 `deleted` · `na`인데 있음 | `kind` |
| 422 | `source_not_in_bundle` | As-is 대상이 이 묶음의 읽힌 As-is 문서 것이 아님 | `kind`, `ids` |
| 422 | `delete_with_target` | `deleted` · `na`가 다른 대상과 함께 있음(`set`의 목록, `add`로 섞임) | — |
| 404 | `mapping_not_found` | `edit`의 행이 이 묶음에 없음 | `mapping_ids` |
| 409 | `undo_conflict` | 되돌릴 저장 뒤에 그 대상이 바뀜, 또는 되살릴 행의 마디 · 대상이 지워짐 | `event_id` |
| 422 | `nothing_to_undo` | 되돌릴 내 저장이 없음 | — |
| 404 | `phrase_not_found` | 없는 사유 | — |
| 409 | `phrase_exists` | 고친 글이 다른 사유와 같음 | `phrase_id` |
| 422 | `phrase_empty` | 고친 글이 빈 글자뿐 | — |

### 5.1 공장 · 기기 값 — `/api/axis-values` · `/api/admin/axis-values`

문서에 고르는 공장 · 기기 값의 공용 목록이다(N07). 값 하나는 `{id, kind: "plant"|"instrument", name, aliases: string[], active}`이고 별칭은 표 · 제목에 적히는 다른 꼴이다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /axis-values` | 로그인(활성 계정) | — | `{values: AxisValue[]}` — 꺼진 값까지(이미 고른 문서의 칩 이름), 화면이 `active`로 고르는 칸에서 거른다 |
| `GET /admin/axis-values` | `reference.manage` | — | `{values: AdminAxisValue[]}` — `AxisValue` + `created_by` · `created_at` · `used_by`(그 값을 고른 문서 수) |
| `POST /admin/axis-values` | `reference.manage` | `{kind, name, aliases?}` | 201 `AdminAxisValue` — 같은 종류에 같은 이름(대소문자 무시)은 409 `axis_value_exists` |
| `PATCH /admin/axis-values/{id}` | `reference.manage` | `{name?, aliases?, active?}` | `AdminAxisValue` — 없으면 404 `axis_value_not_found` |
| `DELETE /admin/axis-values/{id}` | `reference.manage` | — | 204 — 고른 문서가 있으면 409 `axis_value_in_use`(`documents`: 수), 끄기를 안내한다 |

- 더하기 · 고치기(이름 · 별칭 · 켜짐)는 같은 트랜잭션에서 **사람이 고치지 않은 To-be 문서**(`axis_source`가 `human`이 아닌 것)의 공장 · 기기를 다시 읽는다(`axis.refresh_tobe_axes`) — 묶음 revision은 올리지 않는다.
- 배정 화면 위쪽 알림의 수는 `GET /bundles/{id}/mappings`의 `axis_undecided_asis`다(공장을 정하지 않은 As-is 문서 수 — 읽은 As-is 가운데 사람이 저장하지 않았고 공장이 비어 있는 것, `axis.is_plant_undecided`). 결과 Excel은 같은 판정으로 남은 일 `undecidedPlants`를 낸다(막지 않음).
- 추천 후보 거름 `axis.filter_candidates_by_axis(asis_doc, tobe_docs) -> set[doc_id]`는 순수 함수다(추천 모듈이 부른다). `filter_candidates_with_flag`는 같은 판정에 남는 문서가 없어 거름을 풀었는지(`relaxed`)를 함께 낸다.

## 6. 결과 Excel — `/api/bundles/{id}/export/preview` · `/api/bundles/{id}/export.xlsx`

구성원(owner · editor)만 연다 — 아니면 있는 묶음도 404 `bundle_not_found`(`bundle.admin` 포함, 원문 글이 실린다). 시트는 셋이다: `Restructuring`(9열 — `sheet_model.R_HEADERS`) · `Documents` · `Info`. 행 짓기는 `app/sop/export_rows.py`(순수)이고 물려받기 · 묶음 상태는 매핑 판정(`resolve_targets` · `read_group_state`)을 그대로 쓴다.

- **한 행 = As-is 번호 묶음 하나**: 묶음 안 내용 줄(출력 언어로 보이는 제목 · 문장 · 칸 줄)을 차례로 보며 풀이(대상 집합)가 같은 줄끼리 이어진 구간으로 나누고, 구간마다 **대상 섹션** 하나에 한 행(`position` 차례 — 같은 섹션의 줄 마디(To-be 묶음, G1)와 그 섹션 자신으로 간 대상은 처음 나온 자리의 한 행으로 묶인다, `group_row_targets`. 그 행의 Justification · Change summary는 묶인 대상 전부의 것). 대상이 없는 구간은 To-be 칸이 빈 한 행. 내용 줄이 없는 묶음(그림 · 캡션만)은 행이 없다. As-is 문서 차례는 문서 번호(없으면 파일 이름에서 확장자를 뗀 것)의 자연 차례, 같으면 올린 차례.
- **칸**: `SOP No.` 문서 번호 · `Ver.` · `Step No.` 묶음 열쇠(`(front)`는 빈칸) · `Simple Description` 그 구간 첫 줄(번호 뗌, 글 속 아이콘 자리에 묶음 · 사전 이름 `[이름]`, 없으면 `[icon]`, 300자에서 `…`) · `Doc No.` To-be 문서 번호 · `Deleted` · `N/A` · `Title` To-be 문서 제목(삭제 · 범위 밖은 빈칸) · `Step No.` `format_step_no`(SOP `6.1.2`, WI 단계 `Chapter 2, 2.1`, WI Chapter `Chapter 3`, 부분은 라벨 그대로, 줄 마디 `B (Chapter 2, 2.1)` · `E (Chapter 3)`, 한 행에 같은 섹션의 줄 마디 여럿이면 `format_step_nos`가 열쇠를 처음 나온 차례로 이어 `I, J (Chapter 3)` — 섹션 자신이 섞여도 열쇠만) · `Deleted` · `N/A` · `Change summary` **기계가 계산한 서식 있는 글**(사용자 결정 2026-12-06 — `change_summary.build_change_segments` 하나, 같은 글은 바뀐 곳 앞뒤 두 낱말만 남기고 나머지는 `…`): 그 구간의 줄들에게 그 대상을 준 매핑 행(묶음 · 문서 행 + 줄 자신의 행) 가운데 하나라도 바뀌지 않음(N10)의 실효 상태가 바뀜이면, 구간의 As-is 줄(번호 뗌, 아이콘 `[이름]`)과 대상 섹션 글(마디와 그 아래 전부 — 바뀌지 않음과 같은 견줄 줄)을 N10의 줄 맞추기(`align_with_judgement`)로 문단끼리 맺고, 바뀐 문단 안은 낱말(한국어는 어절, 어간이 같은 어절 하나 ↔ 하나는 글자) 차이로 — 같은 글 그대로, 빠진 글은 빨강 취소선, 더한 글은 초록, 문단 사이는 줄바꿈. 실리는 To-be 줄은 그 행 As-is 줄과 맺어진 줄(같은 글 · 경계 관대로 든 줄 — 문단만 나뉘었으면 같음 · 내용어가 30% 이상 겹치는 차례 쌍)과 그 첫~끝 사이에 끼인 짝 없는 줄(더함)뿐이고, 범위 밖 줄(같은 섹션으로 간 다른 묶음 · 행의 글, 섹션 제목)은 싣지 않는다. 맺어진 줄이 없으면 As-is 줄 전부 빠짐. As-is 줄이 모두 글자 없는 줄이면 출력 언어 To-be 줄과만 견준다. 사람이 바뀜으로 뒤집었는데 조각이 없으면(글은 같다) 출력 언어로 `Revised` · `수정`(서식 없는 글). 같음이면 빈칸, Deleted · N/A · 미배정 행도 빈칸. 32,767자(UTF-16)에서 자르고 `…` · `Justification` 행의 사람 사유만 — 그 매핑 행들의 `justification_extra` 빈칸 아닌 글을 줄 차례로, 같은 글은 한 번, 줄바꿈으로 잇는다(묶음 사유는 넣지 않는다 — `Info`에만). As-is 문서 차례는 자연 차례(숫자 덩어리는 수로 — `SOP-9` < `SOP-10`)이고 `Documents` 시트도 같다. 시스템 값(머리 · `Deleted` · `N/A` · 경고 말)은 영어 한 벌, 내용 글만 출력 언어다.

`GET /api/bundles/{id}/export/preview?app_version=&around_group=` → 200

```json
{
  "file_name": "BND-0004_Restructuring_20261204-0930.xlsx",
  "remaining": 6,
  "unresolved": [
    {"key": "unassignedGroups", "count": 5, "href": "/bundles/4/assign?group=812", "notice": false, "groups_truncated": false,
     "groups": [{"group_id": 812, "position": 3, "key": "7.5", "doc_no": "SOP-QA-0101", "title": "Record the result."}]},
    {"key": "partialGroups", "count": 1, "href": "/bundles/4/assign?group=815", "notice": false},
    {"key": "sectionNumbers", "count": 0, "href": "/bundles/4", "notice": false},
    {"key": "failedDocuments", "count": 0, "href": "/bundles/4", "notice": false},
    {"key": "changedNoJustification", "count": 2, "href": "/bundles/4/assign?group=820", "notice": false},
    {"key": "trackedChanges", "count": 1, "href": "/bundles/4", "notice": true}
  ],
  "sheets": [
    {
      "name": "Restructuring",
      "headers": ["SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"],
      "rows": [
        {"cells": ["SOP-QA-0101", "3", "7.5", "Record the result.", "WI-QA-0201", "Balance", "Chapter 2, 2.1", "Record the result in the logbook.", "…"],
         "meta": {"group_id": 812, "mapping_id": 40, "shared_cols": []},
         "segments": {"7": [{"kind": "same", "text": "Record the result "}, {"kind": "add", "text": "in the logbook"}, {"kind": "same", "text": "."}]}}
      ],
      "total": 1466,
      "widths": [64, 34, 76, 330, 72, 120, 92, 110, 170],
      "bands": [{"label": "As-is", "span": 4, "tone": "asis"}, {"label": "To-be", "span": 5, "tone": "tobe"}],
      "column_keys": ["sop_no", "version", "step_no", "description", "doc_no", "title", "to_step_no", "change", "justification"]
    }
  ]
}
```

- `segments`(서식 있는 칸이 있는 행만 — 없으면 키째 빠진다): 칸 자리(`cells` 0부터 — JSON 열쇠는 글) → `{kind: "same" | "del" | "add"; text: string}[]`. 지금은 Change summary 칸(7)만 싣는다. 같음 조각은 바뀐 곳 앞뒤 두 낱말만 싣고 나머지는 같음 조각 안의 `…`다(사용자 요청 2026-12-06 — `change_summary.shorten_segments`, 생략한 줄바꿈도 `…`에 묻힌다). 그 칸의 `cells` 글은 조각 글을 이은 것과 같고, 파일의 서식 있는 글(빠짐 빨강 취소선 `FFD93025` · 더함 초록 `FF188038`)과 같은 조각이다 — 화면은 계산하지 않고 이 조각을 같은 색으로 그린다(G15).
- `rows`는 머리 줄 없이 시트마다 앞 500행(`MAX_PREVIEW_ROWS`), `total`은 파일의 자료 행 수다. `meta`(Restructuring 행만, 나머지 시트는 `null`)는 화면만 읽는다: `mapping_id`는 그 행의 대상을 준 매핑 행(미배정은 `null`), `shared_cols`는 같은 묶음의 윗행과 같은 칸(1 · 2 · 3 · 4 · 9번째 열 가운데, `cells` 자리 0부터) — 화면이 흐리게 그린다. 파일에는 값을 그대로 쓴다.
- **남은 일(`unresolved`)**: 항목마다 수와 그 자리로 가는 앱 주소(`href`, 없으면 `null`)와 `groups`(묶음 단위 항목 — `unassignedGroups` · `partialGroups` · `orderBreaks` · `changedNoJustification` — 만 채운다. 그 묶음들을 Excel 차례로 앞 200개까지: `group_id` · `position`(Excel 차례 0부터 — 여러 항목에 든 묶음을 화면이 한 줄로 합친다) · `key` 묶음 열쇠 · `doc_no` · `title` Assign As-is Tree 줄과 같은 머리 글(번호를 뺀 글, `asis.build_heading_text`) 160자까지. 상한에서 잘렸으면 `groups_truncated: true`(화면은 이 값만 본다). `changedNoJustification`은 묶음 · 줄 자신의 매핑 행이 덮는 행의 묶음만 — 문서째 행만 덮는 행은 수에만 든다. 다른 항목은 `[]`). 화면은 Export 남은 일을 묶음마다 Tree 줄로 그린다(U13). 어느 것도 받기를 막지 않는다. 지금 항목은 미배정 묶음 · 일부만 배정한 묶음(Go = 배정 화면 `?group=<Excel 차례의 첫 묶음>`), 본문 숫자가 마디를 열었을 수 있는 To-be 문서(`suspicious_section_number`), 거절 · 실패 문서, 바뀐 행인데 Justification 칸이 빈 Restructuring 행(`changedNoJustification` — 사용자 결정 2026-12-06, 전 `changedNoSummary`. 칸과 같은 기준: 그 행을 덮는 매핑 행 가운데 하나라도 바뀜이고 그 행들의 사유를 모은 글이 비었나 — `export_rows.RowSource.lacks_justification`, 판정 `unchanged_rules.is_changed_without_justification`. 수는 Excel 행 수(문서째 행만 덮는 행까지), 묶음 줄 · Go는 묶음 · 줄 자신의 매핑 행이 덮는 행의 묶음이고 없으면 `null`), 변경 추적을 수락한 문서(`notice: true` — 알림만), 공장 없는 As-is(`undecidedPlants`, N07), 옛 꼴 점수인데 To-be로 둔 문서(`oldFormatTobe`, N05 — `template_rules.is_old_format`), 이름 없는 아이콘 종류(`unnamedIcons`, N06 — Go = 묶음 아이콘 판 `/bundles/{id}/icons`), 묶음 차례가 튄 자리(`orderBreaks`, N16 — `asis_groups.find_order_breaks`, 사람이 끈 것은 빠진다. Go = 배정 화면 `?group=<첫 자리의 묶음>`). 0인 항목도 싣는다(화면이 ✓로 접는다). `remaining`은 `notice`가 아닌 항목 수의 합이다.
- `around_group`(선택, As-is 묶음 id ≥ 1 — 배정 화면 바닥 시트 D23)이면 시트마다 `rows`가 앞 500행 대신 그 묶음의 첫 행(`meta.group_id`)을 가운데로 한 500행 창이다(`sheet_model.limit_window`). `total`은 그대로 파일의 자료 행 수, 응답 꼴은 같다. 그 묶음의 행이 없는 시트(`Documents` · `Info`)와 이 묶음에 없는 id는 앞에서부터 — 인자 없는 응답과 같다. 숫자가 아니거나 0 이하면 422.
- `app_version`(선택, `^[0-9A-Za-z.+-]*$` 20자까지)은 화면 빌드의 앱 버전이다 — backend는 버전을 모르므로 화면이 실어 `Info`에 적는다. 다른 꼴이면 422.

`GET /api/bundles/{id}/export.xlsx?app_version=` → 200 `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="BND-0004_Restructuring_<KST yyyymmdd-HHmm>.xlsx"`.

- 시트마다 머리 한 줄(굵게), 첫 행 고정(`A2`), `Restructuring` · `Documents`는 머리 줄에 자동 거름. 열 폭은 `R_COLUMN_WIDTHS`. 모든 글 칸은 `excel_export.write_text_cell`(`=` · `+` · `-` · `@`로 시작해도 글), Change summary 칸은 `write_rich_cell`(openpyxl `CellRichText` — 조각마다 글꼴, 같은 규칙).
- `Documents`: `Side` · `Doc No.` · `Ver.` · `Title` · `Kind` · `Template score` · `Warnings` · `Plants` · `Instruments` — 읽은 문서를 As-is 다음 To-be로. 경고는 영어 짧은 말을 ` · `로(`Tracked changes accepted (7)` · `Other language only` · `Check section numbers` · `Repeated section numbers` · `No sections found` · `Old format kept as To-be` — 옛 꼴 점수의 To-be, 점수로 붙인다). `Template score`는 To-be에만(N05, 없으면 빈칸), 공장 · 기기(N07)는 값 이름을 `; `로.
- `Info`: `Item` · `Value` — 묶음 코드 · 제목 · 출력 언어 · 묶음 사유 · 내보낸 시각(KST) · 내보낸 사람(loginId) · 앱 버전 · 묶음 · 상태별 묶음 수 · `Deleted` · `N/A` 행 수 · `Changed rows`(바뀐 Restructuring 행) · `Changed rows without justification`(그 가운데 Justification 칸이 빈 행 — 남은 일과 같은 수) · `Unnamed icons`(이름 없는 아이콘 종류 수, N06).
- 받기는 `bundle_events`에 `export` 한 줄(`{rows, file_name}`)을 남긴다. 묶음을 바꾸지 않으므로 `revision`은 그대로다.

## 7. 섹션 추천 — `POST /api/bundles/{id}/recommendations`

구성원(owner · editor)만 — 아니면 있는 묶음도 404 `bundle_not_found`(`bundle.admin` 포함). 매핑에는 쓰지 않는다 — revision을 받지도 올리지도 않는다. 사람이 후보를 누르면 매핑 저장(5절)에 `origin`을 실어 보낸다: 근거에 `ai`가 있으면 `"ai"`, 글자 겹침 · 앞 묶음뿐이면 `"recommended"`, 나무에서 고른 것은 `"human"`(N12-R8).

```ts
// 요청 — 화면은 보이는 묶음(과 고른 묶음)만 100개씩 묻는다
{
  group_ids: number[] /* 0~100 */,
  tobe_doc_ids?: number[] /* 사람이 고른 To-be 문서 거름, 0~200, 비면 거르지 않음 */,
  focus_group_id?: number /* 사람이 고른 묶음 — AI 작업을 쌓을 때 그 묶음이 든 덩이를 앞 순위로(N12-R6). 후보에는 영향 없음 */
}
// 응답 200
{
  items: {
    group_id: number;
    candidates: { node_id: number; basis: ("text" | "prev" | "ai")[] }[];
    deleted_hint: boolean;             // AI가 이 묶음은 삭제될 듯하다고 했다(N12-R7) — 화면은 Deleted? 칩만, 사람이 눌러야 삭제
    ai_pending: boolean;               // 이 묶음의 AI 순위 작업이 대기 · 실행 중(이번 요청이 쌓은 것 포함, P4) — 화면은 답이 올 때까지 글 추천 대신 기다림
  }[];
  axis_relaxed: boolean;               // 공장 · 기기 거름(N07)에 남는 후보가 없어 거름을 풀었다
  ai: { state: "off" | "pending" | "ready" | "failed" };   // AI 보조 순위(N12-R6)
}
```

- `items`는 요청 차례가 아니라 As-is 문서 · 묶음 차례다. 이 묶음의 읽힌 As-is 문서 것이 아닌 `group_id`는 빠진다(거절하지 않는다 — 손질로 지워진 묶음). 101개 이상 · 모르는 칸은 422.
- `candidates`는 위 셋까지, **차례가 순위다 — 점수 · 순위 숫자 · 다른 묶음 글 · 예시 글 · AI의 설명 글은 싣지 않는다**(G8 · D5). 근거: `text` 글자가 겹친다(3-gram TF-IDF 코사인, 제목은 두 번), `prev` 같은 As-is 문서에서 가장 가까운 앞 묶음(내용 줄이 있고 사람이 확정한)이 간 섹션(최고점의 0.3을 더함), `ai` 사내 모델이 매긴 순위(N12). 글이 전혀 겹치지 않는 섹션은 내지 않는다 — 후보가 없으면 빈 목록.
- 후보는 묶음 To-be 문서의 섹션 마디(`is_section`)다. 후보 문서 = 공장 · 기기 거름(As-is 문서와 공장 · 기기 값이 맞는 To-be 문서 — 한쪽이 비었으면 공통, 남는 것이 없으면 전부 + `axis_relaxed: true`) ∩ `tobe_doc_ids`(이 묶음의 읽은 To-be 문서만, 교집합이 비면 사람이 고른 문서가 이긴다). 사람이 고른 문서에 섹션이 없으면 후보도 없다.
- 섹션 색인은 서버 메모리에 묶음 · 출력 언어마다 두고, To-be 문서가 더해지거나 지워지면 다음 요청이 다시 짓는다.
- **AI 보조 순위(N12)**: `AI_ENABLED`와 `AI_SECTION_RANK_ENABLED`가 함께 참일 때만 돈다 — 아니면 `ai.state`는 `"off"`이고 작업을 쌓지 않는다.
  - 묶음마다 입력 해시(묶음 점수 글 + 글자 겹침 후보 위 8의 (마디 id, 섹션 글 해시) 집합 + 비슷한 확정 매핑 예시 4개의 내용 집합 — 차례 · 예시 id는 넣지 않는다)가 맞는 AI 제안이 있으면 합친다: AI 순위(그 묶음 후보 가운데 3개까지)가 먼저(`ai`, 글자 겹침 위 셋에도 있으면 그 `text` · `prev`를 뒤에) → 남은 자리는 글자 겹침 차례(겹친 것은 뺀다) → 모두 셋.
  - 맞는 제안이 없고 미배정(묶음 머리에도 그 안 줄에도 확정이 없음 — Split · Partial은 묻지 않는다)이며 글자 겹침 후보가 있는 묶음은 이 요청이 AI 작업(`section_rank`)을 쌓는다 — 10개씩 한 작업, 한 요청은 한 `request_id`, `focus_group_id`가 든 덩이는 사람 순위 · 나머지는 미리 돌리기 순위(이미 미리 돌리기로 줄 선 focus는 순위를 올린다). 이 요청이 쓰는 것은 작업 행뿐이다. 대기 · 실행 중인 묶음은 다시 쌓지 않고, 마지막 작업이 실패한 묶음은 5분 뒤에 다시 쌓는다. 예시 색인이 저장으로 낡았으면 이 요청은 지난 색인으로 답하고 뒤에서 다시 짓는다(기다리지 않는다). 화면은 덩이 안에서 커서를 옮기면 그 묶음 하나(`group_ids: [id]`, `focus_group_id: id`)를 따로 물어 순위를 올린다.
  - `ai.state`: `pending` 요청한 묶음 가운데 작업이 대기 · 실행 중(이번에 쌓은 것 포함) · `failed` 마지막 작업이 실패(5분 안) · `ready` 그 밖(맞는 제안이 있거나 물을 것이 없음). 화면은 `pending`이면 상단 바 AI 작업 목록(7.1절)이 바뀔 때 다시 묻는다. AI가 꺼지거나 실패해도 글자 겹침 후보는 그대로다(G16).
  - `items[].ai_pending`: `ai.state`는 요청한 덩이 전체의 것이라, 묶음 하나가 AI 순위를 기다리는지는 이 칸이 말한다 — 이번에 쌓았거나 대기 · 실행 중인 작업에 든 묶음만 `true`(맞는 제안이 있거나 · 물을 것이 없거나 · 5분 안에 실패한 묶음, AI가 꺼졌으면 `false`). 배정 화면은 이 묶음을 고른 동안 목록 대신 점 넷과 "AI ranking…"을 보이고 숫자 글쇠 · `Enter` · `Ctrl+Enter`와 보내기 단추를 막는다(사용자 요청 2026-12-05 P4 — 20초가 지나면 글 추천으로 떨어진다).

## 7.1 AI 작업 목록 — `GET /api/ai/jobs/recent`

로그인한 활성 계정(퇴직 계정 403 `inactive_account`). 내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 AI 작업(과 구성원이 아니어도 내가 요청한 추천 점검 `rank_eval` 작업, 7.2절)을 요청(`request_id`)으로 묶어, 최신 요청부터 50개까지(요청을 먼저 고르고 그 요청의 작업을 모두 센다 — 큰 점검이 다른 요청을 목록 밖으로 밀거나 수가 잘리지 않는다). 상단 바 AI 작업 표시가 무엇인가 돌면 3초, 조용하면 30초마다 묻는다. 원문 · 프롬프트 · 제안 내용은 싣지 않는다.

```ts
{
  server_time: string;                 // KST — 화면이 경과 시간을 서버 시계로 잰다
  requests: {
    request_id: string; bundle_id: number; bundle_code: string; bundle_title: string;   // bundle_* — 요청이 처음 쌓은 묶음(대표)
    bundles: number;                   // 든 묶음 수 — 추천 점검 한 번은 고른 묶음이 여럿이어도 요청 하나다. 2 이상이면 화면은 대표 묶음 밑이 아니라 "Bundle n개" 머리 아래 한 줄로 둔다
    kind: "section_rank" | "rank_eval"; // 화면 이름 i18n ai.kind.<kind> — "Section ranking" · "섹션 순위", "Recommendation check" · "추천 점검"
                                       // 목록 한 줄은 section_rank면 그 묶음 배정 화면, rank_eval이면 /admin?tab=eval로 간다
    total: number;                     // 작업 수
    groups: number;                    // 대상 번호 묶음 수
    jobs: { queued: number; running: number; done: number; failed: number; stale: number; cancelled: number };
    error_counts: Record<string, number>;   // 실패 코드 → 수(timeout · server_error · connection · client_error · config · invalid_reply · internal · interrupted)
    background: boolean;               // 모두 미리 돌리기(사람이 고른 묶음이 들지 않음)
    requested_by_me: boolean;
    created_at: string; started_at: string | null; finished_at: string | null;   // finished_at — 돌고 있으면 null
  }[];
}
```

## 7.2 정답표 씨앗 · 추천 점검 — `/api/admin/seeds` · `/api/admin/eval`

모두 `reference.manage`(아니면 403 `missing permission: reference.manage`). 씨앗 묶음은 보통 묶음과 같은 꼴이다(`bundles.is_seed`) — 문서 · As-is · To-be · 매핑 · Excel 경로(1~6절)가 그대로 열리고(구성원 · `bundle.admin`), 묶음 목록(`GET /bundles`)에서만 `reference.manage`에게 가린다(N01, 사용자 결정 2026-12-04). 아래 씨앗 경로는 씨앗이 아닌 묶음이면 404 `seed_not_found`.

| 메서드 · 경로 | 요청 | 응답 |
|---|---|---|
| `GET /admin/seeds` | — | `{seeds: SeedBundle[]}` — 최근에 고친 것부터 |
| `POST /admin/seeds` | `{title, output_lang: "ko" \| "en"}` | 201 `SeedBundle` — `bundles.create_bundle(is_seed)`, 만든 사람이 owner |
| `DELETE /admin/seeds/{id}?revision=` | — | 204 — 문서 · 매핑 · 예시 · 가져오기 기록 · 점검 숫자째(CASCADE) |
| `POST /admin/seeds/{id}/sheet` | multipart `file`(.xlsx) | `SheetPreview` — 아무것도 쓰지 않는다 |
| `POST /admin/seeds/{id}/import` | multipart `file` · `layout`(JSON 글) · `revision` | `SeedImportResult` — 매핑 저장 한 번(되돌리기 한 번, 5절 `mappings.undo`) |
| `GET /admin/eval` | — | `EvalList` — 씨앗 묶음과 부른 사람이 여는 묶음(구성원 · `bundle.admin`, 묶음 목록과 같은 규칙) 가운데 확정 매핑이 있는 것 |
| `POST /admin/eval/runs` | `{bundle_ids: number[] /* 1~50 */}` | `EvalList` — AI 칸 작업(`rank_eval`)은 점검 한 번에 요청(`request_id`) 하나, 꺼내는 순위는 맨 뒤(사람의 `section_rank` 작업이 미리 돌리기까지 모두 먼저 돈다). 확정 매핑이 없거나 점검할 수 없는(씨앗도 아니고 부른 사람이 열지 못하는) 묶음이 있으면 422 `eval_bundle_unavailable` `{bundle_ids}`(있는지 없는지를 가리지 않는다) |

```ts
type SeedLayout = { header_row: number | null; columns: Partial<Record<Role, string /* 열 글자 */>>; step_more: string[] };
type Role = "asis_doc" | "asis_ver" | "asis_step" | "asis_text" | "tobe_doc" | "tobe_title" | "tobe_step" | "tobe_text" | "change" | "justification";
type SeedImportRecord = { id; file_name; sha256; layout: SeedLayout; rows; matched; deleted; na; unmatched_doc; unmatched_asis; unmatched_tobe; relaxed; imported_by; imported_at };
type SeedBundle = { id; code; title; output_lang; revision; n_asis_docs; n_tobe_docs; n_examples; n_mappings /* 지우기 확인 창 */; imports: SeedImportRecord[] /* 최근 5 */; updated_at };
type SheetPreview = {
  file_name: string; sha256: string; layout: SeedLayout;
  headers: Record<string, string>;                       // 머리 줄의 열 글자 → 머리 글
  preview: { row: number; cells: Record<string, string> }[];   // 머리 다음 빈 줄이 아닌 첫 10줄 — 열 글자 → 칸 글
  issues: string[];                                      // no_header · missing:<역할>(asis_doc · tobe_doc · tobe_step) · duplicate:<열>
  required_roles: string[];                              // 열이 꼭 있어야 하는 역할 — 화면이 고른 열로 missing을 다시 센다
  n_rows: number;                                        // 그 열로 읽은 자료 줄 수
};
type SeedImportResult = {
  record: SeedImportRecord;
  unmatched: { row: number; reason: "doc" | "asis" | "tobe"; value: string /* 앞 80자 */ }[];   // 위 200개 — 응답으로만, 저장하지 않는다
  kept_human_groups: number;                             // 사람이 고쳐(사람 행 · 사람이 지움) 씨앗을 쓰지 않은 번호 묶음 수
  revision: number;
};
type EvalRun = { id; kind: "text" | "ai"; n; top1; top3; doc1; started_at; finished_at: string | null; run_by; state: "done" | "running" | "incomplete" };
type EvalList = {
  ai_enabled: boolean;                                   // AI_ENABLED + AI_SECTION_RANK_ENABLED — 꺼져 있으면 Run은 글자 겹침 칸만
  bundles: { id; code; title; is_seed; n_mappings; origins: { human; recommended; ai; seed }; text_runs: EvalRun[]; ai_runs: EvalRun[] /* 최근 2 */ }[];
};
```

- **파일**: 정답표 파일은 저장하지 않는다. 화면은 고를 때 읽어 둔 바이트(K3)를 미리보기와 가져오기에 두 번 보낸다. 20MiB 넘으면 413 `too_large`. openpyxl에 넘기기 전에 문단 Excel 되받기와 같은 ZIP 안전 검사(`extract.docx_reader.open_safe_zip` — xlsx 풀린 크기 64MiB · 항목 수 · 압축 비율 · 경로)를 거친다: 422 `unsafe_zip` · `drm_protected`, 읽지 못하면 422 `seed_sheet_unreadable` `{reason}`. 첫 시트의 앞 10만 줄 · 40열만 읽는다. 문서 · 단계 칸은 500자, 글 · 요약 · 사유 칸은 5,000자에서 자른다 — To-be 문서 · 단계 칸이 잘린 줄은 To-be 못 찾음으로 센다. 줄 맞추기는 스레드에서 돈다.
- **머리 찾기**(`seed_sheet.detect_sheet_layout`): 앞 10줄에서 열 이름표(01-evidence §3의 이름)가 가장 많이 든 줄(4개 이상)이 머리 줄. 같은 이름이 양쪽에 나오면 띠 줄(`As-is` · `To-be` · `Assessment of current SOPs (As-is)` · `Restructuring Plan for SOP and WI (To-be)`)을 먼저 믿고, 없으면 To-be 문서 열의 왼쪽이 As-is다. 자료는 머리 다음 줄부터 — As-is 문서와 글이 모두 빈 줄, 문서 칸 글이 문서 번호 꼴이 아닌 줄(합계 줄)은 건너뛰고, 문서 칸이 빈 줄은 앞 줄의 문서를 잇는다(병합 칸).
- **가져오기**(`layout`은 미리보기의 것을 사람이 고친 것, 꼭 있어야 하는 역할이 없으면 422 `seed_layout_incomplete` `{roles}`, JSON이 틀리면 422 `seed_layout_invalid`): 줄마다 As-is 문서(문서 번호, 대문자 · 빈 글자 뗌) → 줄(단계 번호의 묶음 줄을 먼저 · 없으면 문서 전체에서 같은 글, 없으면 글자 3-gram 코사인 ≥ 0.5, 글 칸이 비면 그 묶음째) → To-be 마디(단계 `ch<n>/<n.m>`, Chapter `ch<n>`, 줄 글자는 그 Chapter 안 같은 라벨 마디의 섹션 — 섹션이 없으면 Chapter, SOP 조항은 그 경로 · 없으면 앞 마디로 올림, WI 문서는 같은 숫자를 단계 경로로도 봄, 부록 `part:app<n>`). 올려 맞춘 줄은 `relaxed`. `1)` · `2)`로 나뉜 칸은 조각마다(1:다). `Deleted` · `Delete` · `-`는 삭제, `N/A` · `NA` · 빈 칸은 범위 밖.
- **쓰기**: 번호 묶음마다 정답표에 나온 줄들의 대상이 하나면 묶음 행 하나, 아니면 줄 행(글 칸이 빈 묶음째 줄이 있으면 묶음 행 + 다른 줄만 줄 행) — 나오지 않은 줄은 메우지 않는다(U12). 행은 `origin = "seed"`, 줄 글자는 `seed_line_label`(0~40자, `Mappings.rows[]`에 실린다), Change summary는 `change_summary`(글이 있으면 `unchanged_override = "changed"`), 가장 많이 나온 Justification은 묶음 사유가 빈 때만 묶음 사유(참고용 — Excel `Info`)로 두고, 행의 `justification_extra`에는 그 행 정답표 줄의 Justification을 그대로 둔다(묶음 사유와 같아도 — 사용자 결정 2026-12-06, Excel Justification은 행의 사유만 싣는다. 1,000자에서 자른다). 씨앗의 사유는 전사 사유 목록에 올리지 않는다. 다시 가져오면 씨앗 행만 지우고 쓴다 — 사람이 씨앗 행의 글 칸을 고치면(5절 `edit`) 그 행은 `origin = "human"`이 된다. 사람이 고친 번호 묶음(그 묶음 · 그 안 줄 · 그 문서에 사람 행(`origin`이 seed가 아닌 행)이 있거나, 사람이 `clear`로 지운 대상 — 5절)은 씨앗 행도 그대로 둔다 — 지운 대상은 다시 가져와도 빈 채다. 예시(N12)는 같은 트랜잭션에서 새로 고친다(씨앗 묶음의 예시는 `source = "seed"`).
- **추천 점검**: 글자 겹침 칸은 `recommend.evaluate_bundle`을 요청 안에서 바로 센다(정답 = 묶음 머리의 확정 마디를 섹션으로 올린 것, 사람의 문서 거름 없음). AI 칸은 AI가 켜져 있을 때 `rank_eval` 작업으로 뒤에서 돈다 — 정답이 있는 번호 묶음 가운데 200개(고정 seed 무작위) 표본을 10개씩, 미리 돌리기 순위, 섹션 순위와 같은 프롬프트에 그 묶음의 예시를 묶음째 뺀다. 덩이마다 숫자를 더하고, 같은 점검의 다른 덩이가 모두 done일 때 그 덩이가 `finished_at`을 채운다(돌고 있으면 `running`, failed · stale · cancelled 덩이가 있어 끝나지 못했고 도는 덩이도 없으면 `incomplete`). `eval_runs`에는 숫자만 — 글 · 마디 id는 없다. `origins`는 그 묶음 매핑의 `origin`별 수(채택률).

## 8. 그대로인 API

인증 · 내 정보 · 디렉터리 · 권한 · 관리 API(`/api/auth/*` · `/api/me` · `/api/directory/*` · `/api/access/*` · `/api/admin/*` · `/api/health`)는 v1과 같다. 응답 타입은 `frontend/src/lib/api.ts`, 구조는 `docs/architecture/backend.md` 2~4절.

## 9. 없어진 API

v1의 단위 · 판단 · 결과물 · 검토 · To-Be 목록 · 참조 지도 · EQUIS · AI 작업 · AI 지침 · 표준 골격 API(v1 꼴의 문서 하위 경로 `/api/bundles/{id}/documents/{doc_id}…` · `/units` · `/groups` · `/outputs` · `/review` · `/tobe/*` · `/ai/*`, `/api/map…`, `/api/admin/guidelines` · `/outline` · `/bundles` 등)는 모두 404다. `GET /api/bundles/{id}/tobe`는 v2의 섹션 나무 읽기(4절)로, `POST /api/bundles/{id}/tobe/edits` · `/tobe/undo`는 v2 구조 고침(4.1절)으로, `GET /api/ai/jobs/recent`는 v2 AI 작업 목록(7.1절)으로 다시 생겼다 — v1의 To-Be 목록 쓰기 · AI 작업 요청 · 취소 · 다시 시도 경로는 없다.
