// The hub SDK's sentence about an item, for tests on an SDK that has none (0.16.1): the words of the
// hub's contract (items-rewards, section 10). Use it with
//   vi.mock('@hub-sdk', async (load) => (await import('../items/earned_text')).withEarnedText(await load<object>()));

type Def = { name: string; uses: Readonly<Partial<Record<string, unknown>>> };

function earnedText(def: Def, targetNames: Readonly<Record<string, string>>): string {
  const places = Object.entries(targetNames).filter(([target]) => def.uses[target]).map(([, name]) => name);
  const last = places.pop();
  if (!last) return `You earned ${def.name}.`;
  return `You earned ${def.name}. Use it in ${places.length ? `${places.join(', ')} and ` : ''}${last}.`;
}

/** The SDK's own members, and what it lacks: the names the game asks for must exist in a mocked module. */
export function withEarnedText(sdk: object): object {
  return { usableHere: undefined, SESSION_ENDED_TEXT: undefined, IMPORT_TEXT: undefined, reportGoal: undefined, earnedText, ...sdk };
}
