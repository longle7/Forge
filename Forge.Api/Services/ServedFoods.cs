using Forge.Api.Controllers;
using Microsoft.Extensions.Caching.Memory;

namespace Forge.Api.Services
{
    /// <summary>
    /// The foods search showed (food search, or AI search), remembered for a day, so POST /foods/used saves the one logged
    /// as it came from USDA, Open Food Facts, or Claude, with the barcode it was looked up by, if it was. The catalog is
    /// shared, so it only ever saves what a search showed, never numbers an app sends.
    /// </summary>
    // ponytail: in this server's memory: fine for one instance; share it (e.g. Redis) if the API scales out.
    public class ServedFoods(IMemoryCache cache)
    {
        public List<FoodResult> Remember(List<FoodResult> foods, string? barcode = null)
        {
            foreach (var food in foods)
            {
                var key = Key(FoodsController.CatalogKey(food.Name, food.Brand, food.Ai));
                if (food.Source == "fatsecret")
                {
                    // FatSecret's terms let apps store only a food's id, so its foods are never remembered, and Used saves
                    // none: not even another source's copy an earlier search remembered under the same name.
                    cache.Remove(key);
                }
                else
                {
                    cache.Set(key, new ServedFood(food, barcode), TimeSpan.FromDays(1));
                }
            }
            return foods;
        }

        /// <summary>The food with this catalog key (see FoodsController.CatalogKey) that a search showed in the last day, if one did.</summary>
        public ServedFood? Find(string catalogKey) => cache.Get<ServedFood>(Key(catalogKey));

        private static string Key(string catalogKey) => "served:" + catalogKey;
    }

    public record ServedFood(FoodResult Food, string? Barcode);
}
