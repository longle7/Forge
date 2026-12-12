using System.ComponentModel.DataAnnotations;
using System.Diagnostics.CodeAnalysis;
using Anthropic.Exceptions;
using Forge.Api.Data;
using Forge.Api.Domain;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Forge.Api.Controllers
{
    /// <summary>
    /// Photo and voice logging: a nutrition label (POST /scan/label) or a plate of food (POST /scan/meal), sent as a JPEG
    /// in a multipart form field named "image", or what you said you ate (POST /scan/describe). The app shows what comes
    /// back for you to check and edit before logging it. AI search (POST /scan/search) looks up foods search didn't find.
    /// Photos and words go to Claude (IFoodVision) and are never stored. Each scan costs money, so there's a daily cap per user
    /// (Scan:PerUserDaily) and for everyone together (Scan:GlobalDaily), unless the user sends their own Anthropic API key
    /// (the X-Anthropic-Key header, kept on their phone): then Anthropic bills them, nothing's capped or counted, and the
    /// key is used for that call only, never stored or logged. POST /scan/key-check checks a key before the app saves it.
    /// </summary>
    [ApiController]
    [Route("scan")]
    public class ScanController : ControllerBase
    {
        public const long MaxImageBytes = 5 * 1024 * 1024; // the app sends ~200 KB; this leaves room for a full photo
        public const string KeyHeader = "X-Anthropic-Key";
        private const string KeyRejected = "Your Claude API key was rejected. Check it in Settings.";

        private readonly ForgeDbContext _db;
        private readonly IFoodVision _vision;
        private readonly ServedFoods _served;
        private readonly ILogger<ScanController> _log;
        private readonly int _perUserDaily;
        private readonly int _globalDaily;

        public ScanController(ForgeDbContext db, IFoodVision vision, ServedFoods served, IConfiguration config, ILogger<ScanController> log)
        {
            _db = db;
            _vision = vision;
            _served = served;
            _log = log;
            _perUserDaily = config.GetValue("Scan:PerUserDaily", 30);
            _globalDaily = config.GetValue("Scan:GlobalDaily", 100);
        }

        // POST /scan/label: what one serving of a packaged food is, read from its Nutrition Facts label.
        [HttpPost("label")]
        [RequestSizeLimit(MaxImageBytes + 64 * 1024)]
        public Task<IActionResult> Label(IFormFile image, [FromHeader(Name = "X-User-Id"), Required, MaxLength(100)] string userId, [FromHeader(Name = KeyHeader), MaxLength(200)] string? apiKey, CancellationToken cancellationToken) =>
            ScanPhotoAsync(image, userId, apiKey, async (jpeg, key) =>
            {
                var label = await _vision.ReadLabelAsync(jpeg, key, cancellationToken);
                return label.Found
                    ? Ok(new ScannedFood(label.Name.Trim(), string.IsNullOrWhiteSpace(label.Serving) ? "1 serving" : label.Serving.Trim(), Round(label.Calories, 0), Round(label.Protein), Round(label.Carbs), Round(label.Fat), Optional(label.Fiber), Optional(label.Sugar), Optional(label.Sodium, 0)))
                    : Problem(title: "Couldn't find a nutrition label in that photo. Try again with the whole label in view.", statusCode: StatusCodes.Status422UnprocessableEntity);
            });

        // POST /scan/meal: the foods on a plate, each with an estimated portion and its nutrition.
        [HttpPost("meal")]
        [RequestSizeLimit(MaxImageBytes + 64 * 1024)]
        public Task<IActionResult> Meal(IFormFile image, [FromHeader(Name = "X-User-Id"), Required, MaxLength(100)] string userId, [FromHeader(Name = KeyHeader), MaxLength(200)] string? apiKey, CancellationToken cancellationToken) =>
            ScanPhotoAsync(image, userId, apiKey, async (jpeg, key) =>
                Foods(await _vision.ReadMealAsync(jpeg, key, cancellationToken), "Couldn't spot any food in that photo. Try again with the plate in view."));

        // POST /scan/describe: the foods in what you said you ate ({ "text": "two eggs and toast" }), each with an
        // estimated portion and its nutrition. The app turns speech into this text on the phone.
        [HttpPost("describe")]
        public Task<IActionResult> Describe(DescribeRequest request, [FromHeader(Name = "X-User-Id"), Required, MaxLength(100)] string userId, [FromHeader(Name = KeyHeader), MaxLength(200)] string? apiKey, CancellationToken cancellationToken) =>
            ScanAsync(userId, apiKey, async key =>
                Foods(await _vision.ReadDescriptionAsync(request.Text.Trim(), key, cancellationToken), "Couldn't pick out any food in that. Try saying what you ate, like \"two eggs and toast\"."));

        // POST /scan/search { "query": "chipotle chicken bowl" }: foods matching what was typed into food search, looked
        // up on the web by Claude, best match first, each per one serving like GET /foods' foods. Logging one saves it to
        // the catalog (POST /foods/used), marked as AI, so the next search finds it without asking Claude.
        [HttpPost("search")]
        public Task<IActionResult> Search(AiSearchRequest request, [FromHeader(Name = "X-User-Id"), Required, MaxLength(100)] string userId, [FromHeader(Name = KeyHeader), MaxLength(200)] string? apiKey, CancellationToken cancellationToken) =>
            ScanAsync(userId, apiKey, async key =>
            {
                var foods = (await _vision.SearchFoodsAsync(request.Query.Trim(), key, cancellationToken)).Foods
                    .Where(f => !string.IsNullOrWhiteSpace(f.Name) && f.Calories <= MaxCalories
                        && new decimal?[] { f.Grams, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Sugar, f.Sodium }.All(n => n is not < 0))
                    // Cut to what a food log entry holds (FoodEntryRequest), so a wordy answer still logs.
                    .Select(f => new FoodResult(Cut(f.Name.Trim(), 200), Cut(UsdaClient.Tidy(f.Brand), 100),
                        Cut(string.IsNullOrWhiteSpace(f.Serving) ? $"{Round(f.Grams, 0)} g" : f.Serving.Trim(), 100),
                        Round(f.Calories, 0), Round(f.Protein), Round(f.Carbs), Round(f.Fat), Optional(f.Fiber), Optional(f.Sugar), Optional(f.Sodium, 0),
                        Grams: f.Grams > 0 ? Round(f.Grams) : null, Ai: true, Source: Cut(UsdaClient.Tidy(f.Source), 100)))
                    .ToList();
                return foods.Count > 0
                    ? Ok(_served.Remember(foods))
                    : Problem(title: "Couldn't find that food. Try other words, or use Quick Add.", statusCode: StatusCodes.Status422UnprocessableEntity);
            });

        // POST /scan/key-check: 204 if Anthropic takes the X-Anthropic-Key key, 422 if not. Free, so not capped or counted.
        [HttpPost("key-check")]
        public async Task<IActionResult> KeyCheck([FromHeader(Name = KeyHeader), Required, MaxLength(200)] string apiKey, CancellationToken cancellationToken)
        {
            try
            {
                await _vision.CheckKeyAsync(apiKey.Trim(), cancellationToken);
                return NoContent();
            }
            catch (AnthropicUnauthorizedException)
            {
                return Problem(title: KeyRejected, statusCode: StatusCodes.Status422UnprocessableEntity);
            }
            catch (Exception e) when (e is AnthropicApiException or AnthropicIOException or TaskCanceledException && !HttpContext.RequestAborted.IsCancellationRequested)
            {
                return Problem(title: "Couldn't reach Anthropic to check your key. Try again in a minute.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        }

        // A meal's foods, ready to check and log, or `nothingFound` (422) when there are none.
        private IActionResult Foods(MealReading meal, string nothingFound)
        {
            var items = meal.Items
                .Where(i => !string.IsNullOrWhiteSpace(i.Name) && i.Calories >= 0)
                .Select(i => new ScannedFood(i.Name.Trim(), $"{Round(i.Grams, 0)} g", Round(i.Calories, 0), Round(i.Protein), Round(i.Carbs), Round(i.Fat), Optional(i.Fiber), Optional(i.Sugar), Optional(i.Sodium, 0)))
                .ToList();
            return items.Count > 0 ? Ok(items) : Problem(title: nothingFound, statusCode: StatusCodes.Status422UnprocessableEntity);
        }

        // Checks the photo, then scans it (ScanAsync).
        private async Task<IActionResult> ScanPhotoAsync(IFormFile? image, string userId, string? apiKey, Func<byte[], string?, Task<IActionResult>> read)
        {
            if (image is null || image.Length == 0 || !image.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            {
                ModelState.AddModelError("image", "Send a photo in the \"image\" field.");
                return ValidationProblem();
            }
            if (image.Length > MaxImageBytes)
            {
                ModelState.AddModelError("image", "That photo is too large (5 MB at most).");
                return ValidationProblem();
            }

            using var buffer = new MemoryStream();
            await image.CopyToAsync(buffer);
            var jpeg = buffer.ToArray();
            return await ScanAsync(userId, apiKey, key => read(jpeg, key));
        }

        // Checks today's caps, runs the scan with the user's own key (`read` gets it; null when they sent none), and counts
        // it once Claude has answered (that's when it costs). With their own key it's on their Anthropic bill: no caps, not
        // counted.
        private async Task<IActionResult> ScanAsync(string userId, string? apiKey, Func<string?, Task<IActionResult>> read)
        {
            var ownKey = string.IsNullOrWhiteSpace(apiKey) ? null : apiKey.Trim();
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var usage = ownKey is null ? await _db.ScanUsage.FindAsync(userId, today) : null;
            if (ownKey is null && (usage?.Count ?? 0) >= _perUserDaily)
            {
                return Problem(title: $"You've used today's {_perUserDaily} scans. They reset tomorrow; search and Quick Add still work.", statusCode: StatusCodes.Status429TooManyRequests);
            }
            if (ownKey is null && await _db.ScanUsage.Where(u => u.Day == today).SumAsync(u => u.Count) >= _globalDaily)
            {
                return Problem(title: "Scanning has reached today's limit. Try again tomorrow; search and Quick Add still work.", statusCode: StatusCodes.Status429TooManyRequests);
            }

            IActionResult result;
            try
            {
                result = await read(ownKey);
            }
            catch (ScanNotConfiguredException)
            {
                return Problem(title: "Add your Claude API key in Settings to use AI features.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            catch (ScanUnreadableException e)
            {
                result = Problem(title: e.Message, statusCode: StatusCodes.Status422UnprocessableEntity);
            }
            catch (AnthropicUnauthorizedException) when (ownKey is not null)
            {
                // 422, not 401: a 401 tells the app your sign-in stopped working.
                return Problem(title: KeyRejected, statusCode: StatusCodes.Status422UnprocessableEntity);
            }
            catch (AnthropicBadRequestException e) when (ownKey is not null && e.Message.Contains("credit balance", StringComparison.OrdinalIgnoreCase))
            {
                return Problem(title: "Your Anthropic account is out of credits. Add credits at console.anthropic.com.", statusCode: StatusCodes.Status422UnprocessableEntity);
            }
            catch (AnthropicUnauthorizedException e)
            {
                _log.LogError(e, "Claude rejected the Anthropic API key.");
                return Problem(title: "Scanning isn't set up right. Search and Quick Add still work.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            catch (AnthropicBadRequestException e)
            {
                _log.LogWarning(e, "Claude couldn't take the photo or description.");
                return Problem(title: "Couldn't read that. Try again, or add it another way.", statusCode: StatusCodes.Status422UnprocessableEntity);
            }
            catch (Exception e) when (e is AnthropicApiException or AnthropicIOException or TaskCanceledException && !HttpContext.RequestAborted.IsCancellationRequested)
            {
                // Busy (429), down (5xx), or unreachable: nothing was read, so it doesn't count.
                _log.LogWarning(e, "Claude was unavailable for a scan.");
                return Problem(title: "Scanning isn't available right now. Try again in a minute.", statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            // Claude answered (paid for, read or not): count it, unless the user paid.
            if (ownKey is not null)
            {
                return result;
            }
            if (usage is null)
            {
                _db.ScanUsage.Add(new ScanUsage { UserId = userId, Day = today, Count = 1 });
            }
            else
            {
                usage.Count++;
            }
            await _db.SaveChangesAsync();
            return result;
        }

        // More than any one serving of food: an AI answer this high is a mistake, so it isn't shown.
        private const decimal MaxCalories = 5000;

        private static decimal Round(decimal value, int decimals = 1) => Math.Round(Math.Max(0, value), decimals);
        private static decimal? Optional(decimal? value, int decimals = 1) => value is { } v ? Round(v, decimals) : null;

        // At most `max` characters.
        [return: NotNullIfNotNull(nameof(text))]
        private static string? Cut(string? text, int max) => text is { } t && t.Length > max ? t[..max].TrimEnd() : text;
    }

    /// <summary>What you said you ate, in words: typed, or spoken and turned into text on the phone.</summary>
    public record DescribeRequest([Required, MaxLength(1000)] string Text);

    /// <summary>What someone typed into food search, for AI search to look up.</summary>
    public record AiSearchRequest([Required, MinLength(2), MaxLength(100)] string Query);

    /// <summary>A food read from a photo or a description, per one serving: ready to check, edit, and log.</summary>
    public record ScannedFood(string Name, string Serving, decimal Calories, decimal Protein, decimal Carbs, decimal Fat,
        decimal? Fiber = null, decimal? Sugar = null, decimal? Sodium = null);
}
