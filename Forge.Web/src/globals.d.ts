// Injected by vite.config.ts from package.json.
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  // Base URL of the Forge API for builds that aren't served next to it (the website on Azure). Defaults to /api.
  readonly VITE_API_URL?: string
  // USDA FoodData Central key for food search (see foodSearch.ts). Defaults to USDA's rate-limited DEMO_KEY.
  readonly VITE_USDA_API_KEY?: string
}
