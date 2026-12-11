using System.Text.RegularExpressions;

namespace Forge.Api.Services
{
    /// <summary>
    /// How well a food's name matches a search, so foods from USDA and Open Food Facts can be put in one order. Higher
    /// is better, compared in turn: the name is the search exactly, then starts with it, then holds every word of it;
    /// then fewer words besides those; then a generic food (USDA's own) before a branded product.
    /// "chicken breast" puts "Chicken breast" first, then "Chicken, breast, roasted", then "Chicken breast tenders, breaded".
    /// </summary>
    public static partial class FoodRanking
    {
        public static (int Match, int FewerExtraWords, bool Generic) Score(string query, FoodResult food)
        {
            var wanted = Words(query);
            var name = Words(food.Name);
            var match = name.SequenceEqual(wanted) ? 3
                : name.Take(wanted.Count).SequenceEqual(wanted) ? 2
                : wanted.All(name.Contains) ? 1
                : 0;
            return (match, -Math.Max(0, name.Count - wanted.Count), food.Generic);
        }

        /// <summary>The words of a name or search, lowercased, with punctuation dropped: "Chicken, breast" is chicken, breast.</summary>
        public static List<string> Words(string text) => Word().Matches(text.ToLowerInvariant()).Select(m => m.Value).ToList();

        // Letters and digits, and an apostrophe inside a word ("jerry's").
        [GeneratedRegex(@"\w+('\w+)?")]
        private static partial Regex Word();
    }
}
