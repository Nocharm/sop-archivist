"""Change summary · 사유 AI 제안의 순수 규칙 — 물음 해시, 프롬프트, 응답 읽기, 원문에 없는 숫자 찾기, 사유 후보와 공통 첫 줄. DB를 모른다(G15).

프롬프트는 12-07 실험 v3(실사례 24행)에 사유 고르기 · 쓰기를 더한 것이다(설계 2026-12-10 두 칸 §9). 원문은 사내 모델에만 가고 로그에 남기지 않는다(G10).
"""

import hashlib
import json
import re
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Literal

from pydantic import BaseModel, ValidationError, ValidatorFunctionWrapHandler, WrapValidator

from app.sop.ai.llm import AiStr, parse_reply
from app.sop.constants import NOT_APPLICABLE_TEXT, OUTPUT_LANGS, PICK_CHANGE_SUMMARY, PICK_JUSTIFICATION, SUMMARY_STYLES
from app.sop.pick_lists import detect_written_lang
from app.sop.segment import replace_unstorable_chars

PROMPT_VERSION = 3  # 프롬프트 · 응답 꼴을 바꾸면 올린다 — 물음 해시에 들어 옛 제안을 다시 쓰지 않는다
TASK_CHANGE_SUMMARY = "change_summary"  # 데이터 구간의 task — 가짜 AI(frontend/scripts/fake-ai-server.mjs)가 이 값으로 답을 고른다
MAX_SIDE_CHARS = 12_000  # 한쪽 글을 프롬프트에 싣는 길이(자) — 넘는 뒤쪽은 자른다
MAX_CANDIDATES = 12  # 언어마다 보이는 사유 후보 수
MAX_EXAMPLES = 4  # 이 묶음에서 사람이 넣은 글을 본보기로 보이는 수
MAX_EXAMPLE_CHARS = 400  # 본보기 글 하나의 길이(자)
MAX_ENTERED_CHARS = {PICK_CHANGE_SUMMARY: 2000, PICK_JUSTIFICATION: 1000}  # 이 행에 사람이 이미 쓴 글을 싣는 길이(자) — 칸 상한(32,000)째 싣지 않는다
JUST_MAX = {"en": 120, "ko": 50}  # AI가 쓴 사유의 글자 상한 — 프롬프트와 서버 검사가 함께 쓴다(넘으면 버린다)

FROM_BUNDLE, FROM_BUNDLE_OTHER, FROM_LIST, FROM_WRITTEN = "bundle", "bundle_other", "list", "written"
JustificationSource = Literal["bundle", "bundle_other", "list", "written"]
MatchVerdict = Literal["ok", "partial", "unrelated"]  # As-is와 To-be가 맞는 내용인가 — 알리기만 하고 매핑은 사람이 고친다
CHANGE_KINDS = ("unchanged", "reworded", "value_changed", "added", "removed", "summarized", "split_or_merged")

SYSTEM_PROMPT = (
    "You help a team restructure SOPs. You compare an As-is passage with the To-be section it was mapped to. "
    "Report only what the two texts show; never invent a reason. The To-be section may also hold content from other As-is passages: "
    "describe what happened to THIS passage's content (kept, reworded, values changed, removed, added around it, summarized, split or merged). "
    "Reply with one JSON object and nothing else."
)
STYLE_RULES = (
    "The data block holds `asis` (the As-is passage), `tobe_section` and `tobe` (the To-be section), `justifications` (numbered, per language), "
    "`shared_first_line` (per language, may be empty) and `examples` (change summaries people entered in this bundle; match their wording where it fits).\n"
    "Write the change summary in three styles, each in English (en) and Korean (ko). Name only changes to THIS passage's content; "
    "do not mention To-be content that does not come from it, and never say 'added around it'.\n"
    "- brief: one plain sentence, the one or two most important changes. en at most 12 words, ko at most 40 characters. "
    "Like: 'Print content is removed.' / ''Administrator' level is added.' / '출력 내용이 빠짐.'\n"
    "- itemized: numbered '1) ... 2) ...' (at most 4 items), each item one change; show changed values and terms as 'old' -> 'new'. "
    "Like: '1) Target pressure: 0.5-0.78 bar -> 0.68-0.79 bar (P1,P2). 2) Step D is added.'\n"
    "- standard: use only these set phrases, filling the quoted parts; number them '1) 2)' if more than one (at most 3):\n"
    "  en: 'The sentence has been updated without changing its meaning.' | 'Procedure is removed.' | ''X' is removed.' | ''X' is added.' | "
    "''A' is changed to 'B'.' | 'The content is summarized.' | 'The step is split into N steps.' | 'The content is moved to S.'\n"
    "  ko: '뜻은 같고 문장만 고침.' | '절차가 빠짐.' | ''X'가 빠짐.' | ''X'가 더해짐.' | ''A'를 'B'로 바꿈.' | '내용을 요약함.' | '단계를 N개로 나눔.' | '내용을 S로 옮김.'\n"
    "Korean text ends in the terse '~함/~됨' form. Keep document numbers, equipment names and English UI terms as they are."
)
# 맞는 곳에 이은 것인가를 먼저 묻는다(사용자 결정 2026-12-30) — 묻지 않으면 전혀 다른 두 글에도 그럴듯한 변경 글을 쓴다. As-is가 없는 실은 행에는 붙지 않는다
MATCH_RULES = (
    "First decide whether the two texts belong together at all, and put it in `match`. A person may have mapped the passage to the wrong section.\n"
    "- 'ok': the To-be section carries this passage's content, even if reworded, translated, shortened, split, merged or with changed values.\n"
    "- 'partial': only a side point of the passage is there; its main action or requirement is not in this section.\n"
    "- 'unrelated': the two texts are about different actions, items or requirements. Sharing a document, a department, equipment names or common "
    "words (check, record, clean) is not enough.\n"
    "When unsure between 'ok' and 'partial', answer 'ok'. For 'partial' and 'unrelated', `asis` and `tobe` each say in a few words what that text is "
    "about (en at most 10 words, ko at most 30 characters, a noun phrase such as 'Drying parts at 60 C' / '부품을 60도에서 건조'); for 'ok' leave them null. "
    "For 'unrelated', still fill the other fields."
)
# 글이 같은 행도 사람이 한 번 더 확인하면 묻는다(사용자 결정 2026-12-30) — 없는 변경을 지어내지 않게
SAME_RULES = (
    "The two texts of this row read the same. Do not look for a change and never invent one: `kinds` is [\"unchanged\"], and every change summary says "
    "only that the content is unchanged ('No change.' / '변경 없음.'). For the justification, pick a listed one only if it fits unchanged content; "
    "otherwise return null."
)
JUSTIFICATION_RULES = (
    "For the justification, per language (en, ko): pick the number of a listed justification that fits THIS passage's change. "
    f"If none fits, write one short sentence within the limit: en at most {JUST_MAX['en']} characters, ko at most {JUST_MAX['ko']} characters. "
    "Count before you answer. The sentence states only a change visible in the two texts: typo fixed, wording changed, term added, removed or "
    "renamed, step split or merged, condition added or removed. Never give a reason the texts do not show (plant, equipment, regulation, actual "
    "practice). If a shared first line is given, write only the line that follows it and do not repeat it."
)
MATCH_FORMAT = '"match": {"verdict": "ok" | "partial" | "unrelated", "asis": {"en": "...", "ko": "..."} or null, "tobe": the same}, '
_ANSWER_FIELDS = (
    '"kinds": [subset of ' + ",".join(f'"{kind}"' for kind in CHANGE_KINDS) + '], '
    '"brief": {"en": "...", "ko": "..."}, "itemized": {"en": "...", "ko": "..."}, "standard": {"en": "...", "ko": "..."}, '
    '"justification": {"en": {"pick": <number>} or {"write": "..."} or null, "ko": the same}}'
)
ANSWER_FORMAT = "Return JSON: {" + MATCH_FORMAT + _ANSWER_FIELDS
ANSWER_FORMAT_NO_MATCH = "Return JSON: {" + _ANSWER_FIELDS
# 실은 행(새로 더함 설계 §11)에만 붙는다 — STYLE_RULES는 옮긴 글만 말하게 해, 그대로 두면 새 글을 말하지 못한다
ADDED_RULES = (
    "This row has no As-is passage: `asis` is empty, and `tobe` is content that exists only in the To-be section - a new section, or new lines in a "
    "section. For this row the limit to 'THIS passage' does not apply. Say what the new content asks for or defines: name the action, the item, the "
    "value or the document, so a reader knows what is new without opening the document. Never say it was moved, reworded, changed, removed, "
    "summarized, split or merged. `kinds` is [\"added\"].\n"
    "- brief: like 'A weekly filter check is added.' / '주 1회 필터 점검을 더함.'\n"
    "- itemized: one item for each new requirement or definition; still at most 4 items, so group related ones.\n"
    "- standard: only ''X' is added.' / ''X'가 더해짐.', where X is a short name of the new content, not the whole sentence.\n"
    "- justification: pick a listed one only if it fits content that is newly added (not one about typos, wording or moved text); otherwise write only "
    "what is newly required or defined."
)
# 사람이 이 행에 이미 쓴 글이 있을 때만 붙는다(사용자 결정 2026-12-30) — 없으면 프롬프트가 그대로라 PROMPT_VERSION을 올리지 않는다. 두 문서보다 아래다
ENTERED_RULES = (
    "`entered` holds what a person has already written for this row: `change_summary`, `justification` or both. It may be unfinished, out of date "
    "or wrong. Use it only to see which change the person means and which terms they use. `asis` and `tobe` decide every fact.\n"
    "- Where `entered` disagrees with the two texts (a number, a name, what was added or removed), follow the two texts and do not mention it.\n"
    "- Never take a number, name, document number or reason from `entered` unless it also stands in `asis`, `tobe` or `tobe_section`.\n"
    "- `entered` may also describe parts of the row that are not shown here. Leave out whatever the two texts do not show.\n"
    "- `entered` may be in Korean or English. That changes nothing in your answer: `en` is always English and `ko` always Korean.\n"
    "- `__` in `entered` is a blank not filled yet. Put there what the two texts show, or word the sentence without it. Never output `__`.\n"
    "- Do not quote, correct or comment on `entered`. Still answer every field."
)
ENTERED_SUMMARY_RULES = (
    "- `entered.change_summary` is the person's change summary. Your change summaries are alternatives to it: keep the same main change if the two "
    "texts confirm it. The justification will stand next to it: fit the main change it names, and do not repeat its details or values."
)
ENTERED_JUSTIFICATION_RULES = (
    "- `entered.justification` is the person's own reason. Never put that reason in a change summary and never extend it. If the two texts show a "
    "bigger change than it names (it says a typo was fixed but a value changed), still report the bigger change. For the justification, do not "
    "return the same sentence again: pick a listed one or write one from the two texts only."
)
PROMPTS = (SYSTEM_PROMPT, MATCH_RULES, STYLE_RULES, JUSTIFICATION_RULES, ANSWER_FORMAT)
SAME_PROMPTS = (SYSTEM_PROMPT, STYLE_RULES, SAME_RULES, JUSTIFICATION_RULES, ANSWER_FORMAT_NO_MATCH)
ADDED_PROMPTS = (SYSTEM_PROMPT, STYLE_RULES, ADDED_RULES, JUSTIFICATION_RULES, ANSWER_FORMAT_NO_MATCH)


def compute_question_hash(text_hash: str, section: str) -> str:
    """제안 한 행의 열쇠 — 두 쪽 글 · 섹션 이름 · 프롬프트 판. 본보기와 사유 후보는 넣지 않는다(옆 행에 글을 넣을 때마다 제안이 낡지 않게)."""
    return hashlib.sha256(json.dumps([text_hash, section, PROMPT_VERSION], ensure_ascii=False).encode()).hexdigest()


# --- 사유 후보 ---


@dataclass(frozen=True)
class LangCandidates:
    """한 언어의 사유 후보 — origin은 어디서 온 목록인가, head는 쓴 글 앞에 이을 공통 첫 줄."""

    texts: tuple[str, ...] = ()
    origin: JustificationSource = FROM_BUNDLE
    head: str = ""


def find_shared_first_line(texts: Iterable[str]) -> str:
    """같은 언어 사유 둘 이상이 함께 쓰는 첫 줄 — 여러 줄 사유만 본다(한 줄짜리는 첫 줄이 곧 글 전부다). 가장 많은 것, 없으면 빈 글."""
    counts = Counter(text.split("\n", 1)[0].strip() for text in texts if "\n" in text.strip())
    line, count = counts.most_common(1)[0] if counts else ("", 0)
    return line if count >= 2 else ""


def build_candidates(bundle_texts: Sequence[str], listed: Sequence[tuple[str, str]], *, fallback_lang: str) -> dict[str, LangCandidates]:
    """언어마다의 사유 후보 — 이 묶음의 사유(많이 쓴 차례로 받는다)를 말로 나누고, 한 언어만 있으면 다른 언어의 것을, 묶음에 하나도 없을 때만 Pick
    list((글, 언어))를 쓴다."""
    if not bundle_texts:
        return {
            lang: LangCandidates(texts=tuple(text for text, owned in listed if owned == lang)[:MAX_CANDIDATES], origin=FROM_LIST)
            for lang in OUTPUT_LANGS
        }
    by_lang: dict[str, list[str]] = {lang: [] for lang in OUTPUT_LANGS}
    for text in bundle_texts:
        by_lang[detect_written_lang(text, fallback_lang)].append(text)
    found = {}
    for lang, other in zip(OUTPUT_LANGS, reversed(OUTPUT_LANGS), strict=True):
        own = by_lang[lang]
        found[lang] = LangCandidates(
            texts=tuple((own or by_lang[other])[:MAX_CANDIDATES]), origin=FROM_BUNDLE if own else FROM_BUNDLE_OTHER,
            head=find_shared_first_line(own),
        )
    return found


# --- 이미 쓴 글 ---


def clip_entered(texts: Mapping[str, str]) -> dict[str, str]:
    """이 행에 사람이 이미 쓴 글 가운데 물음에 실을 것 — 빈 칸과 채우기 표시(N/A)는 빼고 길이를 자른다."""
    return {
        field: _clean(text, limit) for field, limit in MAX_ENTERED_CHARS.items()
        if (text := texts.get(field, "").strip()) and text != NOT_APPLICABLE_TEXT
    }


# --- 프롬프트 ---


def _clean(text: str, limit: int) -> str:
    cleaned = replace_unstorable_chars(text)
    return cleaned if len(cleaned) <= limit else cleaned[:limit] + "…"


def build_prompts(*, is_added: bool, is_same: bool = False, entered: Mapping[str, str]) -> tuple[str, ...]:
    """지시 덩이들 — 이미 쓴 글이 있으면 그 칸의 규칙을 답 꼴 앞에 한 덩이로."""
    prompts = ADDED_PROMPTS if is_added else SAME_PROMPTS if is_same else PROMPTS
    if not entered:
        return prompts
    by_field = {PICK_CHANGE_SUMMARY: ENTERED_SUMMARY_RULES, PICK_JUSTIFICATION: ENTERED_JUSTIFICATION_RULES}
    rules = "\n".join([ENTERED_RULES, *(rule for field, rule in by_field.items() if field in entered)])
    return (*prompts[:-1], rules, prompts[-1])


def build_summary_payload(
    *, asis: str, section: str, tobe: str, candidates: Mapping[str, LangCandidates], examples: Sequence[str], entered: Mapping[str, str]
) -> dict[str, object]:
    """데이터 구간(llm.wrap_data) — 글은 모두 replace_unstorable_chars를 거친다. entered는 clip_entered를 거친 것."""
    return {
        "task": TASK_CHANGE_SUMMARY,
        "asis": _clean(asis, MAX_SIDE_CHARS), "tobe_section": _clean(section, 300), "tobe": _clean(tobe, MAX_SIDE_CHARS),
        "justifications": {
            lang: [{"number": at, "text": _clean(text, 1000)} for at, text in enumerate(found.texts, start=1)] for lang, found in candidates.items()
        },
        "shared_first_line": {lang: _clean(found.head, 300) for lang, found in candidates.items()},
        "examples": [_clean(text, MAX_EXAMPLE_CHARS) for text in examples],
        **({"entered": dict(entered)} if entered else {}),
    }


# --- 숫자 ---

_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")  # 뒤에 낱말 경계를 두지 않는다 — 한국어는 숫자에 조사가 붙는다(0.5로)


_ITEM_MARK = re.compile(r"(?:^|(?<=\s))(\d{1,2})\)\s*")


def _list_numbers(text: str) -> list[str]:
    return [found.group().replace(",", "") for found in _NUMBER.finditer(text)]


def _split_items(text: str) -> list[str]:
    """`1) … 2) …`를 항목으로 — 글 처음의 1)부터 차례로 이어지는 번호만, 열린 괄호 안의 `(see 3)`은 빼고. 항목이 아니면 글 하나."""
    starts: list[re.Match[str]] = []
    for found in _ITEM_MARK.finditer(text):
        if int(found.group(1)) != len(starts) + 1 or (not starts and found.start() != 0):
            continue
        before = text[starts[-1].end():found.start()] if starts else ""
        if before.count("(") <= before.count(")"):
            starts.append(found)
    if not starts:
        return [text]
    ends = [found.start() for found in starts[1:]] + [len(text)]
    return [text[found.end():end].strip() for found, end in zip(starts, ends, strict=True)]


def break_items(text: str) -> str:
    """항목마다 한 줄로 — 모델은 `1) … 2) …`를 한 줄에 이어 쓴다."""
    items = _split_items(text)
    return text if len(items) < 2 else "\n".join(f"{at}) {item}" for at, item in enumerate(items, start=1))


def find_unknown_numbers(text: str, sources: Iterable[str]) -> list[str]:
    """글의 숫자 가운데 원문(As-is · To-be · 섹션 이름)에 없는 것 — 항목 번호 `1) 2)`는 뺀다. 처음 나온 차례, 겹침 없이."""
    known = {number for source in sources for number in _list_numbers(source)}
    return list(dict.fromkeys(number for item in _split_items(text) for number in _list_numbers(item) if number not in known))


# --- 응답 ---


def _skip_invalid(value: object, handler: ValidatorFunctionWrapHandler) -> object:
    """꼴이 틀린 칸은 없는 것으로 — 칸 하나(`"standard": null`)가 틀렸다고 나머지 글까지 버리지 않는다."""
    try:
        return handler(value)
    except ValidationError:
        return None


_Loose = WrapValidator(_skip_invalid)


class _LangTexts(BaseModel):
    en: Annotated[AiStr | None, _Loose] = None
    ko: Annotated[AiStr | None, _Loose] = None


class _JustificationAnswer(BaseModel):
    pick: Annotated[int | None, _Loose] = None
    write: Annotated[AiStr | None, _Loose] = None


class _JustificationAnswers(BaseModel):
    en: Annotated[_JustificationAnswer | None, _Loose] = None
    ko: Annotated[_JustificationAnswer | None, _Loose] = None


class _MatchAnswer(BaseModel):
    verdict: Annotated[MatchVerdict | None, _Loose] = None
    asis: Annotated[_LangTexts | None, _Loose] = None
    tobe: Annotated[_LangTexts | None, _Loose] = None


class _Reply(BaseModel):
    match: Annotated[_MatchAnswer | None, _Loose] = None
    kinds: Annotated[list[str] | None, _Loose] = None
    brief: Annotated[_LangTexts | None, _Loose] = None
    itemized: Annotated[_LangTexts | None, _Loose] = None
    standard: Annotated[_LangTexts | None, _Loose] = None
    justification: Annotated[_JustificationAnswers | None, _Loose] = None


@dataclass(frozen=True)
class SummaryResult:
    """제안 행에 담는 값(models.ChangeSummarySuggestion의 칸과 같은 꼴)."""

    texts: dict[str, dict[str, str]]
    kinds: list[str]
    justification: dict[str, dict[str, str] | None]
    number_flags: dict[str, object] = field(default_factory=dict)
    match: dict[str, object] | None = None


def _read_justification(answer: _JustificationAnswer | None, lang: str, found: LangCandidates) -> dict[str, str] | None:
    """고른 번호를 그 글로, 쓴 글은 길이를 보고 공통 첫 줄을 앞에 이어 — 목록에 없는 번호 · 상한을 넘긴 글은 버린다."""
    if answer is None:
        return None
    if answer.pick is not None and 1 <= answer.pick <= len(found.texts):
        return {"text": found.texts[answer.pick - 1], "from": found.origin, "head": ""}
    written = (answer.write or "").strip()
    if found.head and written.startswith(found.head):  # 되풀이하지 말라고 해도 첫 줄을 다시 쓰는 답이 있다
        written = written[len(found.head):].strip()
    if not written or len(written) > JUST_MAX[lang]:
        return None
    return {"text": f"{found.head}\n{written}" if found.head else written, "from": FROM_WRITTEN, "head": found.head}


def _read_match(answer: _MatchAnswer | None) -> dict[str, object] | None:
    """두 글이 맞는 내용인가 — 정한 말이 아니면 판정이 없는 것이다(화면은 평소처럼 글만 보인다)."""
    if answer is None or answer.verdict is None:
        return None
    sides = {"asis": answer.asis, "tobe": answer.tobe}
    return {"verdict": answer.verdict, **{
        side: {lang: text for lang in OUTPUT_LANGS if texts is not None and (text := getattr(texts, lang))} for side, texts in sides.items()
    }}


def parse_summary_reply(content: str, candidates: Mapping[str, LangCandidates], sources: Sequence[str]) -> SummaryResult | None:
    """응답 글을 제안 값으로 — 읽지 못하거나 요약이 하나도 없으면 None(invalid_reply)."""
    reply = parse_reply(content, _Reply)
    if reply is None:
        return None
    texts = {
        style: {lang: break_items(text) for lang in OUTPUT_LANGS if (text := getattr(getattr(reply, style), lang, None))} for style in SUMMARY_STYLES
    }
    if not any(texts.values()):
        return None
    answers = reply.justification or _JustificationAnswers()
    justification = {lang: _read_justification(getattr(answers, lang), lang, candidates.get(lang, LangCandidates())) for lang in OUTPUT_LANGS}
    return SummaryResult(
        texts=texts, kinds=[kind for kind in CHANGE_KINDS if kind in (reply.kinds or [])], justification=justification, match=_read_match(reply.match),
        number_flags={
            "texts": {style: {lang: find_unknown_numbers(text, sources) for lang, text in by_lang.items()} for style, by_lang in texts.items()},
            "justification": {  # 고른 글은 사람이 쓴 것이라 보지 않는다
                lang: find_unknown_numbers(found["text"], [*sources, found["head"]])
                for lang, found in justification.items() if found is not None and found["from"] == FROM_WRITTEN
            },
        },
    )
