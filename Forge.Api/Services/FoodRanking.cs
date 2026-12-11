using System.Text.RegularExpressions;

namespace Forge.Api.Services
{
    /// <summary>
    /// How well a food's name matches a search, so foods from USDA and Open Food Facts can be put in one order. Higher
    /// is better, compared in turn:
    /// - the name holds every word searched for, in any order ("Chicken, breast, raw" holds "chicken breast"), the last
    ///   one maybe still half typed ("chick");
    /// - a generic food (USDA's own) before a branded product, so "banana" is the fruit before banana-flavored things;
    /// - the name is the search exactly, then starts with it;
    /// - fewer words besides those searched for.
    /// </summary>
    public static partial class FoodRanking
    {
        public static (bool EveryWord, bool Generic, int Match, int FewerExtraWords) Score(string query, FoodResult food)
        {
            var wanted = Words(query);
            var name = Words(food.Name);
            var everyWord = wanted.Count > 0 && wanted.SkipLast(1).All(name.Contains) && name.Any(word => word.StartsWith(wanted[^1]));
            var match = name.SequenceEqual(wanted) ? 2
                : name.Take(wanted.Count).SequenceEqual(wanted) ? 1
                : 0;
            return (everyWord, food.Generic, match, -Math.Max(0, name.Count - wanted.Count));
        }

        /// <summary>The words of a name or search, lowercased, with punctuation dropped: "Chicken, breast" is chicken, breast.</summary>
        public static List<string> Words(string text) => Word().Matches(text.ToLowerInvariant()).Select(m => m.Value).ToList();

        // Letters and digits, and an apostrophe inside a word ("jerry's").
        [GeneratedRegex(@"\w+('\w+)?")]
        private static partial Regex Word();
    }
}
