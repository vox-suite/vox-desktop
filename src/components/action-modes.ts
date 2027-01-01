export const modes = {
  mark: ["Mark", "One tap to say you did it.", "mint"],
  count: ["Count", "Add one or ten at a time.", "sky"],
  measure: ["Measure", "Record an amount in your own unit.", "violet"],
  time: ["Time", "Record minutes spent.", "orange"],
  pick: ["Choose", "Pick one of your own labels.", "cyan"],
} as const;
export type Mode = keyof typeof modes;
export const types = Object.keys(modes) as Mode[];
