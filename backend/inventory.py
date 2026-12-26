import csv
import io
from dataclasses import asdict, dataclass, replace as replace_medicine
from itertools import chain
from .strengths import strength_key
from unicodedata import category, normalize

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_ITEMS = 2_000

COLUMNS = {
    "item_code": ("item_code", "medicine_code", "product_code", "sku", "code"),
    "medicine_name": ("medicine_name", "brand_name", "product_name", "name"),
    "ingredient": ("ingredient", "active_ingredient", "generic_name", "composition"),
    "strength": ("strength", "dose"),
    "manufacturer": ("manufacturer", "company", "mfr"),
    "package_version": ("package_version", "pack_version", "packaging_version"),
    "route": ("route", "administration_route"),
    "dosage_form": ("dosage_form", "form"),
    "shelf": ("shelf", "shelf_location", "bin", "location"),
}
HEADERS = {alias: field for field, aliases in COLUMNS.items() for alias in aliases}
FIELD_LIMITS = {
    "item_code": 64, "medicine_name": 160, "ingredient": 240,
    "strength": 80, "dosage_form": 80, "shelf": 80,
    "manufacturer": 160, "package_version": 80, "route": 80,
}


class InventoryError(ValueError):
    pass


@dataclass(frozen=True)
class Medicine:
    item_code: str
    medicine_name: str
    ingredient: str = ""
    strength: str = ""
    dosage_form: str = ""
    shelf: str = ""
    manufacturer: str = ""
    package_version: str = ""
    route: str = ""

    def details(self) -> dict:
        return asdict(self)

    def incomplete(self) -> bool:
        return not all((self.ingredient, self.strength, self.dosage_form))


def name_key(value: str) -> str:
    normalized = normalize("NFKC", value).casefold()
    if not any(char.isalnum() for char in normalized):
        return ""
    return "".join(char for char in normalized if char.isalnum() or category(char).startswith("M"))


@dataclass(frozen=True)
class StockFile:
    medicines: dict[str, Medicine]
    fields: frozenset[str]


def read_inventory(content: bytes, mapping: dict[str, str] | None = None) -> StockFile:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise InventoryError("Please save the inventory as CSV UTF-8 and upload it again.") from error
    first = next((line for line in text.splitlines() if line.strip()), "")
    if not first:
        raise InventoryError("This file is empty. Please include the header and at least one medicine.")
    delimiter = max((",", ";", "\t"), key=first.count)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    try:
        heading = next((row for row in reader if any(cell.strip() for cell in row)), [])
        fields = []
        for column in heading:
            key = "_".join(column.strip().casefold().replace("-", " ").replace("_", " ").split())
            field = mapping.get(column, "") if mapping is not None else HEADERS.get(key)
            if mapping is not None and not field:
                fields.append(None)
                continue
            if field and field not in COLUMNS:
                raise InventoryError("The column mapping contains an unsupported stock field.")
            if field is None:
                raise InventoryError("The file has a column outside the stock template. Please keep only the inventory columns listed on this page.")
            if field in fields:
                raise InventoryError(f"The file contains more than one column for {field.replace('_', ' ')}.")
            fields.append(field)
        missing = {"item_code", "medicine_name"} - set(fields)
        if missing:
            labels = ", ".join(field.replace("_", " ") for field in sorted(missing))
            raise InventoryError(f"The inventory is missing a required column: {labels}.")

        medicines = {}
        for row in reader:
            if not any(cell.strip() for cell in row):
                continue
            line = reader.line_num
            if len(row) != len(fields):
                raise InventoryError(f"Check line {line}. It has a different number of columns from the header.")
            values = {field: cell.strip() for field, cell in zip(fields, row) if field}
            for field, value in values.items():
                if len(value) > FIELD_LIMITS[field] or any(category(c) == "Cc" for c in value):
                    raise InventoryError(f"Check {field.replace('_', ' ')} on line {line}. Use plain text within {FIELD_LIMITS[field]} characters.")
            code = values["item_code"].upper()
            if not code or len(code) > FIELD_LIMITS["item_code"] or not name_key(values["medicine_name"]):
                raise InventoryError(f"Enter an item code and medicine name on line {line}.")
            if code in medicines:
                raise InventoryError(f"Item code {code} occurs more than once. Keep one row per stocked product or bin and use a distinct code for each.")
            values["item_code"] = code
            medicines[code] = Medicine(**values)
            if len(medicines) > MAX_ITEMS:
                raise InventoryError(f"This workspace supports up to {MAX_ITEMS:,} items. Please start with one dispensary.")
    except csv.Error as error:
        raise InventoryError(f"The CSV could not be read near line {reader.line_num}. Check that quoted values are closed correctly.") from error
    if not medicines:
        raise InventoryError("Please include at least one medicine below the heading.")
    return StockFile(medicines, frozenset(field for field in fields if field))


@dataclass
class InventoryChange:
    medicines: dict[str, Medicine]
    added: list[str]
    updated: list[str]
    removed: list[str]
    unchanged: list[str]

    @property
    def changed_codes(self) -> set[str]:
        return set(chain(self.added, self.updated))

    def summary(self, before: dict[str, Medicine]) -> dict:
        return {
            "added": len(self.added), "updated": len(self.updated),
            "removed": len(self.removed), "unchanged": len(self.unchanged),
            "current_total": len(self.medicines),
            "incomplete": sum(m.incomplete() for m in self.medicines.values()),
            "missing_shelf": sum(not m.shelf for m in self.medicines.values()),
            "changes": [
                {"item_code": code, "medicine_name": self.medicines[code].medicine_name,
                 "fields": field_changes(before[code], self.medicines[code])}
                for code in self.updated[:100]
            ],
            "examples": [
                {"type": change, "item_code": code, "medicine_name": source[code].medicine_name}
                for change, codes, source in (
                    ("added", self.added[:4], self.medicines),
                    ("updated", self.updated[:4], self.medicines),
                    ("removed", self.removed[:4], before),
                )
                for code in codes
            ],
        }


def plan_import(
    current: dict[str, Medicine], stock: StockFile, replace: bool,
) -> InventoryChange:
    after = {} if replace else current.copy()
    for code, medicine in stock.medicines.items():
        if code in current:
            supplied = {field: getattr(medicine, field) for field in stock.fields}
            medicine = replace_medicine(current[code], **supplied)
        if code in current and not field_changes(current[code], medicine):
            medicine = current[code]
        after[code] = medicine
    if len(after) > MAX_ITEMS:
        raise InventoryError(f"This import would exceed the {MAX_ITEMS:,}-item workspace limit.")
    added = sorted(after.keys() - current.keys())
    removed = sorted(current.keys() - after.keys())
    common = sorted(current.keys() & after.keys())
    return InventoryChange(
        after, added, [code for code in common if bool(field_changes(current[code], after[code]))],
        removed, [code for code in common if not field_changes(current[code], after[code])],
    )


def csv_bytes(headers, rows) -> bytes:
    def cell(value):
        value = str(value) if value is not None else ""
        # Text from an inventory or review must stay text when opened in a spreadsheet.
        if normalize("NFKC", value).lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")):
            return "'" + value
        return value

    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(headers)
    for row in rows:
        writer.writerow([cell(value) for value in row])
    return output.getvalue().encode("utf-8-sig")


def field_changes(before: Medicine, after: Medicine) -> list[dict]:
    differences = []
    for field in COLUMNS:
        if field == "item_code":
            continue
        a, b = getattr(before, field), getattr(after, field)
        key = strength_key if field == "strength" else lambda text: " ".join(normalize("NFKC", text).casefold().split())
        if key(a) != key(b):
            differences.append({"field": field, "before": a, "after": b})
    return differences


def inspect_inventory(content: bytes) -> dict:
    if len(content) > MAX_UPLOAD_BYTES:
        raise InventoryError("Please choose a CSV file under 2 MB.")
    try:
        text = content.decode("utf-8-sig")
        first = next((line for line in text.splitlines() if line.strip()), "")
        reader = csv.reader(io.StringIO(text, newline=""), delimiter=max((",", ";", "\t"), key=first.count), strict=True)
        headers = next((row for row in reader if any(cell.strip() for cell in row)), [])
        if not headers or len(headers) > 80 or len(set(headers)) != len(headers):
            raise InventoryError("Use unique column headings, with at most 80 columns.")
        if any(len(h) > 160 or any(category(c) == "Cc" for c in h) for h in headers):
            raise InventoryError("Please shorten the column headings and remove control characters.")
        rows = [row for row in reader if any(cell.strip() for cell in row)]
        if not rows or len(rows) > MAX_ITEMS or any(len(row) != len(headers) for row in rows):
            raise InventoryError("Use 1 to 2,000 stock rows, each with the same columns as the heading.")
        return {"headers": headers, "row_count": len(rows),
                "suggested": {h: HEADERS.get("_".join(h.strip().casefold().replace("-", " ").replace("_", " ").split()), "") for h in headers},
                "fields": list(COLUMNS)}
    except (UnicodeDecodeError, csv.Error) as error:
        raise InventoryError("Please save a valid CSV UTF-8 stock file.") from error
