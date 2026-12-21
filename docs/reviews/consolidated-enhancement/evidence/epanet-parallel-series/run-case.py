"""Evaluate one pinned independent EPANET case and the Hydra Bench browser API."""
import argparse
import ctypes as c
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from icm_workbench.browser_api import pipe_system_curve

P = c.c_void_p
I = c.c_int
S = c.c_char_p
D = c.c_double


def epanet_result(library, model):
    api = c.CDLL(str(library.resolve()))
    spec = {
        'createproject': [c.POINTER(P)],
        'open': [P, S, S, S],
        'openH': [P],
        'initH': [P, I],
        'runH': [P, c.POINTER(c.c_long)],
        'getnodeindex': [P, S, c.POINTER(I)],
        'getlinkindex': [P, S, c.POINTER(I)],
        'getnodevalue': [P, I, I, c.POINTER(D)],
        'getlinkvalue': [P, I, I, c.POINTER(D)],
        'closeH': [P], 'close': [P], 'deleteproject': [P],
    }
    functions = {name: getattr(api, 'EN_' + name) for name in spec}
    for name, types in spec.items():
        functions[name].argtypes = types
        functions[name].restype = I

    def check(name, *args):
        code = functions[name](*args)
        if code:
            raise RuntimeError(f'EPANET {name} returned {code}.')

    def value(element, identity, property_id):
        index, result = I(), D()
        check(f'get{element}index', project, identity.encode(), c.byref(index))
        check(f'get{element}value', project, index, property_id, c.byref(result))
        return result.value

    project = P()
    check('createproject', c.byref(project))
    try:
        with TemporaryDirectory() as target:
            report = Path(target) / 'reference.rpt'
            check('open', project, bytes(model), bytes(report), b'')
            check('openH', project)
            check('initH', project, 0)
            elapsed = c.c_long()
            check('runH', project, c.byref(elapsed))
            assert elapsed.value == 0
            heads = {node: value('node', node, 10) for node in ('Supply', 'Split', 'Demand')}
            flows = {link: value('link', link, 8) / 1000 for link in ('Inlet', 'BarrelA', 'BarrelB')}
            check('closeH', project)
            check('close', project)
            residual = flows['Inlet'] - flows['BarrelA'] - flows['BarrelB']
            assert abs(residual) < 1e-9, residual
            return {'heads_m': heads, 'flows_m3_s': flows}
    finally:
        check('deleteproject', project)


def pipe(length, diameter, roughness, minor, entrance, exit_):
    return dict(length_m=length, diameter_m=diameter, roughness_m=roughness,
                minor_k=minor, entrance_k=entrance, exit_k=exit_)


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('library', type=Path)
    cli.add_argument('model', type=Path)
    args = cli.parse_args()
    independent = epanet_result(args.library, args.model)
    stages = [[pipe(180, .28, .00020, .7, .5, .3)],
              [pipe(350, .20, .00030, 1.2, .5, .7),
               pipe(500, .24, .00045, .2, .1, .4)]]
    # EPANET v2.2 defines base viscosity in ft²/s. Align SI units explicitly.
    viscosity = 1.1e-5 * .3048**2
    candidate = json.loads(pipe_system_curve(stages, 0, .075, .10, 'calculated', viscosity))
    heads = independent['heads_m']
    ref_loss = heads['Supply'] - heads['Demand']
    expected_losses = [heads['Supply'] - heads['Split'], *([heads['Split'] - heads['Demand']] * 2)]
    reference_flows = list(independent['flows_m3_s'].values())
    summary = {
        'inputs': {'viscosity_m2_s': viscosity, 'stages': stages, 'flow_m3_s': .075},
        'epanet': independent,
        'hydra': {'method': candidate['method'], 'total_loss_m': candidate['loss_m'],
                  'flows_m3_s': [r['flow_m3_s'] for r in candidate['rows']],
                  'losses_m': [r['loss_m'] for r in candidate['rows']],
                  'reynolds': [r['reynolds'] for r in candidate['rows']]},
        'head_loss_error_pct': 100 * (candidate['loss_m'] / ref_loss - 1),
        'link_loss_error_pct': [100 * (r['loss_m'] / h - 1) for r,h in zip(candidate['rows'], expected_losses)],
        'flow_error_pct': [100 * (r['flow_m3_s'] / q - 1) for r,q in zip(candidate['rows'], reference_flows)],
    }
    assert all(r['regime'] == 'turbulent' for r in candidate['rows'])
    assert abs(summary['head_loss_error_pct']) < 1
    assert max(map(abs, summary['link_loss_error_pct'])) < 1
    assert max(map(abs, summary['flow_error_pct'])) < 1
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
