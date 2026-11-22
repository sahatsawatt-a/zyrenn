// What a note's circuit block (CircuitBlock) works with: reading the text,
// its parts' values, drawing and solving it, building it on a breadboard.
// One module, loaded with the first circuit block: the symbols it draws with
// bring every part's record, and most notes hold no circuit.
export { parseCircuit } from '@/features/boards/circuit/parse';
export {
    partValues,
    steppedValue,
    typedValue,
    valueSteps,
    valueText,
    withValue,
} from '@/features/boards/circuit/partValues';
export { renderCircuit } from '@/features/boards/circuit/render';
export { solveCircuit } from '@/features/boards/circuit/solve';
export { noteFor } from '@/features/boards/circuit/values';
export { buildCircuit } from '@/features/circuits/buildCircuit';
export { textOnBreadboard } from '@/features/circuits/fromDiagram';
