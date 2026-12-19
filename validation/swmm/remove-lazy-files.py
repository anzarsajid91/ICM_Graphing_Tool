from pathlib import Path
import sys

path = Path(sys.argv[1])
template = path.read_text(encoding="utf-8")
start = template.index("    // Makes sure a file's contents are loaded.")
end = template.index("    // Removed v1 functions", start)
path.write_text(template[:start] + template[end:], encoding="utf-8")
