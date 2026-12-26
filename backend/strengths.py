"""Conservative inventory equivalence, not clinical dose equivalence."""
import re
from decimal import Decimal, InvalidOperation
from unicodedata import normalize

MASS = {"mcg": Decimal(".001"), "ug": Decimal(".001"), "mg": Decimal(1), "g": Decimal(1000)}
VOLUME = {"ml": Decimal(1), "l": Decimal(1000)}

def strength_key(value: str) -> str:
    value = normalize("NFKC", value).casefold().replace("μ", "u").replace("µ", "u")
    value = re.sub(r"\b(micrograms?|milligrams?|grams?|millilitres?|milliliters?)\b",
                   lambda m: {"microgram":"mcg", "milligram":"mg", "gram":"g",
                              "millilitre":"ml", "milliliter":"ml"}[m[0].rstrip("s")], value)
    compact = re.sub(r"\s+", "", value)
    match = re.fullmatch(r"(\d+(?:\.\d+)?)(mcg|ug|mg|g)(?:/(\d+(?:\.\d+)?)?(ml|l))?", compact)
    if match:
        amount, unit, denominator, volume = match.groups()
        try:
            quantity = Decimal(amount) * MASS[unit]
            if volume:
                divisor = Decimal(denominator or 1) * VOLUME[volume]
                if divisor <= 0:
                    return compact
                return f"{(quantity / divisor).normalize()}mg/ml"
            return f"{quantity.normalize()}mg"
        except InvalidOperation:
            pass
    # Ambiguous combinations, percentages, IU and missing units remain literal.
    return compact
