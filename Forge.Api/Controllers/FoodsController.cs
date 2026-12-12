using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Forge.Api.Data;
using Forge.Api.Domain;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Forge.Api.Controllers
{
    /// <summary>
    /// Food search for logging: USDA FoodData Central, Open Food Facts, and FatSecret together (see UsdaClient,
    /// OpenFoodFactsClient, FatSecretClient), Forge's own catalog of the foods people logged from them (see CatalogFood), and
    /// everyday foods first (see CommonFoods).
    /// </summary>
    [ApiController]
    [Route("foods")]
    public class FoodsController : ControllerBase
    {
        private const int MaxResults = 200;

        // The most catalog rows a search reads before keeping those with every word in the name.
        private const int MaxCatalogRows = 500;

        private readonly UsdaClient _usda;
        private readonly OpenFoodFactsClient _openFoodFacts;
        private readonly FatSecretClient _fatSecret;
        private readonly ForgeDbContext _db;
        private readonly ServedFoods _served;
        private readonly CommonFoods _common;

        public FoodsController(UsdaClient usda, OpenFoodFactsClient openFoodFacts, FatSecretClient fatSecret, ForgeDbContext db, ServedFoods served,
            CommonFoods common)
        {
            _usda = usda;
            _openFoodFacts = openFoodFacts;
            _fatSecret = fatSecret;
            _db = db;
            _served = served;
            _common = common;
        }

        // GET /foods?q=greek yogurt: up to 200 foods, each per one serving: everyday foods that match first (see
        // CommonFoods), then the best match first (see FoodRanking), and of equal matches the ones logged most. A barcode
        // (q=00689544083016) finds its food.
        [HttpGet]
        public async Task<ActionResult<IReadOnlyList<FoodResult>>> Search([FromQuery, Required, MinLength(2), MaxLength(100)] string q, CancellationToken cancellationToken)
        {
            var barcode = UsdaClient.IsBarcode(q.Trim()) ? q.Trim().TrimStart('0') : null;
            if (barcode is not null && await _db.Foods.FirstOrDefaultAsync(f => f.Barcode == barcode, cancellationToken) is { } known)
            {
                // Logged before: found without spending USDA's or Open Food Facts' rate limit.
                return Ok(_served.Remember([ToResult(known)], barcode));
            }

            // All at once; one that's down, slow, or rate-limited leaves the others' foods, and the catalog's. FatSecret,
            // when switched off or for a barcode, counts as down.
            var searches = Task.WhenAll(
                UnlessDown(_usda.SearchAsync(q, cancellationToken), cancellationToken),
                UnlessDown(_openFoodFacts.SearchAsync(q, cancellationToken), cancellationToken),
                _fatSecret.On && barcode is null ? UnlessDown(_fatSecret.SearchAsync(q, cancellationToken), cancellationToken) : Task.FromResult<IReadOnlyList<FoodResult>?>(null));
            var catalog = barcode is null ? await CatalogAsync(q, cancellationToken) : [];
            var everyday = barcode is null ? _common.Match(q) : [];
            var answers = await searches;
            if (answers.All(foods => foods is null) && catalog.Count == 0 && everyday.Count == 0)
            {
                // Say so plainly; Quick Add still works.
                return Problem(title: "Food search isn't available right now. Try again in a minute, or use Quick Add.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            var found = answers.SelectMany(foods => foods ?? []);
            if (barcode is not null)
            {
                // One product: USDA's if it has it, else Open Food Facts', so a scanned food still opens by itself.
                return Ok(_served.Remember(found.Take(1).ToList(), barcode));
            }

            // The same food twice keeps its better-ranked one (USDA's, if generic; of equal matches, one that isn't an AI
            // estimate). A catalog food USDA or Open Food Facts found again keeps their fresh copy, ranked with the
            // catalog's count (never an AI copy's), so logging it saves what they say now. Everyday foods go first, and
            // USDA's copy of one ("Bananas, raw" for "Banana") is left out.
            var uses = catalog.ToDictionary(f => CatalogKey(f.Food.Name, f.Food.Brand, f.Food.Ai), f => f.Uses);
            var shown = everyday.Select(food => food.FdcId).ToHashSet();
            return Ok(_served.Remember(everyday.Concat(found
                .Where(food => !shown.Contains(food.FdcId))
                .Select(food => (Food: food, Uses: uses.GetValueOrDefault(CatalogKey(food.Name, food.Brand, food.Ai))))
                .Concat(catalog)
                .OrderByDescending(f => FoodRanking.Score(q, f.Food))
                .ThenBy(f => f.Food.Ai)
                .ThenByDescending(f => f.Uses)
                .Select(f => f.Food))
                .DistinctBy(food => CatalogKey(food.Name, food.Brand))
                .Take(MaxResults)
                .ToList()));
        }

        public record UsedFood([Required, MaxLength(CatalogFood.MaxKeyLength)] string Name, [MaxLength(CatalogFood.MaxKeyLength)] string? Brand, bool Ai = false);

        // POST /foods/used { name, brand, ai }: a food from search (or AI search, `ai`) was logged, so it goes in the
        // catalog, or counts once more.
        [HttpPost("used")]
        public async Task<IActionResult> Used(UsedFood used, CancellationToken cancellationToken)
        {
            // The catalog is shared, so it saves the food as search showed it (see ServedFoods), never numbers an app sends.
            // One search hasn't shown in the last day, or since the API started, isn't saved.
            var key = CatalogKey(used.Name, used.Brand, used.Ai);
            if (key.Length > CatalogFood.MaxKeyLength || _served.Find(key) is not { } served)
            {
                return NoContent();
            }

            // Fresh from its source each time, so fields FoodResult gains later fill in.
            var json = JsonSerializer.Serialize(served.Food, JsonSerializerOptions.Web);
            // A barcode belongs only to the food its lookup found: the same name and brand from a name search may be
            // another size of it, so that copy clears it.
            var (generic, barcode, now) = (served.Food.Generic, served.Barcode, DateTime.UtcNow);
            Task<int> CountOnce() => _db.Foods.Where(f => f.Key == key).ExecuteUpdateAsync(set => set
                .SetProperty(f => f.Json, json)
                .SetProperty(f => f.Generic, generic)
                .SetProperty(f => f.Barcode, barcode)
                .SetProperty(f => f.Uses, f => f.Uses + 1)
                .SetProperty(f => f.LastUsedUtc, now), cancellationToken);
            if (await CountOnce() == 0)
            {
                _db.Foods.Add(new CatalogFood { Key = key, Json = json, Generic = generic, Barcode = barcode, Uses = 1, LastUsedUtc = now });
                try
                {
                    await _db.SaveChangesAsync(cancellationToken);
                }
                catch (DbUpdateException e) when (e.InnerException is SqlException { Number: 2601 or 2627 })
                {
                    // Someone else's first log of it landed first: count this one on their row.
                    await CountOnce();
                }
            }
            return NoContent();
        }

        // Catalog foods with every searched word in the name (FoodRanking's rule), each with how many times it was logged.
        private async Task<List<(FoodResult Food, int Uses)>> CatalogAsync(string q, CancellationToken cancellationToken)
        {
            var foods = _db.Foods.AsQueryable();
            foreach (var word in FoodRanking.Words(q))
            {
                foods = foods.Where(f => f.Key.Contains(word)); // the key holds the brand too: checked by name below
            }
            // ponytail: LIKE '%word%' reads every row; SQL Server full-text search on the name if the catalog grows large.
            return (await foods.OrderByDescending(f => f.Uses).Take(MaxCatalogRows).ToListAsync(cancellationToken))
                .Select(f => (Food: ToResult(f), f.Uses))
                .Where(f => FoodRanking.Score(q, f.Food).EveryWord)
                .Take(MaxResults)
                .ToList();
        }

        private static FoodResult ToResult(CatalogFood food) =>
            JsonSerializer.Deserialize<FoodResult>(food.Json, JsonSerializerOptions.Web)! with { Generic = food.Generic };

        // One catalog row per name and brand, as search dedupes them. AI foods have rows of their own ("ai:"), so an AI
        // answer, which a search's words can steer, never replaces what USDA or Open Food Facts said about a food.
        internal static string CatalogKey(string name, string? brand, bool ai = false) => $"{(ai ? "ai:" : "")}{name.Trim()}|{brand?.Trim()}".ToLowerInvariant();

        // A search's foods, or null when its service couldn't answer.
        private static async Task<IReadOnlyList<FoodResult>?> UnlessDown(Task<IReadOnlyList<FoodResult>> search, CancellationToken cancellationToken)
        {
            try
            {
                return await search;
            }
            catch (Exception e) when (e is HttpRequestException or JsonException || e is TaskCanceledException && !cancellationToken.IsCancellationRequested)
            {
                return null;
            }
        }
    }
}
