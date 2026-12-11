"""The README's numbers and pictures against the repository: the statement counts it quotes are the ones the code
browser's counter gives (site/build.py), and every picture it names is there. scripts/readme-images draws the pictures.
"""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "site"))
import build  # noqa: E402

TRANSLATIONS = ROOT / "examples" / "translations"


def counts(pair: Path) -> list[int]:
    """A pair's statements, the original's and then the TSP's."""
    return [build.count_side(TRANSLATIONS, sorted(str(f.relative_to(TRANSLATIONS)) for f in (pair / side).rglob("*")
                                                  if f.is_file() and f.name != build.ORDER_FILE)) for side in build.PAIR_SIDES]


class ReadmeTest(unittest.TestCase):
    def setUp(self):
        self.readme = (ROOT / "README.md").read_text(encoding="utf-8")

    def test_the_hero_pair_has_the_statements_quoted(self):
        original, tsp = counts(TRANSLATIONS / "media-transcoder")
        said = f"Its {original} statements of Python are {tsp} statements of TSP."
        self.assertIn(said, self.readme)
        self.assertIn(said, (ROOT / "docs" / "pages" / "index.html").read_text(encoding="utf-8"))
        hero = (ROOT / "docs" / "hero.svg").read_text(encoding="utf-8")
        self.assertIn(f"{original} statements of Python beside their {tsp} statements of TSP", hero, "run scripts/readme-images")

    def test_the_translations_have_the_ratios_quoted(self):
        pairs = [p for p in sorted(TRANSLATIONS.iterdir()) if p.is_dir()]
        ratios = [round(original / tsp, 1) for original, tsp in map(counts, pairs)]
        self.assertEqual(len(pairs), 10)
        self.assertIn(f"The ten translations have {min(ratios)} to {max(ratios)} times fewer statements", self.readme)

    def test_every_picture_is_there(self):
        named = re.findall(r'(?:src|srcset)="\./(docs/[^"]+\.(?:png|svg))"|!\[[^\]]*\]\(\./(docs/[^)]+)\)', self.readme)
        paths = [a or b for a, b in named]
        self.assertGreaterEqual(len(paths), 3)
        for rel in paths:
            self.assertTrue((ROOT / rel).is_file(), rel)

    def test_a_code_picture_has_its_source_under_it(self):
        pictures = re.findall(r'<img src="\./docs/readme/([\w-]+)-light\.png"', self.readme)
        blocks = re.findall(r'<img src="\./docs/readme/([\w-]+)-light\.png"[^>]*>[\s\S]*?```tsp\n', self.readme)
        self.assertEqual(pictures, blocks)
        self.assertNotRegex(re.sub(r"<details>[\s\S]*?</details>", "", self.readme), r"```tsp", "a tsp block outside <details>: give it a picture")


if __name__ == "__main__":
    unittest.main()
