using System.Net;
using System.Net.Http.Json;
using System.Text;
using Forge.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Forge.Tests;

/// <summary>/foods with USDA faked: how its answers become per-serving foods, and what happens when it's down.</summary>
public class FoodsEndpointTests
{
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

    private static WebApplicationFactory<Program> FactoryAnswering(HttpStatusCode status, string body, List<Uri>? requests = null,
        string portions = UsdaPortions, string? anyWordBody = null) =>
        TestDb.Factory().WithWebHostBuilder(b => b.ConfigureTestServices(services =>
            services.AddHttpClient<UsdaClient>().ConfigurePrimaryHttpMessageHandler(() => new FakeUsda(status, body, requests ?? [], portions, anyWordBody))));

    [Fact]
    public async Task Search_NormalizesToOneServing_AndCachesTheAnswer()
    {
        var requests = new List<Uri>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, requests);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yogurt");

        Assert.Equal(
            [
                // Generic foods first, each per its first household portion, with USDA's measuring note left out.
                new("Chicken, breast, boneless, skinless, raw", null, "1 serving (114 g)", 137m, 25.6m, 0m, 2.2m),
                new("Chicken breast tenders, breaded, uncooked", null, "3 oz (85 g)", 170m, 0m, 0m, 0m),
                new("Chicken, breast, roasted", null, "0.5 breast, bone removed (87 g)", 87m, 0m, 0m, 0m),
                // A label serving, tidied. No fiber listed: unknown, not zero.
                new("Greek Yogurt, Plain", "Fage Usa Dairy Industry", "6 oz (170 g)", 100m, 17.5m, 6.1m, 0.7m, null, 5.4m, 61m),
            ],
            foods);
        var search = requests.First().Query;
        Assert.Contains("query=greek%20yogurt", search);
        Assert.Contains("requireAllWords=true", search);
        Assert.Contains("api_key=DEMO_KEY", search); // no key configured
        Assert.Contains("fdcIds=2646170,171515,171474", Uri.UnescapeDataString(requests.Last().Query));
        Assert.Equal(2, requests.Count);

        await client.GetAsync("/foods?q=Greek%20Yogurt%20"); // same search, other case and spacing
        Assert.Equal(2, requests.Count);
    }

    [Fact]
    public async Task Search_FindingNothingWithEveryWord_AsksForAnyWord()
    {
        var requests = new List<Uri>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", requests, anyWordBody: UsdaAnswer);
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=greek%20yoghurt");

        Assert.Equal(4, foods!.Count);
        Assert.Contains("requireAllWords=false", requests[1].Query);
    }

    [Fact]
    public async Task Search_WhenPortionsFail_StaysPer100Grams()
    {
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaAnswer, portions: "not json");
        using var client = factory.CreateClient();

        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=chicken");

        Assert.Equal("100 g", foods!.Single(f => f.Name == "Chicken, breast, boneless, skinless, raw").Serving);
    }

    [Fact]
    public async Task Search_WhenUsdaIsDown_Returns503WithAMessage()
    {
        using var factory = FactoryAnswering(HttpStatusCode.TooManyRequests, "{}");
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
        var requests = new List<Uri>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, UsdaBarcodeAnswer, requests);
        using var client = factory.CreateClient();

        // The iPhone reads a UPC-A as 13 digits, with a leading zero.
        var foods = await client.GetFromJsonAsync<List<FoodResult>>("/foods?q=0689544083016");

        Assert.Equal("Fage Total 0%", Assert.Single(foods!).Name);
        var query = Uri.UnescapeDataString(requests.Single().Query);
        Assert.Contains("query=689544083016 OR 0689544083016 OR 00689544083016", query);
        Assert.Contains("dataType=Branded", query);
        Assert.Contains("requireAllWords=false", query); // any of the ways of writing it
    }

    [Fact]
    public async Task Search_ByUpcE_AlsoAsksForTheUpcAItStandsFor()
    {
        var requests = new List<Uri>();
        using var factory = FactoryAnswering(HttpStatusCode.OK, """{ "foods": [] }""", requests);
        using var client = factory.CreateClient();

        await client.GetAsync("/foods?q=04963406"); // a can of Coca-Cola: UPC-A 049000006346

        Assert.Contains("049000006346", Uri.UnescapeDataString(requests.Single().Query));
    }

    // Answers a search with `body` (or `anyWordBody` when not every word is required), and the portions request with `portions`.
    private class FakeUsda(HttpStatusCode status, string body, List<Uri> requests, string portions, string? anyWordBody) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var uri = request.RequestUri!;
            requests.Add(uri);
            var answer = !uri.AbsolutePath.EndsWith("/search") ? portions
                : anyWordBody is not null && uri.Query.Contains("requireAllWords=false") ? anyWordBody
                : body;
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(answer, Encoding.UTF8, "application/json") });
        }
    }
}
