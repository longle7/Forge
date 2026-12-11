using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Forge.Api.Controllers
{
    /// <summary>Food search for logging: USDA FoodData Central and Open Food Facts together (see UsdaClient, OpenFoodFactsClient).</summary>
    [ApiController]
    [Route("foods")]
    public class FoodsController : ControllerBase
    {
        private const int MaxResults = 80;

        private readonly UsdaClient _usda;
        private readonly OpenFoodFactsClient _openFoodFacts;

        public FoodsController(UsdaClient usda, OpenFoodFactsClient openFoodFacts)
        {
            _usda = usda;
            _openFoodFacts = openFoodFacts;
        }

        // GET /foods?q=greek yogurt: up to 80 foods, each per one serving, best match first (see FoodRanking).
        // A barcode (q=00689544083016) finds its food.
        [HttpGet]
        public async Task<ActionResult<IReadOnlyList<FoodResult>>> Search([FromQuery, Required, MinLength(2), MaxLength(100)] string q, CancellationToken cancellationToken)
        {
            // Both at once; one that's down, slow, or rate-limited leaves the other's foods.
            var answers = await Task.WhenAll(
                UnlessDown(_usda.SearchAsync(q, cancellationToken), cancellationToken),
                UnlessDown(_openFoodFacts.SearchAsync(q, cancellationToken), cancellationToken));
            if (answers.All(foods => foods is null))
            {
                // Say so plainly; Quick Add still works.
                return Problem(title: "Food search isn't available right now. Try again in a minute, or use Quick Add.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            var found = answers.SelectMany(foods => foods ?? []);
            if (UsdaClient.IsBarcode(q.Trim()))
            {
                // One product: USDA's if it has it, else Open Food Facts', so a scanned food still opens by itself.
                return Ok(found.Take(1).ToList());
            }

            // The same food from both keeps its better-ranked one (USDA's, if generic).
            return Ok(found
                .OrderByDescending(food => FoodRanking.Score(q, food))
                .DistinctBy(food => (food.Name.ToLowerInvariant(), food.Brand?.ToLowerInvariant()))
                .Take(MaxResults)
                .ToList());
        }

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
