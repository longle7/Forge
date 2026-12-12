using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace Forge.Api.Services
{
    /// <summary>
    /// Food search over USDA FoodData Central (https://fdc.nal.usda.gov): generic foods ("chicken breast", per 100 g),
    /// dishes as eaten from its survey foods (FNDDS: "burrito with chicken", "pizza"), and branded products (per their
    /// label serving). Results are normalized to one serving (a generic food's first household portion, like
    /// "1 piece (29 g)", else 100 g) and cached for a day.
    /// Usda:ApiKey is a free key from https://fdc.nal.usda.gov/api-key-signup; without one, USDA's shared DEMO_KEY is
    /// used, which is rate-limited (fine for development).
    /// </summary>
    public partial class UsdaClient
    {
        // The most generic foods one request asks household portions for.
        private const int MaxPortions = 25;

        // How long a search waits for those portions (see PortionsAsync). Settable so tests needn't wait.
        public static TimeSpan PortionsWait { get; set; } = TimeSpan.FromSeconds(1.5);

        private readonly HttpClient _http;
        private readonly IMemoryCache _cache;
        private readonly string _apiKey;

        public UsdaClient(HttpClient http, IMemoryCache cache, IConfiguration config)
        {
            _http = http;
            _cache = cache;
            _apiKey = config["Usda:ApiKey"] is { Length: > 0 } key ? key : "DEMO_KEY";
        }

        /// <summary>
        /// Foods matching what someone typed, or for a barcode (8 to 14 digits), the packaged food with that barcode.
        /// Throws HttpRequestException when USDA can't answer.
        /// </summary>
        public Task<IReadOnlyList<FoodResult>> SearchAsync(string query, CancellationToken cancellationToken)
        {
            var q = query.Trim();
            if (!IsBarcode(q))
            {
                // Every word must match, or "boneless wings" ranks winged bean leaves first; a search that then finds
                // nothing (a typo, an odd plural) asks again for any word.
                return FetchAsync(q.ToLowerInvariant(), q, ["Foundation", "SR Legacy", "Survey (FNDDS)", "Branded"], _ => true, cancellationToken, allWords: true);
            }

            // USDA only matches a barcode written exactly as it stored it, which is 12, 13, or 14 digits with leading
            // zeros, so one search asks for every way of writing it, and only exact matches are kept.
            var codes = BarcodeForms(q);
            return FetchAsync("barcode:" + q, string.Join(" OR ", codes), ["Branded"],
                food => food.GtinUpc is { } gtin && codes.Contains(gtin.TrimStart('0').PadLeft(12, '0')), cancellationToken);
        }

        internal static bool IsBarcode(string q) => q.Length is >= 8 and <= 14 && q.All(char.IsAsciiDigit);

        // The forms of a barcode USDA might have stored. A UPC-E (8 digits, from a small package like a soda can) is
        // stored as the UPC-A it stands for, so that's added too.
        private static HashSet<string> BarcodeForms(string code)
        {
            var bare = new List<string> { code.TrimStart('0') };
            if (code.Length == 8 && code[0] is '0' or '1')
            {
                bare.Add(ExpandUpcE(code).TrimStart('0'));
            }
            return bare.SelectMany(b => new[] { b.PadLeft(12, '0'), b.PadLeft(13, '0'), b.PadLeft(14, '0') }).ToHashSet();
        }

        // UPC-E to UPC-A: the last of its six middle digits says where the zeros it squeezed out go.
        private static string ExpandUpcE(string e)
        {
            var (system, d, check) = (e[0], e[1..7], e[7]);
            var middle = d[5] switch
            {
                '0' or '1' or '2' => $"{d[..2]}{d[5]}0000{d[2..5]}",
                '3' => $"{d[..3]}00000{d[3..5]}",
                '4' => $"{d[..4]}00000{d[4]}",
                _ => $"{d[..5]}0000{d[5]}",
            };
            return $"{system}{middle}{check}";
        }

        private async Task<IReadOnlyList<FoodResult>> FetchAsync(string cacheKey, string query, string[] dataTypes, Func<UsdaFood, bool> keep,
            CancellationToken cancellationToken, bool allWords = false)
        {
            // A failed search throws before anything is cached, so the next try asks USDA again.
            var foods = (await _cache.GetOrCreateAsync<List<UsdaFood>>("usda:" + cacheKey, async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromDays(1);
                var found = (await SearchUsdaAsync(query, dataTypes, allWords, cancellationToken)).Where(keep).ToList();
                if (found.Count == 0 && allWords)
                {
                    found = (await SearchUsdaAsync(query, dataTypes, allWords: false, cancellationToken)).Where(keep).ToList();
                }
                return found;
            }))!;
            await PortionsAsync(foods, query);

            // In USDA's order: FoodsController ranks them with Open Food Facts' results (see FoodRanking). A food
            // whose portions haven't come yet is per 100 g, and has them in a later search (see PortionsAsync).
            return foods
                .Select(food => ToResult(food, food.FdcId is { } id ? CachedPortions(id) : null))
                .OfType<FoodResult>()
                .ToList();
        }

        // A POST with the search in its body: USDA's server sporadically turns away the same search sent as a GET with
        // several data types in the query string ("400 Bad Request" from nginx).
        private async Task<List<UsdaFood>> SearchUsdaAsync(string query, string[] dataTypes, bool allWords, CancellationToken cancellationToken)
        {
            var url = $"https://api.nal.usda.gov/fdc/v1/foods/search?api_key={Uri.EscapeDataString(_apiKey)}";
            // Someone is waiting on a search: 10 s, then the controller goes on without USDA.
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            // 200 is the most USDA sends at once.
            using var response = await _http.PostAsJsonAsync(url, new { query, pageSize = 200, dataType = dataTypes, requireAllWords = allWords }, timeout.Token);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<UsdaSearch>(timeout.Token))?.Foods ?? [];
        }

        private List<UsdaPortion>? CachedPortions(int fdcId) => _cache.Get<List<UsdaPortion>>("usda-portions:" + fdcId);

        // Search answers don't carry a generic food's household portions, so one more request asks for them, each food's
        // in USDA's order, and keeps them a day. It asks for the generic foods search will show first (see FoodRanking),
        // so those come with portions even when USDA's own order puts them lower. USDA can take 10 seconds or more on
        // foods it hasn't been asked about lately, so a search waits only PortionsWait for them: the request carries on,
        // and a later search has them. If it fails, those foods stay per 100 g.
        // ponytail: two searches while one request is still out both ask; share the request if USDA's rate limit bites.
        private async Task PortionsAsync(List<UsdaFood> foods, string query)
        {
            var ids = foods.Where(f => f.DataType != "Branded" && f.FdcId is not null)
                .Select(f => (Id: f.FdcId!.Value, Food: ToResult(f, null)))
                .Where(f => f.Food is not null)
                .OrderByDescending(f => FoodRanking.Score(query, f.Food!))
                .Select(f => f.Id).Distinct().Take(MaxPortions).Where(id => !_cache.TryGetValue("usda-portions:" + id, out _)).ToList();
            if (ids.Count > 0)
            {
                await Task.WhenAny(FetchPortionsAsync(ids), Task.Delay(PortionsWait));
            }
        }

        private async Task FetchPortionsAsync(List<int> ids)
        {
            try
            {
                var url = $"https://api.nal.usda.gov/fdc/v1/foods?api_key={Uri.EscapeDataString(_apiKey)}&fdcIds={string.Join(',', ids)}&nutrients=208";
                using var response = await _http.GetAsync(url);
                response.EnsureSuccessStatusCode();
                foreach (var d in await response.Content.ReadFromJsonAsync<List<UsdaDetails>>() ?? [])
                {
                    // An empty list too, so a food with none isn't asked about again.
                    var portions = d.FoodPortions?.Where(p => p.GramWeight > 0 && Label(p) is not null).OrderBy(p => p.SequenceNumber).ToList();
                    _cache.Set("usda-portions:" + d.FdcId, portions ?? [], TimeSpan.FromDays(1));
                }
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException)
            {
                // Those foods stay per 100 g; a later search asks again.
            }
        }

        // "1 piece", "3 oz", "0.5 breast, bone removed"; a Foundation food's one portion is its label serving (RACC). A
        // survey food's portion is named whole ("1 burrito", "1 cup"), with a USDA code ("10205") as its modifier, and
        // its "Quantity not specified" is the amount people usually eat.
        private static string? Label(UsdaPortion p)
        {
            if (p.Modifier is { Length: > 0 } code && code.All(char.IsAsciiDigit))
            {
                return p.PortionDescription?.Trim() switch
                {
                    null or "" => null,
                    "Quantity not specified" => "1 serving",
                    var whole => YieldNote().Replace(whole, "").Trim(),
                };
            }
            if (p.Amount is not > 0)
            {
                return null;
            }
            var unit = p.MeasureUnit?.Name switch
            {
                "RACC" => "serving",
                null or "undetermined" => p.Modifier ?? p.PortionDescription,
                var name => name,
            };
            unit = unit is null ? null : YieldNote().Replace(unit, "").Trim();
            return string.IsNullOrEmpty(unit) ? null : $"{p.Amount!.Value.ToString("0.##", CultureInfo.InvariantCulture)} {unit}";
        }

        // "(yield from 1 lb ready-to-cook chicken)": how USDA measured it, not part of the portion's name.
        [GeneratedRegex(@"\s*\(yield[^)]*\)")]
        private static partial Regex YieldNote();

        // USDA nutrient numbers: 208 energy (kcal), 957/958 energy by Atwater factors (kcal, Foundation foods often only
        // have these), 203 protein, 205 carbohydrate, 204 fat, 291 fiber, 269 total sugars, 307 sodium (mg). Values are
        // per 100 g (or 100 ml). A nutrient the food doesn't list stays null: unknown, not zero.
        private static FoodResult? ToResult(UsdaFood food, List<UsdaPortion>? portions)
        {
            decimal? Nutrient(params string[] numbers) =>
                numbers.Select(n => food.FoodNutrients?.FirstOrDefault(x => x.NutrientNumber == n && x.UnitName?.ToUpperInvariant() != "KJ")?.Value)
                       .FirstOrDefault(v => v is not null);

            var calories = Nutrient("208", "957", "958");
            if (calories is null || string.IsNullOrWhiteSpace(food.Description))
            {
                return null; // nothing to log without calories
            }

            // Branded products have a label serving (e.g. 170 g, "3/4 cup"), generic foods their first household portion
            // (e.g. "1 piece", 29 g); a food with neither is per 100 g.
            var portion = portions?.FirstOrDefault();
            var (size, unit, household) = portion is not null
                ? (portion.GramWeight, "g", Label(portion))
                : (food.ServingSize, food.ServingSizeUnit?.ToUpperInvariant() switch
                {
                    "G" or "GRM" => "g",
                    "ML" or "MLT" => "ml",
                    _ => null,
                }, food.HouseholdServingFullText);
            if (size is not > 0 || unit is null)
            {
                size = null;
            }
            var perServing = size / 100m ?? 1m;
            var amount = size is null ? "100 g" : $"{size.Value.ToString("0.#", CultureInfo.InvariantCulture)} {unit}";
            var serving = size is not null && !string.IsNullOrWhiteSpace(household)
                ? $"{Household(household)} ({amount})"
                : amount;

            return new FoodResult(
                Tidy(food.Description)!,
                Tidy(food.BrandName ?? food.BrandOwner),
                serving,
                Math.Round(calories.Value * perServing),
                Math.Round((Nutrient("203") ?? 0) * perServing, 1),
                Math.Round((Nutrient("205") ?? 0) * perServing, 1),
                Math.Round((Nutrient("204") ?? 0) * perServing, 1),
                Nutrient("291") is { } fiber ? Math.Round(fiber * perServing, 1) : null,
                Nutrient("269") is { } sugar ? Math.Round(sugar * perServing, 1) : null,
                Nutrient("307") is { } sodium ? Math.Round(sodium * perServing) : null,
                Generic: food.DataType != "Branded",
                Verified: food.DataType is "Foundation" or "SR Legacy" or "Survey (FNDDS)",
                Grams: size ?? 100,
                Portions: portions?.Select(p => new FoodPortion(Label(p)!, p.GramWeight!.Value)).ToList(),
                FdcId: food.FdcId);
        }

        // A label's serving as typed into USDA ("3 ONZ", "4 PIECES | ABOUT"): "3 oz", "4 pieces".
        private static string Household(string text)
        {
            var serving = text.Split('|')[0].Trim();
            serving = serving == serving.ToUpperInvariant() ? serving.ToLowerInvariant() : serving;
            return OunceCode().Replace(serving, "oz");
        }

        [GeneratedRegex(@"\bonz\b", RegexOptions.IgnoreCase)]
        private static partial Regex OunceCode();

        // Branded names come in capitals ("GREEK YOGURT"); show them like the rest ("Greek Yogurt").
        internal static string? Tidy(string? text) =>
            string.IsNullOrWhiteSpace(text) ? null
            : text == text.ToUpperInvariant() ? CultureInfo.InvariantCulture.TextInfo.ToTitleCase(text.Trim().ToLowerInvariant())
            : text.Trim();

        private record UsdaSearch(List<UsdaFood>? Foods);

        private record UsdaFood(
            int? FdcId,
            string? DataType,
            string? Description,
            string? BrandOwner,
            string? BrandName,
            decimal? ServingSize,
            string? ServingSizeUnit,
            string? HouseholdServingFullText,
            string? GtinUpc,
            List<UsdaNutrient>? FoodNutrients);

        private record UsdaNutrient(string? NutrientNumber, string? UnitName, decimal? Value);

        private record UsdaDetails(int FdcId, List<UsdaPortion>? FoodPortions);

        private record UsdaPortion(decimal? Amount, decimal? GramWeight, string? Modifier, string? PortionDescription, UsdaUnit? MeasureUnit, int? SequenceNumber);

        private record UsdaUnit(string? Name);
    }

    /// <summary>
    /// A food from search, per one serving: kcal, grams of protein, carbs, fat, fiber, and sugar, and mg of sodium.
    /// Generic: one of USDA's own foods rather than a branded product; it only orders results, so it isn't sent.
    /// Verified: one of USDA's own foods (Foundation, SR Legacy, or a survey dish), which the app marks with a check;
    /// label data typed in by brands or Open Food Facts' contributors isn't.
    /// Grams: grams (or ml) in the serving, when known, so the app can log any amount by weight. Portions: the household
    /// measures a generic food comes in ("1 cup", 240 g), its serving first.
    /// Ai: found by AI search (Claude, see ClaudeFoodVision.SearchFoodsAsync), so an estimate, never verified.
    /// Source: where the numbers came from, when the app has to say so: the website an AI food was looked up on (or
    /// "estimate"), or "fatsecret" for FatSecret's foods.
    /// </summary>
    public record FoodResult(string Name, string? Brand, string Serving, decimal Calories, decimal Protein, decimal Carbs, decimal Fat,
        decimal? Fiber = null, decimal? Sugar = null, decimal? Sodium = null, [property: JsonIgnore] bool Generic = false,
        bool Verified = false, decimal? Grams = null, IReadOnlyList<FoodPortion>? Portions = null, bool Ai = false, string? Source = null,
        [property: JsonIgnore] int? FdcId = null);

    /// <summary>A household measure of a food: "1 cup", and how many grams that is.</summary>
    public record FoodPortion(string Label, decimal Grams);
}
