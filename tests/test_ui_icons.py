"""Keep RyneInvite's own interface free of emoji and native arrow glyphs.

Templates and user-supplied invitation content are intentionally excluded.
Use Lucide SVG icons for interface actions.
"""
from pathlib import Path
import re
import unittest


class UIIcons(unittest.TestCase):
    def test_no_emoji_or_native_arrows(self):
        source = Path(__file__).resolve().parents[1] / "frontend" / "src"
        symbols = re.compile(
            r"[\U0001F000-\U0001FAFF\uFE0F\u2190-\u21FF\u2300-\u23FF\u2600-\u27BF\u2B00-\u2BFF]"
        )
        hits = [
            f"{path.relative_to(source)}:{line_number}"
            for path in sorted(source.rglob("*"))
            if path.suffix in {".tsx", ".ts", ".css"}
            for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
            if symbols.search(line)
        ]
        self.assertFalse(hits, "Use vector UI icons instead: " + ", ".join(hits))


if __name__ == "__main__":
    unittest.main()
