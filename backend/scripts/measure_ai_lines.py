"""AI 줄까지 고르기를 재는 로컬 스크립트(사용자 결정 2026-12-15 줄 추천 Q6 B — 켜기 전에 Claude 중계로 잰다). 로컬 전용, 서버 실행 금지.

묶음마다 As-is 문단 전부를 AI 보조 순위 작업으로 두 번 돌린다 — 줄 고르기 끔(지금 운영과 같은 프롬프트) · 켬. 그 뒤 (As-is 문단, 긴 To-be 후보)
쌍마다 정답 줄과 견준다. 정답 = 그 후보의 본문 줄(근거 줄과 같은 목록) 가운데 As-is 문단의 보이는 내용 줄과 같은 글(normalize_identity,
번호 뗌, MIN_CHARS자 이상)인 줄. 견주는 것: 서버 근거 줄(pick_reason_lines) · AI 줄(line_picks, 없으면 서버 줄로 떨어진 것 그대로 — 화면이
보이는 값) · 줄 칸(can_send_lines)이 정답으로 정한 줄 칸과 같은지. 순위는 정답 줄이 가장 많은 후보가 AI 1위인지(켬 · 끔 둘 다).

임시 DB에서만 돈다(임시 폴더 아래 sqlite가 아니면 거절 — is_scratch_db) — 사람의 매핑을 지우고(모든 문단을 AI에 묻게) 끝에 숫자를 JSON으로 쓴다. AI는 env의 AI_* (Claude 중계 :9998)로 부른다.

실행 (backend/ 에서, 임시 DB를 DATABASE_URL로):
    bash:       DATABASE_URL=sqlite+aiosqlite:////tmp/x.db AI_ENABLED=true AI_BASE_URL=http://127.0.0.1:9998/v1 AI_MODEL=claude-sonnet-5-5 \
                AI_API_TOKEN=local AI_ENDPOINTS="" AI_SECTION_RANK_ENABLED=true .venv/bin/python -m scripts.measure_ai_lines out.json [truth.json]
truth.json(선택)은 지어 넣은 As-is 문단의 정답 — [{"bundle", "asis", "tobe", "truth": [줄 id], "kind": "copy" | "paraphrase"}].
    PowerShell: $env:DATABASE_URL=…; (같은 env); .venv\Scripts\python -m scripts.measure_ai_lines out.json
"""

import asyncio
import json
import sys
import tempfile
import time
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from pathlib import Path

from sqlalchemy import delete, select

from app.db import SessionLocal, engine
from app.models import AiUsageEvent
from app.settings import settings
from app.sop import recommend
from app.sop.ai.jobs import enqueue_paragraph_jobs
from app.sop.ai.runner import run_jobs_until_idle
from app.sop.ai.section_rank_job import pick_line_candidates
from app.sop.constants import AI_KIND_SECTION_RANK, ASIS_SIDE
from app.sop.identity_text import normalize_identity
from app.sop.models import AiJob, AiSuggestion, Bundle, DocLine, DocParagraph, Document, Mapping, MappingExample
from app.sop.paragraphs import is_content_line, is_object_kind
from app.sop.recommend import RankSubject, load_line_choices
from app.sop.section_rank import AI_CANDIDATE_LIMIT, can_send_reason_lines

MIN_CHARS = 15  # 정답 줄로 치는 같은 글의 최소 길이 — 카드 · Excel의 같은 글 하한과 같다(짧은 줄은 우연히 같다)
REQUESTED_BY = "qa.member"


@dataclass
class PairCase:
    bundle: str
    kind: str  # same-text(시드의 같은 글 줄) · copy · paraphrase(--truth 파일에서 — 줄을 옮기거나 말을 바꿔 지은 As-is)
    asis_paragraph: int
    tobe_paragraph: int
    body_lines: int
    truth: list[int]
    slot_truth: bool  # 정답 줄로 정한 줄 칸(can_send_reason_lines)
    shown_to_ai: bool  # 줄 켬에서 이 후보의 줄을 AI에 실었나
    server: list[int] = field(default_factory=list)
    server_slot: bool = False
    ai: list[int] = field(default_factory=list)  # 화면이 보이는 값(AI 줄, 없으면 서버 줄)
    ai_slot: bool = False
    ai_gave: bool = False  # AI가 이 후보의 줄을 실제로 골랐나


def is_scratch_db(url: str) -> bool:
    """임시 폴더 아래 sqlite 파일인가 — 이 스크립트는 사람의 매핑을 모두 지우므로 로컬 데모 DB(backend/dev.db) · 워크트리 DB · postgres에서는 돌지 않는다."""
    if not url.startswith("sqlite") or "///" not in url:
        return False
    path = Path(url.split("///", 1)[1]).resolve()
    temp_roots = {Path(tempfile.gettempdir()).resolve(), Path("/tmp").resolve()}
    return any(path.is_relative_to(root) for root in temp_roots)


async def clear_mappings() -> None:
    async with SessionLocal() as session:
        for model in (Mapping, MappingExample, AiSuggestion, AiJob):
            await session.execute(delete(model))
        await session.commit()


async def list_bundles() -> list[tuple[int, str, list[int]]]:
    async with SessionLocal() as session:
        bundles = (await session.execute(select(Bundle.id, Bundle.title).order_by(Bundle.id))).all()
        out = []
        for bundle_id, title in bundles:
            ids = list(await session.scalars(
                select(DocParagraph.id).join(Document, Document.id == DocParagraph.document_id)
                .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE)
                .order_by(Document.id, DocParagraph.order_index)
            ))
            out.append((bundle_id, title, ids))
        return out


async def run_rank(bundle_id: int, paragraph_ids: list[int]) -> None:
    async with SessionLocal() as session:
        enqueue_paragraph_jobs(
            session, bundle_id=bundle_id, kind=AI_KIND_SECTION_RANK, requested_by=REQUESTED_BY, first=[], rest=paragraph_ids,
            payload={"tobe_doc_ids": []},
        )
        await session.commit()
    await run_jobs_until_idle()


async def read_suggestions(paragraph_ids: list[int]) -> dict[int, AiSuggestion]:
    async with SessionLocal() as session:
        rows = await session.scalars(select(AiSuggestion).where(AiSuggestion.paragraph_id.in_(paragraph_ids), AiSuggestion.line_key == ""))
        return {row.paragraph_id: row for row in rows}


async def read_jobs() -> dict[str, int]:
    async with SessionLocal() as session:
        counts: dict[str, int] = defaultdict(int)
        for status, error in (await session.execute(select(AiJob.status, AiJob.error))).all():
            counts[f"{status}:{error or '-'}"] += 1
        return dict(counts)


async def read_usage(since_id: int) -> dict[str, float]:
    async with SessionLocal() as session:
        rows = (await session.execute(
            select(AiUsageEvent.prompt_tokens, AiUsageEvent.completion_tokens, AiUsageEvent.latency_ms, AiUsageEvent.ok).where(AiUsageEvent.id > since_id)
        )).all()
    ok = [row for row in rows if row.ok]
    return {
        "calls": len(rows), "ok": len(ok),
        "prompt_tokens_avg": sum(row.prompt_tokens or 0 for row in ok) / max(len(ok), 1),
        "completion_tokens_avg": sum(row.completion_tokens or 0 for row in ok) / max(len(ok), 1),
        "latency_ms_avg": sum(row.latency_ms or 0 for row in ok) / max(len(ok), 1),
    }


async def last_usage_id() -> int:
    async with SessionLocal() as session:
        return (await session.scalar(select(AiUsageEvent.id).order_by(AiUsageEvent.id.desc()).limit(1))) or 0


async def build_truth(bundle_id: int, paragraph_ids: list[int], extra: list[dict]) -> tuple[list[dict], dict[int, set[int]]]:
    """(As-is 문단, 긴 후보, 정답 줄, 본문 줄 수) 목록과 As-is 문단마다 줄을 AI에 싣는 후보(작업과 같은 pick_line_candidates).
    extra(--truth 파일의 이 묶음 쌍)는 정답을 그대로 쓰고, 그 As-is 문단은 같은 글 정답을 다시 찾지 않는다."""
    async with SessionLocal() as session:
        bundle = await session.get(Bundle, bundle_id)
        inputs = await recommend.load_rank_inputs(session, bundle, paragraph_ids, [])
        candidates_of = {item.paragraph_id: [paragraph_id for paragraph_id, _, _ in item.ai_candidates] for item in inputs}
        choices = await load_line_choices(
            session, {paragraph_id for ids in candidates_of.values() for paragraph_id in ids} | {case["tobe"] for case in extra},
        )
        shown = {asis_id: set(picked) for asis_id, picked in pick_line_candidates(inputs, choices).items()}
        asis_lines: dict[int, list] = defaultdict(list)
        for row in await session.execute(
            select(DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocLine.number_hidden_len, DocLine.is_ref, DocParagraph.label_kind)
            .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
            .where(DocLine.paragraph_id.in_(paragraph_ids), DocLine.hidden.is_(False))
        ):
            asis_lines[row.paragraph_id].append(row)
        tobe_numbers = {
            row.id: row.number_hidden_len
            for row in await session.execute(
                select(DocLine.id, DocLine.number_hidden_len).where(DocLine.id.in_({line_id for lines in choices.values() for line_id, _ in lines}))
            )
        }
    truths = [{**case, "body": len(choices.get(case["tobe"], ()))} for case in extra]
    built = {case["asis"] for case in extra}
    for asis_id, candidate_ids in candidates_of.items():
        if asis_id in built:
            continue
        keys = {
            key for line in asis_lines.get(asis_id, [])
            if is_content_line(line, object_paragraph=is_object_kind(line.label_kind))
            and len(key := normalize_identity(line.text, line.number_hidden_len)) >= MIN_CHARS
        }
        if not keys:
            continue
        for tobe_id in candidate_ids:
            body = choices.get(tobe_id)
            if not body:
                continue
            truth = [line_id for line_id, text in body if normalize_identity(text, tobe_numbers.get(line_id, 0)) in keys]
            if truth:
                truths.append({"asis": asis_id, "tobe": tobe_id, "truth": truth, "body": len(body), "kind": "same-text"})
    return truths, shown


async def judge_reasons(bundle_id: int, truths: list[dict], ai_lines: dict[int, dict[int, tuple[int, ...]]]) -> dict[tuple[int, int], tuple]:
    """쌍마다 (서버 근거 줄, 서버 줄 칸, 화면 값 줄, 화면 값 줄 칸) — 추천 응답과 같은 recommend._find_reasons."""
    by_asis: dict[int, list[int]] = defaultdict(list)
    for case in truths:
        by_asis[case["asis"]].append(case["tobe"])
    out = {}
    async with SessionLocal() as session:
        bundle = await session.get(Bundle, bundle_id)
        ranked = await recommend._rank_paragraphs(session, bundle, [RankSubject(asis_id) for asis_id in by_asis], [], AI_CANDIDATE_LIMIT)
        founds = [by_asis.get(job.paragraph_id, []) for job in ranked.jobs]
        server = await recommend._find_reasons(session, ranked, founds)
        shown = await recommend._find_reasons(session, ranked, founds, [ai_lines.get(job.paragraph_id, {}) for job in ranked.jobs])
    for job, found, plain, picked in zip(ranked.jobs, founds, server, shown, strict=True):
        for tobe_id in found:
            out[(job.paragraph_id, tobe_id)] = (
                list(plain[tobe_id].line_ids), plain[tobe_id].can_send_lines, list(picked[tobe_id].line_ids), picked[tobe_id].can_send_lines,
            )
    return out


def best_target(truths: list[dict], asis_id: int) -> int | None:
    """그 As-is 문단의 정답 줄이 가장 많은 후보 — 지은 쌍(copy · paraphrase)이 있으면 그 후보."""
    cases = [case for case in truths if case["asis"] == asis_id]
    built = [case for case in cases if case["kind"] != "same-text"]
    cases = built or cases
    return max(cases, key=lambda case: len(case["truth"]))["tobe"] if cases else None


async def main(argv: list[str]) -> int:
    out_path = argv[0] if argv else "measure_ai_lines.json"
    extra_cases: list[dict] = []
    if len(argv) > 1:
        with open(argv[1], encoding="utf-8") as handle:
            extra_cases = json.load(handle)
    if not is_scratch_db(settings.database_url):
        print("measure_ai_lines: DATABASE_URL must be a sqlite file under the temp folder (this script deletes every mapping)", file=sys.stderr)
        return 2
    if not (settings.ai_enabled and settings.ai_section_rank_enabled):
        print("measure_ai_lines: AI_ENABLED and AI_SECTION_RANK_ENABLED must be true", file=sys.stderr)
        return 2
    await clear_mappings()
    report: dict[str, object] = {"bundles": [], "cases": [], "rank": {}, "usage": {}, "jobs": {}}
    bundles = await list_bundles()
    truth_of: dict[int, list[dict]] = {}
    shown_of: dict[int, set[int]] = {}
    for bundle_id, _, ids in bundles:
        truth_of[bundle_id], shown = await build_truth(bundle_id, ids, [case for case in extra_cases if case["bundle"] == bundle_id])
        shown_of.update(shown)
    rank: dict[str, dict[str, int]] = {}
    suggestions: dict[str, dict[int, AiSuggestion]] = {}
    for mode, on in (("off", False), ("on", True)):
        settings.ai_section_rank_lines_enabled = on
        since = await last_usage_id()
        started = time.monotonic()
        for bundle_id, title, ids in bundles:
            print(f"[{mode}] bundle {bundle_id} {title}: {len(ids)} paragraphs", flush=True)
            await run_rank(bundle_id, ids)
        report["usage"][mode] = {**await read_usage(since), "seconds": round(time.monotonic() - started, 1)}  # type: ignore[index]
        report["jobs"][mode] = await read_jobs()  # type: ignore[index]
        found: dict[int, AiSuggestion] = {}
        for _, _, ids in bundles:
            found.update(await read_suggestions(ids))
        suggestions[mode] = found
        top1 = in_rank = asked = 0
        for bundle_id, _, ids in bundles:
            for asis_id in ids:
                best = best_target(truth_of[bundle_id], asis_id)
                suggestion = found.get(asis_id)
                if best is None or suggestion is None:
                    continue
                asked += 1
                top1 += bool(suggestion.ranking) and suggestion.ranking[0] == best
                in_rank += best in suggestion.ranking
        rank[mode] = {"paragraphs_with_truth": asked, "ai_top1_is_best": top1, "best_in_ai_top3": in_rank}
        report["rank_cases_" + mode] = [  # type: ignore[index]
            {"asis": asis_id, "best": best_target(truth_of[bundle_id], asis_id), "ranking": list(found[asis_id].ranking)}
            for bundle_id, _, ids in bundles for asis_id in ids
            if best_target(truth_of[bundle_id], asis_id) is not None and asis_id in found
        ]
    report["rank"] = rank
    on_found = suggestions["on"]
    for bundle_id, title, _ in bundles:
        truths = truth_of[bundle_id]
        ai_lines = {asis_id: recommend.read_line_picks(row.line_picks) for asis_id, row in on_found.items()}
        judged = await judge_reasons(bundle_id, truths, ai_lines)
        report["bundles"].append({"id": bundle_id, "title": title, "pairs": len(truths)})  # type: ignore[union-attr]
        for case in truths:
            server, server_slot, shown, shown_slot = judged.get((case["asis"], case["tobe"]), ([], False, [], False))
            picks = ai_lines.get(case["asis"], {})
            report["cases"].append(asdict(PairCase(  # type: ignore[union-attr]
                bundle=title, kind=case["kind"], asis_paragraph=case["asis"], tobe_paragraph=case["tobe"], body_lines=case["body"], truth=case["truth"],
                slot_truth=can_send_reason_lines(case["body"], len(case["truth"])),
                shown_to_ai=case["tobe"] in shown_of.get(case["asis"], set()),
                server=server, server_slot=server_slot, ai=shown, ai_slot=shown_slot, ai_gave=bool(picks.get(case["tobe"])),
            )))
    with open(out_path, "w", encoding="utf-8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1, default=str)
    print(json.dumps({"rank": report["rank"], "usage": report["usage"], "jobs": report["jobs"], "pairs": len(report["cases"])}, indent=1))  # type: ignore[arg-type]
    await engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
