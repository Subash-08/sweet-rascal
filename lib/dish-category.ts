/** Mocktails are intentionally discoverable only in their dedicated category. */
export function matchesDishCategory(category: string, selected: string) {
  const mocktail = /^mocktails?$/i.test(category.trim());
  return !selected || selected === 'All' ? !mocktail : category === selected;
}
