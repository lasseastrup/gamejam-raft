"""Builds the bear (before compression): Triband's BearGeneric re-rigged to the Sasquatch's skeleton contract, with
Featherless's on-foot clips retargeted onto it and the clips we script, in one GLB (docs/BEAR.md §1-§3).

Run through `npm run art:bear` (tools/art-bear.ts), which finds the sources and compresses the result. By hand:

    blender --background --factory-startup --python art/bear/build_bear.py -- \
        --bear <BearGeneric.fbx> --rig <Sasquatch_Rig.fbx> --anims <Sasquatch_Animations.fbx> \
        --clips art/bear/clips.json --out <bear.glb> --climbs src/sim/rules/climbs.json [--no-helmet]

Adapted from Triband-gamejam's art/bear/build_bear.py (the skate bear). Everything happens in the Sasquatch's armature
space (z up, the bear facing -y at rest); the glTF exporter turns it into three.js's y up with the bear facing +z.
- The bear is scaled by SCALE, its soles put on z = 0, and its 17 bones renamed under a ground `Root` with the
  Sasquatch's rest frame; the head is re-seated in the bind pose (the source looks at the sky). No `Skateboard` bone:
  18 bones.
- Each frame of each Featherless clip: spine, neck, head, arms and feet turned by the Sasquatch bone's world-space turn
  away from its T-pose; the hips placed as near the Sasquatch's as lets each leg keep the Sasquatch's extension; the
  legs solved by two-bone IK onto the Sasquatch's ankles (lifted by the difference in ankle height, so the soles meet
  the ground where the Sasquatch's do and its stride, and so Featherless's playback rates, carry over); and no sole
  below the ground.
- The two climbs move the body: the hips' rise and advance become the root's path (src/sim/rules/climbs.json, which
  the sim follows), and the clips are exported in place. Climb_High starts from the hang (Ledge_Wall_Idle).
- Scripted clips (art/bear/clips/*.py) are poses keyed on the same bones, solved by the same IK, sampled at 30 fps.
The build is deterministic: the same sources give the same bytes.
"""
import bpy
import importlib.util
import json
import math
import os
import sys
from mathutils import Matrix, Quaternion, Vector

# The scripted clips are imported as modules: no __pycache__ beside them.
sys.dont_write_bytecode = True

FPS = 30
PREFIX = 'Sasquatch@'
# Uniform scale of the bear (as imported it is 2.145 m tall to the top of its helmet): 1.63 m, about the Sasquatch.
SCALE = 0.76
# The legs never straighten past this share of their length (a locked knee reads badly and IK needs the slack).
MAX_EXTENSION = 0.985
# How far below the floor a paw may reach before it is turned flatter (m).
SOLE_SLACK = 0.003
# Where the Sasquatch's own sole goes under the ground, the bear's may follow it only this far (m).
SOLE_UNDER = 0.008
# Planting (looping gaits): a Sasquatch sole this near the ground (once lifted onto it) stands on it, m. Tight: a toe
# dragging forward a centimetre up as the foot swings through is not standing.
PLANT_NEAR = 0.005
# The source bear's bind pose has its head tipped back; neck and head are pitched forward until the muzzle (Head joint
# to the centre of the A4847D muzzle) points REST_FACE_PITCH degrees above level, NECK_SHARE of the turn in the neck.
REST_FACE_PITCH = -2.0
NECK_SHARE = 0.35
MUZZLE = 'A4847D'
# The climbs end with the paws on the ledge, heels this far past its edge (m): where the edge is from the root.
HEEL = 0.05
# The climb's root eases from following the hips to standing under the paws over this last share of the clip.
CLIMB_SETTLE = 0.35

# new name, the bear's bone it comes from, parent, the Sasquatch bone that drives it ('IK': the leg solve)
BONES = [
	('Root', None, None, 'Root'),
	('Spine_01', 'Root', 'Root', 'Spine_01'),
	('Spine_02', 'Spine01', 'Spine_01', 'Spine_02'),
	('Spine_03', 'Spine02', 'Spine_02', 'Spine_03'),
	('Neck', 'Neck', 'Spine_03', 'Head'),
	('Head', 'Head', 'Neck', 'Head'),
]
for _s in ('L', 'R'):
	BONES += [
		('Shoulder_' + _s, 'UpperArm_' + _s, 'Spine_03', 'Shoulder_' + _s),
		('Elbow_' + _s, 'LowerArm_' + _s, 'Shoulder_' + _s, 'Elbow_' + _s),
		('Hand_' + _s, 'Hand_' + _s, 'Elbow_' + _s, 'Hand_' + _s),
		('Thigh_' + _s, 'UpperLeg_' + _s, 'Spine_01', 'IK'),
		('Shin_' + _s, 'LowerLeg_' + _s, 'Thigh_' + _s, 'IK'),
		('Foot_' + _s, 'Foot_' + _s, 'Shin_' + _s, 'Foot_' + _s),
	]
ORDER = [b[0] for b in BONES]  # parents always come first
BEAR_BODY = [b[0] for b in BONES if b[0] != 'Root']
PARENT = {b[0]: b[2] for b in BONES}
GROUP_RENAME = {b[1]: b[0] for b in BONES if b[1]}
SAS_BONES = ['Root', 'Spine_01', 'Spine_02', 'Spine_03', 'Head'] + [
	n + s for s in ('_L', '_R') for n in ('Shoulder', 'Elbow', 'Hand', 'Thigh', 'Shin', 'Foot')]
# The helmet's shell: the colour the game tints (vertex alpha 0).
TINT_MATERIALS = {'00958C', '00625C'}

# The bear's body axes in this space: it faces -y, its left is +x, up is +z.
LEFT = Vector((1, 0, 0))
FWD = Vector((0, -1, 0))
UP = Vector((0, 0, 1))
X = Vector((1, 0, 0))


def log(*a):
	print('[bear]', *a, flush=True)


def import_fbx(path):
	objs_before, acts_before = set(bpy.data.objects), set(bpy.data.actions)
	bpy.ops.import_scene.fbx(filepath=path, use_anim=True, automatic_bone_orientation=False)
	return [o for o in bpy.data.objects if o not in objs_before], [a for a in bpy.data.actions if a not in acts_before]


def activate(obj, *others):
	bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
	for o in bpy.context.view_layer.objects:
		o.select_set(False)
	for o in (obj,) + others:
		o.select_set(True)
	bpy.context.view_layer.objects.active = obj


def disconnect_bones(arm):
	# A connected bone ignores its location curves; the takes move the leg and arm joints a couple of millimetres
	# (three.js's FBXLoader plays them), so every bone is cut loose before evaluating.
	activate(arm)
	bpy.ops.object.mode_set(mode='EDIT')
	for eb in arm.data.edit_bones:
		eb.use_connect = False
	bpy.ops.object.mode_set(mode='OBJECT')


def sole_verts(obj, to_arm, names, feet, below):
	"""(rest position, [(bone, weight)]) of the vertices under `below` carried mostly by the bones in `feet`."""
	out = []
	for v in obj.data.vertices:
		co = to_arm @ v.co
		if co.z > below:
			continue
		ws = [(names[g.group], g.weight) for g in v.groups if g.weight > 0]
		total = sum(w for _, w in ws)
		if total <= 0 or sum(w for n, w in ws if n in feet) / total < 0.5:
			continue
		out.append((co, [(n, w / total) for n, w in ws]))
	return out


def sole_height(verts, pose, rest_inv):
	"""The lowest of these vertices (linear blend skinned): its height above the ground (z = 0)."""
	lo = math.inf
	for co, ws in verts:
		p = Vector((0, 0, 0))
		for n, w in ws:
			p += w * (pose[n] @ (rest_inv[n] @ co))
		lo = min(lo, p.z)
	return lo


def rot(m):
	return m.to_3x3().normalized()


def frame_from(xa, ya):
	"""A rotation whose y is ya and whose x is xa made perpendicular to it."""
	y = ya.normalized()
	x = (xa - y * xa.dot(y)).normalized()
	z = x.cross(y)
	return Matrix((x, y, z)).transposed()


def srgb_to_linear(c):
	return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def body(f=0.0, u=0.0, l=0.0):
	"""A vector given forward, up and to the bear's left."""
	return FWD * f + UP * u + LEFT * l


def turn(spec):
	"""(pitch, yaw, roll) in degrees about the bear's body axes: pitch tips a bone's top forward (about the left axis),
	yaw turns it to the left (about up), roll tips its top to the bear's right (about forward)."""
	if not spec:
		return Matrix.Identity(3)
	p, y, r = (math.radians(v) for v in spec)
	return Matrix.Rotation(y, 3, UP) @ Matrix.Rotation(p, 3, LEFT) @ Matrix.Rotation(r, 3, FWD)


def two_bone(p0, target, l1, l2, pole):
	"""Two-bone IK: the middle joint and the two bones' directions reaching from p0 toward target, the middle joint
	pushed toward `pole`. Returns (mid, t1, t2, end, bend), bend the unit direction the middle joint went."""
	v = target - p0
	d = min(max(v.length, abs(l1 - l2) + 1e-6), (l1 + l2) * (1 - 1e-6))
	u = v.normalized()
	bend = pole - u * pole.dot(u)
	if bend.length < 1e-6:
		bend = FWD - u * FWD.dot(u)
	bend.normalize()
	along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
	mid = p0 + u * along + bend * math.sqrt(max(0.0, l1 * l1 - along * along))
	end = p0 + u * d
	return mid, (mid - p0).normalized(), (end - mid).normalized(), end, bend


# ---- The Sasquatch ---------------------------------------------------------------------------------------------

def read_sasquatch(rig_path, anims_path, clips):
	rig_objs, _ = import_fbx(rig_path)
	rig = next(o for o in rig_objs if o.type == 'ARMATURE')
	rig_mesh = next(o for o in rig_objs if o.type == 'MESH')
	rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}  # armature space, the exact T-pose
	sole = min((rig_mesh.matrix_world @ v.co).z for v in rig_mesh.data.vertices)
	sas = {'rest': rest, 'R0': {n: rot(m) for n, m in rest.items()}, 'ankle': rest['Foot_L'].translation.z - sole,
		'rig': rig, 'rig_mesh': rig_mesh, 'clips': {}}
	to_arm = rig.matrix_world.inverted() @ rig_mesh.matrix_world
	names = [g.name for g in rig_mesh.vertex_groups]
	sas['rest_inv'] = {n: m.inverted() for n, m in rest.items()}
	sas['soles'] = {s: sole_verts(rig_mesh, to_arm, names, {'Foot_' + s, 'Toe_' + s}, sole + 0.05) for s in ('L', 'R')}
	take_objs, take_actions = import_fbx(anims_path)
	arm = next(o for o in take_objs if o.type == 'ARMATURE')
	disconnect_bones(arm)
	disconnect_bones(rig)
	arm.animation_data_create()
	scene = bpy.context.scene
	for clip in clips:
		take = PREFIX + clip.get('take', clip['name'])
		act = next(a for a in take_actions if a.name.endswith('|' + take) and a.name.startswith('Armature'))
		arm.animation_data.action = act
		if act.slots:
			arm.animation_data.action_slot = act.slots[0]
		# Blender numbers a take's frames from 1; the manifest counts from 0, as Featherless's import settings do.
		first = int(round(act.frame_range[0]))
		frames = []
		for f in range(first + clip['from'], first + clip['to'] + 1):
			scene.frame_set(f)
			frames.append({pb.name: pb.matrix.copy() for pb in arm.pose.bones})
		sas['clips'][clip['name']] = frames
	arm.animation_data.action = None
	for o in take_objs:
		bpy.data.objects.remove(o, do_unlink=True)
	log('sasquatch: %d clips, ankle %.4f above the sole' % (len(sas['clips']), sas['ankle']))
	return sas


# ---- The bear --------------------------------------------------------------------------------------------------

def build_bear(bear_path, sas, helmet_on):
	objs, _ = import_fbx(bear_path)
	old_arm = next(o for o in objs if o.type == 'ARMATURE')
	body_mesh = next(o for o in objs if o.type == 'MESH' and o.name.startswith('Body'))
	helmet = next(o for o in objs if o.type == 'MESH' and o.name.startswith('Helmet'))
	old_rest = {b.name: old_arm.matrix_world @ b.matrix_local for b in old_arm.data.bones}
	old_len = {b.name: b.length for b in old_arm.data.bones}

	# Body and helmet into one mesh in world space, the helmet riding on the head alone. Recipients go without.
	meshes = (body_mesh, helmet) if helmet_on else (body_mesh,)
	for o in meshes:
		mw = o.matrix_world.copy()
		o.parent = None
		o.matrix_world = mw
		for mod in list(o.modifiers):
			o.modifiers.remove(mod)
	if helmet_on:
		vg = helmet.vertex_groups.new(name='Head')
		vg.add(list(range(len(helmet.data.vertices))), 1.0, 'REPLACE')
		activate(body_mesh, helmet)
		bpy.ops.object.join()
	else:
		bpy.data.objects.remove(helmet, do_unlink=True)
	bear = body_mesh
	bear.name = 'Bear'
	bear.data.name = 'Bear'
	activate(bear)
	bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
	bear.data.transform(Matrix.Scale(SCALE, 4))
	sole = min(v.co.z for v in bear.data.vertices)
	lift = Matrix.Translation((0, 0, -sole))
	bear.data.transform(lift)
	bear.data.update()

	# Flat colours into face-corner colours (hard borders), alpha 0 on the helmet's shell; one white material.
	mesh = bear.data
	cols = []
	for mat in mesh.materials:
		hexname = mat.name[:6]
		rgb = [srgb_to_linear(int(hexname[i:i + 2], 16) / 255.0) for i in (0, 2, 4)]
		cols.append(rgb + [0.0 if hexname in TINT_MATERIALS else 1.0])
	attr = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
	data = [0.0] * (len(mesh.loops) * 4)
	for poly in mesh.polygons:
		c = cols[poly.material_index]
		for li in poly.loop_indices:
			data[li * 4:li * 4 + 4] = c
	attr.data.foreach_set('color', data)
	mesh.color_attributes.active_color = attr
	mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
	muzzle = [v for p in mesh.polygons if mesh.materials[p.material_index].name[:6] == MUZZLE for v in p.vertices]
	mesh.materials.clear()
	mat = bpy.data.materials.new('Bear')
	mat.diffuse_color = (1, 1, 1, 1)
	mat.roughness = 1.0
	mat.metallic = 0.0
	bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat.node_tree else None
	if bsdf:
		bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
		bsdf.inputs['Roughness'].default_value = 1.0
		bsdf.inputs['Metallic'].default_value = 0.0
	mesh.materials.append(mat)
	for p in mesh.polygons:
		p.material_index = 0
	for uv in list(mesh.uv_layers):
		mesh.uv_layers.remove(uv)

	# The skin: renamed groups, at most four influences, normalised.
	for g in bear.vertex_groups:
		if g.name in GROUP_RENAME:
			g.name = GROUP_RENAME[g.name] + '__new'
	for g in bear.vertex_groups:
		g.name = g.name.replace('__new', '')
	activate(bear)
	bpy.ops.object.vertex_group_clean(group_select_mode='ALL', limit=0.001)
	bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
	bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

	# The new skeleton.
	arm_data = bpy.data.armatures.new('Bear_Rig')
	arm = bpy.data.objects.new('Bear_Rig', arm_data)
	bpy.context.scene.collection.objects.link(arm)
	activate(arm)
	bpy.ops.object.mode_set(mode='EDIT')
	place = lift @ Matrix.Scale(SCALE, 4)
	for name, src, parent, _ in BONES:
		eb = arm_data.edit_bones.new(name)
		eb.head, eb.tail = (0, 0, 0), (0, 0.1, 0)
		if src:
			m = old_rest[src].to_3x3().normalized().to_4x4()
			m.translation = place @ old_rest[src].translation
			eb.matrix = m
			eb.length = old_len[src] * SCALE
		else:
			sas_bone = sas['rig'].data.bones[name]
			eb.matrix = sas_bone.matrix_local.copy()
			eb.length = sas_bone.length
			eb.use_deform = False
		eb.use_connect = False
		if parent:
			eb.parent = arm_data.edit_bones[parent]
	bpy.ops.object.mode_set(mode='OBJECT')
	bear.parent = arm
	mod = bear.modifiers.new('Armature', 'ARMATURE')
	mod.object = arm
	bpy.data.objects.remove(old_arm, do_unlink=True)
	arm.name = arm_data.name = 'Bear_Rig'  # the imported rig had the name; it is the glTF node above Root
	neck_z = arm_data.bones['Neck'].head_local.z
	reseat_head(arm, bear, sorted({i for i in muzzle if bear.data.vertices[i].co.z > neck_z}))
	height = max(v.co.z for v in bear.data.vertices)
	log('bear: scale %.3f, %.3f m tall, %d verts%s' % (SCALE, height, len(bear.data.vertices), '' if helmet_on else ', no helmet'))
	return arm, bear, height


def muzzle_pitch(arm, bear, muzzle):
	"""Degrees above level of the Head joint to the muzzle's centre (the bear faces -y here)."""
	c = sum((bear.data.vertices[i].co for i in muzzle), Vector()) / len(muzzle)
	d = c - arm.data.bones['Head'].head_local
	return math.degrees(math.atan2(d.z, -d.y))


def reseat_head(arm, bear, muzzle):
	"""Pitches neck and head forward in the bind pose (posed, the mesh baked in that pose, the pose made the rest)."""
	before = muzzle_pitch(arm, bear, muzzle)
	total = math.radians(before - REST_FACE_PITCH)
	bones = arm.data.bones
	neck_j, head_j = bones['Neck'].head_local.copy(), bones['Head'].head_local.copy()

	def about(p, angle):  # a turn about the lateral (x) axis through p; positive tips the front (-y) down
		return Matrix.Translation(p) @ Matrix.Rotation(angle, 4, 'X') @ Matrix.Translation(-p)
	neck_m = about(neck_j, total * NECK_SHARE)
	head_m = neck_m @ about(head_j, total * (1 - NECK_SHARE))
	activate(arm)
	bpy.ops.object.mode_set(mode='POSE')
	arm.pose.bones['Neck'].matrix = neck_m @ bones['Neck'].matrix_local
	bpy.context.view_layer.update()
	arm.pose.bones['Head'].matrix = head_m @ bones['Head'].matrix_local
	bpy.context.view_layer.update()
	bpy.ops.object.mode_set(mode='OBJECT')
	activate(bear)
	bpy.ops.object.modifier_apply(modifier=bear.modifiers[0].name)
	activate(arm)
	bpy.ops.object.mode_set(mode='POSE')
	bpy.ops.pose.armature_apply(selected=False)
	bpy.ops.object.mode_set(mode='OBJECT')
	mod = bear.modifiers.new('Armature', 'ARMATURE')
	mod.object = arm
	log('head re-seated: muzzle %.1f deg above level, now %.1f (neck %.1f deg, head %.1f deg)' % (
		before, muzzle_pitch(arm, bear, muzzle), math.degrees(total) * NECK_SHARE, math.degrees(total) * (1 - NECK_SHARE)))


class Rig:
	"""The bear's rest skeleton, for the retarget and the scripted poses."""

	def __init__(self, arm, bear):
		self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
		self.rest_inv = {n: m.inverted() for n, m in self.rest.items()}
		self.T = {n: rot(m) for n, m in self.rest.items()}
		self.h0 = {n: m.translation.copy() for n, m in self.rest.items()}
		self.legs, self.arms = {}, {}
		for s in ('L', 'R'):
			h = self.h0
			self.legs[s] = ((h['Shin_' + s] - h['Thigh_' + s]).length, (h['Foot_' + s] - h['Shin_' + s]).length,
				(h['Shin_' + s] - h['Thigh_' + s]).normalized(), (h['Foot_' + s] - h['Shin_' + s]).normalized())
			self.arms[s] = ((h['Elbow_' + s] - h['Shoulder_' + s]).length, (h['Hand_' + s] - h['Elbow_' + s]).length,
				(h['Elbow_' + s] - h['Shoulder_' + s]).normalized(), (h['Hand_' + s] - h['Elbow_' + s]).normalized())
		# The forearm's turn away from rest, for a hand turned on its forearm in scripted poses.
		self.arm_rest_inv = {s: self.T['Elbow_' + s].inverted() for s in ('L', 'R')}
		ankle_z = self.h0['Foot_L'].z
		names = [g.name for g in bear.vertex_groups]
		self.soles = {s: sole_verts(bear, Matrix.Identity(4), names, {'Foot_' + s}, ankle_z * 0.6) for s in ('L', 'R')}
		# The body below the knees' height, without the paws: what must not go under the ground when lying or sliding.
		paws = {'Foot_L', 'Foot_R', 'Shin_L', 'Shin_R'}
		self.body = [(co, ws) for co, ws in sole_verts(bear, Matrix.Identity(4), names, set(BEAR_BODY), math.inf)
			if sum(w for n, w in ws if n in paws) < 0.5]

	def fk(self, W, child, parent):
		return (W[parent] @ self.rest_inv[parent]) @ self.h0[child]

	def place(self, W, name, rotation, position):
		W[name] = rotation.to_4x4()
		W[name].translation = position

	def leg(self, W, s, ankle, hinge_hint, bend_hint=None):
		"""Two-bone IK of leg `s` onto `ankle`; the knee on the plane whose normal is `hinge_hint` (its lateral axis)."""
		l1, l2, r1, r2 = self.legs[s]
		hip = self.fk(W, 'Thigh_' + s, 'Spine_01')
		u = (ankle - hip).normalized()
		bend = bend_hint if bend_hint is not None else u.cross(hinge_hint)
		if bend.length < 1e-6:
			bend = FWD.copy()
		mid, t1, t2, end, bend = two_bone(hip, ankle, l1, l2, bend)
		hinge = bend.cross(t1)
		if hinge.dot(hinge_hint) < 0:
			hinge.negate()
		self.place(W, 'Thigh_' + s, frame_from(hinge, t1) @ frame_from(X, r1).inverted() @ self.T['Thigh_' + s], hip)
		self.place(W, 'Shin_' + s, frame_from(hinge, t2) @ frame_from(X, r2).inverted() @ self.T['Shin_' + s], mid)
		return end

	def arm(self, W, s, hand, pole):
		"""Two-bone IK of arm `s` onto `hand`, the elbow pushed toward `pole`."""
		l1, l2, r1, r2 = self.arms[s]
		shoulder = self.fk(W, 'Shoulder_' + s, 'Spine_03')
		mid, t1, t2, end, bend = two_bone(shoulder, hand, l1, l2, pole)
		# At rest the arm is straight out; its elbow bends the forearm forward, so its hinge is the arm's own up turned
		# by which side it is on (bend x direction, with bend backward at rest).
		hinge_rest = (-FWD).cross(r1).normalized()
		hinge = bend.cross(t1).normalized()
		self.place(W, 'Shoulder_' + s, frame_from(hinge, t1) @ frame_from(hinge_rest, r1).inverted() @ self.T['Shoulder_' + s], shoulder)
		self.place(W, 'Elbow_' + s, frame_from(hinge, t2) @ frame_from(hinge_rest, r2).inverted() @ self.T['Elbow_' + s], mid)
		return end


# ---- Retargeting -----------------------------------------------------------------------------------------------

def sole_points(verts, pose, rest_inv):
	"""Where each of these vertices is (linear blend skinned)."""
	out = []
	for co, ws in verts:
		p = Vector((0, 0, 0))
		for n, w in ws:
			p += w * (pose[n] @ (rest_inv[n] @ co))
		out.append(p)
	return out


def ground_clip(sas, frames, contact, plant, loop):
	"""The Sasquatch's clip made ready for the bear, as a new list of frames, and what was done:
	- lifted: where the Sasquatch's soles sink into the ground (by a centimetre or two in most clips: Unity's capsule
	  held it there), the whole pose goes up so the lowest sole stands on it;
	- planted (looping gaits): the whole pose surges along the ground, frame by frame, so that the point of a sole on
	  the ground moves backward at one steady speed. The Sasquatch's feet land still moving forward and speed up as they
	  push off, which no single playback rate matches; surged, the body takes up the difference and the feet stay put.
	  The surge closes over the loop and averages out to nothing.
	The root never moves."""
	n = len(frames)
	pts = {s: [sole_points(sas['soles'][s], F, sas['rest_inv']) for F in frames] for s in ('L', 'R')}
	lowest = min(min(p.z for p in pts[s][f]) for s in ('L', 'R') for f in range(n))
	lift = max(0.0, -lowest) if contact in ('feet', 'body') else 0.0
	surge = [Vector((0, 0, 0)) for _ in range(n)]
	speed = 0.0
	if plant and loop:
		m = n - 1  # a loop's last frame repeats its first
		need = []  # per frame step f -> f + 1: the sole's slip, or None in the air
		for f in range(m):
			slips = []
			for s in ('L', 'R'):
				heights = [p.z for p in pts[s][f]]
				i = min(range(len(heights)), key=heights.__getitem__)
				if heights[i] + lift < PLANT_NEAR:
					d = pts[s][f + 1][i] - pts[s][f][i]
					slips.append(Vector((d.x, d.y, 0)))
			need.append(sum(slips, Vector((0, 0, 0))) / len(slips) if slips else None)
		down = [d for d in need if d is not None]
		# The steady speed: the soles' average backward slide (the clip's own speed, per frame).
		speed = -sum(d.dot(FWD) for d in down) / len(down)
		steady = FWD * -speed
		steps = [None if d is None else steady - d for d in need]
		# Whatever the planted steps leave unclosed is spread over the airborne steps (or over all, if never airborne).
		open_ = sum((d for d in steps if d is not None), Vector((0, 0, 0)))
		air = [f for f in range(m) if steps[f] is None]
		for f in range(m):
			if steps[f] is None:
				steps[f] = -open_ / len(air)
			elif not air:
				steps[f] = steps[f] - open_ / m
		acc = Vector((0, 0, 0))
		for f in range(m):
			surge[f] = acc.copy()
			acc += steps[f]
		mean = sum(surge[:m], Vector((0, 0, 0))) / m
		for f in range(m):
			surge[f] -= mean
		surge[m] = surge[0].copy()
	out = []
	for f, F in enumerate(frames):
		shift = Matrix.Translation(surge[f] + UP * lift)
		out.append({b: (m if b == 'Root' else shift @ m) for b, m in F.items()})
	return out, {'lift': lift, 'surge': max(v.length for v in surge), 'speed': speed * FPS}


def retarget(sas, rig, frames, body_floor=False):
	"""World (armature-space) matrices of every bear bone, frame by frame (frames already through ground_clip). With
	body_floor, the hips rise wherever the bear's body would go under the ground (its round middle sits lower than the
	Sasquatch's), the paws kept in place."""
	T, h0 = rig.T, rig.h0
	R0 = sas['R0']
	ankle_lift = h0['Foot_L'].z - sas['ankle']  # bear ankle height above its sole minus the Sasquatch's
	stats = {'pelvis_shift': 0.0, 'paws_turned': 0, 'paw_turn_deg': 0.0, 'ankles_raised': 0, 'ankle_raise': 0.0,
		'body_lift': 0.0}

	def solve(F, D, raised, lift):
		W = {'Root': F['Root'].copy()}

		def turned(name, sas_name):
			return D[sas_name] @ T[name]

		# Pelvis: the Sasquatch's turn; position solved so each leg keeps the Sasquatch's extension.
		rp = turned('Spine_01', 'Spine_01')
		off = {s: D['Spine_01'] @ (h0['Thigh_' + s] - h0['Spine_01']) for s in ('L', 'R')}
		target, want = {}, {}
		for s in ('L', 'R'):
			ankle = F['Foot_' + s].translation + D['Foot_' + s] @ Vector((0, 0, ankle_lift)) + UP * raised[s]
			hip_s, knee_s = F['Thigh_' + s].translation, F['Shin_' + s].translation
			ext = (ankle - hip_s).length / ((knee_s - hip_s).length + (F['Foot_' + s].translation - knee_s).length)
			l1, l2 = rig.legs[s][0], rig.legs[s][1]
			target[s] = ankle
			want[s] = max(abs(l1 - l2) * 1.05, min(ext, MAX_EXTENSION) * (l1 + l2))
		mid_s = (F['Thigh_L'].translation + F['Thigh_R'].translation) / 2
		x0 = mid_s - (off['L'] + off['R']) / 2
		x = x0.copy()
		for _ in range(40):
			# Minimum-norm Newton steps onto {|x + off_s - ankle_s| = want_s}: the reachable hips nearest the start.
			rows, res = [], []
			for s in ('L', 'R'):
				v = x + off[s] - target[s]
				rows.append(v.normalized())
				res.append(v.length - want[s])
			if max(abs(r) for r in res) < 1e-7:
				break
			a, b = rows
			# Damped (Levenberg-Marquardt), so legs in line (rows parallel) still give a step.
			g = Matrix(((a.dot(a) + 1e-4, a.dot(b)), (b.dot(a), b.dot(b) + 1e-4)))
			lam = g.inverted() @ Vector(res)
			x -= a * lam[0] + b * lam[1]
		x = x + UP * lift
		rig.place(W, 'Spine_01', rp, x)
		for name, sas_name in (('Spine_02', 'Spine_02'), ('Spine_03', 'Spine_03'), ('Neck', 'Head'), ('Head', 'Head')):
			rig.place(W, name, turned(name, sas_name), rig.fk(W, name, PARENT[name]))
		for s in ('L', 'R'):
			for name in ('Shoulder_', 'Elbow_', 'Hand_'):
				n = name + s
				rig.place(W, n, turned(n, n), rig.fk(W, n, PARENT[n]))
			# The leg: two-bone IK, the knee on the Sasquatch's knee hinge.
			end = rig.leg(W, s, target[s], D['Shin_' + s] @ X)
			rig.place(W, 'Foot_' + s, turned('Foot_' + s, 'Foot_' + s), end)
		paws = {s: keep_sole(rig, W, s, sole_height(sas['soles'][s], F, sas['rest_inv'])) for s in ('L', 'R')}
		return W, paws, (x - x0).length

	out = []
	for F in frames:
		D = {b: rot(F[b]) @ R0[b].inverted() for b in SAS_BONES}
		raised = {'L': 0.0, 'R': 0.0}
		lift = 0.0
		for _ in range(6):
			# A paw that turned flat still short of the floor: its ankle goes up by the rest. A body under the ground:
			# the hips go up.
			W, paws, shift = solve(F, D, raised, lift)
			low = sole_height(rig.body, W, rig.rest_inv) if body_floor else 0.0
			if low < -SOLE_SLACK:
				lift += -low + 1e-4
				continue
			if all(short <= 0 for short, _ in paws.values()):
				break
			for s, (short, _) in paws.items():
				raised[s] += max(0.0, short) + 1e-4
		stats['body_lift'] = max(stats['body_lift'], lift)
		stats['pelvis_shift'] = max(stats['pelvis_shift'], shift)
		for s, (_, deg) in paws.items():
			stats['paws_turned'] += deg > 0
			stats['paw_turn_deg'] = max(stats['paw_turn_deg'], deg)
			stats['ankles_raised'] += raised[s] > 0
			stats['ankle_raise'] = max(stats['ankle_raise'], raised[s])
		out.append(W)
	return out, stats


def keep_sole(rig, W, s, sas_sole=None):
	"""The bear's paw is not the Sasquatch's foot: tipped as far, its toe or heel can go lower. Where the bear's sole
	would end up below the ground (or below the Sasquatch's sole, where that goes under it, by SOLE_UNDER at most), the
	paw is turned flatter
	paw is turned flatter about the ankle, just enough. Returns how far short the flat paw still is (> 0: the ankle
	must go up) and the turn in degrees."""
	floor = max(min(0.0, 0.0 if sas_sole is None else sas_sole), -SOLE_UNDER) - SOLE_SLACK
	foot = 'Foot_' + s
	if sole_height(rig.soles[s], W, rig.rest_inv) >= floor:
		return 0.0, 0.0
	at = W[foot].translation.copy()
	start = rot(W[foot])
	flatten = (start @ rig.T[foot].inverted() @ UP).rotation_difference(UP)

	def set_k(k):
		W[foot] = (Quaternion().slerp(flatten, k).to_matrix() @ start).to_4x4()
		W[foot].translation = at
		return sole_height(rig.soles[s], W, rig.rest_inv)
	flat = set_k(1.0)
	if flat < floor:
		return floor - flat, math.degrees(flatten.angle)
	lo, hi = 0.0, 1.0
	for _ in range(14):
		mid = (lo + hi) / 2
		if set_k(mid) >= floor:
			hi = mid
		else:
			lo = mid
	set_k(hi)
	return 0.0, math.degrees(flatten.angle) * hi


# ---- The climbs ------------------------------------------------------------------------------------------------

def climb_path(frames, worlds):
	"""The climb's root path, and the clip made in place along it. The bear's hips' rise and advance from the first
	frame are the path (lightly smoothed: the capsule should not shiver with the body's breath), eased over the last
	CLIMB_SETTLE of the clip to end right under the paws, standing on the ledge; every bone but the root is moved back
	along it, so the body stays where the clip put it while the sim carries the root. Returns the path as
	(t, forward, up) rows and the edge climbed, from the root at the first frame: `up` the ledge's height (the ankles'
	rise), `forward` how far ahead its edge is (the paws land with their heels HEEL past it)."""
	first, last = frames[0], frames[-1]
	rise = sum(last['Foot_' + s].translation.z - first['Foot_' + s].translation.z for s in ('L', 'R')) / 2
	land = sum(last['Foot_' + s].translation.dot(FWD) for s in ('L', 'R')) / 2
	h0 = worlds[0]['Spine_01'].translation.copy()
	raw = [((W['Spine_01'].translation - h0).dot(FWD), (W['Spine_01'].translation - h0).z) for W in worlds]
	n = len(raw)
	smooth = []
	for i in range(n):
		lo, hi = max(0, i - 1), min(n - 1, i + 1)
		smooth.append(tuple(sum(raw[j][k] for j in range(lo, hi + 1)) / (hi - lo + 1) for k in (0, 1)))
	smooth[0], smooth[-1] = (0.0, 0.0), raw[-1]
	# Where the root must end: under the paws (their advance from the first frame) and on the ledge.
	miss = (land - smooth[-1][0], rise - smooth[-1][1])
	path = []
	for i, (fwd, up) in enumerate(smooth):
		share = (i / (n - 1) - (1 - CLIMB_SETTLE)) / CLIMB_SETTLE
		k = 0.0 if share <= 0 else share * share * (3 - 2 * share)
		fwd, up = fwd + miss[0] * k, up + miss[1] * k
		path.append((round(i / FPS, 6), round(fwd, 5), round(up, 5)))
		shift = FWD * fwd + UP * up
		for b, m in worlds[i].items():
			if b != 'Root':
				m.translation = m.translation - shift
	return path, {'forward': round(land - HEEL, 4), 'up': round(rise, 4)}


# ---- Scripted clips ---------------------------------------------------------------------------------------------

EASE = {
	'linear': lambda u: u,
	'in': lambda u: u * u,
	'out': lambda u: 1 - (1 - u) * (1 - u),
	'inout': lambda u: u * u * (3 - 2 * u),
}


def lerp_param(a, b, k):
	if isinstance(a, (int, float)):
		return a + (b - a) * k
	return tuple(x + (y - x) * k for x, y in zip(a, b))


# Every pose starts from this: standing, knees soft, arms hanging a little forward and out.
REST_POSE = {
	'hips': (0.0, -0.02, 0.0), 'pelvis': (0, 0, 0), 'Spine_02': (0, 0, 0), 'Spine_03': (0, 0, 0), 'Neck': (0, 0, 0),
	'Head': (0, 0, 0),
	'hand_L': (0.06, -0.42, 0.14), 'hand_R': (0.06, -0.42, 0.14), 'elbow_L': (-0.6, -0.5, 0.6),
	'elbow_R': (-0.6, -0.5, 0.6), 'handturn_L': (0, 0, 0), 'handturn_R': (0, 0, 0),
	'ankle_L': (0.0, 0.0, 0.0), 'ankle_R': (0.0, 0.0, 0.0), 'knee_L': (1.0, 0.0, 0.15), 'knee_R': (1.0, 0.0, 0.15),
	'foot_L': (0, 0, 0), 'foot_R': (0, 0, 0),
	'legs': 0.0,
}


def scripted_pose(rig, pose):
	"""World matrices of every bone for one pose of a scripted clip. A pose (see REST_POSE for every key):
	- 'hips': (forward, up, left) m from the rest hips; 'pelvis', 'Spine_02', 'Spine_03', 'Neck', 'Head': turns
	  (pitch, yaw, roll) in degrees, each on top of its parent's (see turn());
	- 'hand_L' / 'hand_R': where the wrist goes, (forward, up, out) m from the shoulder joint in the chest's frame
	  (`out` away from the body's middle); 'elbow_L' / 'elbow_R': which way the elbow points, (forward, up, out);
	  'handturn_L' / 'handturn_R': the hand's turn on its forearm;
	- 'ankle_L' / 'ankle_R': (forward, up, out) m from the rest ankle; 'knee_L' / 'knee_R': which way the knee points;
	  'foot_L' / 'foot_R': the paw's turn; 'legs': 0 puts ankles, knees and paws in the root's frame (the ground),
	  1 in the pelvis's frame (they turn with the body: tucks, spins, dives), in between blends."""
	T, h0 = rig.T, rig.h0
	W = {'Root': rig.rest['Root'].copy()}
	delta = {'Root': Matrix.Identity(3)}
	hf, hu, hl = pose['hips']
	hips = h0['Spine_01'] + body(hf, hu, hl)
	delta['Spine_01'] = turn(pose['pelvis'])
	rig.place(W, 'Spine_01', delta['Spine_01'] @ T['Spine_01'], hips)
	for name in ('Spine_02', 'Spine_03', 'Neck', 'Head'):
		p = PARENT[name]
		delta[name] = delta[p] @ turn(pose[name])
		rig.place(W, name, delta[name] @ T[name], rig.fk(W, name, p))
	chest = delta['Spine_03']
	for s, side in (('L', 1), ('R', -1)):
		f, u, o = pose['hand_' + s]
		target = rig.fk(W, 'Shoulder_' + s, 'Spine_03') + chest @ body(f, u, o * side)
		ef, eu, eo = pose['elbow_' + s]
		end = rig.arm(W, s, target, chest @ body(ef, eu, eo * side))
		forearm = rot(W['Elbow_' + s]) @ rig.arm_rest_inv[s]
		hp, hy, hr = pose['handturn_' + s]
		rig.place(W, 'Hand_' + s, forearm @ turn((hp, hy * side, hr * side)) @ T['Hand_' + s], end)
	k = pose['legs']
	frame = Quaternion().slerp(delta['Spine_01'].to_quaternion(), k).to_matrix()
	for s, side in (('L', 1), ('R', -1)):
		f, u, o = pose['ankle_' + s]
		offset = body(f, u, o * side)
		on_ground = h0['Foot_' + s] + offset
		on_body = hips + delta['Spine_01'] @ (h0['Foot_' + s] - h0['Spine_01'] + offset)
		ankle = on_ground * (1 - k) + on_body * k
		kf, ku, ko = pose['knee_' + s]
		end = rig.leg(W, s, ankle, frame @ LEFT, frame @ body(kf, ku, ko * side))
		fp, fy, fr = pose['foot_' + s]
		rig.place(W, 'Foot_' + s, frame @ turn((fp, fy * side, fr * side)) @ T['Foot_' + s], end)
	return W


def scripted_clip(rig, spec):
	"""Samples a scripted clip at FPS. Each key is (time, pose changes, ease): it keeps everything the key before it
	set and changes what it names; between keys every value eases (see EASE) and every bone is solved per frame. On
	the ground (spec 'ground', default True) no sole goes below the floor: paws turn flatter, then ankles rise."""
	keys = spec['keys']
	acc = dict(REST_POSE)
	acc.update(spec.get('base', {}))
	resolved = []
	for key in keys:
		acc = dict(acc)
		acc.update(key[1])
		resolved.append(acc)
	duration = keys[-1][0]
	n = int(round(duration * FPS)) + 1
	worlds = []
	for i in range(n):
		t = min(duration, i / FPS)
		k = 0
		while k < len(keys) - 2 and keys[k + 1][0] <= t:
			k += 1
		t0, t1 = keys[k][0], keys[k + 1][0]
		ease = EASE[keys[k + 1][2] if len(keys[k + 1]) > 2 else 'inout']
		u = 0.0 if t1 <= t0 else ease(min(1.0, max(0.0, (t - t0) / (t1 - t0))))
		pose = {name: lerp_param(resolved[k][name], resolved[k + 1][name], u) for name in resolved[k]}
		for _ in range(4):
			W = scripted_pose(rig, pose)
			if not spec.get('ground', True):
				break
			shorts = {s: keep_sole(rig, W, s)[0] for s in ('L', 'R')}
			if all(v <= 0 for v in shorts.values()):
				break
			for s, v in shorts.items():
				if v > 0:
					f, up, o = pose['ankle_' + s]
					pose['ankle_' + s] = (f, up + v + 1e-4, o)
		worlds.append(W)
	return worlds


def load_scripts(clips_dir, entries):
	"""Each scripted clip's spec from its Python file (a module with a CLIPS dict of name to spec)."""
	specs, modules = {}, {}
	for e in entries:
		path = os.path.join(clips_dir, e['script'])
		if path not in modules:
			spec = importlib.util.spec_from_file_location('clip_' + os.path.splitext(e['script'])[0], path)
			mod = importlib.util.module_from_spec(spec)
			spec.loader.exec_module(mod)
			modules[path] = mod
		specs[e['name']] = modules[path].CLIPS[e['name']]
	return specs


# ---- Export -----------------------------------------------------------------------------------------------------

def write_action(arm, name, worlds):
	"""One action per clip, a key on every frame (from 0), in an NLA track of the same name."""
	rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
	act = bpy.data.actions.new(name)
	ad = arm.animation_data or arm.animation_data_create()
	ad.action = act
	chans = {}
	for b in ORDER:
		pb = arm.pose.bones[b]
		pb.rotation_mode = 'QUATERNION'
		for path, n in (('location', 3), ('rotation_quaternion', 4), ('scale', 3)):
			for i in range(n):
				chans[(b, path, i)] = []
	prevq = {}
	for f, W in enumerate(worlds):
		for b in ORDER:
			p = PARENT[b]
			if p:
				basis = (rest[p].inverted() @ rest[b]).inverted() @ W[p].inverted() @ W[b]
			else:
				basis = rest[b].inverted() @ W[b]
			loc, q, sc = basis.decompose()
			if b in prevq and prevq[b].dot(q) < 0:
				q.negate()
			prevq[b] = q
			for i in range(3):
				chans[(b, 'location', i)] += [f, loc[i]]
				chans[(b, 'scale', i)] += [f, sc[i]]
			for i in range(4):
				chans[(b, 'rotation_quaternion', i)] += [f, q[i]]
	for (b, path, i), co in chans.items():
		fc = act.fcurve_ensure_for_datablock(arm, 'pose.bones["%s"].%s' % (b, path), index=i, group_name=b)
		fc.keyframe_points.add(len(co) // 2)
		fc.keyframe_points.foreach_set('co', co)
		for kp in fc.keyframe_points:
			kp.interpolation = 'LINEAR'
		fc.update()
	ad.action = None
	track = ad.nla_tracks.new()
	track.name = name
	strip = track.strips.new(name, 0, act)
	if hasattr(strip, 'action_slot') and act.slots:
		strip.action_slot = act.slots[0]
	return act


def climbs_json(climbs):
	"""climbs.json, written by hand so each path row is one line (it is read in reviews)."""
	out = ['{', '  "about": "Written by npm run art:bear (art/bear/build_bear.py): the climbs\' root paths, (t s, forward m, up m) from where the climb starts, and the edge each climbs (forward: how far ahead of the root at the start, up: how high). The hang is where Climb_High starts. Do not edit by hand.",', '  "fps": %d,' % climbs['fps']]
	names = [k for k in climbs if k not in ('fps', 'hang')]
	for name in names:
		c = climbs[name]
		rows = ',\n'.join('      [%s, %s, %s]' % (json.dumps(t), json.dumps(f), json.dumps(u)) for t, f, u in c['path'])
		out.append('  "%s": {\n    "duration": %s,\n    "edge": %s,\n    "path": [\n%s\n    ]\n  },' % (
			name, json.dumps(c['duration']), json.dumps(c['edge']), rows))
	out.append('  "hang": %s' % json.dumps(climbs['hang']))
	out.append('}')
	return '\n'.join(out) + '\n'


def main():
	argv = sys.argv[sys.argv.index('--') + 1:]
	opts, flags = {}, set()
	i = 0
	while i < len(argv):
		if i + 1 < len(argv) and not argv[i + 1].startswith('--'):
			opts[argv[i]] = argv[i + 1]
			i += 2
		else:
			flags.add(argv[i])
			i += 1
	manifest = json.load(open(opts['--clips'], encoding='utf-8'))
	clips_dir = os.path.join(os.path.dirname(os.path.abspath(opts['--clips'])), 'clips')
	bpy.ops.wm.read_factory_settings(use_empty=True)
	scene = bpy.context.scene
	scene.render.fps, scene.render.fps_base = FPS, 1.0
	featherless = manifest['featherless']
	sas = read_sasquatch(opts['--rig'], opts['--anims'], featherless)
	arm, bear, height = build_bear(opts['--bear'], sas, '--no-helmet' not in flags)
	rig = Rig(arm, bear)
	log('sole vertices: Sasquatch %d/%d, bear %d/%d' % (len(sas['soles']['L']), len(sas['soles']['R']),
		len(rig.soles['L']), len(rig.soles['R'])))
	actions, report, climbs = {}, {'clips': {}}, {'fps': FPS}
	for clip in featherless:
		name = clip['name']
		frames, grounded = ground_clip(sas, sas['clips'][name], clip.get('contact', 'feet'), clip.get('plant', False), clip.get('loop', False))
		worlds, stats = retarget(sas, rig, frames, clip.get('floor') == 'body')
		stats.update(grounded)
		if clip.get('climb'):
			path, edge = climb_path(frames, worlds)
			climbs[name] = {'duration': round((len(frames) - 1) / FPS, 6), 'edge': edge, 'path': path}
			log('%s: climbs %.3f m up to an edge %.3f m ahead, path ends %.3f m ahead' % (name, edge['up'], edge['forward'], path[-1][1]))
		actions[name] = write_action(arm, name, worlds)
		report['clips'][name] = {'frames': len(frames), 'duration': (len(frames) - 1) / FPS, **stats}
		log('%-22s %3d frames  %.4f s  hips moved up to %.3f m; paws turned flatter %d times (up to %.1f deg), ankles raised %d times (up to %.1f cm)%s%s%s' % (
			name, len(frames), (len(frames) - 1) / FPS, stats['pelvis_shift'], stats['paws_turned'], stats['paw_turn_deg'], stats['ankles_raised'], stats['ankle_raise'] * 100,
			', body lifted up to %.1f cm' % (stats['body_lift'] * 100) if stats['body_lift'] else '',
			', pose lifted %.1f cm' % (stats['lift'] * 100) if stats['lift'] else '',
			', planted at %.3f m/s (surge up to %.1f cm)' % (stats['speed'], stats['surge'] * 100) if stats['speed'] else ''))
	# The hang is where Climb_High starts: the edge from the root while Ledge_Wall_Idle plays.
	if 'Climb_High' in climbs:
		high = climbs['Climb_High']['edge']
		climbs['hang'] = {'forward': high['forward'], 'up': high['up']}
	specs = load_scripts(clips_dir, manifest.get('scripted', []))
	for e in manifest.get('scripted', []):
		name = e['name']
		if abs(specs[name]['keys'][-1][0] - e['duration']) > 1e-3:
			raise SystemExit('%s: the last key is at %.4f s, the manifest says %.4f s' % (name, specs[name]['keys'][-1][0], e['duration']))
		worlds = scripted_clip(rig, specs[name])
		actions[name] = write_action(arm, name, worlds)
		report['clips'][name] = {'frames': len(worlds), 'duration': (len(worlds) - 1) / FPS, 'scripted': True}
		log('%-22s %3d frames  %.4f s  scripted (%s)' % (name, len(worlds), (len(worlds) - 1) / FPS, e['script']))
	arm.animation_data.action = None
	# Only the bear goes out.
	for o in list(bpy.data.objects):
		if o not in (arm, bear):
			bpy.data.objects.remove(o, do_unlink=True)
	for a in list(bpy.data.actions):
		if a not in actions.values():
			bpy.data.actions.remove(a)
	# Each FBX import sets the scene's frame rate to its file's (the bear's is 24): the exporter times keys by it.
	scene.render.fps, scene.render.fps_base = FPS, 1.0
	scene.frame_set(0)
	activate(arm, bear)
	out_path = opts['--out']
	os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
	bpy.ops.export_scene.gltf(
		filepath=out_path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
		export_texcoords=False, export_normals=True, export_tangents=False, export_materials='EXPORT',
		export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
		export_skins=True, export_influence_nb=4, export_all_influences=False, export_def_bones=False,
		export_rest_position_armature=True, export_morph=False, export_animations=True,
		export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1,
		export_optimize_animation_size=False, export_anim_slide_to_zero=True, export_anim_single_armature=True,
		export_bake_animation=False, export_extras=False, export_cameras=False, export_lights=False)
	log('wrote %s (%d KB), bear %.3f m tall at scale %.3f' % (out_path, os.path.getsize(out_path) // 1024, height, SCALE))
	if '--climbs' in opts and climbs.get('Climb_Low'):
		with open(opts['--climbs'], 'w', encoding='utf-8', newline='\n') as fh:
			fh.write(climbs_json(climbs))
		log('wrote %s' % opts['--climbs'])
	if '--report' in opts:
		with open(opts['--report'], 'w', encoding='utf-8', newline='\n') as fh:
			fh.write(json.dumps(report, indent=1) + '\n')


if __name__ == '__main__':
	main()
