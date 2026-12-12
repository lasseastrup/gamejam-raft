"""Knocked over and back up: a stagger back, a sit and a roll onto the back, arms flung out; then sitting up, a
crouch on all fours' worth of effort and up again. The stunned state plays them back to back."""

STAGGER = {
	'hips': (-0.06, -0.05, 0.0), 'pelvis': (-18, 0, 0), 'Spine_02': (-10, 0, 0), 'Head': (12, 0, 0),
	'hand_L': (0.3, 0.18, 0.3), 'hand_R': (0.25, 0.25, 0.32), 'elbow_L': (0, -1, 0.5), 'elbow_R': (0, -1, 0.5),
	'ankle_L': (0.1, 0.06, 0.04), 'ankle_R': (-0.26, 0.0, 0.0),
}
SIT = {
	'hips': (-0.16, -0.18, 0.0), 'pelvis': (-40, 0, 0), 'Spine_02': (-10, 0, 0), 'Spine_03': (0, 0, 0), 'Head': (10, 0, 0),
	'hand_L': (0.2, 0.2, 0.4), 'hand_R': (0.2, 0.25, 0.4),
	'ankle_L': (0.3, 0.08, 0.06), 'ankle_R': (0.26, 0.12, 0.06), 'knee_L': (0.6, 1.0, 0.3), 'knee_R': (0.6, 1.0, 0.3),
}
LIE = {
	'hips': (-0.22, -0.12, 0.0), 'pelvis': (-78, 0, 0), 'Spine_02': (-4, 0, 0), 'Spine_03': (0, 0, 0), 'Neck': (10, 0, 0),
	'Head': (16, 0, 0),
	'hand_L': (-0.05, 0.05, 0.46), 'hand_R': (-0.05, 0.05, 0.46), 'elbow_L': (0, -1, 0.3), 'elbow_R': (0, -1, 0.3),
	'ankle_L': (0.34, 0.22, 0.08), 'ankle_R': (0.3, 0.16, 0.1), 'knee_L': (0.6, 1.0, 0.3), 'knee_R': (0.6, 1.0, 0.3),
	'foot_L': (30, 0, 0), 'foot_R': (30, 0, 0),
}
SIT_UP = {
	'hips': (-0.12, -0.2, 0.0), 'pelvis': (-30, 0, 0), 'Spine_02': (10, 0, 0), 'Spine_03': (8, 0, 0), 'Neck': (0, 0, 0),
	'Head': (0, 0, 0),
	'hand_L': (0.3, -0.3, 0.2), 'hand_R': (0.3, -0.3, 0.2), 'elbow_L': (-0.6, -0.5, 0.6), 'elbow_R': (-0.6, -0.5, 0.6),
	'ankle_L': (0.18, 0.0, 0.08), 'ankle_R': (0.12, 0.0, 0.08), 'knee_L': (0.8, 1.0, 0.3), 'knee_R': (0.8, 1.0, 0.3),
	'foot_L': (0, 0, 0), 'foot_R': (0, 0, 0),
}
CROUCH = {
	'hips': (0.04, -0.2, 0.0), 'pelvis': (30, 0, 0), 'Spine_02': (10, 0, 0), 'Spine_03': (4, 0, 0), 'Head': (-15, 0, 0),
	'hand_L': (0.3, -0.3, 0.2), 'hand_R': (0.3, -0.3, 0.2),
	'ankle_L': (0.0, 0.0, 0.04), 'ankle_R': (0.0, 0.0, 0.04), 'knee_L': (1, 0.3, 0.3), 'knee_R': (1, 0.3, 0.3),
}
STAND = {
	'hips': (0.0, -0.02, 0.0), 'pelvis': (0, 0, 0), 'Spine_02': (0, 0, 0), 'Spine_03': (0, 0, 0), 'Head': (0, 0, 0),
	'Neck': (0, 0, 0),
	'hand_L': (0.06, -0.42, 0.14), 'hand_R': (0.06, -0.42, 0.14),
	'ankle_L': (0.0, 0.0, 0.0), 'ankle_R': (0.0, 0.0, 0.0), 'knee_L': (1, 0, 0.15), 'knee_R': (1, 0, 0.15),
}

CLIPS = {
	'Knocked_Down': {'keys': [(0.0, {}), (0.16, STAGGER, 'out'), (0.42, SIT, 'in'), (0.7, LIE, 'out')]},
	'Get_Up': {'keys': [(0.0, LIE), (0.3, SIT_UP, 'inout'), (0.55, CROUCH, 'inout'), (0.86667, STAND, 'inout')]},
}
