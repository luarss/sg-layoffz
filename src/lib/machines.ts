import { entryStatusMachine } from './entryStatus';
import { candidateMachine } from './verdict';

export const MACHINES = [candidateMachine, entryStatusMachine] as const;
