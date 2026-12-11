import { z } from 'zod';
export const motionActions = [
  'Walk',
  'Run',
  'Idle',
  'Jump',
  'Crouch',
  'Sit',
  'Stand up',
  'Turn',
  'Wave',
  'Dance',
  'Attack',
  'Dodge',
  'Fall',
  'Swim',
  'Fly',
  'Custom',
] as const;
export const motionSchema = z.object({
  assetId: z.uuid(),
  projectId: z.uuid(),
  gpu: z.number().int().min(0).max(15),
  action: z.enum(motionActions),
  prompt: z.string().trim().min(3).max(1000),
  bodyType: z.enum(['mixamo', 'truebones', 'objaverse']),
  seed: z.number().int().min(0).max(2147483647),
  guidance: z.number().min(1).max(10),
  inPlace: z.boolean(),
  loop: z.boolean(),
  reconstruction: z.enum(['ik', 'fk', 'human-ik']).default('human-ik'),
  autoAnatomy: z.boolean().default(true),
  smoothSkinWeights: z.boolean().default(false),
  jointLabels: z.record(z.string().max(100), z.string().max(100)).default({}),
});
export type MotionRequest = z.infer<typeof motionSchema>;
export type MotionStatus = {
  phase: 'missing' | 'installing' | 'checking' | 'ready' | 'generating' | 'cancelled' | 'error';
  message: string;
  log: string[];
  outputAssetId?: string;
  maxJoints: number;
  devices: { index: number; name: string; totalGiB: number; freeGiB: number }[];
};
export function motionPrompt(action: (typeof motionActions)[number], body: string) {
  const subject =
    body === 'truebones'
      ? 'A quadruped animal'
      : body === 'mixamo'
        ? 'A person'
        : 'An articulated character';
  const actions: Record<(typeof motionActions)[number], string> = {
    Walk:
      body === 'mixamo'
        ? 'walks at a relaxed pace with an upright torso, alternating even steps and a gentle opposing arm swing'
        : 'walks forward at a steady natural pace',
    Run:
      body === 'mixamo'
        ? 'runs steadily with alternating strides, a slight forward lean and coordinated opposing arm swings'
        : 'runs forward at a steady pace',
    Idle: 'stands idle with subtle natural breathing',
    Jump: 'bends down and jumps up, then lands',
    Crouch: 'crouches down',
    Sit: 'sits down',
    'Stand up': 'stands up from sitting',
    Turn: 'turns around',
    Wave: 'waves a hand',
    Dance: 'dances energetically',
    Attack: 'strikes forward',
    Dodge: 'dodges to the side',
    Fall: 'falls down',
    Swim: 'swims forward',
    Fly: 'flies forward with rhythmic wing beats',
    Custom: 'moves naturally',
  };
  return `${subject} ${actions[action]}.`;
}
