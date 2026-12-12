"""The ground pound: a tuck and a forward spin while the bear hangs in the air (0.25 s; the clip is 8 frames), then the slam, straight down,
paws up. The squash on impact is Landing_Medium and the runtime's squash and stretch."""

AIR = {
	'hips': (0.0, 0.2, 0.0), 'hand_L': (0.1, -0.1, 0.3), 'hand_R': (0.1, -0.1, 0.3), 'elbow_L': (-0.4, -0.5, 0.8),
	'elbow_R': (-0.4, -0.5, 0.8), 'ankle_L': (0.05, 0.12, 0.0), 'ankle_R': (-0.05, 0.08, 0.0),
}
TUCK = {
	'hips': (0.0, 0.42, 0.0), 'Spine_02': (22, 0, 0), 'Spine_03': (18, 0, 0), 'Neck': (12, 0, 0), 'Head': (8, 0, 0),
	'hand_L': (0.32, -0.38, -0.02), 'hand_R': (0.32, -0.38, -0.02), 'elbow_L': (0.2, -0.5, 1.0), 'elbow_R': (0.2, -0.5, 1.0),
	'legs': 1.0, 'ankle_L': (0.24, 0.3, 0.02), 'ankle_R': (0.24, 0.3, 0.02), 'knee_L': (1, 0.6, 0.2),
	'knee_R': (1, 0.6, 0.2), 'foot_L': (-30, 0, 0), 'foot_R': (-30, 0, 0),
}


def spun(pose, pitch):
	out = dict(pose)
	out['pelvis'] = (pitch, 0, 0)
	return out


SLAM = {
	'hips': (0.0, 0.25, 0.0), 'pelvis': (0, 0, 0), 'Spine_02': (-4, 0, 0), 'Spine_03': (-4, 0, 0), 'Neck': (8, 0, 0),
	'Head': (10, 0, 0),
	'hand_L': (0.0, 0.42, 0.16), 'hand_R': (0.0, 0.42, 0.16), 'elbow_L': (0.0, -0.2, 1.0), 'elbow_R': (0.0, -0.2, 1.0),
	'legs': 0.0, 'ankle_L': (0.02, 0.22, -0.04), 'ankle_R': (0.02, 0.22, -0.04), 'knee_L': (1, 0, 0.1),
	'knee_R': (1, 0, 0.1), 'foot_L': (-20, 0, 0), 'foot_R': (-20, 0, 0),
}

CLIPS = {
	'Pound_Tuck': {'ground': False, 'keys': [
		(0.0, AIR), (0.06, spun(TUCK, 40), 'out'), (0.21, spun(TUCK, 320), 'linear'), (0.26667, spun(TUCK, 360), 'out')]},
	'Pound_Slam': {'ground': False, 'keys': [
		(0.0, spun(TUCK, 0)), (0.1, SLAM, 'out'), (0.4, {'hand_L': (0.0, 0.46, 0.2), 'hand_R': (0.0, 0.46, 0.2)})]},
}
