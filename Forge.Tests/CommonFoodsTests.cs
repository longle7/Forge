using Forge.Api.Services;

namespace Forge.Tests;

/// <summary>The everyday foods search shows first: the list the API carries, and which of them a search matches.</summary>
public class CommonFoodsTests
{
    private static readonly CommonFoods Foods = CommonFoods.Load();

    [Fact]
    public void TheList_Loads_EachFoodWithCaloriesAndGrams_NamedOnce()
    {
        var all = Foods.All;
        Assert.True(all.Count >= 250);
        Assert.All(all, f =>
        {
            Assert.True(f.Food.Calories > 0, f.Food.Name);
            Assert.True(f.Food.Grams > 0, f.Food.Name);
            Assert.Equal(f.Food.Grams, f.Food.Portions![0].Grams); // its serving, first
            Assert.True(f.Food.Generic && f.Food.Verified && f.Food.FdcId == f.FdcId, f.Food.Name);
        });
        Assert.Equal(all.Count, all.Select(f => f.Food.Name.ToLowerInvariant()).Distinct().Count());
        Assert.Equal(all.Count, all.Select(f => f.FdcId).Distinct().Count());
    }

    [Theory]
    [InlineData("banana", "Banana")]
    [InlineData("bananas", "Banana")] // an alias
    [InlineData("Eggs", "Egg")]
    [InlineData("chicken bre", "Chicken breast, cooked")] // the last word half typed
    [InlineData("milk", "2% milk")] // an exact alias before names starting with it
    [InlineData("brown ri", "Brown rice")]
    public void Match_PutsTheLikeliestFoodFirst(string query, string first) =>
        Assert.Equal(first, Foods.Match(query)[0].Name);

    [Theory]
    [InlineData("banana bread")] // "bread" isn't in Banana
    [InlineData("ban bread")]
    [InlineData("xyzzy")]
    public void Match_NeedsEveryWord(string query) =>
        Assert.DoesNotContain(Foods.Match(query), f => f.Name == "Banana");
}
