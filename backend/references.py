"""A sourced starter library. Presence is not a clinical risk score."""
FDA = "https://www.fda.gov/drugs/medication-errors-related-cder-regulated-drug-products/fda-name-differentiation-project"
INDIA = "https://pmc.ncbi.nlm.nih.gov/articles/PMC11127203/"
FDA_PAIRS = [
    ("Acetohexamide", "Acetazolamide"), ("Bupropion", "Buspirone"),
    ("Chlorpromazine", "Chlorpropamide"), ("Cisplatin", "Carboplatin"),
    ("Clomiphene", "Clomipramine"), ("Cyclosporine", "Cycloserine"),
    ("Daunorubicin", "Doxorubicin"), ("Dimenhydrinate", "Diphenhydramine"),
    ("Dobutamine", "Dopamine"), ("Glipizide", "Glyburide"),
    ("Hydralazine", "Hydroxyzine"), ("Medroxyprogesterone", "Methylprednisolone"),
    ("Medroxyprogesterone", "Methyltestosterone"), ("Methylprednisolone", "Methyltestosterone"),
    ("Migalastat", "Miglustat"), ("Nicardipine", "Nifedipine"),
    ("Prednisone", "Prednisolone"), ("Risperidone", "Ropinirole"),
    ("Sulfadiazine", "Sulfisoxazole"), ("Tolazamide", "Tolbutamide"),
    ("Trazodone", "Tramadol"), ("Vinblastine", "Vincristine"),
]
REFERENCE_PAIRS = [(a, b, "FDA name differentiation list", FDA) for a, b in FDA_PAIRS] + [
    ("Olvance", "Oleanz", "Published Indian LASA example", INDIA),
]
LIBRARY_VERSION = "starter-2"
