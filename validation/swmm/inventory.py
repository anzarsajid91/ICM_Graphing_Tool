"""Build-time evidence for the two pinned SWMM outputs. No project input."""
import hashlib
import re
import sys
from pathlib import Path

sdk, source, link_map, dest = map(Path, sys.argv[1:])
members = sorted(set(re.findall(r'\b(lib[\w+-]+\.a\([\w.+-]+\.o\))', link_map.read_text())))
libraries = {item.split('(')[0] for item in members}
if libraries != {'libc.a', 'libcompiler_rt.a', 'libdlmalloc.a', 'libstubs.a'}:
    raise ValueError(f'Review changed link inputs {sorted(libraries)}')
dest.mkdir(exist_ok=True)
(dest / 'linked-members.txt').write_text('\n'.join(members) + '\n')
musl = sdk / 'system/lib/libc/musl'
files = {
    **({'EPANET licence': source / 'LICENSE', 'EPANET authors': source / 'AUTHORS'}
       if (source / 'include/epanet2_2.h').is_file() else {'SWMM README': source / 'README.md'}),
    'Emscripten including Node.js notices': sdk / 'LICENSE',
    'musl': musl / 'COPYRIGHT',
    'compiler-rt': sdk / 'system/lib/compiler-rt/LICENSE.TXT',
}
parts = []
for name, path in files.items():
    parts.append(name + '\n' + path.read_text())
parts.append('Doug Lea allocator\n' + '\n'.join((sdk / 'system/lib/dlmalloc.c').read_text().splitlines()[49:57]))
# Do not rely on the umbrella licence alone for embedded maths routines.
notices = {}
for member in members:
    match = re.fullmatch(r'libc\.a\((.+)\.o\)', member)
    if not match:
        continue
    for path in sorted((musl / 'src').glob('*/' + match[1] + '.c')):
        for block in re.findall(r'/\*.*?\*/', path.read_text(), re.S):
            if re.search('copyright|permission to|SPDX-License', block, re.I):
                notices.setdefault(block, []).append(str(path.relative_to(musl)))
for notice, paths in notices.items():
    parts.append(', '.join(sorted(paths)) + '\n' + notice)
text = '\n\n'.join(parts)
if 'Sun Microsystems' not in text or 'Arm Limited' not in text:
    raise ValueError('Check embedded math notices')
text = '\n'.join(line.rstrip() for line in text.splitlines()).strip() + '\n'
(dest / 'notice-review.txt').write_text(text)
for name in ['linked-members.txt', 'notice-review.txt']:
    print(hashlib.sha256((dest / name).read_bytes()).hexdigest(), name)
