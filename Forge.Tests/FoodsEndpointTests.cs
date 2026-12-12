using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Forge.Api.Domain;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Forge.Tests;

/// <summary>
/// /foods with USDA and Open Food Facts faked: how their answers become per-serving foods in one ranked list, what
/// happens when one or both are down, and Forge's own catalog of the foods people logged.
/// </summary>
public class FoodsEndpointTests
{
    public FoodsEndpointTests() => TestDb.CreateClean().Dispose(); // an empty catalog

    // Trimmed from a real FoodData Central search: a branded food (values per 100 g, with a label serving) and a
    // Foundation food (per 100 g, energy only by Atwater factors), plus one with no calories to skip.
    private const string UsdaAnswer = """
        { "foods": [
          { "description": "GREEK YOGURT, PLAIN", "dataType": "Branded", "brandOwner": "FAGE USA DAIRY INDUSTRY",
            "servingSize": 170, "servingSizeUnit": "g", "householdServingFullText": "6 ONZ | ABOUT",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 59 },
                               { "nutrientNumber": "203", "unitName": "G", "value": 10.3 },
                               { "nutrientNumber": "205", "unitName": "G", "value": 3.6 },
                               { "nutrientNumber": "204", "unitName": "G", "value": 0.4 },
                               { "nutrientNumber": "269", "unitName": "G", "value": 3.2 },
                               { "nutrientNumber": "307", "unitName": "MG", "value": 36 } ] },
          { "fdcId": 2646170, "description": "Chicken, breast, boneless, skinless, raw", "dataType": "Foundation",
            "foodNutrients": [ { "nutrientNumber": "268", "unitName": "KJ", "value": 500 },
                               { "nutrientNumber": "957", "unitName": "KCAL", "value": 120 },
                               { "nutrientNumber": "203", "unitName": "G", "value": 22.5 },
                               { "nutrientNumber": "204", "unitName": "G", "value": 1.93 } ] },
          { "fdcId": 171515, "description": "Chicken breast tenders, breaded, uncooked", "dataType": "SR Legacy",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 200 } ] },
          { "fdcId": 171474, "description": "Chicken, breast, roasted", "dataType": "SR Legacy",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 100 } ] },
          { "description": "Water", "dataType": "SR Legacy", "foodNutrients": [] }
        ] }
        """;

    // The generic foods' household portions (GET /foods?fdcIds=...), first by sequenceNumber, as USDA lists them.
    private const string UsdaPortions = """
        [ { "fdcId": 2646170, "foodPortions": [ { "amount": 1, "gramWeight": 114, "sequenceNumber": 1, "measureUnit": { "name": "RACC" } } ] },
          { "fdcId": 171515, "foodPortions": [
              { "amount": 1, "gramWeight": 15, "modifier": "piece", "sequenceNumber": 2, "measureUnit": { "name": "undetermined" } },
              { "amount": 3, "gramWeight": 85, "modifier": "oz", "sequenceNumber": 1, "measureUnit": { "name": "undetermined" } } ] },
          { "fdcId": 171474, "foodPortions": [
              { "amount": 0.5, "gramWeight": 87, "modifier": "breast, bone removed (yield from 1 lb ready-to-cook chicken)",
                "sequenceNumber": 1, "measureUnit": { "name": "undetermined" } } ] } ]
        """;

    // USDA answers with `body`; Open Food Facts with `offBody`, which by default finds nothing. Without `everydayFoods`,
    // there are none, so these tests see only what USDA and Open Food Facts send.
    private static WebApplicationFactory<Program> FactoryAnswering(HttpStatusCode status, string body, List<UsdaRequest>? requests = null,
        string portions = UsdaPortions, string? anyWordBody = null,
        HttpStatusCode offStatus = HttpStatusCode.OK, string offBody = "{}", List<HttpRequestMessage>? offRequests = null,
        Task? portionsReady = null, bool everydayFoods = false) =>
        TestDb.Factory().WithWebHostBuilder(b => b.ConfigureTestServices(services =>
        {
            services.AddHttpClient<UsdaClient>().ConfigurePrimaryHttpMessageHandler(() => new FakeUsda(status, body, requests ?? [], portions, anyWordBody, portionsReady));
            services.AddHttpClient<OpenFoodFactsClient>().ConfigurePrimaryHttpMessageHandler(() => new FakeOff(offStatus, offBody, offRequests ?? []));
            services.AddSingleton(everydayFoods ? CommonFoods.Load() : new CommonFoods([]));
        }));

    [Fact]
    public async Task Search_NormalizesToOneServing_AndCachesTheAnswer()
    {
        var requests = new List<UsdaRequest>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, requests);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yogurt");

        Assert.Equal(
            [
                // The best match first (see FoodRanking). A label serving, tidied. No fiber listed: unknown, not zero.
                // Branded: not verified.
                new("Greek Yogurt, Plain", "Fage Usa Dairy Industry", "6 oz (170 g)", 100m, 17.5m, 6.1m, 0.7m, null, 5.4m, 61m, Grams: 170m),
                // Generic foods, each per its first household portion, with USDA's measuring note left out. USDA measured
                // them: verified.
                new("Chicken, breast, roasted", null, "0.5 breast, bone removed (87 g)", 87m, 0m, 0m, 0m, Verified: true, Grams: 87m),
                new("Chicken, breast, boneless, skinless, raw", null, "1 serving (114 g)", 137m, 25.6m, 0m, 2.2m, Verified: true, Grams: 114m),
                new("Chicken breast tenders, breaded, uncooked", null, "3 oz (85 g)", 170m, 0m, 0m, 0m, Verified: true, Grams: 85m),
            ],
            foods!.Select(f => f with { Portions = null })); // a list compares by reference; Search_KeepsEveryPortion checks them
        // A POST with the search in its body (USDA sporadically turns the same GET away).
        var search = requests.First();
        Assert.Equal(HttpMethod.Post, search.Method);
        Assert.Contains("""
            "query":"greek yogurt","pageSize":200,"dataType":["Foundation","SR Legacy","Survey (FNDDS)","Branded"],"requireAllWords":true
            """, search.Body);
        Assert.Contains("api_key=DEMO_KEY", search.Uri.Query); // no key configured
        Assert.Contains("fdcIds=171474,2646170,171515", Uri.UnescapeDataString(requests.Last().Uri.Query)); // in the order search shows them
        Assert.Equal(2, requests.Count);

        await client.GetAsync("/foods?q=Greek%20Yogurt%20"); // same search, other case and spacing
        Assert.Equal(2, requests.Count);
    }

    [Fact]
    public async Task Search_DoesntWaitForSlowPortions_AndHasThemOnceTheyCome()
    {
        var ready = new TaskCompletionSource();
        var wait = UsdaClient.PortionsWait;
        UsdaClient.PortionsWait = TimeSpan.FromMilliseconds(50);
        try
        {
            using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, portionsReady: ready.Task);
            using var client = factory.CreateClient();
            async Task<string> RoastedChickenServing() =>
                (await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken%20breast"))!.Single(f => f.Name == "Chicken, breast, roasted").Serving;

            Assert.Equal("100 g", await RoastedChickenServing()); // USDA hasn't sent the portions yet

            ready.SetResult();
            await Task.Delay(200);
            Assert.Equal("0.5 breast, bone removed (87 g)", await RoastedChickenServing());
        }
        finally
        {
            UsdaClient.PortionsWait = wait;
        }
    }

    [Theory]
    [InlineData("greek", "Yogurt, Greek, plain, nonfat", "SMART SOUP, Greek Minestrone")] // the searched word sooner
    [InlineData("egg", "Egg, whole, raw, fresh", "Egg substitute, powder")] // the plain food
    [InlineData("banana", "Bananas, raw", "Banana peppers, raw")] // a plural is still the plain food
    [InlineData("egg", "Egg, white, raw, fresh", "Egg, white, dried")] // an everyday form
    [InlineData("chicken", "Chicken, ground, raw", "Chicken, meatless")]
    [InlineData("egg powder", "Egg, whole, dried, powder", "Egg, whole, raw")] // unless that's what was searched for
    public void Ranking_PutsTheLikelierFoodFirst(string query, string better, string worse) =>
        Assert.True(FoodRanking.Score(query, Generic(better)).CompareTo(FoodRanking.Score(query, Generic(worse))) > 0);

    private static FoodResult Generic(string name) => new(name, null, "100 g", 0m, 0m, 0m, 0m, Generic: true);

    [Fact]
    public async Task Search_KeepsEveryPortion_ItsServingFirst()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken");

        var tenders = foods!.Single(f => f.Name == "Chicken breast tenders, breaded, uncooked");
        Assert.Equal(85m, tenders.Grams);
        Assert.Equal([new FoodPortion("3 oz", 85m), new FoodPortion("1 piece", 15m)], tenders.Portions!);
        Assert.Null(foods!.Single(f => f.Name == "Greek Yogurt, Plain").Portions); // a label has only its serving
    }

    // Trimmed from a real survey (FNDDS) food: a dish as eaten, its portions named whole, with a USDA code as modifier
    // and no amount.
    private const string UsdaSurveyAnswer = """
        { "foods": [
          { "fdcId": 2708321, "description": "Burrito with chicken", "dataType": "Survey (FNDDS)",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 190 },
                               { "nutrientNumber": "203", "unitName": "G", "value": 10 } ] }
        ] }
        """;

    private const string UsdaSurveyPortions = """
        [ { "fdcId": 2708321, "foodPortions": [
            { "gramWeight": 219, "modifier": "90000", "portionDescription": "Quantity not specified", "sequenceNumber": 2, "measureUnit": { "name": "undetermined" } },
            { "gramWeight": 180, "modifier": "10205", "portionDescription": "1 small burrito", "sequenceNumber": 1, "measureUnit": { "name": "undetermined" } } ] } ]
        """;

    [Fact]
    public async Task Search_FindsSurveyDishes_WithTheirPortions_Verified()
    {
        var requests = new List<UsdaRequest>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaSurveyAnswer, requests, portions: UsdaSurveyPortions);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken%20burrito");

        var burrito = Assert.Single(foods!);
        Assert.Equal(new FoodResult("Burrito with chicken", null, "1 small burrito (180 g)", 342m, 18m, 0m, 0m, Verified: true, Grams: 180m),
            burrito with { Portions = null });
        Assert.Equal([new FoodPortion("1 small burrito", 180m), new FoodPortion("1 serving", 219m)], burrito.Portions!);
    }

    [Fact]
    public async Task Search_FindingNothingWithEveryWord_AsksForAnyWord()
    {
        var requests = new List<UsdaRequest>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", requests, anyWordBody: UsdaAnswer);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yoghurt");

        Assert.Equal(4, foods!.Count);
        Assert.Contains("\"requireAllWords\":false", requests[1].Body);
    }

    [Fact]
    public async Task Search_WhenPortionsFail_StaysPer100Grams()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, portions: "not json");
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken");

        var chicken = foods!.Single(f => f.Name == "Chicken, breast, boneless, skinless, raw");
        Assert.Equal(("100 g", 100m), (chicken.Serving, chicken.Grams));
    }

    // Trimmed from a real search.openfoodfacts.org answer: nutriments per 100 g, a serving in grams, and brands as tags.
    // A copy of a USDA food, one with no name, and one with no calories are dropped.
    private const string OffAnswer = """
        { "hits": [
          { "product_name": "Chicken breast", "brands": ["xx:kirkland"], "serving_size": "4 ounces (112 grams)", "serving_quantity": 112,
            "nutriments": { "energy-kcal_100g": 98.2, "proteins_100g": 21.4, "carbohydrates_100g": 0, "fat_100g": 0.893,
                            "fiber_100g": 0, "sugars_100g": 0, "sodium_100g": 0.067 } },
          { "product_name": "Chicken breast tenders, breaded", "brands": ["xx:tyson"], "nutriments": { "energy-kcal_100g": 250 } },
          { "product_name": "CHICKEN, BREAST, ROASTED", "nutriments": { "energy-kcal_100g": 150 } },
          { "product_name": "", "nutriments": { "energy-kcal_100g": 100 } },
          { "product_name": "Chicken Breast Kiev", "brands": ["xx:Steggles"], "nutriments": {} }
        ] }
        """;

    [Fact]
    public async Task Search_MergesUsdaAndOpenFoodFacts_BestNameMatchFirst()
    {
        var offRequests = new List<HttpRequestMessage>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, offBody: OffAnswer, offRequests: offRequests);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken%20breast");

        // Names with every word first: USDA's generic foods, then branded ones, the whole name before one starting with
        // it. USDA's generic roasted chicken stands in for OFF's copy of it.
        Assert.Equal(
            [
                "Chicken, breast, roasted", "Chicken, breast, boneless, skinless, raw", "Chicken breast tenders, breaded, uncooked",
                "Chicken breast", "Chicken breast tenders, breaded",
                "Greek Yogurt, Plain",
            ],
            foods!.Select(f => f.Name));
        Assert.Equal("0.5 breast, bone removed (87 g)", foods[0].Serving);
        Assert.Equal(new FoodResult("Chicken breast", "Kirkland", "4 ounces (112 grams)", 110m, 24m, 0m, 1m, 0m, 0m, 75m, Grams: 112m), foods[3]); // OFF: not verified
        var off = Assert.Single(offRequests);
        Assert.Equal("search.openfoodfacts.org", off.RequestUri!.Host);
        Assert.Contains("q=chicken%20breast", off.RequestUri.Query);
        Assert.Equal("Forge/1.0", off.Headers.UserAgent.ToString()); // OFF asks apps to name themselves
    }

    [Fact]
    public async Task Search_ListsOpenFoodFactsProductsSoldInTheUsFirst_AmongEqualMatches()
    {
        var offRequests = new List<HttpRequestMessage>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", offRequests: offRequests, offBody: """
            { "hits": [
              { "product_name": "Peanut butter", "brands": ["xx:calve"], "countries_tags": ["en:netherlands"], "nutriments": { "energy-kcal_100g": 600 } },
              { "product_name": "Peanut butter", "brands": ["xx:jif"], "countries_tags": ["en:canada", "en:united-states"], "nutriments": { "energy-kcal_100g": 590 } },
              { "product_name": "Peanut butter", "brands": ["xx:skippy"], "countries_tags": ["en:united-states"], "nutriments": { "energy-kcal_100g": 590 } },
              { "product_name": "Peanut butter", "brands": ["xx:duerrs"], "nutriments": { "energy-kcal_100g": 600 } }
            ] }
            """);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=peanut%20butter");

        Assert.Equal(["Jif", "Skippy", "Calve", "Duerrs"], foods!.Select(f => f.Brand)); // otherwise in OFF's order
        Assert.Contains("countries_tags", offRequests.Single().RequestUri!.Query);
    }

    [Theory]
    [InlineData("chicken breast", "Chicken, breast, roasted", true)]
    [InlineData("breast chicken", "Chicken, breast, roasted", true)]
    [InlineData("chick", "Chicken, breast, roasted", true)] // still typing
    [InlineData("chic breast", "Chicken, breast, roasted", false)] // only the last word can be half typed
    [InlineData("chicken breast", "Chicken thigh", false)]
    public void Ranking_NeedsEveryWordInAnyOrder_TheLastMaybeHalfTyped(string query, string name, bool everyWord) =>
        Assert.Equal(everyWord, FoodRanking.Score(query, new FoodResult(name, null, "100 g", 0m, 0m, 0m, 0m)).EveryWord);

    [Fact]
    public async Task Search_WhenUsdaIsDown_StillFindsOpenFoodFactsFoods()
    {
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}",
            offBody: """{ "hits": [ { "product_name": "Oat Bran", "nutriments": { "energy-kcal_100g": 246, "proteins_100g": 17.3 } } ] }""");
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=oat%20bran");

        // No serving on the label: per 100 g. Fiber, sugar, and sodium not listed: unknown.
        Assert.Equal(new FoodResult("Oat Bran", null, "100 g", 246m, 17.3m, 0m, 0m, Grams: 100m), Assert.Single(foods!));
    }

    [Fact]
    public async Task Search_WhenBothAreDown_Returns503WithAMessage()
    {
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}", offStatus: HttpStatusCode.ServiceUnavailable);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/foods?q=oats");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("Quick Add", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Search_NeedsTwoLetters()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer);
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/foods?q=a")).StatusCode);
    }

    // USDA's generic banana (the everyday Banana's own food, 173944) and a branded banana snack.
    private const string UsdaBananaAnswer = """
        { "foods": [
          { "fdcId": 173944, "description": "Bananas, raw", "dataType": "SR Legacy",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 89 } ] },
          { "description": "BANANA CHIPS", "dataType": "Branded", "brandOwner": "SNACKS INC", "servingSize": 30, "servingSizeUnit": "g",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 520 } ] }
        ] }
        """;

    [Fact]
    public async Task Search_PutsEverydayFoodsFirst_WithoutUsdasCopyOfThem()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaBananaAnswer, portions: "[]", everydayFoods: true);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=banana");

        // In a household portion, verified, with every portion for the unit picker.
        var banana = foods![0];
        Assert.Equal(("Banana", "1 medium (118 g)", 105m, 118m, true), (banana.Name, banana.Serving, banana.Calories, banana.Grams, banana.Verified));
        Assert.Contains(new FoodPortion("1 large", 136m), banana.Portions!);
        Assert.DoesNotContain(foods, f => f.Name == "Bananas, raw");
        Assert.Contains(foods, f => f.Name == "Banana Chips");

        // Logging it catalogs it as usual.
        await client.PostAsJsonAsync("/foods/used", new { name = "Banana", brand = (string?)null });
        using var db = TestDb.Open();
        Assert.Equal("banana|", Assert.Single(db.Foods).Key);
    }

    [Fact]
    public async Task Search_WhenEverythingIsDown_StillFindsEverydayFoods()
    {
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}", offStatus: HttpStatusCode.ServiceUnavailable, everydayFoods: true);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=eggs");

        Assert.Equal(("Egg", "1 large (50 g)"), (foods![0].Name, foods[0].Serving));
    }

    [Fact]
    public async Task Search_SendsAtMost200Foods()
    {
        var many = string.Join(",", Enumerable.Range(1, 250).Select(i => $$"""
            { "description": "Snack {{i}}", "dataType": "Branded", "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 100 } ] }
            """));
        using var factory = FactoryAnswering(HttpStatusCode.OK, $$"""{ "foods": [ {{many}} ] }""");
        using var client = factory.CreateClient();

        Assert.Equal(200, (await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=snack"))!.Count);
    }

    // A barcode search can also match a food whose name or ingredients happen to hold those digits: only the food with
    // that exact barcode counts.
    private const string UsdaBarcodeAnswer = """
        { "foods": [
          { "description": "OTHER YOGURT 689544083016", "gtinUpc": "00012345678905",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 80 } ] },
          { "description": "FAGE TOTAL 0%", "gtinUpc": "00689544083016", "servingSize": 170, "servingSizeUnit": "g",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 54 } ] }
        ] }
        """;

    [Fact]
    public async Task Search_ByBarcode_AsksForEveryWayOfWritingIt_AndKeepsOnlyThatFood()
    {
        var requests = new List<UsdaRequest>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaBarcodeAnswer, requests);
        using var client = factory.CreateClient();

        // The iPhone reads a UPC-A as 13 digits, with a leading zero.
        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=0689544083016");

        Assert.Equal("Fage Total 0%", Assert.Single(foods!).Name);
        var search = requests.Single().Body;
        Assert.Contains("\"query\":\"689544083016 OR 0689544083016 OR 00689544083016\"", search);
        Assert.Contains("\"dataType\":[\"Branded\"]", search);
        Assert.Contains("\"requireAllWords\":false", search); // any of the ways of writing it
    }

    [Fact]
    public async Task Search_ByUpcE_AlsoAsksForTheUpcAItStandsFor()
    {
        var requests = new List<UsdaRequest>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", requests);
        using var client = factory.CreateClient();

        await client.GetAsync("/foods?q=04963406"); // a can of Coca-Cola: UPC-A 049000006346

        Assert.Contains("049000006346", requests.Single().Body);
    }

    [Fact]
    public async Task Search_ByBarcode_FindsWhatUsdaDoesntHaveOnOpenFoodFacts()
    {
        var offRequests = new List<HttpRequestMessage>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", offRequests: offRequests, offBody: """
            { "code": "0689544083016", "status": 1,
              "product": { "product_name": "Total 0% Milkfat", "brands_tags": ["fage"], "serving_size": "170.0g", "serving_quantity": 170,
                           "nutriments": { "energy-kcal_100g": 52.94, "proteins_100g": 10.59, "sugars_100g": 2.35, "sodium_100g": 0.036 } } }
            """);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=0689544083016");

        Assert.Equal(new FoodResult("Total 0% Milkfat", "Fage", "170 g", 90m, 18m, 0m, 0m, null, 4m, 61m, Grams: 170m), Assert.Single(foods!));
        Assert.Equal("/api/v2/product/0689544083016.json", offRequests.Single().RequestUri!.AbsolutePath);
    }

    [Fact]
    public async Task Used_SavesTheFoodAsSearchShowedIt_AndCountsEachLog()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer);
        using var client = factory.CreateClient();
        await client.GetAsync("/foods?q=greek%20yogurt");

        var used = new { name = "Greek Yogurt, Plain", brand = "Fage Usa Dairy Industry" };
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/foods/used", used)).StatusCode);
        await client.PostAsJsonAsync("/foods/used", used);
        await client.PostAsJsonAsync("/foods/used", new { name = "Greek Yogurt, Plain", brand = "Made Up" }); // search never showed it

        using var db = TestDb.Open();
        var food = Assert.Single(db.Foods);
        Assert.Equal(2, food.Uses);
        Assert.Equal(new FoodResult("Greek Yogurt, Plain", "Fage Usa Dairy Industry", "6 oz (170 g)", 100m, 17.5m, 6.1m, 0.7m, null, 5.4m, 61m, Grams: 170m),
            JsonSerializer.Deserialize<FoodResult>(food.Json, JsonSerializerOptions.Web));
        Assert.Null(food.Barcode);
    }

    [Fact]
    public async Task Search_WhenBothAreDown_StillFindsCatalogFoods_MostLoggedFirst()
    {
        AddToCatalog(Yogurt("Fage"), uses: 1);
        AddToCatalog(Yogurt("Chobani"), uses: 5);
        AddToCatalog(new FoodResult("Oat Bran", null, "100 g", 246m, 17.3m, 0m, 0m), uses: 9);
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}", offStatus: HttpStatusCode.ServiceUnavailable);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=yogurt%20gree");

        Assert.Equal([Yogurt("Chobani"), Yogurt("Fage")], foods);
    }

    [Fact]
    public async Task Search_ByBarcode_FindsALoggedFoodWithoutAskingUsdaOrOpenFoodFacts()
    {
        // Found by its barcode at USDA, and logged.
        using (var factory = FactoryAnswering(HttpStatusCode.OK, UsdaBarcodeAnswer))
        using (var client = factory.CreateClient())
        {
            await client.GetAsync("/foods?q=0689544083016");
            await client.PostAsJsonAsync("/foods/used", new { name = "Fage Total 0%", brand = (string?)null });
        }

        // Scanned again, written as 12 digits this time.
        var requests = new List<UsdaRequest>();
        var offRequests = new List<HttpRequestMessage>();
        using (var factory = FactoryAnswering(HttpStatusCode.OK, UsdaBarcodeAnswer, requests, offRequests: offRequests))
        using (var client = factory.CreateClient())
        {
            var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=689544083016");

            Assert.Equal("Fage Total 0%", Assert.Single(foods!).Name);
            Assert.Empty(requests);
            Assert.Empty(offRequests);
        }
    }

    // A name search finding the same name as a scanned food: a bigger tub of it, without a barcode.
    private const string UsdaTubAnswer = """
        { "foods": [
          { "description": "FAGE TOTAL 0%", "servingSize": 907, "servingSizeUnit": "g",
            "foodNutrients": [ { "nutrientNumber": "208", "unitName": "KCAL", "value": 54 } ] }
        ] }
        """;

    [Fact]
    public async Task Used_FromANameSearch_SavesItsFreshCopy_AndLeavesTheScannedBarcodeBehind()
    {
        // The barcode search (any word) finds the 170 g cup; a name search finds the tub.
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaTubAnswer, anyWordBody: UsdaBarcodeAnswer);
        using var client = factory.CreateClient();
        var used = new { name = "Fage Total 0%", brand = (string?)null };
        await client.GetAsync("/foods?q=0689544083016");
        await client.PostAsJsonAsync("/foods/used", used);

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=fage%20total");
        await client.PostAsJsonAsync("/foods/used", used);

        // USDA's copy, not the catalog's, so the tub is what's shown and saved; scanning the cup won't open it.
        Assert.Equal("907 g", Assert.Single(foods!).Serving);
        using var db = TestDb.Open();
        var food = Assert.Single(db.Foods);
        Assert.Equal(2, food.Uses);
        Assert.Equal("907 g", JsonSerializer.Deserialize<FoodResult>(food.Json, JsonSerializerOptions.Web)!.Serving);
        Assert.Null(food.Barcode);
    }

    [Fact]
    public async Task Used_AnAiSearchFood_SavesItAsAiSearchShowedIt_AndSearchFindsItThere()
    {
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}", offStatus: HttpStatusCode.ServiceUnavailable)
            .WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IFoodVision>(new ScanEndpointTests.FakeVision())));
        using var client = factory.ClientFor("alice");
        var bigMac = Assert.Single((await (await client.PostAsJsonAsync("/scan/search", new { query = "big mac" })).Content.ReadFromJsonAsync<List<FoodResult>>())!);

        await client.PostAsJsonAsync("/foods/used", new { name = "Big Mac", brand = "McDonald's", ai = true });

        using var db = TestDb.Open();
        var food = Assert.Single(db.Foods);
        Assert.Equal("ai:big mac|mcdonald's", food.Key);
        Assert.Equal(bigMac, JsonSerializer.Deserialize<FoodResult>(food.Json, JsonSerializerOptions.Web));
        Assert.True(bigMac.Ai);
        Assert.False(food.Generic);
        Assert.Equal([bigMac], await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=big%20mac")); // no Claude call this time
    }

    [Fact]
    public async Task AnAiFood_NamedLikeASearchFood_NeverReplacesIt()
    {
        var vision = new ScanEndpointTests.FakeVision
        {
            Search = new([new("Greek Yogurt, Plain", "Fage Usa Dairy Industry", "1 cup", 227, 999, 1, 1, 1, null, null, null, "estimate")]),
        };
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer)
            .WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IFoodVision>(vision)));
        using var client = factory.ClientFor("alice");
        await client.GetAsync("/foods?q=greek%20yogurt");
        await client.PostAsJsonAsync("/scan/search", new { query = "greek yogurt" });

        // The search's row, then the AI one: each saves its own copy, in its own catalog row.
        await client.PostAsJsonAsync("/foods/used", new { name = "Greek Yogurt, Plain", brand = "Fage Usa Dairy Industry" });
        await client.PostAsJsonAsync("/foods/used", new { name = "Greek Yogurt, Plain", brand = "Fage Usa Dairy Industry", ai = true });

        using (var db = TestDb.Open())
        {
            var foods = db.Foods.ToDictionary(f => f.Key, f => JsonSerializer.Deserialize<FoodResult>(f.Json, JsonSerializerOptions.Web)!);
            Assert.Equal(100m, foods["greek yogurt, plain|fage usa dairy industry"].Calories);
            Assert.False(foods["greek yogurt, plain|fage usa dairy industry"].Ai);
            Assert.Equal(999m, foods["ai:greek yogurt, plain|fage usa dairy industry"].Calories);
        }
        // Both in the catalog, and USDA finds it again: one row, USDA's.
        var found = (await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yogurt"))!;
        Assert.Equal(100m, Assert.Single(found, f => f.Name == "Greek Yogurt, Plain").Calories);
    }

    [Fact]
    public async Task Search_OfEqualMatches_PutsAiFoodsLast()
    {
        AddToCatalog(Yogurt("Fage") with { Ai = true }, uses: 9);
        AddToCatalog(Yogurt("Chobani"), uses: 1);
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}", offStatus: HttpStatusCode.ServiceUnavailable);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yogurt");

        Assert.Equal([Yogurt("Chobani"), Yogurt("Fage") with { Ai = true }], foods);
    }

    // FatSecret's foods.search: a brand food, whose details give its servings, and a generic one whose details fail.
    private const string FatSecretAnswer = """
        { "foods": { "food": [
          { "food_id": "1", "food_name": "Chicken Burrito", "brand_name": "Chipotle", "food_type": "Brand",
            "food_description": "Per 1 burrito - Calories: 1070kcal | Fat: 40.00g | Carbs: 129.00g | Protein: 49.00g" },
          { "food_id": "2", "food_name": "Bean Burrito", "food_type": "Generic",
            "food_description": "Per 100g - Calories: 180kcal | Fat: 7.00g | Carbs: 19.00g | Protein: 10.00g" }
        ], "max_results": "50", "total_results": "2" } }
        """;

    // food/v6 for food 1: the serving its search described, then FatSecret's default one.
    private const string FatSecretBurrito = """
        { "food": { "food_id": "1", "servings": { "serving": [
          { "serving_description": "100 g", "metric_serving_amount": "100.000", "metric_serving_unit": "g", "is_default": "1",
            "calories": "210", "protein": "9.6", "carbohydrate": "25.3", "fat": "7.8" },
          { "serving_description": "1 burrito", "metric_serving_amount": "510.000", "metric_serving_unit": "g",
            "calories": "1070", "protein": "49", "carbohydrate": "129", "fat": "40", "fiber": "15", "sugar": "8", "sodium": "2440" }
        ] } } }
        """;

    private static WebApplicationFactory<Program> FactoryWithFatSecret(string search, Dictionary<string, string> details, List<HttpRequestMessage> requests, bool configured = true) =>
        FactoryAnswering(HttpStatusCode.TooManyRequests, "{}").WithWebHostBuilder(b =>
        {
            if (configured)
            {
                b.UseSetting("FatSecret:ClientId", "id");
                b.UseSetting("FatSecret:ClientSecret", "secret");
            }
            b.ConfigureTestServices(services => services.AddHttpClient<FatSecretClient>().ConfigurePrimaryHttpMessageHandler(() => new FakeFatSecret(search, details, requests)));
        });

    [Fact]
    public async Task Search_FindsFatSecretFoods_WithServingsFromTheirDetails()
    {
        var requests = new List<HttpRequestMessage>();
        using var factory = FactoryWithFatSecret(FatSecretAnswer, new() { ["1"] = FatSecretBurrito }, requests);
        using var client = factory.CreateClient();

        var foods = (await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=burrito"))!;

        // The serving its search described, with grams, fiber, sugar, and sodium from the details, and every serving a portion.
        var chipotle = foods.Single(f => f.Name == "Chicken Burrito");
        Assert.Equal(new FoodResult("Chicken Burrito", "Chipotle", "1 burrito (510 g)", 1070m, 49m, 129m, 40m, 15m, 8m, 2440m, Grams: 510m, Source: "fatsecret"),
            chipotle with { Portions = null });
        Assert.Equal([new("1 burrito", 510m), new("100 g", 100m)], chipotle.Portions!);
        // No details: the search description's numbers. Not verified: FatSecret's data isn't measured by USDA.
        Assert.Equal(new FoodResult("Bean Burrito", null, "100 g", 180m, 10m, 19m, 7m, Grams: 100m, Source: "fatsecret"), foods.Single(f => f.Name == "Bean Burrito"));

        var token = requests[0];
        Assert.Equal("https://oauth.fatsecret.com/connect/token", token.RequestUri!.ToString());
        Assert.Equal("Basic", token.Headers.Authorization!.Scheme);
        Assert.Contains("search_expression=burrito", requests[1].RequestUri!.Query);
        Assert.Equal("Bearer", requests[1].Headers.Authorization!.Scheme);
        Assert.Equal(4, requests.Count); // the token, the search, and both foods' details

        await client.GetAsync("/foods?q=Burrito"); // a day's cache, and the token with it
        Assert.Equal(4, requests.Count);
    }

    [Fact]
    public async Task Search_ReadsFatSecretsOneFoodAnswer()
    {
        // One food, and its one serving, come as objects instead of arrays.
        var requests = new List<HttpRequestMessage>();
        using var factory = FactoryWithFatSecret(
            """{ "foods": { "food": { "food_id": "7", "food_name": "Panera Mac & Cheese", "food_type": "Brand", "food_description": "Per 1 bowl - Calories: 980kcal | Fat: 60.00g | Carbs: 70.00g | Protein: 38.00g" } } }""",
            new() { ["7"] = """{ "food": { "servings": { "serving": { "serving_description": "1 bowl", "calories": "980", "protein": "38", "carbohydrate": "70", "fat": "60" } } } }""" },
            requests);
        using var client = factory.CreateClient();

        var food = Assert.Single((await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=panera"))!);

        // A serving without its weight: logged by servings only.
        Assert.Equal(new FoodResult("Panera Mac & Cheese", null, "1 bowl", 980m, 38m, 70m, 60m, Source: "fatsecret"), food with { Portions = null });
        Assert.Empty(food.Portions!);
    }

    [Fact]
    public async Task Used_NeverSavesAFatSecretFood()
    {
        using var factory = FactoryWithFatSecret(FatSecretAnswer, new() { ["1"] = FatSecretBurrito }, []);
        using var client = factory.CreateClient();
        await client.GetAsync("/foods?q=burrito");

        // FatSecret's terms allow storing only its food ids.
        var response = await client.PostAsJsonAsync("/foods/used", new { name = "Chicken Burrito", brand = "Chipotle" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        using var db = TestDb.Open();
        Assert.Empty(db.Foods);
    }

    [Fact]
    public async Task Search_WithoutFatSecretKeys_NeverAsksIt()
    {
        var requests = new List<HttpRequestMessage>();
        using var factory = FactoryWithFatSecret(FatSecretAnswer, [], requests, configured: false);
        using var client = factory.CreateClient();

        // USDA is down and Open Food Facts finds nothing, so there's nothing at all, as before FatSecret.
        Assert.Empty((await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=burrito"))!);
        Assert.Empty(requests);
    }

    private static FoodResult Yogurt(string brand) => new("Greek Yogurt, Plain", brand, "1 cup (227 g)", 150m, 20m, 8m, 4m);

    private static void AddToCatalog(FoodResult food, int uses)
    {
        using var db = TestDb.Open();
        db.Foods.Add(new CatalogFood
        {
            Key = $"{(food.Ai ? "ai:" : "")}{food.Name}|{food.Brand}".ToLowerInvariant(),
            Json = JsonSerializer.Serialize(food, JsonSerializerOptions.Web),
            Uses = uses,
            LastUsedUtc = DateTime.UtcNow,
        });
        db.SaveChanges();
    }

    // A request to USDA, with its body read before the request is gone.
    private record UsdaRequest(HttpMethod Method, Uri Uri, string Body);

    // Answers a search with `body` (or `anyWordBody` when not every word is required), and the portions request with `portions`.
    // The portions answer waits for `portionsReady`, if given, like USDA on foods it hasn't been asked about lately.
    private class FakeUsda(HttpStatusCode status, string body, List<UsdaRequest> requests, string portions, string? anyWordBody, Task? portionsReady) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var uri = request.RequestUri!;
            var sent = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            requests.Add(new UsdaRequest(request.Method, uri, sent));
            var search = uri.AbsolutePath.EndsWith("/search");
            if (!search && portionsReady is not null)
            {
                await portionsReady;
            }
            var answer = !search ? portions
                : anyWordBody is not null && sent.Contains("\"requireAllWords\":false") ? anyWordBody
                : body;
            return new HttpResponseMessage(status) { Content = new StringContent(answer, Encoding.UTF8, "application/json") };
        }
    }

    // Answers every Open Food Facts request with `body`.
    private class FakeOff(HttpStatusCode status, string body, List<HttpRequestMessage> requests) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            requests.Add(request);
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
        }
    }

    // FatSecret: a token for anyone, `search` for every search, and a food's details from `details` (else a 500).
    private class FakeFatSecret(string search, Dictionary<string, string> details, List<HttpRequestMessage> requests) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            requests.Add(request);
            var uri = request.RequestUri!;
            var answer = uri.Host == "oauth.fatsecret.com" ? """{ "access_token": "token", "expires_in": 86400 }"""
                : uri.AbsolutePath.Contains("/foods/search/") ? search
                : details.GetValueOrDefault(System.Web.HttpUtility.ParseQueryString(uri.Query)["food_id"]!);
            return Task.FromResult(answer is null
                ? new HttpResponseMessage(HttpStatusCode.InternalServerError)
                : new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(answer, Encoding.UTF8, "application/json") });
        }
    }
}
