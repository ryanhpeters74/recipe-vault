This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in the root `app/` folder — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code in `src/` (`src/db`, `src/vision`, `src/schemas`, `src/components`, `src/lib`, `src/theme`, `src/capture`, `src/verify`, `src/export`), imported via the `@/` alias.

## Project rules (Hubertech RecipeVault)

- All DB access goes through the `SqlDriver` in `src/db/driver.ts`. Never call expo-sqlite directly, and never use `withExclusiveTransactionAsync` (it runs on a second connection where foreign keys are off).
- Vision payloads must pass `RecipeExtractionSchema` (Zod, strict). Never strip, coerce or default fields. Failures are typed errors, and the raw response is kept in `extraction_runs`.
- Vision adapters (`src/vision/providers/*`) are pure request builders and response interpreters; all I/O, timeouts and Zod validation live in `src/vision/httpProvider.ts`. The proxy wire protocol is documented in `src/vision/providers/proxy.ts`. Every attempt is recorded via `extractAndRecord`.
- API keys and proxy tokens live only in expo-secure-store (`src/vision/credentials.ts`), never in SQLite or exports.
- Gestures use the react-native-gesture-handler 3 hook API (`usePanGesture`, `usePinchGesture`, `GestureDetector`) with `'worklet'` callbacks and `scheduleOnRN` from react-native-worklets. Do not use the legacy `Gesture.*` builders.
- Scans: the original capture is never modified. `processed = crop(rotate(original, rotation), crop)`, where crop is in fractions (0–1) of the rotated image. Stored paths are relative (`src/lib/scanPaths.ts`).
- Keep logic pure and tested (`src/capture/geometry.ts`, `src/capture/session.ts`, `src/verify/draft.ts`); screens only wire it to I/O.
- `better-sqlite3` is a devDependency for Node tests only. Never import it from `src/` or `app/`.
- Run `npm test` and `npm run typecheck` before declaring a task done.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
