"""The throw: both paws carry the package up behind the head (wind-up), fling it forward (release at 0.2 s, the sim's
throw event) and follow through. The runtime plays it on the arms and spine over the legs' own clip."""

HOLD = {
	'hand_L': (0.3, -0.18, -0.04), 'hand_R': (0.3, -0.18, -0.04), 'elbow_L': (-0.3, -0.6, 0.8), 'elbow_R': (-0.3, -0.6, 0.8),
}
WINDUP = {
	'pelvis': (-4, 0, 0), 'Spine_02': (-12, 0, 0), 'Spine_03': (-8, 0, 0), 'Head': (6, 0, 0),
	'hand_L': (-0.08, 0.36, 0.02), 'hand_R': (-0.08, 0.36, 0.02), 'elbow_L': (0.2, 0.4, 1.0), 'elbow_R': (0.2, 0.4, 1.0),
	'ankle_L': (0.14, 0.0, 0.0), 'ankle_R': (-0.08, 0.0, 0.0),
}
RELEASE = {
	'pelvis': (6, 0, 0), 'Spine_02': (14, 0, 0), 'Spine_03': (10, 0, 0), 'Head': (-6, 0, 0),
	'hand_L': (0.42, 0.14, 0.04), 'hand_R': (0.42, 0.14, 0.04), 'elbow_L': (0.0, -0.8, 0.6), 'elbow_R': (0.0, -0.8, 0.6),
}
FOLLOW = {
	'pelvis': (8, 0, 0), 'Spine_02': (12, 0, 0), 'Spine_03': (6, 0, 0), 'Head': (-4, 0, 0),
	'hand_L': (0.3, -0.3, 0.12), 'hand_R': (0.3, -0.3, 0.12), 'elbow_L': (-0.4, -0.5, 0.8), 'elbow_R': (-0.4, -0.5, 0.8),
}

CLIPS = {
	'Throw': {'keys': [(0.0, HOLD), (0.13, WINDUP, 'out'), (0.2, RELEASE, 'in'), (0.36, FOLLOW, 'out'), (0.6, {
		'pelvis': (2, 0, 0), 'Spine_02': (4, 0, 0), 'Spine_03': (2, 0, 0), 'Head': (0, 0, 0),
		'hand_L': (0.08, -0.4, 0.14), 'hand_R': (0.08, -0.4, 0.14), 'ankle_L': (0.0, 0.0, 0.0),
		'ankle_R': (0.0, 0.0, 0.0)})]},
}
