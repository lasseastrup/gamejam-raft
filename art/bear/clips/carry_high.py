"""The two-paw carry: a package held in front of the chest, paws on its sides, elbows down and out, the upper body
leaning back a touch against the load. Featherless's Hands_Hold_Up keys only the right arm (its left stays in the bind
pose, straight out), so the runtime plays this on both arms instead. Poses: see scripted_pose() in build_bear.py."""

HOLD = {
	'hand_L': (0.3, -0.2, -0.02), 'hand_R': (0.3, -0.2, -0.02),
	'elbow_L': (-0.3, -1.0, 0.55), 'elbow_R': (-0.3, -1.0, 0.55),
	'handturn_L': (0, 0, 70), 'handturn_R': (0, 0, 70),
	'Spine_02': (-3, 0, 0), 'Spine_03': (-2, 0, 0),
}

CLIPS = {
	'Carry_High': {'keys': [(0.0, HOLD), (1.0, {})]},
}
