"""Check the portable build contract, not browser quality or server-side approval."""
import json
import pathlib
import unittest
import zipfile

DIST=pathlib.Path(__file__).resolve().parents[1]/"templates"/"dist"

class TemplatePackTests(unittest.TestCase):
    def test_masters(self):
        packs=list((DIST/"masters").glob("*.zip"))
        self.assertEqual(len(packs),3)
        collections=set()
        for path in packs:
            with zipfile.ZipFile(path) as z:
                names=set(z.namelist())
                self.assertTrue({"index.html","style.css","motion.js","manifest.json","assets.json","thumbnail.webp"}<=names)
                manifest=json.loads(z.read("manifest.json"))
                assets=json.loads(z.read("assets.json"))
                self.assertEqual(manifest["runtime"],"ryne-runtime@1")
                collections.add(manifest["required_package"])
                for slot in assets["slots"]: self.assertIn(slot["file"],names)
                if manifest["id"] == "serat":
                    self.assertNotIn("assets/interlude.webp", names)
                    self.assertNotIn("interlude-art", {slot["id"] for slot in assets["slots"]})
                    self.assertNotIn(b'data-ryne-slot="interlude-art"', z.read("index.html"))
                self.assertIsNone(z.testzip())
        self.assertEqual(collections,{"essential","alive","story"})

    def test_themes(self):
        packs=list((DIST/"themes").glob("*.zip"))
        self.assertEqual(len(packs),9)
        found=set()
        for path in packs:
            with zipfile.ZipFile(path) as z:
                manifest=json.loads(z.read("theme.json"))
                self.assertEqual(manifest["standard"],"ryne.theme@1")
                found.add((manifest["collection"],manifest["category"]))
                for file in manifest["slots"].values(): self.assertIn(file,z.namelist())
                if path.name.startswith("serat__"):
                    self.assertNotIn("interlude-art", manifest["slots"])
                self.assertIn("thumbnail.webp",z.namelist())
                self.assertIsNone(z.testzip())
        self.assertEqual(len(found),9)

if __name__=="__main__": unittest.main(verbosity=2)
