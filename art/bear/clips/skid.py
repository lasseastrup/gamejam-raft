"""The skid: the bear digs in and leans back, a paw thrown forward to brake, arms out for balance. It plays while the
bear brakes hard or turns about (its velocity against the stick)."""

SKID = {
	'hips': (-0.04, -0.1, 0.0), 'pelvis': (-14, 0, 0), 'Spine_02': (-10, 0, 0), 'Spine_03': (-6, 0, 0), 'Neck': (6, 0, 0),
	'Head': (10, 0, 0),
	'hand_L': (-0.12, -0.05, 0.4), 'hand_R': (-0.05, -0.12, 0.42), 'elbow_L': (-0.2, -1.0, 0.3), 'elbow_R': (-0.2, -1.0, 0.3),
	'ankle_L': (0.3, 0.02, 0.06), 'ankle_R': (-0.12, 0.0, 0.02), 'knee_L': (1, 0.4, 0.15), 'knee_R': (1, 0, 0.2),
	'foot_L': (-22, 0, 0),
}

CLIPS = {
	'Skid': {'keys': [(0.0, {'pelvis': (-4, 0, 0)}), (0.12, SKID, 'out'), (0.4, {'hand_L': (-0.1, -0.02, 0.42)})]},
}
