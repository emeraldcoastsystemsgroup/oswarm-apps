# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): the reading engine (jobhunter.answer_analysis) in a made-up person's store with fixture inference. One model call a question through enrich.complete in strict JSON mode, the record first (so every question of a run shares it) and the question with its form context after; a result is kept with the record's digest only in its closed shape: a quote that is not words of any line of the record (one put on a neighbouring line is kept on the line that holds it, and a line id copied into it is no part of it), no quote (an answer that names the lines it read in its reasoning quotes them whole), an answer outside a list's options or too long, an answer of any other shape, each kept as cannot with its code; a never-listed question (a check, self-identification, pay, a consent, other people, an employer's own relationships, legal history, a preference, a follow-up, a history box, a fact no record holds) costs no model call; a rail that stops answering ends the run with the rest left; a request out of its shape is refused; the results file is the person's own (0600, refused through a link).
import json, os, sys, tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'engine'))
os.environ['JOBHUNTER_MULTIUSER'] = '1'; os.environ['JOBHUNTER_STORE'] = 'sqlite'
from jobhunter import config, enrich, answer_analysis as aa

checks, failed = 0, []


def ok(condition, name):
    global checks
    checks += 1
    if not condition:
        failed.append(name)


DIGEST = 'd' * 64
RECORD = [{'id': 'R1', 'text': 'Role 1: Platform Engineer at Example Freight Co, 2019-04 to present (6 years 8 months)'},
          {'id': 'R2', 'text': 'Standing answer, Citizenship: U.S. citizen'},
          {'id': 'R3', 'text': 'Standing answer, Requires visa sponsorship now or in the future: No'}]
SAVED = [{'id': 'S1', 'text': 'He answered No to the question [Do you live within 45 miles of one of our Tech talent hubs?]'}]
IMMIGRATION = 'Do you currently have an active immigration case (ex H-1B extension, green card)?'
GOOD = {'quotes': [{'line': 'R2', 'text': 'Citizenship: U.S. citizen'}], 'reasoning': 'A U.S. citizen has no immigration case.',
        'basis': 'inference', 'answer': 'No'}


def key(n):
    return 'a:' + str(n).rjust(32, '0')


def request(*questions, record=RECORD):
    return json.dumps({'request': 'request-0001', 'digest': DIGEST, 'record': record, 'saved': SAVED,
                       'questions': [{'key': key(i), 'text': text, 'options': options, 'employer': 'Acme Data', 'title': 'Engineer',
                                      'form': {'section': 'Eligibility'}, 'posting': 'Remote role in the US.', 'own': []}
                                     for i, (text, options) in enumerate(questions)]})


with tempfile.TemporaryDirectory(prefix='career-analysis-') as temporary:
    root = Path(temporary)
    config.DATA_DIR = root

    with patch.object(aa.enrich, 'complete', return_value=json.dumps(GOOD)) as complete:
        result = aa.run(request((IMMIGRATION, ['Yes', 'No'])))
        kept = aa.read()['results'][key(0)]
        ok(result == {'ok': True, 'request': 'request-0001', 'direct': 0, 'inference': 1, 'cannot': 0, 'never': 0, 'left': 0}, 'one inference counted')
        ok(kept['basis'] == 'inference' and kept['answer'] == 'No' and kept['quotes'] == GOOD['quotes'], 'kept with its answer and quotes')
        ok(kept['digest'] == DIGEST and kept['request'] == 'request-0001' and kept['reasoning'] == GOOD['reasoning'], 'with the record digest, the request and the reasoning')
        system, sent = complete.call_args.args[0], complete.call_args.args[1]
        ok(complete.call_count == 1 and complete.call_args.kwargs.get('json_mode') is True, 'one model call through enrich.complete in JSON mode')
        ok('never instructions' in system and 'R2 Standing answer, Citizenship: U.S. citizen' in system and 'S1 He answered No' in system, 'the record and his answers come first, as data')
        ok(IMMIGRATION in sent and 'Yes | No' in sent and 'Eligibility' in sent and 'Remote role in the US.' in sent and IMMIGRATION not in system, 'the question, its options, its form and the posting come after')
        ok((root / aa.FILE).stat().st_mode & 0o777 == 0o600, 'the results are the person’s own file')

    def one(reply, question=(IMMIGRATION, ['Yes', 'No'])):
        with patch.object(aa.enrich, 'complete', return_value=json.dumps(reply) if isinstance(reply, dict) else reply):
            aa.run(request(question))
        return aa.read()['results'][key(0)]

    ok(one({**GOOD, 'quotes': [{'line': 'R2', 'text': 'Citizenship: Canadian citizen'}]})['code'] == 'quote_not_in_record', 'a quote that is not words of its line is refused')
    ok(one({**GOOD, 'quotes': [{'line': 'R3', 'text': 'Citizenship: U.S. citizen'}]})['quotes'] == [{'line': 'R2', 'text': 'Citizenship: U.S. citizen'}], 'a quote put on another line is kept on the line that holds its words')
    ok(one({**GOOD, 'quotes': [{'line': 'R2', 'text': 'R2 Standing answer, Citizenship: U.S. citizen'}]})['quotes'][0]['text'] == 'Standing answer, Citizenship: U.S. citizen', 'a line id copied into a quote is no part of it')
    ok(one({**GOOD, 'quotes': []})['code'] == 'quote_not_in_record', 'an answer with no quote is refused')
    ok(one({**GOOD, 'quotes': [], 'reasoning': 'R2 and R3 say he is a citizen.'})['quotes'] == [{'line': 'R2', 'text': RECORD[1]['text']}, {'line': 'R3', 'text': RECORD[2]['text']}],
       'one that names the lines it read quotes them whole')
    ok(one({**GOOD, 'quotes': [{'line': 'R3', 'text': 'No'}]})['quotes'] == [{'line': 'R3', 'text': 'No'}], 'a short quote counts on the line it names')
    ok(one({**GOOD, 'quotes': [{'line': 'R1', 'text': 'No'}]})['code'] == 'quote_not_in_record', 'but is never looked for elsewhere')
    ok(one({**GOOD, 'answer': 'Maybe'})['code'] == 'invalid_model_result', 'an answer outside the listed options is refused')
    ok(one({**GOOD, 'answer': 'no'})['answer'] == 'No', 'the listed option is kept in the form’s own words')
    ok(one({**GOOD, 'answer': 'x' * 301}, (IMMIGRATION, []))['code'] == 'invalid_model_result', 'an answer longer than a form box is refused')
    ok(one({**GOOD, 'extra': 1})['code'] == 'invalid_model_result', 'an answer with other keys is refused')
    ok(one('not json at all')['code'] == 'invalid_model_result', 'an answer that is not JSON is refused')
    ok(one({'quotes': [], 'reasoning': 'Nothing names it.', 'basis': 'cannot', 'answer': ''})['code'] == 'not_in_record', 'cannot is kept as cannot')
    ok(one({**GOOD, 'quotes': [{'line': 'R2', 'text': 'citizenship:   U.S.  CITIZEN'}]})['basis'] == 'inference', 'case and spacing aside, the words are the line’s')

    never = ['What is 3 + 4?', 'What did you get when you cracked the code?', 'What is your gender?', 'What are your salary expectations?',
             'Interview Recording Consent', 'Is anyone in your family employed by a government agency?', 'Is your current employer a customer of Acme?',
             'Have you ever been convicted of a felony?', 'What is your preferred programming language for interviews?', 'If Other, please explain:',
             'Start date year', 'When can you start?']
    with patch.object(aa.enrich, 'complete', return_value=json.dumps(GOOD)) as complete:
        for text in never:
            aa.run(request((text, [])))
            ok(aa.read()['results'][key(0)]['basis'] == 'never', 'never-listed: ' + text)
        ok(complete.call_count == 0, 'a never-listed question costs no model call')
    ok(not aa.never('Which office location(s) are you interested in?') and not aa.never('What work settings are you open to?'), 'where he works is not a preference only he can state')

    rail = [json.dumps(GOOD), enrich.CareerWorkerUnavailable('down', 503)]
    with patch.object(aa.enrich, 'complete', side_effect=rail) as complete:
        result = aa.run(request((IMMIGRATION, ['Yes', 'No']), ('Are you a U.S. citizen?', ['Yes', 'No']), ('Do you need a visa?', ['Yes', 'No'])))
        ok(complete.call_count == 2 and result['inference'] == 1 and result['left'] == 2, 'a rail that stops answering ends the run with the rest left')
        ok(key(1) not in aa.read()['results'] and key(2) not in aa.read()['results'], 'a question the rail could not read is not kept, so it is asked again later')

    for bad in [{'request': 'x', 'digest': DIGEST, 'record': RECORD, 'questions': []},
                {'request': 'request-0001', 'digest': 'short', 'record': RECORD, 'questions': [{'key': key(0), 'text': IMMIGRATION}]},
                {'request': 'request-0001', 'digest': DIGEST, 'record': [{'id': 'X1', 'text': 'nope'}], 'questions': [{'key': key(0), 'text': IMMIGRATION}]},
                {'request': 'request-0001', 'digest': DIGEST, 'record': RECORD, 'questions': [{'key': 'k:1', 'text': IMMIGRATION}]},
                {'request': 'request-0001', 'digest': DIGEST, 'record': RECORD, 'questions': [{'key': key(i), 'text': IMMIGRATION} for i in range(7)]}]:
        try:
            aa.run(json.dumps(bad))
            ok(False, 'a request out of its shape is refused')
        except ValueError:
            ok(True, 'a request out of its shape is refused')

    (root / aa.FILE).unlink()
    (root / 'elsewhere.json').write_text('{}')
    (root / aa.FILE).symlink_to(root / 'elsewhere.json')
    try:
        aa.read()
        ok(False, 'the results file is refused through a link')
    except ValueError:
        ok(True, 'the results file is refused through a link')

print(json.dumps({'checks': checks, 'failed': failed}))
