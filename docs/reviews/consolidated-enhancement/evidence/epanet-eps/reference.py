"""Synthetic EPANET 2.2 EPS reference. No product runtime dependency."""
import ctypes as c
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
from math import pi

root = Path(__file__).resolve().parent
api = c.CDLL(str(Path(sys.argv[1]).resolve()))
project = c.c_void_p()


def check(name, *args):
    result = getattr(api, 'EN_' + name)(project, *args)
    if result:
        raise RuntimeError(f'{name} returned {result}')


def value(kind, name, code):
    index, result = c.c_int(), c.c_double()
    check('get' + kind + 'index', name.encode(), c.byref(index))
    check('get' + kind + 'value', index, code, c.byref(result))
    return result.value


def tank_check(seconds, heads, flows, prior):
    volume = value('node', 'B', 24)
    status = value('link', 'RA', 11)
    print(seconds, heads, flows, volume, status)
    assert abs(heads[0] - 85) < 1e-6
    assert status == int(seconds < 1500 or seconds >= 5700)
    assert abs(flows[0] - flows[1] - 5) < 0.001
    if not status:
        assert abs(flows[0]) < 0.001 and flows[1] < 0
    else:
        assert flows[1] > 0
    assert abs(volume - pi * 100 * (heads[2] - 80)) < 0.02
    if prior:
        t, previous, inflow = prior[-1]
        assert abs(volume - previous - inflow * (seconds - t) / 1000) < 0.002
    else:
        assert abs(heads[2] - 83) < 1e-6
    if seconds == 5700:
        assert abs(prior[1][1] - volume - 21) < 0.002
    prior.append((seconds, volume, flows[1]))
    return [volume, status]


options = {'--reverse': 'reverse', '--tank': 'tank'}
if len(sys.argv) > 3 or (len(sys.argv) == 3 and sys.argv[2] not in options):
    raise ValueError('Expected library path and optional --reverse or --tank')
name = options[sys.argv[2]] if len(sys.argv) == 3 else 'control'
tank = name == 'tank'
times = [0, 1500, 3600, 5700, 7200] if tank else [0, 3600, 7200]
prior = []
rows = ['Time,B', ',m']
samples = ['seconds,R_m,A_m,B_m,RA_Lps,AB_Lps']
if tank:
    samples[0] += ',B_m3,RA_open'
if api.EN_createproject(c.byref(project)):
    raise RuntimeError('Unable to create EPANET project')
try:
    with TemporaryDirectory() as temp:
        check('open', bytes(root / (name + '.inp')), bytes(Path(temp) / 'control.rpt'), b'')
        check('openH')
        check('initH', 0)
        elapsed, step = c.c_long(), c.c_long()
        for i, seconds in enumerate(times):
            check('runH', c.byref(elapsed))
            assert elapsed.value == seconds
            flows = [value('link', link, 8) for link in ('RA', 'AB')]
            heads = [value('node', node, 10) for node in ('R', 'A', 'B')]
            extra = []
            if tank:
                extra = tank_check(seconds, heads, flows, prior)
            else:
                demand = (10, 20, 5)[i]
                assert abs(flows[0] - demand) < 1e-6
                assert abs(flows[1] - (-demand if name == 'reverse' else demand)) < 1e-6
                assert abs(heads[0] - 100) < 1e-6
                for head, length in zip(heads[1:], [100, 250]):
                    loss = 10.67 * length * (demand / 1000 / 120)**1.852 / 0.2**4.871
                    assert abs(head - (100 - loss)) < 0.01
                rows.append(f'2000-01-01 {i:02d}:00:00,{heads[2]:.12f}')
            samples.append(','.join(map(str, [elapsed.value, *heads, *flows, *extra])))
            check('nextH', c.byref(step))
            assert step.value == (times[i + 1] - seconds if i + 1 < len(times) else 0)
        check('closeH')
        check('close')
finally:
    check('deleteproject')
(root / (name + '.csv')).write_text('\n'.join(samples) + '\n')
if name == 'control':
    (root / 'heads.csv').write_text('\n'.join(rows) + '\n')
