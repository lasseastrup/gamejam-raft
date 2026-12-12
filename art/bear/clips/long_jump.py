"""The long jump: a stretched leap, arms flung ahead (along the spine: hands are placed in the chest's frame) and legs
trailing, the legs swinging through for the landing.
It lasts about the jump's own flight (0.9 s at the rules' 7 m/s, 0.9 m top and 9 m/s² gravity); the runtime holds the
last frame if the flight runs longer. The root is the capsule's bottom, so in the air the body is raised to stay in
the capsule while it lies forward."""

LAUNCH = {
	'hips': (0.0, 0.05, 0.0), 'pelvis': (30, 0, 0), 'Spine_02': (10, 0, 0), 'Spine_03': (5, 0, 0), 'Neck': (-10, 0, 0),
	'Head': (-15, 0, 0),
	'hand_L': (-0.25, -0.32, 0.18), 'hand_R': (-0.25, -0.32, 0.18), 'elbow_L': (-0.3, 0.6, 0.5), 'elbow_R': (-0.3, 0.6, 0.5),
	'ankle_L': (0.22, 0.28, 0.0), 'ankle_R': (-0.28, 0.12, 0.0), 'knee_L': (1, 0.4, 0.1), 'knee_R': (1, -0.2, 0.1),
	'foot_R': (-30, 0, 0),
}
STRETCH = {
	'hips': (0.0, 0.32, 0.0), 'pelvis': (62, 0, 0), 'Spine_02': (8, 0, 0), 'Spine_03': (4, 0, 0), 'Neck': (-25, 0, 0),
	'Head': (-28, 0, 0),
	'hand_L': (0.12, 0.42, 0.13), 'hand_R': (0.12, 0.42, 0.13), 'elbow_L': (0.2, 0.0, 1.0), 'elbow_R': (0.2, 0.0, 1.0),
	'legs': 1.0, 'ankle_L': (-0.06, 0.05, 0.02), 'ankle_R': (-0.12, 0.1, 0.0), 'knee_L': (1, 0, 0.1), 'knee_R': (1, 0, 0.1),
	'foot_L': (-45, 0, 0), 'foot_R': (-50, 0, 0),
}
GLIDE = {
	'pelvis': (58, 0, 0), 'hand_L': (0.1, 0.4, 0.22), 'hand_R': (0.1, 0.4, 0.22), 'ankle_L': (-0.04, 0.08, 0.04),
	'ankle_R': (-0.1, 0.12, 0.0),
}
TOUCH = {
	'hips': (0.0, 0.12, 0.0), 'pelvis': (18, 0, 0), 'Spine_02': (8, 0, 0), 'Spine_03': (4, 0, 0), 'Neck': (-5, 0, 0),
	'Head': (-8, 0, 0),
	'hand_L': (0.25, -0.12, 0.32), 'hand_R': (0.25, -0.12, 0.32), 'elbow_L': (-0.5, -0.3, 0.8), 'elbow_R': (-0.5, -0.3, 0.8),
	'legs': 0.0, 'ankle_L': (0.28, 0.12, 0.02), 'ankle_R': (0.2, 0.1, 0.0), 'knee_L': (1, 0.6, 0.15), 'knee_R': (1, 0.6, 0.15),
	'foot_L': (10, 0, 0), 'foot_R': (10, 0, 0),
}

CLIPS = {
	'Long_Jump': {'ground': False, 'keys': [
		(0.0, LAUNCH), (0.16, STRETCH, 'out'), (0.6, GLIDE, 'inout'), (0.9, TOUCH, 'inout')]},
}
