"""Stage pinned coordinate resources for local candidate review."""
import gzip
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
import tarfile


fixtures, root = map(Path, sys.argv[1:])
vendor = root / "web/vendor"
target = vendor / "proj4js-2.23.0"
licences = target / "licenses"
grid = vendor / "ostn15-2016"
licences.mkdir(parents=True, exist_ok=True)
grid.mkdir(parents=True, exist_ok=True)

def archive_member(archive, name):
    with tarfile.open(fixtures / archive) as package:
        return package.extractfile(name).read()

files = {
    grid / "OSTN15_NTv2_OSGBtoETRS.gsb.gz": (fixtures / "ostn15.gsb.gz").read_bytes(),
    target / "proj4.js": archive_member("proj4-2.23.0.tgz", "package/dist/proj4.js"),
    target / "LICENSE.md": archive_member("proj4-2.23.0.tgz", "package/LICENSE.md"),
    licences / "mgrs-1.0.0.md": archive_member("mgrs-1.0.0.tgz", "package/license.md"),
    licences / "wkt-parser-1.9.0.md": archive_member("wkt-parser-1.9.0.tgz", "package/LICENSE.md"),
}
condition_text = (fixtures / "BSD-2-Clause.txt").read_bytes().split(b"\n", 1)[1]
copyright_notice = "© Copyright and database rights Ordnance Survey Limited 2016. All rights reserved."
files[grid / "LICENSE.txt"] = copyright_notice.encode() + b"\n" + condition_text

expected = {
    'proj4js-2.23.0/LICENSE.md': (1454, 'd514fd8b286fc00a5c97a29f8a99b73f1a4053bbdd00c400aee5f24a1b6b301e'),
    'proj4js-2.23.0/licenses/mgrs-1.0.0.md': (1153, '069adb09f8be7a8d31415c476b5e25ea2da2f5150e69e32ac69179826f9d33b5'),
    'proj4js-2.23.0/licenses/wkt-parser-1.9.0.md': (1454, 'd514fd8b286fc00a5c97a29f8a99b73f1a4053bbdd00c400aee5f24a1b6b301e'),
    'proj4js-2.23.0/proj4.js': (135971, '3c800c9082229fe58fef68ed458b720ec81d9e9a398e71908275aeaecd76b437'),
    'ostn15-2016/LICENSE.txt': (1321, '728ee5107b2e25e9ed59fb19193a911ee0247795b14cc8cbdf49808934c2b039'),
    'ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz': (6650509, 'cf4d4efcad15b74c1f3755edeb23cf05344ae4a1bdc80dd135b6483daef57cea'),
}
for path, data in files.items():
    relative = path.relative_to(vendor).as_posix()
    if (len(data), sha256(data).hexdigest()) != expected[relative]:
        raise ValueError("Unrecognized candidate resource " + relative)
with gzip.GzipFile(fileobj=BytesIO(files[grid / "OSTN15_NTv2_OSGBtoETRS.gsb.gz"])) as stream:
    original = stream.read(15240385)
if len(original) != 15240384 or sha256(original).hexdigest() != "bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2":
    raise ValueError("Unrecognized original grid")
for path, data in files.items():
    path.write_bytes(data)
print("Staged six pinned candidate resources")
