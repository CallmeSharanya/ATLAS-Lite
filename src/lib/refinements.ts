export const reconstructionSides = ["Front", "Right", "Back", "Left", "Top", "Bottom"] as const;
export type ReconstructionSide = typeof reconstructionSides[number];
export type Refinement = { id: string; side: ReconstructionSide; count: number };

