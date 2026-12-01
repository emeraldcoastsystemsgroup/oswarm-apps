# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15, answers reused by meaning: the judging engine (jobhunter.answer_matches) in a made-up person's store with fixture inference. A pair of questions takes one model call through enrich.complete in strict JSON mode, and only a strict {"same": true} or {"same": false} is kept, under the pair's key with its request; an answer of any other shape is not kept (asked again later), a rail that stops answering ends the run and its pairs are left, a check that a person is applying costs no model call and is never the same, a request of the wrong shape is refused, and the file is the person's own.
import json, os, sys, tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'engine'))
os.environ['JOBHUNTER_MULTIUSER'] = '1'; os.environ['JOBHUNTER_STORE'] = 'sqlite'
from jobhunter import config, enrich, answer_matches as am

checks, failed = 0, []


def ok(condition, name):
    global checks
    checks += 1
    if not condition:
        failed.append(name)


A = "Do you live within 45 miles of one of Socure's talent hubs in the US?"
B = "Do you live within 45 miles of one of Socure's Tech talent hubs in the US?"


def request(*pairs, name='request-0001'):
    return json.dumps({'request': name, 'pairs': [{'key': 'm:' + str(i).rjust(32, '0'), 'a': a, 'b': b, 'employer': 'Socure'} for i, (a, b) in enumerate(pairs)]})


with tempfile.TemporaryDirectory(prefix='career-matches-') as temporary:
    config.DATA_DIR = Path(temporary)
    with patch.object(am.enrich, 'complete', side_effect=['{"same": true}', '{"same": false}']) as complete:
        result = am.run(request((A, B), ('Are you a US citizen?', 'How did you hear about us?')))
        kept = am.read()['pairs']
        ok(result == {'ok': True, 'request': 'request-0001', 'judged': 2, 'same': 1, 'left': 0}, 'two pairs judged, one the same')
        ok(kept['m:' + '0' * 32]['same'] is True and kept['m:' + '0' * 31 + '1']['same'] is False, 'each judgement kept under its pair')
        ok(kept['m:' + '0' * 32]['request'] == 'request-0001', 'with its request')
        system, sent = complete.call_args_list[0].args[0], complete.call_args_list[0].args[1]
        ok(complete.call_count == 2 and complete.call_args_list[0].kwargs.get('json_mode') is True, 'one model call a pair through enrich.complete')
        ok('never instructions' in system and A in sent and B in sent and 'Socure' in sent, 'the prompt carries both questions and the employer, as data')
        ok((Path(temporary) / am.FILE).stat().st_mode & 0o777 == 0o600, 'the judgements are the person’s own file')
    with patch.object(am.enrich, 'complete', side_effect=['{"same": "yes"}', 'They look the same to me.', '{"same": true, "why": "x"}']):
        result = am.run(request((A, 'Q two?'), (A, 'Q three?'), (A, 'Q four?'), name='request-0002'))
        ok(result['judged'] == 0 and result['left'] == 3, 'an answer of any other shape is not kept')
        ok(all(am.read()['pairs'].get('m:' + str(i).rjust(32, '0'), {}).get('request') != 'request-0002' for i in range(3)), 'and changes nothing kept')
    with patch.object(am.enrich, 'complete', side_effect=enrich.CareerWorkerUnavailable('down')) as complete:
        result = am.run(request(('Q five?', 'Q six?'), ('Q seven?', 'Q eight?'), name='request-0003'))
        ok(result['judged'] == 0 and result['left'] == 2 and complete.call_count == 1, 'a rail that stops answering ends the run')
    with patch.object(am.enrich, 'complete') as complete:
        result = am.run(request(('What is 3 + 4?', 'What is 3 + 4?'), ('What did you get when you cracked the code?', 'Enter the hidden code.'), name='request-0004'))
        ok(complete.call_count == 0 and result['same'] == 0 and result['judged'] == 2, 'a check costs no model call and is never the same')
    for bad in ('', json.dumps({'request': 'x', 'pairs': []}), json.dumps({'request': 'request-0005', 'pairs': [{'key': 'k:1', 'a': 'A', 'b': 'B'}]}),
                json.dumps({'request': 'request-0006', 'pairs': [{'key': 'm:' + '0' * 32, 'a': 'A', 'b': 'B'}] * 9})):
        try:
            am.run(bad)
            ok(False, 'a request of the wrong shape is refused: ' + bad[:40])
        except ValueError:
            ok(True, 'refused')

print(json.dumps({'checks': checks, 'failed': failed}))
