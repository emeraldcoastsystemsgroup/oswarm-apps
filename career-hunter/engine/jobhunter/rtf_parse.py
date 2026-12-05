# CHANGE LOG
# -----------------------------------------------------------------------------
# SEQ | AUTHOR                                  | DESCRIPTION
# -----------------------------------------------------------------------------
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.81.1: pure-stdlib deterministic RTF parse résumé writer (Resume_Parse.rtf) for Workday and ATS Autofill with Resume. Single-column clearly labelled sections (Contact Information, Summary, Experience, Education, Certifications, Skills), recorded dates (MM/YYYY, year alone, or Present), recorded locations, one bullet per line starting with \u8226? , and safe RTF escaping for \, {, }, and non-ASCII Unicode.
"""Parse résumé in RTF: the job's tailored résumé laid out cleanly for Autofill with Resume."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from . import docx_parse

FILE_NAME = "Resume_Parse.rtf"
_RTF_HEADER = r"{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\fswiss Arial;}}\viewkind4\uc1\pard\f0\fs22"


def rtf_escape(value: Any) -> str:
    """@description Escape one line of text for RTF: normalize whitespace/control chars, escape \\, { and }, and encode
    non-ASCII Unicode as signed 16-bit \\uN? (splitting astral characters via UTF-16BE). @param value - Input text.
    @returns Deterministic ASCII-safe RTF text."""
    clean = docx_parse._text(value)
    out: list[str] = []
    for ch in clean:
        if ch in ("\\", "{", "}"):
            out.append("\\" + ch)
        elif ord(ch) < 128:
            out.append(ch)
        else:
            raw = ch.encode("utf-16-be")
            for idx in range(0, len(raw), 2):
                unit = (raw[idx] << 8) | raw[idx + 1]
                signed = unit - 65536 if unit >= 32768 else unit
                out.append(f"\\u{signed}?")
    return "".join(out)


def _title(text: str) -> str:
    return r"\pard\sa120{\b\fs32 " + rtf_escape(text) + r"}\par"


def _heading(text: str) -> str:
    return r"\pard\sb200\sa80{\b\fs24 " + rtf_escape(text) + r"}\par"


def _labelled(label: str, value: str) -> str:
    return r"\pard\sa40{\b " + rtf_escape(label) + r":} " + rtf_escape(value) + r"\par"


def _para(text: str) -> str:
    return r"\pard\sa40 " + rtf_escape(text) + r"\par"


def _bullet(text: str) -> str:
    return r"\pard\li360\fi-180\sa40 \u8226? " + rtf_escape(text) + r"\par"


def _section_lines(contact: dict, resume: dict, roles: list) -> list[list[str]]:
    """Build each section's RTF paragraphs in docx_parse.SECTIONS order."""
    experience: list[str] = []
    for item, parent in docx_parse._experience(resume):
        experience += [_labelled(label, value) for label, value in docx_parse._role_lines(item, parent, roles)]
        experience += [_bullet(b) for b in (item.get("bullets") or []) if docx_parse._text(b)]
    education: list[str] = []
    for entry in resume.get("education") or []:
        school = docx_parse._school(entry)
        if isinstance(school, list):
            education += [_labelled(k, v) for k, v in school]
        elif school:
            education.append(_para(school))
    return [
        [_labelled(label, value) for label, value in docx_parse._contact_lines(contact, resume)],
        [_para(t) for t in (resume.get("headline"), resume.get("summary")) if docx_parse._text(t)],
        experience,
        education,
        [_para(c) for c in (resume.get("certifications") or []) if docx_parse._text(c)],
        [_para(line) for line in docx_parse._skill_lines(resume)],
    ]


def render_parse_rtf_bytes(contact: dict | None, resume: dict | None, roles: list | None = None) -> bytes:
    """@description Render the parse résumé as deterministic UTF-8/ASCII RTF bytes.
    @param contact - The person's profile block (name, email, phone, linkedin, location, application_contact).
    @param resume - The job's tailored résumé (headline, summary, experience, education, certifications, skills).
    @param roles - Recorded roles (profile_snapshot.roles) for recorded dates and locations.
    @returns Deterministic RTF bytes starting with {\\rtf1."""
    src, data = contact or {}, resume or {}
    role_list = [r for r in (roles or []) if isinstance(r, dict)]
    name = docx_parse.clean_candidate_name(src.get("name"))
    lines = [_RTF_HEADER]
    if name != "Candidate":
        lines.append(_title(name))
    for heading, content in zip(docx_parse.SECTIONS, _section_lines(src, data, role_list)):
        if content:
            lines.append(_heading(heading))
            lines.extend(content)
    lines.append("}")
    return ("\n".join(lines) + "\n").encode("ascii")


def render_parse_rtf(contact: dict | None, resume: dict | None, output_path: Path | str, roles: list | None = None) -> Path:
    """@description Write Resume_Parse.rtf deterministically to output_path.
    @param contact - Profile contact dict. @param resume - Tailored résumé dict.
    @param output_path - Destination file path. @param roles - Recorded roles list.
    @returns The written Path."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(render_parse_rtf_bytes(contact, resume, roles=roles))
    return out
