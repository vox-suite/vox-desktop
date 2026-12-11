#!/usr/bin/env python3
"""Catch new product database connections in Desktop modules."""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
direct_clients = re.compile(
    r"\b(?:Database|DatabaseConnection|(?:Pg|Sqlite|MySql|Any)(?:Pool|PoolOptions|Connection)|Connection)"
    r"\s*::\s*(?:connect(?:_lazy|_with|_lazy_with)?|open(?:_with_flags|_in_memory)?)\s*\("
    r"|/(?:rest/v1/|storage/v1/object/)|@supabase/supabase-js"
)
violations = []
for directory in ("src", "src-tauri/src", "crates"):
    for path in sorted((root / directory).rglob("*")):
        if path.suffix not in {".rs", ".ts", ".tsx"} or "target" in path.relative_to(root).parts:
            continue
        relative = path.relative_to(root).as_posix()
        source = path.read_text()
        for match in direct_clients.finditer(source):
            number = source.count("\n", 0, match.start()) + 1
            violations.append(f"{relative}:{number}")

if violations:
    raise SystemExit(
        "Desktop product data must use Core's Database module:\n" + "\n".join(violations)
    )
