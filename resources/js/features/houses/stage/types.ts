// What the house's 3D stage is asked to show and says back, and what each
// quality it draws at costs.
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';

export type HouseQuality = 'auto' | 'low' | 'medium' | 'high';
export type HouseMode = 'orbit' | 'walk';

/** Where a walker is, for the plan to mark: board units, its storey, which way it faces (degrees clockwise from up the plan). */
export type Where = { x: number; y: number; storey: string; heading: number };

/**
 * One picture of the house, for a look at it from afar (pages/houses/Views):
 * stood somewhere inside -- metres on the plan, y down it as the board has
 * it; yaw 0 faces north, a quarter turn west -- or from outside, the camera
 * and what it looks at in the scene's metres (y up).
 */
export type Shot =
    | {
          walk: {
              at: { x: number; y: number };
              yaw: number;
              pitch: number;
              storey: string | null;
              /** Eye height, metres; left out, as walking has it. */
              eye?: number;
          };
      }
    | {
          orbit: {
              position: [number, number, number];
              target: [number, number, number];
          };
      };

export type HouseStageProps = {
    items: PlanItem[];
    settings: Partial<PlanSettings> | null | undefined;
    quality: HouseQuality;
    mode: HouseMode;
    /** The storey looked into from outside: those over it are lifted away. Left out, all of them. */
    storey: string | null;
    /** The hour on the clocks there, 6 to 19. */
    time: number;
    /** The day, for the sun; left out, today. */
    date: Date | string | null;
    roof: boolean;
    lights: boolean;
    /** Eye height, metres. */
    eye: number;
    /** Walking pace, metres a second (Shift runs at twice it). */
    speed?: number;
    /**
     * Kept on this device under this name (a board's ref): where the view
     * was -- looking round or walking -- to open there again.
     */
    remember?: string | null;
};

export type HouseStageEvents = {
    where: (where: Where) => void;
    mode: (mode: HouseMode) => void;
};

export type Level = 'low' | 'medium' | 'high';

/** What each quality costs. */
export const LEVELS: Record<
    Level,
    { ratio: number; shadow: number; lights: number }
> = {
    low: { ratio: 1, shadow: 0, lights: 4 },
    medium: { ratio: 1.5, shadow: 1024, lights: 10 },
    high: { ratio: 2, shadow: 2048, lights: 18 },
};
