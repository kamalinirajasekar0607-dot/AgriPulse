# AgriPulse — Smart Farm-to-Market Spoilage Reduction & Produce Matching System

[![GitHub Repository](https://img.shields.io/badge/GitHub-AgriPulse-16a34a?logo=github)](https://github.com/kamalinirajasekar0607-dot/AgriPulse)

**Repository:** https://github.com/kamalinirajasekar0607-dot/AgriPulse

AgriPulse is a multilingual, voice-enabled smart farming web and Android (Capacitor) platform built with **React, TypeScript, Tailwind CSS, Express, ONNX Runtime, and Firebase (Auth + Cloud Firestore)**. It connects farmers with nearby suitable buyers before harvested produce spoils, combining image-based freshness classification, temperature/humidity shelf-life deterioration forecasting, smart buyer matching, and a voice-interactive robot assistant (**AgriBot**).

---

## Live Features vs. Demo / Fallback Modes

AgriPulse is designed so evaluators and users can always tell real persisted/trained behavior apart from offline/demo fallbacks:

| Capability | Live / Connected Implementation | Demo / Offline Fallback |
| --- | --- | --- |
| **Database & Auth** | **Firebase Mode** (`src/firebase.ts` + `.env`): Real Firebase Authentication (Email/Password & Google Sign-In) and Cloud Firestore with real-time `onSnapshot` listeners and `firestore.rules`. | **Demo Mode** (`src/data/demoSeed.ts`): Automatically activates when `.env` Firebase keys are empty, persisting sample data in browser `localStorage`. |
| **Freshness Classification & Shelf-Life** | **Trained ML Backend** (`server/mlEngine.mjs` + `ml/artifacts/*`): Real inference via `MobileNetV2-Freshness-CNN` (ONNX) for uploaded photos and `RandomForest-PostHarvest-Deterioration` for daily forecasts, labelled `MobileNetV2 CNN + Shelf-Life ML` or `Shelf-Life ML Forecast (No Photo)`. | **Demo Heuristic** (`src/services/freshnessService.ts`): Used automatically when the Express ML server (`http://127.0.0.1:3001`) is unreachable (or when Demo Stage Override is chosen), clearly labelled `Demo Estimate (Not Trained ML)`. |
| **Produce Images** | Client-side `<canvas>` resizing & telemetry extraction into compact JPEG Data URLs stored with the lot (Firebase Storage is intentionally disabled). | Same client-side `<canvas>` inspection; sample demo lots render with placeholder sprout icons unless uploaded. |
| **Voice Input & Output** | **Laptop Web:** `window.speechSynthesis` -> `POST /api/tts` (`msedge-tts` neural voices) + Web Speech API.<br>**Android APK:** Native Android `TextToSpeech` (`NativeTtsPlugin`) + Android `SpeechRecognizer` (`NativeSpeechPlugin`). | Clear on-screen warning banners and manual typing fallback when browser speech APIs, microphone permission, or offline language voice packs are unavailable. |

> **Honest Prediction Guarantee:** Uploaded produce photos confirm surface freshness only at Day 0 (**Image-Confirmed Result**). Future day-by-day scores and remaining hours are deterioration forecasts (**ML Forecast — Not Visually Observed**), not claims of visually inspecting future spoilage.

---

## Core Modules

### 1. Authentication & Role-Based Access (`/auth`)
Implemented in `src/pages/AuthPage.tsx`, `src/context/AppContext.tsx`, and `src/services/dataService.ts`:
- Email/Password registration & sign-in with show/hide password toggle, plus Google Sign-In (`signInWithPopup`).
- Public registration requires selecting **`Farmer`** or **`Buyer`** (saved in `/users/{uid}` in Firestore); **`Admin`** is never exposed as a public signup option.
- Verified authorized Admin access is checked on the client (`src/config/admin.ts`), enforced in `firestore.rules`, and verified against Firebase ID tokens on the Express backend (`GET /api/admin/verify`).

### 2. Farmer Portal (`/farmer`)
Implemented in `src/pages/FarmerDashboardPage.tsx`, `src/components/harvest/HarvestRegistrationModal.tsx`, and `src/components/harvest/FreshnessTimelineModal.tsx`:
- **Accessible Dashboard:** Large touch-friendly controls, KPI summary cards, real-time harvest lots, buyer order notifications (`farmerNotifications` with order-derived fallback), and **Listen to Dashboard** voice summary.
- **Harvest Registration Modal:** Captures crop/product name, quantity (kg), expected price (₹/kg), harvest date, location, storage method (`cold_storage`, `evaporative_cooling`, `ventilated_shade`, `ambient`) with temperature (°C) and relative humidity (%) inputs, optional produce photo upload, and a mandatory review-and-confirm step before saving.
- **Voice-Assisted Form Filling:** Dedicated **Voice Input for Farmers** bar allowing farmers to speak values into individual fields (supporting multilingual crop names, regional numerals, and spoken dates via `src/utils/speechParsers.ts`) and verify recognized text before applying.
- **Daily ML Tracking:** Syncs registered lots with the backend daily prediction scheduler and displays day-by-day deterioration timelines.

### 3. Buyer Marketplace & Smart Match Alerts (`/buyer`)
Implemented in `src/pages/BuyerDashboardPage.tsx`, `src/components/orders/OrderAcceptanceModal.tsx`, and `src/components/ui/NotificationDrawer.tsx` with two independent, integrated workflows:
1. **Smart Match Alerts:** Automatically receives targeted notifications (`notifications` collection + header Notification Drawer) when compatible farmer harvests are registered, showing match score, crop, price, freshness, ML shelf life, and **Accept & Order** (with expired, sold-out, and closed-lot guards).
2. **Independent Crop Search & Marketplace:** Allows buyers to browse all live Firestore `harvestLots` directly—without needing an alert—with search by crop/farmer, filters for location, max price, min quantity, and freshness stage, plus sorting (`Newest First`, `Best Preference Fit`, `Urgent / Expiring Soon`, `Lowest Price`, `Highest Stock`).

### 4. Admin Oversight Dashboard (`/admin`)
Implemented in `src/pages/AdminDashboardPage.tsx` (protected by `ProtectedAdminRoute` in `src/App.tsx`):
- Accessible only to the authorized Firebase Admin account (`VITE_ADMIN_EMAIL` / `VITE_ADMIN_UID`).
- Displays total accounts, produce volume, ordered/diverted volume, urgent active lots, 4-stage freshness distribution, full harvest inventory, user verification toggles, system-wide order activity, JSON report export, and Demo Data reset (Demo Mode only).

---

## Smart Buyer Matching & Order Workflow

### 5-Factor Smart Buyer Matching (`src/services/matchingEngine.ts`)
Every harvest lot is scored (`0–100`) against buyer profiles (`buyerPreferences`) using transparent weighted criteria:
1. **Produce Type (`30 pts`):** Exact/partial match against `preferredCrops` (`30` pts, or `8` pts for general buyers).
2. **Quantity Fit (`20 pts`):** Within `minQuantityKg`–`maxQuantityKg` (`20` pts), above cap for split pickup (`12` pts), or below min (`10` pts).
3. **Location Proximity (`20 pts`):** Exact location match (`20` pts), shared city/district/state token (`15` pts), or regional hub fallback (`7` pts).
4. **Price Compatibility (`15 pts`):** Asking price within buyer's `maxPricePerKg` (`15` pts), within 20% above cap (`9` pts), or gap (`4` pts).
5. **Urgency & Freshness Alignment (`15 pts`):** Routes `Moderate`/`Severe` lots to buyers accepting processing/bio-compost lots with fast pickup SLA, and keeps `Fresh` produce prioritized for retail/cold-chain buyers.

When a farmer registers a harvest, compatible buyers scoring **`>= 55%`** automatically receive a `BuyerNotification`, and the farmer can also inspect full score breakdowns and send manual alerts from `LotMatchesModal`.

### Atomic Order & Stock Lifecycle (`src/services/dataService.ts`, `src/components/orders/OrdersTable.tsx`)
1. Buyer selects a quantity (`1` to `lot.quantityKg`) and pickup window in `OrderAcceptanceModal`.
2. `placeOrderWithStockCheck()` executes an atomic Firestore `runTransaction`:
   - Re-verifies the lot is open (`available` or `matched`), non-expired (`estimatedShelfLifeHours > 0`), and has enough stock.
   - Creates the order with status `pending_farmer_confirmation` and decrements `harvestLots.quantityKg` (marking the lot `ordered` when stock reaches `0`).
   - Sends a `FarmerNotification` in `farmerNotifications`.
3. Farmer manages incoming orders in real time (`onSnapshot`) using `OrdersTable` and `firestore.rules`-enforced transitions:
   - `pending_farmer_confirmation` → `confirmed` or `declined`
   - `confirmed` → `in_transit` or `declined`
   - `in_transit` → `completed`
   - `declined` and `completed` are terminal states; declining an order atomically restores stock via `restoreLotStockOnOrderDecline()`.

---

## ML Freshness Classification & Shelf-Life Prediction

Both ML models are genuinely trained and wired end-to-end when running the Express backend (`npm.cmd run dev:full` or `npm.cmd run server`):

1. **Image Freshness Classifier (`MobileNetV2-Freshness-CNN` v1.0.0)**
   - **Training Pipeline:** `ml/prepare_datasets.py`, `ml/train_image_model.py`, `ml/export_and_eval.py`.
   - **Backbone & Dataset:** `torchvision.models.mobilenet_v2` (`IMAGENET1K_V1`) trained across `Fresh`, `Early_Spoilage`, and `Spoiled` classes using 2,100 balanced images (`1,512` train, `294` validation, `294` test) curated from `zijianchen98/Fruit-freshness-detection-dataset` and `dhruv110110/fruit-and-vegetable-waste-detection-using-ml` (`ml/datasets/dataset_manifest.json`).
   - **Runtime Inference:** Exported to `ml/artifacts/freshness_mobilenetv2.onnx` and executed locally in Node.js via `onnxruntime-node` + `sharp` on `POST /api/ml/classify-image`.
   - **Recorded Test Metrics (`ml/artifacts/image_model_metrics.json`):** Test Accuracy **`0.9422` (94.22%)**, Test Macro F1 **`0.9422`**.

2. **Shelf-Life Deterioration Regressor (`RandomForest-PostHarvest-Deterioration` v1.0.0)**
   - **Training Pipeline:** `ml/train_shelflife_model.py`, exported to `ml/artifacts/shelflife_model.json`.
   - **Features & Crops:** 8 input features (`base_20c_hrs`, `opt_temp_c`, `opt_rh_pct`, `q10`, `initial_condition_score`, `storage_temp_c`, `storage_humidity_pct`, `elapsed_days`) across 14 crops (`tomato`, `strawberry`, `spinach`, `mango`, `banana`, `okra`, `bell pepper`, `cauliflower`, `grapes`, `apple`, `potato`, `onion`, `orange`, `cucumber`), trained on `12,000` samples (`9,600` train / `2,400` test).
   - **Recorded Test Metrics (`ml/artifacts/shelflife_model_metrics.json`):**
     - `freshnessScore`: `R² = 0.9574`, `MAE = 2.578`, `RMSE = 4.899`
     - `remainingShelfLifeHours`: `R² = 0.9508`, `MAE = 10.47`, `RMSE = 27.39`
   - **Daily Scheduler (`server/dailyScheduler.mjs`):** Runs `node-cron` daily at `00:05` (`5 0 * * *`), runs startup catch-up for tracked lots missing today's prediction, supports manual sync (`POST /api/ml/run-daily-update`), and persists updated timelines back to Cloud Firestore.

---

## AgriBot & 5-Language Voice System

- **5 Supported Languages (`src/i18n/*`, `src/context/LanguageContext.tsx`):**
  - **English** (`en` / `en-US`, `en-IN` on Android)
  - **Tamil / தமிழ்** (`ta` / `ta-IN`)
  - **Telugu / తెలుగు** (`te` / `te-IN`)
  - **Malayalam / മലയാളം** (`ml` / `ml-IN`)
  - **Hindi / हिन्दी** (`hi` / `hi-IN`)
  - Top-nav `LanguageSelector` switches the entire app immediately, persists selection in `localStorage` (`agripulse_language_v1`), and loads Google Noto Sans Unicode fonts.
- **AgriBot (`src/components/agribot/AgriBotWidget.tsx`, `AgriBotAvatar.tsx`):**
  - Floating green-and-white animated robot assistant at the bottom-right with minimize/close controls, speaking mouth/eye animations, quick-action pills, multilingual Q&A (how to use site, urgency checks, buyer matches, alerts), and a **step-by-step voice harvest registration wizard** that pre-fills `HarvestRegistrationModal`.
- **Voice Output & Input (`src/context/VoiceContext.tsx`):**
  - Controls: `Start Speaking`, `Stop Listening`, `Read Aloud`, `Repeat`, `Stop Speaking` / `Mute`.
  - **Web Browser TTS:** Tier 1 uses native browser `speechSynthesis` strictly matching the selected language (never falling back to English); Tier 2 calls `POST /api/tts` using `msedge-tts` (`en-US-AriaNeural`, `ta-IN-PallaviNeural`, `te-IN-ShrutiNeural`, `ml-IN-SobhanaNeural`, `hi-IN-SwaraNeural`).
  - **Android APK Native TTS & Mic:** Uses `NativeTtsPlugin.java` (`android.speech.tts.TextToSpeech` / Google Speech Services offline engine) and `NativeSpeechPlugin.java` (runtime `RECORD_AUDIO` permission + Android `SpeechRecognizer`), plus a scoped `BridgeWebChromeClient.onPermissionRequest` override in `MainActivity.java`. *(On-device Android microphone verification should be completed on an Android device after rebuilding the APK.)*

---

## Firebase Setup Instructions

1. Create or open a project in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication** → Sign-in methods: **Email/Password** and **Google**.
3. Create a **Cloud Firestore** database (Firebase Storage is **not** used and does not need to be enabled).
4. Deploy the security rules from the root [`firestore.rules`](firestore.rules) file in **Firestore Database → Rules**.
   - Note: Line 14 of `firestore.rules` pins `isAuthorizedAdmin()` to the configured admin email (`kamalinirajasekar0607@gmail.com`); update that if deploying under a different administrator account.
5. Copy `.env.example` to `.env` in the project root and set your Firebase Web App credentials and Admin account:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...

   VITE_ADMIN_EMAIL=your-admin@example.com
   ADMIN_EMAIL=your-admin@example.com
   # Optional: VITE_ADMIN_UID=... and ADMIN_UID=...
   ```
6. Restart the dev server. The top status banner changes from **Demo Mode Active** to **Firebase Connected**.

---

## Windows Installation & Run Commands

### Prerequisites
- **Node.js (LTS v20+)** — verify with `node -v` and `npm.cmd -v` (on Windows PowerShell, `npm.cmd` avoids execution-policy blocks on `npm.ps1`).
  ```powershell
  winget install OpenJS.NodeJS.LTS
  ```

### Install & Run (Recommended Full Stack: Frontend + Express ML/TTS Server)
1. **Install dependencies:**
   ```powershell
   npm.cmd install
   ```
2. **Start both Express ML/TTS backend (`127.0.0.1:3001`) and Vite frontend (`localhost:5173`):**
   ```powershell
   npm.cmd run dev:full
   ```
   Open the local URL printed by Vite (typically `http://localhost:5173`).

### Individual Scripts
- **Frontend only** *(uses Demo Heuristic freshness if backend is not started)*:
  ```powershell
  npm.cmd run dev
  ```
- **Express ML, Admin Verify & TTS backend only:**
  ```powershell
  npm.cmd run server
  ```
- **TypeScript typecheck:**
  ```powershell
  npm.cmd run typecheck
  ```
- **Production build (`dist/`):**
  ```powershell
  npm.cmd run build
  ```

*(Optional ML model retraining: Python scripts in `ml/` — `prepare_datasets.py`, `train_image_model.py`, `export_and_eval.py`, `train_shelflife_model.py` — can regenerate artifacts under `ml/artifacts/` if PyTorch/torchvision/scikit-learn are installed, though pre-trained ONNX and JSON artifacts are already included.)*

---

## Android APK Build Instructions (Capacitor 9)

The Android Capacitor project lives in `android/` (`appId`: `com.agripulse.app`, `minSdkVersion`: `26`, `compileSdkVersion` / `targetSdkVersion`: `37`, Java 21).

### Prerequisites
- **Android Studio** (or Android SDK + JDK 21) installed and configured.

### Build & Sync Steps
1. **Build the production web bundle (`dist/`):**
   ```powershell
   npm.cmd run build
   ```
2. **Sync web assets into the Android Capacitor project:**
   ```powershell
   npx.cmd cap sync android
   ```
3. **Build the Debug APK via Gradle:**
   ```powershell
   .\android\gradlew.bat -p android assembleDebug
   ```
   Or open the project in Android Studio and click **Build → Build APK(s)**:
   ```powershell
   npx.cmd cap open android
   ```
4. **Output APK path:**
   `android\app\build\outputs\apk\debug\app-debug.apk`

> **Windows Note:** If Gradle fails with `AccessDeniedException` on `android\app\build\intermediates\assets\debug\mergeDebugAssets`, pause OneDrive syncing on the folder, stop Gradle daemons (`.\android\gradlew.bat -p android --stop`), clear `android\app\build`, and re-run `assembleDebug`. Note also that the standalone APK runs without the local `http://127.0.0.1:3001` Express ML backend unless a hosted backend is provided, so harvest registration in the APK uses the labelled Demo Heuristic fallback while using native Android TTS & Speech Recognition.
