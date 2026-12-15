import unittest
from pathlib import Path
from xml.etree import ElementTree

DECK = Path(__file__).resolve().parents[1] / "static" / "cards.svg"
SVG = "{http://www.w3.org/2000/svg}"
RANKS = "A 2 3 4 5 6 7 8 9 10 J Q K".split()
SUITS = "SHDC"


class CardTests(unittest.TestCase):
    def setUp(self):
        self.deck = ElementTree.parse(DECK).getroot()
        self.ids = {node.attrib["id"]: node for node in self.deck.iter() if "id" in node.attrib}

    def test_deck(self):
        symbols = self.deck.findall(SVG + "symbol")
        backs = {"back", "back-arcade", "back-sunset", "back-circuit", "back-kitsune"}
        expected = {r + s for s in SUITS for r in RANKS} | {"joker"} | backs
        self.assertEqual({s.attrib["id"] for s in symbols}, expected)
        self.assertEqual(len(self.ids), len(self.deck.findall(".//*[@id]")))
        for symbol in symbols:
            self.assertEqual(symbol.attrib["viewBox"], "0 0 100 140")
        for use in self.deck.iter(SVG + "use"):
            self.assertIn(use.attrib["href"].removeprefix("#"), self.ids)

    def test_card_faces(self):
        def marks(key):
            if key in SUITS or key in ("jack", "queen", "king"):
                return [key]
            return [
                mark
                for ref in self.ids[key].iter(SVG + "use")
                for mark in marks(ref.attrib["href"][1:])
            ]

        for suit in SUITS:
            for value, rank in enumerate(RANKS, 1):
                with self.subTest(card=rank + suit):
                    card = self.ids[rank + suit]
                    self.assertIsNotNone(card.find(f"{SVG}use[@href='#rank{rank}']"))
                    centre = [suit] * value if value <= 10 else [dict(J="jack", Q="queen", K="king")[rank]]
                    self.assertEqual(marks(rank + suit), [suit, suit] + centre)
