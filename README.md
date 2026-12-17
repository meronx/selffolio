# SelfFolio 📈

> **Your investment portfolio, right in your browser. Fully local. Zero cloud. Zero tracking.**

[![Cloudflare Pages](https://img.shields.io/badge/Hosted%20on-Cloudflare%20Pages-orange?style=flat-square&logo=cloudflare)](https://pages.cloudflare.com/)
[![SolidJS](https://img.shields.io/badge/Built%20with-SolidJS-blue?style=flat-square&logo=solid)](https://www.solidjs.com/)
[![TypeScript](https://img.shields.io/badge/Typed%20with-TypeScript-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)

**SelfFolio** is a high-performance, client-side web application designed to read, edit, encrypt, and save `.portfolio` files. 

---

## ℹ️ Important Note: Companion, Not a Replacement

**SelfFolio is an independent community project and does not replace the desktop application [Portfolio Performance](https://www.portfolio-performance.info/).** 

While Portfolio Performance (created by [portfolio-performance/portfolio](https://github.com/portfolio-performance/portfolio)) is the ultimate, feature-rich desktop powerhouse for tracking investments, managing complex classifications, and downloading automated historical data, **SelfFolio** focuses purely on providing **easier, lightweight browser access** to your `.portfolio` files on the go—without requiring Java or software installations.

---

## 🔒 Privacy & "Own Your Data" Benefits

In an era of mandatory cloud accounts, telemetry tracking, and subscription lock-ins, **SelfFolio** stands firmly for digital sovereignty and user ownership:

* **100% Local-First Architecture:** Your portfolio data never leaves your device. There is no backend server, no cloud database, no user tracking, and no telemetry.
* **True Data Ownership:** You hold the `.portfolio` file on your local disk. SelfFolio simply acts as a powerful, elegant viewer and editor that reads and writes your file directly.
* **Sandboxed Web Workers:** All heavy operations—such as ZIP extraction, Protocol Buffers decoding, and AES-256 decryption—run safely inside isolated background Web Workers in your browser.
* **Memory-Only Passwords:** If your portfolio file is password-protected, your password stays strictly in transient browser memory and is never persisted or transmitted.
* **Strict Content Security Policy (CSP):** SelfFolio runs with a strict zero-trust CSP (`connect-src 'self'`), ensuring the app cannot make outbound connections to third-party data collection endpoints.

---

## ✨ Key Features

| Section | What You Can Do |
| :--- | :--- |
| **Overview** | Interactive performance chart with range selectors (3M, 6M, YTD, 1Y, Max), asset class grouping, depot filters, and cash balances. |
| **Transactions** | Search, filter, sort, create, edit, and delete across all 15 transaction types (Purchases, Sales, Dividends, Transfers, Fees, Taxes, etc.). |
| **Income** | Track dividends and interest grouped by year and month, including trailing 12-month (TTM) summaries and bar charts. |
| **Taxes** | Monitor paid taxes, tax refunds, and withheld withholding taxes. |
| **Securities** | Modern broker-style detail view featuring price history charts with event markers, position summary, and manual price editing. |
| **Accounts & Depots** | Detailed views for accounts and depots tracking historical value/balances, holdings, and related transaction lists. |
| **Savings Plans** | Manage recurring investment plans and generate due transactions with a single click. |
| **Settings** | Configure reporting currency, custom foreign exchange rates, and AES-128/256 password encryption. |

### Additional Highlights:
* **Multi-Currency Support:** Foreign currency transactions are converted using European Central Bank (ECB) reference rates. Missing rates trigger warnings rather than silent 1:1 guesses.
* **Four Languages:** Fully localized in English, German, French, and Spanish.
* **Light & Dark Mode:** Automatically matches system preferences with instant manual toggling.
* **Exact Integer Arithmetic:** All amounts, shares, and quotes use BigInt representations to eliminate floating-point rounding errors.

---

## 🚀 Quick Start

1. Open **SelfFolio** in any modern web browser.
2. Click **"Load Demo Portfolio"** to explore a pre-populated dataset with 10 years of historical stock/ETF prices, or drag & drop your own `.portfolio` file.
3. If password-protected, enter your password when prompted.
4. Edit your records and click **Save** (supported via the File System Access API with automatic `.backup.portfolio` snapshots, or via instant browser download).

---

## 📐 Calculations & Financial Metrics

SelfFolio adheres closely to Portfolio Performance methodologies:

* **Absolute Performance:** Ending value minus starting value minus net cash flows in the period.
* **Time-Weighted Rate of Return (TTWROR):** Period return independent of cash flow timing (Modified Dietz method).
* **Internal Rate of Return (IRR):** Annualized capital-weighted return including unrealized capital gains.
* **Dividend Yield:** Annual yield based on capital invested (cost basis).
* **Cost Basis:** Calculated via the moving average method per security.

---

## ⌨️ Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| :--- | :--- | :--- |
| **Open File** | `Ctrl + O` | `⌘ + O` |
| **Save** | `Ctrl + S` | `⌘ + S` |
| **Save As** | `Ctrl + Shift + S` | `⇧ + ⌘ + S` |
| **Close File** | `Alt + W` | `⌥ + W` |

---

## ☁️ Self-Hosting on Cloudflare Pages

SelfFolio is a pure static web app and runs on any static hosting provider. For **Cloudflare Pages**:

1. Connect your GitHub repository to Cloudflare Pages.
2. Configure build settings:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Output directory:** `dist`
3. Deploy! Security headers from `public/_headers` are automatically applied.
