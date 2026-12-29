# AgriPulse — Smart Farm-to-Market Spoilage Reduction System

A modern, responsive React + TypeScript + Tailwind CSS + Firebase web application designed for a college project demonstration. It connects farmers with right-fit buyers before post-harvest produce spoils.

## Implemented Features

1. **Farmer Registration & Login** (`/auth`)
2. **Buyer Registration & Login** with Smart Matching preferences (`/auth`)
3. **Farmer Dashboard** (`/farmer`) with KPIs, lot cards, and order confirmation controls
4. **Harvest Registration** (crop name, quantity kg, asking price, location, harvest date, storage condition)
5. **Produce Image Upload** with client-side `<canvas>` telemetry (dimensions, file size, RGB averages) and Firebase Storage support
6. **Freshness Classification (Demo Heuristic)** into 4 stages: `Fresh`, `Early Spoilage`, `Moderate`, and `Severe`
7. **Shelf-Life & Urgency Prediction** (`Low`, `Medium`, `High`, `Critical`) with transparent calculation breakdown
8. **Smart Buyer Matching Engine** (`src/services/matchingEngine.ts`) scoring buyers across Produce Type (30), Quantity (20), Location (20), Price (15), and Urgency (15)
9. **Buyer Notifications** (header Notification Drawer + Buyer Dashboard alert feed)
10. **Order Acceptance & Confirmation** (`Matched` → `Pending Farmer Confirmation` → `Confirmed` → `In Transit` → `Completed`)
11. **Admin Dashboard** (`/admin`) with 4-stage spoilage distribution, user verification, system-wide oversight, Demo Reset, and JSON report export
12. **5-Language Multilingual UI** (`src/i18n/*`, `src/context/LanguageContext.tsx`): Instant switching across English (`en`), Tamil (`ta`), Telugu (`te`), Malayalam (`ml`), and Hindi (`hi`) persisted in `localStorage` with Google Noto Sans Unicode fonts
13. **Farmer Voice Assistant** (`src/context/VoiceContext.tsx`, `src/components/voice/VoiceControls.tsx`): Browser Web Speech API voice input (with verification & confirmation before saving) and voice output (`Start Speaking`, `Stop Listening`, `Read Aloud`, `Repeat`, `Stop Speaking`) with safe permission-denied and unsupported-browser fallbacks
14. **AgriBot Floating Assistant** (`src/components/agribot/AgriBotWidget.tsx`, `src/components/agribot/AgriBotAvatar.tsx`): Cute animated green-and-white 3D-style farming robot with speech bubbles, voice & text chat, and a step-by-step voice harvest registration wizard

## Important Note on Demo vs. Live Mode

- **Backend / Database:** When Firebase keys are not provided in `.env`, the app runs in clearly labelled **Demo Mode** backed by `localStorage` and pre-seeded demo users/lots/orders so every workflow can be demonstrated offline.
- **AI Freshness Classification:** Currently uses a clearly labelled **Demo Heuristic Evaluator** (`src/services/freshnessService.ts`) based on crop baseline shelf life, storage condition multiplier, and harvest age—plus an optional Demo Stage Override for live presentations. It does **not** run a trained neural network; replace `evaluateHarvestDemo()` with a call to your TensorFlow.js / PyTorch / Cloud Vision API when ready.

## Prerequisites & How to Run

1. **Install Node.js (LTS v20+)** if not already installed:
   - Download from [https://nodejs.org/](https://nodejs.org/) or on Windows PowerShell run:
     ```powershell
     winget install OpenJS.NodeJS.LTS
     ```
   - Restart your terminal and verify:
     ```powershell
     node -v
     npm -v
     ```

2. **Install dependencies:**
   ```powershell
   npm install
   ```

3. **Start the TTS Backend (for Tamil, Telugu, Malayalam & Hindi neural voice playback when OS voices are absent):**
   ```powershell
   npm.cmd run server
   ```
   *(Runs Express `POST /api/tts` on `http://127.0.0.1:3001`, proxied by Vite at `/api/tts`.)*

4. **Run the frontend development server (in a second terminal):**
   ```powershell
   npm.cmd run dev
   ```
   Open the local URL printed by Vite (typically `http://localhost:5173`).

5. **Type-check & build for production:**
   ```powershell
   npm.cmd run typecheck
   npm.cmd run build
   ```

## Connecting Firebase (Optional)

1. Create a Firebase project at [https://console.firebase.google.com/](https://console.firebase.google.com/).
2. Enable **Authentication** (Email/Password), **Cloud Firestore**, and **Firebase Storage**.
3. Copy `.env.example` to `.env` and fill in your Firebase Web App credentials:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   ```
4. Restart `npm run dev`. The top status banner will switch from **Demo Mode Active** to **Firebase Connected**.
