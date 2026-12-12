import type { VaultManifest } from '../types/vault.js';

export const FALLBACK_NOTES: Record<string, string> = {
  'README.md': `# Ruan Annotations

A structured, offline-first study vault covering core Electrical and Electronics Engineering subjects with detailed derivations, LaTeX equations, Mermaid concept maps, and quick-review cheatsheets.

## Included Subjects
- [[Analog Electronics/INDEX|Analog Electronics]]
- [[Control Systems/INDEX|Control Systems]]
- [[Signals and System/INDEX|Signals and System]]

## Navigation
Use the sidebar to browse subjects, open **INDEX.md** for syllabus navigation, or switch to **CHEATSHEET.md** for formula revision.`,

  'TRACKER.md': `# Study Progress Tracker

| Subject | Syllabus | Chapters | Cheat Sheet | Status |
| :--- | :--- | :--- | :--- | :--- |
| Analog Electronics | [[Analog Electronics/INDEX|Index]] | 24 chapters | [[Analog Electronics/CHEATSHEET|Cheatsheet]] | Complete |
| Control Systems | [[Control Systems/INDEX|Index]] | 12 chapters | [[Control Systems/CHEATSHEET|Cheatsheet]] | Complete |
| Signals and System | [[Signals and System/INDEX|Index]] | 10 chapters | [[Signals and System/CHEATSHEET|Cheatsheet]] | Complete |
`,

  'Analog Electronics/INDEX.md': `---
subject: "Analog Electronics"
status: complete
---

# Analog Electronics — Syllabus Index

- [[01-Diode-Fundamentals-for-Circuit-Analysis|1. Diode Fundamentals for Circuit Analysis]]
  - [[01-Diode-Fundamentals-for-Circuit-Analysis#1.1 PN Junction Diode I-V Characteristic (Forward, Reverse, Breakdown)|1.1 PN Junction I-V Characteristic]]
  - [[01-Diode-Fundamentals-for-Circuit-Analysis#1.2 Diode Equation and Ideality Factor Use|1.2 Shockley Diode Equation]]
- [[02-Special-Purpose-Diodes|2. Special Purpose Diodes]]
- [[CHEATSHEET|Quick Review Cheatsheet]]
`,

  'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md': `---
subject: "Analog Electronics"
topic: 1
status: complete
tags:
  - ec
  - analog-electronics
---

[[INDEX|← Syllabus]] | ← Start | [[02-Special-Purpose-Diodes|Next →]] | [[CHEATSHEET|Cheat Sheet]]

# 1. Diode Fundamentals for Circuit Analysis

> **How to read this file:** Math is written in LaTeX (\`$...$\` inline, \`$$...$$\` display). Wherever a figure is needed, you will see an image link \`![Figure X.Y](./assets/Figure-X.Y.png)\` followed by an italic caption.

\`\`\`mermaid
mindmap
  root((Diode Fundamentals))
    Terminal Characteristics
      PN Junction I-V Curve
      Shockley Diode Equation
      Thermal Voltage
    Circuit Models
      Ideal Diode Model
      Constant-Voltage-Drop Model
      Small-Signal AC Model
\`\`\`

## 1.1 PN Junction Diode I-V Characteristic (Forward, Reverse, Breakdown)

A **PN junction diode** is a two-terminal, unilateral semiconductor device formed by joining $p$-type and $n$-type semiconductor regions.

![Figure 1.1](./assets/Figure-1.1.png)

> *Figure 1.1: Diode circuit symbol alongside the terminal $I\\text{-}V$ characteristic curve.*

## 1.2 Diode Equation and Ideality Factor Use

From first principles of carrier diffusion across a PN junction under low-level injection, the terminal current $I_D$ is governed by the **Shockley diode equation**:

$$I_D = I_S \\left( e^{\\frac{V_D}{\\eta V_T}} - 1 \\right)$$

where $V_T = \\frac{kT}{q} \\approx 25.85\\text{ mV}$ at $T = 300\\text{ K}$.
`,

  'Analog Electronics/02-Special-Purpose-Diodes.md': `---
subject: "Analog Electronics"
topic: 2
status: complete
tags:
  - ec
  - analog-electronics
---

[[INDEX|← Syllabus]] | [[01-Diode-Fundamentals-for-Circuit-Analysis|← Previous]] | [[CHEATSHEET|Cheat Sheet]]

# 2. Special Purpose Diodes

## 2.1 Zener Diode and Voltage Regulation

A **Zener diode** is designed to operate reliably in the reverse breakdown region with a sharply defined breakdown voltage $V_Z$.

$$V_{\\text{out}} = V_Z + I_Z r_Z$$
`,

  'Analog Electronics/CHEATSHEET.md': `---
subject: "Analog Electronics"
status: complete
---

# Analog Electronics — Formula Cheat Sheet

| Concept | Formula | Notes |
| :--- | :--- | :--- |
| Shockley Diode Equation | $I_D = I_S (e^{V_D / \\eta V_T} - 1)$ | $V_T \\approx 26\\text{ mV}$ at $300\\text{ K}$ |
| Small-Signal Resistance | $r_d = \\frac{\\eta V_T}{I_{DQ}}$ | Evaluated at Q-point |
| Zener Regulation | $P_Z = V_Z I_Z$ | Must stay below $P_{Z,\\max}$ |
`,
};

export const FALLBACK_MANIFEST: VaultManifest = {
  vault_name: 'Ruan-Annotations',
  subject_count: 1,
  total_chapters: 2,
  total_assets: 0,
  source: 'bundled',
  root_docs: [
    {
      path: 'README.md',
      name: 'README.md',
      size_bytes: FALLBACK_NOTES['README.md'].length,
      sha256: 'fallback-readme',
    },
    {
      path: 'TRACKER.md',
      name: 'TRACKER.md',
      size_bytes: FALLBACK_NOTES['TRACKER.md'].length,
      sha256: 'fallback-tracker',
    },
  ],
  subjects: [
    {
      name: 'Analog Electronics',
      index: {
        path: 'Analog Electronics/INDEX.md',
        name: 'INDEX.md',
        size_bytes: FALLBACK_NOTES['Analog Electronics/INDEX.md'].length,
        sha256: 'fallback-ae-index',
      },
      cheatsheet: {
        path: 'Analog Electronics/CHEATSHEET.md',
        name: 'CHEATSHEET.md',
        size_bytes: FALLBACK_NOTES['Analog Electronics/CHEATSHEET.md'].length,
        sha256: 'fallback-ae-cheatsheet',
      },
      chapters: [
        {
          path: 'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md',
          name: '01-Diode-Fundamentals-for-Circuit-Analysis.md',
          size_bytes:
            FALLBACK_NOTES['Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md'].length,
          sha256: 'fallback-ae-01',
        },
        {
          path: 'Analog Electronics/02-Special-Purpose-Diodes.md',
          name: '02-Special-Purpose-Diodes.md',
          size_bytes: FALLBACK_NOTES['Analog Electronics/02-Special-Purpose-Diodes.md'].length,
          sha256: 'fallback-ae-02',
        },
      ],
      other_notes: [],
      assets: [],
    },
  ],
};
