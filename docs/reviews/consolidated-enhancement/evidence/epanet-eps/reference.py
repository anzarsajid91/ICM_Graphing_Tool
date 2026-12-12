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


rows = ['Time,B', ',m']
if api.EN_createproject(c.byref(project)):
    raise RuntimeError('Unable to create EPANET project')
try:
    with TemporaryDirectory() as temp:
        check('open', bytes(root / 'control.inp'), bytes(Path(temp) / 'control.rpt'), b'')
        check('openH')
        check('initH', 0)
        elapsed, step = c.c_long(), c.c_long()
        for hour, demand in enumerate((10, 20, 5)):
            check('runH', c.byref(elapsed))
            assert elapsed.value == hour * 3600
            for link in ('RA', 'AB'):
                assert abs(value('link', link, 8) - demand) < 1e-6
            for node, length in [('A', 100), ('B', 250)]:
                head = value('node', node, 10)
                loss = 10.67 * length * (demand / 1000 / 120)**1.852 / 0.2**4.871
                print(hour, node, head, head - (100 - loss))
                assert abs(head - (100 - loss)) < 0.01
            rows.append(f'2000-01-01 {hour:02d}:00:00,{head:.12f}')
            check('nextH', c.byref(step))
            assert step.value == (3600 if hour < 2 else 0)
        check('closeH')
        check('close')
finally:
    check('deleteproject')
(root / 'heads.csv').write_text('\n'.join(rows) + '\n')
