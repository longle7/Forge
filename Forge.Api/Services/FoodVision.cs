using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta.Messages;

namespace Forge.Api.Services
{
    /// <summary>
    /// Reads food from a photo (a nutrition label, or a plate of food) or from what you said you ate (ClaudeFoodVision;
    /// faked in tests). `apiKey` is the user's own Anthropic API key, for that call only; null uses the server's.
    /// </summary>
    public interface IFoodVision
    {
        Task<LabelReading> ReadLabelAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken);
        Task<MealReading> ReadMealAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken);
        Task<MealReading> ReadDescriptionAsync(string description, string? apiKey, CancellationToken cancellationToken);
        Task<FoodSearchReading> SearchFoodsAsync(string query, string? apiKey, CancellationToken cancellationToken);

        /// <summary>Throws AnthropicUnauthorizedException if Anthropic doesn't take `apiKey`. Free: it lists the models.</summary>
        Task CheckKeyAsync(string apiKey, CancellationToken cancellationToken);
    }

    /// <summary>What a nutrition label says, per serving as printed. Found is false when there's no readable label.</summary>
    public record LabelReading(bool Found, string Name, string Serving, decimal Calories, decimal Protein, decimal Carbs, decimal Fat,
        decimal? Fiber = null, decimal? Sugar = null, decimal? Sodium = null);

    /// <summary>The foods on a plate (or in a description), each with an estimated portion and its nutrition. Empty when there's no food.</summary>
    public record MealReading(List<MealItem> Items);

    public record MealItem(string Name, decimal Grams, decimal Calories, decimal Protein, decimal Carbs, decimal Fat,
        decimal? Fiber = null, decimal? Sugar = null, decimal? Sodium = null);

    /// <summary>Foods matching what someone typed into food search, the best match first, each per one serving. Empty for non-food.</summary>
    public record FoodSearchReading(List<SearchedFood> Foods);

    /// <summary>
    /// One food AI search found: Brand is the restaurant or brand (empty if none), Serving the menu or label portion
    /// ("1 bowl (510 g)") and Grams its weight, Source the site the numbers came from, or "estimate".
    /// </summary>
    public record SearchedFood(string Name, string Brand, string Serving, decimal Grams, decimal Calories, decimal Protein, decimal Carbs, decimal Fat,
        decimal? Fiber, decimal? Sugar, decimal? Sodium, string Source);

    /// <summary>Scanning isn't set up: the user sent no API key of their own, and no Anthropic:ApiKey is configured.</summary>
    public class ScanNotConfiguredException() : Exception("No Anthropic API key: the user's own, or Anthropic:ApiKey.");

    /// <summary>Claude answered, but not with a reading (it declined, or the answer didn't parse).</summary>
    public class ScanUnreadableException(string message) : Exception(message);

    /// <summary>
    /// Reads food photos and descriptions with Claude: the photo (or the words) and an instruction go in, and structured output (a JSON schema)
    /// guarantees the answer's shape. Each call uses the user's own API key when they sent one, otherwise Anthropic:ApiKey
    /// (user-secrets locally; production has none, so users bring their own); Anthropic:Model picks the model (default
    /// claude-opus-5-5; claude-haiku-5-5 costs far less per scan). Server-side refusal fallback is on, so a rare safety decline is answered by another model in the same call.
    /// </summary>
    public class ClaudeFoodVision : IFoodVision
    {
        private const string SystemPrompt =
            "You read nutrition information for a food-logging app, from photos or from what people say they ate. People "
            + "take these photos in kitchens, stores, and restaurants, so expect glare, angles, and partial views. Report "
            + "what you can read or reasonably estimate; never invent a label you can't see.";

        private const string LabelInstructions =
            "Read the Nutrition Facts label in this photo. Report the values for one serving exactly as printed: the "
            + "serving size as written (for example \"2/3 cup (55 g)\"), calories, grams of protein, total "
            + "carbohydrate, total fat, dietary fiber, and total sugars, and milligrams of sodium. For name, use the product's name if it's visible on the package, otherwise an "
            + "empty string. If there's no readable nutrition label, set found to false, serving and name to empty "
            + "strings, and the numbers to 0.";

        private const string MealInstructions =
            "Identify each distinct food in this photo (for example: grilled chicken breast, white rice, broccoli) and "
            + "estimate its portion in grams and its nutrition for that portion: calories, grams of protein, "
            + "carbohydrate, fat, fiber, and sugar, and milligrams of sodium. Use realistic portion sizes based on the plate and utensils, and include cooking "
            + "fats and sauces you can see as their own items. If there's no food in the photo, return no items.";

        private const string DescriptionInstructions =
            "Above is what someone said they ate, in their own words (often spoken and transcribed, so expect filler words "
            + "and small transcription slips). List each distinct food or drink and estimate its portion in grams and its "
            + "nutrition for that portion: calories, grams of protein, carbohydrate, fat, fiber, and sugar, and milligrams of "
            + "sodium. Use the amounts they gave (\"two eggs\", \"a large latte\"); otherwise assume a typical portion. Name "
            + "each item plainly, with how it was prepared when they said so (for example: scrambled eggs, buttered toast). "
            + "If they didn't describe any food or drink, return no items.";

        private const string SearchInstructions =
            "Above is what someone typed into a food search: a food, a dish, a packaged product, or a restaurant item. "
            + "List 1 to 6 foods that match it, the best match first, then close variants (other sizes or styles). For "
            + "restaurant and brand items, look up the official nutrition on the chain's or brand's own site and prefer it "
            + "over other sites; otherwise estimate from typical recipes. Give each food's values for its stated serving: "
            + "the serving as the menu or label names it (for example \"1 bowl (510 g)\"), its weight in grams, calories, "
            + "grams of protein, carbohydrate, fat, fiber, and sugar, and milligrams of sodium. brand is the restaurant or "
            + "brand, or an empty string. source is the website the numbers came from (for example \"chipotle.com\"), or "
            + "\"estimate\". If what they typed isn't a food or drink, return no foods. When you have them, call report_foods "
            + "once with all of them.";

        private static readonly Dictionary<string, JsonElement> LabelSchema = Schema("""
            {"type": "object", "additionalProperties": false,
             "required": ["found", "name", "serving", "calories", "protein", "carbs", "fat", "fiber", "sugar", "sodium"],
             "properties": {"found": {"type": "boolean"}, "name": {"type": "string"}, "serving": {"type": "string"},
                            "calories": {"type": "number"}, "protein": {"type": "number"}, "carbs": {"type": "number"}, "fat": {"type": "number"},
                            "fiber": {"type": "number"}, "sugar": {"type": "number"}, "sodium": {"type": "number"}}}
            """);

        private static readonly Dictionary<string, JsonElement> MealSchema = Schema("""
            {"type": "object", "additionalProperties": false, "required": ["items"],
             "properties": {"items": {"type": "array", "items": {
               "type": "object", "additionalProperties": false,
               "required": ["name", "grams", "calories", "protein", "carbs", "fat", "fiber", "sugar", "sodium"],
               "properties": {"name": {"type": "string"}, "grams": {"type": "number"}, "calories": {"type": "number"},
                              "protein": {"type": "number"}, "carbs": {"type": "number"}, "fat": {"type": "number"},
                              "fiber": {"type": "number"}, "sugar": {"type": "number"}, "sodium": {"type": "number"}}}}}}
            """);

        private static readonly Dictionary<string, JsonElement> SearchSchema = Schema("""
            {"type": "object", "additionalProperties": false, "required": ["foods"],
             "properties": {"foods": {"type": "array", "items": {
               "type": "object", "additionalProperties": false,
               "required": ["name", "brand", "serving", "grams", "calories", "protein", "carbs", "fat", "fiber", "sugar", "sodium", "source"],
               "properties": {"name": {"type": "string"}, "brand": {"type": "string"}, "serving": {"type": "string"},
                              "grams": {"type": "number"}, "calories": {"type": "number"}, "protein": {"type": "number"},
                              "carbs": {"type": "number"}, "fat": {"type": "number"}, "fiber": {"type": "number"},
                              "sugar": {"type": "number"}, "sodium": {"type": "number"}, "source": {"type": "string"}}}}}}
            """);

        // AI search answers by calling this tool, not with structured output, which web search's cited results don't go
        // with. Strict, so its input always matches the schema.
        private static readonly BetaTool ReportFoods = new()
        {
            Name = "report_foods",
            Description = "Report the foods that match the search, each with its serving and nutrition.",
            InputSchema = InputSchema.FromRawUnchecked(SearchSchema), // as is: strict needs its "additionalProperties": false
            Strict = true,
        };

        // A turn the API paused mid-search (pause_turn) is sent back to carry on, this many times at most.
        private const int MaxResumes = 2;

        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

        // One connection pool for every call's client; the SDK times each request itself.
        private static readonly HttpClient SharedHttp = new() { Timeout = Timeout.InfiniteTimeSpan };

        private readonly string? _serverKey;
        private readonly HttpClient? _http;
        private readonly string _model;

        // `http` lets tests see the request and answer it; the app leaves it to the SDK.
        public ClaudeFoodVision(IConfiguration config, HttpClient? http = null)
        {
            _serverKey = config["Anthropic:ApiKey"] is { } key && !string.IsNullOrWhiteSpace(key) ? key : null;
            _http = http;
            _model = config["Anthropic:Model"] is { Length: > 0 } model ? model : "claude-opus-5-5";
        }

        public Task<LabelReading> ReadLabelAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken) =>
            AskAsync<LabelReading>(Image(jpeg), LabelInstructions, LabelSchema, "that photo", apiKey, cancellationToken);

        public Task<MealReading> ReadMealAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken) =>
            AskAsync<MealReading>(Image(jpeg), MealInstructions, MealSchema, "that photo", apiKey, cancellationToken);

        public Task<MealReading> ReadDescriptionAsync(string description, string? apiKey, CancellationToken cancellationToken) =>
            AskAsync<MealReading>(new BetaTextBlockParam { Text = description }, DescriptionInstructions, MealSchema, "that", apiKey, cancellationToken);

        // Searches the web (3 searches at most) for official nutrition, so a chain's bowl comes with the chain's numbers.
        public Task<FoodSearchReading> SearchFoodsAsync(string query, string? apiKey, CancellationToken cancellationToken) =>
            AskAsync<FoodSearchReading>(new BetaTextBlockParam { Text = query }, SearchInstructions, SearchSchema, "that", apiKey, cancellationToken, searchTheWeb: true);

        public Task CheckKeyAsync(string apiKey, CancellationToken cancellationToken) =>
            Client(apiKey).Models.List(cancellationToken: cancellationToken);

        // A client for one call, with the user's key if they sent one, else the server's (neither: not configured).
        private AnthropicClient Client(string? apiKey)
        {
            var key = apiKey ?? _serverKey ?? throw new ScanNotConfiguredException();
            return _http is null
                ? new AnthropicClient { ApiKey = key, HttpClient = SharedHttp }
                : new AnthropicClient { ApiKey = key, HttpClient = _http, MaxRetries = 0 };
        }

        private static BetaImageBlockParam Image(byte[] jpeg) =>
            new() { Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(jpeg), MediaType = MediaType.ImageJpeg } };

        // `food` (a photo, or the words) comes first, then the instructions for it. `what` names it in error messages.
        // With `searchTheWeb`, Claude may search the web (the API runs the searches; a turn it pauses is resent as it came,
        // to carry on) and answers by calling report_foods; otherwise it answers with structured output.
        private async Task<T> AskAsync<T>(BetaContentBlockParam food, string instructions, Dictionary<string, JsonElement> schema, string what,
            string? apiKey, CancellationToken cancellationToken, bool searchTheWeb = false)
        {
            var client = Client(apiKey);

            List<BetaMessageParam> messages =
            [
                new BetaMessageParam
                {
                    Role = Role.User,
                    Content = new List<BetaContentBlockParam>
                    {
                        food,
                        new BetaTextBlockParam { Text = instructions },
                    },
                },
            ];
            Container? container = null;
            BetaMessage response;
            for (var resumes = 0; ; resumes++)
            {
                var request = new MessageCreateParams
                {
                    Model = _model,
                    MaxTokens = 16000,
                    // A safety decline (very unlikely for food photos) is retried by a fallback model within this call.
                    Betas = ["server-side-fallback-2026-07-01"],
                    Fallbacks = new Default(), // "default": the API picks the fallback by refusal category
                    System = SystemPrompt,
                    // Reading a label or looking up a food is quick work: low effort keeps each scan fast and inexpensive.
                    OutputConfig = searchTheWeb
                        ? new BetaOutputConfig { Effort = Effort.Low }
                        : new BetaOutputConfig { Effort = Effort.Low, Format = new BetaJsonOutputFormat { Schema = schema } },
                    Messages = messages,
                };
                if (searchTheWeb)
                {
                    // Web search can filter results in a container; a resumed turn goes on in the same one.
                    request = request with
                    {
                        Tools = [new BetaToolUnion(new BetaWebSearchTool20260318 { MaxUses = 3 }), ReportFoods],
                        ToolChoice = new BetaToolChoiceAuto(),
                        Container = container,
                    };
                }
                response = await client.Beta.Messages.Create(request, cancellationToken);
                if (response.Container is { } live)
                {
                    container = live.ID;
                }
                if (response.StopReason != BetaStopReason.PauseTurn || resumes == MaxResumes)
                {
                    break;
                }
                messages.Add(new BetaMessageParam { Role = Role.Assistant, Content = response.Content.Select(b => new BetaContentBlockParam(b.Json)).ToList() });
            }

            if (response.StopReason == BetaStopReason.Refusal)
            {
                throw new ScanUnreadableException($"Couldn't read {what}. Try again, or add it another way.");
            }

            // A report_foods call cut off at max_tokens can still parse, so it isn't trusted. No call (a turn still paused,
            // or Claude answered in words) is unreadable too.
            var json = !searchTheWeb
                ? string.Concat(response.Content.Select(b => b.Value).OfType<BetaTextBlock>().Select(t => t.Text))
                : response.StopReason == BetaStopReason.MaxTokens ? ""
                : response.Content.Select(b => b.Value).OfType<BetaToolUseBlock>().LastOrDefault(t => t.Name == ReportFoods.Name) is { } report
                    ? JsonSerializer.Serialize(report.Input)
                    : "";
            try
            {
                return JsonSerializer.Deserialize<T>(json, Json) ?? throw new ScanUnreadableException($"Couldn't read {what}. Try again.");
            }
            catch (JsonException)
            {
                throw new ScanUnreadableException($"Couldn't read {what}. Try again."); // e.g. cut off at max_tokens
            }
        }

        private static Dictionary<string, JsonElement> Schema(string json) => JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(json)!;
    }
}
