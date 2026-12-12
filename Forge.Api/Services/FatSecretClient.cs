using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace Forge.Api.Services
{
    /// <summary>
    /// Food search over FatSecret (https://platform.fatsecret.com): restaurant chains, US brands, and everyday dishes
    /// the other sources miss, each per its own serving. Results are cached for a day.
    /// It needs FatSecret:ClientId and FatSecret:ClientSecret from a free Basic account, whose tokens only come to IP
    /// addresses registered on it. Without them FatSecret is switched off (see On).
    /// ponytail: Basic allows 5,000 calls a day. A new search spends up to 11 (the search and MaxDetails details) and a
    /// repeat none, so about 450 new searches a day; fewer details, or Premier, if that runs out.
    /// </summary>
    public partial class FatSecretClient
    {
        // The most foods per search whose servings are asked for: the rest keep their search description's numbers.
        private const int MaxDetails = 10;

        private readonly HttpClient _http;
        private readonly IMemoryCache _cache;
        private readonly string? _clientId;
        private readonly string? _clientSecret;

        public FatSecretClient(HttpClient http, IMemoryCache cache, IConfiguration config)
        {
            _http = http;
            _cache = cache;
            _clientId = config["FatSecret:ClientId"] is { Length: > 0 } id ? id : null;
            _clientSecret = config["FatSecret:ClientSecret"] is { Length: > 0 } secret ? secret : null;
        }

        /// <summary>Whether FatSecret's keys are set; without them it isn't asked at all.</summary>
        public bool On => _clientId is not null && _clientSecret is not null;

        /// <summary>
        /// Foods matching what someone typed (Basic can't look up barcodes). Throws HttpRequestException when FatSecret
        /// can't answer.
        /// </summary>
        public async Task<IReadOnlyList<FoodResult>> SearchAsync(string query, CancellationToken cancellationToken)
        {
            var q = query.Trim();

            // A failed search throws before anything is cached, so the next try asks FatSecret again.
            return (await _cache.GetOrCreateAsync<IReadOnlyList<FoodResult>>("fatsecret:" + q.ToLowerInvariant(), async entry =>
            {
                // FatSecret's terms store nothing but food ids, so this in-memory copy stays at 24 h at most.
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(24);
                // Someone is waiting on a search: 10 s for all of it, then the controller goes on without FatSecret.
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(TimeSpan.FromSeconds(10));
                var token = await TokenAsync(timeout.Token);
                var search = await GetAsync($"https://platform.fatsecret.com/rest/foods/search/v1?search_expression={Uri.EscapeDataString(q)}&max_results=50&format=json", token, timeout.Token);
                var foods = Items(search, "foods", "food").ToList();
                var servings = await Task.WhenAll(foods.Take(MaxDetails).Select(food => ServingsAsync(food, token, timeout.Token)));
                return foods.Select((food, i) => ToResult(food, i < servings.Length ? servings[i] : [])).OfType<FoodResult>().ToList();
            }))!;
        }

        // OAuth 2 client credentials. A token lasts a day; it's kept a little less, so one never runs out mid-search.
        private async Task<string> TokenAsync(CancellationToken cancellationToken) =>
            (await _cache.GetOrCreateAsync("fatsecret-token", async entry =>
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, "https://oauth.fatsecret.com/connect/token")
                {
                    Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "client_credentials", ["scope"] = "basic" }),
                };
                request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{_clientId}:{_clientSecret}")));
                using var response = await _http.SendAsync(request, cancellationToken);
                response.EnsureSuccessStatusCode();
                var answer = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken);
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(23);
                return Text(answer, "access_token") ?? throw new HttpRequestException("FatSecret sent no token.");
            }))!;

        // FatSecret reports a problem (a bad token, an unregistered IP) as an "error" with status 200.
        private async Task<JsonElement> GetAsync(string url, string token, CancellationToken cancellationToken)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await _http.SendAsync(request, cancellationToken);
            response.EnsureSuccessStatusCode();
            var answer = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken);
            return answer.TryGetProperty("error", out var error) ? throw new HttpRequestException($"FatSecret: {Text(error, "message")}") : answer;
        }

        // A food's servings, with grams and fiber, sugar, and sodium that its search description leaves out. None if
        // FatSecret can't answer: the food keeps its description's numbers.
        private async Task<List<JsonElement>> ServingsAsync(JsonElement food, string token, CancellationToken cancellationToken)
        {
            try
            {
                var details = await GetAsync($"https://platform.fatsecret.com/rest/food/v6?food_id={Uri.EscapeDataString(Text(food, "food_id") ?? "")}&format=json", token, cancellationToken);
                return details.TryGetProperty("food", out var detail) ? Items(detail, "servings", "serving").ToList() : [];
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException)
            {
                return [];
            }
        }

        // The serving its search described, else FatSecret's default one, else the first; with no servings, the
        // description: "Per 1 burrito - Calories: 1070kcal | Fat: 40.00g | Carbs: 129.00g | Protein: 49.00g".
        private static FoodResult? ToResult(JsonElement food, List<JsonElement> servings)
        {
            var name = UsdaClient.Tidy(Text(food, "food_name"));
            var described = Description().Match(Text(food, "food_description") ?? "");
            servings = servings
                .Where(s => Number(s, "calories") is not null)
                .OrderByDescending(s => described.Success && Squash(Text(s, "serving_description")) == Squash(described.Groups["serving"].Value))
                .ThenByDescending(s => Text(s, "is_default") == "1")
                .ToList();
            var serving = servings.FirstOrDefault();
            if (name is null || serving.ValueKind == JsonValueKind.Undefined && !described.Success)
            {
                return null; // nothing to log without calories
            }

            var (brand, generic) = (UsdaClient.Tidy(Text(food, "brand_name")), Text(food, "food_type") == "Generic");
            if (serving.ValueKind == JsonValueKind.Undefined)
            {
                decimal Described(string group) => decimal.Parse(described.Groups[group].Value, CultureInfo.InvariantCulture);
                var metric = Metric().Match(described.Groups["serving"].Value);
                var grams = metric.Success ? decimal.Parse(metric.Groups["amount"].Value, CultureInfo.InvariantCulture) : (decimal?)null;
                return new FoodResult(
                    name, brand,
                    metric.Success ? $"{Amount(grams!.Value)} {metric.Groups["unit"].Value}" : described.Groups["serving"].Value,
                    Math.Round(Described("calories")), Math.Round(Described("protein"), 1), Math.Round(Described("carbs"), 1), Math.Round(Described("fat"), 1),
                    Generic: generic, Grams: grams, Source: "fatsecret");
            }

            // "1 burrito (283 g)", or just "100 g" when that's the serving. FoodPortion is in grams, so only servings
            // measured in g (or ml) are portions.
            var portions = servings
                .Select(s => (Label: Text(s, "serving_description"), Grams: Grams(s)))
                .Where(p => p.Label is not null && p.Grams is not null)
                .Select(p => new FoodPortion(p.Label!, p.Grams!.Value))
                .ToList();
            var size = Grams(serving);
            var label = Text(serving, "serving_description") ?? "1 serving";
            var amount = size is null ? null : $"{Amount(size.Value)} {Text(serving, "metric_serving_unit")}";
            return new FoodResult(
                name, brand,
                amount is null || Squash(label) == Squash(amount) ? amount ?? label : $"{label} ({amount})",
                Math.Round(Number(serving, "calories")!.Value),
                Math.Round(Number(serving, "protein") ?? 0, 1),
                Math.Round(Number(serving, "carbohydrate") ?? 0, 1),
                Math.Round(Number(serving, "fat") ?? 0, 1),
                Number(serving, "fiber") is { } fiber ? Math.Round(fiber, 1) : null,
                Number(serving, "sugar") is { } sugar ? Math.Round(sugar, 1) : null,
                Number(serving, "sodium") is { } sodium ? Math.Round(sodium) : null,
                Generic: generic,
                Grams: size,
                Portions: portions,
                Source: "fatsecret");
        }

        private static decimal? Grams(JsonElement serving) =>
            Text(serving, "metric_serving_unit") is "g" or "ml" && Number(serving, "metric_serving_amount") is > 0 and var grams ? grams : null;

        private static string Amount(decimal grams) => grams.ToString("0.#", CultureInfo.InvariantCulture);

        // "100g" and "100 g" are the same serving.
        private static string? Squash(string? text) => text?.Replace(" ", "").ToLowerInvariant();

        // FatSecret's lists are an object instead of an array when they hold one item, and missing when they hold none.
        private static IEnumerable<JsonElement> Items(JsonElement parent, string list, string item) =>
            parent.TryGetProperty(list, out var outer) && outer.ValueKind == JsonValueKind.Object && outer.TryGetProperty(item, out var items)
                ? items.ValueKind == JsonValueKind.Array ? items.EnumerateArray().ToList() : [items]
                : [];

        private static string? Text(JsonElement element, string name) =>
            element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString()!.Trim() : null;

        // FatSecret sends numbers as text ("240.000").
        private static decimal? Number(JsonElement element, string name) =>
            decimal.TryParse(Text(element, name), NumberStyles.Float, CultureInfo.InvariantCulture, out var number) && number >= 0 ? number : null;

        [GeneratedRegex(@"^Per (?<serving>.+?) - Calories: (?<calories>\d+(?:\.\d+)?)kcal \| Fat: (?<fat>\d+(?:\.\d+)?)g \| Carbs: (?<carbs>\d+(?:\.\d+)?)g \| Protein: (?<protein>\d+(?:\.\d+)?)g")]
        private static partial Regex Description();

        [GeneratedRegex(@"^(?<amount>\d+(?:\.\d+)?)\s*(?<unit>g|ml)$")]
        private static partial Regex Metric();
    }
}
