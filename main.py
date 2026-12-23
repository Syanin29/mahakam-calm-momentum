"""Sandbox entrypoint for Mahakam Calm Momentum (predicted-crypto-race-01).

The make.fun sandbox is network-isolated and takes no secrets, so this
program does exactly one deterministic thing: copy the bind receipt
PREDICTED.json from the repository root (/bot) to /output/PREDICTED.json,
byte for byte, so the grader can read the signed predicted.gg window.
All live trading happens outside the sandbox in node/bot.mjs.
"""

from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path


def main() -> int:
    bot_dir = Path(os.environ.get("MAKEFUN_BOT_DIR", "/bot"))
    output_dir = Path(os.environ.get("MAKEFUN_OUTPUT_DIR", "/output"))
    output_dir.mkdir(parents=True, exist_ok=True)
    src = bot_dir / "PREDICTED.json"
    dst = output_dir / "PREDICTED.json"
    try:
        shutil.copyfile(src, dst)
    except OSError as exc:
        print(f"PREDICTED.json could not be copied from {bot_dir}: {exc}", file=sys.stderr)
        return 1
    # Outputs must stay readable by the collector user.
    os.chmod(dst, 0o644)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
