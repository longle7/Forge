// Injected by vite.config.ts from package.json.
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  // Base URL of the old Forge server, for the one-time move of your data onto the phone (moveToPhone.ts).
  readonly VITE_API_URL?: string
  // USDA FoodData Central key for food search (see foodSearch.ts). Defaults to USDA's rate-limited DEMO_KEY.
  readonly VITE_USDA_API_KEY?: string
}
