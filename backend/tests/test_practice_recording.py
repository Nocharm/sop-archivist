"""frontend/src/lib/practice/recording.json must match what the backend answers today, and the sample documents must still carry the scenes."""

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from scripts.dump_practice import OUT


def _load() -> dict[str, Any]:
    return json.loads(OUT.read_text(encoding="utf-8"))


def _read(recording: dict[str, Any], state: int, key: str) -> Any:
    return recording["bodies"][recording["reads"][state][key.replace("{b}", f"/bundles/{recording['bundleId']}")]]


def _suggestions(recording: dict[str, Any], paragraph: str, state: int = 0) -> list[int]:
    items = _read(recording, state, "POST {b}/recommendations")["items"]
    item = next(item for item in items if item["paragraph_id"] == recording["targets"][paragraph])
    return [candidate["paragraph_id"] for candidate in item["candidates"]]


def test_practice_recording_is_current() -> None:
    # A process of its own: the script seeds its own database, and the app reads the database address when it is imported
    check = subprocess.run(
        [sys.executable, "-m", "scripts.dump_practice", "--check"], cwd=Path(__file__).resolve().parents[1],
        capture_output=True, text=True, timeout=120,
    )
    assert check.returncode == 0, (
        "The Assign practice replays recorded answers, and the backend now answers differently. Regenerate with "
        "`.venv/bin/python -m scripts.dump_practice`, then walk through /practice (smoke `ONLY=\"practice:\"`) to see that the scenes "
        f"still make sense.\n{check.stderr[-2000:]}"
    )


def _state_after(recording: dict[str, Any], path: str) -> int:
    """The state the first write to this path leads to."""
    return next(at for at, write in enumerate(recording["writes"]) if write["path"].endswith(path)) + 1


def test_scene_two_sends_to_the_first_suggestion() -> None:
    recording = _load()
    assert _suggestions(recording, "asis_5_1")[0] == recording["targets"]["wi_1_1"]


def test_scene_three_target_is_not_suggested() -> None:
    recording = _load()
    assert recording["targets"]["wi_2_2"] not in _suggestions(recording, "asis_5_2"), (
        "Scene 3 teaches picking a To-be paragraph the suggestions miss. Reword 5.2 or WI 2.2 in scripts/practice_docs.py."
    )


def test_split_paragraph_gets_its_place_as_the_first_suggestion() -> None:
    # Scene 9 sends the paragraph it has just made with Enter — the first suggestion must be WI 3.3
    recording = _load()
    made = next(at for at, write in enumerate(recording["writes"]) if write["body"].get("op") == "new_paragraph") + 1
    assert _suggestions(recording, "asis_buried", made)[0] == recording["targets"]["wi_3_3"]


def test_hidden_paragraph_looks_missing_then_goes_to_its_first_suggestion() -> None:
    # Scene "hidden": As-is 2 starts hidden (the numbers skip from 1 to 3), is shown again and sent with Enter — the first suggestion must be SOP 2
    recording = _load()
    (document,) = _read(recording, 0, "GET {b}/paragraphs?side=asis")["documents"]
    hidden = {paragraph["label"] for paragraph in document["paragraphs"] if paragraph["hidden"]}
    assert "2" in hidden and not {"1", "3"} & hidden
    shown = next(at for at, write in enumerate(recording["writes"]) if write["body"].get("op") == "show") + 1
    assert _suggestions(recording, "asis_2", shown)[0] == recording["targets"]["sop_2"]


def test_one_line_leaves_its_paragraph_split_not_half_sent() -> None:
    # Scene "line" sends the last line of 5.6 elsewhere — the rest keeps 5.6's place, so the New tab can still open later
    recording = _load()
    line = {"kind": "line", "id": recording["targets"]["moved_line"]}
    sent = next(
        at for at, write in enumerate(recording["writes"]) if any(line in op.get("sources", []) for op in write["body"].get("ops", []))
    )
    states = {state["id"]: state["state"] for state in _read(recording, sent, "GET {b}/mappings")["paragraphs"]}
    assert states[recording["targets"]["asis_5_6"]] == "assigned"
    states = {state["id"]: state["state"] for state in _read(recording, sent + 1, "GET {b}/mappings")["paragraphs"]}
    assert states[recording["targets"]["asis_5_6"]] == "split"


def test_batch_scene_has_one_text_on_two_rows() -> None:
    # Scene "justification" clicks the first text of the Batch Justification view (assign-batch-just-edit-0) and teaches that it changes
    # every row with that text — it must be the text scene "texts" picked, on two rows
    recording = _load()
    replaced = _state_after(recording, "/justifications/replace")
    write = recording["writes"][replaced - 1]
    assert write["free"] == ["to"]
    items = _read(recording, replaced - 1, "GET {b}/justifications")["items"]
    assert [(item["text"], item["rows"]) for item in items] == [(write["body"]["from"], 2)], (
        "The scene clicks the only text of the list and its coach text says 2 rows (practice.justification.done)"
    )


def test_new_tab_opens_before_scene_added() -> None:
    recording = _load()
    marked = next(at for at, write in enumerate(recording["writes"]) if any(op.get("op") == "mark" for op in write["body"].get("ops", [])))
    to_be_only = _read(recording, marked, "GET {b}/to-be-only")
    assert to_be_only["undecided_asis"] == 0
    assert recording["targets"]["wi_2_4"] in [item["paragraph_id"] for item in to_be_only["remaining"]]


def test_notes_scene_makes_one_paragraph_of_each_note() -> None:
    # Scene "notes": the two notes are lines of 6.6 that already went with it; each becomes an undecided paragraph, then both go to WI 1.4
    recording = _load()
    targets = recording["targets"]
    split = next(at for at, write in enumerate(recording["writes"]) if write["body"].get("payload") == {"each": True})
    notes = [targets["asis_note_1"], targets["asis_note_2"]]
    before = {state["id"] for state in _read(recording, split, "GET {b}/mappings")["paragraphs"]}
    assert not before & set(notes)
    for at, wanted in ((split + 1, []), (split + 2, [targets["wi_1_4"]])):
        states = {state["id"]: state for state in _read(recording, at, "GET {b}/mappings")["paragraphs"]}
        assert [[target["paragraph_id"] for target in states[note]["targets"]] for note in notes] == [wanted, wanted]


def test_result_scene_writes_both_places_and_leaves_no_chapter_before_a_number() -> None:
    # Scene "result": 5.3 is one row of two places, its typed text goes to both, and Number only turns "Chapter 2, 2.3" into "2.3" (practice.result.*)
    recording = _load()
    assert recording["writes"][-2]["free"] == ["text"]
    last = len(recording["reads"]) - 1
    def read_row(state: int) -> list[str]:
        sheet = _read(recording, state, "GET {b}/export/preview")["sheets"][0]
        (row,) = [row for row in sheet["rows"] if row["meta"]["paragraph_id"] == recording["targets"]["asis_5_3"]]
        return [row["cells"][sheet["column_keys"].index(key)] for key in ("to_step_no", "change")]
    assert read_row(last - 2) == ["① 4.2\n② Chapter 2, 2.3", ""]
    assert read_row(last) == ["① 4.2\n② 2.3", recording["writes"][-2]["body"]["ops"][0]["change_summary"]["text"]]


def test_pair_scene_keeps_as_is_in_order_and_stacks_one_to_two() -> None:
    # Scene "pair": 4 · 5 with SOP 4, WI Chapter 1 · Chapter 2 open the pair window in Tree order (4 → SOP 4, 5 → Chapter 1, Chapter 2 left over).
    # S and [ make 4 → Chapter 1 and 5 → SOP 4 + Chapter 2 — the To-be order must stay SOP before WI, or the steps the guide reads out no longer fit
    recording = _load()
    targets = recording["targets"]
    (sop, wi) = _read(recording, 0, "GET {b}/paragraphs?side=tobe")["documents"]
    assert (sop["doc_no"], wi["doc_no"]) == ("SOP-QC-2001", "WI-QC-2001")
    sent = next(at for at, write in enumerate(recording["writes"]) if any(op.get("op") == "pairs" for op in write["body"].get("ops", []))) + 1
    states = {state["id"]: state for state in _read(recording, sent, "GET {b}/mappings")["paragraphs"]}
    placed = {name: [target["paragraph_id"] for target in states[targets[name]]["targets"]] for name in ("asis_4", "asis_5")}
    assert placed == {"asis_4": [targets["wi_ch_1"]], "asis_5": [targets["sop_4"], targets["wi_ch_2"]]}
    before = {state["id"]: state for state in _read(recording, sent - 1, "GET {b}/mappings")["paragraphs"]}
    assert not before[targets["asis_4"]]["targets"] and not before[targets["asis_5"]]["targets"]


def test_batch_scene_lists_two_same_texts_checked_and_one_similar() -> None:
    # Scene "batch": the guide reads out 6.4 · 6.5 as Same text (checked beforehand, "Send 2") and 5.7 as Similar with its score (practice.batch.look)
    recording = _load()
    targets = recording["targets"]
    sent = _state_after(recording, "/exact-matches/send")
    listed = _read(recording, sent - 1, "GET {b}/exact-matches")["items"]
    assert [(item["paragraph_id"], item["kind"], item["is_preselected"]) for item in listed] == [
        (targets["asis_6_4"], "same", True), (targets["asis_6_5"], "same", True), (targets["asis_5_7"], "similar", False),
    ]
    assert listed[2]["score"] == 87, "practice.batch.look (en · ko) names this score — change the two messages with it"
    write = recording["writes"][sent - 1]
    assert [item["paragraph_id"] for item in write["body"]["items"]] == [targets["asis_6_4"], targets["asis_6_5"]]
    assert not {"hit", "min_chars", "meaning"} & write["body"].keys(), "the knobs are the person's own — the player lets any value through"
    left = _read(recording, sent, "GET {b}/exact-matches")["items"]
    assert [item["paragraph_id"] for item in left] == [targets["asis_5_7"]], "practice.batch.back says only 5.7 is left"


def test_line_suggestion_scene_sends_to_the_two_lines_the_first_card_names() -> None:
    # Scene "lineSuggestion": the first suggestion of 5.7 is the long SOP 4.4 with its 4th and 5th body lines ("Lines 4–5" on the card —
    # practice.lineSuggestion.look · slot) and the line slot; the save carries those lines, and Compare then shows one line the same and one changed
    recording = _load()
    targets = recording["targets"]
    line_kind = {"kind": "line"}
    sent = next(
        at for at, write in enumerate(recording["writes"])
        if any(op.get("targets") and all(target["kind"] == "line" for target in op["targets"]) for op in write["body"].get("ops", []))
    )
    asked = _read(recording, sent, "POST {b}/recommendations")["items"]
    first = next(item for item in asked if item["paragraph_id"] == targets["asis_5_7"])["candidates"][0]
    assert first["paragraph_id"] == targets["sop_4_4"] and first["can_send_lines"]
    (sop, _) = _read(recording, sent, "GET {b}/paragraphs?side=tobe")["documents"]
    body = [line["id"] for line in sop["lines"] if line["paragraph_id"] == targets["sop_4_4"] and not line["hidden"]][1:]
    assert first["reason_line_ids"] == body[3:5], "the card must read Lines 4–5 (the guide says so)"
    (op,) = recording["writes"][sent]["body"]["ops"]
    assert op["targets"] == [line_kind | {"id": line_id} for line_id in body[3:5]]
    compare = _read(recording, sent + 1, f"GET {{b}}/mappings/{targets['card_5_7']}/compare")["places"][0]
    assert (compare["counts"]["same"], compare["counts"]["changed"]) == (1, 1), "practice.lineSuggestion.compareRead reads out the changed words"


def test_deleted_scene_redoes_the_save_it_undid() -> None:
    # Scene "deleted": Delete, Ctrl+Z, Ctrl+Y — redo sends the undone save again, so the write after the undo is the first one once more
    recording = _load()
    undo = next(at for at, write in enumerate(recording["writes"]) if write["path"].endswith("/mappings/undo"))
    assert recording["writes"][undo + 1]["body"] == recording["writes"][undo - 1]["body"]
    assert recording["writes"][undo - 1]["body"]["ops"][0]["targets"] == [{"kind": "deleted"}]


def test_texts_scene_finds_5_2_under_texts_to_write_until_both_are_filled() -> None:
    # Scene "texts" turns on the Texts to write filter and fills in both texts of 5.2 — the row needs a text before, and none after
    recording = _load()
    first = next(at for at, write in enumerate(recording["writes"]) if any(op.get("op") == "edit_row" for op in write["body"].get("ops", [])))

    def read_card(state: int) -> dict[str, Any]:
        states = _read(recording, state, "GET {b}/mappings")["paragraphs"]
        (card,) = next(item for item in states if item["id"] == recording["targets"]["asis_5_2"])["cards"]
        return card

    before, after = read_card(first), read_card(first + 2)
    assert before["state"] == "changed" and before["no_change_summary"] and before["no_justification"]
    assert not after["no_change_summary"] and not after["no_justification"]
