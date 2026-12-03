# API 계약 (v2)

프런트와 백엔드가 맞춘 v2 API 계약이다. **API를 더하거나 바꾸는 모듈이 같은 커밋에서 그 절을 더한다**(착수 결정 K8). 지금은 묶음 · 문서 · As-is · To-be 섹션 나무 절이 있다. 옛 v1 AI 계약은 태그 `v1-final`의 이 파일에 있다.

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

- `n_asis_docs` · `n_tobe_docs`는 읽힌(`ready`) 문서 수다(받지 않았거나 실패한 행은 세지 않는다). `progress`는 매핑 표가 생기기 전이라 지금은 0이다 — 배정 모듈이 채우고 이 줄을 고친다.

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
- 쓰기 기록: 묶음 아래의 쓰기마다 `bundle_events` 한 줄이 남는다(`kind` — `bundle.create` · `bundle.update` · `member.add` · `member.role` · `member.remove` · `document.upload` · `document.update` · `document.delete`, `payload`에는 ID와 대상만). 읽는 API는 아직 없다 — 되돌리기를 만드는 모듈이 더한다.

## 2. 문서 — `/api/bundles/{id}/documents` · `/api/documents/{id}`

묶음 아래의 문서는 그 묶음의 구성원만 연다(묶음 절과 같은 판정). 문서 경로(`/documents/{id}…`)에서 구성원이 아니면 있는 문서도 404 `document_not_found`다. 쓰기(업로드 · 고치기 · 지우기)는 owner · editor이고 묶음 쓰기라 `bundles.revision`을 하나 올리며 `bundle_events`에 한 줄을 남긴다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/documents` | 구성원 · `bundle.admin` | — | `{documents: Document[], bundle_revision, max_file_bytes}` — As-is 먼저, 그 안에서 올린 차례. `max_file_bytes`는 업로드 상한(Settings `SOP_MAX_FILE_MB`) — 화면은 넘는 파일을 읽지도 보내지도 않고 그 줄에서 거절한다 |
| `POST /bundles/{id}/documents` | owner · editor | multipart `file`(파일 하나) · `side`(`"asis"` \| `"tobe"`) | 201 `{document: Document, bundle_revision}` |
| `PATCH /documents/{id}` | owner · editor | `{revision, doc_no?, version?, title?, kind?}` (하나는 있어야 한다, 모르는 칸은 422) | `{document, bundle_revision}` |
| `GET /documents/{id}/impact` | owner · editor | — | `{mappings: n}` — 지우면 함께 지워지는 매핑 수 |
| `DELETE /documents/{id}?revision=N` | owner · editor | — | `{bundle_revision}` — 문서와 원본 · 추출 · 블록 · 표 · 그림 행 · To-be 마디와 줄, 그 문서를 가리키는 매핑까지(CASCADE) |
| `GET /documents/{id}/images/{md5}` | 구성원 | `If-None-Match` 선택 | 그림 바이트 그대로(`ETag: "<md5>"`, `Cache-Control: private, max-age=86400`, 304). 래스터(png · jpeg · gif · bmp · tiff · webp)는 그 형식, 그 밖(EMF · WMF · SVG …)은 `application/octet-stream` — 화면이 EMF · WMF를 바꿔 그린다 |

업로드:

- **파일 하나에 요청 하나.** 화면은 여러 파일을 고르면 고르는 순간 모두 읽어 메모리에 두고(착수 결정 K3) 그 바이트로 하나씩 차례로 보낸다. 서버는 동시에 둘까지 파싱하고 나머지는 기다린다.
- **요청에 `revision`을 싣지 않는다.** 업로드는 행을 더하기만 해 덮어쓸 것이 없고, 여러 파일을 차례로 보내는 화면이 매번 다시 읽지 않게 한다. 다만 검사하지 않으므로 응답의 `bundle_revision`이 화면이 아는 값 + 1이 아니면 그 사이에 다른 사람이 쓴 것이다 — 화면은 그 값을 받지 않고 묶음과 목록을 다시 읽는다(그 값을 받으면 남의 쓰기를 건너뛴 채 다음 `PATCH`가 409 없이 덮어쓴다, 프런트 `upload-model.decideUploadRevision`).
- **받지 않는 파일과 추출 실패도 문서 행으로 남는다** — `status`가 `rejected` · `failed`이고 `reject_code`가 까닭이다(원본 · 추출은 `ready`만 저장). 같은 묶음 **같은 쪽**에 같은 파일(sha256)은 409 `duplicate_document`(행 없음, 거절 · 실패 행도 같은 파일로 본다). 다른 쪽의 같은 파일은 받는다.
- docx만 받는다. `reject_code`: `unsupported_file_type`(확장자가 `.docx`가 아님 — PDF 포함) · `too_large`(Settings `SOP_MAX_FILE_MB`) · `not_a_zip_or_encrypted` · `drm_protected` · `unsafe_zip` · `invalid_format` · `alt_chunk` · `too_many_chars` · `empty_document`, 실패(`failed`): `timeout` · `crashed` · `parse_error`. 화면 문구는 `rule.<reject_code>`(실패는 `documents.failed.<code>`).
- **변경 추적은 거절하지 않는다** — 모두 수락한 모습으로 읽고(추출기 10) 문서에 경고 `tracked_changes_accepted`를 붙인다. 문단 기호 · 행 표지만 바뀐 변경(빈 줄을 지움 등)도 센다. 참조가 지워진 각주 · 미주는 읽지 않는다.
- 번호 · 판 · 제목의 첫 값은 파일 이름(`filename.parse_file_name`)이 먼저, 비면 본문 첫 장(`doc_meta.detect_header_fields`)에서. 종류(`kind`)의 첫 값은 파일 이름의 `WI-` → `WI`, `SOP-` → `SOP`, 그 밖 → `other`(`ingest.guess_doc_kind`). 모두 `PATCH`로 고친다. 쪽(`side`)은 고치지 못한다 — 지우고 다시 올린다.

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
  template: null;            // 템플릿 점수 {score, kind_guess, checks, asked} — N05가 채운다
  axis: null;                // 공장 · 기기 {plants, instruments, source} — N07이 채운다
  counts: DocumentCounts | null;   // 읽은 As-is 문서는 {lines, groups}, 읽은 To-be 문서는 {nodes}. icons_unnamed(N06)는 그 모듈이 더한다
}

type DocumentCounts = AsisCounts | { nodes: number };   // nodes: To-be 섹션 나무의 마디 수(4절)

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
- `impact.mappings`는 매핑 표(배정 모듈 N09)가 생기기 전이라 지금은 늘 0이다. N09가 그 문서의 줄 · 번호 묶음 · 문서를 가리키는 매핑을 세고, 지우기의 CASCADE를 그 표에 둔다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `document_not_found` | 없는 문서이거나 그 묶음의 구성원이 아님 | — |
| 409 | `duplicate_document` | 같은 묶음 같은 쪽에 같은 파일이 있음 | `document_id` |
| 422 | `file_name_too_long` | 파일 이름이 255자를 넘음 | `max_chars` |
| 422 | `invalid_file_name` | 파일 이름에 NUL · 짝 없는 서로게이트 | — |
| 404 | `image_not_found` | 그 문서에 없는 그림(MD5) | — |
| 409 | `revision_conflict` | `PATCH` · `DELETE`의 `revision`이 지금과 다름 | 묶음 절과 같다 |

## 3. As-is 줄 · 번호 묶음 — `/api/bundles/{id}/asis`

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
  groups: AsisGroup[];        // 문서 안 차례(열쇠가 처음 나온 자리)
  ungrouped_lines?: AsisLine[];   // with_hidden일 때만 — 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주, hidden: true, noise_kind · part)
}

interface AsisGroup {
  id: number;                 // 같은 (문서, 열쇠)는 다시 셈해도 id가 그대로다(rebuild_groups)
  key: string;                // "7.4.1" · "(front)" · 사람이 연 글(N16)
  heading_text: string;       // 보이는 첫 글 줄에서 번호를 뺀 글, 200자까지
  n_content_lines: number;    // 보이는 내용 줄 수 — 그림 · 캡션 · 잡음 · 표 자리 줄은 세지 않는다
  lines: AsisLine[];          // 문서 차례
}

interface AsisLine {
  id: number;
  kind: "heading" | "sentence" | "cell" | "figure" | "caption";
  lang: "ko" | "en" | "neutral";
  text: string;               // 번호를 품은 원문(행으로 읽는 표는 행마다 언어별로 그 언어 칸과 글자 없는 칸을 " | "로 이은 줄)
  number: string | null;      // 번호 칸 값("7.4.1.2" · "•" · "1)")
  icon_tokens: { at: number; md5: string }[];   // 글 속 그림 — at은 text 안 자리. 이름 · 아이콘 판정은 N06
  block_seq: number;          // 첫 블록 — 원본 보기(N9-R14)가 그 문단으로 간다
  xml_path: string;           // 첫 블록의 문서 안 자리
  lang_fallback?: true;       // 묶음에 출력 언어 줄이 없어 다른 언어로 대신 보인 줄
  hidden?: true;              // with_hidden일 때 기본 보기에서 빠지는 줄(다른 언어 · 잡음)
  noise_kind?: "toc" | "front" | "history" | null;   // ungrouped_lines의 줄만
  part?: "body" | "header" | "footer" | "footnote" | "endnote" | "textbox";   // ungrouped_lines의 줄만
}
```

- **보이는 줄**(`asis_groups.pick_visible_lines`): 묶음 출력 언어 줄과 `neutral` 줄. 묶음 안에 출력 언어 줄이 없고 다른 언어 줄만 있으면 그 묶음만 다른 언어로 보이고 줄에 `lang_fallback`이 붙는다(문서에 출력 언어 줄이 하나도 없으면 모든 묶음이 그렇다 — 문서 경고 `no_output_language_lines`와 같은 조건). 잡음 줄과 데이터 표 자리 줄(글 없음)은 늘 뺀다.
- `with_hidden=1`: 묶음마다 다른 언어 줄을 문서 차례대로 끼워 싣고(`hidden: true`), 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주)은 문서의 `ungrouped_lines`에 싣는다. 다른 언어 보기를 켤 때 쓴다.
- 문서 줄(`Document.counts`)의 `{lines, groups}`가 같은 묶음 표를 센다.
- 최악 합성 묶음(As-is 약 7,200줄 · 묶음 1,310개, `scripts/synthetic_worst.py`)에서 로컬 sqlite 기준 약 0.08초 · 0.9MB(`with_hidden` 약 0.09초 · 1.7MB) — `tests/test_asis_scale.py`(slow)가 500ms · 5MB를 지킨다.

## 4. To-be 섹션 나무 — `/api/bundles/{id}/tobe` · `/api/tobe-nodes/{id}/lines`

To-be 문서는 **Ready가 되는 업로드 트랜잭션에서** 섹션 나무(마디 `tobe_nodes`, 줄 `tobe_lines`)로 읽힌다 — 따로 만드는 요청은 없고, 문서를 지우면 함께 지워진다. 읽기만 있고 **구성원(owner · editor)만** 연다: 원문 글이라 `bundle.admin`에게도 열지 않는다(그림 내려받기와 같다). 구성원이 아니면 있는 묶음은 404 `bundle_not_found`, 있는 마디는 404 `tobe_node_not_found`다.

| 메서드 · 경로 | 누가 | 요청 | 응답 |
|---|---|---|---|
| `GET /bundles/{id}/tobe` | 구성원 | — | `{documents: TobeDocument[]}` — 묶음의 Ready인 To-be 문서 전부(올린 차례)와 그 나무 |
| `GET /tobe-nodes/{id}/lines` | 구성원 | `?all_langs=1` 선택 | `TobeLines` — 그 마디의 글. 화면이 섹션을 펼칠 때 부른다 |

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
  nodes: TobeNode[];         // 나무 차례 — 윗마디가 아랫마디보다 먼저 온다
}

interface TobeNode {
  id: number;
  parent_id: number | null;
  path: string;              // 문서 안에서 하나뿐 — "ch2/2.1/B" · "6.1.2" · "part:docinfo" · "ch1#2"
  level: "chapter" | "step" | "line" | "clause" | "part";
  label: string;             // 화면 라벨: "Chapter 2" · "2.1" · "B" · "A-1" · "6.1.2" · "Appendix 1"(겹친 마디는 "Chapter 1 #2")
  title: string;             // 묶음 출력 언어의 제목, 없으면 다른 언어의 제목
  title_fallback: boolean;   // 출력 언어 제목이 없어 다른 언어로 대신했다
  is_section: boolean;
  n_lines: number;           // 그 마디의 글의 줄 수(아래 설명)
  head_text: string;         // 그 글의 첫 줄, 120자에서 "…"로 줄임(그림 줄뿐이면 "")
}

interface TobeLines {
  node_id: number;
  lines: TobeLine[];         // 문서 차례
  lang_fallback: boolean;    // 출력 언어 줄이 없어 다른 언어 줄로 대신했다(all_langs면 늘 false)
}

interface TobeLine {
  id: number;
  node_id: number;           // 이 줄이 바로 든 마디(섹션 아래의 줄 마디일 수 있다)
  lang: "ko" | "en";         // 줄이 든 세트의 언어(글자가 아니라 세트로 정한다)
  kind: "sentence" | "cell" | "heading" | "figure" | "caption" | "key_point";
  text: string;              // 그림 줄은 ""
  icon_tokens: { at: number; md5: string }[];   // 이 줄에 든 그림의 글자 자리와 MD5(GET /documents/{id}/images/{md5}). 아이콘 판정 · 이름은 아이콘 모듈이 더한다
}
```

- **마디의 글**: 그 마디의 줄에 그 아래 마디의 줄을 문서 차례로 더한 것 — 아래에 있는 다른 섹션 마디(와 그 아래)는 뺀다(`build_section_text`, 추천과 "바뀌지 않음"이 같은 글을 쓴다). 단계 `1.1`의 글은 제 설명 행과 줄 마디 `A` · `A-1` · `B`의 글이고, 조항 `6`의 글에 `6.1`의 글은 들지 않는다. `n_lines` · `head_text`와 `/lines`가 모두 이 글이다.
- **언어**: 화면은 묶음 출력 언어 한 세트만 본다. 그 마디에 출력 언어 줄이 하나도 없으면(한 언어 세트뿐인 문서, 국문 세트 앞에 한 번만 있는 문서 정보 표) 다른 언어 줄로 대신한다 — `/lines`는 `lang_fallback: true`. `?all_langs=1`이면 두 언어를 문서 차례로 낸다.
- `label`은 그 마디만의 이름이다. 화면은 단계를 앞마디와 이어 `Chapter 2 › 2.1`처럼 보인다. Excel의 Step No. 꼴은 결과 Excel 모듈이 따로 정한다.

거절 코드:

| 상태 | `code` | 언제 | 문맥 |
|---|---|---|---|
| 404 | `bundle_not_found` | 없는 묶음이거나 구성원이 아님(`bundle.admin` 포함) | — |
| 404 | `tobe_node_not_found` | 없는 마디이거나 그 묶음의 구성원이 아님 | — |

## 5. 그대로인 API

인증 · 내 정보 · 디렉터리 · 권한 · 관리 API(`/api/auth/*` · `/api/me` · `/api/directory/*` · `/api/access/*` · `/api/admin/*` · `/api/health`)는 v1과 같다. 응답 타입은 `frontend/src/lib/api.ts`, 구조는 `docs/architecture/backend.md` 2~4절.

## 6. 없어진 API

v1의 단위 · 판단 · 결과물 · 검토 · To-Be 목록 · 참조 지도 · EQUIS · AI 작업 · AI 지침 · 표준 골격 API(v1 꼴의 문서 하위 경로 `/api/bundles/{id}/documents/{doc_id}…` · `/units` · `/groups` · `/outputs` · `/review` · `/tobe/*` · `/ai/*`, `/api/ai/jobs/recent`, `/api/map…`, `/api/admin/guidelines` · `/outline` · `/bundles` 등)는 모두 404다. `GET /api/bundles/{id}/tobe`는 v2의 섹션 나무 읽기(4절)로 다시 생겼다 — v1의 To-Be 목록 쓰기 경로는 없다.
