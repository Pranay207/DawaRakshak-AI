# DawaRakshak AI 🛡️💊
### Proactive LASA Medicine Error Prevention & Smart Dispensary Rack Optimizer

DawaRakshak AI is an AI-driven physical inventory organizer and dispensing risk-mitigation co-pilot for hospital pharmacies. It proactively prevents fatal Look-Alike & Sound-Alike (LASA) medicine errors at the physical storage rack level before picking ever occurs.

---

## 🚨 The Problem
- **70,000+** branded medicine formulations circulate across Indian hospitals and pharmacies.
- Pharmacists pick **500+ prescriptions daily** under severe cognitive fatigue during peak hours.
- Confusing names (e.g., **Metformin** for diabetes vs. **Metronidazole** antibiotic) and identical packaging cause acute organ failure and preventable fatalities.
- Traditional solutions fail: **Paper wall charts** become outdated in days, **barcode scanners** only verify *after* picking, and **billing pop-ups** cause severe *alert fatigue* where staff blindly dismiss warnings.

---

## 💡 The Solution: Upstream Physical Isolation
Instead of interrupting pharmacists during high-pressure billing rush, DawaRakshak AI operates **upstream** during stock intake and shelf replenishment.

### The 6-Signal Multi-Modal Detection Engine:
1. **Orthographic Similarity:** Levenshtein & RapidFuzz string edit distance.
2. **Phonetic Sound-Alike:** Double Metaphone & Soundex keys for noisy ICU verbal orders.
3. **Strength & Dosage Conflict:** Unit parser detecting 10x overdose risks (e.g., 5mg vs 50mg).
4. **Formulation Matrix:** Ampoule vs. vial vs. blister packaging similarity score.
5. **Physical Rack Proximity Mapping:** 3D Euclidean coordinate distance between dispensary bins ($x, y, z$).
6. **Actionable Standardized Output:** Generates FDA/CDSCO compliant **Tall Man Lettering** (e.g., `metFORMIN` vs. `metroNIDAZOLE`) and safe spatial re-allocation plans.

---

## 🛠️ Key Features
- **Interactive 2D Pharmacy Shelf Visualizer:** Visualizes Racks A, B, C, D with real-time hazard detection and automated spatial separation.
- **Auditory Simulation (Web Speech API):** Speaks sound-alike pairs out loud to demonstrate verbal emergency confusion.
- **Real-Time Physical Buffer Distance Slider:** Live mathematical recalculation of risk scores based on shelf spacing.
- **Human-in-the-Loop Clinical Authority:** Licensed pharmacist digital sign-off with registration ID for mandatory **NABH Patient Safety Goal 3 (NPSG.03)** compliance.
- **Printable Thermal Shelf Label Generator:** Generates high-alert bin stickers with barcodes and Tall Man lettering.

---

## 🚀 Quick Start
Double-click `start_demo.bat` or open `index.html` directly in any web browser. No external dependencies or installation required.

---

## 🏛️ Project Information
- **Developed for:** SBI Youth Ideathon 2026 (Top 600 Selection Round)
- **Institution:** KG Reddy College of Engineering & Technology
