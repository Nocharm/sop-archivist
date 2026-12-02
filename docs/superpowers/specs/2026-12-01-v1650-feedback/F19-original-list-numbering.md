# F19 — 원본 보기(Space 원본 탭)에서 문단 번호가 0.28.5처럼 나옴 (버그)
> 먼저 [`00-common.md`](00-common.md)를 읽는다(메타 · 전역 제약 G1~G16 · 브랜치 표). 그림은 [`visual.html#F19`](visual.html#F19) — 참고용, 기준은 이 글.

> **2026-12-02 사용자 결정 — 처방을 바꿨다(브랜치 `fix/original-number-overlay`)**: 아래 numId 묶기 대신, 원본 보기의 자동 번호를 **Assign 번호 칸 값으로 덮는다**. 번호 형식 수준의 문단은 그리개 번호를 끄고, Unit과 짝지어진 문단(Unit의 첫 조각)에만 번호 칸 값(`units[].number.value`)을 같은 자리에 보이며, **짝 없는 번호 문단(목차 등)은 번호를 숨긴다**. 글머리표는 그대로. 까닭: 실제 문서에서 목차 아래 1이 시작돼 번호가 밀렸고(1 Purpose가 2로), 자유분방한 문서에 Word처럼 세는 규칙을 더하면 규칙만 더러워진다. numId 묶기(F19-R1~R6의 구현)는 걷었다 — 아래 본문은 당시 기록이다.

| 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|
| `fix/original-list-numbering` | F19-R1~R6 | — | 소 | 없음 | 사용자 요청으로 추가(2026-12-01) |

**근거**: 사용자 보고(2026-12-01). 실사례 As-is 문서 하나를 올리면 Assign에서는 문단 번호가 `7.3.3.`처럼 맞게 보이는데, Space를 눌러 **원본** 탭에서 그린 문서를 보면 같은 단계가 `0.28.5`, `0.28.6`처럼 나온다.

**현재 동작(사실, 2026-12-01 조사)**
- 원본 보기는 `FE/components/assign/original-render.ts` `renderOriginal`이 DOCX를 jszip으로 다시 묶은 뒤 `docx-preview` 0.4.1 `renderAsync`로 그린다(Space 원본 탭 `space-preview.tsx`와 Assign 원본 보기 `original-view.tsx`가 같은 길).
- docx-preview는 목록 번호를 CSS 카운터로 그리고, 카운터 이름이 **`numId` + 수준**이다(`numberingCounter(id, lvl)` = `<class>-num-${numId}-${lvl}`, `levelTextToContent`가 `%1` → `counter(<class>-num-${numId}-0)`). 아래 수준을 다시 세는 `counter-set`도 같은 `numId`의 윗수준 문단에만 걸린다(`renderNumbering`).
- Word는 **같은 abstractNum을 가리키는 `w:num`들이 카운터를 함께 쓴다**(lvlOverride가 없으면 한 목록으로 이어 센다). backend 추출기도 그렇게 센다: `BE/sop/extract/docx_reader.py:262` `counters = self._counters.setdefault(instance.abstract_id, {})`. 그래서 Assign의 번호(서버 `units[].number`)는 맞다.
- 이 문서의 모양: 제목 1수준 · 2수준 스타일은 `numId=8`, 제목 3수준(`7.3.3.` 꼴) · 4수준 스타일은 `numId=1`인데, 둘 다 `abstractNumId=0`(lvlText `%1.` · `%1.%2.` · `%1.%2.%3.` …, 수준마다 pStyle 연결). 그리고 2수준 바탕인 스타일 하나가 문단에 `numId=1 ilvl=1`을 직접 적은 문단이 38개 있다.
- 그래서 docx-preview에서는: `numId=1`의 0수준 문단이 하나도 없어 `%1`이 늘 **0**, `numId=1`의 1수준 카운터는 그 38개 문단이 올리기만 하고 다시 세는 일이 없어(윗수준 `numId=1` 0수준 문단이 없으므로) 문서 끝까지 **계속 커진다**(28 …), 3수준만 제대로 센다(5, 6 …) → `0.28.5`.

**요구**
- **F19-R1** `renderOriginal`에서 다시 묶을 때 `word/numbering.xml`을 읽어 **목록 인스턴스를 맞춘다**: abstractNum(`numStyleLink`로 이어진 것은 이어진 abstractNum으로 풂 — backend `_load_numbering` 670-678과 같은 풀이)마다 대표 `numId` 하나를 정하고(그 abstractNum을 가리키는 `w:num` 중 lvlOverride가 없는 가장 작은 numId [D]), lvlOverride가 없는 다른 `w:num`을 쓰는 곳을 대표 numId로 바꿔 쓴다.
- **F19-R2** 바꿔 쓰는 곳: `word/document.xml` · `word/styles.xml` · 머리말 · 꼬리말 · 각주 · 미주 부분의 `w:numPr/w:numId/@w:val`. `numId=0`(번호 끄기)은 건드리지 않는다. 표지(originalPlace) 심기와 쪽 번호 표시 다음, `generateAsync` 전에 한다.
- **F19-R3** lvlOverride(startOverride)가 있는 `w:num`은 제 numId를 그대로 둔다(다시 세기의 뜻을 지킨다) [D]. 그런 문서에서 Word와 다를 수 있는 점은 아래 '남는 것'에 적는다.
- **F19-R4** 규칙은 순수 함수로 둔다(예: `FE/lib/original-numbering-model.ts` `buildListInstanceMap(numberingXml)` · `rewriteNumIds(xml, map)` [B 이름]). XML 처리는 지금 `original-render.ts`가 다른 부분을 다루는 방식(문자열 · 정규식 또는 DOMParser)에 맞춘다 [B]. 새 effect · 타이머 없음.
- **F19-R5** `original-render.ts` 머리 주석의 역할 줄과, `docs/architecture/frontend.md`의 원본 보기 절(→ 3)에 "목록 인스턴스를 abstractNum 기준으로 맞춘 뒤 그린다 — backend `docx_reader` 카운터와 같은 뜻"을 한 줄 더한다(`frontend/CLAUDE.md` 원본 보기 줄도 같은 커밋에서).
- **F19-R6** docx-preview를 고치거나 버전을 바꾸지 않는다(고정 0.4.1). 그리개 밖에서 입력만 맞춘다.

**수용 기준**
- **F19-AC1** 합성 numbering.xml(아래)에서 `numId` 8 · 1이 같은 대표로, startOverride가 있는 `numId` 9는 그대로, `numId` 0은 그대로다.
- **F19-AC2** 합성 DOCX(제목 1 · 2는 numId A, 제목 3은 numId B, 둘 다 같은 abstractNum)를 원본 보기로 그리면 제목 3이 `1.1.1.` · `1.1.2.` · `1.2.1.`처럼 나온다(고치기 전에는 `0.0.1.` · `0.0.2.` · `0.0.3.`처럼 윗수준이 0이고 끝자리만 이어 센다).
- **F19-AC3** 로컬에서 실사례 문서를 올려 Space 원본 탭의 번호가 Assign의 번호 칸(서버 번호)과 같다 — 메인 세션이 화면으로 확인하고, 그림 · 원문은 어디에도 남기지 않는다.
- **F19-AC4** 번호가 원래 맞던 문서(합성 시드 묶음)의 원본 보기가 고치기 전과 같다.

**시험**: `original-numbering-model.test.ts` — 같은 abstractNum 둘 · numStyleLink로 이어진 abstractNum · startOverride 있음 · numId 0 · 스타일과 문단 양쪽에 적힌 numId. 합성 XML 예:

```xml
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2."/></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2.%3."/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="8"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="9"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>
</w:numbering>
```

**설명서**: 바뀌는 화면 동작이 없으므로 설명서 글은 고치지 않는다(원본 보기가 Word와 같은 번호를 보일 뿐). CHANGELOG에 한 줄.

**남는 것(이 브랜치 밖, 기록만)**
- lvlOverride로 다시 세는 목록이 앞 목록과 이어지는 복잡한 경우는 여전히 Word와 다를 수 있다. 실사례에서 보이면 따로.
- docx-preview는 문단 스타일의 numPr를 그 스타일에서만 읽고 basedOn 조상 스타일의 numPr는 보지 않는다(backend는 조상까지 본다). 이번 문서에서는 조상 스타일 쪽이 번호 끄기(`numId=0`)라 차이가 없었다. 다른 문서에서 번호가 빠지면 같은 자리(R1의 바꿔 쓰기)에서 문단에 numPr를 채워 넣는 길을 검토한다.
