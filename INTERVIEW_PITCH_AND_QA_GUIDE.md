# 🏆 SBI Youth Ideathon 2026 — Interview Round Master Guide (Top 600)
**Team INNOVIX** | **UID:** 86900 | **Project:** DawaRakshak AI  
**College:** KG Reddy College of Engineering & Technology  

---

## 🕒 Part 1: How Your 10-Minute Interview Will Flow

| Time | Segment | What You Do |
| :--- | :--- | :--- |
| **00:00 - 02:00** | **The 2-Minute Elevator Pitch** | Speak confidently with the screen shared (open `index.html` or your Solution Diagram). |
| **02:00 - 05:00** | **Live Prototype & Architecture Walkthrough** | Show the 6-Signal Engine, the Voice Pronunciation, the 2D Shelf Visualizer, and the Pharmacist Sign-Off. |
| **05:00 - 09:00** | **Judges Q&A Drill** | Handle their questions using the exact answers in Part 4 below. |
| **09:00 - 10:00** | **Closing & Next Milestones** | Reiterate your 3-week prototype and 3-month hospital pilot goals. |

---

## 🎙️ Part 2: Word-for-Word 2-Minute Pitch Script

> *(Start with your camera ON, smiling, and screen sharing `index.html` on the 6-Signal Engine tab)*

**[00:00 - 00:30] — The Problem & Fatal Danger**
> *"Respected judges, good morning. We are Team INNOVIX from KG Reddy College of Engineering and Technology, presenting **DawaRakshak AI**.*  
> *In India, over 70,000 branded formulations circulate in the market. In busy hospital dispensaries, pharmacists pick over 500 prescriptions daily under severe cognitive fatigue. This causes lethal **Look-Alike & Sound-Alike (LASA) medicine errors**—for example, mistaking the anti-diabetic **Metformin** for the antibiotic **Metronidazole**, or swapping 5mg with 50mg, leading to acute organ toxicity and patient fatalities."*

**[00:30 - 01:00] — Why Current Solutions Fail (Your Core Insight)**
> *"Hospitals currently rely on paper wall charts, which become obsolete the day new generic brands arrive. Barcode scanners only scan after a drug is already in the pharmacist's hand—they cannot stop slips when look-alikes sit side-by-side on shelves. And billing software pop-ups cause severe 'alert fatigue', where rushed staff simply hit dismiss.*  
> *Our breakthrough insight is: **Prevention must happen upstream at the physical storage rack level before picking ever happens.**"*

**[01:00 - 01:40] — DawaRakshak AI & The 6-Signal Engine**
> *(Click over to your screen showing the live demo)*  
> *"When new medicine inventory arrives, DawaRakshak AI evaluates stock through our **6-Signal Detection Engine**:*  
> 1. *Orthographic spelling similarity (Levenshtein distance),*  
> 2. *Phonetic sound-alike algorithms (Double Metaphone & Soundex),*  
> 3. *Strength and unit toxicity disparities,*  
> 4. *Dosage form packaging similarity (vials vs ampoules),*  
> 5. *Physical shelf coordinate proximity on dispensary racks, and*  
> 6. *Automatic Tall Man lettering generation.*  
> *Most importantly, our system is **100% Explainable AI** with a **Human-in-the-Loop** architecture—a licensed pharmacist digitally authorizes the recommended shelf re-spacing, creating an official NABH compliance audit trail."*

**[01:40 - 02:00] — Roadmap & Impact**
> *"As outlined in our Top 600 submission, we are building our 1,000-drug hospital formulary MVP in the next 3 weeks, followed by live dispensary pilot trials in 2 partner hospitals within 3 months. Our mission is to save lives by achieving zero preventable dispensing errors across Indian hospitals. Thank you, and we welcome your questions!"*

---

## 🖥️ Part 3: Live Demo Script (Step-by-Step for `index.html`)

When the judges say *"Show us what you have built"*, follow these exact 4 clicks:

1. **Click 1 — Show the Multi-Modal Input & Audio Voice (Tab 1):**
   * Select the preset `Metformin vs Metronidazole`.
   * Click **"Listen: ICU Verbal Order Pronunciation"** — the browser will speak both names out loud.
   * Tell the judges: *"Hear how identical these sound during a noisy emergency code verbal order."*

2. **Click 2 — Show the Shelf Distance Slider:**
   * Drag the slider from `0.15 m` to `4.2 m`.
   * Point out: *"Watch how the composite risk drops from 88% down to 24% as physical rack separation increases."*

3. **Click 3 — Show the 2D Shelf Visualizer (Tab 2):**
   * Switch to Tab 2.
   * Point to the flashing red bin on **Rack B (Bin 3 & 4)**: *"Here, the AI spotted that these two lethal look-alikes were placed in adjacent bins."*
   * Click **"Pharmacist Sign-Off & Re-Space Shelf"**.
   * Show the pharmacist license input (`TS-PH-2024-88419`) and click **"Authorize Re-Location"**.
   * Watch the screen update: Rack B turns green, Metronidazole moves safely to Rack D, and the hazard is 100% eliminated!

4. **Click 4 — Show the Thermal Shelf Label Preview:**
   * Click **"View Print Label"** to show the thermal sticker with CDSCO/NABH warning, Tall Man lettering (`metroNIDAZOLE`), and barcode.

---

## 🎯 Part 4: Top 7 Judge Questions & Winning Answers

### Q1: "Why haven't you fully coded the backend yet?"
> **Winning Answer:**  
> *"In our roadmap submitted for the Top 600 round, our timeline specifically allocated the next 3 weeks for our core Python/Streamlit MVP processing 1,000 hospital drugs. Right now, our entire algorithmic logic—the 6-signal scoring weights, the 2D Euclidean shelf distance formula, and the interactive UX workflow—is 100% designed, validated, and ready for deployment. We are right on schedule."*

### Q2: "What if a hospital already uses barcode scanners at checkout?"
> **Winning Answer:**  
> *"Barcode scanners are reactive—they only verify after the pharmacist has reached into the bin and pulled the bottle. If two look-alikes are stored 5 centimeters apart, in a peak-hour rush of 500 patients, cognitive slips happen before the scanner. DawaRakshak AI is proactive: by physically isolating them to separate racks, accidental pulls become physically impossible."*

### Q3: "What prevents pharmacists from getting tired of your alerts (Alert Fatigue)?"
> **Winning Answer:**  
> *"That was our #1 clinical insight from pharmacists! Existing software interrupts pharmacists at the billing counter when 15 patients are waiting in line, so they just hit 'Dismiss'. DawaRakshak AI does not run during billing; it runs upstream during batch stock intake and rack replenishment. It only creates a quiet, planned shelf-reorganization map before opening hours."*

### Q4: "How does your 6-Signal Engine work mathematically?"
> **Winning Answer:**  
> *"We compute a weighted composite hazard index:
> $$Composite = (0.25 \times S_{ortho}) + (0.25 \times S_{phonetic}) + (0.15 \times S_{strength}) + (0.15 \times S_{form}) + (0.20 \times S_{proximity})$$
> We use Levenshtein edit distance for orthography, Double Metaphone keys for phonetic pronunciation, dosage unit disparity ratios for strength, and 3D Euclidean grid distance for shelf placement."*

### Q5: "What is Tall Man Lettering and why does it matter?"
> **Winning Answer:**  
> *"Tall Man lettering is recommended by the US FDA, ISMP, and CDSCO. It capitalizes only the unique, non-matching letters in look-alike pairs (for example, `metFORMIN` versus `metroNIDAZOLE`, or `DOPAmine` versus `DOBUTamine`). Clinical studies show it reduces human visual reading errors by up to 64%."*

### Q6: "How will you monetize this as a business?"
> **Winning Answer:**  
> *"We operate as a B2B SaaS platform for hospitals and large pharmacy chains. Hospitals pay a monthly subscription per dispensary bed/location. Our value proposition is dual:
> 1. Eliminating multi-crore medical malpractice liability lawsuits, and
> 2. Direct compliance with mandatory NABH Patient Safety Goal 3 (High-Alert Medication Safety)."*

### Q7: "What is your immediate 30-day next step if selected?"
> **Winning Answer:**  
> *"We will finalize our Python formulary processor against the official CDSCO national LASA formulary dataset of 1,000 Indian drugs, and initiate our Phase-1 observational trial with 2 partner hospital dispensaries."*

---

## 📋 Part 5: Pre-Interview Checklist for Tomorrow Morning

- [ ] Open `C:\Users\Shiva\Downloads\DAWARAKSAHK AI\start_demo.bat` to launch the app in your browser.
- [ ] Test the **"Listen: ICU Verbal Order Pronunciation"** button to make sure your computer volume is audible.
- [ ] Keep your **Solution Architecture Diagram** (`SOLUTION_ARCHITECTURE_DIAGRAM.svg`) ready in a second tab.
- [ ] Dress formally (college uniform or clean formal shirt).
- [ ] Keep a notebook and pen handy.
- [ ] Test your microphone and camera 30 minutes before 11:00 AM.
