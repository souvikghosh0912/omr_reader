#!/usr/bin/env python3
"""Count project lines of code while excluding dependencies and generated folders."""

import os
from pathlib import Path
from collections import defaultdict

ROOT = Path(".").resolve()

EXCLUDED_DIRS = {
    "node_modules", "venv", ".venv", "env", "__pycache__", ".git",
    ".next", "dist", "build", "out", "coverage", ".turbo", ".cache",
    "vendor", "target", "Pods", "DerivedData",
}

EXCLUDED_FILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb",
    "Cargo.lock", "poetry.lock", "uv.lock",
}

EXTENSIONS = {
    ".js", ".jsx", ".ts", ".tsx", ".py", ".java", ".kt", ".go",
    ".rs", ".c", ".cpp", ".h", ".hpp", ".cs", ".php", ".rb",
    ".swift", ".html", ".css", ".scss", ".sass", ".json", ".yaml",
    ".yml", ".toml", ".md", ".sql", ".sh", ".bash", ".vue",
    ".svelte", ".xml", ".dart", ".lua", ".r", ".ipynb",
}

stats = defaultdict(lambda: {
    "files": 0, "total": 0, "code": 0, "blank": 0, "comment": 0
})

def count_file(path: Path) -> None:
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (UnicodeDecodeError, OSError):
        return

    ext = path.suffix.lower() or "[no extension]"
    code = blank = comment = 0

    for line in lines:
        stripped = line.strip()
        if not stripped:
            blank += 1
        elif stripped.startswith(("#", "//", "--")):
            comment += 1
        else:
            code += 1

    stats[ext]["files"] += 1
    stats[ext]["total"] += len(lines)
    stats[ext]["code"] += code
    stats[ext]["blank"] += blank
    stats[ext]["comment"] += comment

def main() -> None:
    for current, dirs, files in os.walk(ROOT):
        dirs[:] = [
            d for d in dirs
            if d not in EXCLUDED_DIRS and not d.startswith(".")
        ]

        for filename in files:
            path = Path(current) / filename
            if filename in EXCLUDED_FILES:
                continue
            if path.suffix.lower() not in EXTENSIONS:
                continue
            count_file(path)

    print("\\n========== PROJECT LOC REPORT ==========\\n")
    for ext, data in sorted(stats.items()):
        print(
            f"{ext:12} {data['files']:5} files | "
            f"{data['code']:9,} code lines"
        )

    totals = {
        key: sum(item[key] for item in stats.values())
        for key in ("files", "total", "code", "blank", "comment")
    }

    print("\\n========================================")
    print(f"Files:          {totals['files']:,}")
    print(f"Total lines:    {totals['total']:,}")
    print(f"Code LOC:       {totals['code']:,}")
    print(f"Blank lines:    {totals['blank']:,}")
    print(f"Comment lines:  {totals['comment']:,}")
    print("========================================\\n")

if __name__ == "__main__":
    main()
