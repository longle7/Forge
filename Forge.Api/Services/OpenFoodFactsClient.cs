using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace Forge.Api.Services
{
    /// <summary>
    /// Food search over Open Food Facts (https://openfoodfacts.org), a crowd-sourced database of packaged foods with
    /// many products and barcodes USDA doesn't have. Results are per the label serving (else 100 g) and cached for a day.
    /// It needs no key, only a User-Agent naming the app (see Program.cs).
    /// Names are searched on search.openfoodfacts.org: the classic /cgi/search.pl now turns away callers who aren't signed in.
    /// ponytail: OFF allows about 10 searches a minute per IP. The web's 350 ms debounce and the day-long cache keep one
    /// user well under that; if it starts to bite, search OFF only once typing stops for 800 ms.
    /// </summary>
    public class OpenFoodFactsClient
    {
        private const string Fields = "product_name,serving_size,serving_quantity,serving_quantity_unit,nutriments,countries_tags";

        // OFF's fields are snake_case (product_name).
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };

        private readonly HttpClient _http;
        private readonly IMemoryCache _cache;

        public OpenFoodFactsClient(HttpClient http, IMemoryCache cache)
        {
            _http = http;
            _cache = cache;
        }

        /// <summary>
        /// Products matching what someone typed, or for a barcode, the product with that barcode.
        /// Throws HttpRequestException when Open Food Facts can't answer.
        /// </summary>
        public async Task<IReadOnlyList<FoodResult>> SearchAsync(string query, CancellationToken cancellationToken)
        {
            var q = query.Trim();
            // A failed search throws before anything is cached, so the next try asks OFF again.
            return (await _cache.GetOrCreateAsync<IReadOnlyList<FoodResult>>("off:" + q.ToLowerInvariant(), async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromDays(1);
                var products = UsdaClient.IsBarcode(q) ? await ProductAsync(q, cancellationToken) : await SearchOffAsync(q, cancellationToken);
                // Products sold in the US first, otherwise in OFF's order, so US shoppers see their brands among its
                // many European ones. FoodsController ranks them by name, and keeps this order among equal matches.
                return products.OrderByDescending(p => p.CountriesTags?.Contains("en:united-states") == true).Select(ToResult).OfType<FoodResult>().ToList();
            }))!;
        }

        // Only the words are sent: the search reads punctuation as query syntax, so "coca-cola" would fail. It gives
        // brands as tags ("xx:kirkland").
        private async Task<List<OffProduct>> SearchOffAsync(string q, CancellationToken cancellationToken)
        {
            var words = string.Join(' ', FoodRanking.Words(q));
            if (words.Length == 0)
            {
                return []; // an empty search would list any products at all
            }
            var url = $"https://search.openfoodfacts.org/search?q={Uri.EscapeDataString(words)}&page_size=100&fields={Fields},brands";
            using var response = await _http.GetAsync(url, cancellationToken);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<OffSearch>(Json, cancellationToken))?.Hits ?? [];
        }

        // OFF finds a barcode however it's written (UPC-A, its 13-digit form, UPC-E). Its brands come as text here, so
        // the tags are asked for instead, as a search gives them.
        private async Task<List<OffProduct>> ProductAsync(string code, CancellationToken cancellationToken)
        {
            using var response = await _http.GetAsync($"https://world.openfoodfacts.org/api/v2/product/{code}.json?fields={Fields},brands_tags", cancellationToken);
            if (response.StatusCode == HttpStatusCode.NotFound)
            {
                return [];
            }
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<OffLookup>(Json, cancellationToken))?.Product is { } product ? [product] : [];
        }

        // Nutriments are per 100 g (or 100 ml), and a serving is serving_quantity of those, so one serving is
        // value × quantity / 100: OFF works out its own *_serving values the same way. Sodium comes in g.
        private static FoodResult? ToResult(OffProduct product)
        {
            decimal? Per100(string name) =>
                product.Nutriments?.GetValueOrDefault(name + "_100g") is { ValueKind: JsonValueKind.Number } value && value.TryGetDecimal(out var number) ? number : null;

            var calories = Per100("energy-kcal");
            if (calories is null || string.IsNullOrWhiteSpace(product.ProductName))
            {
                return null; // nothing to log without calories
            }

            var size = product.ServingQuantity is > 0 ? product.ServingQuantity : null;
            var perServing = size / 100m ?? 1m;
            var unit = product.ServingQuantityUnit == "ml" ? "ml" : "g";
            // "1 cup (240 ml)" as the label says it; a bare "56.00000000000001g" tidied to "56 g". Open Food Facts sends some
            // text HTML-escaped ("7&quot; long"), so it's decoded here and in the name.
            var serving = size is null ? "100 g"
                : product.ServingSize?.Contains('(') == true ? WebUtility.HtmlDecode(product.ServingSize.Trim())
                : $"{size.Value.ToString("0.#", CultureInfo.InvariantCulture)} {unit}";

            return new FoodResult(
                UsdaClient.Tidy(WebUtility.HtmlDecode(product.ProductName))!,
                Brand(product.Brands ?? product.BrandsTags),
                serving,
                Math.Round(calories.Value * perServing),
                Math.Round((Per100("proteins") ?? 0) * perServing, 1),
                Math.Round((Per100("carbohydrates") ?? 0) * perServing, 1),
                Math.Round((Per100("fat") ?? 0) * perServing, 1),
                Per100("fiber") is { } fiber ? Math.Round(fiber * perServing, 1) : null,
                Per100("sugars") is { } sugar ? Math.Round(sugar * perServing, 1) : null,
                Per100("sodium") is { } sodium ? Math.Round(sodium * 1000 * perServing) : null,
                Grams: size ?? 100);
        }

        // The first brand tag, readable: "xx:butcher-s-speciality" is "Butcher S Speciality"; "Coke" stays as typed.
        private static string? Brand(List<string>? tags)
        {
            var brand = tags?.FirstOrDefault()?.Split(':')[^1].Trim();
            return string.IsNullOrEmpty(brand) || brand != brand.ToLowerInvariant() ? UsdaClient.Tidy(brand)
                : CultureInfo.InvariantCulture.TextInfo.ToTitleCase(brand.Replace('-', ' '));
        }

        private record OffSearch(List<OffProduct>? Hits);

        private record OffLookup(OffProduct? Product);

        private record OffProduct(
            string? ProductName,
            List<string>? Brands,
            List<string>? BrandsTags,
            string? ServingSize,
            decimal? ServingQuantity,
            string? ServingQuantityUnit,
            Dictionary<string, JsonElement>? Nutriments,
            List<string>? CountriesTags);
    }
}
