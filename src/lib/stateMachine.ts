export type TransitionTable<State extends string, Event extends string> = Record<
  State,
  Partial<Record<Event, State>>
>;

export interface MachineDefinition<State extends string, Event extends string> {
  name: string;
  description: string;
  entryStates: readonly State[];
  transitions: TransitionTable<State, Event>;
}

export interface Machine<State extends string, Event extends string>
  extends MachineDefinition<State, Event> {
  states: readonly State[];
  next(state: unknown, event: unknown): State | null;
  isTerminal(state: unknown): boolean;
}

export function defineMachine<State extends string, Event extends string>(
  definition: MachineDefinition<State, Event>
): Machine<State, Event> {
  const states = Object.keys(definition.transitions) as State[];

  function outgoing(state: unknown): Partial<Record<string, State>> | null {
    if (typeof state !== 'string' || !Object.hasOwn(definition.transitions, state)) return null;
    return definition.transitions[state as State];
  }

  function next(state: unknown, event: unknown): State | null {
    const targets = outgoing(state);
    if (!targets || typeof event !== 'string' || !Object.hasOwn(targets, event)) return null;
    return targets[event] ?? null;
  }

  function isTerminal(state: unknown): boolean {
    const targets = outgoing(state);
    return targets !== null && Object.values(targets).every((target) => target === state);
  }

  return { ...definition, states, next, isTerminal };
}

export interface DiagramSource {
  entryStates: readonly string[];
  states: readonly string[];
  transitions: Record<string, Partial<Record<string, string>>>;
  isTerminal(state: unknown): boolean;
}

export function toMermaid(machine: DiagramSource): string {
  const lines = ['stateDiagram-v2'];
  for (const state of machine.entryStates) lines.push(`  [*] --> ${state}`);
  for (const state of machine.states) {
    for (const [event, target] of Object.entries(machine.transitions[state])) {
      lines.push(`  ${state} --> ${target}: ${event}`);
    }
    if (machine.isTerminal(state)) lines.push(`  ${state} --> [*]`);
  }
  return lines.join('\n');
}
