import { MACHINES } from '../src/lib/machines';
import { toMermaid } from '../src/lib/stateMachine';

for (const machine of MACHINES) {
  console.log(`## ${machine.name}\n`);
  console.log(`${machine.description}\n`);
  console.log('```mermaid');
  console.log(toMermaid(machine));
  console.log('```\n');
}
