# Hubertech RecipeVault

A cross-platform (Android and iOS) mobile application for digitizing handwritten and cursive family recipes into a searchable, offline-first digital cookbook.

- **Brand:** Hubertech
- **Package / Bundle ID:** `com.hubertech.recipevault`

## Features

- **Multi-Page Capture & Editing:** Capture front/back recipe cards or multi-page sheets via camera or photo library, with a custom `CropOverlay` for freeform cropping and 90-degree rotation. Original scans are stored locally alongside each digitized recipe.
- **Cursive-Capable Vision Extraction:** Sends raw images directly to a multimodal vision-language model (bypassing traditional OCR) to extract structured ingredients, steps, prep/cook times, servings, source attribution, and margin notes. All payloads are strictly validated with Zod.
- **Side-by-Side Verification UI:** Pinch-to-zoom view of the original handwritten scan paired with editable fields. Low- and medium-confidence extractions and `uncertain_spans` are highlighted for direct visual verification.
- **Offline-First Search & Organization:** Local SQLite database with FTS5 full-text search (supporting stemming, accent-insensitive matching, and injection-safe queries) across titles, ingredients, steps, tags, and notes.
- **Cook Mode & Scaling:** Built-in serving-size multiplier (`0.5x`, `1x`, `2x`, `3x`) and Cook Mode with wake-lock (`expo-keep-awake`) and high-contrast typography.
- **Export:** Export individual recipes or the full cookbook as JSON, Markdown, or printable PDF via the native share sheet.

## Tech Stack

- **Framework:** Expo SDK 58.1.3 (React Native 0.88.2, React 19.3, TypeScript 6 strict)
- **Navigation:** Expo Router
- **Database:** `expo-sqlite` (single queued connection with FTS5 triggers) + `better-sqlite3` (dev dependency for Node/Jest DB and FTS5 tests)
- **Validation:** Zod 4.6
- **Media & UI:** `expo-camera`, `expo-image-picker`, `expo-image-manipulator`, `react-native-gesture-handler`, `react-native-reanimated`
- **Storage & Export:** `expo-file-system`, `expo-secure-store`, `expo-print`, `expo-sharing`, `expo-keep-awake`, `expo-crypto`
- **Builds:** EAS Build (`development`, `preview`, and `production` profiles)

## Prerequisites

- Node.js (LTS)
- Git
- An Expo account (`expo.dev`) for EAS cloud builds
- An Anthropic API key (or compatible vision endpoint / backend proxy URL)

## Local Setup & Verification

```powershell
# Install dependencies
npm install

# Run unit tests (Zod schemas, SQLite CRUD, FTS5 search)
npm test

# Type-check and lint
npx tsc --noEmit
npm run lint