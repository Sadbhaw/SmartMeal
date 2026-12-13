const GENERATED_FOOD_TEST_NAME = /^mp-(?:add|update|remove|cross)-\d+$/;

export const isDisplayableRecommendationName = (name: unknown): name is string =>
  typeof name === "string" &&
  name.trim().length > 0 &&
  !GENERATED_FOOD_TEST_NAME.test(name.trim());

/** Validate untrusted API data before recommendation cards render it. */
export const filterDisplayableRecommendations = <T>(value: unknown): T[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((item) =>
    Boolean(
      item &&
      typeof item === "object" &&
      item.food &&
      typeof item.food === "object" &&
      isDisplayableRecommendationName(item.food.name)
    )
  ) as T[];
};
