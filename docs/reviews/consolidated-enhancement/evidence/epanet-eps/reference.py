"""Synthetic EPANET 2.2 EPS reference. No product runtime dependency."""
import ctypes as c
from pathlib import Path
from tempfile import TemporaryDirectory
import sys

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


reverse = sys.argv[2:] == ['--reverse']
if sys.argv[2:] and not reverse:
    raise ValueError('Expected library path followed by optional --reverse')
name = 'reverse' if reverse else 'control'
rows = ['Time,B', ',m']
samples = ['seconds,R_m,A_m,B_m,RA_Lps,AB_Lps']
if api.EN_createproject(c.byref(project)):
    raise RuntimeError('Unable to create EPANET project')
try:
    with TemporaryDirectory() as temp:
        check('open', bytes(root / (name + '.inp')), bytes(Path(temp) / 'control.rpt'), b'')
        check('openH')
        check('initH', 0)
        elapsed, step = c.c_long(), c.c_long()
        for hour, demand in enumerate((10, 20, 5)):
            check('runH', c.byref(elapsed))
            assert elapsed.value == hour * 3600
            flows = [value('link', link, 8) for link in ('RA', 'AB')]
            assert abs(flows[0] - demand) < 1e-6
            assert abs(flows[1] - (-demand if reverse else demand)) < 1e-6
            heads = [value('node', 'R', 10)]
            assert abs(heads[0] - 100) < 1e-6
            for node, length in [('A', 100), ('B', 250)]:
                head = value('node', node, 10)
                heads.append(head)
                loss = 10.67 * length * (demand / 1000 / 120)**1.852 / 0.2**4.871
                print(hour, node, head, head - (100 - loss))
                assert abs(head - (100 - loss)) < 0.01
            samples.append(','.join(map(str, [elapsed.value, *heads, *flows])))
            rows.append(f'2000-01-01 {hour:02d}:00:00,{head:.12f}')
            check('nextH', c.byref(step))
            assert step.value == (3600 if hour < 2 else 0)
        check('closeH')
        check('close')
finally:
    check('deleteproject')
(root / (name + '.csv')).write_text('\n'.join(samples) + '\n')
if not reverse:
    (root / 'heads.csv').write_text('\n'.join(rows) + '\n')
