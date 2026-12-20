// Injected by vite.config.ts from package.json.
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  // USDA FoodData Central key for food search (see foodSearch.ts). Defaults to USDA's rate-limited DEMO_KEY.
  readonly VITE_USDA_API_KEY?: string
}
