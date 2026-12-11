namespace Forge.Api.Domain
{
    /// <summary>
    /// A food someone logged from search, in Forge's own catalog: shared by everyone, so the foods people actually eat
    /// are found at once, most-logged first, even when USDA and Open Food Facts are down or rate-limited. Only foods from
    /// those sources go here (see FoodsController.Used); it holds nothing about who logged them.
    /// </summary>
    public class CatalogFood
    {
        // Short enough to index (SQL Server indexes at most 1700 bytes, 2 per character); a longer one isn't saved.
        public const int MaxKeyLength = 400;

        public int Id { get; set; }

        // The food's name and brand, lowercased: one row per food (see FoodsController.CatalogKey).
        public string Key { get; set; } = string.Empty;

        // The food as search returned it: a FoodResult as JSON, so fields FoodResult gains later come along.
        public string Json { get; set; } = string.Empty;

        // FoodResult.Generic, which its JSON leaves out: it orders search results.
        public bool Generic { get; set; }

        // Its barcode without leading zeros, when it was found by one, so a scan finds it here first.
        public string? Barcode { get; set; }

        // How many times it was logged, and when last.
        public int Uses { get; set; }
        public DateTime LastUsedUtc { get; set; }
    }
}
