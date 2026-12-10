# CHANGE LOG
# -----------------------------------------------------------------------------
# SEQ | AUTHOR                                  | DESCRIPTION
# -----------------------------------------------------------------------------
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: standalone multi-user Project & Technical Engagement Addendum renderer (.docx, .pdf, .rtf, and HTML preview) driven strictly from recorded roles, selected additional_experience, and project_ledger with zero hardcoded candidate PII and zero internal schema terms.
"""Standalone Project & Technical Engagement Addendum renderer (zero hardcoded candidate PII)."""
from __future__ import annotations

import html
import json
import re
from pathlib import Path
from typing import Any

from . import role_plan
from .docx_ooxml import FAMILIES, make_paragraph, make_run, write_docx_zip
from .docx_resume import (
    COMPACT_TIERS,
    _heading_para,
    choose_family,
    clean_candidate_name,
    contact_lines_from_profile,
    normalize_family,
    pdf_page_count,
    soffice_convert,
)

_STOP_TOKENS = frozenset({"the", "and", "for", "at", "in", "of", "role", "job", "entry"})


def _clean_phrase(value: Any) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip().replace("->", "-to-")
    return "" if role_plan._is_internal_note(text) else text


def _fmt_duration(months: Any, fallback: Any = "") -> str:
    try:
        m = float(months)
    except (TypeError, ValueError):
        return _clean_phrase(fallback)
    if m <= 0:
        return _clean_phrase(fallback)
    if m >= 12 and m % 12 == 0:
        yrs = int(m // 12)
        return f"{yrs} yr" if yrs == 1 else f"{yrs} yrs"
    if m >= 1:
        iv = int(m) if m == int(m) else round(m, 1)
        return f"{iv} mo" if iv == 1 else f"{iv} mos"
    wks = max(1, round(m * 4))
    return f"{wks} wk" if wks == 1 else f"{wks} wks"


def _clean_tech(tech_raw: Any) -> str:
    items = tech_raw if isinstance(tech_raw, list) else str(tech_raw or "").split(",")
    cleaned: list[str] = []
    for raw in items:
        s = _clean_phrase(raw)
        if not s:
            continue
        if s.lower() == "offshore mgmt":
            s = "Offshore Workstream Management"
        elif s.lower() == "50+ forms":
            s = "50+ Interactive Forms"
        cleaned.append(s)
    return ", ".join(cleaned)


def _resolve_snapshot(app_data: dict[str, Any], career_db: dict[str, Any] | None = None) -> dict[str, Any]:
    snap = dict(app_data.get("profile_snapshot") or {})
    cdb = career_db or {}
    if not snap.get("profile") and isinstance(cdb.get("profile"), dict):
        snap["profile"] = cdb["profile"]
    if not snap.get("roles") and isinstance(cdb.get("roles"), list):
        snap["roles"] = cdb["roles"]
    if not (isinstance(snap.get("project_ledger"), list) and snap["project_ledger"]):
        if isinstance(cdb.get("project_ledger"), list):
            snap["project_ledger"] = cdb["project_ledger"]
    return snap


def _match_recorded_role(job_key: str, all_roles: list[dict[str, Any]]) -> tuple[int | None, dict[str, Any] | None]:
    norm = job_key.strip().lower()
    if not norm:
        return None, None
    for idx, role in enumerate(all_roles):
        for field in ("id", "key", "job", "slug", "title"):
            if str(role.get(field) or "").strip().lower() == norm:
                return idx, role
    tokens = [t for t in re.findall(r"[a-z0-9]+", norm) if len(t) >= 2 and t not in _STOP_TOKENS]
    if not tokens:
        return None, None
    best_idx, best_hits = None, 0
    for idx, role in enumerate(all_roles):
        hay = set(re.findall(r"[a-z0-9]+", f"{role.get('title', '')} {role.get('org', '')}".lower()))
        hits = sum(1 for t in tokens if t in hay or any(w.startswith(t) and len(t) >= 3 for w in hay))
        if hits > best_hits:
            best_idx, best_hits = idx, hits
    if best_idx is not None and (best_hits >= 2 or (len(tokens) == 1 and best_hits == 1 and len(tokens[0]) >= 4)):
        return best_idx, all_roles[best_idx]
    return None, None


def _group_heading(job_key: str, matched: dict[str, Any] | None, group_idx: int) -> str:
    if matched:
        title = _clean_phrase(matched.get("title"))
        org = _clean_phrase(matched.get("org"))
        span = role_plan._span(matched, role_plan.is_current(matched))
        base = f"{org} — {title}" if (org and title) else (title or org or "Technical & Consulting")
        return f"{base} Engagement Schedule ({span})" if span else f"{base} Engagement Schedule"
    if job_key and "_" not in job_key and " " in job_key and "project_ledger" not in job_key.lower():
        return f"{_clean_phrase(job_key)} Engagement Schedule"
    return "Technical & Consulting Engagement Schedule" if group_idx == 0 else "Additional Technical Engagement Schedule"


def _format_ledger_item(entry: dict[str, Any]) -> dict[str, str] | None:
    ind = _clean_phrase(entry.get("industry"))
    proj = _clean_phrase(entry.get("project") or entry.get("title") or entry.get("name"))
    role = re.sub(r"^\(Spot\)\s*", "", _clean_phrase(entry.get("role")), flags=re.I)
    dur = _fmt_duration(entry.get("duration_months"), entry.get("duration") or entry.get("span"))
    tech = _clean_tech(entry.get("tech") or entry.get("summary") or entry.get("description") or [])
    head = " — ".join(p for p in (ind, proj) if p)
    if not head and not tech:
        return None
    meta = " | ".join(p for p in (role, dur) if p)
    return {"head": head or "Technical Engagement", "meta": meta, "tech": tech.rstrip(".")}


def _build_ledger_groups(
    ledger: list[Any],
    all_roles: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], set[int]]:
    grouped: dict[str, list[dict[str, str]]] = {}
    order: list[str] = []
    for raw in ledger:
        if not isinstance(raw, dict):
            continue
        item = _format_ledger_item(raw)
        if not item:
            continue
        key = str(raw.get("job") or "").strip()
        if key not in grouped:
            grouped[key] = []
            order.append(key)
        grouped[key].append(item)
    groups: list[dict[str, Any]] = []
    matched_indices: set[int] = set()
    for idx, key in enumerate(order):
        r_idx, role = _match_recorded_role(key, all_roles)
        if r_idx is not None:
            matched_indices.add(r_idx)
        groups.append({"heading": _group_heading(key, role, idx), "items": grouped[key]})
    return groups, matched_indices


def _role_highlight_detail(entry: dict[str, Any], role: dict[str, Any], gen_exp: list[Any], planned: list[Any]) -> str:
    bullets: list[str] = []
    for item in gen_exp:
        if isinstance(item, dict) and any(p["key"] == entry["key"] for p in role_plan.stands_for(item, planned)):
            bullets = [_clean_phrase(b) for b in (item.get("bullets") or []) if _clean_phrase(b)]
            if bullets:
                break
    if not bullets:
        bullets = [_clean_phrase(b) for b in (role.get("deliverables") or []) if _clean_phrase(b)]
    return bullets[0] if bullets else ""


def _build_highlights(
    app_data: dict[str, Any],
    snapshot: dict[str, Any],
    ledger_indices: set[int],
) -> list[dict[str, str]]:
    roles = [r if isinstance(r, dict) else {} for r in (snapshot.get("roles") or [])]
    planned = role_plan.plan(snapshot)
    gen_resume = (app_data.get("generated") or {}).get("resume") or {}
    gen_exp = gen_resume.get("experience") or []
    highlights: list[dict[str, str]] = []
    for entry in planned:
        if entry["index"] in ledger_indices or not entry["required"]:
            continue
        detail = _role_highlight_detail(entry, roles[entry["index"]], gen_exp, planned)
        if not detail:
            continue
        ctx = ", ".join(p for p in (entry["org"], entry["span"]) if p)
        head = f"{entry['title']} ({ctx})" if ctx else entry["title"]
        highlights.append({"head": head, "detail": detail})
    for section in ("open_source", "additional_experience"):
        for item in gen_resume.get(section) or []:
            if not isinstance(item, dict):
                continue
            bullets = [_clean_phrase(b) for b in (item.get("bullets") or []) if _clean_phrase(b)]
            title = _clean_phrase(item.get("title"))
            org = _clean_phrase(item.get("org") or item.get("employer"))
            span = _clean_phrase(item.get("span") or item.get("dates"))
            if not (title or org) or not bullets:
                continue
            ctx = ", ".join(p for p in (org, span) if p and p != title)
            head = f"{title or org} ({ctx})" if ctx else (title or org)
            highlights.append({"head": head, "detail": bullets[0]})
    return highlights


def build_addendum_model(
    app_data: dict[str, Any],
    career_db: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble a zero-PII-hardcoded addendum model from packet snapshot + optional owner career_db."""
    snapshot = _resolve_snapshot(app_data, career_db)
    ledger = snapshot.get("project_ledger") or []
    all_roles = [r for r in (snapshot.get("roles") or []) if isinstance(r, dict) and not r.get("exclude_from_resume")]
    groups, ledger_indices = _build_ledger_groups(ledger if isinstance(ledger, list) else [], all_roles)
    if not groups:
        raise ValueError("no_project_ledger")
    contact = snapshot.get("profile") or {}
    gen_resume = (app_data.get("generated") or {}).get("resume") or {}
    return {
        "name": clean_candidate_name(contact.get("name") or "Candidate"),
        "headline": "Enterprise Program & Technical Engagement Addendum",
        "contact_lines": contact_lines_from_profile(contact, gen_resume),
        "highlights": _build_highlights(app_data, {"profile": contact, "roles": all_roles}, ledger_indices),
        "groups": groups,
    }


def render_addendum_docx(
    model: dict[str, Any],
    output_path: Path | str,
    family: str = "Professional",
) -> Path:
    """Render the addendum model into an executive-styled .docx matching the packet's template family."""
    fam = normalize_family(family) or "Professional"
    c = dict(FAMILIES[fam])
    c.update(COMPACT_TIERS[1])
    font, name = c["font"], model["name"]
    paras: list[Any] = [
        make_paragraph("Title", [make_run(name, font, size_pt=c["name_size"], color_hex=c["name_hex"], bold=True)], keep_next=True),
        make_paragraph("ResumeHeadline", [make_run(model["headline"], font, size_pt=c["headline_size"], color_hex=c["headline_hex"], bold=True)], keep_next=True),
    ]
    lines = model.get("contact_lines") or []
    for idx, ln in enumerate(lines):
        sid = "ResumeContactLast" if idx == len(lines) - 1 else "ResumeContact"
        paras.append(make_paragraph(sid, [make_run(ln, font, size_pt=c["contact_size"], color_hex=c["contact_hex"])], keep_next=True))
    if model.get("highlights"):
        paras.append(_heading_para("Selected Enterprise Programs & Leadership Highlights", c))
        for item in model["highlights"]:
            paras.append(make_paragraph("ResumeBullet", [
                make_run(item["head"] + ": ", font, size_pt=c["body_size"], color_hex="111111", bold=True),
                make_run(item["detail"], font, size_pt=c["body_size"], color_hex="1A1A1A"),
            ], num_id="80"))
    for group in model["groups"]:
        paras.append(_heading_para(group["heading"], c))
        for item in group["items"]:
            runs = [make_run(item["head"], font, size_pt=c["body_size"], color_hex="111111", bold=True)]
            if item.get("meta"):
                runs.append(make_run(f" ({item['meta']})", font, size_pt=c["emp_size"], color_hex=c["emp_hex"], italic=True))
            if item.get("tech"):
                runs.append(make_run(f": {item['tech']}.", font, size_pt=c["body_size"], color_hex="1A1A1A"))
            paras.append(make_paragraph("ResumeBullet", runs, num_id="80"))
    return write_docx_zip(
        Path(output_path), paras, c,
        footer_name=name, author=name,
        title=f"{name} - {model['headline']}", subject=model["headline"],
    )


def render_addendum_html(model: dict[str, Any], family: str = "Professional") -> str:
    """Render a self-contained HTML preview of the addendum matching Career's in-surface preview layout."""
    fam = normalize_family(family) or "Professional"
    c = FAMILIES[fam]
    esc = html.escape
    contacts = "".join(f'<div class="contact">{esc(ln)}</div>' for ln in (model.get("contact_lines") or []))
    parts = [
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
        f"<title>{esc(model['name'])} — {esc(model['headline'])}</title>",
        f"<style>body{{font-family:'{esc(c['font'])}',Calibri,Arial,sans-serif;color:#1a1a1a;margin:0;line-height:1.38;font-size:10pt}}"
        f".name{{font-size:20pt;font-weight:700;color:#{c['name_hex']};margin:0 0 2px}}"
        f".headline{{font-size:11pt;font-weight:700;color:#{c['headline_hex']};margin:0 0 4px}}"
        f".contact{{font-size:9pt;color:#{c['contact_hex']};margin:0 0 2px}}"
        f"h2{{font-size:10.5pt;font-weight:700;color:#{c['heading_hex']};border-bottom:1px solid #{c['heading_rule_hex']};"
        f"padding-bottom:2px;margin:14px 0 6px;{'text-transform:uppercase;letter-spacing:.04em' if c['upper'] else ''}}}"
        "ul{margin:0 0 8px 18px;padding:0}li{margin:0 0 4px}.meta{font-style:italic;color:#4b5563}</style></head><body>",
        f'<h1 class="name">{esc(model["name"])}</h1>',
        f'<div class="headline">{esc(model["headline"])}</div>',
        contacts,
    ]
    if model.get("highlights"):
        parts.append("<h2>Selected Enterprise Programs &amp; Leadership Highlights</h2><ul>")
        for item in model["highlights"]:
            parts.append(f'<li><b>{esc(item["head"])}:</b> {esc(item["detail"])}</li>')
        parts.append("</ul>")
    for group in model["groups"]:
        parts.append(f'<h2>{esc(group["heading"])}</h2><ul>')
        for item in group["items"]:
            meta = f' <span class="meta">({esc(item["meta"])})</span>' if item.get("meta") else ""
            tech = f': {esc(item["tech"])}.' if item.get("tech") else ""
            parts.append(f'<li><b>{esc(item["head"])}</b>{meta}{tech}</li>')
        parts.append("</ul>")
    parts.append("</body></html>")
    return "".join(parts)


def _rtf_escape(text: str) -> str:
    out: list[str] = []
    for ch in str(text or ""):
        code = ord(ch)
        if ch in ("\\", "{", "}"):
            out.append("\\" + ch)
        elif 32 <= code <= 126:
            out.append(ch)
        else:
            signed = code - 65536 if code > 32767 else code
            out.append(f"\\u{signed}?")
    return "".join(out)


def _render_addendum_rtf_fallback(model: dict[str, Any], out_path: Path) -> Path:
    lines = [
        r"{\rtf1\ansi\deff0{\fonttbl{\f0 Calibri;}}",
        rf"\f0\fs36\b {_rtf_escape(model['name'])}\b0\par",
        rf"\fs22\b {_rtf_escape(model['headline'])}\b0\par",
    ]
    for ln in model.get("contact_lines") or []:
        lines.append(rf"\fs18 {_rtf_escape(ln)}\par")
    if model.get("highlights"):
        lines.append(r"\pard\sb140\sa60\fs21\b Selected Enterprise Programs & Leadership Highlights\b0\par")
        for item in model["highlights"]:
            lines.append(rf"\pard\li240\sa40\fs20 \bullet  \b {_rtf_escape(item['head'])}:\b0  {_rtf_escape(item['detail'])}\par")
    for group in model["groups"]:
        lines.append(rf"\pard\sb140\sa60\fs21\b {_rtf_escape(group['heading'])}\b0\par")
        for item in group["items"]:
            meta = rf" \i ({_rtf_escape(item['meta'])})\i0" if item.get("meta") else ""
            tech = rf": {_rtf_escape(item['tech'])}." if item.get("tech") else ""
            lines.append(rf"\pard\li240\sa40\fs20 \bullet  \b {_rtf_escape(item['head'])}\b0{meta}{tech}\par")
    lines.append("}")
    out_path.write_text("\n".join(lines), encoding="ascii")
    return out_path


def export_addendum_cli(
    app_data: dict[str, Any],
    out_dir: Path,
    fmt: str,
    family: str = "",
    career_db: dict[str, Any] | None = None,
) -> int:
    """CLI handler for `docx_resume export-packet --kind addendum --format docx|pdf|rtf|html`."""
    try:
        model = build_addendum_model(app_data, career_db)
    except ValueError:
        print(json.dumps({"ok": False, "code": "no_project_ledger", "error": "No project ledger entries recorded."}))
        return 1
    out_dir.mkdir(parents=True, exist_ok=True)
    gen_resume = (app_data.get("generated") or {}).get("resume") or {}
    fam = choose_family(
        title=str(app_data.get("title") or ""),
        resume_data=gen_resume,
        requested=family or app_data.get("template_family"),
    )
    if fmt == "html":
        html_path = out_dir / "Project_Addendum.html"
        html_path.write_text(render_addendum_html(model, family=fam), encoding="utf-8")
        print(json.dumps({"ok": True, "path": str(html_path), "family": fam, "pages": 0}))
        return 0
    docx_path = render_addendum_docx(model, out_dir / "Project_Addendum.docx", family=fam)
    if fmt == "docx":
        print(json.dumps({"ok": True, "path": str(docx_path), "family": fam, "pages": 0}))
        return 0
    converted = soffice_convert(docx_path, out_dir, fmt)
    if converted is None and fmt == "rtf":
        converted = _render_addendum_rtf_fallback(model, out_dir / "Project_Addendum.rtf")
    if not converted or not converted.is_file():
        print(json.dumps({"ok": False, "error": f"{fmt} addendum artifact unavailable"}))
        return 1
    pages = pdf_page_count(converted) if fmt == "pdf" else 0
    print(json.dumps({"ok": True, "path": str(converted), "family": fam, "pages": pages}))
    return 0
