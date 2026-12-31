import type { Exercise } from './api'

// What Forge knows about each built-in lift (builtInExercises.ts), by its exact name: the muscles it works, its
// equipment, the movement, the drawing (LiftFigure.tsx), and form cues. A lift you add gets its muscle group's defaults.

export type Muscle =
  | 'chest'
  | 'frontDelts'
  | 'sideDelts'
  | 'rearDelts'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'lats'
  | 'upperBack'
  | 'lowerBack'
  | 'abs'
  | 'obliques'
  | 'glutes'
  | 'quads'
  | 'hamstrings'
  | 'calves'
  | 'adductors'
  | 'abductors'

export type Equipment = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'kettlebell' | 'band' | 'bodyweight'

export type Pattern =
  | 'horizontalPush'
  | 'verticalPush'
  | 'horizontalPull'
  | 'verticalPull'
  | 'squat'
  | 'hinge'
  | 'lunge'
  | 'curl'
  | 'extension'
  | 'raise'
  | 'fly'
  | 'calf'
  | 'core'
  | 'carry'
  | 'cardio'

/** A drawing in poses.ts, for LiftFigure.tsx. Variants of a lift share one. */
export type Pose =
  | 'bench'
  | 'overheadPress'
  | 'squat'
  | 'hinge'
  | 'row'
  | 'highPull'
  | 'invertedRow'
  | 'pullUp'
  | 'pulldown'
  | 'pushdown'
  | 'curl'
  | 'tricepsExtension'
  | 'lateralRaise'
  | 'fly'
  | 'lunge'
  | 'legPress'
  | 'legCurl'
  | 'legExtension'
  | 'hipAbduction'
  | 'calfRaise'
  | 'crunch'
  | 'rollout'
  | 'legRaise'
  | 'pushUp'
  | 'dip'
  | 'hipThrust'
  | 'seatedRow'
  | 'run'
  | 'walk'
  | 'cycle'

export interface LiftInfo {
  primary: Muscle[] // the muscles it's for
  secondary: Muscle[] // the ones that help
  equipment: Equipment
  pattern: Pattern
  pose: Pose
  cues: string[] // form cues, a few words each
  animation?: string // public/lifts/<animation>.webp, ExerciseDB's of this exact lift; none if it had no good match
  regions?: Region[] // the parts of its main muscles it favors, only where that's well established
  aka?: string[] // other names gyms use for it, so a search for "deltoid fly" finds Reverse Pec Deck
}

/** Each muscle's group, one of the six on the body map (api.ts MUSCLE_GROUPS without Cardio and Other). */
export const MUSCLE_GROUP: Record<Muscle, string> = {
  chest: 'Chest',
  frontDelts: 'Shoulders',
  sideDelts: 'Shoulders',
  rearDelts: 'Shoulders',
  biceps: 'Arms',
  triceps: 'Arms',
  forearms: 'Arms',
  lats: 'Back',
  upperBack: 'Back',
  lowerBack: 'Back',
  abs: 'Core',
  obliques: 'Core',
  glutes: 'Legs',
  quads: 'Legs',
  hamstrings: 'Legs',
  calves: 'Legs',
  adductors: 'Legs',
  abductors: 'Legs',
}

/** The muscles to narrow each group by, in the exercise chips. Lower back is part of both Back and Core. */
export const GROUP_MUSCLES: Record<string, Muscle[]> = {
  Chest: ['chest'],
  Back: ['lats', 'upperBack', 'lowerBack'],
  Legs: ['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'],
  Shoulders: ['frontDelts', 'sideDelts', 'rearDelts'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Core: ['abs', 'obliques', 'lowerBack'],
}

/** A muscle's name on its chip. */
export const MUSCLE_LABELS: Record<Muscle, string> = {
  chest: 'Chest',
  frontDelts: 'Front delts',
  sideDelts: 'Side delts',
  rearDelts: 'Rear delts',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  lats: 'Lats',
  upperBack: 'Traps / Upper back',
  lowerBack: 'Lower back',
  abs: 'Abs',
  obliques: 'Obliques',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
  adductors: 'Adductors',
  abductors: 'Abductors',
}

/**
 * The parts of a muscle a lift can favor, each with its muscle and its name on a chip under that muscle. A region is
 * tagged only where the emphasis is well established: overhead extensions stretch the triceps long head, pushdowns lean
 * on the lateral head and reverse-grip ones on the medial; incline curls stretch the biceps long head, preacher and
 * spider curls favor the short head, and a neutral or overhand grip shifts a curl to the brachialis; an incline works
 * the upper chest, and a decline or a dip the lower.
 */
export const REGIONS = {
  upperChest: { muscle: 'chest', label: 'Upper' },
  middleChest: { muscle: 'chest', label: 'Middle' },
  lowerChest: { muscle: 'chest', label: 'Lower' },
  bicepsLongHead: { muscle: 'biceps', label: 'Long head' },
  bicepsShortHead: { muscle: 'biceps', label: 'Short head' },
  brachialis: { muscle: 'biceps', label: 'Brachialis' },
  tricepsLongHead: { muscle: 'triceps', label: 'Long head' },
  tricepsLateralHead: { muscle: 'triceps', label: 'Lateral head' },
  tricepsMedialHead: { muscle: 'triceps', label: 'Medial head' },
} as const satisfies Record<string, { muscle: Muscle; label: string }>

export type Region = keyof typeof REGIONS

export const EQUIPMENT_LABELS: Record<Equipment, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  machine: 'Machine',
  kettlebell: 'Kettlebell',
  band: 'Band',
  bodyweight: 'Bodyweight',
}

export const LIFTS: Record<string, LiftInfo> = {
  // Chest
  'Bench Press (Barbell)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'barbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Shoulder blades pinned back', 'Bar to mid-chest', 'Feet planted, drive through the floor'],
    animation: 'bench-press-barbell',
    regions: ['middleChest'],
  },
  'Incline Bench Press (Barbell)': {
    primary: ['chest', 'frontDelts'], secondary: ['triceps'], equipment: 'barbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Bench at 30 to 45 degrees', 'Bar to the upper chest', 'Shoulder blades pinned back'],
    animation: 'incline-bench-press-barbell',
    regions: ['upperChest'],
  },
  'Decline Bench Press (Barbell)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'barbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Legs locked under the pads', 'Bar to the lower chest', 'Shoulder blades pinned back'],
    animation: 'decline-bench-press-barbell',
    regions: ['lowerChest'],
  },
  'Bench Press (Dumbbell)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'dumbbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Shoulder blades pinned back', 'Lower until the dumbbells reach the chest', 'Press up and slightly in'],
    animation: 'bench-press-dumbbell',
    regions: ['middleChest'],
  },
  'Incline Bench Press (Dumbbell)': {
    primary: ['chest', 'frontDelts'], secondary: ['triceps'], equipment: 'dumbbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Bench at 30 to 45 degrees', 'Elbows about 45 degrees from your sides', 'Press up over the upper chest'],
    animation: 'incline-bench-press-dumbbell',
    regions: ['upperChest'],
  },
  'Chest Press (Machine)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'machine', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Handles level with mid-chest', 'Back flat against the pad', 'Press out, then return slowly'],
    animation: 'chest-press-machine',
    regions: ['middleChest'],
    aka: ['hammer strength chest press', 'iso lateral bench press'],
  },
  'Chest Fly (Cable)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'cable', pattern: 'fly', pose: 'fly',
    cues: ['Slight bend in the elbows, kept fixed', 'Hug a big tree', 'Squeeze the hands together'],
    animation: 'chest-fly-cable',
  },
  'Chest Fly (Dumbbell)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'dumbbell', pattern: 'fly', pose: 'fly',
    cues: ['Slight bend in the elbows, kept fixed', 'Lower until the chest stretches', 'Bring the dumbbells together over the chest'],
    animation: 'chest-fly-dumbbell',
    regions: ['middleChest'],
  },
  'Pec Deck (Machine)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'machine', pattern: 'fly', pose: 'fly',
    cues: ['Seat set so the handles are at chest height', 'Slight bend in the elbows', 'Squeeze, then open slowly'],
    animation: 'pec-deck-machine',
    regions: ['middleChest'],
    aka: ['pec fly', 'chest fly machine', 'butterfly'],
  },
  'Push Up': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts', 'abs'], equipment: 'bodyweight', pattern: 'horizontalPush', pose: 'pushUp',
    cues: ['Body in one straight line', 'Hands just wider than the shoulders', 'Chest to an inch off the floor'],
    animation: 'push-up',
    regions: ['middleChest'],
  },

  'Incline Chest Press (Machine)': {
    primary: ['chest', 'frontDelts'], secondary: ['triceps'], equipment: 'machine', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Handles level with the upper chest', 'Back flat against the pad', 'Press up and out, then return slowly'],
    animation: 'incline-chest-press-machine',
    regions: ['upperChest'],
    aka: ['hammer strength incline press'],
  },
  'Incline Fly (Dumbbell)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'dumbbell', pattern: 'fly', pose: 'fly',
    cues: ['Bench at 30 to 45 degrees', 'Slight bend in the elbows, kept fixed', 'Bring the dumbbells together over the upper chest'],
    animation: 'incline-fly-dumbbell',
    regions: ['upperChest'],
  },
  'Low to High Fly (Cable)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'cable', pattern: 'fly', pose: 'fly',
    cues: ['Pulleys at the lowest setting', 'Sweep the hands up to chin height', 'Slight bend in the elbows, kept fixed'],
    animation: 'low-to-high-fly-cable',
    regions: ['upperChest'],
  },
  'High to Low Fly (Cable)': {
    primary: ['chest'], secondary: ['frontDelts'], equipment: 'cable', pattern: 'fly', pose: 'fly',
    cues: ['Pulleys above the shoulders', 'Sweep the hands down to the hips', 'Slight bend in the elbows, kept fixed'],
    animation: 'high-to-low-fly-cable',
    regions: ['lowerChest'],
  },
  'Decline Bench Press (Dumbbell)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'dumbbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Legs locked under the pads', 'Lower the dumbbells to the lower chest', 'Press up and slightly in'],
    animation: 'decline-bench-press-dumbbell',
    regions: ['lowerChest'],
  },
  'Decline Push Up': {
    primary: ['chest', 'frontDelts'], secondary: ['triceps', 'abs'], equipment: 'bodyweight', pattern: 'horizontalPush', pose: 'pushUp',
    cues: ['Feet up on a bench', 'Body in one straight line', 'Chest to an inch off the floor'],
    animation: 'decline-push-up',
    regions: ['upperChest'],
  },
  'Incline Push Up': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'bodyweight', pattern: 'horizontalPush', pose: 'pushUp',
    cues: ['Hands on a bench or box', 'Body in one straight line', 'Chest to the edge'],
    animation: 'incline-push-up',
    regions: ['lowerChest'],
  },
  'Chest Dip': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'bodyweight', pattern: 'verticalPush', pose: 'dip',
    cues: ['Lean the torso forward', 'Elbows out a little', 'Lower until the chest stretches'],
    animation: 'chest-dip',
    regions: ['lowerChest'],
  },
  'Pullover (Dumbbell)': {
    primary: ['chest', 'lats'], secondary: ['triceps'], equipment: 'dumbbell', pattern: 'fly', pose: 'tricepsExtension',
    cues: ['One dumbbell over the chest, both hands', 'Lower it behind the head, elbows soft', 'Pull it back over the chest'],
    animation: 'pullover-dumbbell',
  },
  // Back
  'Deadlift (Barbell)': {
    primary: ['hamstrings', 'glutes', 'lowerBack'], secondary: ['lats', 'upperBack', 'quads', 'forearms'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Bar over mid-foot', 'Flat back, chest up', 'Push the floor away', 'Lock out with the hips, not by leaning back'],
    animation: 'deadlift-barbell',
  },
  'Pull Up': {
    primary: ['lats'], secondary: ['biceps', 'upperBack', 'forearms'], equipment: 'bodyweight', pattern: 'verticalPull', pose: 'pullUp',
    cues: ['Hands just wider than the shoulders, palms away', 'Pull the elbows down to your sides', 'Chin over the bar', 'Lower all the way down'],
    animation: 'pull-up',
  },
  'Chin Up': {
    primary: ['lats', 'biceps'], secondary: ['upperBack', 'forearms'], equipment: 'bodyweight', pattern: 'verticalPull', pose: 'pullUp',
    cues: ['Palms facing you, shoulder-width apart', 'Chest to the bar', 'Lower all the way down'],
    animation: 'chin-up',
  },
  'Lat Pulldown (Cable)': {
    primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'cable', pattern: 'verticalPull', pose: 'pulldown',
    cues: ['Thighs locked under the pad', 'Pull the bar to the upper chest', 'Elbows down and back', 'Lean back only slightly'],
    animation: 'lat-pulldown-cable',
  },
  'Straight Arm Pulldown (Cable)': {
    primary: ['lats'], secondary: ['triceps', 'abs'], equipment: 'cable', pattern: 'verticalPull', pose: 'pushdown',
    cues: ['Arms straight, a slight bend in the elbows', 'Hinge a little at the hips', 'Sweep the bar down to the thighs'],
    animation: 'straight-arm-pulldown-cable',
  },
  'Bent Over Row (Barbell)': {
    primary: ['lats', 'upperBack'], secondary: ['biceps', 'rearDelts', 'lowerBack'], equipment: 'barbell', pattern: 'horizontalPull', pose: 'row',
    cues: ['Hinge until the torso is near 45 degrees', 'Flat back', 'Pull the bar to the lower ribs'],
    animation: 'bent-over-row-barbell',
  },
  'T-Bar Row (Barbell)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts', 'lowerBack'], equipment: 'barbell', pattern: 'horizontalPull', pose: 'row',
    cues: ['Hinge with a flat back', 'Pull the handles to the chest', 'Squeeze the shoulder blades together'],
    animation: 't-bar-row-barbell',
  },
  'Row (Dumbbell)': {
    primary: ['lats', 'upperBack'], secondary: ['biceps', 'rearDelts'], equipment: 'dumbbell', pattern: 'horizontalPull', pose: 'row',
    cues: ['Hand and knee on the bench, back flat', 'Pull the dumbbell to the hip', 'Elbow close to the body'],
    animation: 'row-dumbbell',
  },
  'Seated Row (Cable)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'cable', pattern: 'horizontalPull', pose: 'seatedRow',
    cues: ['Sit tall, chest up', 'Pull the handle to the stomach', 'Squeeze the shoulder blades together'],
    animation: 'seated-row-cable',
  },
  'Single Arm Row (Cable)': {
    primary: ['lats', 'upperBack'], secondary: ['biceps', 'rearDelts'], equipment: 'cable', pattern: 'horizontalPull', pose: 'seatedRow',
    cues: ['Sit or stand tall', 'Let the shoulder reach forward at the start', 'Pull the elbow back past the body'],
    animation: 'single-arm-row-cable',
  },
  'Inverted Row': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'bodyweight', pattern: 'horizontalPull', pose: 'invertedRow',
    cues: ['Body straight from heels to head', 'Pull the chest to the bar', 'Squeeze the shoulder blades together'],
    animation: 'inverted-row',
  },

  'Lat Pulldown (Machine)': {
    primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'machine', pattern: 'verticalPull', pose: 'pulldown',
    cues: ['Thighs locked under the pad', 'Pull the handles to the upper chest', 'Let the arms straighten fully'],
    animation: 'lat-pulldown-machine',
  },
  'Close Grip Lat Pulldown (Cable)': {
    primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'cable', pattern: 'verticalPull', pose: 'pulldown',
    cues: ['Close-grip handle, palms facing', 'Pull to the upper chest', 'Elbows down past the ribs'],
    animation: 'close-grip-lat-pulldown-cable',
  },
  'Reverse Grip Lat Pulldown (Cable)': {
    primary: ['lats', 'biceps'], secondary: ['upperBack'], equipment: 'cable', pattern: 'verticalPull', pose: 'pulldown',
    cues: ['Palms facing you, shoulder-width', 'Pull the bar to the upper chest', 'Elbows down to your sides'],
    animation: 'reverse-grip-lat-pulldown-cable',
  },
  'Assisted Pull Up (Machine)': {
    primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'machine', pattern: 'verticalPull', pose: 'pullUp',
    cues: ['More weight makes it easier', 'Pull the elbows down to your sides', 'Chin over the bar'],
    animation: 'assisted-pull-up-machine',
    aka: ['gravitron'],
  },
  'Pull Up (Band)': {
    primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'band', pattern: 'verticalPull', pose: 'pullUp',
    cues: ['Band looped on the bar, under a knee or foot', 'Pull the elbows down to your sides', 'Lower all the way down'],
    animation: 'pull-up-band',
  },
  'Pendlay Row (Barbell)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts', 'lowerBack'], equipment: 'barbell', pattern: 'horizontalPull', pose: 'row',
    cues: ['Torso flat, bar on the floor', 'Pull it fast to the lower chest', 'Set it down each rep'],
    animation: 'pendlay-row-barbell',
  },
  'Chest Supported Row (Dumbbell)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'dumbbell', pattern: 'horizontalPull', pose: 'row',
    cues: ['Chest on an incline bench', 'Pull the elbows back past the body', 'Squeeze the shoulder blades together'],
    animation: 'chest-supported-row-dumbbell',
  },
  'Seated Row (Machine)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'machine', pattern: 'horizontalPull', pose: 'seatedRow',
    cues: ['Chest against the pad', 'Pull the handles to the stomach', 'Squeeze the shoulder blades together'],
    animation: 'seated-row-machine',
  },
  'Shrug (Barbell)': {
    primary: ['upperBack'], secondary: ['forearms'], equipment: 'barbell', pattern: 'raise', pose: 'highPull',
    cues: ['Arms straight', 'Shoulders straight up to the ears', 'Pause, then lower slowly'],
    animation: 'shrug-barbell',
  },
  'Shrug (Dumbbell)': {
    primary: ['upperBack'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'raise', pose: 'highPull',
    cues: ['Dumbbells at your sides', 'Shoulders straight up to the ears', 'Pause, then lower slowly'],
    animation: 'shrug-dumbbell',
  },
  'Rack Pull (Barbell)': {
    primary: ['lowerBack', 'upperBack', 'glutes'], secondary: ['hamstrings', 'lats', 'forearms'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Bar on the pins at the knees', 'Flat back, chest up', 'Lock out with the hips'],
    animation: 'rack-pull-barbell',
  },
  'Back Extension': {
    primary: ['lowerBack'], secondary: ['glutes', 'hamstrings'], equipment: 'bodyweight', pattern: 'hinge', pose: 'hinge',
    cues: ['Pad just below the hips', 'Lower with a flat back', 'Rise until the body is straight, no higher'],
    animation: 'back-extension',
  },
  // Legs
  'Squat (Barbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lowerBack'], equipment: 'barbell', pattern: 'squat', pose: 'squat',
    cues: ['Bar on the upper back, chest up', 'Knees track over the toes', 'Hips to just below the knees', 'Drive up through the whole foot'],
    animation: 'squat-barbell',
  },
  'Front Squat (Barbell)': {
    primary: ['quads'], secondary: ['glutes', 'upperBack', 'abs'], equipment: 'barbell', pattern: 'squat', pose: 'squat',
    cues: ['Elbows high, bar on the front of the shoulders', 'Sit straight down between the heels', 'Chest up the whole way'],
    animation: 'front-squat-barbell',
  },
  'Goblet Squat (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'abs'], equipment: 'dumbbell', pattern: 'squat', pose: 'squat',
    cues: ['Hold the dumbbell at the chest', 'Elbows inside the knees at the bottom', 'Chest up'],
    animation: 'goblet-squat-dumbbell',
  },
  'Hack Squat (Machine)': {
    primary: ['quads'], secondary: ['glutes'], equipment: 'machine', pattern: 'squat', pose: 'squat',
    cues: ['Back and hips against the pad', 'Feet shoulder-width on the platform', 'Knees track over the toes'],
    animation: 'hack-squat-machine',
    aka: ['sled squat'],
  },
  'Bodyweight Squat': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'bodyweight', pattern: 'squat', pose: 'squat',
    cues: ['Feet shoulder-width, toes slightly out', 'Sit back and down', 'Knees track over the toes'],
    animation: 'bodyweight-squat',
  },
  'Leg Press (Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'machine', pattern: 'squat', pose: 'legPress',
    cues: ['Feet shoulder-width on the platform', 'Lower until the knees reach about 90 degrees', 'Lower back stays on the pad'],
    animation: 'leg-press-machine',
  },
  'Romanian Deadlift (Barbell)': {
    primary: ['hamstrings', 'glutes'], secondary: ['lowerBack', 'forearms'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Soft knees, hips back', 'Bar slides down the thighs', 'Stop when the hamstrings stretch, back flat'],
    animation: 'romanian-deadlift-barbell',
  },
  'Romanian Deadlift (Dumbbell)': {
    primary: ['hamstrings', 'glutes'], secondary: ['lowerBack', 'forearms'], equipment: 'dumbbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Soft knees, hips back', 'Dumbbells close to the legs', 'Stop when the hamstrings stretch, back flat'],
    animation: 'romanian-deadlift-dumbbell',
  },
  'Sumo Deadlift (Barbell)': {
    primary: ['glutes', 'quads', 'hamstrings'], secondary: ['lowerBack', 'upperBack', 'forearms'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Wide stance, toes turned out', 'Hands inside the knees', 'Knees out, push the floor away'],
    animation: 'sumo-deadlift-barbell',
  },
  'Kettlebell Swing (Kettlebell)': {
    primary: ['glutes', 'hamstrings'], secondary: ['lowerBack', 'abs', 'forearms'], equipment: 'kettlebell', pattern: 'hinge', pose: 'hinge',
    cues: ['Hinge, don’t squat', 'Snap the hips forward', 'Arms only guide the bell to chest height'],
    animation: 'kettlebell-swing-kettlebell',
  },
  'Hip Thrust (Barbell)': {
    primary: ['glutes'], secondary: ['hamstrings', 'quads'], equipment: 'barbell', pattern: 'hinge', pose: 'hipThrust',
    cues: ['Upper back on the bench edge', 'Shins vertical at the top', 'Chin tucked, ribs down', 'Squeeze the glutes at the top'],
  },
  'Glute Bridge': {
    primary: ['glutes'], secondary: ['hamstrings'], equipment: 'bodyweight', pattern: 'hinge', pose: 'hipThrust',
    cues: ['Feet flat, close to the glutes', 'Drive through the heels', 'Squeeze the glutes at the top, ribs down'],
    animation: 'glute-bridge',
  },
  'Lunge (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'dumbbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Long step, torso upright', 'Back knee toward the floor', 'Push up through the front heel'],
    animation: 'lunge-dumbbell',
  },
  'Bulgarian Split Squat (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'dumbbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Rear foot up on a bench', 'Front foot far enough out to keep the heel down', 'Lower straight down'],
    animation: 'bulgarian-split-squat-dumbbell',
  },
  'Step Up (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'calves'], equipment: 'dumbbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Whole foot on the box', 'Drive up through the front heel', 'Don’t push off the back foot'],
    animation: 'step-up-dumbbell',
  },
  'Leg Extension (Machine)': {
    primary: ['quads'], secondary: [], equipment: 'machine', pattern: 'extension', pose: 'legExtension',
    cues: ['Knees in line with the pivot', 'Straighten the legs fully', 'Lower slowly'],
    animation: 'leg-extension-machine',
  },
  'Leg Curl (Machine)': {
    primary: ['hamstrings'], secondary: ['calves'], equipment: 'machine', pattern: 'curl', pose: 'legCurl',
    cues: ['Hips pressed into the pad', 'Curl the heels toward the glutes', 'Lower slowly'],
    animation: 'leg-curl-machine',
    aka: ['lying leg curl', 'prone leg curl'],
  },
  'Hip Abduction (Machine)': {
    primary: ['glutes'], secondary: [], equipment: 'machine', pattern: 'raise', pose: 'hipAbduction',
    cues: ['Sit tall against the back pad', 'Push the knees out', 'Return slowly'],
    animation: 'hip-abduction-machine',
    aka: ['outer thigh machine'],
  },
  'Calf Raise (Machine)': {
    primary: ['calves'], secondary: [], equipment: 'machine', pattern: 'calf', pose: 'calfRaise',
    cues: ['Balls of the feet on the edge', 'Full stretch at the bottom', 'Rise as high as you can and pause'],
    animation: 'calf-raise-machine',
    aka: ['standing calf raise'],
  },
  'Seated Calf Raise (Machine)': {
    primary: ['calves'], secondary: [], equipment: 'machine', pattern: 'calf', pose: 'calfRaise',
    cues: ['Pad snug on the lower thighs', 'Full stretch at the bottom', 'Rise high and pause'],
    animation: 'seated-calf-raise-machine',
  },

  'Walking Lunge': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'bodyweight', pattern: 'lunge', pose: 'lunge',
    cues: ['Long steps, torso upright', 'Back knee toward the floor', 'Step straight through to the next one'],
    animation: 'walking-lunge',
  },
  'Reverse Lunge (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'dumbbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Step back, torso upright', 'Back knee toward the floor', 'Push up through the front heel'],
    animation: 'reverse-lunge-dumbbell',
  },
  'Lunge (Barbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'barbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Bar on the upper back', 'Long step, torso upright', 'Push up through the front heel'],
    animation: 'lunge-barbell',
  },
  'Split Squat (Dumbbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'dumbbell', pattern: 'lunge', pose: 'lunge',
    cues: ['Feet split, both on the floor', 'Lower straight down', 'Front heel stays down'],
  },
  'Pistol Squat': {
    primary: ['quads', 'glutes'], secondary: ['abs'], equipment: 'bodyweight', pattern: 'squat', pose: 'squat',
    cues: ['One leg out in front', 'Sit down on the standing leg', 'Arms forward for balance'],
    animation: 'pistol-squat',
  },
  'Goblet Squat (Kettlebell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'abs'], equipment: 'kettlebell', pattern: 'squat', pose: 'squat',
    cues: ['Hold the bell by the horns at the chest', 'Elbows inside the knees at the bottom', 'Chest up'],
    animation: 'goblet-squat-kettlebell',
  },
  'Box Squat (Barbell)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lowerBack'], equipment: 'barbell', pattern: 'squat', pose: 'squat',
    cues: ['Sit back to the box', 'Pause without relaxing', 'Drive up through the whole foot'],
  },
  'Jump Squat': {
    primary: ['quads', 'glutes'], secondary: ['calves'], equipment: 'bodyweight', pattern: 'squat', pose: 'squat',
    cues: ['Quarter squat, then jump', 'Land softly on the balls of the feet', 'Sink straight into the next one'],
    animation: 'jump-squat',
  },
  'Box Jump': {
    primary: ['quads', 'glutes'], secondary: ['calves', 'hamstrings'], equipment: 'bodyweight', pattern: 'squat', pose: 'squat',
    cues: ['Swing the arms and jump', 'Land softly, knees over the toes', 'Step down, don’t jump down'],
  },
  'Stiff Leg Deadlift (Barbell)': {
    primary: ['hamstrings', 'glutes'], secondary: ['lowerBack', 'forearms'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Knees almost straight', 'Hips back, bar close to the legs', 'Stop when the hamstrings stretch, back flat'],
    animation: 'stiff-leg-deadlift-barbell',
  },
  'Single Leg Romanian Deadlift (Dumbbell)': {
    primary: ['hamstrings', 'glutes'], secondary: ['lowerBack'], equipment: 'dumbbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Soft knee on the standing leg', 'Free leg rises as the torso lowers', 'Hips square to the floor'],
    animation: 'single-leg-romanian-deadlift-dumbbell',
  },
  'Good Morning (Barbell)': {
    primary: ['hamstrings', 'lowerBack'], secondary: ['glutes'], equipment: 'barbell', pattern: 'hinge', pose: 'hinge',
    cues: ['Bar on the upper back', 'Soft knees, push the hips back', 'Back flat, rise with the hips'],
    animation: 'good-morning-barbell',
  },
  'Nordic Curl': {
    primary: ['hamstrings'], secondary: ['glutes'], equipment: 'bodyweight', pattern: 'curl', pose: 'legCurl',
    cues: ['Kneel with the ankles held down', 'Lower slowly, body straight from the knees', 'Catch yourself, then pull back up'],
    animation: 'nordic-curl',
  },
  'Seated Leg Curl (Machine)': {
    primary: ['hamstrings'], secondary: ['calves'], equipment: 'machine', pattern: 'curl', pose: 'legCurl',
    cues: ['Knees in line with the pivot', 'Pad snug on the thighs', 'Curl the heels under, then return slowly'],
    animation: 'seated-leg-curl-machine',
  },
  'Glute Kickback (Cable)': {
    primary: ['glutes'], secondary: ['hamstrings'], equipment: 'cable', pattern: 'hinge', pose: 'hipThrust',
    cues: ['Cuff on the ankle, low pulley', 'Kick the leg straight back', 'Don’t arch the lower back'],
    animation: 'glute-kickback-cable',
  },
  'Hip Adduction (Machine)': {
    primary: ['adductors'], secondary: [], equipment: 'machine', pattern: 'raise', pose: 'hipAbduction',
    cues: ['Sit tall against the back pad', 'Squeeze the knees together', 'Open slowly'],
    animation: 'hip-adduction-machine',
    aka: ['inner thigh machine'],
  },
  'Hip Abduction (Band)': {
    primary: ['abductors'], secondary: ['glutes'], equipment: 'band', pattern: 'raise', pose: 'hipAbduction',
    cues: ['Band just above the knees', 'Sit tall, push the knees out', 'Return slowly'],
    animation: 'hip-abduction-band',
  },
  'Lateral Walk (Band)': {
    primary: ['abductors'], secondary: ['glutes'], equipment: 'band', pattern: 'raise', pose: 'squat',
    cues: ['Band above the knees or at the ankles', 'Half squat, chest up', 'Step out sideways, keep the band tight'],
  },
  'Side Lying Hip Abduction': {
    primary: ['abductors'], secondary: ['glutes'], equipment: 'bodyweight', pattern: 'raise', pose: 'hipAbduction',
    cues: ['Lie on your side, legs straight', 'Raise the top leg, toes forward', 'Lower slowly'],
    animation: 'side-lying-hip-abduction',
  },
  'Calf Raise': {
    primary: ['calves'], secondary: [], equipment: 'bodyweight', pattern: 'calf', pose: 'calfRaise',
    cues: ['Stand tall, feet hip-width', 'Rise as high as you can and pause', 'Lower slowly, on a step for more stretch'],
    animation: 'calf-raise',
  },
  'Calf Raise (Dumbbell)': {
    primary: ['calves'], secondary: [], equipment: 'dumbbell', pattern: 'calf', pose: 'calfRaise',
    cues: ['Dumbbells at your sides', 'Full stretch at the bottom', 'Rise as high as you can and pause'],
    animation: 'calf-raise-dumbbell',
  },
  'Calf Raise (Barbell)': {
    primary: ['calves'], secondary: [], equipment: 'barbell', pattern: 'calf', pose: 'calfRaise',
    cues: ['Bar on the upper back', 'Full stretch at the bottom', 'Rise as high as you can and pause'],
    animation: 'calf-raise-barbell',
  },
  // Shoulders
  'Overhead Press (Barbell)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps'], equipment: 'barbell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Glutes and abs tight', 'Head back, then through once the bar passes', 'Press straight up over mid-foot'],
    animation: 'overhead-press-barbell',
  },
  'Shoulder Press (Dumbbell)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps'], equipment: 'dumbbell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Dumbbells at ear height to start', 'Press up and slightly in', 'Ribs down, no arching'],
    animation: 'shoulder-press-dumbbell',
  },
  'Shoulder Press (Machine)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps'], equipment: 'machine', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Handles at shoulder height to start', 'Back flat against the pad', 'Press up, then lower slowly'],
    animation: 'shoulder-press-machine',
  },
  'Arnold Press (Dumbbell)': {
    primary: ['frontDelts', 'sideDelts'], secondary: ['triceps'], equipment: 'dumbbell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Start with the palms facing you at the chin', 'Turn the palms out as you press', 'Reverse it on the way down'],
    animation: 'arnold-press-dumbbell',
  },
  'Lateral Raise (Dumbbell)': {
    primary: ['sideDelts'], secondary: ['upperBack'], equipment: 'dumbbell', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Slight bend in the elbows', 'Lead with the elbows', 'Raise to shoulder height, no higher'],
    animation: 'lateral-raise-dumbbell',
  },
  'Lateral Raise (Cable)': {
    primary: ['sideDelts'], secondary: ['upperBack'], equipment: 'cable', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Pulley at the lowest setting', 'Lead with the elbow', 'Raise to shoulder height'],
    animation: 'lateral-raise-cable',
  },
  'Rear Delt Fly (Dumbbell)': {
    primary: ['rearDelts'], secondary: ['upperBack'], equipment: 'dumbbell', pattern: 'fly', pose: 'lateralRaise',
    cues: ['Hinge forward, back flat', 'Slight bend in the elbows', 'Raise out to the sides, not back'],
    animation: 'rear-delt-fly-dumbbell',
  },
  'Face Pull (Cable)': {
    primary: ['rearDelts'], secondary: ['upperBack'], equipment: 'cable', pattern: 'horizontalPull', pose: 'highPull',
    cues: ['Rope at face height', 'Pull toward the forehead, hands apart', 'Elbows high'],
    animation: 'face-pull-cable',
  },
  'Upright Row (Barbell)': {
    primary: ['sideDelts', 'upperBack'], secondary: ['frontDelts', 'biceps'], equipment: 'barbell', pattern: 'verticalPull', pose: 'highPull',
    cues: ['Hands about shoulder-width', 'Lead with the elbows', 'Elbows no higher than the shoulders'],
    animation: 'upright-row-barbell',
  },

  'Push Press (Barbell)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps', 'quads'], equipment: 'barbell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Dip a few inches at the knees', 'Drive up with the legs, then press', 'Lock out over mid-foot'],
  },
  'Landmine Press (Barbell)': {
    primary: ['frontDelts', 'chest'], secondary: ['triceps'], equipment: 'barbell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Bar end at the shoulder', 'Press up and forward', 'Ribs down, no leaning back'],
  },
  'Shoulder Press (Kettlebell)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps'], equipment: 'kettlebell', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Bell resting on the forearm', 'Press straight up', 'Ribs down, no arching'],
    animation: 'shoulder-press-kettlebell',
  },
  'Pike Push Up': {
    primary: ['frontDelts'], secondary: ['triceps', 'sideDelts'], equipment: 'bodyweight', pattern: 'verticalPush', pose: 'pushUp',
    cues: ['Hips high, an upside-down V', 'Lower the head between the hands', 'Press back up'],
  },
  'Handstand Push Up': {
    primary: ['frontDelts', 'triceps'], secondary: ['sideDelts', 'upperBack'], equipment: 'bodyweight', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Kick up against a wall', 'Lower the head to the floor', 'Press back up, body straight'],
    animation: 'handstand-push-up',
  },
  'Front Raise (Dumbbell)': {
    primary: ['frontDelts'], secondary: ['sideDelts'], equipment: 'dumbbell', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Slight bend in the elbows', 'Raise in front to shoulder height', 'No swinging'],
    animation: 'front-raise-dumbbell',
  },
  'Front Raise (Cable)': {
    primary: ['frontDelts'], secondary: ['sideDelts'], equipment: 'cable', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Face away from a low pulley', 'Raise in front to shoulder height', 'Lower slowly'],
    animation: 'front-raise-cable',
  },
  'Front Raise (Barbell)': {
    primary: ['frontDelts'], secondary: ['sideDelts'], equipment: 'barbell', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Hands shoulder-width', 'Raise the bar to shoulder height', 'No swinging'],
    animation: 'front-raise-barbell',
  },
  'Lateral Raise (Machine)': {
    primary: ['sideDelts'], secondary: ['upperBack'], equipment: 'machine', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Shoulders in line with the pivots', 'Lead with the elbows', 'Raise to shoulder height'],
    animation: 'lateral-raise-machine',
  },
  'Lateral Raise (Band)': {
    primary: ['sideDelts'], secondary: ['upperBack'], equipment: 'band', pattern: 'raise', pose: 'lateralRaise',
    cues: ['Stand on the band', 'Lead with the elbows', 'Raise to shoulder height'],
  },
  'Upright Row (Dumbbell)': {
    primary: ['sideDelts', 'upperBack'], secondary: ['frontDelts', 'biceps'], equipment: 'dumbbell', pattern: 'verticalPull', pose: 'highPull',
    cues: ['Dumbbells in front of the thighs', 'Lead with the elbows', 'Elbows no higher than the shoulders'],
    animation: 'upright-row-dumbbell',
  },
  'Upright Row (Cable)': {
    primary: ['sideDelts', 'upperBack'], secondary: ['frontDelts', 'biceps'], equipment: 'cable', pattern: 'verticalPull', pose: 'highPull',
    cues: ['Bar on a low pulley', 'Lead with the elbows', 'Elbows no higher than the shoulders'],
    animation: 'upright-row-cable',
  },
  'Reverse Pec Deck (Machine)': {
    primary: ['rearDelts'], secondary: ['upperBack'], equipment: 'machine', pattern: 'fly', pose: 'lateralRaise',
    cues: ['Chest against the pad', 'Arms out wide, slight bend', 'Squeeze the shoulder blades, then return slowly'],
    animation: 'reverse-pec-deck-machine',
    aka: ['rear delt fly', 'deltoid fly', 'rear delt machine'],
  },
  'Rear Delt Fly (Cable)': {
    primary: ['rearDelts'], secondary: ['upperBack'], equipment: 'cable', pattern: 'fly', pose: 'lateralRaise',
    cues: ['Cables crossed at shoulder height', 'Pull the hands out and back', 'Arms nearly straight'],
    animation: 'rear-delt-fly-cable',
  },
  'Pull Apart (Band)': {
    primary: ['rearDelts'], secondary: ['upperBack'], equipment: 'band', pattern: 'fly', pose: 'lateralRaise',
    cues: ['Band at chest height, arms straight', 'Pull it apart to the chest', 'Squeeze the shoulder blades together'],
  },
  // Arms
  'Bicep Curl (Barbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Elbows pinned to your sides', 'No swinging', 'Lower all the way'],
    animation: 'bicep-curl-barbell',
  },
  'Bicep Curl (Dumbbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Elbows pinned to your sides', 'Turn the palms up as you curl', 'Lower all the way'],
    animation: 'bicep-curl-dumbbell',
  },
  'Bicep Curl (Cable)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'cable', pattern: 'curl', pose: 'curl',
    cues: ['Elbows pinned to your sides', 'Curl to the shoulders', 'Lower slowly'],
    animation: 'bicep-curl-cable',
  },
  'Hammer Curl (Dumbbell)': {
    primary: ['biceps', 'forearms'], secondary: [], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Palms facing each other', 'Elbows pinned to your sides', 'No swinging'],
    animation: 'hammer-curl-dumbbell',
    regions: ['brachialis'],
  },
  'Preacher Curl (Barbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Armpits snug on the pad', 'Lower until the arms are almost straight', 'Curl without lifting the elbows'],
    animation: 'preacher-curl-barbell',
    regions: ['bicepsShortHead'],
  },
  'Triceps Pushdown (Cable)': {
    primary: ['triceps'], secondary: [], equipment: 'cable', pattern: 'extension', pose: 'pushdown',
    cues: ['Elbows pinned to your sides', 'Push down until the arms are straight', 'Only the forearms move'],
    animation: 'triceps-pushdown-cable',
    regions: ['tricepsLateralHead'],
  },
  'Overhead Triceps Extension (Cable)': {
    primary: ['triceps'], secondary: [], equipment: 'cable', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['Face away from the pulley', 'Elbows forward, close to the head', 'Straighten the arms fully'],
    animation: 'overhead-triceps-extension-cable',
    regions: ['tricepsLongHead'],
  },
  'Overhead Triceps Extension (Dumbbell)': {
    primary: ['triceps'], secondary: [], equipment: 'dumbbell', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['One dumbbell, both hands', 'Elbows close to the head', 'Lower behind the head, then straighten'],
    animation: 'overhead-triceps-extension-dumbbell',
    regions: ['tricepsLongHead'],
  },
  'Skullcrusher (Barbell)': {
    primary: ['triceps'], secondary: [], equipment: 'barbell', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['Upper arms still, angled slightly back', 'Lower the bar to the forehead', 'Straighten the elbows'],
    animation: 'skullcrusher-barbell',
  },
  'Close Grip Bench Press (Barbell)': {
    primary: ['triceps', 'chest'], secondary: ['frontDelts'], equipment: 'barbell', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Hands about shoulder-width', 'Elbows close to the body', 'Bar to the lower chest'],
    animation: 'close-grip-bench-press-barbell',
  },
  Dip: {
    primary: ['triceps', 'chest'], secondary: ['frontDelts'], equipment: 'bodyweight', pattern: 'verticalPush', pose: 'dip',
    cues: ['Shoulders down, away from the ears', 'Lower until the upper arms are level', 'Lean forward for chest, stay upright for triceps'],
    animation: 'dip',
    regions: ['lowerChest'],
  },

  'Incline Curl (Dumbbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Bench at 45 to 60 degrees', 'Arms hang straight down behind the body', 'Curl without moving the elbows'],
    animation: 'incline-curl-dumbbell',
    regions: ['bicepsLongHead'],
  },
  'Bayesian Curl (Cable)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'cable', pattern: 'curl', pose: 'curl',
    cues: ['Face away from a low pulley', 'Arm starts behind the body', 'Curl without moving the elbow'],
    regions: ['bicepsLongHead'],
  },
  'Drag Curl (Barbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Elbows travel back', 'Drag the bar up the body', 'Lower the same way'],
    animation: 'drag-curl-barbell',
    regions: ['bicepsLongHead'],
  },
  'Preacher Curl (Dumbbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Armpit snug on the pad', 'Lower until the arm is almost straight', 'Curl without lifting the elbow'],
    animation: 'preacher-curl-dumbbell',
    regions: ['bicepsShortHead'],
  },
  'Preacher Curl (Machine)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'machine', pattern: 'curl', pose: 'curl',
    cues: ['Elbows in line with the pivot', 'Lower until the arms are almost straight', 'Curl, then return slowly'],
    animation: 'preacher-curl-machine',
    regions: ['bicepsShortHead'],
  },
  'Spider Curl (Dumbbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Chest on an incline bench', 'Arms hang straight down', 'Curl without moving the elbows'],
    animation: 'spider-curl-dumbbell',
    regions: ['bicepsShortHead'],
  },
  'Concentration Curl (Dumbbell)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Seated, elbow against the inner thigh', 'Curl to the shoulder', 'Lower all the way'],
    animation: 'concentration-curl-dumbbell',
  },
  'Bicep Curl (Machine)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'machine', pattern: 'curl', pose: 'curl',
    cues: ['Elbows in line with the pivot', 'Curl all the way up', 'Lower slowly'],
    animation: 'bicep-curl-machine',
  },
  'Bicep Curl (Band)': {
    primary: ['biceps'], secondary: ['forearms'], equipment: 'band', pattern: 'curl', pose: 'curl',
    cues: ['Stand on the band', 'Elbows pinned to your sides', 'Lower slowly'],
    animation: 'bicep-curl-band',
  },
  'Hammer Curl (Cable)': {
    primary: ['biceps', 'forearms'], secondary: [], equipment: 'cable', pattern: 'curl', pose: 'curl',
    cues: ['Rope on a low pulley, palms facing', 'Elbows pinned to your sides', 'Lower slowly'],
    animation: 'hammer-curl-cable',
    regions: ['brachialis'],
  },
  'Cross Body Hammer Curl (Dumbbell)': {
    primary: ['biceps', 'forearms'], secondary: [], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Palms facing in', 'Curl across the body to the other shoulder', 'Elbow stays at your side'],
    animation: 'cross-body-hammer-curl-dumbbell',
    regions: ['brachialis'],
  },
  'Reverse Curl (Barbell)': {
    primary: ['forearms', 'biceps'], secondary: [], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Palms facing down', 'Elbows pinned to your sides', 'Lower slowly'],
    animation: 'reverse-curl-barbell',
    regions: ['brachialis'],
  },
  'Overhead Triceps Extension (Barbell)': {
    primary: ['triceps'], secondary: [], equipment: 'barbell', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['Hands about shoulder-width', 'Elbows forward, close to the head', 'Lower behind the head, then straighten'],
    animation: 'overhead-triceps-extension-barbell',
    regions: ['tricepsLongHead'],
  },
  'Rope Pushdown (Cable)': {
    primary: ['triceps'], secondary: [], equipment: 'cable', pattern: 'extension', pose: 'pushdown',
    cues: ['Elbows pinned to your sides', 'Spread the rope at the bottom', 'Only the forearms move'],
    animation: 'rope-pushdown-cable',
    regions: ['tricepsLateralHead'],
  },
  'Single Arm Pushdown (Cable)': {
    primary: ['triceps'], secondary: [], equipment: 'cable', pattern: 'extension', pose: 'pushdown',
    cues: ['Elbow pinned to your side', 'Push down until the arm is straight', 'Only the forearm moves'],
    animation: 'single-arm-pushdown-cable',
    regions: ['tricepsLateralHead'],
  },
  'Triceps Pushdown (Band)': {
    primary: ['triceps'], secondary: [], equipment: 'band', pattern: 'extension', pose: 'pushdown',
    cues: ['Band anchored up high', 'Elbows pinned to your sides', 'Push down until the arms are straight'],
    regions: ['tricepsLateralHead'],
  },
  'Reverse Grip Pushdown (Cable)': {
    primary: ['triceps'], secondary: ['forearms'], equipment: 'cable', pattern: 'extension', pose: 'pushdown',
    cues: ['Palms facing up', 'Elbows pinned to your sides', 'Push down until the arms are straight'],
    animation: 'reverse-grip-pushdown-cable',
    regions: ['tricepsMedialHead'],
  },
  'Skullcrusher (Dumbbell)': {
    primary: ['triceps'], secondary: [], equipment: 'dumbbell', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['Palms facing each other', 'Upper arms still', 'Lower the dumbbells beside the head'],
    animation: 'skullcrusher-dumbbell',
  },
  'Triceps Extension (Machine)': {
    primary: ['triceps'], secondary: [], equipment: 'machine', pattern: 'extension', pose: 'tricepsExtension',
    cues: ['Elbows in line with the pivot', 'Straighten the arms fully', 'Return slowly'],
    animation: 'triceps-extension-machine',
  },
  'Triceps Kickback (Dumbbell)': {
    primary: ['triceps'], secondary: [], equipment: 'dumbbell', pattern: 'extension', pose: 'row',
    cues: ['Hinge forward, upper arm level with the body', 'Straighten the arm back', 'Only the forearm moves'],
    animation: 'triceps-kickback-dumbbell',
  },
  'Triceps Kickback (Cable)': {
    primary: ['triceps'], secondary: [], equipment: 'cable', pattern: 'extension', pose: 'row',
    cues: ['Hinge forward, upper arm level with the body', 'Straighten the arm back', 'Only the forearm moves'],
    animation: 'triceps-kickback-cable',
  },
  'Assisted Dip (Machine)': {
    primary: ['triceps', 'chest'], secondary: ['frontDelts'], equipment: 'machine', pattern: 'verticalPush', pose: 'dip',
    cues: ['More weight makes it easier', 'Lower until the upper arms are level', 'Press back up'],
    animation: 'assisted-dip-machine',
  },
  'Bench Dip': {
    primary: ['triceps'], secondary: ['chest', 'frontDelts'], equipment: 'bodyweight', pattern: 'verticalPush', pose: 'dip',
    cues: ['Hands on the bench edge behind you', 'Hips close to the bench', 'Lower until the upper arms are level'],
    animation: 'bench-dip',
  },
  'Diamond Push Up': {
    primary: ['triceps', 'chest'], secondary: ['frontDelts'], equipment: 'bodyweight', pattern: 'horizontalPush', pose: 'pushUp',
    cues: ['Hands together under the chest', 'Elbows close to the body', 'Body in one straight line'],
    animation: 'diamond-push-up',
  },
  'Wrist Curl (Barbell)': {
    primary: ['forearms'], secondary: [], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Forearms on the thighs, palms up', 'Let the bar roll to the fingers', 'Curl the wrists up'],
    animation: 'wrist-curl-barbell',
  },
  'Wrist Curl (Dumbbell)': {
    primary: ['forearms'], secondary: [], equipment: 'dumbbell', pattern: 'curl', pose: 'curl',
    cues: ['Forearms on the thighs, palms up', 'Let the dumbbells roll to the fingers', 'Curl the wrists up'],
    animation: 'wrist-curl-dumbbell',
  },
  'Reverse Wrist Curl (Barbell)': {
    primary: ['forearms'], secondary: [], equipment: 'barbell', pattern: 'curl', pose: 'curl',
    cues: ['Forearms on the thighs, palms down', 'Lower the bar with the wrists', 'Raise the knuckles up'],
    animation: 'reverse-wrist-curl-barbell',
  },
  'Dead Hang': {
    primary: ['forearms'], secondary: ['lats'], equipment: 'bodyweight', pattern: 'carry', pose: 'pullUp',
    cues: ['Hands shoulder-width on the bar', 'Arms straight, shoulders active', 'Hang as long as you can'],
  },
  // Core
  Crunch: {
    primary: ['abs'], secondary: [], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Lower back stays on the floor', 'Curl the ribs toward the hips', 'Hands by the head, no pulling'],
    animation: 'crunch',
  },
  'Cable Crunch (Cable)': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'cable', pattern: 'core', pose: 'crunch',
    cues: ['Kneel with the rope by your head', 'Curl the ribs toward the hips', 'Hips stay still'],
    animation: 'cable-crunch-cable',
  },
  'Russian Twist': {
    primary: ['obliques'], secondary: ['abs'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Lean back with a straight back', 'Turn the shoulders, not just the arms', 'Feet down to make it easier'],
    animation: 'russian-twist',
  },
  'Hanging Leg Raise': {
    primary: ['abs'], secondary: ['obliques', 'forearms'], equipment: 'bodyweight', pattern: 'core', pose: 'legRaise',
    cues: ['Hang still, no swinging', 'Curl the pelvis up as the legs rise', 'Lower slowly'],
    animation: 'hanging-leg-raise',
  },
  'Ab Wheel Rollout': {
    primary: ['abs'], secondary: ['lats', 'obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'rollout',
    cues: ['Start on the knees, hips tucked', 'Roll out with the back flat', 'Pull back with the abs, not the hips'],
    animation: 'ab-wheel-rollout',
  },
  'Woodchop (Cable)': {
    primary: ['obliques'], secondary: ['abs'], equipment: 'cable', pattern: 'core', pose: 'pushdown',
    cues: ['Arms nearly straight', 'Turn through the torso and hips', 'Pivot the back foot'],
    animation: 'woodchop-cable',
  },
  "Farmer's Carry (Dumbbell)": {
    primary: ['forearms', 'upperBack'], secondary: ['abs', 'obliques'], equipment: 'dumbbell', pattern: 'carry', pose: 'walk',
    cues: ['Heavy dumbbells at your sides', 'Stand tall, shoulders back', 'Short, quick steps'],
    animation: 'farmers-carry-dumbbell',
  },

  Plank: {
    primary: ['abs'], secondary: ['obliques', 'frontDelts'], equipment: 'bodyweight', pattern: 'core', pose: 'pushUp',
    cues: ['Forearms under the shoulders', 'Body in one straight line', 'Squeeze the glutes, ribs down'],
  },
  'Side Plank': {
    primary: ['obliques'], secondary: ['abs'], equipment: 'bodyweight', pattern: 'core', pose: 'pushUp',
    cues: ['Elbow or hand under the shoulder', 'Hips up, body straight', 'Don’t let the hips sag'],
    animation: 'side-plank',
  },
  'Dead Bug': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Lower back pressed into the floor', 'Reach the opposite arm and leg out', 'Move slowly'],
    animation: 'dead-bug',
  },
  'Sit Up': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Feet flat, knees bent', 'Curl up all the way', 'Lower slowly'],
    animation: 'sit-up',
  },
  'V Up': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Lie flat, arms overhead', 'Raise the legs and torso together', 'Reach for the toes'],
    animation: 'v-up',
  },
  'Reverse Crunch': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'legRaise',
    cues: ['Knees bent, lower back down', 'Curl the hips off the floor', 'Lower slowly'],
    animation: 'reverse-crunch',
  },
  'Bicycle Crunch': {
    primary: ['obliques', 'abs'], secondary: [], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Shoulders off the floor', 'Elbow toward the opposite knee', 'Straighten the other leg'],
    animation: 'bicycle-crunch',
  },
  'Crunch (Machine)': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'machine', pattern: 'core', pose: 'crunch',
    cues: ['Chest against the pad', 'Curl the ribs toward the hips', 'Return slowly'],
    animation: 'crunch-machine',
    aka: ['ab crunch machine'],
  },
  'Lying Leg Raise': {
    primary: ['abs'], secondary: ['obliques'], equipment: 'bodyweight', pattern: 'core', pose: 'legRaise',
    cues: ['Lower back pressed down', 'Legs straight, raise them to vertical', 'Lower slowly'],
    animation: 'lying-leg-raise',
  },
  'Hanging Knee Raise': {
    primary: ['abs'], secondary: ['obliques', 'forearms'], equipment: 'bodyweight', pattern: 'core', pose: 'legRaise',
    cues: ['Hang still, no swinging', 'Knees up to the chest', 'Lower slowly'],
    animation: 'hanging-knee-raise',
  },
  'Toes to Bar': {
    primary: ['abs'], secondary: ['obliques', 'lats', 'forearms'], equipment: 'bodyweight', pattern: 'core', pose: 'legRaise',
    cues: ['Hang with straight arms', 'Lift the toes to the bar', 'Lower with control'],
  },
  'Mountain Climber': {
    primary: ['abs'], secondary: ['quads', 'frontDelts'], equipment: 'bodyweight', pattern: 'core', pose: 'pushUp',
    cues: ['Hands under the shoulders', 'Drive the knees to the chest in turn', 'Hips stay low'],
    animation: 'mountain-climber',
  },
  'Side Bend (Dumbbell)': {
    primary: ['obliques'], secondary: [], equipment: 'dumbbell', pattern: 'core', pose: 'walk',
    cues: ['Dumbbell in one hand', 'Bend straight to the side', 'Pull up with the other side'],
    animation: 'side-bend-dumbbell',
  },
  'Pallof Press (Band)': {
    primary: ['obliques', 'abs'], secondary: [], equipment: 'band', pattern: 'core', pose: 'walk',
    cues: ['Side-on to the anchor', 'Press the band straight out', 'Don’t let it turn you'],
    animation: 'pallof-press-band',
  },
  Superman: {
    primary: ['lowerBack'], secondary: ['glutes', 'upperBack'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['Lie face down, arms forward', 'Lift the arms and legs together', 'Hold, then lower'],
  },
  'Bird Dog': {
    primary: ['lowerBack', 'abs'], secondary: ['glutes'], equipment: 'bodyweight', pattern: 'core', pose: 'crunch',
    cues: ['On hands and knees, back flat', 'Reach the opposite arm and leg out', 'Hips stay level'],
  },
  'Turkish Get Up (Kettlebell)': {
    primary: ['abs', 'frontDelts'], secondary: ['obliques', 'glutes'], equipment: 'kettlebell', pattern: 'core', pose: 'lunge',
    cues: ['Bell locked out overhead the whole way', 'Eyes on the bell', 'Stand up step by step, then reverse it'],
  },
  // Cardio
  Running: {
    primary: ['quads', 'hamstrings', 'calves'], secondary: ['glutes'], equipment: 'bodyweight', pattern: 'cardio', pose: 'run',
    cues: ['Land under your hips', 'Short, quick steps', 'Relaxed shoulders'],
    animation: 'running',
  },
  Walking: {
    primary: ['quads', 'calves'], secondary: ['glutes', 'hamstrings'], equipment: 'bodyweight', pattern: 'cardio', pose: 'walk',
    cues: ['Stand tall', 'Heel, then toe', 'Let the arms swing'],
  },
  Cycling: {
    primary: ['quads'], secondary: ['glutes', 'hamstrings', 'calves'], equipment: 'bodyweight', pattern: 'cardio', pose: 'cycle',
    cues: ['Saddle high enough for a slight knee bend at the bottom', 'Smooth circles', 'Relaxed grip and shoulders'],
    animation: 'cycling',
  },
  'Rowing (Machine)': {
    primary: ['upperBack', 'lats', 'quads'], secondary: ['glutes', 'hamstrings', 'biceps'], equipment: 'machine', pattern: 'cardio', pose: 'seatedRow',
    cues: ['Drive with the legs first', 'Then lean back and pull to the lower ribs', 'Arms, body, then legs on the way back'],
  },
  'Elliptical (Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'calves'], equipment: 'machine', pattern: 'cardio', pose: 'walk',
    cues: ['Stand tall, don’t lean on the handles', 'Push through the whole foot', 'Push and pull the handles'],
    animation: 'elliptical-machine',
  },
  'Stair Climber (Machine)': {
    primary: ['quads', 'glutes'], secondary: ['calves', 'hamstrings'], equipment: 'machine', pattern: 'cardio', pose: 'walk',
    cues: ['Stand tall, light hands on the rails', 'Whole foot on each step', 'Steady pace'],
    animation: 'stair-climber-machine',
  },
  'Jump Rope': {
    primary: ['calves'], secondary: ['quads', 'forearms'], equipment: 'bodyweight', pattern: 'cardio', pose: 'run',
    cues: ['Turn the rope with the wrists', 'Small hops on the balls of the feet', 'Elbows close to your sides'],
    animation: 'jump-rope',
  },
  Swimming: {
    primary: ['lats', 'upperBack'], secondary: ['frontDelts', 'triceps', 'abs'], equipment: 'bodyweight', pattern: 'cardio', pose: 'walk',
    cues: ['Long body, face down', 'Breathe every few strokes', 'Steady kicks from the hips'],
  },

  // Machines and Smith machine lifts, added once Forge was on the phone
  'Decline Chest Press (Machine)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'machine', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Handles level with the lower chest', 'Back flat against the pad', 'Press down and out, then return slowly'],
    regions: ['lowerChest'],
    aka: ['hammer strength decline press'],
  },
  'Bench Press (Smith Machine)': {
    primary: ['chest'], secondary: ['triceps', 'frontDelts'], equipment: 'machine', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Bench set so the bar meets mid-chest', 'Shoulder blades pinned back', 'Twist the bar off the hooks, lower under control'],
    regions: ['middleChest'],
  },
  'Incline Bench Press (Smith Machine)': {
    primary: ['chest', 'frontDelts'], secondary: ['triceps'], equipment: 'machine', pattern: 'horizontalPush', pose: 'bench',
    cues: ['Bench at 30 to 45 degrees', 'Bar to the upper chest', 'Shoulder blades pinned back'],
    regions: ['upperChest'],
  },
  'Pullover (Machine)': {
    primary: ['lats', 'chest'], secondary: ['triceps'], equipment: 'machine', pattern: 'fly', pose: 'tricepsExtension',
    cues: ['Shoulders in line with the pivot', 'Drive with the elbows, not the hands', 'Let the arms go back for a full stretch'],
    aka: ['nautilus pullover'],
  },
  'T-Bar Row (Machine)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'machine', pattern: 'horizontalPull', pose: 'row',
    cues: ['Chest on the pad', 'Pull the handles to the chest', 'Squeeze the shoulder blades together'],
    aka: ['chest supported t-bar row'],
  },
  'High Row (Machine)': {
    primary: ['lats', 'upperBack'], secondary: ['biceps', 'rearDelts'], equipment: 'machine', pattern: 'horizontalPull', pose: 'pulldown',
    cues: ['Thighs under the pads', 'Pull down and back toward the hips', 'Chest up, squeeze at the bottom'],
    aka: ['iso lateral high row', 'hammer strength high row'],
  },
  'Low Row (Machine)': {
    primary: ['lats', 'upperBack'], secondary: ['biceps', 'rearDelts'], equipment: 'machine', pattern: 'horizontalPull', pose: 'seatedRow',
    cues: ['Chest against the pad', 'Pull the elbows back past the body', 'Stretch forward without rounding'],
    aka: ['iso lateral low row', 'hammer strength low row'],
  },
  'Chest Supported Row (Machine)': {
    primary: ['upperBack', 'lats'], secondary: ['biceps', 'rearDelts'], equipment: 'machine', pattern: 'horizontalPull', pose: 'seatedRow',
    cues: ['Chest against the pad', 'Pull the handles to the stomach', 'Squeeze the shoulder blades together'],
    aka: ['iso lateral row', 'hammer strength row'],
  },
  'Back Extension (Machine)': {
    primary: ['lowerBack'], secondary: ['glutes', 'hamstrings'], equipment: 'machine', pattern: 'hinge', pose: 'hinge',
    cues: ['Pad across the upper back', 'Extend until the body is straight, no further', 'Return slowly'],
    aka: ['lower back machine'],
  },
  'Shrug (Machine)': {
    primary: ['upperBack'], secondary: ['forearms'], equipment: 'machine', pattern: 'raise', pose: 'highPull',
    cues: ['Arms straight', 'Shoulders straight up to the ears', 'Pause, then lower slowly'],
  },
  'Shoulder Press (Smith Machine)': {
    primary: ['frontDelts'], secondary: ['sideDelts', 'triceps'], equipment: 'machine', pattern: 'verticalPush', pose: 'overheadPress',
    cues: ['Bench upright, bar just in front of the face', 'Lower to the chin', 'Press straight up'],
  },
  'Squat (Smith Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'machine', pattern: 'squat', pose: 'squat',
    cues: ['Feet a little in front of the bar', 'Knees track over the toes', 'Hips to just below the knees'],
  },
  'Split Squat (Smith Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'machine', pattern: 'lunge', pose: 'lunge',
    cues: ['Long stance, front foot ahead of the bar', 'Back knee straight down', 'Drive through the front heel'],
  },
  'Romanian Deadlift (Smith Machine)': {
    primary: ['hamstrings', 'glutes'], secondary: ['lowerBack'], equipment: 'machine', pattern: 'hinge', pose: 'hinge',
    cues: ['Push the hips back, knees soft', 'Bar close to the legs', 'Stop when the hamstrings stretch'],
  },
  'Pendulum Squat (Machine)': {
    primary: ['quads'], secondary: ['glutes'], equipment: 'machine', pattern: 'squat', pose: 'squat',
    cues: ['Back and hips against the pad', 'Sink as deep as you can control', 'Knees travel over the toes'],
  },
  'Belt Squat (Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'adductors'], equipment: 'machine', pattern: 'squat', pose: 'squat',
    cues: ['Belt around the hips', 'Chest up, light hands on the rails', 'Sit straight down between the feet'],
  },
  'V Squat (Machine)': {
    primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'machine', pattern: 'squat', pose: 'squat',
    cues: ['Shoulders under the pads', 'Feet shoulder-width on the platform', 'Knees track over the toes'],
  },
  'Standing Leg Curl (Machine)': {
    primary: ['hamstrings'], secondary: ['calves'], equipment: 'machine', pattern: 'curl', pose: 'legCurl',
    cues: ['Hips square, thigh against the pad', 'Curl the heel toward the glute', 'Lower slowly'],
  },
  'Leg Press Calf Raise (Machine)': {
    primary: ['calves'], secondary: [], equipment: 'machine', pattern: 'calf', pose: 'legPress',
    cues: ['Balls of the feet on the platform edge', 'Knees straight but not locked', 'Full stretch, then push through the toes'],
  },
  'Hip Thrust (Machine)': {
    primary: ['glutes'], secondary: ['hamstrings', 'quads'], equipment: 'machine', pattern: 'hinge', pose: 'hipThrust',
    cues: ['Belt or pad across the hips', 'Shins vertical at the top', 'Squeeze the glutes at the top'],
    aka: ['glute drive'],
  },
  'Glute Kickback (Machine)': {
    primary: ['glutes'], secondary: ['hamstrings'], equipment: 'machine', pattern: 'hinge', pose: 'hipThrust',
    cues: ['Chest on the pad, hips square', 'Push the foot straight back', 'Don’t arch the lower back'],
  },
  'Seated Dip (Machine)': {
    primary: ['triceps'], secondary: ['chest', 'frontDelts'], equipment: 'machine', pattern: 'verticalPush', pose: 'dip',
    cues: ['Back against the pad', 'Press the handles down to straight arms', 'Return until the elbows reach 90 degrees'],
    aka: ['triceps dip machine'],
  },
  'Torso Rotation (Machine)': {
    primary: ['obliques'], secondary: ['abs'], equipment: 'machine', pattern: 'core', pose: 'crunch',
    cues: ['Knees locked in, hips still', 'Turn through the torso', 'Slow both ways'],
    aka: ['rotary torso', 'oblique twist machine'],
  },
}

/** A lift you added: its muscle group's muscles, movement and drawing. */
const GROUP_DEFAULTS: Record<string, Pick<LiftInfo, 'primary' | 'secondary' | 'pattern' | 'pose'>> = {
  Chest: { primary: ['chest'], secondary: ['triceps', 'frontDelts'], pattern: 'horizontalPush', pose: 'bench' },
  Back: { primary: ['lats', 'upperBack'], secondary: ['biceps'], pattern: 'horizontalPull', pose: 'row' },
  Legs: { primary: ['quads', 'glutes'], secondary: ['hamstrings'], pattern: 'squat', pose: 'squat' },
  Shoulders: { primary: ['frontDelts', 'sideDelts'], secondary: ['triceps'], pattern: 'verticalPush', pose: 'overheadPress' },
  Arms: { primary: ['biceps', 'triceps'], secondary: ['forearms'], pattern: 'curl', pose: 'curl' },
  Core: { primary: ['abs'], secondary: ['obliques'], pattern: 'core', pose: 'crunch' },
  Cardio: { primary: ['quads'], secondary: ['glutes', 'hamstrings', 'calves'], pattern: 'cardio', pose: 'run' },
  Other: { primary: [], secondary: [], pattern: 'carry', pose: 'walk' },
}

/**
 * The equipment in a lift's name, like the built-ins: "Squat (Barbell)" → barbell; none named → bodyweight. A Smith
 * machine counts as a machine: it's one where your equipment is concerned.
 */
export const equipmentOf = (name: string): Equipment =>
  (name.match(/\((?:smith )?(barbell|dumbbell|cable|machine|kettlebell|band)\)/i)?.[1].toLowerCase() as Equipment | undefined) ?? 'bodyweight'

/** A built-in's catalog entry, or for a lift you added, its group's defaults and the equipment in its name. */
export function liftInfo(exercise: Pick<Exercise, 'name' | 'muscleGroup'>): LiftInfo {
  // hasOwn, so a lift you named "constructor" or "toString" isn't looked up on every object's prototype.
  if (Object.hasOwn(LIFTS, exercise.name)) return LIFTS[exercise.name]
  return { ...(GROUP_DEFAULTS[exercise.muscleGroup] ?? GROUP_DEFAULTS.Other), equipment: equipmentOf(exercise.name), cues: [] }
}

/**
 * The muscles a whole workout works, for its body figure: each one once, and one that's a main muscle of any of its
 * exercises isn't listed as only helping. `done` is its sets or planned exercises.
 */
export function workoutMuscles(done: { exerciseId: number }[], exercises: Exercise[]): Pick<LiftInfo, 'primary' | 'secondary'> {
  const ids = new Set(done.map((d) => d.exerciseId))
  const lifts = exercises.filter((e) => ids.has(e.id)).map(liftInfo)
  const primary = new Set(lifts.flatMap((lift) => lift.primary))
  const secondary = new Set(lifts.flatMap((lift) => lift.secondary).filter((muscle) => !primary.has(muscle)))
  return { primary: [...primary], secondary: [...secondary] }
}

/**
 * Whether a search matches an exercise: every word typed, in any order, starts a word of its name or of another name
 * gyms use for it. So "delt fly machine" and "deltoid fly" both find Reverse Pec Deck (Machine).
 */
export function searchMatches(exercise: Pick<Exercise, 'name'>, query: string): boolean {
  const aka = Object.hasOwn(LIFTS, exercise.name) ? (LIFTS[exercise.name].aka ?? []) : []
  const words = [exercise.name, ...aka].join(' ').toLowerCase().split(/[^\p{L}\p{N}']+/u)
  return query.toLowerCase().split(/[^\p{L}\p{N}']+/u).every((typed) => words.some((word) => word.startsWith(typed)))
}

/** A new lift's name with its equipment in parentheses, like the built-ins, unless it's bodyweight or already named. */
export const nameWithEquipment = (name: string, equipment: Equipment) =>
  equipment === 'bodyweight' || equipmentOf(name) !== 'bodyweight' ? name : `${name} (${EQUIPMENT_LABELS[equipment]})`

/** "front delts" for frontDelts. */
const muscleName = (muscle: Muscle) => muscle.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)

/** "Works chest · helps triceps, front delts"; empty when nothing is known (a lift you added under Other). */
export function musclesWorked({ primary, secondary }: Pick<LiftInfo, 'primary' | 'secondary'>): string {
  const parts: string[] = []
  if (primary.length) parts.push(`Works ${primary.map(muscleName).join(', ')}`)
  if (secondary.length) parts.push(`helps ${secondary.map(muscleName).join(', ')}`)
  return parts.join(' · ')
}

/** What the exercise chips have chosen: a muscle group, then one of its muscles, then a region of that muscle. */
export interface MuscleFilter {
  group?: string
  muscle?: Muscle
  region?: Region
}

/**
 * The rows of chips under the muscle groups: the chosen group's muscles, and the chosen muscle's regions. A group of
 * one muscle (Chest) goes straight to that muscle's regions.
 */
export function filterChips({ group, muscle }: MuscleFilter): { muscles: Muscle[]; regions: Region[] } {
  const muscles = (group && GROUP_MUSCLES[group]) || []
  const only = muscles.length === 1 ? muscles[0] : undefined
  const regionsOf = muscle ?? only
  return {
    muscles: only ? [] : muscles,
    regions: regionsOf ? (Object.keys(REGIONS) as Region[]).filter((region) => REGIONS[region].muscle === regionsOf) : [],
  }
}

/**
 * The filter after tapping a chip: a group starts over, a muscle clears the region chosen under the last one, and
 * tapping the chosen muscle or region again clears it.
 */
export function tapChip(filter: MuscleFilter, chip: { group?: string } | { muscle: Muscle } | { region: Region }): MuscleFilter {
  if ('muscle' in chip) return { group: filter.group, muscle: filter.muscle === chip.muscle ? undefined : chip.muscle }
  if ('region' in chip) return { ...filter, region: filter.region === chip.region ? undefined : chip.region }
  return { group: chip.group }
}

/**
 * Whether an exercise is under what the chips have chosen. A muscle or region narrows its group to the built-ins it's
 * a main muscle or region of; a lift you added has only its muscle group, so it's listed under that alone.
 */
export function inFilter(exercise: Pick<Exercise, 'name' | 'muscleGroup'>, { group, muscle, region }: MuscleFilter): boolean {
  if (group && exercise.muscleGroup !== group) return false
  if (!muscle && !region) return true
  if (!Object.hasOwn(LIFTS, exercise.name)) return false
  const lift = LIFTS[exercise.name]
  return (!muscle || lift.primary.includes(muscle)) && (!region || (lift.regions ?? []).includes(region))
}

/**
 * A lift's main muscle and the part of it the lift favors, for list rows: "Triceps · Long head", or just "Lats". A lift
 * you added, and cardio, show their muscle group.
 */
export function muscleDetail(exercise: Pick<Exercise, 'name' | 'muscleGroup'>): string {
  if (!Object.hasOwn(LIFTS, exercise.name)) return exercise.muscleGroup
  const lift = LIFTS[exercise.name]
  if (lift.pattern === 'cardio') return exercise.muscleGroup
  const regions = lift.regions ?? []
  const muscle = regions.length ? REGIONS[regions[0]].muscle : lift.primary[0]
  const parts = regions.filter((region) => REGIONS[region].muscle === muscle).map((region) => REGIONS[region].label)
  return [MUSCLE_LABELS[muscle], ...(parts.length ? [parts.join(', ')] : [])].join(' · ')
}
