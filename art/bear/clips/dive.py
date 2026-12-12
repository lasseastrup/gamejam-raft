"""The dive: a launch forward into a flat, reaching stretch (catching a package on the way), landing on the belly;
and the belly slide that follows, paws ahead, a little wiggle. Slide_Fast rolls the bear back up."""

LAUNCH = {
	'hips': (0.0, 0.0, 0.0), 'pelvis': (28, 0, 0), 'Spine_02': (8, 0, 0), 'Neck': (-10, 0, 0), 'Head': (-10, 0, 0),
	'hand_L': (-0.2, -0.35, 0.2), 'hand_R': (-0.2, -0.35, 0.2), 'elbow_L': (-0.3, 0.6, 0.5), 'elbow_R': (-0.3, 0.6, 0.5),
	'ankle_L': (-0.1, 0.05, 0.0), 'ankle_R': (0.15, 0.12, 0.0),
}
REACH = {
	'hips': (0.0, 0.25, 0.0), 'pelvis': (78, 0, 0), 'Spine_02': (6, 0, 0), 'Spine_03': (2, 0, 0), 'Neck': (-35, 0, 0),
	'Head': (-35, 0, 0),
	'hand_L': (0.1, 0.44, 0.1), 'hand_R': (0.1, 0.44, 0.1), 'elbow_L': (0.2, 0.0, 1.0), 'elbow_R': (0.2, 0.0, 1.0),
	'legs': 1.0, 'ankle_L': (-0.04, 0.04, 0.03), 'ankle_R': (-0.04, 0.06, 0.03), 'knee_L': (1, 0, 0.1),
	'knee_R': (1, 0, 0.1), 'foot_L': (-55, 0, 0), 'foot_R': (-55, 0, 0),
}
BELLY = {
	'hips': (0.0, -0.11, 0.0), 'pelvis': (84, 0, 0), 'Spine_02': (4, 0, 0), 'Spine_03': (0, 0, 0), 'Neck': (-40, 0, 0),
	'Head': (-35, 0, 0),
	'hand_L': (0.08, 0.42, 0.18), 'hand_R': (0.08, 0.42, 0.18), 'elbow_L': (0.2, 0.0, 1.0), 'elbow_R': (0.2, 0.0, 1.0),
	'legs': 1.0, 'ankle_L': (-0.02, 0.0, 0.06), 'ankle_R': (-0.02, 0.0, 0.06), 'knee_L': (1, 0, 0.1),
	'knee_R': (1, 0, 0.1), 'foot_L': (-60, 0, 0), 'foot_R': (-60, 0, 0),
}


def wiggle(roll):
	return {'Spine_02': (4, 0, roll), 'Spine_03': (0, 0, roll), 'Head': (-35, 0, -roll)}


CLIPS = {
	'Dive': {'ground': False, 'keys': [(0.0, LAUNCH), (0.15, REACH, 'out'), (0.5, {'hips': (0.0, 0.18, 0.0)})]},
	'Belly_Slide': {'ground': False, 'keys': [
		(0.0, dict(BELLY, **wiggle(4))), (0.5, wiggle(-4)), (1.0, wiggle(4))]},
}
