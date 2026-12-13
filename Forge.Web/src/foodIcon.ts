// A picture for a food row, guessed from its name. First match wins, so dishes come before what's in them
// ("chicken burrito" is 🌯) and longer names before the words inside them ("peanut butter" is 🥜, not 🧈).
const icons: [string, string[]][] = [
  ['🥤', ['shake', 'smoothie', 'soda', 'cola', 'coke', 'pepsi', 'sprite']],
  ['🧃', ['juice']],
  ['🍫', ['protein bar', 'chocolate', 'candy']],
  ['🍨', ['ice cream', 'gelato', 'frozen yogurt']],
  ['🍪', ['cookie', 'brownie']],
  ['🍰', ['cake', 'cheesecake', 'cupcake', 'pie', 'donut', 'doughnut']],
  ['🍕', ['pizza']],
  ['🍔', ['burger', 'cheeseburger', 'hamburger']],
  ['🌭', ['hot dog', 'sausage']],
  ['🌯', ['burrito', 'wrap']],
  ['🌮', ['taco']],
  ['🥪', ['sandwich', 'sub', 'panini']],
  ['🥗', ['salad', 'lettuce', 'spinach', 'kale']],
  ['🍟', ['fries', 'chips']],
  ['🍠', ['sweet potato', 'yam']],
  ['🥔', ['potato', 'hash brown']],
  ['🥜', ['peanut butter', 'peanut', 'almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'nut', 'trail mix']],
  ['🥣', ['cereal', 'oats', 'oatmeal', 'granola', 'porridge']],
  ['🍝', ['pasta', 'spaghetti', 'noodle', 'macaroni', 'mac', 'lasagna', 'ramen']],
  ['🍚', ['rice']],
  ['🍞', ['bread', 'toast', 'bagel', 'bun', 'roll', 'tortilla']],
  ['🥚', ['egg', 'omelet', 'omelette']],
  ['🥓', ['bacon']],
  ['🍗', ['chicken', 'turkey', 'wing']],
  ['🥩', ['beef', 'steak', 'pork', 'ham', 'lamb', 'meatball', 'brisket']],
  ['🦐', ['shrimp', 'prawn']],
  ['🐟', ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'sushi']],
  ['🧀', ['cheese', 'mozzarella', 'cheddar', 'parmesan']],
  ['☕', ['coffee', 'latte', 'espresso', 'cappuccino']],
  ['🍵', ['tea']],
  ['🥛', ['milk', 'yogurt', 'yoghurt']],
  ['💧', ['water']],
  ['🧈', ['butter']],
  ['🍌', ['banana']],
  ['🍎', ['apple']],
  ['🍊', ['orange', 'clementine', 'tangerine']],
  ['🍓', ['strawberry', 'strawberries', 'berry', 'berries', 'raspberry', 'raspberries']],
  ['🫐', ['blueberry', 'blueberries']],
  ['🍇', ['grape']],
  ['🍉', ['watermelon', 'melon']],
  ['🍍', ['pineapple']],
  ['🥭', ['mango']],
  ['🍑', ['peach']],
  ['🍐', ['pear']],
  ['🥑', ['avocado', 'guacamole']],
  ['🥦', ['broccoli', 'vegetable', 'veggie', 'green bean', 'pea', 'zucchini', 'cucumber', 'pepper', 'cauliflower', 'asparagus']],
  ['🍅', ['tomato']],
  ['🥕', ['carrot']],
  ['🌽', ['corn']],
]

// Whole words only, with an optional plural ("eggs", "potatoes", "sandwiches"), so "eggplant" isn't an egg.
const patterns = icons.map(([icon, words]) => [icon, new RegExp(`\\b(${words.join('|')})(e?s)?\\b`)] as const)

/** The emoji for a food's name, or 🍽️ when nothing in it is known. */
export function foodIcon(name: string): string {
  const lower = name.toLowerCase()
  return patterns.find(([, pattern]) => pattern.test(lower))?.[0] ?? '🍽️'
}
