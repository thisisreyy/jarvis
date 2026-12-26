export interface GreetingContext {
  hour: number;
  name?: string;
  modelConfigured: boolean;
  returning: boolean;
}

export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  return 'evening';
}

/** Never claims more is working than actually is. */
export function composeGreeting({ hour, name, modelConfigured, returning }: GreetingContext): string {
  const opening = `Good ${partOfDay(hour)}${name ? `, ${name}` : ''}.`;
  if (!modelConfigured) {
    return `${opening} The interface is running, though no language model is connected yet, so my replies are scripted.`;
  }
  return returning
    ? `${opening} I have our earlier conversations to hand. Where shall we begin?`
    : `${opening} All systems are ready. What are we working on?`;
}
