using System.Text.RegularExpressions;

namespace Forge.Api.Services
{
    /// <summary>
    /// How well a food's name matches a search, so foods from USDA and Open Food Facts can be put in one order. Higher
    /// is better, compared in turn:
    /// - the name holds every word searched for, in any order ("Chicken, breast, raw" holds "chicken breast"), the last
    ///   one maybe still half typed ("chick");
    /// - a generic food (USDA's own) before a branded product, so "banana" is the fruit before banana-flavored things;
    /// - the name is the search exactly, then starts with it (a plural counting as its word);
    /// - the search is the name's whole first part, USDA's way of naming the plain food: "Egg, whole, raw" before
    ///   "Egg substitute, powder", "Bananas, raw" before "Banana peppers, raw";
    /// - an everyday form before a stand-in or processed one, unless that's what was searched for: "Egg, white, raw"
    ///   before "Egg, white, dried", "Chicken, ground, raw" before "Chicken, meatless";
    /// - the searched words come sooner in the name: "Yogurt, Greek, plain" before "SMART SOUP, Greek Minestrone";
    /// - fewer words besides those searched for.
    /// </summary>
    public static partial class FoodRanking
    {
        public static (bool EveryWord, bool Generic, int Match, bool PlainFood, bool Everyday, int Sooner, int FewerExtraWords) Score(string query, FoodResult food)
        {
            var wanted = Words(query);
            var name = Words(food.Name);
            var everyWord = wanted.Count > 0 && wanted.SkipLast(1).All(name.Contains) && name.Any(word => word.StartsWith(wanted[^1]));
            var match = Same(name, wanted) ? 2
                : Same(name.Take(wanted.Count).ToList(), wanted) ? 1
                : 0;
            var plainFood = Same(Words(food.Name.Split(',')[0]), wanted);
            var first = wanted.Count == 0 ? -1 : name.FindIndex(word => word.StartsWith(wanted[0]));
            var everyday = !name.Any(word => Unusual.Contains(word) && !wanted.Contains(word));
            return (everyWord, food.Generic, match, plainFood, everyday, first < 0 ? int.MinValue : -first, -Math.Max(0, name.Count - wanted.Count));
        }

        // ponytail: a fixed list; rank by how often foods are logged (the catalog's Uses) first if it keeps missing.
        private static readonly HashSet<string> Unusual =
            ["dried", "dehydrated", "powder", "powdered", "meatless", "imitation", "substitute", "babyfood", "freeze"];

        // The same words, a plural counting as its word: "bananas" for "banana".
        private static bool Same(List<string> words, List<string> wanted) =>
            words.Count == wanted.Count && words.Zip(wanted).All(w => w.First == w.Second || w.First == w.Second + "s" || w.First == w.Second + "es");

        /// <summary>The words of a name or search, lowercased, with punctuation dropped: "Chicken, breast" is chicken, breast.</summary>
        public static List<string> Words(string text) => Word().Matches(text.ToLowerInvariant()).Select(m => m.Value).ToList();

        // Letters and digits, and an apostrophe inside a word ("jerry's").
        [GeneratedRegex(@"\w+('\w+)?")]
        private static partial Regex Word();
    }
}
