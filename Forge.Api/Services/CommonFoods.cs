using System.Text.Json;

namespace Forge.Api.Services
{
    /// <summary>
    /// Everyday foods ("Banana", "Egg", "2% milk"), each a USDA food with a household portion, which search shows first
    /// whenever one matches. Data/CommonFoods.json is generated from a hand-checked list (see tools/common-foods) and
    /// holds everything search needs, so these foods come up even when USDA is slow or down. USDA data is public domain.
    /// </summary>
    public class CommonFoods(IReadOnlyList<CommonFood> foods)
    {
        /// <summary>The foods in Data/CommonFoods.json, which the API carries inside it.</summary>
        public static CommonFoods Load()
        {
            using var json = typeof(CommonFoods).Assembly.GetManifestResourceStream("CommonFoods.json")!;
            var foods = JsonSerializer.Deserialize<List<CommonFood>>(json, JsonSerializerOptions.Web)!;
            return new(foods.Select(f => f with { Food = f.Food with { Generic = true, Verified = true, FdcId = f.FdcId } }).ToList());
        }

        public IReadOnlyList<CommonFood> All => foods;

        /// <summary>
        /// The foods whose name or an alias holds every searched word, the last one maybe half typed (FoodRanking's rule):
        /// "banana bread" isn't "Banana". An exact name or alias first, then one starting with the search, then the rest.
        /// </summary>
        public List<FoodResult> Match(string query) => foods
            .Select(f => (f.Food, Score: f.Aliases.Prepend(f.Food.Name).Select(name => FoodRanking.Score(query, f.Food with { Name = name })).Max()))
            .Where(f => f.Score.EveryWord)
            .OrderByDescending(f => f.Score)
            .Select(f => f.Food)
            .ToList();
    }

    /// <summary>An everyday food: what search shows, the other names it's found by ("bananas"), and its USDA food.</summary>
    public record CommonFood(FoodResult Food, IReadOnlyList<string> Aliases, int FdcId);
}
