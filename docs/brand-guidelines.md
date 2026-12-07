# TimeTable Brand Guidelines

**Mark:** *Dial T* — a 270° countdown ring with a live 1:30 marker dot framing a bold geometric `T`.

---

## 1. Logo Assets

| Asset | Purpose | Path |
|---|---|---|
| Primary symbol (colour) | Light surfaces, docs, web | `assets/brand/masters/dial-t-symbol-color.svg` |
| Symbol (on dark / tile) | Dark surfaces (`#121318`), app icon tiles | `assets/brand/masters/dial-t-symbol-dark.svg` |
| Small-size cut | 16–32 px favicons & UI badges | `assets/brand/masters/dial-t-symbol-small.svg` |
| Horizontal lockup | Headers, README, presentations | `assets/brand/masters/dial-t-horizontal-color.svg` |
| Horizontal lockup (dark) | Dark headers & hero banners | `assets/brand/masters/dial-t-horizontal-dark.svg` |
| Stacked lockup | Square cards, splash screens | `assets/brand/masters/dial-t-stacked-color.svg` |
| Wordmark only | Text-only contexts | `assets/brand/masters/dial-t-wordmark.svg` |
| Web & PWA icons | `favicon.ico`, `favicon.svg`, `192`/`512` PNGs | `assets/brand/exports/symbol/` |
| Presentation board | Mockups & visual overview | `assets/brand/presentation-board.html` |

---

## 2. Colour Palette

| Role | Name | HEX | RGB | Usage |
|---|---|---|---|---|
| Primary | **Material Indigo** | `#4F46E5` | `79, 70, 229` | 270° ring, `T` monogram, monochrome brand mark |
| Accent | **Live Cyan** | `#06B6D4` | `6, 182, 212` | 1:30 live marker dot on light backgrounds |
| Accent (Dark) | **Bright Cyan** | `#22D3EE` | `34, 211, 238` | 1:30 live marker dot on `#121318` dark backgrounds |
| Dark Surface | **Dusk Ink** | `#121318` | `18, 19, 24` | Wordmark on light, dark-mode app icon tile |
| Light Surface | **Dusk Paper** | `#F9F9FF` | `249, 249, 255` | Light-mode canvas & reversed backgrounds |

---

## 3. Clear Space & Minimum Sizes

- **Clear space:** Maintain a minimum margin around the symbol or lockup equal to **1× the ring stroke width** (`28` units on the `256` canvas, or `~11%` of the symbol width).
- **Minimum size:**
  - **16 px** (favicon): Use `dial-t-symbol-small.svg` or `favicon.ico` / `favicon.svg`.
  - **24–32 px** (UI icon): Use `dial-t-symbol-small.svg` or `dial-t-symbol-color.svg`.
  - **120 px** (horizontal lockup minimum width): Switch to standalone symbol below `120 px`.

---

## 4. Approved Backgrounds & Misuse

- **Light backgrounds (`#FFFFFF`, `#F9F9FF`):** Use `dial-t-symbol-color.svg` or `dial-t-horizontal-color.svg`.
- **Dark backgrounds (`#121318`):** Use `dial-t-symbol-dark.svg` or `dial-t-horizontal-dark.svg`.
- **One-colour print / embossing:** Use `-black.svg`, `-white.svg`, or `-mono-4f46e5.svg` in `assets/brand/exports/`.

**Do not:**
- Stretch, skew, or rotate the mark (keep the 1:30 opening at top-right).
- Recolour the live dot and ring in low-contrast combinations (e.g., `#4F46E5` directly on `#121318`).
- Add drop shadows, outer glows, or gradients to the flat master SVGs.
- Replace the outlined wordmark paths with a system font in final assets.
