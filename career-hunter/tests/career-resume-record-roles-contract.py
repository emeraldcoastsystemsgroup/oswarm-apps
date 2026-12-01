# CHANGE LOG
# -----------------------------------------------------------------------------
# SEQ | AUTHOR                                    | DESCRIPTION
# -----------------------------------------------------------------------------
# 1 | maintainer@emeraldcoastsystemsgroup.com | Production Career 1.79.3, 2026-11-28, documents written by Generate again: one résumé gave two early roles the dates of an "Early career" line over both ("2000 to 2002" where the record holds 2000 to 2001 and 2001 to 2002), another listed one job twice. A made-up person shaped like those packets (linked client engagement, a long title the model shortens, an employer the model writes without its city, two short early jobs at one employer) through the REAL generate_for, the reviewer's revision and the packet writer, with only the model, the PDF converters and the posting row replaced: every job the résumé shows is shown once, with its recorded title, employer and dates, the model's tailored bullets kept; the writer's last check writes the record's dates over a wrong span, prints a job written twice once, and refuses a dated job at a recorded employer that is none of the jobs recorded there, or a wrong date it was kept from repairing, writing no résumé file; the whole generation of a résumé holding such a job fails with that reason (no résumé file, no application.json), and a preparation records it as resume_record_mismatch. Red on store main c1e9c213 (Career 1.79.3).
"""Record-roles contract: a written résumé shows each recorded job once, with its recorded dates, or is not written."""
from __future__ import annotations

import contextlib
import copy
import json
import os
import sys
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch

PACKAGE_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PACKAGE_ROOT / "engine"))
os.environ["JOBHUNTER_MULTIUSER"] = "1"
os.environ["JOBHUNTER_STORE"] = "sqlite"

from jobhunter import docx_resume, generate, prepare, profile, role_plan  # noqa: E402

try:
    from jobhunter import role_truth  # noqa: E402
except ImportError:  # store main before this check: the checks below then fail instead of the import
    role_truth = None

CHECKS: list = []
LONG_TITLE = "Senior Delivery Manager, Strategic Accounts (Customer Success Office, East Region)"
SHORT_TITLE = "Senior Delivery Manager, Strategic Accounts"
MOTORS_TITLE = "Senior Integration Developer / Systems Analyst (Innovation Lead)"
MOTORS_ORG = "Tailspin Motors, Dayton, OH"
EARLY_ORG = "Cabinetry Works, Oregon"
TAILORED = {"fabrikam": ["Designed premium-account solutions for the region", "Won the region's largest renewal"],
            "tailspin": ["Connected the plant floor to the order system"]}


def check(name: str, condition, detail: str = "") -> None:
    """@description Record one named check. @param name - Check name. @param condition - Truthy when it passed.
    @param detail - Shown when it failed. @returns None."""
    CHECKS.append((name + (f" ({detail})" if detail and not condition else ""), bool(condition)))


def roles() -> list:
    """@description A made-up person's recorded jobs: a current firm with one client engagement under it, three ended
    jobs (one with a long title, one whose employer carries its city) and two short early jobs at one employer.
    @returns The roles, as Work history saves them."""
    return [
        {"id": "lag", "title": "Founder / Principal", "org": "Lighthouse Advisory Group (LAG)", "start": "2025-03",
         "end": None, "engagements_heading": "Selected Client Engagements",
         "deliverables": ["Founded the advisory practice after a long enterprise career"]},
        {"id": "northwind", "parent_role_id": "lag", "title": "LAG Client Engagement",
         "org": "Northwind Lending - Commercial Finance", "start": "2025-03", "end": None,
         "deliverables": ["Raw note: replacing the loan ledger"]},
        {"id": "contoso", "title": "Director, Platform Operations", "org": "Contoso Federal", "start": "2019-06",
         "end": "2025-02", "deliverables": ["Ran platform operations for four programs"]},
        {"id": "fabrikam", "title": LONG_TITLE, "org": "Fabrikam Systems", "start": "2014-01", "end": "2019-05",
         "deliverables": ["Raw note: premium account designs", "Raw note: presales support"]},
        {"id": "tailspin", "title": MOTORS_TITLE, "org": MOTORS_ORG, "start": "2008-10", "end": "2013-05",
         "deliverables": ["Raw note: plant floor integrations"]},
        {"id": "helpdesk", "title": "Help Desk Technician", "org": EARLY_ORG, "start": "2000", "end": "2001",
         "deliverables": ["Raw note: kept the office network running"]},
        {"id": "warehouse", "title": "Warehouse Shift Supervisor", "org": EARLY_ORG, "start": "2001", "end": "2002",
         "deliverables": ["Raw note: ran the night shift"]},
    ]


def person() -> dict:
    """@description The made-up person's whole profile. @returns Profile dict."""
    return {"profile": {"name": "Dana Example", "email": "dana@example.invalid", "location": "Testville"},
            "roles": roles(), "skills": {"Platform": {"items": ["Python", "Kubernetes"]}}}


def experience(dash: str = " - ") -> list:
    """@description What the model wrote, shaped like the failing packets: the long title without its parenthesis, the
    employer without its city, and one "Early Career" line over the two early jobs dated 2000 to 2002.
    @param dash - How the client's employer separator is written (the reviewer writes it after the dash cleanup).
    @returns The experience entries."""
    return [
        {"role": "R1", "title": "Founder / Principal", "org": "Lighthouse Advisory Group (LAG)", "span": "Mar 2025 to Present",
         "bullets": ["Built the practice's first two client programs"]},
        {"role": "R2", "title": "LAG Client Engagement", "org": "Northwind Lending" + dash + "Commercial Finance",
         "span": "Mar 2025 to Present", "bullets": ["Moved the lender onto a new loan system"]},
        {"role": "R3", "title": "Director, Platform Operations", "org": "Contoso Federal", "span": "Jun 2019 to Feb 2025",
         "bullets": ["Cut platform incidents by a third"]},
        {"role": "R4", "title": SHORT_TITLE, "org": "Fabrikam Systems", "span": "Jan 2014 to May 2019",
         "bullets": list(TAILORED["fabrikam"])},
        {"title": MOTORS_TITLE, "org": "Tailspin Motors", "span": "Oct 2008 to May 2013", "bullets": list(TAILORED["tailspin"])},
        {"title": "Early Career", "org": EARLY_ORG, "span": "2000 to 2002",
         "bullets": ["Ran the help desk and later the warehouse night shift"]},
    ]


def answer() -> dict:
    """@description The scripted model's whole answer. @returns {resume, cover}."""
    return {"resume": {"headline": "Platform and solutions leader", "summary": "Leads platform operations with Python.",
                       "competencies": ["Platform operations"], "experience": experience(), "skills": ["Python"],
                       "certifications": [], "education": [], "clearance": ""},
            "cover": {"greeting": "Dear Hiring Manager,", "paragraphs": ["Draft."], "closing": "Sincerely,"}}


class _Result:
    def __init__(self, row):
        self._row = row

    def fetchone(self):
        return self._row


class _Conn:
    """The posting row generate_for reads, and nothing else."""

    def execute(self, sql, params=()):
        if "FROM postings p JOIN companies" in sql:
            return _Result({"id": 7, "company_id": 1, "company": "Target Co", "title": "Platform Director",
                            "location": "Remote", "description": "Lead platform operations in Python. " * 40,
                            "url": "https://example.invalid/7", "ats_job_id": "REQ-7", "status": "new"})
        return _Result({"status": "new"} if "SELECT status FROM postings" in sql else None)

    def commit(self):
        return None

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


def _generate(revision=None, prof=None, model=None):
    """@description The REAL generate_for for the made-up person (or `prof`), the model scripted to write `model` (or
    answer()) and the reviewer bot asking for `revision` when one is given, the PDF converters off.
    @returns (application.json, packet folder)."""
    def scripted(system, prompt, max_tokens=0, bot=None, **_kw):
        if bot == "career-resume-reviewer":
            return json.dumps({"passed": revision is None, "issues": [] if revision is None else ["Tighten it."],
                               "revised_resume": revision, "reviewer_notes": "checked"})
        if "DRAFT COVER" in prompt:
            return json.dumps({"greeting": "Dear Hiring Manager,", "paragraphs": ["Polished."], "closing": "Sincerely,"})
        return json.dumps(model or answer())

    with patch.object(profile, "load", return_value=prof or person()), patch.object(generate.enrich, "provider", return_value="scripted"), \
            patch.object(generate.enrich, "complete", side_effect=scripted), patch.object(generate.db, "connect", _Conn), \
            patch.object(generate.db, "set_status", lambda *a, **k: None), patch.object(generate.db, "user_set", lambda *a, **k: None), \
            patch.object(docx_resume, "soffice_convert", lambda *a, **k: None), \
            patch.object(generate, "_render_pdf", lambda html, pdf: pdf.write_bytes(b"%PDF-1.4 scripted")):
        result = generate.generate_for(7)
    folder = Path(result["dir"])
    return json.loads((folder / "application.json").read_text(encoding="utf-8")), folder


def _docx_text(path: Path) -> str:
    """@description The words of a Word file's body. @param path - The .docx. @returns Its document.xml text."""
    with zipfile.ZipFile(path) as package:
        return package.read("word/document.xml").decode("utf-8")


def _jobs(resume: dict) -> dict:
    """@description Which recorded job each experience entry is, by its recorded title and employer (separators aside).
    @param resume - A written résumé. @returns {role id: [entries]}."""
    anchor = generate.role_hierarchy.anchor
    found: dict = {}
    for item in resume.get("experience") or []:
        for role in roles():
            if anchor(item.get("title")) == anchor(role["title"]) and anchor(item.get("org")) == anchor(role["org"]):
                found.setdefault(role["id"], []).append(item)
    return found


def _recorded_span(role_id: str) -> str:
    """@description A recorded job's dates as the résumé writes them. @param role_id - Its id. @returns The span."""
    prof = person()
    return next(entry["span"] for entry in role_plan.plan(prof) if prof["roles"][entry["index"]]["id"] == role_id)


def early_roles_show_their_dates() -> None:
    """@description The production shape: an "Early Career" line over two early jobs at one employer, dated 2000 to
    2002. Each job is shown with its own recorded title and dates; the merged span is nowhere in the documents."""
    record, folder = _generate()
    resume = record["generated"]["resume"]
    jobs = _jobs(resume)
    early = [(item["title"], item["span"]) for item in resume["experience"] if item.get("org") == EARLY_ORG]
    check("the two early jobs are each shown, most recent first, with their recorded dates",
          early == [("Warehouse Shift Supervisor", "2001 to 2002"), ("Help Desk Technician", "2000 to 2001")],
          f"{early}")
    check("every job the résumé shows reads its recorded dates",
          all(item.get("span") == _recorded_span(role_id) for role_id, items in jobs.items() for item in items),
          f"{[(k, [i.get('span') for i in v]) for k, v in jobs.items()]}")
    spans = {role["org"]: set() for role in roles()}
    for role in roles():
        spans[role["org"]].add(_recorded_span(role["id"]))
    written = [(item.get("org"), item.get("span")) for item in resume["experience"]]
    check("every entry reads the dates of one of the jobs recorded at its employer",
          all(any(span in spans[org] for org in spans if role_plan.same_org(item_org, org)) for item_org, span in written),
          f"{written}")
    texts = {name: (folder / f"{name}.html").read_text(encoding="utf-8") for name in ("Resume_ATS", "Resume_Premium", "Resume_1page")}
    texts["Resume_ATS.docx"] = _docx_text(folder / "Resume_ATS.docx")
    check("no document carries the span the record does not hold (2000 to 2002)",
          not any("2000 to 2002" in text for text in texts.values()) and "2000 to 2002" not in json.dumps(resume),
          f"{[name for name, text in texts.items() if '2000 to 2002' in text]}")
    check("the ATS, premium and one-page pages and the Word résumé show both recorded spans",
          all("2000 to 2001" in text and "2001 to 2002" in text for text in texts.values()),
          f"{[name for name, text in texts.items() if '2000 to 2001' not in text or '2001 to 2002' not in text]}")
    check("the merged line's sentence is not put under one of the two jobs",
          all(not item.get("bullets") for item in resume["experience"] if item.get("org") == EARLY_ORG), f"{early}")
    check("the packet records what the writer's check found to put right",
          isinstance(record.get("role_truth"), dict) and record["role_truth"].get("repeated") == [], f"{record.get('role_truth')}")


def shortened_jobs_are_written_once(revision=None) -> None:
    """@description The two production shapes: the model wrote one job's title without its parenthesis and another
    job's employer without its city. Each job is printed once, under its recorded title and employer, with the
    model's tailored bullets, and neither is restored beside the model's copy; the client engagement stays under its
    employer. @param revision - The reviewer bot's revision, written after the dash cleanup, or None."""
    record, folder = _generate(revision)
    resume = record["generated"]["resume"]
    jobs = _jobs(resume)
    via = "after the reviewer's revision: " if revision else ""
    check(via + "each recorded job is written exactly once", len(resume["experience"]) == 7
          and sorted(jobs) == sorted(role["id"] for role in roles()) and all(len(items) == 1 for items in jobs.values()),
          f"{[(item.get('title'), item.get('org'), item.get('span')) for item in resume['experience']]}")
    long_job, motors = (jobs.get("fabrikam") or [{}])[0], (jobs.get("tailspin") or [{}])[0]
    check(via + "the shortened title is written as recorded, with the model's tailored bullets",
          long_job.get("title") == LONG_TITLE and long_job.get("bullets") == TAILORED["fabrikam"], f"{long_job}")
    check(via + "the employer written without its city is written as recorded, with the model's tailored bullets",
          motors.get("org") == MOTORS_ORG and motors.get("bullets") == TAILORED["tailspin"], f"{motors}")
    carried = record.get("roles_carried") or {}
    check(via + "neither job was restored from the record beside the model's copy",
          not {"R4", "R5"} & set(carried.get("restored") or []), f"{carried}")
    child = (jobs.get("northwind") or [{}])[0]
    check(via + "the client engagement stays under its employer", child.get("parent_role_id") == "lag", f"{child}")
    html = (folder / "Resume_ATS.html").read_text(encoding="utf-8")
    check(via + "the rendered résumé names each of the two jobs once and none of the record's raw notes",
          html.count("(Customer Success Office, East Region)") == 1 and html.count("Tailspin Motors") == 1 and "Raw note" not in html,
          f"{html.count('(Customer Success Office, East Region)')} {html.count('Tailspin Motors')}")


def _revision() -> dict:
    """@description The reviewer bot's revision: the same shortened jobs, after the packet's dash cleanup."""
    revised = copy.deepcopy(answer()["resume"])
    revised["experience"] = [{key: value for key, value in item.items() if key != "role"} for item in experience(", ")]
    revised["summary"] = "Leads platform operations in Python."
    return revised


def _packet(entries: list, extra: list | None = None) -> dict:
    """@description A written packet handed straight to the writer. @param entries - Its experience.
    @param extra - Its Additional Experience. @returns {resume, cover}."""
    unkeyed = [{key: value for key, value in item.items() if key != "role"} for item in entries]   # carry took the keys off
    resume = {"headline": "Platform leader", "summary": "Leads platforms.", "competencies": ["Delivery"], "skills": ["Python"],
              "certifications": [], "education": [], "clearance": "", "experience": copy.deepcopy(unkeyed)}
    if extra is not None:
        resume["additional_experience"] = copy.deepcopy(extra)
    return {"resume": resume, "cover": {"greeting": "Hi,", "paragraphs": ["Ok."], "closing": "Best,"}}


def _write(packet: dict, folder: Path):
    """@description The packet writer (generate._packet_files) on a packet, the PDF converters off.
    @returns (paths, None) or (None, the error it refused with)."""
    ctx = {"contact": person()["profile"], "company": "Target Co", "title": "Platform Director",
           "job_url": "https://example.invalid/7", "today": "November 28, 2026"}
    with patch.object(docx_resume, "soffice_convert", lambda *a, **k: None), \
            patch.object(generate, "_render_pdf", lambda html, pdf: pdf.write_bytes(b"%PDF-1.4 scripted")):
        try:
            return generate._packet_files(folder, packet, ctx, roles=roles()), None
        except Exception as error:  # the refusal under test; any other error fails the checks that read it
            return None, error


def _written(folder: Path) -> list:
    return sorted(path.name for path in folder.glob("Resume_*"))


def writer_puts_it_right(root: Path) -> None:
    """@description The writer's last check on packets handed straight to it: a wrong span takes the recorded dates, a
    job written twice (the record's restored copy beside the model's) is printed once with the tailored bullets, and a
    job the experience shows is not shown again under Additional Experience."""
    wrong = experience()[:3]
    wrong[2] = dict(wrong[2], span="2018 to 2024")
    restored = {"title": LONG_TITLE, "org": "Fabrikam Systems", "span": "Jan 2014 to May 2019",
                "bullets": ["Raw note: premium account designs", "Raw note: presales support"]}
    twice = wrong + [restored, experience()[3]]
    again = {"title": "Director, Platform Operations", "org": "Contoso Federal", "span": "2019 to 2025",
             "bullets": ["Cut platform incidents by a third, again"]}
    packet = _packet(twice, extra=[again])
    paths, error = _write(packet, root / "right")
    resume = packet["resume"]
    contoso = (_jobs(resume).get("contoso") or [{}])
    check("the writer writes the record's dates over a wrong span", error is None and len(contoso) == 1
          and contoso[0].get("span") == "Jun 2019 to Feb 2025", f"{error} {contoso}")
    html = (root / "right" / "Resume_ATS.html").read_text(encoding="utf-8") if error is None else ""
    check("the written page shows the recorded dates, not the wrong ones",
          "Jun 2019 to Feb 2025" in html and "2018 to 2024" not in html)
    long_job = _jobs(resume).get("fabrikam") or []
    check("the writer prints a job written twice once, with the tailored bullets",
          len(long_job) == 1 and long_job[0].get("bullets") == TAILORED["fabrikam"], f"{long_job}")
    check("a job the experience shows is not shown again under Additional Experience",
          not resume.get("additional_experience") and html.count("Director, Platform Operations") == 1,
          f"{resume.get('additional_experience')}")
    receipt = (paths or {}).get("role_truth") or {}
    check("the writer's receipt names what it put right",
          "R3" in (receipt.get("dated") or []) and receipt.get("repeated") == ["R4"] and receipt.get("other_sections") == 1,
          f"{receipt}")


def writer_refuses(root: Path) -> None:
    """@description A forced mismatch the record cannot put right (a dated job at a recorded employer that is none of
    the jobs recorded there), and a wrong date the writer was kept from repairing: the writer refuses, names what is
    wrong, and writes no résumé file."""
    invented = experience()[:3] + [{"title": "Chief Scientist", "org": "Contoso Federal", "span": "1995 to 1996",
                                    "bullets": ["Invented a lab"]}]
    _paths, error = _write(_packet(invented), root / "invented")
    check("the writer refuses a dated job at a recorded employer that is none of its jobs there",
          role_truth is not None and isinstance(error, role_truth.RecordMismatch), f"{type(error).__name__}: {error}")
    check("the refusal names the job and its dates", "Chief Scientist" in str(error) and "1995 to 1996" in str(error), f"{error}")
    check("no résumé file was written for it", not _written(root / "invented"), f"{_written(root / 'invented')}")
    wrong = experience()[:3]
    wrong[2] = dict(wrong[2], span="2018 to 2024")
    held = patch.object(role_truth, "_repair", lambda *a, **k: {}) if role_truth else contextlib.nullcontext()
    with held:
        _paths, error = _write(_packet(wrong), root / "forced")
    check("with its repair kept from running, the writer refuses the wrong date",
          role_truth is not None and isinstance(error, role_truth.RecordMismatch)
          and "2018 to 2024" in str(error) and "Jun 2019 to Feb 2025" in str(error), f"{type(error).__name__}: {error}")
    check("and writes no résumé file", not _written(root / "forced"), f"{_written(root / 'forced')}")


def generation_refuses() -> None:
    """@description The whole generation with a dated job no record holds at a recorded employer: two recorded stints
    under one title, and the model dating one "Engineer" entry 2010 to 2011, which is neither. generate_for fails with
    the reason, no résumé file and no application.json are written, and a preparation records the writer's own
    reason, never preparation_failed."""
    stints = {"profile": {"name": "Sam Example", "email": "sam@example.invalid"}, "skills": {},
              "roles": [{"title": "Engineer", "org": "Example Works", "start": "2015-02", "end": "2017-03",
                         "deliverables": ["Raw note: built the first line"]},
                        {"title": "Engineer", "org": "Example Works", "start": "2019-04", "end": "2022-05",
                         "deliverables": ["Raw note: ran the second line"]}]}
    model = answer()
    model["resume"]["experience"] = [
        {"title": "Engineer", "org": "Example Works", "span": "Apr 2019 to May 2022", "bullets": ["Ran the second line"]},
        {"title": "Engineer", "org": "Example Works", "span": "2010 to 2011", "bullets": ["Built a line"]}]
    saved, generate.APP_DIR = generate.APP_DIR, generate.APP_DIR.parent / "refused-applications"
    try:
        _generate(prof=stints, model=model)
        error = None
    except Exception as failure:  # the refusal under test
        error = failure
    finally:
        packets, generate.APP_DIR = generate.APP_DIR, saved
    check("generation fails with the reason when the résumé holds a dated job the record does not",
          role_truth is not None and isinstance(error, role_truth.RecordMismatch) and "2010 to 2011" in str(error),
          f"{type(error).__name__}: {error}")
    written = sorted(path.name for path in packets.rglob("*") if path.is_file()) if packets.exists() else []
    check("and writes no résumé file and no application.json", packets.exists() and written == [],
          f"{packets.exists()} {written}")
    reason = getattr(prepare, "failure_reason", None)
    check("a preparation records the writer's own reason for it",
          reason is not None and role_truth is not None and reason(role_truth.RecordMismatch(["x"])) == "resume_record_mismatch"
          and reason(RuntimeError("boom")) == "preparation_failed" and reason(ValueError("renderer_unavailable")) == "renderer_unavailable")


def binder_rules() -> None:
    """@description Which recorded jobs one written entry stands for, by what it says (role_plan.stands_for)."""
    entries = role_plan.plan(person())
    keys = lambda item, **kw: [entry["key"] for entry in role_plan.stands_for(item, entries, **kw)] \
        if hasattr(role_plan, "stands_for") else ["no stands_for"]
    check("a title written without its parenthesis is that job",
          keys({"title": SHORT_TITLE, "org": "Fabrikam Systems", "span": "2014 to 2019"}) == ["R4"])
    check("an employer written without its city is that job", keys({"title": MOTORS_TITLE, "org": "Tailspin Motors"}) == ["R5"])
    check("an early-career line over two jobs at one employer stands for both",
          sorted(keys({"title": "Early Career", "org": EARLY_ORG, "span": "2000 to 2002"})) == ["R6", "R7"])
    check("a role key naming another job binds nothing", keys({"role": "R3", "title": SHORT_TITLE, "org": "Fabrikam Systems"}) == [])
    check("an employer the record never names binds nothing", keys({"title": SHORT_TITLE, "org": "Elsewhere Inc"}) == [])
    check("a dated entry under another title at an employer named more widely binds nothing by its dates alone",
          keys({"title": "Volunteer Board Member", "org": "Contoso Federal Foundation", "span": "2018 to 2025"}) == [])
    check("an untitled line over the early jobs, dated within them, stands for the ones it touches",
          sorted(keys({"title": "Early career", "org": EARLY_ORG, "span": "2001"})) == ["R6", "R7"])
    check("strict: Additional Experience binds only the same title", keys({"title": "Early Career", "org": EARLY_ORG,
                                                                           "span": "2000 to 2002"}, strict=True) == [])
    stints = {"roles": [{"title": "Engineer", "org": "Example", "start": "2015-02", "end": "2017-03"},
                        {"title": "Engineer", "org": "Example", "start": "2019-04", "end": "2022-05"}]}
    plan = role_plan.plan(stints)
    found = role_plan.stands_for({"title": "Engineer", "org": "Example", "span": "2019 to 2022"}, plan) \
        if hasattr(role_plan, "stands_for") else []
    check("two stints with one title: the one whose years the entry writes", [entry["span"] for entry in found] == ["Apr 2019 to May 2022"])


def main() -> int:
    """@description Run every section and print a JSON summary. @returns Exit code 0 or 1."""
    with tempfile.TemporaryDirectory(prefix="career-record-roles-") as tmp:
        root = Path(tmp)
        generate.APP_DIR = root / "applications"
        for section in (binder_rules, early_roles_show_their_dates, shortened_jobs_are_written_once,
                        lambda: shortened_jobs_are_written_once(_revision()), lambda: writer_puts_it_right(root),
                        lambda: writer_refuses(root), generation_refuses):
            try:
                section()
            except Exception as error:  # a section that cannot run is a failed check, never a silent pass
                check(f"{getattr(section, '__name__', 'section')} ran ({type(error).__name__}: {str(error)[:200]})", False)
    failed = [name for name, ok in CHECKS if not ok]
    print(json.dumps({"checks": len(CHECKS), "failed": failed}))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
