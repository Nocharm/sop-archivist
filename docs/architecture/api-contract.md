# API 계약 (v2)

프런트와 백엔드가 맞춘 v2 API 계약이다. **API를 더하거나 바꾸는 모듈이 같은 커밋에서 그 절을 더한다**(착수 결정 K8). 지금은 묶음 · 문서(공식 템플릿 · 두 쪽 문단 · 문단 조작) · 아이콘 · 문단 Excel · 매핑(공장 · 기기 값) · 결과 Excel · 문단 추천(AI 보조 순위 포함) · AI 작업 목록과 다시 하기(7.1) · 뜻으로 찾기(7.2) · 사용 현황(7.3) · DB 백업(7.4) · 공지(7.5) · 업데이트 기록(7.6) · AI 모델(7.7) 절이 있다 — 3 · 4절(As-is 줄 · To-be 섹션 나무)은 한 문단 모델로 없어졌다. 옛 v1 AI 계약은 태그 `v1-final`의 이 파일에 있다.

공통:

- 경로 앞은 모두 `/api`다(nginx와 Next rewrites가 backend로 넘긴다). 본문은 JSON, 시각은 KST(`+09:00`) ISO 문자열.
- 인증: Keycloak Bearer 토큰, 로컬 dev 모드는 `X-Dev-User: <login_id>` 헤더.
- 모든 `/api/*` 응답에 `X-Request-Id`(8자 hex) 머리가 붙는다 — 서버 로그 · 요청 기록과 같은 값이라 오류를 알릴 때 이 번호로 찾는다. 처리되지 않은 서버 오류는 `500 {"detail": "internal error"}`이다.
- 업무 규칙 거절은 `detail = {"code": "<code>", ...문맥}` 한 가지 모양이다(backend `app/sop/errors.raise_rule`). 화면은 `rule.<code>` 문구(en · ko)로 보인다. 입력 형식 오류는 FastAPI 기본 422(`detail = [{type, loc, msg}]`)다.
- **쓰기는 읽은 `revision`을 싣는다.** 묶음 아래의 쓰기는 모두 `bundles.revision`을 하나 올리고, 요청이 든 값이 지금과 다르면 409 `revision_conflict`다 — 화면은 묶음을 다시 읽고 알린다. 겹치는 대상만 가리는 더 정교한 장치는 두지 않는다(착수 결정 K1).

```json
{"detail": {"code": "revision_conflict", "conflicts": [{"entity": "bundle", "id": 12, "current_revision": 7}]}}
```

## 1. 묶음 — `/api/bundles`

묶음 경로(`/api/bundles/{id}…`)는 **구성원이거나 `bundle.admin` · `bundle.view`일 때만** 열린다 — `bundle.view`(읽기만)는 묶음 아래 모든 `GET`과 뜻으로 찾기(`POST …/meaning-search`)에만, `bundle.admin`은 개요 · 구성원 · 문서 목록 · 지우기에만 열린다(사용자 결정 2026-12-14). 아니면 있는 묶음도 없는 묶음과 같은 404 `bundle_not_found`다(있는지도 알리지 않는다). 판정 차례는 계정 활성(403 `inactive_account`) → 구성원(404) → 역할(403 `role_required`, `roles`에 필요한 역할).

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles` | 로그인(활성 계정) | — | `BundleListItem[]` — 내가 구성원인 묶음, `bundle.admin` · `bundle.view`면 전부. 최근에 고친 것부터 |
| `POST /bundles` | `bundle.create` | `{title, output_lang, default_justification?}` | 201 `Bundle` — 만든 사람이 `owner` |
| `GET /bundles/{id}` | 구성원 · `bundle.admin` · `bundle.view` | — | `Bundle` |
| `PATCH /bundles/{id}` | owner | `{revision, title?, default_justification?}` (둘 중 하나는 있어야 한다) | `Bundle` (값이 모두 같으면 revision · 기록 그대로) |
| `DELETE /bundles/{id}?revision=N` | owner · `bundle.admin` | — | 204 — 묶음과 그 아래 전부(CASCADE: 문서 · 매핑 · AI 작업 · 제안 · 예시 · 기록). 휴지통 없음. `revision`이 낡았으면 409 |
| `GET /bundles/{id}/members` | 구성원 · `bundle.admin` · `bundle.view` | — | `Member[]` |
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
  my_role: "owner" | "editor" | null;   // 구성원이 아닌 채 보는 묶음(bundle.admin · bundle.view)이면 null
  n_asis_docs: number;       // 올린 As-is 문서 수
  n_tobe_docs: number;       // 올린 To-be 문서 수
  progress: { paragraphs: number; assigned: number };   // 진행 수에 드는 As-is 문단 수와 그 가운데 To-be가 정해진 수
  updated_at: string;
  member_names: { login_id: string; name: string; korean_name: string }[];   // owner 먼저, 그 안에서는 login_id 순 — Bundle 카드의 멤버 줄(이름이 비면 login_id). 상세 응답에서는 `members`와 같은 구성원을 줄인 꼴로 따로 담는다(둘은 같은 순서)
  can_delete: boolean;       // 초기화 · 삭제 라우트와 같은 판정(owner · bundle.admin) — 목록의 ⋯와 상단 막대 메뉴가 두 항목을 연다
}

interface Bundle extends BundleListItem {
  default_justification: string;
  members: Member[];         // owner 먼저, 그 안에서는 login_id 순
  revision: number;
  can_manage_members: boolean; // owner이거나 bundle.admin(구성원 넣고 빼기)
  can_read: boolean;           // 내용(원본 · 문단 · 매핑 · 결과)을 읽는가 — 구성원이거나 bundle.view. 거짓이면 화면은 Assign · Export 대신 까닭을 보인다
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

- `n_asis_docs` · `n_tobe_docs`는 읽힌(`ready`) 문서 수다(받지 않았거나 실패한 행은 세지 않는다). `progress.paragraphs`는 보이는 내용 줄이 있는 As-is 문단 수(숨은 문단 제외), `assigned`는 그 가운데 배정이 끝난(상태 `assigned`, 5절) 수다 — 갈라지거나 일부만 보낸 문단은 세지 않는다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 403 | `inactive_account` | 직원 목록에 없거나 퇴직한 계정 | — |
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin` · `bundle.view`를 받지 않는 길에서는 그 권한이 있어도 같다) | — |
| 403 | `role_required` | 구성원이지만 역할이 모자람 | `roles` |
| 409 | `revision_conflict` | 요청의 `revision`이 지금과 다름 | `conflicts[{entity: "bundle", id, current_revision}]` |
| 409 | `last_owner` | 묶음을 열 수 있는 마지막 owner를 빼거나 editor로 내리려 함(퇴직했거나 직원 목록에 없는 owner는 세지 않는다) | — |
| 422 | `unknown_member` | 더하려는 사람이 직원 목록에 없거나 퇴직함 | `login_ids` |
| 422 | `too_many_members` | 구성원이 상한(200명)에 닿음 | `limit` |
| 404 | `member_not_found` | 빼려는 사람이 구성원이 아님 | — |

- `POST /bundles`에 권한이 없으면 403이고 `detail`은 문자열 `missing permission: bundle.create`다(권한 의존성의 공통 꼴).
- 쓰기 기록: 묶음 아래의 쓰기마다 `bundle_events` 한 줄이 남는다(`kind` — `bundle.create` · `bundle.update` · `member.add` · `member.role` · `member.remove` · `document.upload` · `document.update` · `document.delete` · `document.reread` · `document.replace` · `document.revert` · `document.side_answer` · `mappings.save` · `mappings.undo` · `bundle.reset` · `bundle.reset_undo`, `payload`에는 ID와 대상만). 기록을 읽는 API는 없다 — 매핑 되돌리기(5절)가 `mappings.save` 줄을 재료로 쓴다.

## 2. 문서 — `/api/bundles/{id}/documents` · `/api/documents/{id}`

묶음 아래의 문서는 그 묶음의 구성원만 연다(묶음 절과 같은 판정). 문서 경로(`/documents/{id}…`)에서 구성원이 아니면 있는 문서도 404 `document_not_found`다. 쓰기(업로드 · 고치기 · 지우기)는 owner · editor이고 묶음 쓰기라 `bundles.revision`을 하나 올리며 `bundle_events`에 한 줄을 남긴다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/documents` | 구성원 · `bundle.admin` · `bundle.view` | — | `{documents: Document[], bundle_revision, max_file_bytes}` — As-is 먼저, 그 안에서 올린 차례. `max_file_bytes`는 업로드 상한(Settings `SOP_MAX_FILE_MB`) — 화면은 넘는 파일을 읽지도 보내지도 않고 그 줄에서 거절한다 |
| `POST /bundles/{id}/documents` | owner · editor | multipart `file`(파일 하나) · `side`(`"asis"` \| `"tobe"`) | 201 `{document: Document, bundle_revision}` |
| `PATCH /documents/{id}` | owner · editor | `{revision, doc_no?, version?, title?, kind?, axis_plants?: id[], axis_instruments?: id[]}` (하나는 있어야 한다, 모르는 칸은 422). 공장 · 기기(N07)는 값 목록의 id이고 빈 목록은 "공통"(거르지 않음) — 없는 값 · 종류가 다른 값 · 꺼진 새 값은 422 `axis_value_unknown`, 저장하면 `axis.source`가 `human`이 되고 날값이 비워진다 | `{document, bundle_revision}` |
| `POST /documents/{id}/side-answer` | owner · editor | `{revision, answer: "keep" \| "move"}` | `{document, bundle_revision}` — 옛 꼴 물음의 답(N5-R6, 아래). 읽은 To-be가 아니면 409 `document_not_tobe` |
| `POST /documents/{id}/reread` | owner · editor | `{revision}` | `{mappings_kept, mappings_removed, edits_removed, bundle_revision, document}` — 저장된 추출로 다시 파싱한다(두 쪽, 아래 "다시 읽기"). 읽은 문서가 아니면 409 `document_not_ready`, 추출기 11 전 추출이면 409 `reread_old_extraction`(다시 올리기) |
| `POST /documents/{id}/replace-preview` | owner · editor | multipart `file` | 고친 파일로 바꾸면 남고 돌아오고 빠지는 것 — `{file_name, version, mappings_kept, …}`(문단 이름은 앞의 몇 개만, 수는 전부). 쓰지 않는다(아래 "고친 파일로 바꾸기") |
| `POST /documents/{id}/replace` | owner · editor | multipart `file` · `revision` | 바꾼 문서 줄 · 남긴 수 · 다시 확인할 수 · `bundle_revision` |
| `GET /documents/{id}/revert-impact` | owner · editor | — | 되돌리면 사라지는 매핑 · 조작 수와 돌아오는 매핑 수. 이전 파일이 없으면 409 `no_previous_file` |
| `POST /documents/{id}/revert` | owner · editor | `{revision}` | 바꾸기 직전의 파일 · 구조 · 매핑으로 — 이전 상태는 쓰고 나면 없어진다 |
| `POST /bundles/{id}/documents/same-number` | owner · editor | `{side, file_names}` | 올리려는 파일 이름마다 그 쪽에 이미 있는 같은 번호의 문서. 읽기만 한다(파일 이름이 주소에 남지 않게 POST) |
| `GET /documents/{id}/impact` | owner · editor | — | `{mappings: n, edits: n}` — 지우기 · 쪽 바꾸기로 함께 지워지는 매핑 수와 구조 조작 기록 수 |
| `GET /documents/{id}/reread-impact` | owner · editor | — | `{mappings_kept: n, mappings_removed: n, edits: n}` — 다시 읽으면 남는 매핑 · 지워지는 매핑 · 풀리는 손질 수(지금 조작 기록 + 기록만 지워지고 남은 손질, 아래 "다시 읽기"). 쓰지 않고 한 번 파싱해 센다(긴 문서는 몇 초). 거절은 `reread`와 같다(409 `document_not_ready` · `reread_old_extraction`) |
| `DELETE /documents/{id}?revision=N` | owner · editor | — | `{bundle_revision}` — 문서와 원본 · 추출 · 블록 · 표 · 그림 행 · 줄 · 문단 · 표 읽기 · 조작 기록, 그 문서를 가리키는 매핑까지(CASCADE). To-be 문서면 함께 지운 매핑의 As-is 대상이 기록에 남아 그 묶음에 Target removed(5절)가 보인다 |
| `GET /documents/{id}/images/{md5}` | 구성원 | `If-None-Match` 선택 | 그림 바이트 그대로(`ETag: "<md5>"`, `Cache-Control: private, max-age=86400`, 304). 래스터(png · jpeg · gif · bmp · tiff · webp)는 그 형식, 그 밖(EMF · WMF · SVG …)은 `application/octet-stream` — 화면이 EMF · WMF를 바꿔 그린다 |
| `GET /documents/{id}/file` | 구성원 · `bundle.view` | — | 올린 원본 파일 바이트 그대로(docx, `Content-Disposition: attachment` — 올린 파일 이름, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`). 원본 보기(Assign의 **Original** · Documents 행의 **Original**)가 화면에서 종이 모양으로 그린다 — 칠할 자리는 따로 묻지 않고 As-is 줄 응답의 `xml_path`를 쓴다(3절). 원문이라 `bundle.admin`만으로는 열지 않고(404 `document_not_found`), 받지 않았거나 읽지 못한 문서는 바이트가 없어 404 `file_not_found` |
| `GET /documents/{id}/drawings` | 구성원 · `bundle.view` | — | `[{key, xml_path, index, w, h}]` — 문서 마지막 추출의 도형 흐름도 그림(캔버스 · 묶음) 목록, `key`는 그 그림 블록의 `seq`(문서 안에서 하나), `index`는 같은 `xml_path` 문단 안 차례(0부터), `w` · `h`는 EMU. 도형 그림이 없으면 `[]`. `bundle.admin`만으로는 열지 않는다(404 `document_not_found`) |
| `GET /documents/{id}/drawings/{key}.png` | 구성원 | — | 그 도형 흐름도를 서버가 간이 흑백 PNG로 그려 보낸다(`image/png`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, 저장 · 캐시 없음). 목록에 없거나 그릴 수 없으면 404 `drawing_not_found`. Preview의 **Simplified** 그림이 쓴다 |

`Document.axis`(N07, 읽은 문서만 — rejected · failed는 `null`): `{plants: [{id, name}], instruments: [{id, name}], source: "template"|"title"|"both"|"human"|null, raw: string|null, needs_review: boolean, plant_undecided: boolean}`. 업로드가 끝나면 To-be는 표(WI 문서 정보 표의 `Building` 칸 오른쪽 값 · SOP 범위 표의 `Building` 열 · `Manufacturer` · `Model Name` 열)와 제목 · 파일 이름에서, As-is는 제목에서만 값 목록(`axis_values`)의 이름 · 별칭을 낱말 경계로 맞춰 채운다(`axis.compute_tobe_axis` · `compute_asis_axis`). `raw`는 표에 값이 있는데 목록에 없는 To-be의 날값(100자 상한, 로그에 남기지 않는다), `needs_review`는 As-is의 제목 짐작이 아직 사람이 저장하기 전인 것, `plant_undecided`는 공장을 정하지 않은 As-is(`is_plant_undecided` — Excel 남은 일과 같은 판정). 사람이 저장한 문서(`human`)는 목록이 바뀌어도 다시 읽지 않는다.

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
  counts: DocumentCounts | null;   // 읽은 문서의 {lines, paragraphs}(두 쪽 같다), 읽지 못한 문서는 null. 이름 없는 아이콘 수는 묶음 단위로 `GET /bundles/{id}/mappings`의 `unnamed_icons`
}


interface TemplateScore {
  score: number | null;      // 구조 항목 통과 수 / 항목 수 × 100(반올림) — WI 6항목 · SOP 5항목, other는 null
  checks: Record<string, boolean>;   // WI: summary_table · doc_info_table · toc_table · chapter_tables · two_sets · relationships_table
                                     // SOP: summary_table · required_sections · scope_table · definition_tables · two_sets
  style_share: number | null;        // 비지 않은 문단 가운데 활성 SOP · WI 템플릿 스타일 문단의 비율(0~1) — 활성 템플릿이 없으면 null
  odd_icons: number | null;          // 활성 템플릿의 작은 그림에도 아이콘 사전(N06)에도 없는 아이콘 종류 수 — 활성 템플릿이 없으면 null
  old_format: boolean;               // 옛 꼴 점수(score < 50, template_rules.is_old_format) — 화면의 Old format? 칩
}

interface DocumentCounts {
  lines: number;             // 그 문서의 줄 수(숨긴 줄 포함 — doc_lines 행 수)
  paragraphs: number;        // 문단 수(doc_paragraphs 행 수)
}

type DocumentWarning =
  | { kind: "tracked_changes_accepted"; detail: { insertions: number; deletions: number; moves: number; format_changes: number; total: number } }
  | { kind: "no_output_language_lines"; detail: { output_lang: "ko" | "en"; shown_lang: "ko" | "en" } };
```

- `no_output_language_lines`: 문서에 묶음 출력 언어의 줄이 하나도 없다(`ingest.find_output_language_warning`) — 두 쪽 모두 파서 줄 가운데 본문 흐름 안 줄(목차 · 1장 앞 · 개정 이력 · 머리말 · 꼬리말 · 각주 밖)의 언어로 본다. 그 문서의 다른 언어 줄은 보임으로 시작한다(파서의 숨김 처음 값). 옛 To-be 나무 경고(`duplicate_path` · `no_sections` · `suspicious_section_number`)는 나무와 함께 없어졌다 — 0016이 문서를 비웠고 화면 칩 · 결과 Excel의 경고 말 · 남은 일 `sectionNumbers`도 걷었다.
- **템플릿 점수(N05)**: 업로드 때 추출 자식이 템플릿 사실(사용자 정의 스타일 · 문단 · 바깥 표 칸 · 작은 그림)을 읽어 문서에 저장하고(추출기 12) 점수를 매긴다(`template_rules.score_template` — 항목 판정 `check_template` 한 곳). 템플릿이 없어도 점수는 나온다(참고 값만 `null`). 활성 템플릿이나 아이콘 사전(§3.1)이 바뀌면 `GET /bundles/{id}/documents`가 업로드 때 점수와 함께 저장한 재료(비지 않은 문단의 스타일별 수 · 작은 그림 MD5 — 사실 전체는 읽지 않는다)로 참고 값(`style_share` · `odd_icons`)만 다시 매겨 저장한다(N5-R8, revision은 그대로) — 문서 행을 잠그고 지금 값을 다시 읽어 아직 옛 템플릿 기준일 때만 참고 값 칸만 바꾸므로, 그 사이 종류를 고쳐 다시 매긴 점수 · 항목 결과를 덮지 않는다. 템플릿 사실을 읽다 실패하면 문서는 그대로 `ready`이고 점수가 없다(`template: null`). 점수는 참고이고 아무것도 막지 않는다.
- **옛 꼴 물음(N5-R6)**: `ask_side`가 참인 문서를 화면이 올린 직후 한 번 묻는다. `keep`은 `side_asked`만 켠다(이미 답한 문서에 다시 보내면 바뀐 것이 없어 revision · 기록 없음). `move`는 그 문서를 가리키는 매핑을 지우고 `side`만 `asis`로 바꾼다 — 두 쪽이 같은 파서 · 같은 표라 다시 파싱하지 않고 줄 · 문단은 그대로, 조작 기록은 지운다 — To-be 때의 조작을 되돌리면 To-be 대상 매핑이 As-is 문단을 가리키게 되살아나서다(한 문단 모델 §7, 화면은 지울 매핑 · 기록 수를 `impact`로 먼저 묻는다). 공장 · 기기는 As-is 규칙으로 다시 짐작하고(사람이 저장한 값은 그대로) 짐작한 종류는 파일 이름에서 다시 읽는다. 같은 파일이 이미 As-is에 있으면 409 `duplicate_document`. 기록은 `document.side_answer`(`{document_id, answer}`, `move`면 `mappings` · `edits` · `schema`와 지운 매핑이 있을 때 문서 지우기와 같은 꼴의 `removed_sources` · `document_name` — Target removed(5절)가 보인다).
- `impact.mappings`는 그 문서를 가리키는 매핑 수다 — As-is 문서면 그 문서 · 그 문서의 문단 · 줄에서 나간 매핑, To-be 문서면 그 문서의 문단으로 간 매핑. 문서를 지우거나 쪽을 바꾸면 이 매핑도 함께 지워진다(되돌리기 없음). `impact.edits`는 그 문서의 구조 조작 기록 수다. 다시 읽기는 남는 매핑이 있어 `reread-impact`가 따로 센다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `document_not_found` | 없는 문서이거나 그 묶음의 구성원이 아님 | — |
| 409 | `duplicate_document` | 같은 묶음 같은 쪽에 같은 파일이 있음 | `document_id` |
| 422 | `file_name_too_long` | 파일 이름이 255자를 넘음 | `max_chars` |
| 422 | `invalid_file_name` | 파일 이름에 NUL · 짝 없는 서로게이트 | — |
| 404 | `image_not_found` | 그 문서에 없는 그림(MD5) | — |
| 409 | `revision_conflict` | `PATCH` · `DELETE` · `side-answer` · `reread`의 `revision`이 지금과 다름 | 묶음 절과 같다 |
| 409 | `document_not_tobe` | 읽은 To-be가 아닌 문서에 옛 꼴 물음의 답을 보냄 | — |
| 409 | `document_not_ready` | 읽지 못한 문서(rejected · failed)를 다시 읽으려 함 | — |
| 409 | `reread_old_extraction` | 추출기 11 전 추출 — 다시 올려야 한다 | — |
| 409 | `replace_same_file` | 바꿀 파일이 지금 파일과 같다 | — |
| 422 | `replace_unreadable` | 바꿀 파일을 읽지 못했다 — 문서는 그대로다 | `reason` |
| 409 | `replace_old_extraction` | 지금 문서가 옛 추출이라 견줄 수 없다 — 새 문서로 올려야 한다 | `min_version` |
| 409 | `duplicate_document` | 같은 쪽의 다른 문서와 같은 파일이다(바꾸기 · 되돌리기) | — |
| 409 | `no_previous_file` | 되돌릴 이전 파일이 없다 | — |

**다시 읽기(두 쪽, 한 문단 모델 §7)** — 원본을 다시 올리지 않고 저장된 추출로 업로드와 같은 파서(`paragraphs.parse_document`)를 다시 돌린다. 줄 · 문단 · 표 읽기를 새로 짓고 구조 조작 기록을 지운다. **똑같이 나온 줄(원문 자리와 글이 같음) · 문단(든 줄이 차례까지 모두 같음)은 옛 id와 매핑을 지키고, 나머지의 매핑만 지운다**(사용자 결정 2026-12-23) — 비슷한 문단으로 짐작해 옮기지 않는다. 줄로 보낸 매핑은 그 줄이 그대로면, 문서째 보낸 As-is 매핑은 예외로 보낸 것을 잃지 않으면 남는다. 매핑 하나를 잃으면 그 자리를 조용히 채울 이 문서의 매핑(같은 출발의 다른 대상 · 물려주는 문단 · 문서째 행)도 함께 지워 할 일로 돌아오게 한다(`carry_rules.split_rows`). 새 규칙이 숨긴 줄 · 보이는 줄이 없어진 문단과 손으로 만든 표 · 그림 오브젝트의 매핑은 지운다. 숨김(Hide)은 견주지 않는다 — 풀리지만 매핑은 남는다. 화면은 `reread-impact`의 수로 먼저 묻는다. `edits`(= `edits_removed`)는 조작 기록 수에, 기록을 지우고 손질은 남긴 마지막 쓰기(파일 바꾸기 · 되돌리기 · Bundle 초기화와 그 되돌리기 · Move to As-is)가 제 기록의 `edits_left`(`{문서 id: 수}`, 없으면 0)에 적은 수를 더한 것이다 — 다시 읽을 때 견주어 세지 않아 바뀐 읽기 규칙을 손질로 세지 않는다. 묶음 쓰기(revision 대조 → +1 → `bundle_events` `document.reread` `{document_id, side, mappings(지운 수), mappings_kept, edits}`), To-be 문서면 지운 매핑의 As-is 대상이 문서 지우기와 같은 꼴(`removed_sources` · `document_name`)로 실려 Target removed(5절)가 보인다. 출력 언어 경고는 새 줄로 다시 본다. 다시 읽은 뒤 되돌릴 조작은 없다. 매핑 되돌리기는 이어진다 — 다시 읽기로 되돌릴 수 없게 된 저장(지워진 매핑을 건드렸거나 없어진 문단 · 줄을 되살려야 하는 것, 그 문서의 표 · 그림 보내기)만 차례에서 빠지고 그 앞의 저장으로 간다.

**고친 파일로 바꾸기(두 쪽, 사용자 결정 2026-12-29)** — 문서는 그대로 두고 파일만 바꾼다. 옛 추출을 다시 파싱한 것과 새 파일을 파싱한 것의 글을 맞춰(`replace_rules.plan_replacement` 하나, 미리 보기와 쓰기가 같다) **글이 같은 문단 · 줄은 id · 매핑 · 글 · 손질을 지키고**, 바뀐 문단의 매핑은 지워 할 일로 돌려보내며 재료를 `mapping_rechecks`에 남긴다. 번호만 바뀐 것은 같은 글이다. 같은 글이 여럿이면 앞뒤로만 가리고, 모르면 잇지 않는다. 비슷한 글끼리의 연결은 "이전에 보낸 곳"을 보이는 제안일 뿐 매핑을 옮기지 않는다. 문서 번호 · 제목 · 종류 · 공장 · 기기는 그대로, 파일 이름과 판은 새 파일의 것. 바꾸기 앞의 파일 · 구조 · 매핑 한 벌은 `document_previous`(문서마다 하나)에 남아 `revert`가 되살린다. 문서 줄의 `previous`(`{file_name, replaced_at, replaced_by}`)와 `recheck`(남은 수)가 그 상태다. 기록은 `document.replace` · `document.revert`(원문 글 없음). 바꾸기 앞의 조작은 되돌릴 수 없고, 매핑 되돌리기는 다시 읽기와 같은 규칙으로 이어진다.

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

### 2.2 문단 (두 쪽) — `GET /api/bundles/{id}/paragraphs?side=asis|tobe` · `GET /api/bundles/{id}/lines/{line_id}/sentence-cuts`

한 문단 모델(설계 2026-12-10, 0016): As-is · To-be가 같은 파서 · 같은 표(`doc_lines` · `doc_paragraphs`)라 읽기도 한 꼴이다. 문단은 문서 안에서 이어진 줄 구간이고 비지 않는다. 대표 줄(보이는 첫 줄, 모두 숨었으면 글 있는 첫 줄) · 제목(대표 줄 글에서 번호를 뺀 것) · 문단 숨김(줄이 모두 숨음) · 번호 튐은 저장하지 않고 읽을 때 센다(`paragraph_store.build_document_view`). 구성원(owner · editor)만 — 읽기(`GET`)는 `bundle.view`도, `bundle.admin`만으로는 404. 아래 3 · 4절의 옛 `/asis` · `/tobe` 읽기는 0016 뒤로 빈 목록이고 스텝 3.5 · 5에서 걷힌다.

| 경로 | 요청 | 응답 |
|---|---|---|
| `GET /bundles/{id}/paragraphs` | `?side=asis` \| `tobe`(꼭, 그 밖은 422) | `{revision, documents: SideDocument[]}` — 그 쪽의 읽은 문서, 올린 차례. 줄은 전부(숨은 줄 포함) 싣는다 — 찾기는 화면이 한다 |
| `GET /bundles/{id}/lines/{line_id}/sentence-cuts` | — | `{cuts: number[]}` — 문장마다 나누기의 자리(줄 글 안 둘째 문장부터의 시작 자리, 두 쪽 같다). 나눌 수 없는 줄(그림 · 표 자리 · 목차 · 이력 · 1장 앞 · 행 줄)은 `[]`. 이 묶음의 읽은 문서 줄이 아니면 404 `line_not_found`(옛 `/asis/lines/{id}/sentence-cuts`를 옮김) |

```ts
interface SideDocument {
  id: number;
  side: "asis" | "tobe";
  doc_no: string;
  title: string;
  paragraphs: Paragraph[];   // 문서 차례
  lines: Line[];             // 문서 차례 — paragraph_id로 문단에 든다
  tables: Table[];           // 문서의 표(최근 읽기) — 줄의 table_index가 가리킨다. 화면의 Read table as… · 표 짚기(Preview가 원본의 그 표로)가 읽는다
}

interface Table {
  index: number;             // 줄의 table_index
  parent_index: number | null;   // 표 안 표면 바깥 표
  n_rows: number;
  n_cols: number;
  read_as: "paragraphs" | "rows" | "heading";   // 지금 읽기(사람이 고쳤으면 그 값)
  read_as_auto: "paragraphs" | "rows" | "heading";   // 파서가 고른 읽기
  is_frame: boolean;         // WI 틀 표 — 읽기 항목 · 짚기를 두지 않는다
  xml_path: string;          // 원본 보기의 그 표 자리
  head_line_id: number | null;   // 표의 손잡이 줄 — 문서 차례로 그 표의 첫 보이는 줄(숨은 표 자리 줄은 건너뜀), 없으면 null. 화면의 Read table as… · 표 짚기가 이 줄에 선다
  box_index: number | null;  // 이 표의 줄이 그려질 상자 표(자기 · 바깥 표의 index). 뼈대 표(문단을 넘거나 여는 줄을 품은 표 · WI 틀)면 null — 보통 줄로 그린다. 저장하지 않고 읽을 때 셈한다(paragraph_edit.build_object_context)
  grid: boolean;             // 칸 격자로 그릴 수 있나(paragraph_store.is_grid_table — 자기가 상자 표 · 안쪽 표 없음 · 띠 표 아님 · 병합 칸 없음). 아니면 Tree 표 상자 안에 줄 목록
}

interface Paragraph {
  id: number;
  order_index: number;
  level: number;             // 1부터
  label: string;             // "6.1.2" · "Chapter 3" · "2.1" · "B" · "Appendix 1" · "Document Information" · 번호 없는 첫 문단은 ""
  label_kind: "clause" | "chapter" | "step" | "letter" | "front_number" | "appendix" | "title" | "none";
  title: string;             // 대표 줄 글에서 번호를 뺀 것
  head_line_id: number | null;
  hidden: boolean;           // 줄이 모두 숨었다 — 진행 수 · Excel · 추천 · Batch에서 빠진다
  order_break: boolean;      // 번호 튐 ⚠(툴팁만)
  order_break_from: string;  // 번호 튐이면 바로 앞에 나온 번호(툴팁 "2.2 → 1.4"), 아니면 ""
  kept_by_below: { labels: string[]; more: boolean } | null;  // 아래 문단 때문에 남은 다른 언어 제목(영어 묶음의 한국어 제목만 — paragraphs.find_kept_titles): 출력 언어 줄이 보이는 아래 문단 번호 앞 셋 · 더 있음(영어 글이 같은 문단 안 — 제목 아래 번호 없는 줄 — 이면 labels 빈 값). 툴팁만, 아니면 null
  counts: { lines: number; hidden_lines: number };   // 보이는 줄(대표 줄 포함) · 숨은 줄 수
  can_attach_up: boolean;    // 문단 행 메뉴(문단의 줄 전부로 보내는 조작 — 문단 통째로 위 · 아래)를 켤지 — 서버 판정(paragraph_edit, 줄의 can_*와 같은 함수를 그 범위로)
  can_send_down: boolean;
  can_start: boolean;
  name: string;              // 표 · 그림 오브젝트(label_kind table · figure)의 이름 "Table 1" — 그 밖의 문단은 ""
  can_release: boolean;      // Back into the paragraph — 오브젝트 문단만
  can_rename: boolean;       // Rename… — 오브젝트 문단만
  can_name: boolean;         // 번호 자리에서 이름 넣기(줄 단위 매핑 설계 L-name) — 오브젝트 · 번호 없는 문단(label_kind none)
}

interface Line {
  id: number;
  paragraph_id: number;
  order_index: number;
  part: "body" | "header" | "footer" | "footnote" | "endnote" | "textbox";
  kind: "heading" | "sentence" | "cell" | "figure" | "caption" | "table";
  lang: "ko" | "en" | "neutral";
  text: string;
  number: string | null;
  number_hidden_len: number; // 글 앞에서 번호가 차지한 글자 수
  hidden: boolean;           // 숨김 하나(까닭 없음) — 처음 값은 파서(다른 언어 · 목차 · 이력 · 1장 앞 · 머리말 · 꼬리말 · 각주)
  is_head: boolean;          // 문단의 대표 줄 — 문단 행에 그리고 펼친 줄에서 뺀다
  is_ref: boolean;
  block_seq: number;
  xml_path: string;          // 원본 보기의 칠할 자리
  table_index: number | null;
  row_index: number | null;
  col_index: number | null;
  icon_tokens: IconToken[];  // 이름을 실은 토큰(§3.1, {at, md5, name|null}) — 이름은 서버가 읽을 때마다 고른다(묶음 > 사전, 출력 언어). 아이콘 이름 창에서 이름을 붙이면 다음 읽기에 실린다
  edited: boolean;           // 나누거나 붙인 줄
  cells: { col: number; text: string }[] | null;   // 행 줄(Rows로 읽은 표의 한 행)만 칸마다 글(열 차례, 두 언어 표는 빈 열이 있다) — 화면은 " | "를 자르지 않는다. 아니면 null
  can_start: boolean;        // 줄 메뉴(그 줄 하나로 보내는 조작)를 켤지 — 서버 판정 하나(paragraph_edit), 화면은 셈하지 않는다
  can_attach_up: boolean;
  can_send_down: boolean;
  can_split: boolean;        // Split here… — 글 줄이고 목차 · 이력 · 행 줄이 아니며 보이는 글이 있다(read_line_edit_refusal)
  can_join: boolean;         // Join with next — 같은 문단 · 같은 칸에 붙일 같은 언어의 다음 줄이 있다(read_join_refusal, 쓰기 거절과 같은 함수)
  // 이 줄의 New paragraph here가 오브젝트 만들기가 되나(상자 표의 표 자리 줄 · 상자 밖 그림 · 그 캡션) — null이면 can_start를 읽는다.
  // 판정은 paragraph_edit.find_object_range(쓰기와 같은 함수). 칸 셋을 줄마다 펼치지 않는다(최악 문서 응답 5MiB 예산)
  object: { kind: "table" | "figure"; can_make: boolean; refusal: string | null; can_pick: boolean } | null;   // refusal: already_object · whole_paragraph · includes_opening. can_pick: 내용 줄이 아니어도 고를 수 있다(숨지 않은 오브젝트 시작 줄, 줄 단위 매핑 설계 L-objline) — 고를 수 있는 줄 = is_content 또는 object.can_pick(줄마다 칸을 두면 최악 응답이 5MiB 예산을 넘는다)
  is_content: boolean;       // 내용 줄(paragraphs.is_content_line — 그 줄 문단이 오브젝트면 캡션 · 그림 · 표 자리 줄도). 화면의 고를 수 있는 줄 · 흐림은 이 값만
  marker: string;            // 줄 머리 표지("1)" · "(a)" · "①" · "가." — paragraphs.read_line_marker, 글 먼저 · 없으면 자동 번호). 없으면 "". 줄 대상의 Step No. 재료(줄 단위 매핑 설계 §5.6)
}
```

### 2.3 문단 조작 · 줄 손질 — `POST /api/bundles/{id}/paragraph-edits` · `POST /api/bundles/{id}/paragraph-edits/undo`

두 쪽 같은 API다(한 문단 모델 §6). 구성원(owner · editor)만, 아니면 404. 응답 뒤 화면은 `GET /paragraphs`와 매핑을 다시 읽는다.

```ts
// POST /paragraph-edits
interface EditRequest {
  op: "new_paragraph" | "attach_up" | "send_down" | "hide" | "show" | "split_line" | "join_next" | "read_table"
    | "make_object" | "release_object" | "rename";   // 오브젝트: make_object는 시작 줄 하나 + name, release_object는 오브젝트의 줄. rename은 이름 있는 문단(can_name)의 줄 — 오브젝트 · 번호 없는 문단
  document_id: number;
  line_ids: number[];        // 고른 줄(Shift 범위면 전부, 최대 20,000). 문단 행 메뉴의 붙이기 · 보내기 · 숨기기 · 보이기는 문단의 줄 전부(= 문단 통째로), 행의 줄 손질은 대표 줄 하나. read_table은 비워 둔다
  base_revision: number;
  confirm?: boolean;         // 매핑이 지워지는 조작을 확인하고 보낸다(기본 false)
  payload?: {
    at?: number;             // split_line — 뒤 조각이 시작하는 글자 자리(1 이상, 글 끝 앞)
    cuts?: number[];         // split_line — 여러 자리(오름차순, 겹침 없음, 최대 1,000). at과 cuts 중 하나만
    table_index?: number;    // read_table
    read_as?: "paragraphs" | "rows" | "heading";   // read_table
    each?: boolean;          // new_paragraph만 — 고른 줄마다 새 문단 하나씩(기본 false = 고른 첫 줄에서 하나)
    name?: string;           // make_object · rename만(그 둘엔 필수) — 앞뒤 빈칸을 떼고 80자까지. make_object · 오브젝트 rename은 1자 이상, 번호 없는 문단의 ""는 이름 지우기. 거절 422 paragraph_name_refused(numbered · object_empty · several_paragraphs)
  };
}
interface EditResult {
  applied: boolean;          // false = 매핑이 지워지는 조작이라 쓰지 않았다 → 확인 창에 mappings_removed, confirm: true로 다시
  revision: number;
  edit_id: number | null;    // 바뀐 것이 없으면 null(revision 그대로, 기록 없음)
  mappings_removed: number;  // 지워지는(지운) 행 — 사라지는 · 숨긴 줄의 두 쪽 행, 사라지는 · 보이는 줄이 0이 된 문단의 두 쪽 행
  edits: number;             // 남긴 기록 수(되돌리기 횟수) — 제목 대체는 2, 쓰지 않았으면(바뀐 것 없음 · applied false) 0, 그 밖은 1
  mappings_following: number; // 없어지는 To-be 문단의 줄로 보낸 행 가운데 줄을 따라 남는 수 — 확인 창 "{n} mappings to its lines follow them"
}
// POST /paragraph-edits/undo
interface UndoRequest { document_id: number; base_revision: number }   // 응답 EditResult(applied true)
// GET /paragraphs/object-preview?line_id= — 오브젝트 이름 창을 열 때. 못 만들면 422 object_not_allowed(reason), 남의 줄 404
interface ObjectPreview {
  kind: "table" | "figure";
  name: string;              // 미리 채운 이름 — 접두어는 그 쪽 문서 언어(한 언어 문서, 두 언어 문서는 묶음 출력 언어) 표 · 그림 · Table · Figure, 번호는 캡션 머리 번호, 없으면 접두어만
  recent: string[];          // 이 묶음(두 쪽)의 같은 종류 오브젝트 이름 최근 둘(새것부터, name과 같은 것 빼고) — 누르면 이름 칸을 채운다
  n_lines: number; n_captions: number;
  host_label: string;        // 원래 문단의 번호
  n_uninherited: number;     // 원래 문단의 매핑을 물려받던 내용 줄 가운데 잃는 수(문서째 매핑은 잃지 않는다) — 0이면 창에 줄 없음
}
// 오브젝트 거절: object_not_allowed(reason — 위 사유 + not_object_start · not_object · not_object_pick), object_paragraph(오브젝트 안 · 이웃에서 넘기는 문단 조작 · 나누기 · 붙이기)

// 표 · 그림 게이트(설계 2026-12-10 table-figure-gate) — 고른 표 전체(표 머리 고르기) · 그림 줄을 보내면 이름을 받아 오브젝트로 올리고 바로 매핑
// POST /paragraphs/object-gate — 읽기(쓰지 않는다). 쪽마다 고른 줄 그대로(빈 쪽은 null)
interface ObjectGateRequest { asis_line_ids: number[]; tobe_line_ids: number[] }
interface ObjectGates { asis: ObjectGate | null; tobe: ObjectGate | null }   // null = 게이트 아님(표 행 일부 · 캡션만 · 이미 오브젝트 안) — 지금처럼 줄로 보낸다
interface ObjectGate extends ObjectPreview {   // refused면 ObjectPreview 칸은 빈 값
  state: "object" | "refused";   // refused = 올릴 수 없는 표 · 그림(whole_paragraph · includes_opening) — 창 없이 줄로 보내고 알림 한 줄
  start_line_id: number;         // 범위 고르기를 시작할 줄(표 자리 줄 · 그림 줄)
  refusal: string | null;        // rule.object_not_allowed.<사유>
}
// POST /paragraphs/object-sends — 오브젝트 만들기(쪽마다) + 매핑 저장이 쓰기 하나. 게이트를 다시 판정해 object가 아니면 422 object_not_allowed(reason 또는 not_object_pick)
interface ObjectSendRequest {
  revision: number;
  objects: { side: Side; line_ids: number[]; name: string }[];   // 1~2개, 쪽이 겹치지 않는다, 이름은 앞뒤 빈칸을 떼고 1~80자(빈 이름 422)
  ops: MappingOp[];   // mappings/save와 같은 꼴 — 오브젝트 범위 안 출발 줄은 오브젝트 문단으로, 줄 대상은 오브젝트 문단 대상으로 바뀐다.
                      // set(· Deleted)이 As-is 오브젝트로 가면 범위 줄 자신의 행도 같은 저장에서 지운다(add는 그대로)
}
interface ObjectSendResult { revision: number; objects: { side: Side; document_id: number; paragraph_id: number | null }[]; marks_removed: number }   // marks_removed = 이 보내기가 푼 "새로 더함" 행(MappingWrite와 같은 뜻, undo는 0)
// POST /paragraphs/object-sends/undo { revision } — 부른 사람의 마지막 게이트 보내기를 한 번에(매핑 저장 → 오브젝트 만들기 거꾸로). 응답 ObjectSendResult.
// 되돌릴 것이 없으면 409 nothing_to_undo, 그 뒤에 같은 문서를 고쳤거나 매핑을 저장했으면 409 undo_conflict(reason later_edits — 그것부터 되돌린다, 남이 그 문서를 뒤에 고쳤으면 other_editor)
```

- **문단 조작 넷**: `new_paragraph`(고른 첫 줄부터 문단 끝을 바로 뒤 새 문단으로 — 새 문단은 매핑 없음) · `attach_up`(문단 첫 줄부터 고른 끝 줄까지를 앞 문단 끝으로 — 전부면 문단이 사라진다 = 위로 합침) · `send_down`(고른 첫 줄부터 문단 끝을 다음 문단 머리로 — 첫 줄부터면 문단이 사라진다 = 아래로 합침) · `hide` / `show`(고른 줄만, 여러 문단에 걸쳐도 된다 — 다 숨으면 문단이 숨는다. **숨기면 매핑을 두 쪽 다 지운다**: 숨긴 줄의 행(그 줄이 As-is 대상 · 그 줄로 보낸 행)과 보이는 줄이 0이 된 문단의 행, 문서째 행은 그대로 — `confirm` 없이는 다른 조작처럼 `applied: false`, 화면은 확인 창 없이 `confirm: true`로 보내고 "Hidden · n mappings removed · Undo" 토스트를 띄운다. `show`는 되살리지 않는다 — 되돌리기만, 사용자 결정 2026-12-10). **줄 대상**(0019): 줄로 보낸 행은 줄을 따라간다(새 문단 · 붙이기 · 보내기 — 문단이 없어져도, `mappings_following`), `split_line`은 조각마다 베끼고(확인 없음), `join_next` · `read_table`로 사라지는 줄의 행은 지운다(확인 수). 앞 셋은 한 문단 안의 줄만(422 `paragraph_edit_span`), 첫 문단의 `attach_up`은 422 `paragraph_edit_first`, 끝 문단의 `send_down`은 422 `paragraph_edit_last`, 대표 줄(보이는 첫 줄)과 그 앞 줄의 `new_paragraph`는 422 `paragraph_edit_head`(앞 문단에 숨은 줄만 남지 않게) — 메뉴의 `can_*`와 같은 판정이다. **제목 대체**(사용자 결정 2026-12-10): 번호 붙은 문단의 제목(보이는 여는 줄) 바로 아래 보이는 줄의 `new_paragraph`는 나누기(기록 1, op `new_paragraph`)에 이어 그 새 문단을 앞 문단으로 되돌리고 제목 줄을 숨긴다(기록 2, op `hide`) — 문단 · label은 그대로, 대표 줄이 고른 줄이 된다. revision이 둘 오르고 응답 `edits: 2`, 되돌리기 한 번이면 나누기만 남는다(판정 `paragraph_edit._is_below_title`). 나눈 새 문단이 제 번호를 읽으면(하위 · 같은 수준 조항) 대체하지 않고 나누기만이다(`edits: 1`, 사용자 결정 2026-12-15). **줄마다 하나씩**(사용자 결정 2026-12-29): `payload.each`면 고른 줄마다 새 문단을 열고, 고르지 않은 사이의 줄은 바로 위 새 문단에 든다. 제목 대체는 하지 않고, 기록은 하나(op `new_paragraph`)라 되돌리기 한 번이다.
- **label**: 문단을 여는 줄(첫 줄, 표 자리 줄은 건너뜀)이 바뀐 문단만 파싱과 같은 판정으로 `label` · `label_kind` · `level`을 다시 읽는다(번호가 없으면 `""` · `none`). 숨기기 · 보이기는 label을 바꾸지 않는다.
- **줄 손질**: `split_line`(한 줄 · 조각은 같은 문단, 번호는 첫 조각, 뒤 조각은 원래 줄의 줄 매핑을 물려받는다 — 글 끝 · 빈 조각 자리는 422 `split_at_edge`) · `join_next`(다음 같은 언어 글 줄과, 같은 문단 안에서만 — 422 `join_not_adjacent`(reason `paragraph`) · `join_language_differs`, 뒤 줄의 줄 매핑은 지워진다) · `read_table`(표 하나의 읽는 방식 — 띠 표는 heading ↔ paragraphs, 그 밖은 paragraphs ↔ rows, WI 틀 표는 없다: 422 `table_read_not_allowed`(reason `frame`), 없는 표 404 `line_not_found`). 행 줄 · 목차 · 그림 줄은 나누거나 붙일 수 없다(422 `line_not_editable`).
- **매핑**: 사라지는 문단이 As-is 대상인 행과 To-be 대상인 행, 사라지는 줄의 줄 매핑이 지워진다. 그런 조작은 `confirm: true` 없이는 쓰지 않는다(`applied: false`, 수만). 매핑을 다른 문단으로 옮겨 주지 않는다.
- **쓰기**: 묶음 잠금 → 409 `revision_conflict` → 바꾸기 → `structure_edits` 한 줄(줄 · 문단 id와 앞 값, 지운 매핑 스냅숏 — 원문 글 없음) → revision + 1 → `bundle_events` `paragraph.edit` 한 줄 → AI 순위 예시 새로 고침. 이 문서의 줄이 아니면 404 `line_not_found`, 이 묶음의 읽은 문서가 아니면 404 `document_not_found`.
- **되돌리기**: 그 문서의 마지막 조작 하나를 거꾸로 — 줄 · 문단 · 매핑을 제 id로 되살리고(사라진 To-be 문단 · As-is 대상을 가리키던 행만 건너뛴다) 조작 기록을 지운다(revision + 1, `paragraph.undo` 한 줄, 응답 `edit_id` null · `mappings_removed`는 지운 물려받은 행 수). 조작이 없으면 409 `nothing_to_undo`, 마지막 조작이 다른 사람의 것이면 409 `undo_conflict`(reason `other_editor` — revision보다 먼저 본다), 그 조작이 만든 줄 · 문단에 매핑이 생겼거나 물려준 매핑이 바뀌었거나 행을 잃은 As-is 대상이 그 뒤 다시 저장됐으면(조작 직후 남은 행 `sources_after`와 견줌 — 매핑 되돌리기와 같은 판정) 409 `undo_conflict`(reason `mappings`) — 다시 보내도 같으므로 화면은 알리기만 한다. 다시 읽기 · 쪽 바꾸기(`side-answer` `move`)는 조작 기록을 지운다.

## 3. (없어짐) As-is 줄 · 번호 묶음 — `/api/bundles/{id}/asis`

`GET /api/bundles/{id}/asis`(묶음 · 줄 · 차례 튐 ⚠)는 3.5에서 지웠다(404) — 번호 묶음이라는 단위가 없고 문단이 대신한다(2.2절). 아래 3.1 · 3.3절은 그대로다.

### 3.1 아이콘 — `/api/bundles/{id}/icons` · `/api/admin/icons`

두 변이 모두 1cm(360,000 EMU) 미만인 그림이 아이콘이다(`extract.template_read.is_icon_size` 한 곳, 크기를 모르면 아님). 아이콘 그림 블록은 As-is · To-be 줄이 아니라 글 줄의 토큰이다 — 글 속 아이콘은 그 자리, 아이콘을 품는 줄은 두 쪽이 같은 `icon_rules.can_host_icon` 하나로 정한다 — 글 줄(문장 · 칸 · Key Point)만, 제목 줄과 묶음을 여는 줄(To-be에서는 마디 제목이라 줄이 없다) · 잡음 줄은 품지 않는다. 그림만 든 문단의 아이콘과 품지 못하는 줄의 글 속 아이콘은 뒤 글 줄 앞에, 문서(As-is는 그 부분) 끝까지 뒤 글 줄이 없으면 마지막 글 줄 끝에 붙는다 — 같은 문서를 두 쪽에 올리면 아이콘 자리가 같다. 종류는 그림 바이트의 MD5. 이름은 하나다 — 언어마다 따로 두지 않고 묶음 출력 언어와 상관없이 같은 이름을 쓴다(사용자 결정 2026-12-11, 0024가 두 언어 칸을 합쳤다). 고르는 차례(`icon_rules.resolve_icon_name`): ① 그 묶음의 이름 ② 사전(active) 이름 ③ 다른 묶음에서 가장 최근에 붙인 이름(제안만 — 토큰 이름으로 쓰지 않는다) ④ 없음. 빈칸뿐인 이름은 없는 것으로 본다.

```ts
interface IconToken {
  at: number;            // 줄 글 안 자리
  md5: string;           // 그림 — GET /documents/{id}/images/{md5}
  name: string | null;   // 묶음 > 사전 이름, 없으면 null — 화면은 점선 칩 + "?"
}
```

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/icons` | 구성원(owner · editor) · `bundle.view` — 원문 자리를 보이므로 `bundle.admin`만으로는 열지 않는다 | — | `BundleIcons` |
| `PUT /bundles/{id}/icons/{md5}` | 구성원 | `{revision, name?}`(100자, 앞뒤 빈칸은 뗀다) | `BundleIcons` — 묶음 쓰기(409 `revision_conflict`, `bundle_events` `icons.name` 한 줄 `{md5, cleared}` — 이름 글은 싣지 않는다, revision +1). 이름이 비면 묶음 이름을 지운다. 묶음에 나오지 않는 MD5는 404 `icon_not_found`. 같은 그림의 토큰은 모두 다시 읽을 때 새 이름이다 |
| `GET /admin/icons` | `reference.manage` | — | `{dictionary: IconDictionaryEntry[], candidates: IconCandidate[], dismissed: IconDismissed[]}` |
| `POST /admin/icons` | `reference.manage` | `{md5, name}` | 201 `IconDictionaryEntry` — 후보를 사전에 올린다(Add to dictionary). 묶음 이름은 그대로 둔다(묶음 이름이 이긴다). 이름이 비면 422 `icon_name_required`, 이미 사전이면 409 `icon_exists`, 템플릿 씨앗 · 뺀 후보 · 묶음 이름 어디에도 없으면 404 `icon_not_found` |
| `PATCH /admin/icons/{md5}` | `reference.manage` | `{name}` | `IconDictionaryEntry` — 이름이 비면 422 `icon_name_required`, 사전에 없으면 404 `icon_not_found` |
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
  name: string | null;   // 토큰 이름(묶음 > 사전) — source가 bundle이면 이 묶음에서 붙인 이름(고치기 칸의 처음 값)
  source: "bundle" | "dictionary" | null;
  suggestion: { name: string } | null;   // 이름이 없을 때만, 다른 묶음의 가장 최근 이름
}

interface IconDictionaryEntry { md5: string; name: string; origin: "template" | "admin"; created_by: string; created_at: string }

interface IconCandidate {
  md5: string;
  origin: "template" | "bundle";   // 템플릿 씨앗 | 묶음에서 붙인 이름
  name: string;                    // 미리 채운 이름 — 템플릿은 Key Symbol 칸 글, 묶음 후보는 가장 많이 쓴 갈래
  bundles: number;                 // 이 종류에 이름을 붙인 묶음 수
  variants: { name: string; bundles: number }[];   // 이름 갈래(쓴 묶음 수가 많은 차례)
}

interface IconDismissed {
  md5: string;
  origin: "template" | "bundle";   // 뺀 것이 템플릿 씨앗이었나 묶음 후보였나
  name: string;                    // 템플릿은 Key Symbol 칸 글, 묶음 후보는 가장 많이 쓴 갈래
  bundles: number;
  dismissed_by: string | null;     // 뺀 사람 · 때 — 묶음 후보만 안다(Dismiss가 그 행을 만든다). 템플릿 씨앗 행은 올린 사람 · 때만 남아 null
  dismissed_at: string | null;
}
```

- **템플릿 씨앗**: 공식 템플릿을 올리면(§2.1) 작은 그림이 후보(`origin: "template"`)로 들어온다. Key Symbol 행(첫 칸 글이 Key Symbol)의 칸 그림은 같은 칸 글에서 `:`와 앞뒤 빈칸을 뗀 것이 이름으로 미리 찬다(`Quality/Process Precautions` · `Safety` · `Why`). 그 밖의 작은 그림은 이름 없이 후보다. 사전(active)에 있는 종류는 건드리지 않는다. 뺀(dismissed) 종류는 관리자가 명시적으로 올린 템플릿이라 후보로 되살리고(U-e), 후보 · 뺀 행의 빈 이름(`name`) · 그림(`sample` · `content_type`)을 템플릿 것으로 채운다(`origin`은 `template`이 된다).
- **견줄 글**(바뀌지 않음 §5): `icon_rules.build_compare_text`가 줄 글의 아이콘 자리마다 `[이름]`(없으면 `[#<MD5 앞 8자>]`)을 끼운 글로 견준다. 섹션 추천(§7)은 토큰을 뗀 글(줄 글 그대로)로 견준다.

### 3.2 (없어짐) As-is 손질

`POST /bundles/{id}/asis/edits` · `POST /bundles/{id}/asis/undo` · `GET /bundles/{id}/asis/lines/{id}/sentence-cuts`는 3.5에서 지웠다(404). 줄 나누기 · 붙이기 · 표 읽는 방식은 2.3절 문단 조작 API(`split_line` · `join_next` · `read_table`)다(문장 자리는 2.2절 `…/lines/{line_id}/sentence-cuts`).

### 3.3 문단 Excel — `GET /bundles/{id}/paragraph-excel` · `GET /bundles/{id}/paragraph-sheet`

한 문서(또는 한 쪽의 읽은 문서 전부)의 줄을 문단 차례대로 내려받고, 같은 시트를 앱 안 바닥 시트 문단 탭이 읽는다. **As-is · To-be가 같은 길 · 같은 열**이다(한 문단 모델 §7). 되받기(`POST …/paragraph-excel/preview` · `apply`)는 없어졌다 — 문단은 앱 안 문단 조작으로만 고친다. 라우터는 `routers/paragraphs.py`(옛 `/asis/paragraph-excel` · `/asis/paragraph-sheet` 경로는 없다).

| 경로 | 누가 | 입력 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/paragraph-excel` | 구성원 | `?side=asis\|tobe`(필수) · `document_id=` 선택(없으면 그 쪽의 읽은 문서 전부 — 문서마다 시트 하나, 시트 이름은 문서 번호) | `.xlsx` 파일(`BND-0004_Paragraphs_<KST 시각>.xlsx`). `bundle_events` `paragraph_excel` 한 줄(`{side, documents, lines}`, revision은 그대로). 그 쪽의 읽은 문서가 아니면 404 `document_not_found` |
| `GET /bundles/{id}/paragraph-sheet` | 구성원 | `?side=` · `document_id=`(필수) · `around_paragraph_id=` 선택 | `PreviewSheetOut` — 읽기만(기록 없음) |

- **시트(5열)**: `Paragraph`(문서 안 문단 차례, 1부터) · `Section No.`(문단 label, 번호 없는 문단은 빈칸, 점 기호 줄은 `7 •`) · `Text`(번호를 뺀 글, 들여쓰기 = 문단 level - 1) · `Lang`(`KO`/`EN`/빈칸) · `Hidden`(`Y`/`N` — 숨은 줄은 회색 취소선). 표 자리 줄(글 없음)과 머리말 · 꼬리말 · 각주 · 미주 줄은 싣지 않는다. 머리 줄 고정 · 자동 거름, 잠금 · 숨긴 열 없음(되받지 않는다).
- **앱 안 보기**: 문서 하나의 문단 시트를 Export 미리보기 시트와 같은 꼴(`PreviewSheetOut` — `name` · `headers` · `rows[]`(`cells` · `meta` · `indents`) · `total` · `widths` · `bands` · `column_keys`)로 낸다. 칸은 `Paragraph` · `Section No.` · `Text` · `Lang`, 숨은 줄은 줄째 뺀다. 시트 짓기는 파일과 같은 `build_paragraph_sheet`. 행 `meta`는 `paragraph_id`(그 줄의 문단) · `mapping_id: null` · `shared_cols`(윗행과 같은 Paragraph · Section No. · Lang 칸 — 시트 전체에서), `indents`는 0이 아닌 칸의 들여쓰기 단계(`{"2": 1}`, Text 칸). 앞 500행, `around_paragraph_id`면 그 문단 첫 행을 가운데로 한 창. 숫자가 아니거나 0 이하면 422.
- 같은 docx를 어느 쪽에 올려도 두 쪽의 파일 · 시트 행이 같다(시험 `test_the_same_docx_gives_the_same_sheet_on_both_sides`).

## 4. (없어짐) To-be 섹션 나무

`/api/bundles/{id}/tobe` · `/tobe/lines` · `/tobe/edits` · `/tobe/undo` · `/api/tobe-nodes/{id}/lines` · `/api/documents/{id}/tobe-places` · `POST /api/documents/{id}/tobe-reread`는 v3 스텝 3.5에서 지웠다(404). To-be도 As-is와 같은 문단 모델이라 읽기는 2.2절 `GET /paragraphs?side=tobe`, 다시 읽기는 2절 `POST /documents/{id}/reread`가 대신한다. 구조 고침(경계 옮기기 · 새 섹션 · 합치기 · 번호 제목 · 묶음 열기 · 닫기)은 2.3절 문단 조작(`POST /bundles/{id}/paragraph-edits`)이 대신한다.

## 5. 매핑 — `/api/bundles/{id}/mappings` · `/api/pick-lists`

사람이 확정한 "As-is 대상 → To-be 대상"이다(한 문단 모델, 0016). As-is 대상은 **문서 · 문단 · 줄** 셋이고 아래 것이 이긴다(줄 > 문단 > 문서): 자기 행이 없는 줄은 그 문단의 행을, 그것도 없으면 그 문서의 행을 물려받는다. To-be 대상은 **문단(어느 level이든) · `deleted`(삭제) · `na`(범위 밖)** 셋이다(`target_paragraph_id` — 문단이 지워지면 그 행도 함께, FK CASCADE). 한 As-is 대상이 여러 문단으로 갈 수 있다(1:다). **물려받기와 문단 상태는 서버가 풀어 보낸다**(backend `mapping_rules.resolve_targets` · `read_paragraph_state`) — 화면은 그 값을 그리고 다시 풀지 않는다. 매핑은 구성원(owner · editor)이 읽고 쓰고, `bundle.view`는 읽기(`GET`)만 한다(`bundle.admin`만으로는 404).

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/mappings` | owner · editor | — | `Mappings` |
| `GET /bundles/{id}/mappings/{mapping_id}/compare` | owner · editor | — | `RowCompare` — 그 행이 든 카드와 한 행에 모이는 카드(`row_id`가 같은 것) 전부의 비교(바뀌지 않음, N10-R5). 이 묶음의 행이 아니면 404 `mapping_not_found` |
| `GET /bundles/{id}/mappings/{mapping_id}/change-summary` | owner · editor | — | `SummaryState` — 그 카드의 AI 제안 상태(아래 "AI 제안") |
| `POST /bundles/{id}/mappings/{mapping_id}/change-summary/suggest` | owner · editor | `{force?, model?, entered?}` | `SummaryState` — 작업만 쌓는다. AI 꺼짐 503 `ai_off`, 물을 글이 없는 행(Deleted · 미배정 · 견줄 글 없음)은 422 `change_summary_no_text`. 바뀌지 않은 행도 청할 수 있다(확인은 화면이 먼저 묻는다, 사용자 결정 2026-12-30). 켜진 모델이 하나도 없으면 503 `ai_no_model`(그때 상태 읽기는 `off`). `model`은 사람이 고른 모델 선택자(7.7) — 꺼졌거나 env가 몰라도 거절하지 않는다: 돌 때 차례의 다음 모델이 쓰고 제안의 `switched_from`에 남는다(쌓은 뒤 꺼져도 같다). 같은 물음의 제안이 있으면(force가 아니면) 모델과 상관없이 그 제안. `entered: {change_summary?, justification?}`는 두 칸에 지금 쓰여 있는 글(저장 전 글도) — 새로 쌓을 때만 AI가 참고하고 물음 해시에는 들지 않는다 |
| `POST /bundles/{id}/mappings/save` | owner · editor | `{revision, ops: MappingOp[]}` | `MappingWrite` — 한 요청이 한 트랜잭션이고 되돌리기 한 번 |
| `POST /bundles/{id}/mappings/undo` | owner · editor | `{revision, event_id?}` | `MappingWrite` — 부른 사람의 마지막 저장을 되돌린다. `event_id`(되돌릴 저장의 `MappingWrite.event_id`)를 주면 마지막 저장이 그것일 때만 되돌리고, 아니면 409 `undo_conflict`(reason `other_save`) — Export의 Undo가 다른 화면에서 한 저장을 건드리지 않게. 그 저장이 아직 되돌리지 않은 게이트 보내기 안의 것이면 409 `undo_conflict`(reason `object_send`) — 화면은 `POST /object-sends/undo`로 넘긴다 |
| `GET /bundles/{id}/reset` | owner · `bundle.admin` | — | `{revision, mappings, change_summaries, justifications, new_marks, rechecks, edits, hidden_lines, documents_kept, previous}` — Bundle 초기화가 지울 수(글이 든 행 수, New는 To-be 문단 수, Recheck는 As-is 문단 수, `edits`는 처음 읽은 것과 다른 문단 수, `hidden_lines`는 숨김이 처음과 다른 줄 수, `documents_kept`는 옛 추출이라 문단을 처음으로 돌리지 못하는 문서 수). `previous`는 되돌릴 수 있는 마지막 초기화 `{level, reset_at, reset_by, mappings_removed, edits_removed, mappings_missing}`(되돌리면 잃는 매핑 · 손질, 돌아오지 못하는 매핑) 또는 null. 원문 · 쓴 글은 없다 |
| `POST /bundles/{id}/reset` | owner · `bundle.admin` | `{revision, level: "mappings"\|"edits"\|"all"}`(revision은 위에서 받은 값) | `{revision}` — 그 단계까지 비운다(뒤의 단계가 앞의 것을 품는다). `mappings`는 `mappings.save` 한 줄이라 `POST /mappings/undo` 한 번도 되돌린다(누른 사람만, 구성원이어야 한다). `edits` · `all`은 손질한 문서를 저장된 추출로 다시 짓고 `bundle.reset` 한 줄을 더 남기며, 앞선 저장은 되돌리기 차례에서 빠진다. 그새 누가 저장했으면 409 `revision_conflict`, 그 단계에 지울 것이 없으면 422 `reset_nothing` |
| `POST /bundles/{id}/reset/undo` | owner · `bundle.admin` | `{revision}` | `{revision}` — 마지막 초기화 바로 앞으로(매핑 · 글 · 표시 · 문단 · 숨김, id까지). 초기화한 뒤의 매핑과 되돌린 문서의 손질은 없어진다. 되돌릴 것이 없으면 409 `no_previous_reset` |
| `GET /bundles/{id}/exact-matches?hit=&min_chars=&meaning=` | owner · editor | — | `ExactMatches` — Batch 탭: 보내지 않은 As-is 문단 가운데 Same text · Similar인 것, 조절값 셋(`hit` 50~100 기본 80, `min_chars` 5~40 기본 15, `meaning` `off` · `wide` · `normal` · `narrow` 기본 `normal`, 아래 "Batch") |
| `POST /bundles/{id}/exact-matches/send` | owner · editor | `{revision, hit?, min_chars?, meaning?, items: {paragraph_id, target_paragraph_id, split_target_ids?, place_ids?, line_target_ids?}[]}` | `ExactSend` — 고른 후보를 한 번의 저장으로(되돌리기 한 번, 목록과 같은 조절값으로 다시 판정) |
| `GET /bundles/{id}/to-be-only` | owner · editor | — | `ToBeOnly` — To-be에만 있는 내용(아래). New 탭에 들어올 때와 매핑이 바뀌었을 때, To-be Tree의 **Unassigned** 거름을 켠 동안, 그리고 저장이 3초 멈췄을 때(칩의 수)만 부른다 |
| `GET /bundles/{id}/to-be-only/{paragraph_id}/asis` | owner · editor | — | `{ items: { paragraph_id; basis: "text" \| "meaning" }[]; used_meaning: boolean }` — 남은 것 하나에 맞는 As-is 문단 다섯까지(차례가 순위, 점수는 싣지 않는다). 아래 |
| `GET /bundles/{id}/justifications` | owner · editor | — | `{items: {text, rows, paragraphs}[], revision}` — 이 묶음 행들의 Justification 고유값(아래 "Justification 고유값 · 일괄 바꾸기") |
| `POST /bundles/{id}/justifications/replace` | owner · editor | `{revision, from, to}` | `MappingWrite` — 사유가 `from`과 같은 행 전부를 `to`로(빈 글이면 지우기), 한 번의 저장 · 되돌리기 한 번 |
| `POST /bundles/{id}/mappings/fill-unchanged` | owner · editor | `{revision, change_summary?, justification?}`(둘 가운데 하나는 있어야 한다) | `MappingWrite` — 글이 같은 행(`same`)의 **빈 칸에만** 넣는다(바뀐 행 · Deleted · 미배정 · 문서째 매핑은 뺌). 저장 한 번 = 되돌리기 한 번. 채울 칸이 없으면 404 `fill_nothing` |
| `POST /pick-lists/suggest` | 로그인(활성 계정) | `{field, text}` | `{items: Pick[], can_translate}` — 켜진 영문 문구 모두(200개까지)를 뜻이 가까운 차례로 — 화면이 앞의 셋만 먼저 보인다. 임베딩이 꺼졌거나 답하지 않으면 `items`가 빈다(오류 아님). `can_translate`는 사내 모델이 켜졌는지 |
| `POST /bundles/{id}/pick-lists/translate` | owner · editor | `{field, text, mapping_ids?, model?}` | `{text, wording: {used, listed, titles} \| null, failure}` — 사내 모델이 쓴 글을 영문으로 바꾼 것. 이 Bundle의 같은 칸에 쓴 영문(여섯까지) · Pick list의 영문(넷까지) · `mapping_ids`가 간 To-be의 제목을 함께 보내 용어를 맞춘다(뜻이 가까운 차례, 임베딩이 꺼졌으면 많이 쓴 차례). `wording`은 함께 보낸 수. 저장하지 않는다. 못 하면 `text: null`과 까닭(`off` · `bad_reply` 등) |
| `GET /pick-lists` | 로그인(활성 계정) | — | `{justification: Pick[], change_summary: Pick[]}` — 관리자가 목록에 둔 켜진 문구, 칸마다 최근에 쓴 것부터 200개까지(전사 공용) |
| `GET /admin/pick-lists` | `reference.manage` | — | `{items: AdminPick[]}` — 꺼진 것 · 후보(`listed: false`)까지 |
| `POST /admin/pick-lists` | `reference.manage` | `{field, text, lang}` | 201 `AdminPick` — 후보나 꺼 둔 같은 글이면 그 행을 목록에 올린다 |
| `PATCH /admin/pick-lists/{id}` | `reference.manage` | `{text?, active?, listed?}` | `AdminPick` — 이미 저장된 매핑의 글은 바뀌지 않는다 |

요청:

```ts
type Source = { kind: "document" | "paragraph" | "line"; id: number };   // paragraph · line은 As-is 문단 · 줄(GET /paragraphs?side=asis의 id)
type TargetIn =
  | { kind: "paragraph"; id: number }   // id는 To-be 문단(어느 level이든, 숨은 문단도 된다)
  | { kind: "line"; id: number }        // id는 To-be 줄 — 보이는 내용 줄(is_content)만(0019, 줄 단위 매핑 설계 §5.3)
  | { kind: "deleted" };
type Origin = "human" | "recommended" | "ai";   // 사람이 무엇을 눌러 받았는지(기본 human). 옛 값 "seed"는 0016이 매핑과 함께 비웠다(CHECK에도 없다)

type MappingOp =
  | { op: "set"; sources: Source[]; targets: TargetIn[]; justification_extra?: string; justification_base?: string; origin?: Origin }
  | { op: "add"; sources: Source[]; targets: TargetIn[]; justification_extra?: string; justification_base?: string; origin?: Origin }
  | { op: "pairs"; mode: "set" | "add"; items: { sources: Source[]; targets: TargetIn[] }[]; justification_extra?: string; justification_base?: string; origin?: Origin }   // 차례대로 짝지어 보내기(2026-12-15)
  | { op: "clear"; sources: Source[] }
  | { op: "remove"; mapping_ids: number[] }
  | { op: "edit"; mapping_id: number; justification_extra?: string; unchanged_override?: "changed" | "unchanged" | null }
  | { op: "edit_row"; mapping_id: number; also_ids?: number[]; justification_extra?: string; justification_from?: "ai"; justification_base?: string; unchanged_override?: "changed" | "unchanged" | null;
      change_summary?: { source: "compare" | "ai" | "picklist" | "edited" | "manual"; text?: string; base?: string; style?: "brief" | "itemized" | "standard"; lang?: "ko" | "en" };
      keep_change_summary?: boolean; only_blank?: boolean }
  | { op: "mark"; mark: "added" | "no_row"; paragraph_ids: number[] }   // To-be 문단을 Excel에 싣기 · 빼기(새로 더함, 0023)
  | { op: "restore"; recheck_ids: number[] };   // 다시 확인할 문단을 이전에 보낸 곳 · 글 그대로(0034). 없거나 끝난 것이면 409 recheck_gone
```

- `set`: 그 대상의 대상 목록을 `targets`로 바꾼다. 목록에 없는 행은 지우고 새 대상은 더하며 차례(`position`)는 목록 차례다. **이미 있던 대상의 행은 남긴다**(그 행의 사유 · 요약이 그대로다 — 1:다에서 대상 하나를 뺄 때 쓴다). 남는 행의 `origin`은 이번 요청의 값으로 바뀐다(마지막으로 무엇을 눌러 골랐는지). `justification_extra`를 보내면 그 대상의 모든 행에 쓴다.
- `add`: 대상을 더한다(1:다). 이미 있는 대상은 그대로 둔다. `justification_extra`는 새 행에만 쓴다.
- `pairs`(차례대로 짝지어 보내기, 사용자 결정 2026-12-15 — 제품 명세 §2.3 "여럿:여럿 짝 보내기"): 사람이 창에서 정한 짝 그대로, 짝마다 `mode`가 `set`이면 그 출발의 대상을 그 짝의 `targets`로 바꾸고 `add`면 더한다(뜻은 위 `set` · `add`와 같다, 사유 · 출처는 모든 짝에). 짝 하나는 출발 1~20개(2:1로 이으면 둘) · 대상 1~20개(1:2), 짝 1~2,000개. 한 As-is 대상이 두 짝에 들면 422 `pair_source_repeated`(`source`), 짝마다 출발 × 대상의 합이 4,000을 넘으면 422 `pair_rows_over`(`rows` · `limit`). 서버는 짝마다 `set` · `add`로 펼쳐 같은 검사 · 쓰기를 돌린다 — 저장 한 번 = 되돌리기 한 번.
- `clear`: 그 대상 **자신의** 행을 지운다 — 그러면 위(문단 · 문서)에서 물려받는다.
- `remove`: 그 매핑 행들을 지운다 — 보낸 곳 카드의 ×(카드가 덮는 행 가운데 고른 As-is가 대상인 행만).
- `edit`: 매핑 행 하나의 사유 · 뒤집은 값(Batch 사유 바꾸기가 안에서 쓴다). 화면의 카드는 `edit_row`를 쓴다. `change_summary`는 더는 받지 않는다(422).
- `edit_row`(사용자 결정 2026-12-11): `mapping_id`가 든 **카드(= Excel 행)**를 서버가 찾아 그 행을 덮는 매핑 행 전부(문서째 매핑은 뺌)에 같은 글을 쓴다. 보낸 칸만 바뀌고, 두 칸을 함께 보내도 저장 한 번 = 되돌리기 한 번이다. 문서째 매핑뿐이면 422 `row_not_editable`. `also_ids`(200개까지, 사용자 결정 2026-12-30)는 한 행에 모인 다른 To-be의 카드 — 같은 글을 쓰고 저장 · 되돌리기는 그대로 한 번이다. 그 가운데 글이 같은 카드는 `compare`면 건너뛰고(비교 글은 카드마다 제 것), `ai`면 고친 글(`edited`)로 적는다. `change_summary.source`: `compare`는 글을 보내지 않는다 — 서버가 비교 글과 조각을 채운다(같은 글이면 422 `change_summary_same`). 글이 같은 행은 비교 글만 받지 않는다(사람이 쓴 글은 사용자 결정 2026-12-29, AI 글은 2026-12-30). 같은 저장에서 `unchanged: "changed"`로 뒤집으면 바뀐 행으로 보고 비교 글도 받는다. `ai`는 `text` · `style` · `lang`이 다 있어야 한다. 넣어 둔 비교 · AI 글을 `manual`로 고치면 서버가 `edited`로 적는다. 빈 글이면 지운다. `only_blank`(기본 false)는 빈 곳 채우기다 — 두 글을 카드마다 · 칸마다 아직 비었을 때만 쓴다(`RowCard`의 `no_justification` · `no_change_summary`와 같은 판정). 화면이 본 뒤에 누가 쓴 글은 그대로 두고, 쓸 곳이 하나도 없으면 바뀐 것이 없는 저장이다. `keep_change_summary`는 낡음 표시(⚠)의 **Keep as is** — 글은 두고 지금 글을 본 것으로 적는다. `justification_from: "ai"`는 AI 사유를 그대로 넣었다는 뜻(Pick list 후보로 모으지 않는다).
- `step_level`(사용자 결정 2026-12-30): `{op: "step_level"; mapping_ids: number[]; level: number}` — 그 카드들의 To-be Step No.를 결과 표와 Excel에서 `level`단계로 쓴다(0 = 전체, 20까지. 카드 2,000개까지). `mapping_ids`는 `places[].card_id`이고 `edit_row`처럼 그 카드를 덮는 매핑 행 전부에 쓴다. 단계가 그 번호의 단계보다 크면 맨 위로 읽는다. 문서째 매핑뿐인 카드는 422 `row_not_editable`. 글과 배정은 그대로이고 저장 한 번 = 되돌리기 한 번이다.
- `POST /api/bundles/{id}/mappings/step-levels` `{revision, rule: "full" | "number" | "up" | "top"}` → 저장과 같은 응답. 묶음의 고를 수 있는 Step No. 전부를 규칙 하나로 바꾼다(표가 500행에서 잘린 묶음의 칸 머리 단추). 구성원만, 고를 수 있는 것이 없으면 422 `row_not_editable`.
- `mark`(새로 더함, 사용자 결정 2026-12-11): To-be에만 있는 문단을 Excel에 싣거나(`added`) 뺀다(`no_row`). 화면은 문단만 보내고, 문단째인지 어느 새 줄인지는 서버가 정한다 — As-is를 받지 않은 문단은 문단째, 받은 문단은 아직 표시하지 않은 새 줄 전부. 다시 보내면 그 사이 생긴 새 줄을 더하고, 다른 쪽으로 보내면 바꾼다(쓴 글은 물려받는다). 실으면 To-be 글(출력 언어)이 Change summary로 들어간다(출처 `compare`, 사람이 고치거나 고른 글이면 그대로 둔다). 되돌려 남은 것으로 보내는 것은 `remove`다. 실은 행의 글은 `edit_row`로 쓴다 — `unchanged_override`와 비교 보기는 422 `row_not_editable`. `mark`는 **저장 하나에 혼자** 보낸다(다른 op와 함께면 422 검증 오류 — 무엇을 표시할지를 저장 앞의 상태로 정한다). 남의 저장 뒤의 되돌리기나 문단 붙이기로 어긋난 표시가 남으면 읽을 때 가른다: 받은 문단은 줄 표시만, 받지 않은 문단은 나중에 건 문단째 하나가 힘이 있다.
- `set` · `add`로 As-is가 **새로** 온 문단의 표시는 같은 저장에서 지운다(쓴 글도 함께 — Ctrl+Z 한 번에 모두 돌아온다). 응답 `marks_removed`가 지운 "실은 것"의 문단 수다.
- op는 차례대로 적용된다 — 한 요청의 여러 op가 같은 As-is 대상을 건드려도 된다(뒤 op가 앞 op의 결과 위에서 돈다).
- **바뀐 것이 없는 저장**(같은 대상을 또 보냄)은 `revision`을 올리지 않고 기록도 남기지 않는다 — 응답의 `changed`가 `false`이고 `revision`은 그대로다. 빈 저장이 되돌리기 한 번을 먹지 않는다.
- 한계: `ops` 1~10개, op마다 `sources` 1~2,000개 · `targets` 1~20개, `justification_extra` 0~1,000자, `change_summary.text` 0~2,000자. 모르는 칸은 422.
- 저장 때 사람이 쓴 사유 · Change summary(`picklist` · `manual`)를 Pick list에 센다 — 빈 글자를 접어 같은 문구면 `use_count`가 늘고, 새 글이면 **후보**(`listed: false`)로만 모인다. 관리자가 올려야 모두의 목록에 나온다. 비교 글 · AI 글과 그것을 고친 글은 모으지 않고(원문이 다른 묶음에 보이지 않게), 출처는 행에 남겨(`change_summary_source` · `justification_derived`) 나중에 고쳐도 서버가 안다. `base`(사유는 `justification_base`)는 이 묶음에서 쓴 글을 골랐을 때(고친 것까지) 고르기 전의 글이다 — 그 글이 AI · 비교에서 왔거나, 사람이 쓴 글로 든 행이 그새 없어졌으면(출처를 모른다) 새 글도 AI · 비교에서 온 것으로 적는다. 칸을 비우면 출처도 지워진다.

**To-be에만 있는 내용**(새로 더함, 사용자 결정 2026-12-11 — New 탭):

```ts
interface ToBeOnly {
  revision: number;
  undecided_asis: number;   // 미배정 + 일부 배정 As-is 문단 — 0이 아니면 화면은 훑지 않고 먼저 정하라고 알린다
  scanned: number;          // 훑은 To-be 문단 수
  remaining: (Place & { kind: "paragraph" | "lines"; lines: { id: number; text: string }[]; n_more: number; n_new: number; new_line_ids: number[] })[];
  added: (Place & { n_lines: number; text: string; card: RowCard })[];        // Excel에 실을 행 — card는 보낸 곳 카드와 같은 꼴(line_ids는 [])
  dropped: (Place & { n_lines: number; mapping_ids: number[] })[];            // 되돌리기는 op remove에 mapping_ids
}
type Place = { paragraph_id: number; document_id: number; label: string; title: string };   // 모두 To-be 문서 · 문단 차례
```

- `remaining`의 `paragraph`는 As-is가 오지 않은 문단(`lines`는 제목 아래 첫 줄 하나, `n_more`는 나머지 수), `lines`는 As-is를 받았지만 어느 것과도 맺지 않은 새 줄이 있는 문단(앞의 둘, `n_new`는 새 줄 수, `new_line_ids`는 새 줄 전부 - To-be Tree의 **Unassigned** 거름이 펼친 줄에서 짚는다). `n_lines`가 0이면 문단째다. 한 문단의 새 줄을 나눠 정했으면 `added`와 `dropped`에 함께 나온다.
- 맞는 As-is(`…/{paragraph_id}/asis`): 받지 않은 문단이면 문단 글, 받은 문단이면 새 줄의 글로 찾는다. 글자 순위와 저장된 벡터의 뜻 순위를 자리로 섞고(`1 / (60 + 자리)`), `basis`는 더 앞선 쪽(같으면 `text`)이다. 벡터가 아직 없는 문단은 뜻이 먼 것으로 치지 않고 글자 자리를 그대로 쓴다(색인 중에 글자의 첫째가 밀려나지 않게). 임베딩 서버를 부르지 않는다 — 설정이 없거나 벡터가 없으면 `used_meaning: false`로 글자만. 이미 보낸 As-is도 나오고 숨은 문단은 나오지 않는다. 번호 · 제목 · 지금 보낸 곳은 화면이 가진 문단 · 매핑 응답에서 그린다. 남은 것이 아닌 문단이면 422 `mark_nothing`.

**Justification 고유값 · 일괄 바꾸기**(사용자 결정 2026-12-06 — Batch 탭 "사유" 갈래):

- `GET /bundles/{id}/justifications` → `{items: {text: string; rows: number; paragraphs: number}[]; revision: number}` — 이 묶음 매핑 행들의 `justification_extra` 고유값(빈 글은 싣지 않는다). 같은 글 판정은 서버 `mappings.normalize_justification` 하나(앞뒤 공백만 무시, 가운데 빈 글자 · 대소문자는 다른 글). `rows`는 그 글을 가진 매핑 행 수, `paragraphs`는 그 행들이 덮는 As-is 문단 수(문단 행은 그 문단, 줄 행은 그 줄의 문단, 문서 행은 그 문서의 문단 전부). 차례는 대소문자를 접은 글 차례 — 오름 · 내림차순 · 거름은 화면이 한다.
- `POST /bundles/{id}/justifications/replace` `{revision, from, to}` → `MappingWrite` — 사유가 `from`과 같은 행 전부에 `edit`(`justification_extra = to`)을 한 번의 저장으로(`apply_mapping_ops` — revision 하나, `mappings.save` 기록 한 줄, Ctrl+Z 한 번). `to`가 빈 글이면 지우기, `to`는 Pick list에 센다(저장과 같게). `from` 1~1,000자(앞뒤 공백을 걷어 비면 422), `to` 0~1,000자. 낡은 `revision`은 409 `revision_conflict`, 그 글을 가진 행이 없으면 404 `justification_not_found`, `from`과 `to`가 같으면 바뀐 것이 없는 저장(`changed: false`).

응답 꼴:

```ts
interface Mappings {
  revision: number;                    // 읽은 때의 묶음 revision — 다음 쓰기에 싣는다
  rows: MappingRow[];                  // 행 전부(id 차례)
  documents: { id: number; targets: Target[] }[];   // As-is 문서마다 문서째 보낸 대상(없으면 [])
  paragraphs: ParagraphState[];        // As-is 문서 · 문단 차례(숨은 문단도 싣는다)
  progress: { paragraphs: number; assigned: number; split: number; partial: number; unassigned: number };   // empty 문단 · 숨은 문단은 세지 않는다
  axis_undecided_asis: number;         // 공장을 정하지 않은 As-is 문서 수(N07) — 위쪽 알림
  coverage: Coverage;                  // To-be 쪽 — 문서마다 받은 수와 문단 꼬리표(새로 더함)
  unnamed_icons: number;               // 이름 없는 아이콘 종류 수(N06 §3.1, 가벼운 셈) — 위쪽 알림. 판은 창을 열 때 GET /icons로
}

interface Coverage {                   // 판정은 backend tobe_coverage 한 곳 — 새 줄은 묶음 전체를 맺어야 해 여기서 세지 않는다
  documents: { document_id: number; received: number; total: number }[];   // 세는 To-be 문단 가운데 As-is가 온 수
  marks: { paragraph_id: number; mark: "added" | "no_row" }[];             // 정한 문단(줄 표시가 섞이면 added)
}

interface MappingRow {                 // As-is 행만 — 표시 행(source_kind added · no_row)은 rows · rows_changed · rows_deleted에 싣지 않는다
  id: number;
  source_kind: "document" | "paragraph" | "line";
  source_id: number;
  target_kind: "paragraph" | "line" | "deleted";
  target_paragraph_id: number | null;  // paragraph일 때만(To-be 문단)
  target_line_id: number | null;       // line일 때만(To-be 줄) — 줄의 문단은 행에 없고 Target.paragraph_id가 읽을 때 채운다
  position: number;                    // 한 As-is 대상 안 차례(0부터)
  justification_extra: string;         // 사람 Justification 전체(묶음 사유는 Excel Info에만 — 2026-12-06)
  unchanged_override: "changed" | "unchanged" | null;
  origin: Origin;
  updated_by: string;
  updated_at: string;
  unchanged: Unchanged | null;         // 바뀌지 않음(N10-R4) — 읽을 때 계산한다. Deleted 행은 null
}

interface Unchanged {
  state: "same" | "changed";           // 실효 상태 — 사람이 뒤집은 값이 있으면 그것, 없으면 기계 판정(판정할 줄이 없으면 same)
  matched: number;                     // 기계 판정: 같은 글로 맺은 As-is 줄 수
  total: number;                       // 기계 판정: 견준 As-is 줄 수(약한 글은 빼고)
  override: "changed" | "unchanged" | null;
  no_justification: boolean;           // 바뀐 행(state changed)인데 justification_extra가 비었다 — 거름 "사유 없음" · 칩 "No justification"(판정 unchanged_rules.is_changed_without_justification)
}

interface Target {
  kind: "paragraph" | "line" | "deleted";
  paragraph_id: number | null;         // To-be 문단(line이면 그 줄의 지금 문단 — 조작으로 줄이 옮겨 가면 따라간다) — Deleted면 null
  via: "line" | "paragraph" | "document";  // 어느 대상의 행에서 왔나 — 문단 머리에서 via가 document면 물려받은 것
  mapping_id: number;
  line_id: number | null;              // line일 때 To-be 줄. 같은 문단이라도 문단째와 줄, 다른 줄은 다른 대상(상태 split 판정도)
}

interface ParagraphState {
  id: number;                          // As-is 문단(GET /paragraphs?side=asis의 id)
  document_id: number;
  state: "unassigned" | "assigned" | "split" | "partial" | "empty";
  hidden: boolean;                     // 줄이 모두 숨은 문단 — 진행 수에서 빠진다(Review Focus 2)
  targets: Target[];                   // 문단 머리의 대상 — 문단 자신의 행, 없으면 문서의 행
  cards: RowCard[];                    // 보낸 곳 카드 — Excel 행마다 하나(아래 RowCard)
  line_targets: Record<number, Target[]> | null;   // 그 문단 안에 줄 자신의 행이 있을 때만: 보이는 내용 줄마다의 풀이. null이면 모든 내용 줄이 targets와 같다
  target_removed: TargetRemoved | null;   // 보낸 곳의 To-be 문서가 지워지거나 다시 읽혀 할 일로 돌아온 문단만(D25, 아래 "Target removed")
}

interface RowCard {                    // Excel 행 하나 — 묶기 · 바뀜 · 낡음 · 빈칸을 서버가 정한다(화면은 그리기만, G15)
  id: number;                          // 카드를 부르는 매핑 행(edit_row · compare · change-summary의 mapping_id)
  row_id: number;                      // 같은 As-is 줄을 덮는 카드끼리 같은 값(그 첫 카드의 id) — 화면은 카드 하나로 합쳐 그린다. Deleted는 늘 저 하나, 행 묶기(row_layout)와 상관없다
  mapping_ids: number[];               // 이 행을 덮는 매핑 행
  line_ids: number[];                  // 이 행의 As-is 내용 줄
  target_kind: "paragraph" | "line" | "deleted";
  target_paragraph_id: number | null;
  target_line_ids: number[];
  editable: boolean;                   // false = 문서째 매핑뿐(고치면 문서 전체가 바뀐다)
  state: "same" | "changed" | null;    // Deleted는 null
  matched: number; total: number;
  override: "changed" | "unchanged" | null;
  justification: string;               // 덮는 문단 · 줄 행의 다른 글을 줄바꿈으로 이은 것(그 글이 없으면 문서째 행의 글) — Excel 칸과 같다
  no_justification: boolean;
  change_summary: { text: string; segments: { kind: "same" | "del" | "add"; text: string }[] | null;   // 조각은 비교에서 넣은 글만
                    source: "compare" | "ai" | "picklist" | "edited" | "manual"; style: string; lang: string;
                    stale: boolean;    // 넣은 뒤 As-is · To-be 글이 바뀌었다(번호 · 아이콘 이름은 보지 않는다)
                    by: string; at: string | null } | null;
  no_change_summary: boolean;          // 바뀐 행인데 Change summary가 비었다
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
  paragraphs: ParagraphState[];        // 그 쓰기가 닿은 문단만(문서째 쓰면 그 문서의 문단 전부, 줄에 쓰면 그 줄의 문단)
  unchanged: Record<number, Unchanged | null>;   // 그 쓰기가 닿은 문서 · 문단에 걸친 행마다 다시 계산한 바뀌지 않음(바뀌지 않은 행도 견줄 줄이 달라졌을 수 있다)
  coverage: Coverage;                  // 저장 뒤의 To-be 쪽(늘 전부)
  marks_removed: number;               // As-is를 받아 "새로 더함"이 지워진 To-be 문단 수(뺀 것은 세지 않는다)
}

interface RowCompare {                 // 한 행(카드 하나 이상)의 비교
  missing: CompareLine[];              // To-be가 여럿일 때 어느 곳에도 없는 As-is 줄(하나뿐이면 그 곳의 removed로 든다)
  summary: Segment[];                  // 바뀐 To-be 모두에 넣을 글 하나의 조각 — 넣을 것이 없으면 빈 목록
  places: PlaceCompare[];              // 카드마다, 카드 차례
}

interface PlaceCompare {
  card_id: number;
  state: "same" | "changed" | null;    // 실효 상태 — Deleted 행은 null(목록도 빈다)
  override: "changed" | "unchanged" | null;
  counts: { changed: number; added: number; removed: number; same: number };
  lines: CompareLine[];                // {kind: "same" | "changed" | "added" | "removed"; segments: Segment[]; short: Segment[]} — 맺은 문단마다 한 줄, 보일 차례.
  // Segment = {kind: "same" | "del" | "add"; text}. segments는 글 전부, short는 바뀐 곳 둘레만(같은 줄은 빈 목록) — Enter as Change summary로 넣는 글과 같은 계산이다
  summary: Segment[];                  // 이 To-be 하나에만 넣을 때의 조각(어느 곳에도 없는 줄 + 여기의 바뀐 줄)
  elsewhere: number;                   // 여기에는 없지만 같은 행의 다른 To-be에 있는 As-is 줄 수
}

interface ExactMatches {
  revision: number;                    // 읽은 때의 묶음 revision — 화면은 revision이 바뀌면 다시 묻는다
  items: { paragraph_id: number; label: string; title: string; document_id: number;      // As-is 문단(label = 문단 번호 글, title = 대표 줄 글에서 번호를 뺀 것)
           kind: "same" | "similar"; score: number;                                     // Same text(보내면 바뀌지 않음, score 100) · Similar(제목만 다름 · 낱말 적중률 %)
           flags: ("title_changed" | "short_line" | "check")[];                         // 제목만 다름 · 글자 하한을 기본(15)보다 낮춰 맞음 · 부정어 · 숫자가 다름
           n_places: number; is_preselected: boolean;                                   // 같은 것이 가는 곳 수(둘 이상이면 모든 곳으로) · 처음 체크(한 곳인 Same text, 꼬리표 없음)
           places: Split[];                                                             // 문단째로 보낼 곳 모두(맨 앞이 target_*), 줄 단위면 빈 목록
           target_paragraph_id: number; target_document_id: number;                     // 첫 갈 곳
           target_label: string; target_title: string;                                  // target_label = Excel Step No. 꼴("B (Chapter 2, 2.1)")
           n_lines: number;                                                             // 견준 As-is 줄 수(제목 줄 포함) — 줄 단위면 보낼 줄 수
           split: Split[] }[];                                                          // 줄 단위 후보가 나눠 갈 To-be 문단(줄이 처음 가는 차례, 맨 앞이 target_*), 문단째면 빈 목록
  // items 차례: score 높은 것부터, 같으면 Same text 먼저, 그다음 As-is 문서 → 문단 차례
  counts: { candidates: number; ambiguous: number };   // ambiguous = 갈 곳이 20곳(MAX_TARGETS)을 넘어 목록에 싣지 않은 As-is 문단 수
  meaning: "on" | "off";               // off = 임베딩을 쓸 수 없어 뜻으로 거르지 못한다(설정 없음 · 벡터 없음)
}

interface Split {
  target_paragraph_id: number; target_document_id: number; target_label: string; target_title: string; n_lines: number;
  line_ids: number[];         // 줄로 좁혀 보낼 To-be 줄(Same text의 긴 섹션, 아래 "Batch" 줄로 좁히기) — 비면 문단째
  reason_line_ids: number[];  // 근거 줄(Similar — 보이기만)
}

interface ExactSend extends MappingWrite {
  sent: number;                        // 보낸 문단 수
  skipped: number;                     // 보내는 순간 다시 판정해 더는 그 To-be 문단의 후보가 아니라(그새 배정됨 · 글이 바뀜) 건너뛴 수
}

interface Pick { id: number; text: string; lang: "ko" | "en"; use_count: number }   // 글 속 `__`는 사람이 채울 빈칸
interface AdminPick extends Pick { field: "justification" | "change_summary"; last_used_at: string; created_by: string; active: boolean; listed: boolean }

interface SummaryState {
  state: "off" | "same" | "none" | "queued" | "running" | "done" | "failed";
  ahead: number | null;                // queued일 때 앞에서 먼저 나갈 작업 수
  error: string;
  suggestion: {
    texts: Record<"brief" | "itemized" | "standard", Record<"en" | "ko", string>>;
    kinds: string[];
    justification: Record<"en" | "ko", { text: string; origin: "bundle" | "bundle_other" | "list" | "written"; numbers: string[] } | null>;
    match: { verdict: "ok" | "partial" | "unrelated"; asis: Record<"en" | "ko", string>; tobe: Record<"en" | "ko", string> } | null;   // 두 글이 같은 내용인지와 저마다 무슨 내용인지 한마디(없는 언어는 빠진다) — 바뀌지 않은 행 · 새로 더한 행 · 0038 앞 제안은 null
    numbers: Record<string, Record<string, string[]>>;   // 글마다 As-is · To-be에 없는 숫자
    examples: string[];                // 본보기로 보인 이 묶음의 글
    created_at: string;
    model: string;                     // 이 제안을 낸 모델 선택자(0027 앞 제안은 "")
    entered: ("change_summary" | "justification")[];   // 이 제안이 참고한, 이미 쓰여 있던 칸
    switched_from: string;             // 먼저 불렀지만 답하지 못해(또는 고른 모델이 꺼져 있어) model이 대신 썼다(7.7 자동 전환) — 넘기지 않았으면 ""
  } | null;                            // 다시 만드는 동안에는 앞 제안
}
```

- **바뀌지 않음**(N10, `unchanged_rules.judge_unchanged` 하나): 그 행의 As-is 대상 아래 내용 줄 가운데 물려받기 결과에 그 행의 대상 문단이 든 줄(갈라진 문단이면 그리로 간 줄만, 출력 언어로 보이는 줄)을, 대상 문단의 보이는 내용 줄과 견준다(아래 문단은 읽지 않는다 — 한 문단 모델 §7). 두 쪽 모두 제목인 대표 줄(`paragraphs.is_title_head` — 제목 문단이고 제목 꼴, 번호 문장은 보통 줄)은 번호를 뗀 제목(`build_paragraph_title`과 같은 자리)으로 견준다 — Batch · Change summary와 같은 함수(`unchanged_rules.make_stored_compare_line`)라 `7.6 시약 준비`와 `Chapter 3. 시약 준비`는 같은 줄이다. 언어는 보지 않고(사용자 결정 2026-12-15 — 언어는 숨김 · 보임으로 가르고 두 쪽 모두 보이는 줄만 넘어온다) 같은 글(`normalize_identity` — 번호 · 글머리 · 공백 · 따옴표 · 끝 마침표만 다르면 같음)을 차례로 한 번씩 맺고, 못 맺은 15자 이상 줄은 To-be 줄을 이은 글 안에 낱말 경계로 통째로 있으면 맺은 것으로 센다(문단 경계만 다름, "log"는 "logbook" 안에서 맺히지 않는다). 약한 글(5자 미만 · 글자 없음)은 세지 않는다. `matched == total`이면 같음, `total == 0`이면 기계 판정 `empty`. 실효 상태는 사람이 뒤집은 값(`unchanged_override`) > 기계 판정(`empty`는 same) — 바뀐 행의 Change summary는 사람이 넣는다(위 `edit_row`). To-be에 더 있는 줄은 따지지 않는다. **줄 대상 행**(줄 단위 매핑 설계 §5.6)은 그 줄의 지금 문단에서, 같은 As-is 대상이 그 문단으로 보낸 줄 묶음의 보이는 내용 줄만 견주고(As-is 쪽은 그 묶음으로 간 줄), 비교 보기도 그 줄만 싣는다. 비교 보기의 줄은 `align_with_judgement`로 맺은 문단이다(backend `change_summary.build_change_paragraphs` 하나).
- **Batch**(사용자 결정 2026-12-06, 넓힘 2026-12-14 · 2026-12-15, 단위는 문단 — 한 문단 모델 §7, backend `exact_match.match_batch_paragraphs` 하나): 후보는 자기 행도 물려받은 행도 없는 As-is 문단(문서째 보낸 문단 · 줄 하나라도 보낸 문단은 빠진다) 가운데 아래 갈래에 드는 것이다. 견줄 줄은 문단의 보이는 내용 줄(제목인 대표 줄도 — 2026-12-15 d3, 번호를 뗀 제목으로), To-be는 바뀌지 않음이 견주는 줄 그대로, 줄의 견줄 꼴은 두 쪽 모두 `unchanged_rules.make_stored_compare_line`이다. 갈래는 차례대로 본다. (1) **Same text** — 보내면 바뀌지 않음(`judge_unchanged`가 `same`, 경계 관대 맞추기의 글자 하한은 `min_chars` — 카드 · Excel은 15 그대로)이 되는 To-be 문단. 여럿이면 모두(`places`, 2026-12-15 Q2 — 전에는 애매). (2) **제목만 다름** — 제목 줄을 뺀 줄은 Same text(`similar`, `title_changed`, 적중률과 상관없이). (3) **줄 단위**(2단계) — 약하지 않은 줄마다 그 줄 하나로 `same`인 To-be 문단(제자리)이 있고 갈 곳이 둘 이상이며 한 곳으로 모인 줄끼리도 `same`(`split`). 제자리가 둘 이상인 줄은 모든 제자리로 간다. 제자리를 스스로 찾지 않는 줄(약한 줄 · 제목 줄)은 고른 제자리 가운데 `same`이 되는 곳이 하나면 거기, 아니면 앞 줄(맨 앞이면 뒤 줄)을 따른다. (4) **비슷함** — As-is 낱말 조각(casefold, 한국어 낱말은 글자 2-gram — `batch_rules.read_grams`)이 `hit`% 이상 든 To-be 문단 가운데 가장 많이 든 곳(같으면 모두), 줄마다 그런 곳이 있고 갈 곳이 둘 이상이면 줄 단위(적중률이 더 높은 쪽). `meaning`이 `off`가 아니고 저장된 임베딩 벡터가 있으면 뜻이 먼 곳을 뺀다(모든 To-be 문단의 가까움 가운데 튀는 정도 — 뜻으로 찾기와 같은 눈금 `meaning_rules.read_spread_level`, 코사인 값 그대로에 기준을 두지 않는다. 임베딩 서버는 부르지 않는다). 꼬리표 `check`는 As-is 줄의 짝 To-be 줄(낱말을 반 넘게 품은 줄)에 더한 낱말이나 To-be 문단에 없는 As-is 낱말에 부정어(not · no · never · 않 · 없 · 금지 …)가 있거나 숫자가 다를 때다(`batch_rules.needs_check` — 반대 뜻은 임베딩이 못 가른다). 약한 줄(5자 미만 · 글자 없음)뿐인 문단은 빼고, 갈 곳이 20곳을 넘으면 `ambiguous`로 수만 센다. 보내기는 묶음을 잠그고 **같은 조절값으로** 다시 판정해 지금도 같은 곳의 후보인 것만(문단째는 `place_ids`(비면 `[target_paragraph_id]`)가 다시 판정한 갈 곳과 같을 때, 줄 단위는 `split_target_ids`가 갈 곳 차례와 같을 때) 매핑 저장 길(`apply_mapping_ops`, 갈 곳 목록마다 `set` 하나 · 원천 `paragraph` — 줄 단위는 줄마다 원천 `line`, origin `human`)로 한 번에 쓴다 — revision + 1, `mappings.save` 한 줄이라 `POST /mappings/undo` 한 번이 모두 되돌린다. 보낼 것이 없으면 바뀐 것 없는 저장(`changed: false`)이고 모두 `skipped`다. Same text로 보낸 행의 바뀌지 않음은 `same`, Similar는 `changed`일 수 있다(사람이 Change summary를 넣는다). **줄로 좁히기**(사용자 결정 2026-12-15 줄 추천 Q7 A · Q8 A): Same text(문단째 · 줄 단위)의 갈 곳이 긴 글 문단이면(`section_rank.can_send_reason_lines` — 본문 = 대표 줄을 뺀 보이는 내용 줄이 4줄 이상이고 `judge_unchanged`가 맺은 To-be 줄(같은 글 짝 · 경계 관대 맞추기가 걸친 줄)이 그 반 이하, 대표 줄과 맺었거나 표 · 그림 문단이거나 좁힌 줄만으로 다시 판정해 `same`이 아니면 문단째) 그 갈 곳은 맞은 줄로 간다 — 목록의 갈 곳(`places[]` · `split[]`)마다 `line_ids`(비면 문단째), 보내기는 `line_target_ids`(갈 곳 차례로 `line_ids`를 이은 것)가 다시 판정한 줄과 같을 때만 줄 대상(`target_kind: line`)으로 쓴다(다르면 건너뜀). Similar는 문단째 그대로이고 갈 곳마다 `reason_line_ids`(추천 카드와 같은 `pick_reason_lines` — 질문 줄은 견준 As-is 본문 줄, 줄 단위면 그 갈 곳으로 가는 줄)만 싣는다. 한계: `items` 1~2,000개. 거절은 저장과 같다(`revision_conflict` 등), 조절값이 범위 밖이면 422.
- **AI 제안**(사용자 결정 2026-12-11): 사람이 청할 때만 작업 `change_summary`를 쌓는다. 같은 물음(줄 글 + 섹션 이름 + 프롬프트 판)의 제안이 있으면 부르지 않고 그것을 주며, 줄 선 같은 물음에 겹쳐 쌓지 않는다(`force`는 새로). 제안은 매핑에 들어가지 않는다 — 사람이 골라 `edit_row`로 넣는다. 두 칸의 글을 한 번에 받고, 이미 쓴 글은 `entered`로 실어 참고하게 한다(사용자 결정 2026-12-30 — 끝난 작업에는 그 글을 남기지 않는다). 읽기는 AI가 꺼져 있으면 `off`, 청한 적이 없으면 `none`(바뀌지 않은 행이면 `same` — 청하면 다른 행과 같은 상태가 된다). `match`는 AI의 의견이라 매핑 · 바뀌지 않음 판정에 쓰지 않는다(사용자 결정 2026-12-30). 실은 To-be 행(`added`)도 같은 길이다 — As-is 글 없이 새 글로 묻는다.
- **문단 상태**는 그 As-is 문단의 내용 줄(숨지 않은 글 있는 제목 · 문장 · 칸 줄, 오브젝트 문단이면 캡션 · 그림 · 표 자리 줄도 — `paragraphs.is_content_line`, 다른 언어 · 잡음은 줄 숨김 하나로 이미 걸렀다)마다 푼 대상으로 정한다. `unassigned` 모두 미배정 · `assigned` 모두 같은 대상 집합 · `split` 대상 집합이 둘 이상 · `partial` 일부만 미배정 · `empty` 보이는 내용 줄이 없음(그림만 · 모두 숨음 — 진행 수와 Excel에서 빠진다). 줄이 모두 숨은 문단(`hidden`)은 상태와 상관없이 진행 수에서 빠진다(묶음 목록 · 개요의 `progress: {paragraphs, assigned}`도 같다).
- **되돌리기**는 부른 사람의 아직 되돌리지 않은 마지막 `save` 하나를 되돌린다(다시 하기는 없다). 그 저장이 건드린 As-is 대상의 행을 저장 앞의 값으로 되살린다(행 id도 그대로). 그 대상의 지금 행이 그 저장이 남긴 값과 다르거나(다른 사람이 그 뒤에 고침) 되살릴 행의 To-be 문단 · As-is 대상이 지워졌으면 409 `undo_conflict`다 — `revision_conflict`와 달리 다시 보내도 같으므로 화면은 알리기만 한다. 문서를 지우거나 다시 읽거나 As-is로 옮겨 되돌릴 수 없게 된 저장은 그때 차례에서 빠져, 되돌리기는 그 앞의 저장으로 간다(남은 것이 없으면 422 `nothing_to_undo`).
- 쓰기마다 `bundles.revision`이 하나 오르고 `bundle_events`에 `mappings.save`(건드린 대상의 행 앞뒤 값, 원문 글 없음) · `mappings.undo` 한 줄이 남는다. 0016 뒤의 매핑 쓰기 · 문서 지우기 · 다시 읽기 기록은 `payload.schema = 3`을 싣고, 되돌리기 · Target removed는 이 값이 있는 기록만 읽는다 — 0016이 문서 이하를 비워 옛 기록의 묶음 · 마디 · 줄 id는 가리킬 것이 없다(새 줄 id와 겹쳐도 잘못 읽지 않는다).
- **Recheck**(사용자 결정 2026-12-29, `rechecks.load_rechecks` · 살아 있는지는 Target removed와 같은 판정): 고친 파일로 바꾸며 할 일로 돌아온 문단의 `paragraphs[].recheck` — `{ids, side, document_name, at, actor, segments, targets}`. `segments`는 바뀐 줄의 낱말 차이(앞 여섯 줄), `targets`는 이전에 보낸 곳과 그 글. 매핑이 아니라 진행 수 · Excel에는 없고, 그 문단을 새로 보내거나 비우면 사라진다.
- **Target removed**(D25, `mapping_rules.find_target_removal` 하나): To-be 문서를 지우거나 다시 읽거나 As-is로 옮기면(`DELETE /documents/{id}` · `POST /documents/{id}/reread` · `POST /documents/{id}/side-answer` `move`) 함께 지운 매핑의 As-is 대상(`[종류, id]`)과 문서 이름이 그 `document.delete` · `document.reread` · `document.side_answer` 기록의 `removed_sources` · `document_name`에 남는다(As-is 문서에는 없다). 읽을 때(`GET /mappings` · 저장 · 되돌리기 응답의 `paragraphs`) 문단이 할 일(`unassigned` · `partial`)이고 그 문단에 닿는 대상(문단 · 그 문서 · 그 안 줄) 가운데 지우기로 행을 잃은 뒤 매핑 쓰기(`mappings.save` · `mappings.undo` — set · add · clear · 되돌리기 모두)가 그 대상을 한 번도 건드리지 않은(지금 행도 없는) 것이 있으면 가장 나중의 지우기를 `target_removed`로 싣는다. 새로 보내면 사라지고, 그 뒤 Clear하거나 되돌려 할 일로 돌아가도 옛 까닭은 다시 뜨지 않는다. 열쇠 단위라 문서째 대상을 다시 보냈다 비워도 그 문서의 다른 묶음에는 옛 까닭이 붙지 않고, 손대지 않은 묶음 · 줄 자신의 대상이 잃은 까닭은 남는다. 다른 묶음의 저장은 까닭을 끝내지 않는다. 묶음을 지우면 기록도 함께 지워진다. 저장하는 값은 기록뿐이다(스키마 · 기존 행 그대로).

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin` 포함) | — |
| 409 | `revision_conflict` | 요청의 `revision`이 지금과 다름 — 화면은 다시 읽고 이어 보낸다 | `conflicts[…]` |
| 422 | `target_paragraph_not_in_bundle` | 대상 문단이 이 묶음의 읽은 To-be 문서 문단이 아님(As-is 문단 포함) — 화면은 문단을 다시 읽는다 | `paragraph_ids` |
| 422 | `target_paragraph_required` | `paragraph` · `line`인데 `id`가 없거나 `deleted`인데 있음 | `kind` |
| 422 | `target_line_not_in_bundle` | 대상 줄이 이 묶음의 읽은 To-be 문서 줄이 아님(As-is 줄 포함) — 화면은 문단을 다시 읽는다 | `line_ids` |
| 422 | `mark_not_tobe` | `mark`의 문단이 이 묶음의 읽은 To-be 문단이 아니다 | `paragraph_ids` |
| 422 | `mark_nothing` | 싣거나 뺄 것이 없는 문단(맞는 As-is 찾기에서는 남은 것이 아닌 문단) — 세지 않는 문단(WI 앞부분 · 제목만) · 새 줄이 없는 받은 문단 | `paragraph_ids` |
| 422 | `target_line_hidden` | 대상 줄이 숨은 줄(숨기면 매핑을 지우므로 숨은 줄로는 보내지 않는다) | `line_ids` |
| 422 | `target_line_not_pickable` | 대상 줄을 고를 수 없음 — 내용 줄도(`is_content`) 오브젝트 시작 줄도(`object.can_pick`) 아님(빈 줄 · 목차 등) | `line_ids` |
| 422 | `source_not_in_bundle` | As-is 대상이 이 묶음의 읽힌 As-is 문서 것이 아님 | `kind`, `ids` |
| 422 | `delete_with_target` | `deleted` · `na`가 다른 대상과 함께 있음(`set`의 목록, `add`로 섞임) | — |
| 404 | `mapping_not_found` | `edit`의 행이 이 묶음에 없음 | `mapping_ids` |
| 409 | `undo_conflict` | 되돌릴 저장 뒤에 그 대상이 바뀜, 또는 되살릴 행의 To-be 문단 · As-is 대상이 지워짐 | `event_id` |
| 422 | `nothing_to_undo` | 되돌릴 내 저장이 없음 | — |
| 422 | `row_not_editable` | 문서째 매핑뿐인 카드를 고치려 함 | `mapping_ids` |
| 422 | `change_summary_same` | 같은 글인 행에 비교 글을 넣음, Deleted · 미배정 행에 Change summary를 씀 | — |
| 422 | `change_summary_no_text` | AI에 물을 글이 없는 행에 AI 글을 청함 | — |
| 404 | `fill_nothing` | 바뀌지 않은 행 채우기에 빈 칸이 없음 | — |
| 503 | `ai_off` | AI가 꺼져 있음 | — |
| 404 | `phrase_not_found` | 없는 문구 | — |
| 409 | `phrase_exists` | 같은 칸에 이미 있는 글 | `phrase_id` |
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

구성원(owner · editor)과 `bundle.view`만 연다 — 아니면 있는 묶음도 404 `bundle_not_found`(`bundle.admin`만으로는 열지 않는다, 원문 글이 실린다). 미리보기의 시트는 셋이다: `Restructuring`(9열 — `sheet_model.R_HEADERS`) · `Documents` · `Info`. 파일은 문서 정보를 첫 시트 위에 얹어 시트 둘이다(아래 `export.xlsx`, 사용자 결정 2026-12-30). 행 짓기는 `app/sop/export_rows.py`(순수)이고 물려받기 · 문단 상태는 매핑 판정(`resolve_targets` · `read_paragraph_state`)을 그대로 쓴다.

- **한 행 = As-is 문단 하나의 구간 하나**(사용자 결정 2026-12-30): 묶음의 `row_layout`이 `one`(처음 값)이면 그 구간이 간 To-be를 한 행에 모으고, `each`면 대상 문단마다 한 행이다(아래 설명의 "대상 문단 하나에 한 행"). Deleted는 늘 제 행이다. 한 행에 모으면 Step No.들이 똑같은 문서끼리 묶어 문서는 한 줄에 하나 · Step No.는 쉼표로 잇고, 묶음이 둘 이상이면 Excel의 세 칸에 같은 번호 표시(`①` `②`)를 달고 줄 수를 맞춘다(`row_targets.format_target_cells`). 칸은 병합하지 않는다. 두 글 칸은 그 카드들의 다른 글을 줄바꿈으로 잇고, 써야 하는 칸(`missing_cols`)은 이은 글이 비었을 때다. 문단 안 보이는 내용 줄(`paragraphs.is_content_line` — 숨은 줄 제외, 그림 · 캡션 · 표 자리 줄은 오브젝트 문단에서만 내용)을 차례로 보며 풀이(대상 집합)가 같은 줄끼리 이어진 구간으로 나누고, 구간마다 **대상 문단** 하나에 한 행(`position` 차례 — 한 구간이 문단 둘로 가면 두 행이고, 1차 G1의 "같은 섹션의 묶음은 한 행 `I, J (Chapter 3)`"은 없어졌다). 대상이 없는 구간은 To-be 칸이 빈 한 행. 보이는 내용 줄이 없는 문단(숨은 문단 · 그림 · 캡션만)은 행이 없다. As-is 문서 차례는 문서 번호(없으면 파일 이름에서 확장자를 뗀 것)의 자연 차례, 같으면 올린 차례.
- **칸**: `SOP No.` 문서 번호 · `Ver.` · `Step No.` As-is 문단 label(번호 없는 문단은 빈칸) · `Simple Description` 그 구간 첫 줄(번호 뗌, 글 속 아이콘 자리에 묶음 · 사전 이름 `[이름]`, 없으면 `[icon]`, 줄이지 않는다 — 사용자 결정 2026-12-15) · `Doc No.` To-be 문서 번호 · `Deleted` · `Title` To-be 문서 제목(삭제는 빈칸 — 숨긴 문단(범위 밖)은 행이 없다) · `Step No.` `export_rows.format_step_no(paragraph, preceding)`(조항 `6.1.2` · Chapter `Chapter 3` · 단계 `Chapter 2, 2.1` · 부록 · 부분 제목은 label 그대로, 글자 `B (Chapter 2, 2.1)` · 줄 앞 번호 `1 (6.1.2)`는 가장 가까운 윗 번호 문단을 괄호에, **번호 없는 To-be 문단은 가장 가까운 윗 번호 문단의 Step No.**(같은 번호가 두 행에 나올 수 있다 — 위에 번호 문단이 없으면 대표 줄 제목), 사용자 결정 2026-12-10). **줄 대상**은 같은 To-be 문단의 줄끼리 한 행(첫 등장 차례, 줄은 문서 차례 — 다른 문단의 줄 · 문단 대상은 따로 행)이고 `export_rows.format_line_step_no`로 번호 있는 줄의 표지를 쉼표로 이은 뒤 문단의 자리를 쉼표 꼴로 괄호에(`1), 2) (B, Chapter 2, 2.1)`, 표지가 없으면 문단의 Step No. — 사용자 결정 2026-12-10). 다른 To-be 줄로 간 As-is 줄은 다른 구간이다 · `Deleted` · `Change summary` **사람이 넣은 글**(사용자 결정 2026-12-11 — 저절로 채우지 않는다): 그 행을 덮는 매핑 행들의 다른 글을 줄바꿈으로 잇는다(카드의 `change_summary`와 같다). To-be마다 글이 다르면 줄마다 견주어, 모두에 있는 줄은 맨 위에 한 번, 나머지 줄은 뒤에 ` (Step No.)`를 붙인다(아래 `mixed_cols`, Justification도 같다). 비교에서 넣고 고치지 않은 글만 서식이 있다(빠진 글 빨강 취소선 · 더한 글 초록). 바뀐 행인데 넣은 글이 없으면 빈칸이고 남은 일 `changedNoSummary`로 센다. 넣는 비교 글은 `change_summary.build_change_segments`(바뀐 문단만, 문단마다 바뀐 곳 앞뒤 두 낱말만 남기고 `…`, 범위 밖 To-be 줄은 싣지 않는다). 같음 · Deleted · 미배정 행도 빈칸. 32,767자(UTF-16)에서 자르고 `…` · `Justification` 행의 사람 사유만 — 그 매핑 행들의 `justification_extra` 빈칸 아닌 글을 줄 차례로, 같은 글은 한 번, 줄바꿈으로 잇는다(묶음 사유는 넣지 않는다 — `Info`에만). As-is 문서 차례는 자연 차례(숫자 덩어리는 수로 — `SOP-9` < `SOP-10`)이고 `Documents` 시트도 같다. 시스템 값(머리 · `Deleted` · 경고 말)은 영어 한 벌, 내용 글만 출력 언어다. 평문 칸이 Excel 칸 한계(32,767 UTF-16)를 넘으면 줄임표 없이 한계까지 싣고(`sheet_model.make_row`) 칸에 `over_limit` — 파일은 그 칸에 경고 바탕(`excel_export.OVER_LIMIT_COLOR`), 미리보기 행은 `over_limit: [칸 자리]`(없으면 키째 뺀다)를 싣고 화면이 같은 바탕을 칠한다(사용자 결정 2026-12-15).

`GET /api/bundles/{id}/export/preview?app_version=&around_paragraph=&only_missing=&keep_card=` → 200

```json
{
  "file_name": "Restructuring_20261204-0930_SYNTHETIC Balance restructuring.xlsx",
  "revision": 12, "row_layout": "one", "steps": {"total": 31, "changes": [0, 22, 27, 27]}, "fillable": {"rows": 3, "change_summary": 3, "justification": 1},
  "missing": {"change_summary": 4, "justification": 9, "locked_rows": 1},
  "remaining": 6,
  "unresolved": [
    {"key": "unassignedParagraphs", "count": 5, "href": "/bundles/4/assign?paragraph=812", "notice": false, "paragraphs_truncated": false,
     "paragraphs": [{"paragraph_id": 812, "position": 3, "label": "7.5", "doc_no": "SOP-QA-0101", "title": "Record the result."}]},
    {"key": "partialParagraphs", "count": 1, "href": "/bundles/4/assign?paragraph=815", "notice": false},
    {"key": "failedDocuments", "count": 0, "href": "/bundles/4", "notice": false},
    {"key": "changedNoJustification", "count": 2, "href": "/bundles/4/assign?paragraph=820", "notice": false},
    {"key": "trackedChanges", "count": 1, "href": "/bundles/4", "notice": true}
  ],
  "sheets": [
    {
      "name": "Restructuring",
      "headers": ["SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"],
      "rows": [
        {"cells": ["SOP-QA-0101", "3", "7.5", "Record the result.", "WI-QA-0201", "Balance", "Chapter 2, 2.1", "Record the result in the logbook.", "…"],
         "meta": {"paragraph_id": 812, "mapping_id": 40, "card_id": 40, "card_ids": [40],
                  "groups": [{"docs": [{"document_id": 7, "doc_no": "WI-QA-0201", "title": "Balance"}], "steps": [{"text": "Chapter 2, 2.1", "paragraph_ids": [901], "places": [{"card_id": 40, "document_id": 7, "levels": ["Chapter 2, 2.1", "2.1", "Chapter 2"], "level": 0, "rules": [0, 1, 1, 2]}]}]}],
                  "edit_cols": [7, 8], "fill_cols": [], "missing_cols": [], "shared_cols": []},
         "segments": {"7": [{"kind": "same", "text": "Record the result "}, {"kind": "add", "text": "in the logbook"}, {"kind": "same", "text": "."}]}}
      ],
      "total": 1466,
      "widths": [64, 34, 76, 330, 72, 120, 92, 110, 170],
      "bands": [{"label": "As-is", "span": 4, "tone": "asis"}, {"label": "To-be", "span": 5, "tone": "tobe"}],
      "column_keys": ["sop_no", "version", "step_no", "description", "doc_no", "title", "to_step_no", "change", "justification"],
      "divider_cols": [3, 4, 6],
      "file_widths": [14, 8, 16, 44, 16, 32, 34, 26, 40]
    }
  ]
}
```

- `segments`(서식 있는 칸이 있는 행만 — 없으면 키째 빠진다): 칸 자리(`cells` 0부터 — JSON 열쇠는 글) → `{kind: "same" | "del" | "add"; text: string}[]`. 지금은 Change summary 칸(7)만 싣는다. 비교에서 넣고 고치지 않은 글이 든 행에만 있다. 그 칸의 `cells` 글은 조각 글을 이은 것과 같고(나뉜 칸의 이름은 `same` 조각), 파일의 서식 있는 글(빠짐 빨강 취소선 `FFD93025` · 더함 초록 `FF188038`)과 같은 조각이다 — 화면은 계산하지 않고 이 조각을 같은 색으로 그린다(G15).
- `rows`는 머리 줄 없이 시트마다 앞 500행(`MAX_PREVIEW_ROWS`), `total`은 파일의 자료 행 수다. `meta`(Restructuring 행만, 나머지 시트는 `null`)는 화면만 읽는다: `paragraph_id`는 As-is 문단 — **To-be에만 있는 행**(새로 더함)은 `null`이고 `tobe_paragraph_id`가 그 To-be 문단이다(As-is가 있는 행은 `null`), `mapping_id`는 그 행의 대상을 준 매핑 행(미배정은 `null`), `shared_cols`는 같은 As-is 문단의 윗행과 같은 칸(1 · 2 · 3 · 4 · 9번째 열 가운데, `cells` 자리 0부터) — 화면이 흐리게 그린다. 파일에는 값을 그대로 쓴다. `card_id`는 `edit_row`에 실을 매핑 행(고칠 수 없는 행은 `null`), `card_ids`는 한 행에 모인 카드 전부(`card_id`가 첫째 — 글을 쓰면 나머지를 `also_ids`로 함께 보낸다), `groups`는 To-be 세 칸의 묶음(화면은 `cells`의 글 대신 이것을 그린다 — 미배정 · Deleted는 없다. 묶음의 Step No.마다 `places` — 그 글을 쓰는 곳들: `card_id`(문서째 보낸 곳은 `null`, 바꿀 수 없다) · `levels` 전체부터 맨 위까지의 글 · `level` 지금 단계 · `rules` 규칙 `full` · `number` · `up` · `top` 차례로 설 단계(`up`은 지금 단계에서 하나 위)), `edit_cols`는 고칠 수 있는 칸(7 · 8), `fill_cols`는 바뀌지 않은 행 채우기가 채울 빈 칸, `missing_cols`는 바뀐 행인데 비어 써야 하는 칸(7 · 8 — 남은 일 `changedNoSummary` · `changedNoJustification`과 같은 기준, 고칠 수 없는 행은 `[]`)이다. `mixed_cols`는 한 행에 모인 To-be마다 글이 다른 칸(7 · 8, 없으면 키가 없다) — 앞뒤 공백을 뗀 글로 견주고, 쓴 곳과 빈 곳이 섞인 것도 다른 것이다(사용자 결정 2026-12-31). 이런 칸이 있는 행은 `groups`가 **To-be 한 곳마다 하나**(To-be 차례)이고 `places`가 길이 · 차례를 맞춰 따라간다 — `{card_id(문서째 보낸 곳은 null), texts: {"7": 그 곳의 원문}, segments?: {"7": 조각}}`, 나뉜 칸만 싣는다(없으면 `places` 키가 없다). 화면은 그 칸을 줄마다 `places`의 글로 그리고, 그 줄에서 고치면 그 곳의 `card_id` 하나로 `edit_row`를 보낸다. 이때 `cells`의 글은 파일에 적히는 글 그대로 — 줄바꿈으로 나눈 줄마다 견주어 모든 곳에 있는 줄은 맨 위에 한 번만, 나머지는 `줄 (Step No.)`(여러 곳이면 `(1, 2)`)로 To-be 차례에 이은 것이라 **저장할 글로 쓰지 않는다**. 앞 번호는 빼고 견주고 모든 줄이 번호 글이면 다시 매기며, 조각이 있는 비교 글은 통째로 견준다(사용자 결정 2026-12-31). 이름은 화면의 Step No.이고, 같은 문서에서 겹치면 줄여 쓰기 전 번호, 다른 문서와 겹치면 그 행의 이름이 모두 문서 번호다(그 문서가 여러 곳이면 번호까지 — `row_targets.label_places`). `missing`은 그 칸의 수를 파일 전체에서 센 것이고 `locked_rows`는 써야 하지만 표에서 고칠 수 없는 행(문서째 보낸 행) 수다. `steps`는 파일 전체의 Step No. 필 수와 규칙마다 글이 바뀔 필 수다. `fillable`은 그 행 · 칸의 수를 파일 전체에서 센 것, `revision`은 두 쓰기에 싣는 값이다.
- `divider_cols`는 왼쪽에 세로줄을 긋는 열(`cells` 자리 0부터 — 첫 Step No. 뒤 · To-be 앞 · 둘째 Step No. 앞)이고 파일도 같은 자리에 긋는다.
- `file_widths`는 받는 파일의 칸 폭(Excel 글자 수, 열마다)이다 — `widths`가 화면 비율인 시트(Restructuring)만 싣고, 나머지는 `widths`가 곧 파일의 폭이라 키가 없다. 화면의 **Excel look** 창이 이 폭과 `cells` · `segments`를 그대로 그린다(v2.6.58).
- **남은 일(`unresolved`)**: 항목마다 수와 그 자리로 가는 앱 주소(`href`, 없으면 `null`)와 `paragraphs`(문단 단위 항목 — `unassignedParagraphs` · `partialParagraphs` · `orderBreaks` · `changedNoJustification` · `changedNoSummary` — 만 채운다. 그 As-is 문단들을 Excel 차례로 앞 200개까지: `paragraph_id` · `position`(Excel 차례 0부터 — 여러 항목에 든 문단을 화면이 한 줄로 합친다) · `label` 문단 번호 글 · `doc_no` · `title` Assign 문단 행과 같은 대표 줄 글(번호를 뺀 글, `paragraph_store.ParagraphView.title`) 160자까지. 상한에서 잘렸으면 `paragraphs_truncated: true`(화면은 이 값만 본다). `changedNoJustification`은 문단 · 줄 자신의 매핑 행이 덮는 행의 문단만 — 문서째 행만 덮는 행은 수에만 든다. 다른 항목은 `[]`). 화면은 Export 남은 일을 문단마다 줄로 그린다(U13). 어느 것도 받기를 막지 않는다. 지금 항목은 미배정 문단 · 일부만 배정한 문단(Go = 배정 화면 `?paragraph=<Excel 차례의 첫 문단>`), 싣지도 빼지도 않은 To-be에만 있는 문단(`tobeOnly`, Go = `/assign?tab=new`), 거절 · 실패 문서, 바뀐 행인데 Justification 칸이 빈 Restructuring 행(`changedNoJustification`)과 Change summary가 빈 행(`changedNoSummary` — 사용자 결정 2026-12-11, 같은 꼴. 칸과 같은 기준: 그 행을 덮는 매핑 행 가운데 하나라도 바뀜이고 그 행들의 사유를 모은 글이 비었나 — `export_rows.RowSource.lacks_justification`, 판정 `unchanged_rules.is_changed_without_justification`. 수는 Excel 행 수(문서째 행만 덮는 행까지), 실은 To-be 행(`added`)도 함께 센다. 문단 줄 · Go는 문단 · 줄 자신의 매핑 행이 덮는 행의 문단이고, 그런 문단이 없이 실은 행만 남았으면 Go = `/assign?tab=decided`(New 탭의 정한 것), 그것도 없으면 `null`), 변경 추적을 수락한 문서(`notice: true` — 알림만), 공장 없는 As-is(`undecidedPlants`, N07), 옛 꼴 점수인데 To-be로 둔 문서(`oldFormatTobe`, N05 — `template_rules.is_old_format`), 이름 없는 아이콘 종류(`unnamedIcons`, N06 — `href: null`, 화면이 아이콘 이름 창을 연다. 페이지는 없다(2026-12-11)), 번호가 튄 As-is 문단(`orderBreaks` — `paragraphs.find_label_breaks`, 짚기만 하고 끄는 길은 없다. 숨은 문단은 빠진다. Go = 배정 화면 `?paragraph=<첫 자리의 문단>`). 0인 항목도 싣는다(화면이 ✓로 접는다). `remaining`은 `notice`가 아닌 항목 수의 합이다.
- `around_paragraph`(선택, As-is 문단 id ≥ 1 — 배정 화면 바닥 시트 D23)이면 시트마다 `rows`가 앞 500행 대신 그 문단의 첫 행(`meta.paragraph_id`)을 가운데로 한 500행 창이다(`sheet_model.limit_window`). `total`은 그대로 파일의 자료 행 수, 응답 꼴은 같다. 그 문단의 행이 없는 시트(`Documents` · `Info`)와 이 묶음에 없는 id는 앞에서부터 — 인자 없는 응답과 같다. 숫자가 아니거나 0 이하면 422.
- `only_missing=true`이면 첫 시트의 `rows` · `total`이 `missing_cols`가 있는 행만이고(그 안에서 앞 500행), `keep_card`(여러 번, 100개까지)로 준 `card_id`의 행은 이미 채웠어도 남긴다 — 화면의 "빈 칸만"이 500행 넘는 묶음에서 방금 쓴 행을 잃지 않게. `missing` · `fillable` · 남은 일은 그대로 파일 전체의 수다.
- `app_version`(선택, `^[0-9A-Za-z.+-]*$` 20자까지)은 화면 빌드의 앱 버전이다 — backend는 버전을 모르므로 화면이 실어 `Info`에 적는다. 다른 꼴이면 422.

`PUT /api/bundles/{id}/export/layout` `{row_layout: "one" | "each"}` → 200 같은 꼴. 구성원(owner · editor)만. 표와 Excel의 행 묶기만 바꾼다 — 매핑과 글은 그대로라 `revision`도 되돌리기 기록도 없다.

`GET /api/bundles/{id}/export.xlsx?app_version=` → 200 `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="…"; filename*=UTF-8''…` — 이름은 `Restructuring_<KST yyyymmdd-HHmm>_<묶음 제목>.xlsx`(`excel_export.build_result_file_name` — 파일 이름에 못 쓰는 글자는 `_`, 150자까지, 제목이 비면 시각까지). 응답 머리 `X-Bundle-Revision`(정수) · `X-Row-Layout`(`one` | `each`)은 파일을 지은 장면의 값이다(파일과 같은 읽기) — 화면이 보이는 표의 `revision` · `row_layout`과 견줘 다르면 표를 다시 읽는다. 행 묶기는 `revision`을 올리지 않아 둘 다 본다.

- **파일의 짜임**(`export_layout.py`, 사용자 결정 2026-12-30): 시트는 `Restructuring` · `Info` 둘이다. `Restructuring`은 위에 묶음 제목 · 한 줄(코드 · 시각 · 사람) · 소제목 `Documents` · 읽은 문서(As-is는 왼쪽 네 열, To-be는 오른쪽 다섯 열에 나란히 — 번호 없는 문서는 제목 칸에 파일 이름), 빈 줄, 소제목 `Restructuring`, 그 아래 결과표다. 결과표의 머리 줄까지 고정하고 문서 줄은 왼쪽 +/−로 접는다(문서 줄이 8줄보다 길면 접은 채 — 접힌 줄은 인쇄에도 나오지 않는다). `Info` 끝에 문서마다의 표(`Doc No.` · `Title` · `Side` · `Ver.` · `Kind` · `Template score` · `Plants` · `Instruments` · `Warnings`)가 붙는다.
- **인쇄**: 두 시트 모두 A4 가로 · 폭 한 쪽 맞춤 · 바닥글에 묶음과 쪽 번호, `Restructuring`은 쪽마다 결과표의 머리 줄을 되풀이한다.

- 결과표의 머리 한 줄은 굵게, 자동 거름은 그 줄에 건다. 열 폭은 `R_COLUMN_WIDTHS`. 모든 글 칸은 `excel_export.write_text_cell`(`=` · `+` · `-` · `@`로 시작해도 글), Change summary 칸은 `write_rich_cell`(openpyxl `CellRichText` — 조각마다 글꼴, 같은 규칙).
- `Documents`(미리보기): `Side` · `Doc No.` · `Ver.` · `Title` · `Kind` · `Template score` · `Warnings` · `Plants` · `Instruments` — 읽은 문서를 As-is 다음 To-be로. 경고는 영어 짧은 말을 ` · `로(`Tracked changes accepted (7)` · `Other language only` · `Check section numbers` · `Repeated section numbers` · `No sections found` · `Old format kept as To-be` — 옛 꼴 점수의 To-be, 점수로 붙인다). `Template score`는 To-be에만(N05, 없으면 빈칸), 공장 · 기기(N07)는 값 이름을 `; `로.
- `Info`: `Item` · `Value` — 묶음 코드 · 제목 · 출력 언어 · `Bundle note`(묶음 메모 — `default_justification`) · 내보낸 시각(KST) · 내보낸 사람(loginId) · 앱 버전 · `Paragraphs`(보이는 내용 줄이 있는 As-is 문단) · 상태별 문단 수 · `Deleted` 행 수 · `To-be only rows`(As-is 네 칸이 `-`인 행) · `Changed rows`(바뀐 Restructuring 행 — To-be에만 있는 행도 든다) · `Changed rows without justification`(그 가운데 Justification 칸이 빈 행 — 남은 일과 같은 수) · `Unnamed icons`(이름 없는 아이콘 종류 수, N06).
- 받기는 `bundle_events`에 `export` 한 줄(`{rows, file_name}`)을 남긴다. 묶음을 바꾸지 않으므로 `revision`은 그대로다.

## 7. 문단 추천 — `POST /api/bundles/{id}/recommendations`

구성원(owner · editor)만 — 아니면 있는 묶음도 404 `bundle_not_found`(`bundle.admin` · `bundle.view` 포함 — 묻는 것이 AI 작업을 쌓는다). 매핑에는 쓰지 않는다 — revision을 받지도 올리지도 않는다. 사람이 후보를 누르면 매핑 저장(5절)에 `origin`을 실어 보낸다: 근거에 `ai`가 있으면 `"ai"`, 글자 겹침 · 앞 문단뿐이면 `"recommended"`, 나무에서 고른 것은 `"human"`(N12-R8). 후보는 보이는 To-be 문단 전부다(한 문단 모델 §7 — 단계 · 글자 행 · 조항 모두, 줄이 모두 숨은 문단은 빠진다).

```ts
// 요청 — 화면은 보이는 As-is 문단(과 고른 문단)만 100개씩 묻는다
{
  paragraph_ids: number[] /* As-is 문단 id, 0~100 */,
  tobe_doc_ids?: number[] /* 사람이 고른 To-be 문서 거름, 0~200, 비면 거르지 않음 */,
  focus_paragraph_id?: number /* 사람이 고른 문단 — AI 작업을 쌓을 때 그 문단이 든 덩이를 앞 순위로(N12-R6). 후보에는 영향 없음 */,
  asked_paragraph_id?: number /* 이미 보낸 문단인데 사람이 Get suggestions를 눌렀다 — 그 문단(고른 줄이면 그 줄)도 AI에 묻는다(사용자 요청 2026-12-16) */,
  line_pick?: { paragraph_id: number; line_ids: number[] /* 1~2000 */ } /* 문단 안에서 고른 줄(사용자 결정 2026-12-14) — 그 줄 글로만 낸 항목 하나를 items 끝에 더한다 */,
  model?: string /* 사람이 고른 AI 순위 모델 선택자(7.7) — 이번에 쌓는 작업에만 싣는다. 꺼졌거나 env가 모르면 거절하지 않고 지정 모델로 쌓는다 — 저절로 묻는 읽기라 탭에 기억한 낡은 선택이 글자 후보까지 막지 않게(AI 순위가 꺼져 있으면 보지 않는다) */
}
// 응답 200
{
  items: {
    paragraph_id: number;              // As-is 문단
    line_ids: number[];                // line_pick으로 낸 항목이면 그 문단의 고른 줄(문서 차례), 문단 전체 항목은 []
    candidates: { paragraph_id: number; basis: ("text" | "prev" | "ai")[]; reason_line_ids: number[]; can_send_lines: boolean; reason_by_ai: boolean }[];   // 후보 = To-be 문단, reason_line_ids = 근거 줄 · can_send_lines = 줄 보내기(아래)
    deleted_hint: boolean;             // AI가 이 문단은 삭제될 듯하다고 했다(N12-R7) — 화면은 Deleted? 칩만, 사람이 눌러야 삭제
    ai_pending: boolean;               // 이 문단의 AI 순위 작업이 대기 · 실행 중(이번 요청이 쌓은 것 포함, P4) — 화면은 답이 올 때까지 글 추천 대신 기다림
    ai_stale: boolean;                 // 합친 AI 순위가 받아 둔 옛 답이다(아래 "받아 둔 옛 답") — ai_pending은 false, 새 답은 뒤에서 다시 묻는다
    ai_model: string;                  // 합친 AI 순위 · Deleted?를 낸 모델 선택자 — AI가 보탠 것이 없으면 ""
    ai_switched_from: string;          // 먼저 불렀지만 답하지 못해 ai_model이 대신 순위를 매겼다(7.7 자동 전환) — 넘기지 않았으면 ""
  }[];
  axis_relaxed: boolean;               // 공장 · 기기 거름(N07)에 남는 후보가 없어 거름을 풀었다
  ai: { state: "off" | "pending" | "ready" | "failed" };   // AI 보조 순위(N12-R6) — 켜진 모델이 하나도 없으면 off(작업을 쌓지 않는다)
}
```

- **고른 줄(`line_pick`, 사용자 결정 2026-12-14)**: 화면은 문단 안에서 줄을 골랐으면(두 번 누르기 · Shift) 그 문단의 보낼 줄만 따로 묻는다(`paragraph_ids: []`). 항목의 점수 글 · 후보 · AI 입력이 그 줄로만 지어진다(대표 줄은 고른 첫 내용 줄, 앞 문단 가산 `prev`는 문단과 같다). 그 문단의 줄이 아닌 id는 버리고, 남는 것이 없거나 문단이 이 묶음의 읽힌 As-is 것이 아니면 항목이 없다. 고른 줄이 그 문단의 내용 줄을 모두 덮으면 문단 전체와 같은 입력이다(같은 AI 제안 · 같은 작업). AI 순위는 고른 줄 어느 것도 대상이 없을 때(자기 행 · 물려받은 문단 · 문서 행 모두) 묻고, 그 줄만 든 작업 하나를 사람 순위로 쌓는다(`payload.line_ids` · `line_key` — 줄 id 차례 목록의 sha256). 제안은 `ai_suggestions`의 (문단, `line_key`) 한 행이라 문단 전체 제안과 따로 남는다(0029). 대기 · 실행 · 실패 판정도 같은 `line_key`의 작업끼리만 본다. 줄 고름은 지금 고른 것만 쓸모가 있어, 새 줄 작업을 쌓을 때 그 사람이 이 묶음에 쌓아 둔 아직 돌지 않은 다른 줄 작업은 `cancelled`로 거두고(한 사람 · 한 묶음에 대기 하나 — 사람이 AI 작업 목록에서 청한 다시 하기 `payload.retry_of`는 거두지 않는다), 줄 제안은 문단마다 최근 20개만 남긴다(`MAX_LINE_SUGGESTIONS`).
- `items`는 요청 차례가 아니라 As-is 문서 · 문단 차례다(고른 줄 항목은 맨 끝). 이 묶음의 읽힌 As-is 문서 것이 아닌 `paragraph_id`는 빠진다(거절하지 않는다 — 조작 · 다시 읽기로 지워진 문단). 101개 이상 · 모르는 칸은 422.
- `candidates`는 위 셋까지, **차례가 순위다 — 점수 · 순위 숫자 · 다른 묶음 글 · 예시 글 · AI의 설명 글은 싣지 않는다**(G8 · D5). 근거: `text` 글자가 겹친다(3-gram TF-IDF 코사인, 대표 줄은 두 번), `prev` 같은 As-is 문서에서 가장 가까운 앞 문단(내용 줄이 있고 사람이 확정한)이 간 마지막 To-be 문단(최고점의 0.3을 더함 — 섹션으로 올리지 않고 그 문단 그대로), `ai` 사내 모델이 매긴 순위(N12). 글이 전혀 겹치지 않는 문단은 내지 않는다 — 후보가 없으면 빈 목록.
- 후보는 묶음 To-be 문서의 보이는 문단(줄이 하나라도 보이는 `doc_paragraphs`) 전부다 — 점수 글 = 대표 줄(보이는 첫 내용 줄) 두 번 + 그 문단의 보이는 내용 줄, As-is 쪽도 같은 함수다(`section_rank.build_paragraph_score_text`). 후보 문서 = 공장 · 기기 거름(As-is 문서와 공장 · 기기 값이 맞는 To-be 문서 — 한쪽이 비었으면 공통, 남는 것이 없으면 전부 + `axis_relaxed: true`) ∩ `tobe_doc_ids`(이 묶음의 읽은 To-be 문서만, 교집합이 비면 사람이 고른 문서가 이긴다). 사람이 고른 문서에 보이는 문단이 없으면 후보도 없다.
- **Batch가 찾은 곳 먼저**(사용자 요청 2026-12-16): Batch와 같은 판정(`exact_match.find_batch_hints` — 기본 조절값, 뜻 거름 없음, 이미 보낸 문단도 본다)이 찾은 To-be 문단이 후보 문서 안에 있으면 글자 겹침 후보 맨 앞에 선다(셋까지, 근거 `text`). 갈 곳이 여럿이면 그리로 가는 As-is 줄이 많은 곳 먼저, 윗문단과 자손이 함께면 자손 먼저. 글이 똑같은 곳이 하나뿐이면(Batch가 처음 체크해 두는 것) AI 순위와 상관없이 1번이고 `deleted_hint`는 `false`다. AI 프롬프트의 그 후보에는 `match: "same" | "similar"`가 붙는다. 근거 줄은 Batch가 좁힌 To-be 줄이 있으면 그 줄(`can_send_lines: true`), 아니면 그 후보로 가는 As-is 줄만으로 찾는다.
- **근거 줄(`reason_line_ids`, 사용자 결정 2026-12-15 줄 추천 Q1 · Q2 · Q5)**: 후보마다 그 To-be 문단의 보이는 본문 줄(대표 줄 뺌, 숨은 줄 · 내용 줄 아닌 줄 뺌) 가운데 As-is 본문(문단 전체면 대표 줄 뺀 내용 줄 — 한 줄뿐이고 보이는 하위 문단이 없으면 그 줄, 고른 줄이면 그 줄)과 가장 겹친 줄 — 같은 색인의 idf로 줄마다 코사인을 재고, 가장 큰 줄의 붙은 이웃이 그 값의 0.5 이상이면 함께(문서 차례). 대표 줄이 가장 겹쳤거나(제목만 맞음) 가장 큰 값이 0.4(`REASON_MIN_SCORE`) 아래거나 As-is 본문이 없으면 `[]`. 점수는 싣지 않는다 — 줄 id만. 화면은 카드 둘째 줄을 근거 줄로(없으면 첫 본문 줄) 그리고, 가리킨 카드의 근거 줄을 To-be Tree · Preview에서 옅게 짚는다. 판정은 `section_rank.pick_reason_lines` 하나.
- **줄 칸(`can_send_lines`, 사용자 결정 2026-12-15 줄 추천 Q3 B · Q4 A)**: 근거 줄로 보내기를 내놓는가 — 글 문단(표 · 그림 오브젝트 문단은 늘 `false`)이고, 근거 줄이 있고, 그 문단의 보이는 본문 줄(대표 줄 뺌 — 근거 줄을 고른 같은 줄 목록)이 4줄(`LINE_SEND_MIN_BODY`) 이상이고 근거 줄 수가 그 반(`LINE_SEND_MAX_SHARE`) 이하일 때만 `true`. 판정은 `section_rank.can_send_reason_lines` 하나 — 화면은 사본 없이 카드 근거 줄에 올렸을 때 줄 보내기 단추를 띄운다(시안 2, 2026-12-15). 그 단추로 보내면 화면은 근거 줄마다 줄 대상(`{ kind: "line", id }`)을 실어 기존 저장(`POST /mappings`)을 부른다 — 새 엔드포인트 · 새 op 없음.
- 후보 색인은 서버 메모리에 묶음마다 두고, To-be 문서가 더해지거나 지워지거나 구조 조작(`structure_edits` id 목록)이 바뀌거나 줄이 새로 들어오면(줄 id 최댓값) 다음 요청이 다시 짓는다.
- **AI 보조 순위(N12)**: `AI_ENABLED`와 `AI_SECTION_RANK_ENABLED`가 함께 참일 때만 돈다 — 아니면 `ai.state`는 `"off"`이고 작업을 쌓지 않는다.
  - 문단마다 입력 해시(As-is 문단 점수 글 + 글자 겹침 후보 위 8의 (To-be 문단 id, 문단 글 해시) 집합 + 비슷한 확정 매핑 예시 4개의 내용 집합 — 차례 · 예시 id는 넣지 않는다)가 맞는 AI 제안이 있으면 합친다: AI 순위(그 문단 후보 가운데 3개까지)가 먼저(`ai`, 글자 겹침 위 셋에도 있으면 그 `text` · `prev`를 뒤에) → 남은 자리는 글자 겹침 차례(겹친 것은 뺀다) → 모두 셋.
  - 맞는 제안이 없고 미배정(문단 머리에도 그 안 줄에도 확정이 없음 — Split · Partial은 묻지 않는다)이거나 `asked_paragraph_id`이며 글자 겹침 후보가 있는 문단은 이 요청이 AI 작업(`section_rank`)을 쌓는다 — 10개씩 한 작업(`ai_jobs.paragraph_ids`), 한 요청은 한 `request_id`, `focus_paragraph_id`가 든 덩이는 사람 순위 · 나머지는 미리 돌리기 순위(이미 미리 돌리기로 줄 선 focus는 순위를 올린다). 사람 순위는 한 사람 · 한 묶음에 지금 고른 문단의 것 하나만 — focus가 있으면 그 사람이 앞서 고른 문단 때문에 사람 순위에 선 다른 대기 작업(문단 전체)은 미리 돌리기 순위로 내린다(거두지는 않는다, 고른 줄 작업 · 다시 하기는 그대로, 사용자 결정 2026-12-14). 이 요청이 쓰는 것은 작업 행뿐이다. 대기 · 실행 중인 문단은 다시 쌓지 않고, 마지막 작업이 실패한 문단은 5분 뒤에 다시 쌓는다. 예시 색인이 저장으로 낡았으면 이 요청은 지난 색인으로 답하고 뒤에서 다시 짓는다(기다리지 않는다). 화면은 덩이 안에서 커서를 옮겨 그 문단에 0.5초 머물면 그 문단 하나(`paragraph_ids: [id]`, `focus_paragraph_id: id`)를 따로 물어 순위를 올린다(훑으며 지나간 문단은 알리지 않는다). 프롬프트의 데이터 구간은 `examples`와 `paragraphs`(id · 문서 종류 · 글 · 후보), 답은 `{items: [{paragraph_id, ranking, deleted_likely}]}`다.
  - **받아 둔 옛 답**(`items[].ai_stale`, 사용자 결정 2026-12-19): 입력 해시가 맞지 않아도 제안이 선 바탕(`ai_suggestions.basis_hash`, 0033 — As-is 문단 점수 글 + 그 문단이 고를 수 있는 To-be 문서 id + 답이 가리킨 To-be 문단의 (id, 글 해시))이 지금과 같으면 그 제안을 합쳐 보인다 — 앞 문단을 보내면 후보 차례(앞 문단 가산)와 예시가 달라져 해시가 바뀌는데, 그때마다 다시 기다리지 않게. 그 문단은 `ai_pending: false` · `ai_stale: true`이고, 새 답을 받으려 작업은 쌓되 늘 미리 돌리기 순위다(focus여도 — 기다리는 사람이 없다). 그런 문단뿐이면 `ai.state`는 `ready`. As-is 글 · To-be 문서 거름 · 답이 가리킨 To-be 문단(지워짐 · 숨김 · 글 바뀜)이 달라졌거나, `asked_paragraph_id`로 청한 문단이거나, 0033 앞 제안이면 옛 답을 쓰지 않는다(전처럼 기다린다). 작업이 묻는 사이 해시만 바뀐 답도 버리지 않고 물은 때의 해시로 남긴다(다음 요청이 옛 답으로 보인다). 화면은 옛 답을 보이는 문단을 고른 동안 AI 순위가 끝나 다시 받은 답으로 그 문단을 바꿔 그리지 않는다 — 새 답은 그 문단을 떠난 뒤의 다음 받기에 들어온다. 옛 답뿐인 응답은 `ready`라 화면이 저절로 다시 묻지 않으니, 새 답은 대개 다음 저장(revision이 바뀌어 덩이를 다시 받을 때)에 보인다.
  - **줄까지 고르기**(사용자 결정 2026-12-15 줄 추천 Q6 B, `AI_SECTION_RANK_LINES_ENABLED` — 기본 꺼짐, 순위가 돌 때만): 켜면 프롬프트의 후보 가운데 후보 차례로 긴 글 문단(근거 줄과 같은 보이는 본문 줄 목록이 4줄 이상, 표 · 그림 문단 뺌 — `section_rank.has_long_body`) 4개(`AI_LINE_CANDIDATES`)까지 `lines: [{n, text}]`(본문 줄 앞 30줄 · 줄마다 120자)를 싣고, 답 `items[]`에 `line_picks: [{id, lines: [n…]}]`를 더 받는다 — 줄을 실은 후보 · 범위 안 번호만 읽고 나머지는 버린다. 제안 행 `ai_suggestions.line_picks`(0031, 후보 To-be 문단 id → 줄 id)에 남고, 맞는 제안이면 그 후보의 `reason_line_ids`를 AI가 고른 줄(지금도 본문 줄인 것, 문서 차례 — `rank_rules.pick_ai_reason_lines`)이 대신하고 `reason_by_ai: true`, `can_send_lines`는 `can_send_ai_lines`(본문 4줄 이상 · 본문 전부가 아님 — 반 규칙은 없다, AI는 "대부분이면 빈 목록"이라 묻는다)가 정한다. AI가 그 후보에 빈 목록을 냈으면("맞는 줄 없음 · 대부분") 서버 근거 줄을 싣되 `can_send_lines: false`. 남은 줄이 없거나 AI가 그 후보의 줄에 답하지 않았으면 서버 근거 줄 · 줄 칸 그대로(`reason_by_ai: false`). As-is 본문이 없으면(제목뿐인 문단) AI가 골랐어도 `[]`(위 근거 줄과 같다). AI 줄은 서로 떨어져 있을 수 있다 — 화면은 줄 자리를 "줄 2, 7"처럼 실제로 든 줄만 적는다(Batch 줄 좁히기도 같다). 켜고 끄면 입력 해시가 달라져(켬 표시가 해시에 든다 — 끈 채로는 그 앞 해시와 같다) 받아 둔 순위를 다시 묻는다. 응답 꼴은 그대로다.
  - `ai.state`: `pending` 요청한 문단 가운데 작업이 대기 · 실행 중(이번에 쌓은 것 포함) · `failed` 마지막 작업이 실패(5분 안 — 거절(4xx)이 이어지면 60분까지 늘어난다) · `ready` 그 밖(맞는 제안이 있거나 물을 것이 없음). 화면은 `pending`이면 상단 바 AI 작업 목록(7.1절)이 바뀔 때 다시 묻는다. AI가 꺼지거나 실패해도 글자 겹침 후보는 그대로다(G16).
  - `items[].ai_pending`: `ai.state`는 요청한 덩이 전체의 것이라, 문단 하나가 AI 순위를 기다리는지는 이 칸이 말한다 — 이번에 쌓았거나 대기 · 실행 중인 작업에 든 문단만 `true`(맞는 제안이 있거나 · 물을 것이 없거나 · 방금 실패해 기다릴 때인 문단, AI가 꺼졌으면 `false`). 배정 화면은 이 문단을 고른 동안 목록 대신 점 넷과 "AI ranking…"을 보이고 숫자 글쇠 · `Enter` · `Ctrl+Enter`와 보내기 단추를 막는다(사용자 요청 2026-12-05 P4 — 20초가 지나면 글자 추천을 먼저 볼 단추가 뜨고 저절로 바뀌지는 않는다, 사용자 결정 2026-12-16).

## 7.1 AI 작업 목록 — `GET /api/ai/jobs/recent`

로그인한 활성 계정(퇴직 계정 403 `inactive_account`). 내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 AI 작업을 요청(`request_id`)으로 묶어, 최신 요청부터 50개까지(요청을 먼저 고르고 그 요청의 작업을 모두 센다 — 큰 요청이 다른 요청을 목록 밖으로 밀거나 수가 잘리지 않는다). 상단 바 AI 작업 표시가 무엇인가 돌면 3초, 조용하면 30초마다 묻는다. 원문 · 프롬프트 · 제안 내용은 싣지 않는다.

```ts
{
  server_time: string;                 // KST — 화면이 경과 시간을 서버 시계로 잰다
  requests: {
    request_id: string; bundle_id: number; bundle_code: string; bundle_title: string;   // bundle_* — 요청이 처음 쌓은 묶음(대표)
    bundles: number;                   // 든 묶음 수 — 여러 묶음에 걸친 요청도 요청 하나다. 2 이상이면 화면은 대표 묶음 밑이 아니라 "Bundle n개" 머리 아래 한 줄로 둔다
    kind: "section_rank" | "change_summary";   // 화면 이름 i18n ai.kind.<kind> — section_rank "AI rank" · "AI 순위", change_summary "Change summary"(ko도 같다). 목록 한 줄은 그 묶음 배정 화면으로 간다
    total: number;                     // 작업 수
    paragraphs: number;                // 대상 As-is 문단 수
    jobs: { queued: number; running: number; done: number; failed: number; stale: number; cancelled: number };
    error_counts: Record<string, number>;   // 실패 코드 → 수(timeout · server_error · connection · client_error · config · invalid_reply · internal · interrupted)
    background: boolean;               // 모두 미리 돌리기(사람이 고른 묶음이 들지 않음)
    requested_by_me: boolean;
    created_at: string; started_at: string | null; finished_at: string | null;   // finished_at — 돌고 있으면 null
    ahead: number | null;              // 먼저 나갈 대기 작업 수 — 대기 중인 작업이 없으면 null
    model: string;                     // 부른 모델 선택자(7.7) — 그 요청의 마지막 작업에서: 실제로 답한(실패했으면 처음 부른) 모델(payload.called_model), 아직 돌지 않았으면 사람의 선택, 둘 다 없으면(옛 행) 기능의 지금 모델(없으면 "")
    switched_from: string;             // 답하지 못해(또는 고른 모델이 꺼져 있어) 넘긴 모델(model과 같은 작업에서 읽는다) — 넘기지 않았으면 ""
    tried_models: string[];            // 마지막 실패 작업이 차례로 불러 본 모델 — 없으면 []
    retryable: boolean;                // 아래 POST retry가 받을 요청인가 — 같은 판정(jobs.read_retry_refusal): 든 묶음 모두의 구성원 ∧ 내 요청 ∧ 그 종류의 AI가 켜짐 ∧ 도는 작업 없음 ∧ 아직 다시 하지 않음 ∧ 같은 물음이 다시 쌓이지 않음 ∧ 실패 중 timeout · server_error · connection이 있다
  }[];
}
```

**다시 하기 — `POST /api/ai/jobs/{request_id}/retry`** `{model?}` → `{request_id}`(새 요청). 실패한 내 요청의 다시 해 볼 만한 작업(timeout · server_error · connection — 켜진 모델을 차례로 다 불러 본 뒤의 실패다)만 새 요청 하나에 사람 순위로 쌓는다 — 문단 · 묶음 · 내용은 그대로, `payload.retry_of`(옛 요청)를 더하고 `model`을 주면 `payload.model`만 바꾼다(안 주면 처음 요청의 차례 그대로. 옛 작업이 실행 때 적은 `payload.called_model` · `switched_from` · `tried_models`는 베끼지 않는다). 거절(목록의 `retryable`과 같은 판정): 구성원이 아닌 묶음이 든 요청 · 없는 요청 404 `ai_request_not_found`, 남의 요청 403 `ai_retry_not_yours`, 그 종류의 AI가 꺼졌으면 503 `ai_off`(처음 요청과 같은 문 — Change summary는 `AI_ENABLED`, 섹션 순위는 `AI_ENABLED` ∧ `AI_SECTION_RANK_ENABLED`), 켜진 모델이 하나도 없으면 503 `ai_no_model`(목록의 `retryable`도 거짓), 도는 작업이 있거나 이미 다시 했거나 다시 할 실패가 없거나 Change summary의 같은 물음(묶음 · `input_hash`)이 다른 요청으로 대기 · 실행 중이면(카드에서 다시 물었다) 409 `ai_retry_nothing`. 꺼졌거나 env가 모르는 `model`은 거절하지 않는다 — 돌 때 건너뛰고 다음 모델이 답한다. 화면의 다시 하기 창은 모델을 싣지 않는다(사용자 결정 2026-12-16 — 실패하면 서버가 이미 다른 모델로 넘겨 봤다).

## 7.2 뜻으로 찾기 — `GET /api/bundles/{id}/meaning` · `POST /api/bundles/{id}/meaning-search` · `POST /api/admin/ai/embed-ping`

묶음 구성원만(아니면 404). 배정 화면 찾기 줄의 **Meaning**이 쓴다. 사내 임베딩 서버(`EMBED_*`)가 없거나 답하지 않아도 오류가 아니라 200에 `state`로 온다 — 화면은 그 기능만 끈다(G16).

```ts
type MeaningState = "off"        // 서버 설정 없음
                  | "down"       // 답하지 않음 — 30초 뒤의 물음이 다시 불러 본다
                  | "indexing"   // 줄의 벡터를 만드는 중 — 만든 만큼은 찾는다
                  | "ready";
GET  meaning         → { state, indexed, total }          // 벡터가 있는 글 수 / 글 수(같은 글은 하나). 물으면 모자란 벡터를 뒤에서 만들기 시작한다
POST meaning-search  { text }                             // 1~500자 — 원문일 수 있어 주소가 아니라 본문으로
                     → { state, indexed, total, hits: { line_id, level: "wide" | "normal" | "narrow" }[] }
```

`hits`는 가까운 글부터, `level`은 걸리는 가장 좁은 수준(넓은 수준은 좁은 수준을 품는다). **점수는 싣지 않는다.** 숨은 줄도 오고 화면이 보이는 줄만 쓴다. `embed-ping`(`ai.admin`)은 `{ model, latency_ms }`, 설정이 없으면 503 · 답하지 않으면 502(주소 없이).

## 7.3 사용 현황 — `/api/admin/usage/*`(`system.view`)

`GET /api/admin/usage/recording` · `PUT /api/admin/usage/recording` — 요청 기록 켜고 끄기. 바꾸기는 `permission.manage`도 있어야 한다(없으면 403). 바꾸면 다음 요청부터 바로 적용된다. 늘 남기는 기능(`rules.ALWAYS_RECORDED` — 지금은 덤프 받기 `admin.backup_download`)은 `features`에 없고(스위치가 아니다) 갈래 · 기능 스위치와 상관없이 남는다 — `disabled_features`에 보내면 모르는 키처럼 422.

```json
// PUT 본문
{"disabled_groups": ["read"], "disabled_features": ["original.view"]}
// 응답(GET도 같다)
{"features": [{"key": "mapping.save", "group": "write"}, {"key": "suggest", "group": "read"}],
 "disabled_groups": ["read"], "disabled_features": ["original.view"],
 "off_since": {"group:read": "2026-12-12T10:00:00+09:00", "feature:original.view": "2026-12-12T10:05:00+09:00"},
 "history": [{"at": "2026-12-12T10:05:00+09:00", "by": "dev.admin", "name": "…", "korean_name": "…", "disabled_groups": ["read"], "disabled_features": ["original.view"]}]}
```

`GET /api/admin/usage/summary?days=7|30|90&bundle_id=&login_id=` — Usage 탭 한 번에 그릴 재료(그 밖의 `days`는 422). `bundle_id` · `login_id`는 모든 칸을 그 묶음 · 사람으로 좁힌다.

```json
{"days": 7,
 "kpis": [{"key": "active_users", "value": 12, "previous": 9}, {"key": "mapping_saves", "value": 340, "previous": 280}, …],
 "daily": [{"day": "2026-12-06", "active_users": 0}, …],
 "features": [{"key": "mapping.save", "count": 340, "is_off": false}, {"key": "other", "count": 50, "is_off": false}],
 "people": [{"login_id": "…", "name": "…", "korean_name": "…", "department": "…", "korean_dept": "…", "active_days": 5, "saves": 120, "last_14": [0, 3, …], "last_at": "…+09:00"}],
 "bundles": [{"bundle_id": 3, "title": "…", "is_deleted": false, "is_hidden": false, "people": 4, "writes": 210, "progress": {"paragraphs": 120, "assigned": 80, "split": 2, "partial": 5, "unassigned": 33}}]}
```

KPI 여섯: 활동 사용자(서로 다른 사람) · 매핑 저장(`mapping.save`) · 문서 올림(`document.upload`) · Excel 받기(`export.download`) — 셋은 400 미만만 — · 오류(5xx) · 느림(`ACTIVITY_SLOW_MS` 이상). `previous`는 바로 앞 같은 길이 기간. `daily`는 기간의 모든 날(0 포함), `features`는 많은 순(기능 표에 없는 라우트는 `other`, 꺼진 기능은 0이어도 `is_off: true`로 싣는다), `people`은 사람 없는(401) 줄을 빼고 `last_14`는 오늘까지 14칸, `bundles`는 지운 묶음도 `title: null` · `is_deleted: true` · `progress: null`로 남고, 보는 사람이 구성원도 `bundle.admin` · `bundle.view`도 아닌 묶음은 수만 싣고 `title: null` · `is_hidden: true` · `progress: null`이다(묶음은 구성원에게만 열린다).

`GET /api/admin/usage/requests?kind=error|slow&before=<id>&limit=50`(최대 200, 그 밖 422) — 오류(5xx) · 느린(`ACTIVITY_SLOW_MS` 이상) 요청, 최신순. `[{id, at, method, route, feature, status, duration_ms, login_id, name, request_id}]`. `before`는 앞 쪽 마지막 줄의 `id`(없는 id는 404). `request_id`로 서버 로그(`request_id=…`)를 찾는다.

`GET /api/admin/usage/writes?login_id=&bundle_id=&feature=&before=<key>&limit=50` — 쓰기 기록, 최신순. 줄은 `{key, at, kind: "activity"|"access", login_id, name, feature, route, bundle_id, bundle_title, status, action, detail}`: 활동 줄은 쓰기 기능 · 400 미만(권한 변경 `access.*` 활동 줄은 빼고), 권한 줄(`access` — `action` · `detail`은 옛 권한 기록 그대로)은 보는 사람이 `permission.manage`일 때만, `bundle_id` 거름이 없고 `feature`가 비었거나 `"access"`일 때만 섞인다. `before`는 앞 쪽 마지막 줄의 `key`(`"<시각 ISO>~<kind>~<id>"`, 잘못된 꼴은 422). `bundle_title`은 보는 사람이 열 수 있는 묶음만.

`GET /api/admin/usage/export?kind=daily|people|requests|writes&from=YYYY-MM&to=YYYY-MM` — 달 범위 CSV 받기(`text/csv; charset=utf-8`, UTF-8 BOM — Excel이 한글을 바로 읽는다, `Content-Disposition: attachment; filename="usage-<kind>-<from>_<to>.csv"`). 범위는 KST `[from 1일, to 다음 달 1일)`. `from` · `to`가 `YYYY-MM`(ASCII 숫자 — 전각 숫자는 아니다)이 아니거나, `from > to`, 24달 초과, `to`가 이번 달(KST) 뒤면 422. 머리 줄은 영어 snake_case, 시각은 KST `YYYY-MM-DD HH:MM:SS`, 없는 값은 빈칸. `= + - @` · 탭 · CR로 시작하는 글 칸은 앞에 `'`를 붙인다(Excel 수식 막기). 줄 차례는 kind마다 아래와 같다.

- `daily` — `day, login_id, name, department, feature, requests, errors, slow`(날 · 사람 · 기능 순). 접힌 날(`activity_daily`, `ACTIVITY_KEEP_DAYS`보다 오래된 날)과 원본 날을 함께 — 한 문장으로 읽어 겹쳐 세지 않는다. 사람 없음(401 등)은 `login_id` 빈칸, 기능 없음은 `other`. 오류 = 5xx, 느림 = `ACTIVITY_SLOW_MS` 이상(요약과 같다).
- `people` — `login_id, name, korean_name, department, active_days, requests, mapping_saves, uploads, excel_downloads, errors, slow, last_active`(활동 날 많은 순, 같으면 `login_id`). 사람 없는 줄은 뺀다. `mapping_saves` · `uploads` · `excel_downloads`는 KPI와 같은 `mapping.save` · `document.upload` · `export.download`의 400 미만 — **접힌 날은 400 미만 수가 남지 않아 `requests - errors`(4xx도 성공으로 센다, 근사)**. `last_active`는 범위 안 원본 줄이 있으면 마지막 요청 시각, 모두 접힌 날이면 날짜(`YYYY-MM-DD`)만.
- `requests` — `at, login_id, name, method, route, feature, status, duration_ms, request_id`(시각 · id 순). 원본 줄만 — `ACTIVITY_KEEP_DAYS`보다 오래된 날은 접혀 요청 줄이 없다. `daily` · `requests`의 권한 변경 줄(기능 `access.*`)은 보는 사람이 `permission.manage`일 때만 — `/writes`와 같은 규칙(사람별 `requests` 합계에는 섞여 센다).
- `writes` — `at, login_id, name, kind, feature, action, bundle_id, bundle_title, status`(시각순). `/writes` 목록과 같은 줄 · 같은 규칙: 권한 줄(`kind = access`)은 보는 사람이 `permission.manage`일 때만, `bundle_title`은 보는 사람이 열 수 있는 묶음만(아니면 빈칸).

`GET /api/admin/usage/people/{login_id}` — 사람 창. `{login_id, is_known, name, korean_name, department, korean_dept, dept_path: [루트 → 말단], is_active, mail}`. 직원 표에 없는 아이디는 `is_known=false`에 빈 이름 · 경로(404가 아니다 — 기록에는 남아 있는 사람). `mail`은 env `MAIL_DOMAIN`이 도메인 꼴일 때만 `<login_id>@<domain>`, 아니면 null.

갈래는 `problems`(5xx · 느린 요청 — 켜져 있으면 다른 항목을 꺼도 남는다) · `write` · `read`, 기능 키는 `features`의 것. 모르는 키는 422. `off_since`는 지금 꺼진 항목마다 끊김 없이 꺼져 온 첫 시각, `history`는 오래된 것부터(최대 200줄).

## 7.4 DB 백업 — `/api/admin/backups*`(`backup.manage`, 결정은 제품 명세 §2.3)

db-backup 사이드카가 쓰는 폴더(env `APP_BACKUP_DIR`, 컨테이너 안 `/backups` 읽기 전용)를 읽고, 지금 백업 요청은 `batch_job_runs` 줄로 남긴다.

| 경로 | 응답 |
|---|---|
| `GET /api/admin/backups` | `{state, files: [{name, size, modified_at}], pending, failed}`. `state`: `off`(설정 없음 — 로컬) · `no_sidecar`(`.alive` 없음 — 개발 스택) · `stale`(`.alive`가 120초보다 오래됨) · `ready`. `files`는 이름 `sop-archivist_YYYYMMDD-HHMMSS.dump` 꼴만, 최신 먼저(설정이 있으면 state와 상관없이 보인다). 폴더를 못 읽으면 `stale` · 빈 목록. `pending`: `{stage, since, age_seconds}` — `waiting`(사이드카가 집기 전) · `running`(뜨는 중, 끝나면 null), `age_seconds`는 서버 시계로 잰 요청 뒤 초. `failed`: 가장 최근 `db_backup` 결과가 실패면 `{at, detail}`, 아니면 null |
| `POST /api/admin/backups/run` | 202 `{requested_at}` — `('db_backup', 'requested', 요청자)` 한 줄. 이미 기다리거나 뜨는 중이면 쓰지 않고 그 시각(두 번 눌러도 덤프 하나). `state`가 `ready`가 아니면 409 `{"detail": "backup_unavailable"}`(줄을 쓰지 않는다) |
| `GET /api/admin/backups/{name}` | 덤프 바이트(`application/octet-stream`, attachment). 이름이 꼴 밖이거나 없으면 404 `unknown backup file` |

`GET /api/admin/batch-runs`(`system.view`)는 `requested` · `running` 줄을 내보내지 않는다.

## 7.5 공지 — `/api/notices`(로그인한 누구나) · `/api/admin/notices*`(`notice.manage`, 결정은 제품 명세 §2.3)

게시 중 = `starts_at <= now` 그리고 (`ends_at` 없음 또는 `ends_at >= now`). 날짜는 KST — 시작 00:00:00, 끝 23:59:59. 판정 · 쓰기는 `app/notices.py` 하나.

| 경로 | 응답 |
|---|---|
| `GET /api/notices` | `{notices: [{id, title, body_md, importance, starts_at, ends_at, is_read}], auto_open_id}` — 게시 중만, `starts_at` 최신 먼저. `auto_open_id`: 안 읽은 게시 중 `important` 가운데 가장 최근 것(없으면 null). 사용 현황에 기록하지 않는다 |
| `POST /api/notices/{id}/read` | 204(두 번 와도 줄 하나). 게시 중이 아니거나 없으면 404 `notice not live` |
| `GET /api/admin/notices` | 전부, 최신 먼저: `[{id, title, body_md, importance, status, start_date, end_date, draft_file, read_count, visitor_count, updated_by, updated_at}]`. `status`: `scheduled` · `live` · `ended`. `visitor_count` = 게시 기간 날짜(KST)에 `login_records`가 있는 사람 ∪ 읽은 사람 |
| `POST /api/admin/notices` | 201, 위 꼴 하나. 입력 `{title(1~200자, 앞뒤 공백 뗌), body_md(~20,000자), importance, start_date, end_date \| null, draft_file \| null}` — 글 칸(PATCH도)에 NUL · 짝 없는 서로게이트가 있으면 422 |
| `PATCH /api/admin/notices/{id}` | 보낸 칸만 고친다(`end_date: null` = 끝 없음). 끝 < 시작이면 422 `end_before_start`, 없으면 404. 읽음은 그대로 |
| `DELETE /api/admin/notices/{id}` | 204, 읽음도 지워진다(CASCADE). 없으면 404 |
| `GET /api/admin/notices/drafts` | `[{file, title, posted}]` — 초안 폴더(env `APP_NOTICE_DIR`, 비면 저장소 `docs/notices`)의 `YYYY-MM-DD-<이름>.md`만, 이름 내림차순. `posted`: 그 파일을 `draft_file`로 가진 공지가 있음. 폴더가 없으면 `[]` |
| `GET /api/admin/notices/drafts/{file}` | `{file, title, body_md}` — 첫 `# ` 줄이 제목(본문에서 빠짐), `<!-- -->`는 빠짐. 꼴 밖 · 없음은 404 |

## 7.6 업데이트 기록 — `/api/admin/updates`(`system.view`, 2026-12-12)

CHANGELOG(`CHANGELOG.md` + `docs/history/CHANGELOG-archive.md`, 폴더 env `APP_CHANGELOG_DIR` — 비면 저장소 루트)를 읽을 때 나눈다. 새로 적는 것은 없다 — `/release`가 쓰는 `## vX.Y.Z — 날짜` · `- vX.Y.Z — 날짜: …` · `운영 배포 YYYY-MM-DD` · `**범위**` 줄만 읽는다. 판정은 `app/changelog.py` 하나.

| 메서드 · 경로 | 응답 |
|---|---|
| `GET /api/admin/updates` | `{entries: [{kind, status, version, date, deployed_on, deployed_with, summary, topics, build_count, builds: [{version, date, title, text}]}], production, tagged, dev}` — 번호 최신 먼저. `kind`: `unreleased`(아직 정식 업데이트 전) · `release` · `hotfix`(PATCH이고 범위에 "main에서 바로") · `shelved`(제목에 "올리지 않음"인 개발 줄). `status`: `production`(운영에 올라간 마지막 번호) · `deployed` · `shipped_with`("따로 올리지 않고 vX 배포에 함께", 또는 기록 없이 같은 MAJOR에서 그 위로 가장 가까운 운영 번호) · `waiting`(운영 뒤의 정식 업데이트) · `not_deployed` · `shelved` · `in_development`. `topics`: 범위 첫 문장을 쉼표로 나눈 것(괄호 · 앞머리 뺌, 6개까지). 빌드 `title`은 줄 끝 한국어 요약(요청 날짜 괄호 뺌), 없으면 첫 문장. 파일이 없으면 `entries: []` |


## 7.7 AI 모델 — `/api/admin/ai/models` · `/api/admin/ai/features` · `POST /api/admin/ai/ping` · `POST /api/admin/ai/model-check`(`ai.admin`, 결정은 제품 명세 §2.3 "AI 모델 고르기" · "AI 모델 관리")

모델 목록은 env(`AI_ENDPOINTS` 또는 단일 `AI_*`)에만 있다 — 화면은 켜고 끄기 · 보일 이름 · 기능마다 고르기만 한다. 응답에 서버 주소 · 토큰은 없다. **선택자**: 서버가 여럿이면 `"서버이름::모델"`, 하나면 모델 이름. 판정(부를 차례 · 대신 답할 모델 · 자동 끄기와 켜기 · 이름 겹침 · 상태)은 `app/ai_models.py` 한 곳. **보일 이름**(`display_name`, 0028, 사용자 결정 2026-12-14)은 화면에만 — 선택자 · 요청의 `model` · 결과와 사용량 행의 모델은 늘 실제 선택자다. 화면은 이름이 있으면 그것만, 없으면 `"서버 / 모델"`(서버가 하나면 모델 이름)을 보인다(`formatModelLabel`).

**켜짐 · 꺼짐과 자동 전환**(사용자 결정 2026-12-16, 0032): 꺼진 모델은 어느 기능도 부르지 않는다. 호출 하나가 부를 차례는 사람이 고른 모델(요청의 `model`) → 관리자 지정 → env 기본 → 켜진 나머지(이 목록 차례)에서 꺼졌거나 env가 모르는 것을 뺀 것이고, 앞 모델이 timeout · server_error · connection으로 끝나면 그 자리에서 다음 모델로 넘긴다(client_error · config · 읽을 수 없는 답은 넘기지 않는다 — 첫 모델은 3번까지 다시 하고 넘긴 모델은 한 번씩, 전체 상한은 AI 순위 · AI로 쓰기 240초 · 사내 AI로 등록 90초 · 설명서에 묻기 30초). 차례를 푼 뒤에 꺼진 모델은 도는 호출도 남은 시도를 보내지 않는다(급히 끄기). 답한 모델과 넘긴 모델은 결과에 남는다(`ai_model` · `ai_switched_from`, 제안의 `model` · `switched_from`, 7.1의 `model` · `switched_from` · `tried_models`, 7.8). 켜진 모델이 하나도 없으면 작업은 `no_model`로 실패하고, 추천 · 제안 상태는 `off`처럼 온다. **주기 점검**(`app/ai_health.py`, env `AI_HEALTH_INTERVAL_SECONDS` 300 · `AI_HEALTH_FAIL_THRESHOLD` 3 · `AI_HEALTH_OK_THRESHOLD` 2): 간격마다 모델마다 짧은 채팅 한 번(사용량 행 없음), 연속 실패로 끄고(`off_by: "auto"`) 자동으로 꺼진 모델이 연속으로 답하면 켠다. 관리자가 끈 모델(`off_by: "admin"`)은 점검하지 않고 저절로 켜지지 않는다.

| 메서드 · 경로 | 본문 → 응답 |
|---|---|
| `GET /api/admin/ai/models` | → `AiModels` |
| `PUT /api/admin/ai/models/{selector}` | `{is_enabled?, display_name?}`(둘 중 하나 이상, 보낸 것만 바꾼다) → `AiModels`. **쓰는 모델도 바로 꺼진다**(그전의 409 `ai_model_in_use`는 없다) — 그 기능은 차례의 다음 모델이 답하고 지정은 남는다. 끄면 `off_by: "admin"`(자동으로 꺼진 모델을 꺼도 관리자가 끈 것으로 바뀐다), 켜면 점검 없이 바로 켜진다. 켜짐이 바뀌었을 때만 기록 한 줄. env가 모르면 422 `ai_model_unavailable`. `display_name`: 앞뒤 공백을 걷어 40자까지(넘거나 NUL · 제어 글자(줄바꿈 · 탭 …) · 줄 구분자가 있거나 보이는 글자가 없으면(폭 없는 공백뿐) 422), `null` · 빈 글은 이름 지우기(행은 남는다). 지금 목록(GET과 같은 모델 — 기능이 부르는데 /models가 내지 않은 모델 포함)의 다른 모델의 이름이나 기본 이름(`"서버 / 모델"` · 모델 이름 · 선택자 `서버::모델`)과 대소문자 · 폭 없는 공백 없이 같으면 409 `ai_model_name_taken`(`reason`: `display_name` · `default_label`, `name`). 이름만 보낸 저장은 켜짐을 바꾸지 않는다(끈 모델에도 이름을 줄 수 있다) |
| `POST /api/admin/ai/model-check` | `{model: 선택자}` → `AiModels`. 지금 점검 — 그 모델로 ping 한 번(사용량 행 남음, 기능 `ping`), 답하고 그 모델이 자동으로 꺼져 있으면 그 자리에서 켠다(기록의 까닭 `checked`). 켜져 있거나 관리자가 끈 모델은 켜짐을 바꾸지 않는다. 답하지 않으면 422 `ai_model_unreachable`(그대로 꺼져 있다), env가 모르면 422 `ai_model_unavailable`, AI가 꺼져 있으면 503 |
| `PUT /api/admin/ai/features/{feature}` | `{model: 선택자 \| null}` → `{features: AiFeature[], reply_ok}`. 저장 전에 그 모델로 ping 한 번 — 답하지 않으면 422 `ai_model_unreachable`(저장 안 함), 꺼졌거나 env가 모르면 422 `ai_model_unavailable`(꺼진 모델을 새로 지정하지는 않는다). `null`은 기본 모델로(ping 없음) — 기본 모델이 꺼져 있어도 받는다(차례의 다음 모델이 답한다). 저장 직전에 다시 본다(ping 동안 다른 관리자가 그 모델을 껐으면 422 `ai_model_unavailable`). 모르는 기능 404, AI가 꺼져 있으면 503 |
| `POST /api/admin/ai/ping` | 본문 선택 `{model}` — 없으면 기본 모델. 끈 모델도 점검할 수 있다(켜짐은 바꾸지 않는다). 응답 `model`은 선택자 |

```ts
type AiModelStatus = { dot: "ok" | "down" | "none"; last_ok_at: string | null; last_failed_at: string | null; failed_24h: number; latency_ms: number | null };
// dot: 마지막 호출이 성공 ok · 실패 down · 기록 없음 none. latency_ms는 최근 성공 10건의 중간값. 사람이 쓴 호출의 사용량 행에서 읽는다(주기 점검의 호출은 섞이지 않는다)
type AiActor = { login_id: string; name: string; korean_name: string };   // 켜거나 끈 관리자 — 직원 명부에 없으면 이름은 ""
type AiFeature = { feature: "section_rank" | "change_summary" | "grant_ai" | "manual_chat"; assigned: string | null; wanted: string; effective: string; is_missing: boolean; is_switched: boolean };
// wanted: 부르기로 한 모델(지정, 없거나 env에서 빠졌으면 기본 — is_missing). effective: 지금 실제로 부르는 모델 — wanted가 꺼져 있으면 차례의 다음 켜진 모델(is_switched), 켜진 모델이 없으면 ""
type AiModels = {
  enabled: boolean;                    // AI_ENABLED — 꺼져 있어도 목록은 온다
  default: string;                     // env 기본 모델 선택자
  models: {
    selector: string; endpoint: string; model: string; display_name: string | null;   // display_name: 관리자가 준 보일 이름(없으면 null)
    is_enabled: boolean;
    off_by: "admin" | "auto" | null;   // 꺼져 있으면 끈 쪽(0032 앞에 꺼 둔 모델은 admin)
    off_cause: string | null;          // 자동으로 꺼진 까닭 — timeout · server_error · connection · client_error
    state_at: string | null; state_by: AiActor | null;   // 켜짐 · 꺼짐이 마지막으로 바뀐 때와 바꾼 관리자(자동이면 null)
    used_by: string[];                 // 이 모델을 부르기로 한 기능(지정 · 기본) — 꺼져 있어도 남는다
    standing_in_for: string[];         // 다른 모델이 꺼져 지금 이 모델이 대신 답하는 기능
    stand_in: string;                  // 이 모델을 끄면 대신 답할 모델(없으면 "" — 끄면 AI가 멈춘다)
    status: AiModelStatus;
    check: { checked_at: string; is_ok: boolean; latency_ms: number | null; code: string } | null;   // 주기 점검의 마지막 결과(메모리 — 재시작 뒤 첫 점검까지 null). latency_ms null은 방금 쓰여 건너뜀
  }[];
  features: AiFeature[];               // section_rank · change_summary · grant_ai · manual_chat 차례
  embed: { model: string; status: AiModelStatus } | null;   // 임베딩(뜻으로 찾기) — 고르지 않고 상태만
  health: { is_running: boolean; interval_seconds: number; fail_threshold: number; ok_threshold: number };   // 주기 점검 설정(env) — AI가 꺼졌거나 간격이 0이면 is_running false
  events: { at: string; model: string; is_enabled: boolean; is_auto: boolean; by: AiActor | null; cause: string }[];   // 최근 켜짐 · 꺼짐 기록 30건(새것부터). cause: 실패 코드 · recovered(다시 답함) · checked(관리자가 점검해 켬) · ""(관리자가 직접)
};
```

**사람이 고를 모델 — `GET /api/ai/models`(로그인, 퇴직 계정 403)**: 보내기 전 모델 칩이 읽는다. 켜진 모델만, 이름과 상태 점만(주소 · 토큰 없음). AI가 꺼졌거나 `AI_ENDPOINTS`가 깨졌으면 `{enabled: false, models: [], features: {}}`. AI는 켜져 있는데 켜진 모델이 하나도 없으면 `{enabled: true, models: [], features: {기능: ""}}` — 화면은 칩 자리에 "AI 없음"을 보인다.

```ts
type UserAiModels = {
  enabled: boolean;
  models: { selector: string; endpoint: string; model: string; display_name: string | null; dot: "ok" | "down" | "none" }[];   // 요청에는 selector를 싣는다
  features: { section_rank?: string; change_summary?: string; manual_chat?: string };   // 기능 → 지금 부르는 모델(관리자 지정 · 기본, 꺼져 있으면 차례의 다음 모델, 없으면 ""). grant_ai는 사람이 고르지 않아 없다
};
```


## 7.8 설명서에 묻기 — `POST /api/manual/ask`(로그인한 누구나, 퇴직 계정 403, 결정은 제품 명세 §2.3)

사용 설명서(`frontend/public/manual/user-manual.md`, compose는 `APP_MANUAL_DIR=/manual`에 읽기 전용으로 붙인다)를 `{#id}`가 달린 `##` · `###` 제목마다 절로 나눠, 긴 절은 줄 단위로 2,000자 안의 조각으로 다시 나눠, 질문에 맞는 조각 5개(임베딩이 켜져 있고 답하면 뜻으로, 아니면 글자 3-gram TF-IDF)와 지금 화면 절(`screen`)의 가장 맞는 조각 하나를 사내 모델에 싣는다(같은 절의 조각은 절 하나로 묶어 절 안의 차례로, 건너뛴 자리는 "…"). `sections` · `cited`는 조각이 아니라 절이다. **질문 · 답은 어디에도 남기지 않는다** — AI 사용량 행(기능 `manual_chat` · 임베딩 `meaning_manual_chat` — 앞머리 `meaning_`이라 관리 AI의 임베딩 상태에 든다, 글 없음)과 API 기록(경로만, 기능 `manual.ask` · 묻기만)뿐. 판정은 `app/manual_chat.py` 한 곳, 프롬프트 `app/prompt.manual_chat.md`.

**지금 화면의 상황**(`situation`, 사용자 결정 2026-12-16): `{lines: [{label: 1~20자, text: 1~400자}] 1~12개, codes: 정해진 부호 목록}` — 글은 화면이 보인 그대로(서버가 보낸 값으로 짓는다, 문서 본문 없음), 합 2,000자. 줄바꿈 · 제어 문자 · 모르는 부호 · 상한을 넘으면 422. 모델에는 구분 줄 안의 데이터로만(`label: text`) 싣고 저장 · 로그하지 않는다. 부호마다 정해 둔 설명서 절(`manual_chat.SITUATION_SECTIONS`)의 조각 셋까지가 질문에 맞는 조각(이때는 넷) 앞에 실려, 막막한 질문과 AI가 꺼진 때에도 맞는 절이 나온다. 답할 말은 질문의 말을 서버가 정해 싣는다(`decide_answer_language`).

| 본문 → 응답 |
|---|
| `{question: 1~500자(앞뒤 공백 걷음), screen?: 절 id([a-z0-9-] 64자까지), situation?: Situation, model?: 선택자}` → `ManualAnswer`. 고른 모델이 꺼졌거나 env가 몰라도 거절하지 않는다 — 차례의 다음 모델이 답하고 `switched_from`에 남는다(AI가 꺼져 있으면 `model`은 보지 않는다). 설명서 파일이 없으면 503 |

```ts
type ManualAnswer = {
  ai: "ok" | "off" | "failed" | "no_match";   // off: AI 꺼짐(링크만) · failed: 켜진 모델이 모두 실패 · 30초 넘김(timeout, 모델마다 한 번만 묻는다)이나 읽을 수 없는 답(링크만) · no_match: 맞는 절이 없어 묻지 않았다(sections 빈 목록, AI가 꺼졌어도 이것이 먼저)
  answer: string | null;
  model: string | null;                        // 실제로 답한 모델(선택자) — 실패했으면 마지막으로 불러 본 모델
  switched_from: string | null;                // 먼저 불렀지만 답하지 못해(또는 고른 모델이 꺼져 있어) model이 대신 답했다 — 넘기지 않았으면 null
  failure: string | null;                      // timeout · server_error · connection · client_error · config · no_model(켜진 모델 없음) · bad_reply
  tried: string[];                             // 실패했을 때 차례로 불러 본 모델(모두 합쳐 30초 안에서 모델마다 한 번)
  sections: { id: string; title: string }[];   // 실은 절 — 상황의 절(있으면) → 질문에 맞는 차례, 지금 화면의 절은 끝에. 화면은 /manual#id로 잇는다
  cited: string[];                             // sections 가운데 답이 기댄 절(모델이 말한 차례, 실은 절 밖의 id는 버린다) — 비면 화면은 sections를 "관련 절"로
};
```

## 8. 그대로인 API

인증 · 내 정보 · 디렉터리 · 권한 · 관리 API(`/api/auth/*` · `/api/me` · `/api/directory/*` · `/api/access/*` · `/api/admin/*` · `/api/health`)는 아래 셋 말고는 v1과 같다. 관리 API에 7.2 ~ 7.7절의 라우트(임베딩 점검 · 사용 현황 · DB 백업 · 공지 · 업데이트 기록 · AI 모델)가 더해졌고, `POST /api/admin/ai/ping`은 본문 `{model}`을 받는다(7.7). `POST /api/access/grants/ai-read`의 응답에는 `switched_from`(지정 모델이 답하지 못해 `model`이 대신 읽었으면 그 모델, 아니면 `""`)이 더해졌다. 공식 템플릿 · 아이콘 · 공장/기기 값의 관리 라우트는 2.1 · 3.1 · 5.1절에 있다. `/api/me`에는 `feedback_url`(env `FEEDBACK_URL`이 http(s)일 때 그 값, 아니면 `""`)이 더해졌다. 응답 타입은 `frontend/src/lib/api.ts`, 구조는 `docs/architecture/backend.md` 2~4절.

## 9. 없어진 API

v1의 단위 · 판단 · 결과물 · 검토 · To-Be 목록 · 참조 지도 · EQUIS · AI 작업 · AI 지침 · 표준 골격 API(v1 꼴의 문서 하위 경로 `/api/bundles/{id}/documents/{doc_id}…` · `/units` · `/groups` · `/outputs` · `/review` · `/tobe/*` · `/ai/*`, `/api/map…`, `/api/admin/guidelines` · `/outline` · `/bundles` 등)는 모두 404다. v2의 `/asis` · `/tobe` 읽기와 손질 API도 v3 스텝 3.5에서 지웠다(3 · 4절 — 문단 API 2.2절이 대신한다). 권한 변경 기록을 보는 화면은 Usage 쓰기 기록(7.3절)으로 옮겼다 — `GET /api/access/audit`는 부여 상세의 "최근 변경"을 위해 남는다. `GET /api/ai/jobs/recent`는 v2 AI 작업 목록(7.1절)으로 다시 생겼다 — v1의 To-Be 목록 쓰기 · AI 작업 요청 · 취소 경로는 없다(다시 하기는 7.1절의 v2 경로).
