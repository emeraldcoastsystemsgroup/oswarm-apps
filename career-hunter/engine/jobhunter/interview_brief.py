"""The interview brief from employer mail, number checks and reply drafts, inside the owner store lease."""
from __future__ import annotations
import json
import re
from . import config

BRIEF_FIELDS = ('stage', 'format', 'when', 'length', 'with', 'assesses')
PREFERENCE_KEYS = ('travel_for_work', 'work_authorization', 'requires_sponsorship', 'citizenship', 'website', 'github')
NUMBER = re.compile(r'(?<![\w.])(?:\$\s?)?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|percent|[kKmMbB]\b|x\b))?')


SECRET_NAME = (r'(?:(?:access|pc|verification|security|confirmation|one[- ]time|pass|login|candidate)\s*(?:code|number|key)'
               r'|passcode|password|passphrase|pin(?:\s*(?:code|number))?)')
# A secret as mail states it, the rule lib/career-interview-helper.js keeps: its name, then ":" or "=" and any value, or its
# name ("is" may follow) and a quoted value or one that holds a digit or a symbol. "Your password reset email" stays as written.
SECRET = re.compile(r'\b(' + SECRET_NAME + r')\b(?:\s*[:=]\s*[\'"\u2018\u201c]?[A-Za-z0-9!@#$%^&*_-][A-Za-z0-9!@#$%^&*._-]*[A-Za-z0-9!@#$%^&*_-][\'"\u2019\u201d]?'
                    r'|\s+(?:is\s+)?(?:[\'"\u2018\u201c][^\'"\u2019\u201d\s]{2,40}[\'"\u2019\u201d]'
                    r'|(?=[A-Za-z0-9!@#$%^&*._-]*[\d!@#$%^&*])[A-Za-z0-9!@#$%^&*_-][A-Za-z0-9!@#$%^&*._-]*[A-Za-z0-9!@#$%^&*_-]))', re.I)
IDENTITY = re.compile(r'\b\d{3}-\d{2}-\d{4}\b|\b\d{9}\b')


def withheld(text) -> str:
    """Text with any code, password or identity number the mail gave left out: they stay in the employer's email."""
    return IDENTITY.sub('[withheld]', SECRET.sub(lambda m: m.group(1) + ' (in the employer\u2019s email)', str(text or '')))


def _clean(value, limit):
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else ''


def mail_from_env(raw: str) -> dict:
    """The interview mail the route read, bounded and shaped; nothing when absent or malformed."""
    try:
        value = json.loads(raw) if raw else {}
    except ValueError:
        value = {}
    messages = []
    for m in (value.get('messages') or [])[:20] if isinstance(value, dict) else []:
        if not isinstance(m, dict) or m.get('draft') is True:
            continue
        cal = m.get('calendar') if isinstance(m.get('calendar'), dict) else None
        messages.append({'messageId': _clean(m.get('messageId'), 80), 'threadId': _clean(m.get('threadId'), 80),
                         'date': _clean(m.get('date'), 40), 'from': _clean(m.get('from'), 300),
                         'subject': _clean(m.get('subject'), 300), 'fromPerson': m.get('fromPerson') is True,
                         'text': _clean(m.get('text'), 2500),
                         'links': [l['url'] for l in (m.get('links') or [])[:12]
                                   if isinstance(l, dict) and str(l.get('url', '')).startswith(('https://', 'http://'))],
                         'calendar': {k: _clean(cal.get(k), 300) for k in ('start', 'end', 'summary', 'location', 'organizer')}
                                     | {'minutes': cal.get('minutes') if isinstance(cal.get('minutes'), int) else None} if cal else None})
    awaiting = [a for a in (value.get('awaiting') or [])[:5] if isinstance(a, dict)] if isinstance(value, dict) else []
    return {'messages': messages, 'awaiting': awaiting}


def _norm(text):
    return re.sub(r'\s+', ' ', str(text or '').replace('’', "'").replace('–', '-').replace('—', '-')).strip().lower()


def sources(mail: dict, job: dict) -> str:
    """Everything a brief may quote: each message's subject, words and calendar title, and the posting."""
    parts = [job.get('title', ''), job.get('description', '')]
    for m in mail.get('messages', []):
        parts += [m['subject'], m['text'], (m.get('calendar') or {}).get('summary', '')]
    return _norm('\n'.join(parts))


def quoted(quote, corpus: str) -> bool:
    """Whether a quote is words the mail or the posting holds: at least eight characters, spacing and case aside."""
    q = _norm(quote).strip(' ."\'')
    return len(q) >= 8 and q in corpus


def links(mail: dict, job: dict) -> set:
    found = {job.get('url', '')} if job.get('url') else set()
    for m in mail.get('messages', []):
        found.update(m['links'])
    return found


def meeting(mail: dict):
    """The newest calendar invitation from someone else: its own start, end and length decide when the interview is."""
    for m in reversed(mail.get('messages', [])):
        cal = m.get('calendar')
        if cal and cal.get('start') and not m.get('fromPerson'):
            return {'start': cal['start'], 'end': cal.get('end') or None, 'minutes': cal.get('minutes'),
                    'summary': cal.get('summary') or m['subject'], 'organizer': cal.get('organizer') or m['from'],
                    'location': cal.get('location') or '', 'messageId': m['messageId']}
    return None


def brief(raw, mail: dict, job: dict) -> dict:
    """Keep each statement the model made about the interview only with a quote the mail or posting holds."""
    corpus, allowed = sources(mail, job), links(mail, job)
    raw = raw if isinstance(raw, dict) else {}
    out = {'facts': {}, 'nextStep': None, 'meeting': meeting(mail), 'messages': len(mail.get('messages', []))}
    for field in BRIEF_FIELDS:
        item = raw.get(field)
        if isinstance(item, dict) and _clean(item.get('text'), 400) and quoted(item.get('quote'), corpus):
            out['facts'][field] = {'text': _clean(item['text'], 400), 'quote': _clean(item['quote'], 400)}
    step = raw.get('nextStep')
    if isinstance(step, dict) and _clean(step.get('action'), 400) and quoted(step.get('quote'), corpus):
        link = _clean(step.get('link'), 600)
        deadline = _clean(step.get('deadline'), 200) if quoted(step.get('deadlineQuote'), corpus) else ''
        out['nextStep'] = {'action': withheld(_clean(step['action'], 400)), 'quote': withheld(_clean(step['quote'], 400)),
                           'link': link if link in allowed else '', 'deadline': deadline}
    return out


def numbers(text: str) -> list:
    """The numbers a text states, as written: "$12M", "40%", "2,500", "30"."""
    return list(dict.fromkeys(n.strip().rstrip(',') for n in NUMBER.findall(str(text or '')) if any(c.isdigit() for c in n)))


def _digits(token: str) -> str:
    return re.sub(r'[^\d.]', '', token).strip('.')


def unverified(text: str, known: str) -> list:
    """Numbers in a text that no source states; years and one-digit counts pass, since they are rarely claims."""
    have = {_digits(n) for n in numbers(known)}
    out = []
    for n in numbers(text):
        d = _digits(n)
        if not d or d in have or (len(d) == 1 and '%' not in n and '$' not in n) or re.fullmatch(r'(?:19|20)\d\d', d):
            continue
        out.append(n)
    return out


def preferences() -> dict:
    """The person's own standing answers that bear on an interview (travel, work authorization), never demographics."""
    path = config.DATA_DIR / 'apply_profile.json'
    try:
        if not path.is_file() or path.is_symlink() or path.stat().st_size > 1048576:
            return {}
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return {k: str(data[k])[:200] for k in PREFERENCE_KEYS if isinstance(data, dict) and isinstance(data.get(k), str) and data[k].strip()}


REPLY_RULES = ('Draft the person\'s reply to the newest message in the thread that waits on them. Answer each thing it asks, '
               'in the person\'s own voice: when voice is given, match its length, greeting, sign-off and tone, and state rate, '
               'availability and work authorization the way voice says the person does (the facts themselves still come from the '
               'record or stay in brackets); without voice, plain and brief. Every fact about the person must come from recordedEvidence, candidate or preferences; '
               'a fact only the person knows (a rate, a legal name, an identity number, dates they are free, a start date) is written '
               'as a [bracketed placeholder] for them to fill, never guessed. Never put an identity number or password in the draft; '
               'if one is asked for, say it will be given through the employer\'s secure channel. Obey candidateRules. '
               'Return strict JSON: {"to":"address","subject":"Re: subject","body":"the reply","placeholders":["each [bracketed] item"],'
               '"notes":["short advice to the person before sending, e.g. a request to treat with care"]}.')


def reply_payload(job, candidate, evidence, rules, prefs, mail, wait, voice=None) -> str:
    thread = [{**m, 'text': withheld(m.get('text', ''))} for m in mail.get('messages', []) if m['threadId'] == wait.get('threadId')]
    return json.dumps({'job': {k: job.get(k, '') for k in ('title', 'company', 'url')}, 'candidate': candidate,
                       'recordedEvidence': evidence, 'candidateRules': rules, 'preferences': prefs,
                       **({'voice': voice} if voice else {}), 'thread': thread[-6:]}, ensure_ascii=False) + '\n' + REPLY_RULES


SIGN_OFF = re.compile(r"^(?:thanks|thank you|many thanks|best|best regards|kind regards|warm regards|regards|cheers|sincerely|"
                      r"respectfully|very respectfully|v/r|talk soon|all the best)\b[ ,.!]*$", re.I)


def _signed(body: str, sign_off: str) -> str:
    """The draft closed with the person's own sign-off: one the model wrote in its last lines is replaced by theirs."""
    sign_off = _clean(sign_off, 200)
    if not sign_off:
        return body
    lines = body.rstrip().splitlines()
    at = next((i for i in range(len(lines) - 1, max(-1, len(lines) - 5), -1) if SIGN_OFF.match(lines[i].strip())), None)
    kept = lines[:at] if at is not None else lines
    return '\n'.join(kept).rstrip() + '\n\n' + sign_off


def reply(raw, mail: dict, job: dict, record_text: str, wait: dict, sign_off: str = ''):
    """A reply draft kept only when it has a body, in the person's sign-off, with no code or password from the mail; a
    number no source states is marked for the person to check."""
    if not isinstance(raw, dict) or not _clean(raw.get('body'), 12000):
        return None
    body = _signed(withheld(_clean(raw['body'], 12000)), sign_off)
    known = record_text + '\n' + sources(mail, job) + '\n' + job.get('description', '')
    for n in unverified(body, known):
        body = body.replace(n, '[check: ' + n + ']', 1)
    return {'threadId': wait.get('threadId', ''), 'messageId': wait.get('messageId', ''),
            'to': _clean(raw.get('to'), 300) or _clean(wait.get('from'), 300),
            'subject': _clean(raw.get('subject'), 300) or 'Re: ' + _clean(wait.get('subject'), 280),
            'body': body, 'placeholders': re.findall(r'\[[^\]]{1,120}\]', body)[:12],
            'notes': [withheld(_clean(n, 300)) for n in (raw.get('notes') or [])[:4] if _clean(n, 300)]}
