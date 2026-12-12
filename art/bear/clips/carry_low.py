"""The low one-paw carry: a parcel held against the right hip, the elbow out, the body leaning a touch away from it.
The runtime lays the right arm of this clip over whatever the rest of the body plays (docs/BEAR.md §5); the package
itself sits in the paw by IK. Poses: see scripted_pose() in build_bear.py."""

HOLD = {
	'hand_R': (0.2, -0.34, -0.04),
	'elbow_R': (-0.4, -0.6, 0.8),
	'handturn_R': (60, 0, 0),
	'Spine_02': (0, 0, -3),
	'Spine_03': (0, 0, -2),
}

CLIPS = {
	'Carry_Low': {'keys': [(0.0, HOLD), (1.0, {})]},
}
