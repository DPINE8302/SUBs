import gzip
import json
from pathlib import Path
import unittest

from extract import BBOX, centroid, clip_segment, destination, home_weight, in_box


class Rules(unittest.TestCase):
    def test_homes_explicit_tags_only(self):
        for t in ({}, {"building":"yes"}, {"building":"commercial"},
                  {"building":"house", "abandoned":"yes"}):
            self.assertIsNone(home_weight(t))
        self.assertGreater(home_weight({"building":"apartments"}), home_weight({"building":"house"}))

    def test_destinations_explicit_tags_only(self):
        self.assertIsNone(destination({"building":"yes"}))
        self.assertIsNone(destination({"shop":"vacant"}))
        self.assertIsNone(destination({"building":"retail", "disused":"yes"}))
        self.assertEqual(destination({"shop":"supermarket"})[1], "shop")
        self.assertEqual(destination({"amenity":"school"})[1], "public")
        self.assertEqual(destination({"office":"company"})[1], "work")

    def test_geometric_centroid(self):
        p, a = centroid([(100.,13.),(102.,13.),(102.,14.),(100.,14.),(100.,13.)])
        self.assertEqual(p, (101., 13.5))
        self.assertEqual(a, 2)

    def test_clip(self):
        self.assertEqual(clip_segment((100.45,13.73),(100.56,13.73)),
                         ((100.48,13.73),(100.55,13.73)))
        self.assertIsNone(clip_segment((100.45,13.8),(100.56,13.8)))


class Asset(unittest.TestCase):
    def test_shipped_asset(self):
        target = Path(__file__).parents[2] / "assets" / "bangkok-real-places.json.gz"
        with gzip.open(target, "rt", encoding="utf-8") as f:
            d = json.load(f)
        self.assertLessEqual(target.stat().st_size, 500_000)
        self.assertEqual(d["meta"]["bbox"], list(BBOX))
        self.assertEqual(d["meta"]["license"], "ODbL-1.0")
        self.assertEqual(d["meta"]["counts"]["homes"], len(d["homes"]))
        self.assertEqual(d["meta"]["counts"]["destinations"], len(d["destinations"]))
        self.assertEqual(d["meta"]["counts"]["named_road_segments"], len(d["roads"]))
        self.assertEqual(d["meta"]["counts"]["footprints"], len(d["footprints"]))
        self.assertGreater(len(d["homes"]), 100)
        self.assertGreater(len(d["destinations"]), 100)
        self.assertGreater(len(d["roads"]), 100)
        self.assertGreater(len(d["footprints"]), 100)
        for lon, lat, w in d["homes"]:
            self.assertTrue(in_box((lon, lat)))
            self.assertIn(w, {1, 4})
        self.assertEqual({row[3] for row in d["destinations"]}, {"work", "shop", "public"})
        for lon, lat, w, _ in d["destinations"]:
            self.assertTrue(in_box((lon, lat)))
            self.assertIn(w, {1, 2, 3})
        for name, line in d["roads"]:
            self.assertTrue(name.strip() and len(line) >= 2)
            self.assertTrue(all(map(in_box, line)))
            self.assertTrue(all(a != b for a, b in zip(line, line[1:])))
        for ring in d["footprints"]:
            self.assertTrue(len(ring) >= 4 and ring[0] == ring[-1])
            self.assertTrue(all(map(in_box, ring)))


if __name__ == "__main__":
    unittest.main()
