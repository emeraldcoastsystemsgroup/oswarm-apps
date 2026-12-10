# CHANGE LOG
# -----------------------------------------------------------------------------
# SEQ | AUTHOR                                    | DESCRIPTION
# -----------------------------------------------------------------------------
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.67.3 (Roger, 2026-11-16: "the system isnt using my most recent expierence to generate the resume ... it would leave out my active role"): which recorded roles every generated résumé carries, in which order, and the check that holds each generation to it. The model was handed the whole profile with the current role first and left it out (5 of the 6 packets made since it was added), because the prompt let it drop roles for relevance and nothing after the model call looked. Now the prompt lists the roles to carry, and carry() puts back any the model left out, from the role's own recorded title, employer, dates and bullets, most recent first.
# 2 | maintainer@emeraldcoastsystemsgroup.com | Preserve explicit employer/client hierarchy with independent records, subtle indentation and consistent editor/export identity.
# 3 | maintainer@emeraldcoastsystemsgroup.com | Preserve recorded month/year precision and restore dates only for uniquely anchored roles without changing legacy role-carry or sorting policy.
# 4 | maintainer@emeraldcoastsystemsgroup.com | 1.76.1 (Roger, 2026-11-25: his Honeycomb résumé listed "Technical Quality Manager (TQM), SAP MaxAttention, embedded at ExxonMobil" and "...(Embedded at ExxonMobil)" as two jobs, both Jun 2011 to Dec 2013): drop_repeats keeps one entry per job when the model writes the same title at the same employer for the same span twice, the one bound to the recorded role first.
# 5 | maintainer@emeraldcoastsystemsgroup.com | Production 1.79.3, 2026-11-28 (documents written by Generate again): one résumé listed a job twice, another gave two early jobs one "Early career" line dated 2000 to 2002 where the record holds 2000 to 2001 and 2001 to 2002. carry bound a written entry to its recorded job only by an exact title and employer (the hierarchy's anchors, whenever the profile links a client engagement), so a title the model shortened (its parenthesis left off) or an employer written without its city bound nothing: the job read as left out and was restored from the record beside the model's tailored copy, which drop_repeats did not see as the same job; and only such an exact entry had its dates written from the record, so a line over several jobs kept the span the model made up. stands_for now says which recorded jobs an entry is, by what it writes (the same title and employer; else, at the same employer, its title shortened or lengthened, the recorded years deciding between several; else, for a line over several jobs or an employer written as recorded, the jobs there its span holds, a line also those it touches), and as_recorded writes their recorded title, employer and dates over the entry's own, keeping its bullets, or writes an entry over several jobs as one entry each. _recorded_spans and _date_matches are gone: as_recorded does what they did for every bound entry. The ROLES TO CARRY rule asks for the listed dates too.
# 6 | maintainer@emeraldcoastsystemsgroup.com | 1.82.2: skip roles marked exclude_from_resume in plan(), match same-employer roles by stands_for() ahead of employer-wide matching in _ordered() so multiple roles at one employer always sort strictly reverse-chronological, and raise RESTORED_OLDER_BULLETS from 2 to 3.
# 7 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: exclude internal career_db schema/meta notes (_is_internal_note, such as project_ledger references and raw note markers) in _restored() and carry() so internal notes never appear on a résumé.
"""Which recorded roles a generated résumé carries, in which order, and the check that holds every generation to it.

The model writes the words; this module decides which roles are on the page. A role the candidate holds now (no end
month, or an end that says Present or current) and every role that ended within YEARS_CARRIED years is its own entry
in the résumé's experience, most recent first, with the title and employer the main résumé records. Older roles stay
the model's choice (condensed or left out, as the prompt asks). lib/career-resume-roles.js applies the same rules to
packets made before this check, and tests/career-resume-roles-parity.test.mjs holds the two to one answer.
"""
from __future__ import annotations

import datetime
import re
from . import role_hierarchy

YEARS_CARRIED = 20
RESTORED_BULLETS = 4          # a current role the model left out comes back with up to this many recorded bullets
RESTORED_OLDER_BULLETS = 3    # an ended required role comes back with substantive 3-bullet depth
_CURRENT_WORDS = ("present", "current", "currently", "now", "today", "ongoing")
_SAYS_CURRENT = re.compile(r"\b(present|current|currently|now|today|ongoing)\b", re.I)
_MONTH_NAMES = (("jan", "january"), ("feb", "february"), ("mar", "march"), ("apr", "april"), ("may",),
                ("jun", "june"), ("jul", "july"), ("aug", "august"), ("sep", "sept", "september"),
                ("oct", "october"), ("nov", "november"), ("dec", "december"))
_MONTHS = {name: number for number, names in enumerate(_MONTH_NAMES, start=1) for name in names}
_ORG_NOISE = {"inc", "llc", "ltd", "corp", "corporation", "co", "company", "the", "plc", "gmbh", "lp", "llp"}
_UNPLACED = (1, (9999, 12), (0, 0))   # an undatable first entry: after recorded current roles, before ended ones
_LAST = (-1, (0, 0), (0, 0))           # an undatable entry after every datable one stays at the end


def _text(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def month(value, last: bool = False):
    """
    @description The (year, month) a recorded date names, or None. A year alone is its January as a start and its
    December as an end, so 2019 to 2019-05 still orders. Reads 2019-03, 2019-03-01, 03/2019, Mar 2019 and 2019.
    @param value - A role's start or end as recorded.
    @param last - Whether the date ends a span (a bare year then means December, and the last year wins).
    @returns (year, month) or None.
    """
    text = _text(value).lower()
    for pattern, year_first in ((r"\b(\d{4})[-/.](\d{1,2})\b", True), (r"\b(\d{1,2})[-/.](\d{4})\b", False)):
        found = re.search(pattern, text)
        if found:
            year, number = (found.group(1), found.group(2)) if year_first else (found.group(2), found.group(1))
            if 1900 <= int(year) <= 2100 and 1 <= int(number) <= 12:
                return int(year), int(number)
    named = re.search(r"\b([a-z]{3,9})\.?,?\s+(\d{4})\b", text)
    if named and named.group(1) in _MONTHS:
        return int(named.group(2)), _MONTHS[named.group(1)]
    years = re.findall(r"\b(19\d{2}|20\d{2})\b", text)
    if not years:
        return None
    return (int(years[-1]), 12) if last else (int(years[0]), 1)


def is_current(role: dict) -> bool:
    """@description A role the candidate holds now: no end recorded, or an end that says Present or current.
    @param role - One profile role. @returns Whether it is current."""
    end = role.get("end")
    if end is None:
        return True
    text = _text(end).lower()
    return not text or any(text == word or text.startswith(word + " ") for word in _CURRENT_WORDS)


def _display_date(value) -> str:
    """Display only the precision recorded in one supported date; ordering's inferred months never reach text."""
    value = _text(value)
    numeric = re.fullmatch(r"(19\d{2}|20\d{2}|2100)(?:[-/.](\d{1,2})(?:[-/.]\d{1,2})?)?", value)
    reverse = re.fullmatch(r"(\d{1,2})[-/.](19\d{2}|20\d{2}|2100)", value)
    named = re.fullmatch(r"([a-z]{3,9})\.?,?\s+(19\d{2}|20\d{2}|2100)", value.lower())
    if numeric:
        year, number = int(numeric[1]), int(numeric[2]) if numeric[2] else None
    elif reverse:
        year, number = int(reverse[2]), int(reverse[1])
    elif named and named[1] in _MONTHS:
        year, number = int(named[2]), _MONTHS[named[1]]
    else:
        return ""
    if number is None:
        return str(year)
    return f"{_MONTH_NAMES[number - 1][0].title()} {year}" if 1 <= number <= 12 else ""


def _span(role: dict, current: bool) -> str:
    first = _display_date(role.get("start"))
    final = "Present" if current else _display_date(role.get("end"))
    if not first:
        return final
    if not final or first == final:
        return first
    return f"{first} to {final}"


def _rank(role: dict, current: bool):
    end = (9999, 12) if current else (month(role.get("end"), last=True) or (0, 0))
    return (1 if current else 0, end, month(role.get("start")) or (0, 0))


def _required(role: dict, current: bool, year: int) -> bool:
    if current:
        return True
    dated = month(role.get("end"), last=True) or month(role.get("start"))
    return bool(dated) and dated[0] >= year - YEARS_CARRIED


def plan(prof: dict, today: datetime.date | None = None) -> list:
    """
    @description Every recorded role with a title or employer, most recent first: a current role first, then the
    latest end, then the latest start. `required` marks the roles every generated résumé must carry.
    @param prof - The loaded career profile (roles as the main résumé and Work history record them).
    @param today - The date "within YEARS_CARRIED years" is measured from (today when omitted).
    @returns [{key, index, title, org, span, current, required, rank}], where key is R<place in the profile>.
    """
    year = (today or datetime.date.today()).year
    entries = []
    for index, role in enumerate((prof or {}).get("roles") or []):
        if not isinstance(role, dict) or role.get("exclude_from_resume") is True or not (_text(role.get("title")) or _text(role.get("org"))):
            continue
        current = is_current(role)
        entries.append({"key": f"R{index + 1}", "index": index, "title": _text(role.get("title")),
                        "org": _text(role.get("org")), "span": _span(role, current), "current": current,
                        "required": _required(role, current, year), "rank": _rank(role, current)})
    role_hierarchy.require_parents(entries, (prof or {}).get("roles") or [])
    entries.sort(key=lambda entry: entry["rank"], reverse=True)
    return entries


def prompt_block(entries: list) -> str:
    """
    @description The generation prompt's ROLES TO CARRY block: each required role with its key, title, employer and
    dates, current roles marked, in the order the résumé shows them. '' when the profile records no such role.
    @param entries - plan() output.
    @returns The prompt text.
    """
    required = [entry for entry in entries if entry["required"]]
    if not required:
        return ""
    lines = [f'- {e["key"]}: {e["title"]} | {e["org"]} | {e["span"] or "dates not recorded"}'
             + (" | CURRENT ROLE" if e["current"] else "") for e in required]
    return (
        "\n\nROLES TO CARRY (hard rule; from the candidate's main résumé and Work history, most recent first):\n"
        + "\n".join(lines)
        + "\nEvery role listed above MUST be its own entry in \"experience\", in this order, with that title, that "
        "employer and those dates. A CURRENT ROLE is work the candidate does today: it comes first and its span ends "
        "in Present. Never leave a listed role out to save space, for relevance, or because another rule keeps some "
        "of its wording out: keep the role and leave out only that wording. Its bullets come only from that role's own "
        "recorded bullets. "
        "Roles not listed may be condensed or left out as described above. Add \"role\": \"<its key, e.g. R1>\" to "
        "each experience entry you write for a listed role.\n"
    )


def _words(value) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", _text(value).lower().replace("&", " and ")).split())


def _org_words(value) -> str:
    return " ".join(word for word in _words(value).split() if word not in _ORG_NOISE)


def same_org(first, second) -> bool:
    """@description Whether two employer names are the same employer, spacing, case, punctuation and company
    suffixes aside, or one names the other whole. @param first - A name. @param second - A name. @returns bool"""
    a, b = _org_words(first), _org_words(second)
    if not a or not b:
        return False
    return a == b or f" {a} " in f" {b} " or f" {b} " in f" {a} "


def roles_of(item: dict, entries: list, strict: bool = False) -> list:
    """
    @description The planned roles one generated entry stands for: the key it names; else, for each role, the same
    employer (when either side names no employer, the same title). A current role also needs the same title or a
    span that runs to the present, so an older job at the same employer never stands in for it. `strict` needs the
    title too.
    @param item - One generated experience entry. @param entries - plan() output. @param strict - Require the title.
    @returns The matching plan entries.
    """
    key = _text(item.get("role")).upper()
    named = [entry for entry in entries if key and entry["key"] == key]
    if named:
        return named
    title = _words(item.get("title"))
    found = []
    for entry in entries:
        titled = bool(title) and title == _words(entry["title"])
        both_named = bool(entry["org"]) and bool(_text(item.get("org")))
        employer = same_org(item.get("org"), entry["org"]) if both_named else titled
        if not employer or (strict and not titled):
            continue
        if entry["current"] and not (titled or _SAYS_CURRENT.search(_text(item.get("span")))):
            continue
        found.append(entry)
    return found


def missing(resume: dict, entries: list) -> list:
    """@description The required roles a résumé's experience does not carry. @param resume - A generated résumé.
    @param entries - plan() output. @returns plan entries, most recent first."""
    carried = {entry["key"] for item in (resume or {}).get("experience") or [] if isinstance(item, dict)
               for entry in roles_of(item, entries)}
    return [entry for entry in entries if entry["required"] and entry["key"] not in carried]


def _span_rank(span):
    text = _text(span)
    if not text:
        return None
    if _SAYS_CURRENT.search(text):
        return (1, (9999, 12), month(re.split(r"\s+to\s+|[-–—]", text)[0]) or (0, 0))
    end, start = month(text, last=True), month(text)
    return (0, end, start) if end else None


def _ordered(experience: list, entries: list, written: int, matching=roles_of):
    """Most recent first, by each entry's recorded role (or its own span). An entry Career cannot date keeps its place
    after the entry before it; one the model wrote (the first `written` entries) after every datable entry it wrote,
    such as an "Early career" line, stays last."""
    found = []
    for item in experience:
        roles = stands_for(item, entries) or matching(item, entries)
        found.append(max(entry["rank"] for entry in roles) if roles else _span_rank(item.get("span")))
    last = max((position for position, rank in enumerate(found[:written]) if rank is not None), default=-1)
    ranks, previous = [], _UNPLACED
    for position, rank in enumerate(found):
        rank = rank if rank is not None else (previous if position < last else _LAST)
        ranks.append(rank)
        previous = rank
    order = sorted(range(len(experience)), key=lambda position: ranks[position], reverse=True)
    return [experience[position] for position in order], order != list(range(len(experience)))


_INTERNAL_NOTE = re.compile(
    r"\bproject_ledger\b|^\s*raw\s+note\s*:|\bcovers\s+most\s+engagements\s+in\s+the\b|\bsee\s+(?:attached\s+|project\s+)?addendum\b",
    re.I,
)


def _is_internal_note(bullet: str) -> bool:
    """Whether a recorded deliverable or bullet is an internal career_db schema/meta note rather than résumé prose."""
    return bool(_INTERNAL_NOTE.search(_text(bullet)))


def _restored(entry: dict, role: dict, embargo, named=False) -> dict:
    bullets = [_text(item) for item in role.get("deliverables") or [] if _text(item) and not _is_internal_note(item)]
    if embargo:
        bullets = [item for item in bullets if not any(term in item.lower() for term in embargo)]
    count = RESTORED_BULLETS if entry["current"] else RESTORED_OLDER_BULLETS
    return {"title": entry["title"], "org": entry["org"], "span": entry["span"], "bullets": bullets[:count],
            **({"role": entry["key"]} if named else {})}


def _take_misplaced(resume: dict, entries: list, carried: set, matching=roles_of) -> list:
    """A required role the model wrote under another section (by its key, or its employer and title) moves back."""
    moved = []
    for section in ("additional_experience", "open_source"):
        items = resume.get(section)
        if not isinstance(items, list):
            continue
        kept = []
        for item in items:
            found = matching(item, entries, strict=True) if isinstance(item, dict) else []
            if any(entry["required"] and entry["key"] not in carried for entry in found):
                moved.append(item)
                carried.update(entry["key"] for entry in found)
            else:
                kept.append(item)
        resume[section] = kept
    return moved


# A date as a written span names one: "Oct 2002", "October 2002", "2002-10", "10/2002" or a year alone.
_DATE_TOKEN = re.compile(r"(?:\b[a-z]{3,9}\.?,?\s+)?\b(?:19|20)\d{2}(?:[-/.]\d{1,2}\b)?"
                         r"|\b\d{1,2}[-/.](?:19|20)\d{2}\b", re.I)


def _period(span):
    """@description The months a written span runs between: its first date as the start and its last as the end (a year
    alone is its January as a start and its December as an end), running on to the present when it says Present.
    @param span - A span as written ("Oct 2002 to May 2006", "2000 to 2002", "2024 to Present").
    @returns ((year, month), (year, month)), or None when it names no date."""
    text = _text(span)
    dates = _DATE_TOKEN.findall(text)
    if not dates:
        return None
    start = month(dates[0])
    end = (9999, 12) if _SAYS_CURRENT.search(text) else month(dates[-1], last=True)
    return (start, end) if start and end else None


def _recorded_period(entry: dict):
    """The months a planned role's record runs between (its rank's), or None when its start or end is not recorded."""
    _current, end, start = entry["rank"]
    return (start, end) if start != (0, 0) and end != (0, 0) else None


def _holds(period, entry: dict) -> bool:
    recorded = _recorded_period(entry)
    return bool(period and recorded) and period[0] <= recorded[0] and recorded[1] <= period[1]


def _touches(period, entry: dict) -> bool:
    recorded = _recorded_period(entry)
    return bool(period and recorded) and period[0] <= recorded[1] and recorded[0] <= period[1]


def _same_years(period, entry: dict) -> bool:
    recorded = _recorded_period(entry)
    return bool(period and recorded) and (period[0][0], period[1][0]) == (recorded[0][0], recorded[1][0])


def _within(first: str, second: str) -> bool:
    """Whether the words of one title run in order inside the other's ("Senior Consultant" in "Principal / Senior
    Technology Consultant"): a title shortened or lengthened, never a different word."""
    a, b = first.split(), second.split()
    if not a or not b:
        return False
    shorter, longer = (a, b) if len(a) <= len(b) else (b, a)
    rest = iter(longer)
    return all(word in rest for word in shorter)


def _titled(here: list, title: str, period, strict: bool):
    """The roles at one employer whose title an entry writes: the same words, else (unless strict) one title's words in
    order inside the other's. Between several, the one whose recorded years the entry writes, else those its span
    holds. None when it writes none of their titles."""
    near = [entry for entry in here if title and _words(entry["title"]) == title]
    if not near and not strict:
        near = [entry for entry in here if _within(title, _words(entry["title"]))]
    if not near:
        return None
    if len(near) == 1:
        return near
    same = [entry for entry in near if _same_years(period, entry)]
    return same if len(same) == 1 else [entry for entry in near if _holds(period, entry)]


# A title that names no job but a line over several ("Early career", "Prior roles", "Other experience").
_SUMMARY_TITLE = re.compile(r"\b(?:early|earlier|prior|previous|additional|other|various)\s+"
                            r"(?:career|experience|roles?|positions?|jobs?)\b", re.I)


def _dated(here: list, item: dict, period) -> list:
    """The roles at one employer an entry that writes none of their titles stands for, by its dates. A line over
    several jobs ("Early career", 2000 to 2002) or an untitled entry: the roles there its span holds, else those it
    touches. Any other title: only the roles its span holds at the employer written as recorded, since a span alone at
    an employer named more widely ("Acme Foundation" for "Acme") says nothing of which job it is. None undated."""
    if not period:
        return []
    title = _text(item.get("title"))
    if title and not _SUMMARY_TITLE.search(title):
        written = _org_words(item.get("org"))
        return [entry for entry in here if _org_words(entry["org"]) == written and _holds(period, entry)]
    return [entry for entry in here if _holds(period, entry)] or [entry for entry in here if _touches(period, entry)]


def stands_for(item: dict, entries: list, strict: bool = False) -> list:
    """
    @description The recorded roles one written entry is, by what it writes, never by an id the model added: the one
    role whose title and employer it writes (their words, separators aside); else, at the same employer (or, writing no
    employer, under the same title), the role whose title it writes shortened or lengthened, the recorded years deciding
    between several; else, by its dates (_dated), the roles there its span holds (an "Early career" line dated 2000 to
    2002 over two jobs). A role key the entry carries must name one of them, which is then the only one. `strict` asks
    for the same title words and nothing else (an entry under another section).
    @param item - One written experience entry. @param entries - plan() output. @param strict - Same title words only.
    @returns The plan entries it stands for: one for a job, several for an entry over several jobs, [] for none or when
    it cannot be told which.
    """
    anchor = role_hierarchy.anchor
    found = [entry for entry in entries if anchor(item.get("title")) == anchor(entry["title"])
             and anchor(item.get("org")) == anchor(entry["org"])]
    if len(found) != 1:
        title, org, period = _words(item.get("title")), _text(item.get("org")), _period(item.get("span"))
        here = [entry for entry in entries if same_org(org, entry["org"])] if org else \
            [entry for entry in entries if title and _words(entry["title"]) == title]
        found = _titled(here, title, period, strict)
        if found is None:
            found = [] if strict else _dated(here, item, period)
    key = _text(item.get("role")).upper()
    return [entry for entry in found if entry["key"] == key] if key else found


def dates_recorded(entry: dict, role: dict) -> bool:
    """@description Whether a role's record holds dates a résumé can show whole: a start, and an end or no end
    (current). A record missing either keeps the entry's own span. @param entry - Its plan entry.
    @param role - Its record. @returns bool"""
    return bool(_display_date(role.get("start"))) and (entry["current"] or bool(_display_date(role.get("end"))))


def _identity(item: dict, entry: dict, role: dict, fold, keyed: bool) -> bool:
    """Write a bound entry's recorded title and employer where its own words differ, its recorded dates, and (keyed)
    its role key. @returns Whether its dates were written from the record."""
    for field in ("title", "org"):
        if role_hierarchy.anchor(item.get(field)) != role_hierarchy.anchor(entry[field]):
            item[field] = fold(entry[field]) if fold else entry[field]
    if keyed:
        item["role"] = entry["key"]
    if entry["span"] and dates_recorded(entry, role) and item.get("span") != entry["span"]:
        item["span"] = entry["span"]
        return True
    return False


def _one_each(found: list, roles: list, embargo, fold, bullets: bool) -> list:
    """An entry over several jobs as one entry each, most recent first, with its recorded title, employer and dates. The
    entry's own sentences were about all of them and go under none: a job within YEARS_CARRIED gets its recorded
    bullets as a restored one does, an older job is one line, and with `bullets` off every one is a line."""
    out = []
    for entry in sorted(found, key=lambda planned: planned["rank"], reverse=True):
        piece = _restored(entry, roles[entry["index"]], embargo, named=True)
        if not (bullets and entry["required"]):
            piece["bullets"] = []
        if fold:
            piece["title"], piece["org"] = fold(piece["title"]), fold(piece["org"])
        out.append(piece)
    return out


def as_recorded(experience: list, entries: list, roles: list, embargo=(), fold=None, bullets: bool = True) -> tuple:
    """
    @description The model writes the words, the record decides the jobs: each written entry that is one recorded job
    (stands_for) takes that job's recorded title, employer and dates, keeping its own bullets; an entry over several
    jobs is written as one entry each (_one_each), each carrying its job's role key. Other entries are left as written.
    Where the profile links a client engagement, a bound entry carries its job's role key too: the hierarchy binds
    identity only by exact title and employer plus that key, and two stints under one title need it. (Without links,
    roles_of's employer reading stays as it was: one entry at an employer carries every ended role there.)
    @param experience - Written experience entries (dicts), changed in place. @param entries - plan() output.
    @param roles - The recorded roles plan() read. @param embargo - Terms a restored bullet may not contain.
    @param fold - The packet's text cleanup for words taken from the record, or None. @param bullets - Whether a job
    split out of a merged entry may carry its recorded bullets. @returns (entries, [keys dated from the record],
    how many entries over several jobs were split).
    """
    keyed = role_hierarchy.has_links(roles)
    out, dated, split = [], [], 0
    for item in experience:
        found = stands_for(item, entries) if isinstance(item, dict) else []
        if len(found) > 1:
            split += 1
            out += _one_each(found, roles, embargo, fold, bullets)
            continue
        if len(found) == 1 and _identity(item, found[0], roles[found[0]["index"]], fold, keyed):
            dated.append(found[0]["key"])
        out.append(item)
    return out, dated, split


def carry(resume: dict, entries: list, prof: dict, embargo=()) -> dict:
    """
    @description Hold one generated résumé to the plan: each entry that is a recorded job takes its recorded title,
    employer and dates and an entry over several jobs is one entry each (as_recorded), every required role is an
    experience entry (a role the model wrote elsewhere moves back; one it left out is restored from the recorded title,
    employer, dates and up to RESTORED_BULLETS recorded bullets, without any that name an embargoed term), a current
    role's span runs to the present, and the entries are most recent first. The `role` keys the prompt asked for are
    removed. Nothing is invented: every restored word is the candidate's own record.
    @param resume - The generated résumé, changed in place.
    @param entries - plan() output for the profile the résumé was generated from.
    @param prof - That profile (the roles restored entries are read from).
    @param embargo - Lower-case terms a restored bullet may not contain (the open-source embargo, when it applies).
    @returns {required, restored, moved, reordered, spans, split}: what the check found and did, by role key (spans:
    the jobs whose dates were written from the record; split: how many entries over several jobs were written apart).
    """
    roles = (prof or {}).get("roles") or []
    experience, spans, split = as_recorded([item for item in resume.get("experience") or [] if isinstance(item, dict)],
                                           entries, roles, embargo)
    written = len(experience)
    matching = role_hierarchy.recorded_roles if role_hierarchy.has_links(roles) else roles_of
    carried = {entry["key"] for item in experience for entry in matching(item, entries)}
    misplaced = _take_misplaced(resume, entries, carried, matching)
    moved, moved_spans, moved_split = as_recorded(misplaced, entries, roles, embargo)
    experience += moved
    restored = [entry for entry in entries if entry["required"] and entry["key"] not in carried]
    experience += [_restored(entry, roles[entry["index"]], embargo, matching is role_hierarchy.recorded_roles) for entry in restored]
    experience, reordered = _ordered(experience, entries, written, matching)
    experience = role_hierarchy.packet(experience, entries, prof)
    for section in ("experience", "additional_experience", "open_source"):
        for item in experience if section == "experience" else resume.get(section) or []:
            if isinstance(item, dict):
                item.pop("role", None)
                if isinstance(item.get("bullets"), list) and any(_is_internal_note(b) for b in item["bullets"]):
                    item["bullets"] = [b for b in item["bullets"] if not _is_internal_note(b)]
    resume["experience"] = experience
    return {"required": [entry["key"] for entry in entries if entry["required"]],
            "restored": [entry["key"] for entry in restored], "moved": len(moved),
            "reordered": reordered, "spans": spans + moved_spans, "split": split + moved_split}


def drop_repeats(resume: dict) -> int:
    """
    @description One entry per job. A model can write the same job twice with different punctuation ("..., embedded
    at ExxonMobil" and "... (Embedded at ExxonMobil)"); only one copy binds to the recorded role, and the other would
    print as a second job. An entry with the same title words at the same employer as an earlier one, for the same
    span (or with no span to tell them apart), is dropped; the copy bound to the recorded role (it carries an `id`) is
    the one kept. Two stints with different spans both stay.
    @param resume - The generated résumé, changed in place. @returns How many entries were dropped.
    """
    experience = (resume or {}).get("experience")
    if not isinstance(experience, list):
        return 0
    kept, seen, dropped = [], {}, 0
    for item in experience:
        if not isinstance(item, dict) or not _words(item.get("title")):
            kept.append(item)
            continue
        key, span = (_words(item.get("title")), _org_words(item.get("org"))), _words(item.get("span"))
        place = seen.get(key)
        earlier = kept[place] if place is not None else None
        earlier_span = _words(earlier.get("span")) if earlier else ""
        if earlier is None or (span and earlier_span and span != earlier_span):
            seen.setdefault(key, len(kept))
            kept.append(item)
            continue
        dropped += 1
        if item.get("id") and not earlier.get("id"):
            kept[place] = item
    if dropped:
        resume["experience"] = kept
    return dropped
