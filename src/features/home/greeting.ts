const weekday = new Intl.DateTimeFormat("en", { weekday: "long" });

export function homeGreeting(now: Date, name?: string | null) {
  const hour = now.getHours();
  const first = name?.trim().split(/\s+/)[0];
  const greetings = [
    hour < 6
      ? "Greetings"
      : hour < 12
        ? "Good morning"
        : hour < 18
          ? "Good afternoon"
          : "Good evening",
    "Hey there",
    "Glad you’re here",
    "Hi",
    `Happy ${weekday.format(now)}`,
    "Nice to see you",
    "Hello",
    "Hey",
    "Good to see you",
    "Hi there",
    "Welcome",
  ];
  // Use the local calendar date so DST and relaunches don't reshuffle the day.
  const day =
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
  const slot = day * 3 + Math.floor(hour / 3);
  const greeting =
    greetings[
      ((slot % greetings.length) + greetings.length) % greetings.length
    ];
  return first ? `${greeting}, ${first}` : greeting;
}
