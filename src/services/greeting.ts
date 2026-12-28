export interface GreetingContext {
  hour: number;
  name?: string;
  modelConfigured: boolean;
  returning: boolean;
  /** Labels of open tasks due today or overdue. */
  due?: string[];
}

export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  return 'evening';
}

/** Never claims more is working than actually is. */
export function composeGreeting({ hour, name, modelConfigured, returning, due = [] }: GreetingContext): string {
  const opening = `Good ${partOfDay(hour)}${name ? `, ${name}` : ''}.`;
  const reminder =
    due.length === 0 ? '' : due.length === 1 ? ` One task is due: ${due[0]}.` : ` ${due.length} tasks are due, starting with ${due[0]}.`;
  if (!modelConfigured) {
    return `${opening} The interface is running, though no language model is connected yet, so my replies are scripted.${reminder}`;
  }
  if (reminder) return `${opening}${reminder} Shall we begin there?`;
  return returning
    ? `${opening} I have our earlier conversations to hand. Where shall we begin?`
    : `${opening} All systems are ready. What are we working on?`;
}
