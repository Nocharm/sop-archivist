"""Write frontend/src/lib/practice/recording.json — the answers the Assign practice (`/practice`) replays instead of the server.

Seeds the sample documents (scripts/practice_docs.py) into a throwaway sqlite file, makes the writes of the scenes one by one
and keeps every read the Assign screen makes after each write. Nothing on the practice screen is computed in the browser: it shows
these recorded backend answers. `tests/test_practice_recording.py` fails when the file is stale — regenerate it, then walk through
`/practice` (or run the `practice:` smoke) to see that the scenes still make sense.

A scene is one `_record_*` function here, one entry in frontend/src/lib/practice/scenes.ts and its messages. Other scenes name
paragraphs by key (`targets`), never by id, so one scene can change alone.

Run from backend/ (local only, needs the dev dependency python-docx):
    bash:       .venv/bin/python -m scripts.dump_practice
    PowerShell: .venv\\Scripts\\python -m scripts.dump_practice
"""

import json
import os
import re
import sqlite3
import sys
import tempfile
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from scripts.practice_docs import (
    BURIED_TITLE, MISCUT_LINE, MOVED_LINE, NOTE_LINES, PRACTICE_DOCUMENTS, TABLE_CAPTION, TOBE_SOP_DOC_NO, TOBE_WI_DOC_NO,
)

OUT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "practice" / "recording.json"
# Far above any real bundle id — the screen caches bundles by id, so the sample must never share one with a real bundle
BUNDLE_ID = 999_999_999
BUNDLE_TITLE = "연습 — 시료 보관 SOP"
FIXED_TIME = "2026-01-01T09:00:00+09:00"  # every timestamp in the answers, so that two runs give the same bytes
_TIME_RE = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d")
_MINUTE_RE = re.compile(r"^\d{4}-\d\d-\d\d \d\d:\d\d$")  # "Exported at" on the information sheet
FIXED_MINUTE = "2026-01-01 09:00"
_FILE_STAMP_RE = re.compile(r"Restructuring_\d{8}-\d{4}")
FIXED_FILE_STAMP = "Restructuring_20260101-0900"

SUMMARY_PICK = "종이 기록지 대신 시스템에 입력하도록 바꿨다."
JUSTIFICATION_PICK = "종이 기록의 누락과 오기를 줄이기 위해서다."
# What the "justification" scene suggests typing over JUSTIFICATION_PICK — the person may type anything (the write's `free`), the screen then shows this
JUSTIFICATION_NEW = "기록의 누락과 오기를 줄이기 위해서다."

# What scene "result" suggests typing in the result table — the person may type anything (the write's `free`), the screen then shows this
SHEET_SUMMARY = "관리자에게 알리는 일을 SOP로 옮겼다."
STEP_RULE_NUMBER = 1  # "Number only" in the Step level window (frontend/src/lib/api-export.ts STEP_RULES)

# As-is paragraphs already sent before the practice starts — the New tab (scene "added") opens only when every As-is paragraph is decided
PRE_SENT: tuple[tuple[str, str, str], ...] = (
    ("1", TOBE_SOP_DOC_NO, "1"), ("3", TOBE_SOP_DOC_NO, "3"),
    ("5.3", TOBE_WI_DOC_NO, "2.3"), ("5.4", TOBE_SOP_DOC_NO, "4.1"), ("5.6", TOBE_SOP_DOC_NO, "4.2"),
    ("6", TOBE_WI_DOC_NO, "Chapter 3"), ("6.1", TOBE_WI_DOC_NO, "1.2"), ("6.2", TOBE_WI_DOC_NO, "3.1"), ("6.3", TOBE_WI_DOC_NO, "3.2"),
    ("6.6", TOBE_WI_DOC_NO, "1.3"),
)
# The As-is paragraph hidden beforehand — the numbers skip from 1 to 3, and scene "hidden" finds it with the hidden lines on, shows it again
# and sends it (as a paragraph somebody hid, or one read as the other language, looks missing — user request 2026-12-14)
HIDDEN_BEFOREHAND = "2"
# Justifications written beforehand — 5.6's row carries the text that scene "texts" picks for 5.2, so that scene "justification" finds it on two rows
PRE_JUSTIFIED: dict[str, str] = {"5.6": JUSTIFICATION_PICK}
# To-be paragraphs with a clause or chapter label stay; the cover, flow chart, appendix and relationship tables are hidden beforehand
KEPT_LABEL_RE = re.compile(r"^(Chapter \d+|\d+(\.\d+)*)$")


def _set_environment(directory: str) -> None:
    """Point the app at a throwaway database before `app.settings` is imported, with AI and every outside service off."""
    os.environ.update(
        DATABASE_URL=f"sqlite+aiosqlite:///{directory}/practice.db", AUTH_MODE="dev", DEV_USER="dev.admin", APP_SYSADMINS="dev.admin",
        DEV_ENFORCE_PERMISSIONS="false", AI_ENABLED="false", EMBED_ENABLED="false", N8N_HR_URL="", N8N_HR_TOKEN="",
    )


def _freeze(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _freeze(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_freeze(item) for item in value]
    if not isinstance(value, str):
        return value
    if _TIME_RE.match(value):
        return FIXED_TIME
    return FIXED_MINUTE if _MINUTE_RE.match(value) else _FILE_STAMP_RE.sub(FIXED_FILE_STAMP, value)


def _drop_revision(body: Any) -> Any:
    """A read without its revision (the player puts the revision of the state back) — the same paragraphs are then kept once."""
    return {**body, "revision": 0} if isinstance(body, dict) and "revision" in body else body


@dataclass
class Recorder:
    client: Any
    bundle_id: int = 0
    targets: dict[str, int] = field(default_factory=dict)
    bodies: list[Any] = field(default_factory=list)
    reads: list[dict[str, int]] = field(default_factory=list)
    revisions: list[int] = field(default_factory=list)
    writes: list[dict[str, Any]] = field(default_factory=list)
    _seats: dict[str, int] = field(default_factory=dict)

    def call(self, method: str, path: str, body: Any = None, **kwargs: Any) -> Any:
        response = self.client.request(method, f"/api{path}", json=body, **kwargs) if body is not None else self.client.request(method, f"/api{path}", **kwargs)
        if response.status_code >= 400:
            raise RuntimeError(f"{method} {path} answered {response.status_code}: {response.text[:500]}")
        return response.json()

    def get(self, path: str) -> Any:
        return self.call("GET", f"/bundles/{self.bundle_id}{path}")

    def seat(self, body: Any) -> int:
        """Index of the answer in `bodies` — the same answer is kept once."""
        frozen = _freeze(body)
        key = json.dumps(frozen, ensure_ascii=False, sort_keys=True)
        if key not in self._seats:
            self._seats[key] = len(self.bodies)
            self.bodies.append(frozen)
        return self._seats[key]

    def read_state(self) -> None:
        """Keep every read the screen makes in the state after the last write."""
        base = f"/bundles/{self.bundle_id}"
        mappings = self.get("/mappings")
        paths = [
            "/pick-lists", base, *(f"{base}/{name}" for name in (
                "paragraphs?side=asis", "paragraphs?side=tobe", "mappings", "justifications", "meaning", "to-be-only", "exact-matches",
                "export/preview",
            )),
        ]
        for state in mappings["paragraphs"]:
            for card in state["cards"]:
                if card["target_kind"] != "deleted":
                    paths += [f"{base}/mappings/{card['id']}/compare", f"{base}/mappings/{card['id']}/change-summary"]
        self.revisions.append(mappings["revision"])
        answers = {f"GET {path}": self.seat(_drop_revision(self.call("GET", path))) for path in paths}
        asked = {"paragraph_ids": [state["id"] for state in mappings["paragraphs"] if not state["hidden"]], "tobe_doc_ids": []}
        answers[f"POST {base}/recommendations"] = self.seat(self.call("POST", f"{base}/recommendations", asked))
        self.reads.append(answers)

    def ask(self, path: str, body: Any) -> Any:
        """A question the current scene asks with POST (it changes nothing)."""
        full = f"/bundles/{self.bundle_id}{path}"
        answer = self.call("POST", full, body)
        self.reads[-1][f"POST {full}"] = self.seat(answer)
        return answer

    def write(self, path: str, body: dict[str, Any], *, revision_key: str = "revision", free: tuple[str, ...] = ()) -> Any:
        """One write of the practice: the next state. `body` (without the revision) is what the screen must send to move on. `free` names the
        fields of `body` the person types: any text that is not empty passes (frontend/src/lib/practice/player.ts isSameWrite)."""
        full = f"/bundles/{self.bundle_id}{path}"
        answer = self.call("POST", full, {**body, revision_key: self.get("/mappings")["revision"]})
        self.writes.append({"path": full, "body": body, "response": self.seat(answer), **({"free": list(free)} if free else {})})
        self.read_state()
        return answer

    def save(self, *ops: dict[str, Any], free: tuple[str, ...] = ()) -> Any:
        return self.write("/mappings/save", {"ops": list(ops)}, free=free)

    def edit(self, op: str, line: dict[str, Any]) -> Any:
        """One paragraph edit that starts at this As-is line (the ⋯ menu of the line or of the paragraph it opens)."""
        (document,) = self.get("/paragraphs?side=asis")["documents"]
        return self.write("/paragraph-edits", {"op": op, "document_id": document["id"], "line_ids": [line["id"]]}, revision_key="base_revision")


def _paragraph(paragraph_id: int) -> dict[str, Any]:
    return {"kind": "paragraph", "id": paragraph_id}


def _find_paragraphs(rec: Recorder, side: str) -> dict[tuple[str, str], int]:
    """(document number, label) → paragraph id, first visible one in document order."""
    found: dict[tuple[str, str], int] = {}
    for document in rec.get(f"/paragraphs?side={side}")["documents"]:
        for paragraph in document["paragraphs"]:
            if not paragraph["hidden"]:
                found.setdefault((document["doc_no"], paragraph["label"]), paragraph["id"])
    return found


def _hide_frame_paragraphs(rec: Recorder) -> None:
    """Hide the To-be paragraphs that are not clauses or steps (as a person does before mapping) — the second paragraph with the same
    label is an appendix item."""
    for document in rec.get("/paragraphs?side=tobe")["documents"]:
        kept: set[str] = set()
        for paragraph in document["paragraphs"]:
            label = paragraph["label"]
            if paragraph["hidden"]:
                continue
            if KEPT_LABEL_RE.match(label) and label not in kept:
                kept.add(label)
                continue
            line_ids = [line["id"] for line in document["lines"] if line["paragraph_id"] == paragraph["id"] and not line["hidden"]]
            rec.call("POST", f"/bundles/{rec.bundle_id}/paragraph-edits", {
                "base_revision": rec.get("")["revision"], "op": "hide", "document_id": document["id"], "line_ids": line_ids,
            })


def _reserve_bundle_id(database: Path) -> None:
    """Make the next bundle get BUNDLE_ID (sqlite gives the largest id plus one)."""
    with closing(sqlite3.connect(database)) as connection, connection:
        connection.execute(
            "INSERT INTO bundles (id, code, title, output_lang, default_justification, revision, created_by, created_at, updated_at) "
            "VALUES (?, 'RESERVED', 'RESERVED', 'ko', '', 1, 'dev.admin', '2026-01-01', '2026-01-01')", (BUNDLE_ID - 1,),
        )


def _seed(rec: Recorder) -> None:
    bundle = rec.call("POST", "/bundles", {"title": BUNDLE_TITLE, "output_lang": "ko", "default_justification": ""})
    rec.bundle_id = bundle["id"]
    if rec.bundle_id != BUNDLE_ID:
        raise RuntimeError(f"the sample bundle got id {rec.bundle_id}")
    for document in PRACTICE_DOCUMENTS:
        revision = rec.get("")["revision"]
        sent = rec.call(
            "POST", f"/bundles/{rec.bundle_id}/documents", data={"side": document.side, "revision": revision},
            files={"file": (document.file_name, document.build())},
        )
        if sent["document"]["status"] != "ready":
            raise RuntimeError(f"{document.file_name} was not read: {sent['document']['reject_code']}")
    for pick_field, text in (("change_summary", SUMMARY_PICK), ("justification", JUSTIFICATION_PICK)):
        rec.call("POST", "/admin/pick-lists", {"field": pick_field, "text": text, "lang": "ko"})

    _hide_frame_paragraphs(rec)
    asis = {label: paragraph_id for (_, label), paragraph_id in _find_paragraphs(rec, "asis").items()}
    tobe = _find_paragraphs(rec, "tobe")
    labels = ("1", HIDDEN_BEFOREHAND, "3", "4", "5", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "6.1", "6.2", "6.3", "6.4", "6.5", "6.6")
    rec.targets = {f"asis_{label.replace('.', '_')}": asis[label] for label in labels} | {
        "wi_1_1": tobe[(TOBE_WI_DOC_NO, "1.1")], "wi_1_4": tobe[(TOBE_WI_DOC_NO, "1.4")], "wi_2_1": tobe[(TOBE_WI_DOC_NO, "2.1")], "wi_2_2": tobe[(TOBE_WI_DOC_NO, "2.2")],
        "wi_2_3": tobe[(TOBE_WI_DOC_NO, "2.3")],
        "wi_2_4": tobe[(TOBE_WI_DOC_NO, "2.4")], "sop_4_2": tobe[(TOBE_SOP_DOC_NO, "4.2")],
        "wi_3_3": tobe[(TOBE_WI_DOC_NO, "3.3")], "sop_4_3": tobe[(TOBE_SOP_DOC_NO, "4.3")], "sop_2": tobe[(TOBE_SOP_DOC_NO, "2")],
        "sop_4_4": tobe[(TOBE_SOP_DOC_NO, "4.4")], "wi_3_4": tobe[(TOBE_WI_DOC_NO, "3.4")], "wi_3_5": tobe[(TOBE_WI_DOC_NO, "3.5")],
        "sop_4": tobe[(TOBE_SOP_DOC_NO, "4")], "wi_ch_1": tobe[(TOBE_WI_DOC_NO, "Chapter 1")], "wi_ch_2": tobe[(TOBE_WI_DOC_NO, "Chapter 2")],
    }
    ops = [
        {"op": "set", "sources": [_paragraph(asis[label])], "targets": [_paragraph(tobe[(doc_no, target)])]}
        | ({"justification_extra": PRE_JUSTIFIED[label]} if label in PRE_JUSTIFIED else {})
        for label, doc_no, target in PRE_SENT
    ]
    save = f"/bundles/{rec.bundle_id}/mappings/save"
    for op in ops:  # one save each: a save takes at most ten ops
        rec.call("POST", save, {"revision": rec.get("")["revision"], "ops": [op]})
    (document,) = rec.get("/paragraphs?side=asis")["documents"]
    rec.call("POST", f"/bundles/{rec.bundle_id}/paragraph-edits", {
        "base_revision": rec.get("")["revision"], "op": "hide", "document_id": document["id"],
        "line_ids": _list_paragraph_lines(document, asis[HIDDEN_BEFOREHAND]),
    })


def _list_paragraph_lines(document: dict[str, Any], paragraph_id: int) -> list[int]:
    """Every line of the paragraph in document order — what the ⋯ menu of a paragraph row sends to hide or show it (paragraph-model buildEditInput)."""
    return [line["id"] for line in document["lines"] if line["paragraph_id"] == paragraph_id]


# --- scenes (the order is the order of the practice) ---


def _record_suggestion(rec: Recorder) -> None:
    rec.save({"op": "set", "sources": [_paragraph(rec.targets["asis_5_1"])], "targets": [_paragraph(rec.targets["wi_1_1"])]})


def _record_own_choice(rec: Recorder) -> None:
    rec.save({"op": "set", "sources": [_paragraph(rec.targets["asis_5_2"])], "targets": [_paragraph(rec.targets["wi_2_2"])]})


def _record_two_places(rec: Recorder) -> None:
    rec.save({"op": "add", "sources": [_paragraph(rec.targets["asis_5_3"])], "targets": [_paragraph(rec.targets["sop_4_2"])]})


def _record_pairs(rec: Recorder) -> None:
    """4 and 5 picked with SOP 4, WI Chapter 1 and Chapter 2 open the pair window in Tree order (4 → SOP 4, 5 → Chapter 1, Chapter 2 left
    over). As-is stays put: S swaps the first two To-be and [ on the last row puts Chapter 2 on the row above — one save of op pairs."""
    paragraph = {name: _paragraph(rec.targets[name]) for name in ("asis_4", "asis_5", "sop_4", "wi_ch_1", "wi_ch_2")}
    rec.save({"op": "pairs", "mode": "set", "items": [
        {"sources": [paragraph["asis_4"]], "targets": [paragraph["wi_ch_1"]]},
        {"sources": [paragraph["asis_5"]], "targets": [paragraph["sop_4"], paragraph["wi_ch_2"]]},
    ]})


def _record_batch(rec: Recorder) -> None:
    """Batch tab, Same · Similar view: 6.4 and 6.5 stand word for word in WI 3.4 · 3.5 (Same text, checked beforehand) and go in one save.
    5.7 is only Similar (most of its words are in SOP 4.4), is left unchecked and waits for scene "lineSuggestion". The knobs are left out:
    the server judges with its defaults, and the player lets the person's own knob values through (frontend/src/lib/practice/player.ts FREE_FIELDS)."""
    listed = rec.get("/exact-matches")["items"]
    shown = [(item["paragraph_id"], item["kind"], item["is_preselected"]) for item in listed]
    wanted = [(rec.targets["asis_6_4"], "same", True), (rec.targets["asis_6_5"], "same", True), (rec.targets["asis_5_7"], "similar", False)]
    if shown != wanted:
        raise RuntimeError(f"the Batch list is not 6.4 · 6.5 as Same text and 5.7 as Similar: {shown} — scene 'batch' reads out exactly that")
    # What batch-panel sends for the checked rows (frontend/src/lib/assign-model.ts buildExactSendCommand)
    rec.write("/exact-matches/send", {"items": [
        {
            "paragraph_id": item["paragraph_id"], "target_paragraph_id": item["target_paragraph_id"],
            "split_target_ids": [split["target_paragraph_id"] for split in item["split"]],
            "place_ids": [place["target_paragraph_id"] for place in item["places"]],
            "line_target_ids": [line_id for place in item["split"] or item["places"] for line_id in place["line_ids"]],
        }
        for item in listed if item["is_preselected"]
    ]})


def _record_one_line(rec: Recorder) -> None:
    """5.6 went to SOP 4.2 beforehand, but its last line went to WI 2.3: that line alone gets a place of its own (the rest keeps 4.2, so the
    paragraph is never left half sent — scene "added" needs every As-is paragraph decided)."""
    line = _find_asis_line(rec, MOVED_LINE)
    if line["paragraph_id"] != rec.targets["asis_5_6"]:
        raise RuntimeError(f"{MOVED_LINE!r} is not a line of 5.6 — scene 'line' needs it there")
    rec.targets["moved_line"] = line["id"]
    rec.save({"op": "set", "sources": [{"kind": "line", "id": line["id"]}], "targets": [_paragraph(rec.targets["wi_2_3"])]})


def _record_suggested_lines(rec: Recorder) -> None:
    """5.7 went into two lines of the long SOP 4.4: its first suggestion names those lines (reason lines) and offers to send to them alone
    (can_send_lines — section_rank.can_send_reason_lines), so the save carries line targets instead of the section. Compare (C) on the
    sent card ends the scene."""
    asked = rec.bodies[rec.reads[-1][f"POST /bundles/{rec.bundle_id}/recommendations"]]
    first = next(item for item in asked["items"] if item["paragraph_id"] == rec.targets["asis_5_7"])["candidates"][0]
    if first["paragraph_id"] != rec.targets["sop_4_4"] or not first["can_send_lines"] or len(first["reason_line_ids"]) != 2:
        raise RuntimeError(f"the first suggestion of 5.7 is not SOP 4.4 with two lines to send to: {first} — scene 'lineSuggestion' needs that card")
    rec.save({
        "op": "set", "sources": [_paragraph(rec.targets["asis_5_7"])],
        "targets": [{"kind": "line", "id": line_id} for line_id in first["reason_line_ids"]],
    })
    # The scene then opens Compare on the card: one line the same, one with words changed (the title is not in those two lines)
    state = next(item for item in rec.get("/mappings")["paragraphs"] if item["id"] == rec.targets["asis_5_7"])
    rec.targets["card_5_7"] = state["cards"][0]["id"]
    counts = rec.get(f"/mappings/{rec.targets['card_5_7']}/compare")["places"][0]["counts"]
    if (counts["same"], counts["changed"]) != (1, 1):
        raise RuntimeError(f"Compare of 5.7 is not one line the same and one changed: {counts} — the scene reads out struck-through and green words")


def _record_table(rec: Recorder) -> None:
    """The table with its caption becomes an object and goes to WI 2.1 — redo this scene when table and figure handling changes."""
    lines = [
        line for document in rec.get("/paragraphs?side=asis")["documents"] for line in document["lines"]
        if line["paragraph_id"] == rec.targets["asis_5_4"] and line["table_index"] is not None and not line["hidden"]
    ]
    line_ids = [line["id"] for line in lines]
    rec.targets["table_head"] = line_ids[0]
    gate = rec.ask("/object-gate", {"asis_line_ids": line_ids, "tobe_line_ids": []})["asis"]
    if gate is None or gate["state"] != "object":
        raise RuntimeError(f"the practice table is not an object: {gate} (caption {TABLE_CAPTION!r})")
    sent = rec.write("/object-sends", {
        "objects": [{"side": "asis", "line_ids": line_ids, "name": gate["name"]}],
        "ops": [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in line_ids], "targets": [_paragraph(rec.targets["wi_2_1"])]}],
    })
    rec.targets["asis_table"] = sent["objects"][0]["paragraph_id"]


def _find_asis_line(rec: Recorder, text: str) -> dict[str, Any]:
    """The one visible As-is line with this text, anywhere in the document."""
    (line,) = [
        line for document in rec.get("/paragraphs?side=asis")["documents"] for line in document["lines"]
        if not line["hidden"] and line["text"] == text
    ]
    return line


def _record_figure(rec: Recorder) -> None:
    """The figure in a cell of the step table leaves with the caption of its cell and goes to SOP 4.3."""
    (figure,) = [
        line for document in rec.get("/paragraphs?side=asis")["documents"] for line in document["lines"]
        if line["paragraph_id"] == rec.targets["asis_6_1"] and line["kind"] == "figure"
    ]
    rec.targets["figure_line"] = figure["id"]
    gate = rec.ask("/object-gate", {"asis_line_ids": [figure["id"]], "tobe_line_ids": []})["asis"]
    if gate is None or gate["state"] != "object" or gate["n_captions"] != 1:
        raise RuntimeError(f"the practice figure is not an object with its caption: {gate}")
    rec.write("/object-sends", {
        "objects": [{"side": "asis", "line_ids": [figure["id"]], "name": gate["name"]}],
        "ops": [{"op": "set", "sources": [{"kind": "line", "id": figure["id"]}], "targets": [_paragraph(rec.targets["sop_4_3"])]}],
    })


def _record_attach(rec: Recorder) -> None:
    """A sentence broken over two lines: its second half starts with a number and was read as a paragraph of its own."""
    line = _find_asis_line(rec, MISCUT_LINE)
    if line["paragraph_id"] == rec.targets["asis_6_2"]:
        raise RuntimeError(f"{MISCUT_LINE!r} no longer opens a paragraph — scene 'cut' needs a line that is cut wrongly")
    rec.targets["asis_miscut"] = line["paragraph_id"]
    rec.edit("attach_up", line)


def _record_new_paragraph(rec: Recorder) -> None:
    """A title without a number sits inside the paragraph before it: start a new paragraph there, then send it."""
    line = _find_asis_line(rec, BURIED_TITLE)
    if line["paragraph_id"] != rec.targets["asis_6_3"]:
        raise RuntimeError(f"{BURIED_TITLE!r} is not inside 6.3 — scene 'merged' needs a title that was swallowed")
    rec.targets["buried_line"] = line["id"]
    rec.edit("new_paragraph", line)
    rec.targets["asis_buried"] = _find_asis_line(rec, BURIED_TITLE)["paragraph_id"]
    rec.save({"op": "set", "sources": [_paragraph(rec.targets["asis_buried"])], "targets": [_paragraph(rec.targets["wi_3_3"])]})


def _record_notes(rec: Recorder) -> None:
    """The notes of an old SOP have no number, so they are read as lines of the step above: each picked line opens a paragraph of its own
    (new_paragraph with payload.each), then both go to WI 1.4 in one save."""
    lines = [_find_asis_line(rec, text) for text in NOTE_LINES]
    if any(line["paragraph_id"] != rec.targets["asis_6_6"] or not line["can_start"] for line in lines):
        raise RuntimeError(f"{NOTE_LINES!r} are not lines of 6.6 that can open a paragraph — scene 'notes' splits them off")
    (document,) = rec.get("/paragraphs?side=asis")["documents"]
    for name, line in zip(("note_line_1", "note_line_2"), lines, strict=True):
        rec.targets[name] = line["id"]
    rec.write("/paragraph-edits", {
        "op": "new_paragraph", "document_id": document["id"], "line_ids": [line["id"] for line in lines], "payload": {"each": True},
    }, revision_key="base_revision")
    for name, text in zip(("asis_note_1", "asis_note_2"), NOTE_LINES, strict=True):
        rec.targets[name] = _find_asis_line(rec, text)["paragraph_id"]
    rec.save({
        "op": "set", "sources": [_paragraph(rec.targets["asis_note_1"]), _paragraph(rec.targets["asis_note_2"])],
        "targets": [_paragraph(rec.targets["wi_1_4"])],
    })


def _record_hidden(rec: Recorder) -> None:
    """2 was hidden beforehand, so the numbers skip from 1 to 3: with the hidden lines on, ⋯ → Show paragraph on its row, then send it to SOP 2."""
    (document,) = rec.get("/paragraphs?side=asis")["documents"]
    paragraph_id = rec.targets["asis_2"]
    if not next(paragraph for paragraph in document["paragraphs"] if paragraph["id"] == paragraph_id)["hidden"]:
        raise RuntimeError("As-is 2 is not hidden — scene 'hidden' needs a paragraph that looks missing")
    line_ids = _list_paragraph_lines(document, paragraph_id)
    rec.write("/paragraph-edits", {"op": "show", "document_id": document["id"], "line_ids": line_ids}, revision_key="base_revision")
    rec.save({"op": "set", "sources": [_paragraph(paragraph_id)], "targets": [_paragraph(rec.targets["sop_2"])]})


def _record_deleted_undo_redo(rec: Recorder) -> None:
    """Delete, Ctrl+Z, Ctrl+Y: redo sends the undone save once more (frontend/src/lib/redo-model.ts), so the third write is the first again."""
    deleted = {"op": "set", "sources": [_paragraph(rec.targets["asis_5_5"])], "targets": [{"kind": "deleted"}]}
    rec.save(deleted)
    rec.write("/mappings/undo", {})
    rec.save(deleted)


def _record_two_texts(rec: Recorder) -> None:
    state = next(item for item in rec.get("/mappings")["paragraphs"] if item["id"] == rec.targets["asis_5_2"])
    card_id = state["cards"][0]["id"]
    rec.targets["card_5_2"] = card_id
    rec.save({"op": "edit_row", "mapping_id": card_id, "change_summary": {"source": "picklist", "text": SUMMARY_PICK, "lang": "ko"}})
    rec.save({"op": "edit_row", "mapping_id": card_id, "justification_extra": JUSTIFICATION_PICK})


def _record_justification_everywhere(rec: Recorder) -> None:
    """Batch tab, Justification view: the text picked in scene "texts" sits on two rows now and is reworded on both in one save."""
    rec.write("/justifications/replace", {"from": JUSTIFICATION_PICK, "to": JUSTIFICATION_NEW}, free=("to",))


def _record_new_content(rec: Recorder) -> None:
    rec.save({"op": "mark", "mark": "added", "paragraph_ids": [rec.targets["wi_2_4"]]})


def _record_sheet_text(rec: Recorder) -> None:
    """The last scene writes right in the result table: 5.3 went to two places and stands in one row, so one text goes to both cards."""
    sheet = rec.get("/export/preview")["sheets"][0]
    at = sheet["column_keys"].index("change")
    row = next(row for row in sheet["rows"] if row["meta"]["paragraph_id"] == rec.targets["asis_5_3"])
    if len(row["meta"]["card_ids"]) != 2 or at not in row["meta"]["missing_cols"]:
        raise RuntimeError(f"5.3 is not one row of two places with an empty Change summary: {row['meta']} — scene 'result' writes there")
    first, *others = row["meta"]["card_ids"]
    rec.save({
        "op": "edit_row", "mapping_id": first, "also_ids": others, "change_summary": {"source": "manual", "text": SHEET_SUMMARY},
    }, free=("text",))


def _record_sheet_steps(rec: Recorder) -> None:
    """Number only for every To-be Step No. of the table — what frontend/src/lib/step-level-model.ts buildRuleMap · buildLevelOps sends."""
    rows = [row for row in rec.get("/export/preview")["sheets"][0]["rows"] if row["meta"].get("groups")]
    places = [place for row in rows for group in row["meta"]["groups"] for step in group["steps"] for place in step["places"]]
    by_level: dict[int, list[int]] = {}
    for place in places:
        level = place["rules"][STEP_RULE_NUMBER]
        if place["card_id"] is not None and level != place["level"] and place["card_id"] not in by_level.get(level, []):
            by_level.setdefault(level, []).append(place["card_id"])
    rec.save(*({"op": "step_level", "mapping_ids": ids, "level": level} for level, ids in by_level.items()))


SCENES = (
    _record_suggestion, _record_own_choice, _record_two_places, _record_pairs, _record_batch, _record_one_line, _record_suggested_lines,
    _record_table, _record_figure, _record_deleted_undo_redo, _record_attach, _record_new_paragraph, _record_notes, _record_hidden, _record_two_texts, _record_justification_everywhere, _record_new_content,
    _record_sheet_text, _record_sheet_steps,
)


def build_recording() -> dict[str, Any]:
    """Run once per process — the app reads its database address when it is imported."""
    with tempfile.TemporaryDirectory(prefix="sopa-practice-") as directory:
        _set_environment(directory)
        from fastapi.testclient import TestClient

        from app.main import app

        with TestClient(app) as client:
            _reserve_bundle_id(Path(directory) / "practice.db")
            rec = Recorder(client)
            _seed(rec)
            rec.read_state()
            for record in SCENES:
                record(rec)
    return {"bundleId": rec.bundle_id, "targets": rec.targets, "bodies": rec.bodies, "revisions": rec.revisions, "reads": rec.reads, "writes": rec.writes}


def render_recording() -> str:
    """One answer per line, so that a changed answer shows as a changed line."""
    recording = build_recording()
    from app.clock import now

    bodies = ",\n".join(json.dumps(body, ensure_ascii=False, separators=(",", ":")) for body in recording.pop("bodies"))
    rest = json.dumps(recording, ensure_ascii=False, indent=1)
    text = f'{rest[:-2]},\n "bodies": [\n{bodies}\n ]\n}}\n'
    # A date of today in the answers would pass the check now and fail it tomorrow
    left = [stamp for stamp in (now().strftime("%Y-%m-%d"), now().strftime("%Y%m%d")) if stamp in text]
    if left:
        raise RuntimeError(f"the recording still holds today's date {left} — freeze that value in `_freeze`")
    return text


def main(argv: list[str]) -> int:
    text = render_recording()
    if "--check" in argv:
        return 0 if OUT.exists() and OUT.read_text(encoding="utf-8") == text else 1
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT} ({len(text) // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
