# Assign 연습 Implementation Plan

> **For agentic workers:** 이 저장소는 루트 `CLAUDE.md` "일 크기에 맞는 절차"가 먼저다 — 메인 세션이 차례로 하고, 검토는 브랜치 끝에 한 번.

**Goal:** Assign에 처음 들어온 사람이 예시 문서로 장면 아홉을 직접 따라 해 보는 `/practice` 화면.

**Architecture:** backend 스크립트가 합성 문서로 장면을 밟으며 응답을 JSON으로 녹화하고, `/practice`가 실제 `AssignBoard`를 그 녹화로 돌리며 안내 층을 얹는다. `lib/api.ts`의 끼우는 자리 하나가 연습 중의 요청을 모두 가로챈다.

**Tech Stack:** FastAPI TestClient · python-docx(개발 의존성) · Next.js 16 · React 19 · vitest · playwright-core. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-11-assign-practice-design.md`

## Global Constraints

- 연습 중 서버로 나가는 요청은 `GET /me` · `GET /ai/jobs/recent`뿐이다. 쓰기는 나가지 않는다.
- 화면은 녹화된 서버 값만 그린다 — 연습 코드는 판정 · 셈을 하지 않는다(G15).
- 이펙트 · 타이머는 `src/lib/use-*.ts`에만. `effect-baseline.json`을 올리지 않는다.
- 이동은 `navigate()`, raw hex는 `tokens.css`에만, 문구는 en · ko 한 쌍, 조작하는 요소에 `data-testid`.
- 예시 문서는 국문 한 벌, 모두 합성(`SYNTHETIC_`). 지금 있는 스모크의 기대값은 바꾸지 않는다.

## Review Focus

1. 장면이 기다리는 것과 다른 쓰기(다른 문단으로 보냄) → 받지 않고 다시 알린다, 화면이 멈추지 않는다.
2. 보낸 직후 건너뛰기를 누름 → 늦게 온 답이 옮겨 간 상태를 되돌리지 않는다.
3. 연습 중 `/bundles/<실제 id>/assign`으로 나감(뒤로 가기) → 끼운 것이 빠져 실제 자료가 보인다.
4. localStorage가 막힌 브라우저 → 창이 세션 안에서 되풀이되지 않는다.
5. 한글 입력 상태의 글쇠(`ㅜ` = N) → 장면 8이 넘어간다.

---

### Task 1: 예시 문서와 녹화

**Files:** Create `backend/scripts/practice_docs.py` · `backend/scripts/dump_practice.py` · `backend/tests/test_practice_recording.py` · `frontend/src/lib/practice/recording.json`(생성물)

**Interfaces — Produces** (`recording.json`):

```ts
interface Recording {
  bundleId: number;
  targets: Record<string, number>;          // asis_5_1 … asis_5_5 · 표 줄 · tobe_* · new_*
  bodies: unknown[];                         // 겹치지 않는 응답
  reads: Record<string, number>[];           // 상태마다: "GET /paragraphs?side=asis" → bodies 자리
  writes: { scene: number; path: string; body: unknown; response: number }[]; // writes[i]: S_i → S_{i+1}
}
```

- [ ] 문서 셋을 짓고, 올려서 문단 번호 · 추천이 장면에 맞는지 본다(5.2의 고를 문단 ≠ 1번 추천, 5.5는 갈 곳 없음, To-be에 새 문단 하나).
- [ ] `build_recording() -> dict`: 임시 sqlite에서 앱을 띄워 쓰기를 차례로 부르고 상태마다 읽기를 담는다. 시각 · 이름은 고정 값으로.
- [ ] 시험 `test_practice_recording_is_current`(파일 == 다시 녹화, 실패 글에 명령), `test_scene_three_target_is_not_the_first_suggestion`.
- [ ] `pytest tests/test_practice_recording.py` · `ruff check` → 커밋 `feat(practice): record the sample walk through Assign`.

### Task 2: 재생과 끼우는 자리

**Files:** Create `frontend/src/lib/practice/player.ts`(+test) · `frontend/src/lib/practice/scenes.ts`(+test) · Modify `frontend/src/lib/api.ts`

**Interfaces — Produces:**

```ts
// api.ts
export type ApiStandIn = (path: string, method: string, body: unknown) => Promise<Response> | null; // null = 서버로
export function setApiStandIn(standIn: ApiStandIn | null): void;
// player.ts
export function createPlayer(recording: Recording): Player;
interface Player { answer: ApiStandIn; readState(): number; jumpTo(state: number): void; onWrite(listener: (accepted: boolean) => void): () => void }
// scenes.ts
interface PracticeStep { focus: FocusTarget[]; keys: string[]; textKey: string; until: "next" | "write" | { click: string } | { key: string } }
interface PracticeScene { id: string; titleKey: string; start: number; end: number; cursor: string | null; steps: PracticeStep[] }
export const SCENES: readonly PracticeScene[]; // 아홉
```

- [ ] 시험: 맞는 쓰기 → 다음 상태 · 녹화 응답, 다른 쓰기 → 상태 그대로 · 409가 아닌 거절, `jumpTo` 뒤 늦은 답은 버려짐, 허용 목록 밖은 `fetch`를 부르지 않음, 추천은 물은 문단만.
- [ ] 시험: 장면마다 `targets` · 문구 · 쓰기가 있고 `end`가 다음 `start`, 마지막 `end`가 끝 상태.
- [ ] 구현 → vitest · tsc → 커밋.

### Task 3: 안내 층과 `/practice`

**Files:** Create `frontend/src/lib/use-practice.ts` · `frontend/src/components/practice/practice-desk.tsx` · `practice-coach.tsx` · `frontend/src/app/practice/page.tsx` · `frontend/src/styles/practice.css` · Modify `page-width.ts` · `i18n-messages.ts`

- [ ] 밝힌 자리 재기(rAF) · 바깥 누르기 막기 · 글쇠 거르기(막이를 건 뒤 화면을 그린다) · 장면 진행 · 건너뛰기 · 그만두기 확인 · 오른쪽 칸 펴고 되돌리기.
- [ ] 실제 브라우저로 아홉 장면을 걸어 보며 맞춘다 → 커밋.

### Task 4: 드나드는 길 · 스모크 · 문서

**Files:** Create `frontend/src/lib/practice-prefs.ts`(+test) · `frontend/src/components/practice/practice-invite.tsx` · `frontend/scripts/smoke/practice.mjs` · Modify Assign 페이지 · `assign-help.tsx`/`help-panel.tsx` · `pw-smoke-sop.mjs` · `smoke/common.mjs`와 감사 · 설명서 그림 스크립트(`sopa.practice.seen` 심기) · 설계 §8의 문서

- [ ] 첫 진입 창(`sopa.practice.seen`) · 도움말 머리 줄 단추 · 설명서 링크.
- [ ] 스모크 `practice:` — 끝까지 걷기(나간 요청 = 허용 목록), 건너뛰기만으로 끝까지, 다시 들어와 창 없음.
- [ ] 폭 1080 · 1440 · 2560, 라이트 · 다크 화면 확인.
- [ ] 문서 · 버전 PATCH · 전체 시험 · 브랜치 diff 검토 → `dev`.
