from dataclasses import dataclass
from functools import cached_property

import jellyfish
from rapidfuzz.distance import JaroWinkler, Levenshtein

from .inventory import Medicine, name_key
from .strengths import strength_key
from .references import REFERENCE_PAIRS

FDA = "https://www.fda.gov/drugs/medication-errors-related-cder-regulated-drug-products/fda-name-differentiation-project"
INDIAN_EXAMPLE = "https://pmc.ncbi.nlm.nih.gov/articles/PMC11127203/"
KNOWN_PAIRS = {
    frozenset(("olvance", "oleanz")): ("Published Indian LASA example", INDIAN_EXAMPLE),
    frozenset(("dopamine", "dobutamine")): ("FDA name differentiation list", FDA),
    frozenset(("vinblastine", "vincristine")): ("FDA name differentiation list", FDA),
}
KNOWN_PAIRS.update({frozenset((name_key(a), name_key(b))): (label, url) for a, b, label, url in REFERENCE_PAIRS})


@dataclass(frozen=True)
class Match:
    reasons: list[str]
    priority: int
    reference: tuple[str, str] | None


@dataclass(frozen=True)
class IndexedMedicine:
    medicine: Medicine

    @cached_property
    def name(self) -> str:
        return name_key(self.medicine.medicine_name)

    @cached_property
    def ingredient(self) -> str:
        return name_key(self.medicine.ingredient)

    @cached_property
    def strength(self) -> str:
        return strength_key(self.medicine.strength)

    @cached_property
    def form(self) -> str:
        return name_key(self.medicine.dosage_form)

    @cached_property
    def sound(self) -> str:
        if self.name.isascii() and self.name.isalpha() and len(self.name) >= 4:
            return jellyfish.metaphone(self.name)
        return ""


def compare(left: IndexedMedicine, right: IndexedMedicine) -> Match | None:
    a, b = left.medicine, right.medicine
    reference = KNOWN_PAIRS.get(frozenset((left.name, right.name)))
    if not reference and left.ingredient and right.ingredient:
        reference = KNOWN_PAIRS.get(frozenset((left.ingredient, right.ingredient)))

    same_name = left.name == right.name
    spelling = JaroWinkler.normalized_similarity(left.name, right.name)
    looks_similar = spelling >= 0.87 and Levenshtein.normalized_similarity(left.name, right.name) >= 0.55
    sounds_similar = bool(spelling >= 0.72 and left.sound and left.sound == right.sound)
    if not (reference or same_name or looks_similar or sounds_similar):
        return None

    different_ingredient = bool(left.ingredient and right.ingredient and left.ingredient != right.ingredient)
    different_strength = bool(left.strength and right.strength and left.strength != right.strength)
    different_form = bool(left.form and right.form and left.form != right.form)
    route_a, route_b = name_key(a.route), name_key(b.route)
    different_route = bool(route_a and route_b and route_a != route_b)
    same_shelf = bool(a.shelf and a.shelf.casefold() == b.shelf.casefold())

    if (
        same_name and left.ingredient and right.ingredient
        and left.strength and right.strength and left.form and right.form
        and not (different_ingredient or different_strength or different_form or different_route or reference)
    ):
        return None
    reasons = []
    if same_name:
        reasons.append("Same medicine name on two inventory records.")
    elif looks_similar:
        reasons.append("The medicine names have similar spelling.")
    if sounds_similar and not same_name:
        reasons.append("The names may sound similar when spoken.")
    if reference:
        reasons.append(f"This pair appears in a reference: {reference[0]}.")
    if different_ingredient:
        reasons.append("The records list different active ingredients.")
    if different_strength:
        reasons.append("The strength entries differ. Please check the units.")
    if different_form:
        reasons.append("The records list different dosage forms.")
    if different_route:
        reasons.append("The records list different administration routes.")
    if same_shelf:
        reasons.append("Both records list the same shelf or bin.")
    if a.incomplete() or b.incomplete():
        reasons.append("Some medicine details are missing. Please check the original stock records.")

    # This is queue ordering, with no interpretation as a clinical probability.
    priority = 2 if reference or same_shelf or (same_name and different_ingredient) else 1
    return Match(reasons, priority, reference)
