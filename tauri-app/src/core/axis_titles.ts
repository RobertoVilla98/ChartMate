/** Keeps automatic axis titles in step with the plotted series (pure, unit-tested). */

/**
 * Title of an axis after its series changed. A title that is empty or is a column name was set
 * automatically and follows the first series of the axis; a text typed by the user is kept.
 */
export function followSeries(title: string, onAxis: string[], columns: string[]): string {
  const automatic = !title || columns.includes(title) || /^Panel \(\w\)$/.test(title);
  if (!automatic || onAxis.includes(title)) return title;
  return onAxis[0] ?? '';
}
