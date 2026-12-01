# CHANGE LOG
# -----------------------------------------------------------------------------
# SEQ | AUTHOR                                    | DESCRIPTION
# -----------------------------------------------------------------------------
# 1 | maintainer@emeraldcoastsystemsgroup.com | Production Career 1.79.3, 2026-11-28 (documents written by Generate again): an outside check of the written résumés against the person's own record found "dates for <an early job> should read 2000 to 2001" and "job listed 2 times", and both stayed after the documents were written again. Nothing between the last writing pass and the files compared the résumé's jobs with the record. hold() is that last check, run by the packet writer (generate._packet_files) before any file is made: each recorded job the résumé shows takes its recorded title, employer and dates (role_plan.as_recorded), an entry over several jobs is one entry each, a job shown twice (in one section or two) is shown once with its tailored bullets, and what is still wrong after that (a dated job at a recorded employer that is none of the jobs recorded there, or anything the repair did not put right) stops the writing with the reason (RecordMismatch). The receipt goes into application.json as role_truth.
"""The last check of a written résumé before any file is made: each recorded job it shows, once, with its recorded dates."""
from __future__ import annotations

import sys

from . import role_hierarchy, role_plan

_OTHER_SECTIONS = ("additional_experience", "open_source")
_SECTION_NAMES = {"additional_experience": "Additional Experience", "open_source": "Open Source"}


class RecordMismatch(RuntimeError):
    """
    @description A written résumé Career makes no file of: what it shows of the person's jobs does not match their
    record, and nothing in the record puts it right. `reason` is the code a preparation receipt records.
    @param problems - Each thing that does not match, as a sentence.
    """

    reason = "resume_record_mismatch"

    def __init__(self, problems: list):
        self.problems = list(problems)
        super().__init__("the résumé does not match your record: " + "; ".join(self.problems))


def _label(item: dict) -> str:
    title, org = role_plan._text(item.get("title")), role_plan._text(item.get("org"))
    return f"{title} at {org}" if title and org else (title or org or "an entry")


def _tailored(item: dict, role: dict) -> int:
    """How many of an entry's bullets are not the record's own notes, word for word (a restored copy has none)."""
    notes = {role_plan._words(note) for note in role.get("deliverables") or []}
    return sum(1 for bullet in item.get("bullets") or [] if role_plan._words(bullet) not in notes)


def _keep_tailored(kept: dict, copy: dict, role: dict) -> None:
    """The copy that stays keeps its own bullets, unless they are only the record's notes and the other copy's are
    not."""
    if not _tailored(kept, role) and _tailored(copy, role):
        kept["bullets"] = list(copy.get("bullets") or [])


def _once(experience: list, entries: list, roles: list) -> tuple:
    """One experience entry per recorded job: a later entry that is a job an earlier entry shows is folded into the
    earlier one, which keeps its place. @returns (entries, [keys folded], {key: the entry that shows it})."""
    kept, shown, folded = [], {}, []
    for item in experience:
        found = role_plan.stands_for(item, entries)
        key = found[0]["key"] if len(found) == 1 else None
        if key is None or key not in shown:
            if key is not None:
                shown[key] = item
            kept.append(item)
            continue
        _keep_tailored(shown[key], item, roles[found[0]["index"]])
        folded.append(key)
    return kept, folded, shown


def _other_sections(resume: dict, entries: list, roles: list, shown: dict) -> int:
    """A recorded job the experience shows is not shown again under Additional Experience or Open Source (the same
    title at the same employer): that copy is taken out, its bullets kept when the experience entry's are the record's.
    @returns How many copies were taken out."""
    removed = 0
    for section in _OTHER_SECTIONS:
        items = resume.get(section)
        if not isinstance(items, list):
            continue
        kept = []
        for item in items:
            found = role_plan.stands_for(item, entries, strict=True) if isinstance(item, dict) else []
            if len(found) == 1 and found[0]["key"] in shown:
                _keep_tailored(shown[found[0]["key"]], item, roles[found[0]["index"]])
                removed += 1
                continue
            kept.append(item)
        resume[section] = kept
    return removed


def _repair(resume: dict, entries: list, roles: list, fold) -> dict:
    """Put right from the record what can be: recorded titles, employers and dates, an entry over several jobs as one
    each (no bullets taken from the record here), each job once, and the employer/client grouping the record holds.
    @returns {dated, split, repeated, other_sections}."""
    written = [item for item in resume.get("experience") or [] if isinstance(item, dict)]
    experience, dated, split = role_plan.as_recorded(written, entries, roles, fold=fold, bullets=False)
    experience, folded, shown = _once(experience, entries, roles)
    removed = _other_sections(resume, entries, roles, shown)
    experience = role_hierarchy.packet(experience, entries, {"roles": roles})
    for item in experience:
        item.pop("role", None)
    resume["experience"] = experience
    return {"dated": dated, "split": split, "repeated": folded, "other_sections": removed}


def _entry_problems(item: dict, entries: list, roles: list, shown: set) -> list:
    """What one experience entry shows that the record does not."""
    found = role_plan.stands_for(item, entries)
    span = role_plan._text(item.get("span"))
    if len(found) > 1:
        return [f"{_label(item)} ({span or 'undated'}) stands for {len(found)} of your jobs"]
    if not found:
        employer = any(role_plan.same_org(item.get("org"), entry["org"]) for entry in entries)
        return [f"{_label(item)} ({span}) is none of the jobs your record holds there"] if span and employer else []
    entry, out = found[0], []
    if entry["key"] in shown:
        out.append(f"{_label(item)} is listed twice")
    shown.add(entry["key"])
    if role_plan.dates_recorded(entry, roles[entry["index"]]) and span != entry["span"]:
        out.append(f"the dates for {_label(item)} read {span or 'nothing'}; your record says {entry['span']}")
    return out


def problems(resume: dict, entries: list, roles: list) -> list:
    """
    @description What a written résumé shows of the person's jobs that their record does not: a job listed twice (in
    the experience, or again under another section), a job's dates other than its recorded ones, an entry over several
    jobs, and a dated entry at an employer the record holds that is none of the jobs recorded there.
    @param resume - The written résumé. @param entries - role_plan.plan() of the record.
    @param roles - The record's roles. @returns Sentences; [] when it matches.
    """
    out, shown = [], set()
    for item in resume.get("experience") or []:
        if isinstance(item, dict):
            out += _entry_problems(item, entries, roles, shown)
    for section in _OTHER_SECTIONS:
        for item in resume.get(section) or []:
            found = role_plan.stands_for(item, entries, strict=True) if isinstance(item, dict) else []
            if len(found) == 1 and found[0]["key"] in shown:
                out.append(f"{_label(item)} is listed again under {_SECTION_NAMES[section]}")
    return out


def hold(resume: dict, roles, fold=None, today=None) -> dict:
    """
    @description The packet writer's last step before any file: the written résumé, put right from the record
    (_repair), must show each recorded job once with its recorded dates; anything still wrong stops the writing.
    @param resume - The written résumé, changed in place. @param roles - The recorded roles of the profile it was
    written from (none: nothing to hold it to). @param fold - The packet's text cleanup for words taken from the record.
    @param today - The date the plan is read on (today when omitted). @returns {dated, split, repeated, other_sections}.
    @throws RecordMismatch naming each thing that does not match.
    """
    roles = roles if isinstance(roles, list) else []
    entries = role_plan.plan({"roles": roles}, today)
    receipt = _repair(resume, entries, roles, fold)
    found = problems(resume, entries, roles)
    if found:
        print("career résumé not written, it does not match the record: " + "; ".join(found),
              file=sys.stderr, flush=True)
        raise RecordMismatch(found)
    return receipt
