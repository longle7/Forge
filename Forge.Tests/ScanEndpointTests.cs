using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Forge.Api.Controllers;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using static Forge.Tests.ClaudeFoodVisionTests;

namespace Forge.Tests;

/// <summary>/scan with the photo reader faked: what the app gets back, the daily caps, what's counted, and the user's own key.</summary>
public class ScanEndpointTests : IDisposable
{
    private readonly FakeVision _vision = new();
    private readonly WebApplicationFactory<Program> _factory;

    public ScanEndpointTests()
    {
        TestDb.CreateClean().Dispose();
        _factory = Factory(_vision);
    }

    public void Dispose() => _factory.Dispose();

    private static WebApplicationFactory<Program> Factory(IFoodVision? vision, int perUser = 3, int global = 5) =>
        TestDb.Factory().WithWebHostBuilder(b =>
        {
            b.UseSetting("Scan:PerUserDaily", perUser.ToString());
            b.UseSetting("Scan:GlobalDaily", global.ToString());
            b.UseSetting("Anthropic:ApiKey", ""); // never a real key in tests, even if user-secrets has one
            if (vision is not null) b.ConfigureTestServices(s => s.AddSingleton(vision));
        });

    private static MultipartFormDataContent Photo(string contentType = "image/jpeg")
    {
        var image = new ByteArrayContent([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]);
        image.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        return new MultipartFormDataContent { { image, "image", "photo.jpg" } };
    }

    [Fact]
    public async Task Label_ReturnsOneServing_Tidied()
    {
        _vision.Label = new LabelReading(true, " Rolled Oats ", "1/2 cup (40 g)", 150.4m, 5.04m, 27m, 3m);
        using var alice = _factory.ClientFor("alice");

        var response = await alice.PostAsync("/scan/label", Photo());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(new ScannedFood("Rolled Oats", "1/2 cup (40 g)", 150m, 5m, 27m, 3m), await response.Content.ReadFromJsonAsync<ScannedFood>());
    }

    [Fact]
    public async Task Label_WithNoLabelInThePhoto_Returns422_ButCounts()
    {
        _vision.Label = new LabelReading(false, "", "", 0, 0, 0, 0);
        using var alice = _factory.ClientFor("alice");

        var response = await alice.PostAsync("/scan/label", Photo());

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Contains("nutrition label", await response.Content.ReadAsStringAsync());
        using var db = TestDb.Open();
        Assert.Equal(1, db.ScanUsage.Single(u => u.UserId == "alice").Count); // Claude answered, so it cost
    }

    [Fact]
    public async Task Meal_ReturnsEachFoodWithItsPortion()
    {
        _vision.Meal = new MealReading([new("Grilled chicken breast", 150, 248, 46, 0, 5.4m), new("White rice", 180.4m, 234, 4.3m, 51, 0.5m), new(" ", 10, 5, 0, 1, 0)]);
        using var alice = _factory.ClientFor("alice");

        var foods = await (await alice.PostAsync("/scan/meal", Photo())).Content.ReadFromJsonAsync<List<ScannedFood>>();

        Assert.Equal(
            [new("Grilled chicken breast", "150 g", 248m, 46m, 0m, 5.4m), new("White rice", "180 g", 234m, 4.3m, 51m, 0.5m)],
            foods);
    }

    [Fact]
    public async Task Meal_WithNoFood_Returns422()
    {
        _vision.Meal = new MealReading([]);
        using var alice = _factory.ClientFor("alice");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await alice.PostAsync("/scan/meal", Photo())).StatusCode);
    }

    [Fact]
    public async Task Describe_ReturnsEachFood_AndCountsAsAScan()
    {
        _vision.Meal = new MealReading([new("Scrambled eggs", 120, 182, 12.2m, 1.9m, 13.6m), new("Buttered toast", 40.4m, 140, 3.5m, 17, 6.6m)]);
        using var alice = _factory.ClientFor("alice");

        var response = await alice.PostAsJsonAsync("/scan/describe", new { text = "  two scrambled eggs and a slice of buttered toast " });

        Assert.Equal(
            [new("Scrambled eggs", "120 g", 182m, 12.2m, 1.9m, 13.6m), new("Buttered toast", "40 g", 140m, 3.5m, 17m, 6.6m)],
            await response.Content.ReadFromJsonAsync<List<ScannedFood>>());
        Assert.Equal("two scrambled eggs and a slice of buttered toast", _vision.Description);
        using var db = TestDb.Open();
        Assert.Equal(1, db.ScanUsage.Single().Count); // it costs a Claude call like a photo, so it shares the daily cap
    }

    [Fact]
    public async Task Describe_WithNoFood_Returns422_AndBlankOrHugeText_400()
    {
        _vision.Meal = new MealReading([]);
        using var alice = _factory.ClientFor("alice");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await alice.PostAsJsonAsync("/scan/describe", new { text = "what's the weather" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/scan/describe", new { text = "   " })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/scan/describe", new { text = new string('a', 1001) })).StatusCode);
        Assert.Equal(1, _vision.Calls); // only the first reached Claude
    }

    [Fact]
    public async Task Search_ReturnsAiFoods_AsSearchResults_DroppingBadOnes_AndCountsAsAScan()
    {
        _vision.Search = new FoodSearchReading(
        [
            new(" Chicken Burrito Bowl ", "CHIPOTLE", "1 bowl (510 g)", 510.4m, 650.4m, 51.04m, 64, 22.5m, 12, 5, 1810.6m, "chipotle.com"),
            new("Chicken Bowl, light rice", "", "", 400, 500, 45, 40, 18, null, null, null, "estimate"),
            new(" ", "", "1 bowl", 400, 500, 45, 40, 18, null, null, null, "estimate"), // no name
            new("Mystery bowl", "", "1 bowl", 400, 500, -1, 40, 18, null, null, null, "estimate"), // negative protein
            new("Family tray", "", "1 tray", 4000, 9000, 300, 900, 400, null, null, null, "estimate"), // more than one serving could be
        ]);
        using var alice = _factory.ClientFor("alice");

        var response = await alice.PostAsJsonAsync("/scan/search", new { query = "  chipotle chicken bowl " });

        Assert.Equal(
            [
                new("Chicken Burrito Bowl", "Chipotle", "1 bowl (510 g)", 650m, 51m, 64m, 22.5m, 12m, 5m, 1811m, Grams: 510.4m, Ai: true, Source: "chipotle.com"),
                new("Chicken Bowl, light rice", null, "400 g", 500m, 45m, 40m, 18m, Grams: 400m, Ai: true, Source: "estimate"),
            ],
            await response.Content.ReadFromJsonAsync<List<FoodResult>>());
        Assert.Equal("chipotle chicken bowl", _vision.Query);
        using var db = TestDb.Open();
        Assert.Equal(1, db.ScanUsage.Single().Count); // a Claude call like a scan, so it shares the daily caps
    }

    [Fact]
    public async Task Search_CutsWordyAnswers_ToWhatAFoodLogEntryHolds()
    {
        _vision.Search = new FoodSearchReading([new(new string('n', 250), new string('b', 150), new string('s', 150), 100, 100, 1, 1, 1, null, null, null, new string('w', 150))]);
        using var alice = _factory.ClientFor("alice");

        var food = Assert.Single((await (await alice.PostAsJsonAsync("/scan/search", new { query = "something wordy" })).Content.ReadFromJsonAsync<List<FoodResult>>())!);

        Assert.Equal((200, 100, 100, 100), (food.Name.Length, food.Serving.Length, food.Brand!.Length, food.Source!.Length));
        // So it logs.
        var logged = await alice.PutAsJsonAsync($"/food-log/{Guid.NewGuid()}", new { date = "2026-12-12", meal = "lunch", name = food.Name, serving = food.Serving, servings = 1, calories = food.Calories, protein = food.Protein, carbs = food.Carbs, fat = food.Fat });
        Assert.True(logged.IsSuccessStatusCode);
    }

    [Fact]
    public async Task Search_FindingNothing_Returns422_ButCounts_AndAOneLetterQuery_400()
    {
        _vision.Search = new FoodSearchReading([]);
        using var alice = _factory.ClientFor("alice");

        var nothing = await alice.PostAsJsonAsync("/scan/search", new { query = "asdfgh" });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, nothing.StatusCode);
        Assert.Contains("Couldn't find that food", await nothing.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/scan/search", new { query = "a" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/scan/search", new { query = new string('a', 101) })).StatusCode);
        Assert.Equal(1, _vision.Calls);
        using var db = TestDb.Open();
        Assert.Equal(1, db.ScanUsage.Single().Count);
    }

    [Fact]
    public async Task EachUser_HasADailyCap_AndEveryoneTogetherToo()
    {
        using var alice = _factory.ClientFor("alice");
        using var bob = _factory.ClientFor("bob");
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.OK, (await alice.PostAsync("/scan/label", Photo())).StatusCode);

        var limited = await alice.PostAsync("/scan/label", Photo());

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Contains("today's 3 scans", await limited.Content.ReadAsStringAsync());

        // 5 a day for everyone: alice's 3, then bob's 2, then nobody.
        Assert.Equal(HttpStatusCode.OK, (await bob.PostAsync("/scan/meal", Photo())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await bob.PostAsync("/scan/meal", Photo())).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await bob.PostAsync("/scan/meal", Photo())).StatusCode);
        Assert.Equal(5, _vision.Calls); // the capped requests never reached Claude
    }

    [Fact]
    public async Task WithoutAKey_Returns503_AndDoesntCount()
    {
        using var factory = Factory(vision: null); // the real reader, with no key
        using var alice = factory.ClientFor("alice");

        var response = await alice.PostAsync("/scan/label", Photo());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("Add your Claude API key in Settings", await response.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await alice.PostAsJsonAsync("/scan/search", new { query = "big mac" })).StatusCode);
        using var db = TestDb.Open();
        Assert.Empty(db.ScanUsage);
    }

    private const string OwnKey = "sk-ant-users-own-key";

    private static HttpClient WithOwnKey(HttpClient client)
    {
        client.DefaultRequestHeaders.Add("X-Anthropic-Key", OwnKey);
        return client;
    }

    [Fact]
    public async Task WithTheUsersOwnKey_TheCapsDontApply_NothingsCounted_AndTheKeyIsPassedOn()
    {
        using var alice = WithOwnKey(_factory.ClientFor("alice"));

        for (var i = 0; i < 6; i++) // past both caps (3 for alice, 5 for everyone)
            Assert.Equal(HttpStatusCode.OK, (await alice.PostAsync("/scan/label", Photo())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await alice.PostAsJsonAsync("/scan/search", new { query = "big mac" })).StatusCode);

        Assert.Equal(7, _vision.Calls);
        Assert.All(_vision.Keys, k => Assert.Equal(OwnKey, k));
        using var db = TestDb.Open();
        Assert.Empty(db.ScanUsage);
    }

    // The real reader with Anthropic answering `status` and `answer`, and no server key.
    private static WebApplicationFactory<Program> RealReader(HttpStatusCode status, string answer) =>
        Factory(new ClaudeFoodVision(new ConfigurationBuilder().Build(), new HttpClient(new FakeAnthropic(status, answer))));

    [Fact]
    public async Task ARejectedOwnKey_Returns422_SayingSo_WithoutEchoingTheKey()
    {
        using var factory = RealReader(HttpStatusCode.Unauthorized, Error("authentication_error", "invalid x-api-key"));
        using var alice = WithOwnKey(factory.ClientFor("alice"));

        var response = await alice.PostAsync("/scan/meal", Photo());

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Contains("Your Claude API key was rejected", body);
        Assert.DoesNotContain(OwnKey, body);
        using var db = TestDb.Open();
        Assert.Empty(db.ScanUsage);
    }

    [Fact]
    public async Task AnOwnKeyOutOfCredits_Returns422_SayingSo()
    {
        using var factory = RealReader(HttpStatusCode.BadRequest,
            Error("invalid_request_error", "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."));
        using var alice = WithOwnKey(factory.ClientFor("alice"));

        var response = await alice.PostAsJsonAsync("/scan/describe", new { text = "two eggs" });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Contains("out of credits", body);
        Assert.DoesNotContain(OwnKey, body);
    }

    [Fact]
    public async Task KeyCheck_Returns204ForAGoodKey_422ForARejectedOne_400WithoutOne_AndCountsNothing()
    {
        using var good = RealReader(HttpStatusCode.OK, """{"data":[],"has_more":false,"first_id":null,"last_id":null}""");
        using var bad = RealReader(HttpStatusCode.Unauthorized, Error("authentication_error", "invalid x-api-key"));

        Assert.Equal(HttpStatusCode.NoContent, (await WithOwnKey(good.ClientFor("alice")).PostAsync("/scan/key-check", null)).StatusCode);
        var rejected = await WithOwnKey(bad.ClientFor("alice")).PostAsync("/scan/key-check", null);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, rejected.StatusCode);
        var body = await rejected.Content.ReadAsStringAsync();
        Assert.Contains("Your Claude API key was rejected", body);
        Assert.DoesNotContain(OwnKey, body);
        Assert.Equal(HttpStatusCode.BadRequest, (await good.ClientFor("alice").PostAsync("/scan/key-check", null)).StatusCode);
        using var db = TestDb.Open();
        Assert.Empty(db.ScanUsage);
    }

    [Fact]
    public async Task NotAPhoto_OrNoUser_Returns400()
    {
        using var alice = _factory.ClientFor("alice");
        using var anonymous = _factory.CreateClient();

        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsync("/scan/label", Photo("text/plain"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsync("/scan/label", new MultipartFormDataContent())).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anonymous.PostAsync("/scan/label", Photo())).StatusCode);
        Assert.Equal(0, _vision.Calls);
    }

    // Used by FoodsEndpointTests too, to log an AI search's food.
    internal class FakeVision : IFoodVision
    {
        public LabelReading Label { get; set; } = new(true, "Oats", "1/2 cup (40 g)", 150, 5, 27, 3);
        public MealReading Meal { get; set; } = new([new("Apple", 180, 95, 0.5m, 25, 0.3m)]);
        public int Calls => Keys.Count;
        public List<string?> Keys { get; } = []; // each call's user key

        public Task<LabelReading> ReadLabelAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken)
        {
            Keys.Add(apiKey);
            return Task.FromResult(Label);
        }

        public Task<MealReading> ReadMealAsync(byte[] jpeg, string? apiKey, CancellationToken cancellationToken)
        {
            Keys.Add(apiKey);
            return Task.FromResult(Meal);
        }

        public string? Description { get; private set; }

        public Task<MealReading> ReadDescriptionAsync(string description, string? apiKey, CancellationToken cancellationToken)
        {
            Keys.Add(apiKey);
            Description = description;
            return Task.FromResult(Meal);
        }

        public FoodSearchReading Search { get; set; } = new([new("Big Mac", "McDonald's", "1 sandwich (219 g)", 219, 590, 25, 46, 34, 3, 9, 1050, "mcdonalds.com")]);
        public string? Query { get; private set; }

        public Task<FoodSearchReading> SearchFoodsAsync(string query, string? apiKey, CancellationToken cancellationToken)
        {
            Keys.Add(apiKey);
            Query = query;
            return Task.FromResult(Search);
        }

        public Task CheckKeyAsync(string apiKey, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
