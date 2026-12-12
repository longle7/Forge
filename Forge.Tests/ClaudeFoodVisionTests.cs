using System.Net;
using System.Text;
using System.Text.Json;
using Forge.Api.Services;
using Microsoft.Extensions.Configuration;

namespace Forge.Tests;

/// <summary>
/// The real Claude request, with Anthropic's API faked: what's sent (model, photo, schema, fallback) and how the
/// answer is read. No network, no key needed.
/// </summary>
public class ClaudeFoodVisionTests
{
    private static readonly byte[] Photo = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]; // the start of a JPEG

    private static IConfiguration Config(string? apiKey = "sk-ant-test") =>
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Anthropic:ApiKey"] = apiKey }).Build();

    // A Messages API answer: an (omitted) thinking block, then the structured output as text.
    private static string Answer(string json, string stopReason = "end_turn") =>
        Answer(stopReason, new { type = "thinking", thinking = "", signature = "sig" }, new { type = "text", text = json });

    private static string Answer(string stopReason, params object[] content) => JsonSerializer.Serialize(new
    {
        id = "msg_test",
        type = "message",
        role = "assistant",
        model = "claude-opus-5-5",
        content,
        stop_reason = stopReason,
        stop_sequence = (string?)null,
        usage = new { input_tokens = 1200, output_tokens = 80 },
    });

    [Fact]
    public async Task ReadLabel_SendsThePhotoWithTheSchemaAndFallback_AndReadsTheAnswer()
    {
        var api = new FakeAnthropic(Answer("""{"found":true,"name":"Rolled Oats","serving":"1/2 cup (40 g)","calories":150,"protein":5,"carbs":27,"fat":3,"fiber":4,"sugar":1,"sodium":0}"""));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        var label = await vision.ReadLabelAsync(Photo, null, CancellationToken.None);

        Assert.Equal(new LabelReading(true, "Rolled Oats", "1/2 cup (40 g)", 150, 5, 27, 3, 4, 1, 0), label);

        var request = JsonDocument.Parse(api.Body!).RootElement;
        Assert.Equal("claude-opus-5-5", request.GetProperty("model").GetString());
        Assert.Equal("default", request.GetProperty("fallbacks").GetString());
        Assert.Contains("server-side-fallback-2026-07-01", api.Betas);
        var output = request.GetProperty("output_config");
        Assert.Equal("low", output.GetProperty("effort").GetString());
        Assert.Equal("json_schema", output.GetProperty("format").GetProperty("type").GetString());
        Assert.False(request.TryGetProperty("tools", out _)); // no web search for a label
        Assert.False(output.GetProperty("format").GetProperty("schema").GetProperty("additionalProperties").GetBoolean());
        Assert.Contains("sodium", output.GetProperty("format").GetProperty("schema").GetProperty("required").EnumerateArray().Select(r => r.GetString()));
        var image = request.GetProperty("messages")[0].GetProperty("content")[0];
        Assert.Equal("image", image.GetProperty("type").GetString());
        Assert.Equal("image/jpeg", image.GetProperty("source").GetProperty("media_type").GetString());
        Assert.Equal(Convert.ToBase64String(Photo), image.GetProperty("source").GetProperty("data").GetString());
    }

    [Fact]
    public async Task ReadMeal_ReadsTheItems()
    {
        var api = new FakeAnthropic(Answer("""{"items":[{"name":"Grilled chicken breast","grams":150,"calories":248,"protein":46,"carbs":0,"fat":5.4},{"name":"White rice","grams":180,"calories":234,"protein":4.3,"carbs":51,"fat":0.5}]}"""));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        var meal = await vision.ReadMealAsync(Photo, null, CancellationToken.None);

        Assert.Equal(["Grilled chicken breast", "White rice"], meal.Items.Select(i => i.Name));
        Assert.Equal(150m, meal.Items[0].Grams);
    }

    [Fact]
    public async Task ReadDescription_SendsTheWordsInsteadOfAPhoto_WithTheMealSchema()
    {
        var api = new FakeAnthropic(Answer("""{"items":[{"name":"Scrambled eggs","grams":120,"calories":182,"protein":12.2,"carbs":1.9,"fat":13.6,"fiber":0,"sugar":1.6,"sodium":340}]}"""));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        var meal = await vision.ReadDescriptionAsync("two scrambled eggs", null, CancellationToken.None);

        Assert.Equal("Scrambled eggs", Assert.Single(meal.Items).Name);
        var request = JsonDocument.Parse(api.Body!).RootElement;
        var content = request.GetProperty("messages")[0].GetProperty("content");
        Assert.Equal(["text", "text"], content.EnumerateArray().Select(c => c.GetProperty("type").GetString()));
        Assert.Equal("two scrambled eggs", content[0].GetProperty("text").GetString());
        Assert.Contains("items", request.GetProperty("output_config").GetProperty("format").GetProperty("schema").GetProperty("required").EnumerateArray().Select(r => r.GetString()));
    }

    // AI search's answer: a report_foods call with the foods.
    private static readonly object Report = new
    {
        type = "tool_use",
        id = "toolu_1",
        name = "report_foods",
        input = JsonDocument.Parse("""{"foods":[{"name":"Big Mac","brand":"McDonald's","serving":"1 sandwich (219 g)","grams":219,"calories":590,"protein":25,"carbs":46,"fat":34,"fiber":3,"sugar":9,"sodium":1050,"source":"mcdonalds.com"}]}""").RootElement,
    };

    private static readonly object Search = new { type = "server_tool_use", id = "srvtoolu_1", name = "web_search", input = new { query = "big mac nutrition" } };

    [Fact]
    public async Task SearchFoods_OffersWebSearchAndReportFoods_AndReadsTheReport()
    {
        var api = new FakeAnthropic(Answer("tool_use",
            new { type = "text", text = "I'll look up McDonald's nutrition." },
            Search,
            new { type = "web_search_tool_result", tool_use_id = "srvtoolu_1", content = Array.Empty<object>() },
            Report));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        var reading = await vision.SearchFoodsAsync("big mac", null, CancellationToken.None);

        Assert.Equal(new SearchedFood("Big Mac", "McDonald's", "1 sandwich (219 g)", 219, 590, 25, 46, 34, 3, 9, 1050, "mcdonalds.com"), Assert.Single(reading.Foods));
        var request = JsonDocument.Parse(api.Body!).RootElement;
        var tools = request.GetProperty("tools");
        Assert.Equal(2, tools.GetArrayLength());
        Assert.Equal("web_search_20260318", tools[0].GetProperty("type").GetString());
        Assert.Equal(3, tools[0].GetProperty("max_uses").GetInt32());
        Assert.Equal("report_foods", tools[1].GetProperty("name").GetString());
        Assert.True(tools[1].GetProperty("strict").GetBoolean());
        var schema = tools[1].GetProperty("input_schema");
        Assert.Equal("object", schema.GetProperty("type").GetString());
        Assert.False(schema.GetProperty("additionalProperties").GetBoolean());
        Assert.Contains("source", schema.GetProperty("properties").GetProperty("foods").GetProperty("items").GetProperty("required").EnumerateArray().Select(r => r.GetString()));
        Assert.Equal("auto", request.GetProperty("tool_choice").GetProperty("type").GetString());
        Assert.Equal("default", request.GetProperty("fallbacks").GetString());
        Assert.Contains("server-side-fallback-2026-07-01", api.Betas);
        var output = request.GetProperty("output_config");
        Assert.Equal("low", output.GetProperty("effort").GetString());
        Assert.False(output.TryGetProperty("format", out _)); // the answer comes as report_foods' input instead
        var content = request.GetProperty("messages")[0].GetProperty("content");
        Assert.Equal("big mac", content[0].GetProperty("text").GetString());
        Assert.Contains("report_foods", content[1].GetProperty("text").GetString());
    }

    [Fact]
    public async Task SearchFoods_WhenTheApiPausesTheTurn_SendsItBackUnchangedToCarryOn()
    {
        var api = new FakeAnthropic(Answer("pause_turn", Search), Answer("tool_use", Report));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        var reading = await vision.SearchFoodsAsync("big mac", null, CancellationToken.None);

        Assert.Equal("Big Mac", Assert.Single(reading.Foods).Name);
        Assert.Equal(2, api.Bodies.Count);
        var messages = JsonDocument.Parse(api.Bodies[1]).RootElement.GetProperty("messages");
        Assert.Equal(["user", "assistant"], messages.EnumerateArray().Select(m => m.GetProperty("role").GetString()));
        var resent = Assert.Single(messages[1].GetProperty("content").EnumerateArray());
        Assert.Equal("server_tool_use", resent.GetProperty("type").GetString());
        Assert.Equal("srvtoolu_1", resent.GetProperty("id").GetString());
    }

    [Fact]
    public async Task SearchFoods_StillPausedAfterTwoResumes_IsUnreadable()
    {
        var paused = Answer("pause_turn", Search);
        var api = new FakeAnthropic(paused, paused, paused, Answer("tool_use", Report));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        await Assert.ThrowsAsync<ScanUnreadableException>(() => vision.SearchFoodsAsync("big mac", null, CancellationToken.None));
        Assert.Equal(3, api.Bodies.Count); // the first try and two resumes
    }

    [Fact]
    public async Task SearchFoods_WithoutAReportFoodsCall_OrCutOff_IsUnreadable()
    {
        var words = new ClaudeFoodVision(Config(), new HttpClient(new FakeAnthropic(Answer("end_turn", new { type = "text", text = """{"foods":[]}""" }))));
        var cutOff = new ClaudeFoodVision(Config(), new HttpClient(new FakeAnthropic(Answer("max_tokens", Report))));

        await Assert.ThrowsAsync<ScanUnreadableException>(() => words.SearchFoodsAsync("big mac", null, CancellationToken.None));
        await Assert.ThrowsAsync<ScanUnreadableException>(() => cutOff.SearchFoodsAsync("big mac", null, CancellationToken.None));
    }

    [Fact]
    public async Task ARefusal_OrAnUnreadableAnswer_IsUnreadable()
    {
        var refused = new ClaudeFoodVision(Config(), new HttpClient(new FakeAnthropic(Answer("", "refusal"))));
        var garbled = new ClaudeFoodVision(Config(), new HttpClient(new FakeAnthropic(Answer("""{"found":tr"""))));

        await Assert.ThrowsAsync<ScanUnreadableException>(() => refused.ReadLabelAsync(Photo, null, CancellationToken.None));
        await Assert.ThrowsAsync<ScanUnreadableException>(() => garbled.ReadLabelAsync(Photo, null, CancellationToken.None));
        await Assert.ThrowsAsync<ScanUnreadableException>(() => refused.SearchFoodsAsync("big mac", null, CancellationToken.None));
    }

    [Fact]
    public async Task WithoutAKey_ItIsNotConfigured()
    {
        var vision = new ClaudeFoodVision(Config(apiKey: ""));

        await Assert.ThrowsAsync<ScanNotConfiguredException>(() => vision.ReadLabelAsync(Photo, null, CancellationToken.None));
    }

    [Fact]
    public async Task TheUsersOwnKey_IsUsedForThatCall_AndTheServersOtherwise()
    {
        var api = new FakeAnthropic(Answer("""{"items":[]}"""));
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        await vision.ReadMealAsync(Photo, "sk-ant-users-own", CancellationToken.None);
        await vision.ReadMealAsync(Photo, null, CancellationToken.None);

        Assert.Equal(["sk-ant-users-own", "sk-ant-test"], api.Keys);
    }

    [Fact]
    public async Task WithOnlyTheUsersKey_ItStillWorks()
    {
        var api = new FakeAnthropic(Answer("""{"items":[]}"""));
        var vision = new ClaudeFoodVision(Config(apiKey: null), new HttpClient(api));

        await vision.ReadDescriptionAsync("an apple", "sk-ant-users-own", CancellationToken.None);

        Assert.Equal(["sk-ant-users-own"], api.Keys);
    }

    [Fact]
    public async Task CheckKey_ListsTheModelsWithThatKey_AndARejectedKeyThrows()
    {
        var api = new FakeAnthropic("""{"data":[],"has_more":false,"first_id":null,"last_id":null}""");
        var vision = new ClaudeFoodVision(Config(), new HttpClient(api));

        await vision.CheckKeyAsync("sk-ant-users-own", CancellationToken.None);

        Assert.Equal(["sk-ant-users-own"], api.Keys);
        Assert.EndsWith("/v1/models", api.Paths.Single());
        var rejecting = new ClaudeFoodVision(Config(), new HttpClient(new FakeAnthropic(HttpStatusCode.Unauthorized, Error("authentication_error", "invalid x-api-key"))));
        await Assert.ThrowsAsync<Anthropic.Exceptions.AnthropicUnauthorizedException>(() => rejecting.CheckKeyAsync("sk-ant-wrong", CancellationToken.None));
    }

    // An Anthropic API error answer.
    internal static string Error(string type, string message) =>
        JsonSerializer.Serialize(new { type = "error", error = new { type, message } });

    // Answers each request with the next of `answers` (with `status`), the last one again once they run out.
    internal class FakeAnthropic(HttpStatusCode status, params string[] answers) : HttpMessageHandler
    {
        public FakeAnthropic(params string[] answers) : this(HttpStatusCode.OK, answers) { }

        public List<string> Bodies { get; } = [];
        public string? Body => Bodies.LastOrDefault();
        public List<string> Betas { get; } = [];
        public List<string> Keys { get; } = []; // each request's x-api-key
        public List<string> Paths { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Bodies.Add(request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken));
            Paths.Add(request.RequestUri!.AbsolutePath);
            Keys.AddRange(request.Headers.TryGetValues("x-api-key", out var keys) ? keys : []);
            var answer = answers[Math.Min(Bodies.Count, answers.Length) - 1];
            if (request.Headers.TryGetValues("anthropic-beta", out var betas))
                Betas.AddRange(betas.SelectMany(b => b.Split(',', StringSplitOptions.TrimEntries)));
            return new HttpResponseMessage(status) { Content = new StringContent(answer, Encoding.UTF8, "application/json") };
        }
    }
}
