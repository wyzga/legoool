"""
Key art renderer for "WISŁA LEGOOOL!" (lego-wisla-gra).

Builds the hero shot entirely from the game's own assets and renders it in
Cycles:

  * Rodado (Wisła #9) - public/assets/minifig-base.glb + hairs.glb (short_quiff)
    + kit/face textures from public/assets/tex/red/ (same material-slot mapping
    as src/scene/playerMesh.js), posed mid-strike at the real minifig joints
    (hips, shoulders, wrists, neck).
  * Ball - public/assets/ball.glb, keyframed so Cycles motion blur streaks it.
  * Background - public/assets/stadium-night.glb, scaled/offset exactly like
    the game (scaleToGame60x38 + positionOffsetForUniformScale), LEGO colours
    re-applied by material name, floodlights/LEDs boosted, defocused with DoF.
  * Turf - procedural studded green baseplate (geometry-nodes stud instancing)
    with mowing stripes and a white tile halfway line + centre circle.
  * Flying bricks - procedural studded bricks/plates/round plates with hollow
    undersides, in Wisła red / white / navy + turf greens, motion-blurred.
  * Title - own chunky extruded lettering "WISŁA" + "LEGOOOL!" (rendered as a
    transparent layer and composited with ffmpeg).

Usage (Blender 5.2, headless):

  blender -b -P scripts/render_keyart.py -- --shot all
  blender -b -P scripts/render_keyart.py -- --shot wide --scale 0.5 --samples 32

  --shot     wide | mobile | cover | title | post | all
             (all = wide + mobile + cover + title + post)
  --scale    resolution multiplier for quick previews (default 1.0)
  --samples  Cycles samples (default 160)
  --tmp      folder for intermediate PNGs (default: %TEMP%/keyart)

"post" turns the intermediate PNGs into keyart files with ffmpeg (on PATH), in
<tmp>/deliverables, or public/assets/keyart/ with --publish 1. NOTE: the shipped
key art is the Nano Banana image the user picked (generate_keyart_nanobanana.mjs);
this script provides the title lettering (--shot title) used on the titled files:
  keyart-wide.webp / .jpg, keyart-wide-mobile.webp, keyart-cover.png,
  keyart-presentation.png
"""

import bpy
import bmesh
import math
import os
import random
import subprocess
import sys
import tempfile
import time
from mathutils import Vector, Matrix, Euler, Quaternion

# ----------------------------------------------------------------------------
# Paths & CLI
# ----------------------------------------------------------------------------
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, "public", "assets")
TEX_RED = os.path.join(ASSETS, "tex", "red")
OUT_DIR = os.path.join(ASSETS, "keyart")


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = {"shot": "all", "scale": 1.0, "samples": 160,
         "tmp": os.path.join(tempfile.gettempdir(), "keyart")}
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-")
        v = argv[i + 1] if i + 1 < len(argv) else None
        if k in ("scale",):
            a[k] = float(v)
        elif k in ("samples",):
            a[k] = int(v)
        else:
            a[k] = v
        i += 2
    os.makedirs(a["tmp"], exist_ok=True)
    return a


ARGS = parse_args()

# ----------------------------------------------------------------------------
# Scale constants (everything is built in GAME units: minifig = 2.35 tall,
# pitch = 60 x 38, ball radius 0.44 - identical to the Three.js scene)
# ----------------------------------------------------------------------------
MF_SCALE = 59.3434                     # manifest.minifig.scaleToGame235
ST_SCALE = 219.711                     # manifest.stadium.scaleToGame60x38
ST_OFFSET = Vector((0.0, 0.0293, -0.6855))  # positionOffsetForUniformScale (Y-up -> Z-up)
MM = 0.0593434 * 1.0                   # 1 real LEGO millimetre in game units (40 mm minifig = 2.35)
P = 8.0 * MM                           # stud pitch
PLATE_H = 3.2 * MM
BRICK_H = 9.6 * MM
STUD_R = 2.4 * MM
STUD_H = 1.7 * MM
GAP = 0.1 * MM
WALL = 1.2 * MM
TOP_T = 1.0 * MM

RED = "#C8102E"
WHITE = "#F2F3F5"
NAVY = "#0A1F44"
GREEN_A = "#1E7A34"
GREEN_B = "#2A9443"


def hex_lin(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (c[0], c[1], c[2], a)


def log(*m):
    print("[keyart]", *m, flush=True)


# ----------------------------------------------------------------------------
# Materials
# ----------------------------------------------------------------------------
def abs_mat(name, hexcol, rough=0.16, coat=0.3, bevel=0.0, emit=None, emit_str=0.0):
    """Glossy ABS plastic (optionally with Cycles bevel-node rounded edges)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = hex_lin(hexcol) if isinstance(hexcol, str) else hexcol
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = 1.54
    b.inputs["Specular IOR Level"].default_value = 0.5
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.06
    if emit is not None:
        b.inputs["Emission Color"].default_value = hex_lin(emit) if isinstance(emit, str) else emit
        b.inputs["Emission Strength"].default_value = emit_str
    if bevel > 0:
        bv = nt.nodes.new("ShaderNodeBevel")
        bv.samples = 6
        bv.inputs["Radius"].default_value = bevel
        nt.links.new(bv.outputs["Normal"], b.inputs["Normal"])
    nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
    return m


def print_mat(name, path, rough=0.16, coat=0.3, repeat=False, bevel=0.0):
    """Printed minifig part: image texture (sRGB) on glossy ABS."""
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = bpy.data.images.load(path, check_existing=True)
    tx.image.colorspace_settings.name = "sRGB"
    tx.extension = "REPEAT" if repeat else "EXTEND"
    tx.interpolation = "Cubic"
    nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = 1.54
    b.inputs["Specular IOR Level"].default_value = 0.5
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.06
    if bevel > 0:
        bv = nt.nodes.new("ShaderNodeBevel")
        bv.samples = 6
        bv.inputs["Radius"].default_value = bevel
        nt.links.new(bv.outputs["Normal"], b.inputs["Normal"])
    nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
    return m


# ----------------------------------------------------------------------------
# Procedural LEGO geometry
# ----------------------------------------------------------------------------
def _cyl(bm, center, r, h, seg=32):
    """Closed cylinder standing on `center` (z = bottom)."""
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                                radius1=r, radius2=r, depth=h)
    bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((center[0], center[1], center[2] + h / 2)))
    return res


def brick_mesh(name, nx, ny, h, studs=True, rnd=False, hollow=True):
    """nx x ny brick/plate/tile. Origin = bottom centre. Studs on top, hollow
    underside with tubes (2xN) or pins (1xN) so tumbling bricks read right."""
    me = bpy.data.meshes.get(name)
    if me:
        return me
    bm = bmesh.new()
    w, d = nx * P - 2 * GAP, ny * P - 2 * GAP
    if rnd:
        _cyl(bm, (0, 0, 0), w / 2, h, 40)
    else:
        res = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, verts=res["verts"], vec=Vector((w, d, h)))
        bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((0, 0, h / 2)))
        if hollow:
            bm.faces.ensure_lookup_table()
            bottom = [f for f in bm.faces if f.normal.z < -0.9][0]
            bmesh.ops.inset_individual(bm, faces=[bottom], thickness=WALL, depth=0.0)
            ext = bmesh.ops.extrude_face_region(bm, geom=[bottom])
            nv = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
            bmesh.ops.translate(bm, verts=nv, vec=Vector((0, 0, h - TOP_T)))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            # tubes / pins under the top
            th = h - TOP_T - 0.002
            if nx >= 2 and ny >= 2:
                for i in range(nx - 1):
                    for j in range(ny - 1):
                        x = (i - (nx - 2) / 2) * P
                        y = (j - (ny - 2) / 2) * P
                        _cyl(bm, (x, y, 0.002), 3.25 * MM, th, 24)
            elif max(nx, ny) >= 2:
                n = max(nx, ny)
                for i in range(n - 1):
                    t = (i - (n - 2) / 2) * P
                    x, y = (t, 0) if nx >= ny else (0, t)
                    _cyl(bm, (x, y, 0.002), 1.6 * MM, th, 16)
    if studs:
        for i in range(nx):
            for j in range(ny):
                x = (i - (nx - 1) / 2) * P
                y = (j - (ny - 1) / 2) * P
                _cyl(bm, (x, y, h - 0.004), STUD_R, STUD_H + 0.004, 32)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def add_bevel(obj, width=0.25 * MM * 2.0, seg=2):
    md = obj.modifiers.new("Bevel", "BEVEL")
    md.width = width
    md.segments = seg
    md.limit_method = "ANGLE"
    md.angle_limit = math.radians(35)
    md.harden_normals = True
    return md


def stud_mesh(name="KA_Stud"):
    me = bpy.data.meshes.get(name)
    if me:
        return me
    bm = bmesh.new()
    _cyl(bm, (0, 0, -0.004), STUD_R, STUD_H + 0.004, 28)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def stud_grid_group():
    """GN group: instance studs (Object Info) on an NX x NY grid on top of the
    input geometry (a thin plate). Keeps the 11k-stud baseplate cheap."""
    ng = bpy.data.node_groups.get("KA_StudGrid")
    if ng:
        return ng
    ng = bpy.data.node_groups.new("KA_StudGrid", "GeometryNodeTree")
    it = ng.interface
    it.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    it.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    it.new_socket("NX", in_out="INPUT", socket_type="NodeSocketInt")
    it.new_socket("NY", in_out="INPUT", socket_type="NodeSocketInt")
    it.new_socket("SX", in_out="INPUT", socket_type="NodeSocketFloat")
    it.new_socket("SY", in_out="INPUT", socket_type="NodeSocketFloat")
    it.new_socket("Stud", in_out="INPUT", socket_type="NodeSocketObject")
    N, L = ng.nodes, ng.links
    gi = N.new("NodeGroupInput")
    go = N.new("NodeGroupOutput")
    grid = N.new("GeometryNodeMeshGrid")
    L.new(gi.outputs["SX"], grid.inputs["Size X"])
    L.new(gi.outputs["SY"], grid.inputs["Size Y"])
    L.new(gi.outputs["NX"], grid.inputs["Vertices X"])
    L.new(gi.outputs["NY"], grid.inputs["Vertices Y"])
    oi = N.new("GeometryNodeObjectInfo")
    L.new(gi.outputs["Stud"], oi.inputs["Object"])
    inst = N.new("GeometryNodeInstanceOnPoints")
    L.new(grid.outputs["Mesh"], inst.inputs["Points"])
    L.new(oi.outputs["Geometry"], inst.inputs["Instance"])
    join = N.new("GeometryNodeJoinGeometry")
    L.new(gi.outputs["Geometry"], join.inputs["Geometry"])
    L.new(inst.outputs["Instances"], join.inputs["Geometry"])
    L.new(join.outputs["Geometry"], go.inputs["Geometry"])
    return ng


def set_gn_inputs(mod, ng, values):
    for item in ng.interface.items_tree:
        if getattr(item, "in_out", None) == "INPUT" and item.name in values:
            try:
                mod[item.identifier] = values[item.name]          # Blender <= 4.x
            except TypeError:                                     # Blender 5.x
                getattr(mod.properties.inputs, item.identifier).value = values[item.name]


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


# ----------------------------------------------------------------------------
# Scene pieces
# ----------------------------------------------------------------------------
STADIUM_COLORS = {
    "LEGO_Black": "#10161C", "LEGO_Blue": "#0B4FB0", "LEGO_BrightRed": "#C8102E",
    "LEGO_DarkBlue": "#0A2A5C", "LEGO_DarkBluishGray": "#5A5D5A", "LEGO_DarkGray": "#4F4646",
    "LEGO_LightBluishGray": "#9EA3A8", "LEGO_MediumBlue": "#3F7FD0", "LEGO_Tan": "#D9C391",
    "LEGO_White": "#E9ECEF", "LEGO_Yellow": "#F2CD37",
}
EMISSION_BOOST = {
    "Night_LED_Flood": 90.0, "LEGO_TransLamp": 45.0, "Night_LED_Warm": 22.0,
    "Night_LED_Amber": 22.0, "Night_LED_Cyan": 18.0, "LEGO_Print_LED_Board": 5.0,
    "LEGO_Print_Scoreboard_Main": 4.0, "LEGO_Print_Scoreboard_Side": 3.0,
}


def build_stadium():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "stadium-night.glb"))
    objs = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new("KA_StadiumRoot", None)
    link(root)
    root.scale = (ST_SCALE,) * 3
    root.location = ST_OFFSET
    for o in objs:
        if o.parent is None:
            o.parent = root
        if o.name.startswith("10_Collector") or "Pitch_Field_Print_Pitch" in o.name:
            o.hide_render = True        # plaque sits outside; our studded turf replaces the print
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not b:
            continue
        if m.name in STADIUM_COLORS:
            b.inputs["Base Color"].default_value = hex_lin(STADIUM_COLORS[m.name])
            b.inputs["Roughness"].default_value = 0.3
        if m.name in EMISSION_BOOST:
            b.inputs["Emission Strength"].default_value = EMISSION_BOOST[m.name]
    return root


def build_turf():
    """Studded baseplate pitch: 12 mowing stripes of 11x84 studs."""
    ng = stud_grid_group()
    studs = {}
    for key, col in (("a", GREEN_A), ("b", GREEN_B)):
        so = bpy.data.objects.new(f"KA_StudSrc_{key}", stud_mesh(f"KA_Stud_{key}"))
        so.data = so.data.copy()
        so.data.materials.append(abs_mat(f"KA_Turf_{key}", col, rough=0.22, coat=0.25))
        so.location = (0, 0, -80)   # off-stage source for Object Info
        link(so)
        add_bevel(so, width=0.18 * MM, seg=2)
        studs[key] = so
    nx_stripe, ny = 11, 84
    n_stripes = 12
    x0 = -n_stripes * nx_stripe * P / 2
    for s in range(n_stripes):
        key = "a" if s % 2 == 0 else "b"
        w, d = nx_stripe * P, ny * P
        bm = bmesh.new()
        r = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, verts=r["verts"], vec=Vector((w, d, 0.06)))
        bmesh.ops.translate(bm, verts=r["verts"], vec=Vector((0, 0, -0.03)))
        me = bpy.data.meshes.new(f"KA_TurfPlate_{s}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(bpy.data.materials[f"KA_Turf_{key}"])
        ob = link(bpy.data.objects.new(f"KA_Turf_{s}", me))
        ob.location = (x0 + (s + 0.5) * w, 0, 0)
        mod = ob.modifiers.new("Studs", "NODES")
        mod.node_group = ng
        set_gn_inputs(mod, ng, {"NX": nx_stripe, "NY": ny, "SX": (nx_stripe - 1) * P,
                                "SY": (ny - 1) * P, "Stud": studs[key]})
    # White tile lines (1-stud-wide tiles lying on the studs)
    white = abs_mat("KA_White", WHITE, rough=0.14, coat=0.35)
    tile4 = brick_mesh("KA_Tile1x4", 4, 1, PLATE_H, studs=False, hollow=False)
    tile2 = brick_mesh("KA_Tile1x2", 2, 1, PLATE_H, studs=False, hollow=False)
    for me in (tile4, tile2):
        if not me.materials:
            me.materials.append(white)
    y = -ny * P / 2 + 2 * P
    while y < ny * P / 2 - 2 * P:        # halfway line along Y at x = 0
        t = link(bpy.data.objects.new("KA_LineTile", tile4))
        t.location = (0, y + 2 * P, 0)
        t.rotation_euler = (0, 0, math.pi / 2)
        add_bevel(t, width=0.3 * MM)
        y += 4 * P
    R = 5.0                                # centre circle
    n = int(2 * math.pi * R / (2 * P))
    for i in range(n):
        a = 2 * math.pi * i / n
        t = link(bpy.data.objects.new("KA_CircleTile", tile2))
        t.location = (R * math.cos(a), R * math.sin(a), 0)
        t.rotation_euler = (0, 0, a + math.pi / 2)
        add_bevel(t, width=0.3 * MM)


def build_rodado(H, pose):
    """Import minifig-base.glb + hair, apply Rodado's kit like playerMesh.js."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "minifig-base.glb"))
    o = {ob.name: ob for ob in bpy.data.objects if ob not in before}
    bpy.data.objects.remove(o.pop("PoloCollar"), do_unlink=True)   # red kit: no polo collar
    tex = lambda f: os.path.join(TEX_RED, f)
    BEV = 0.00018 * MF_SCALE
    skin = abs_mat("KA_Skin", "#E7B78C", rough=0.2, bevel=BEV)
    mats = {
        "Mat_Legs_Front": print_mat("KA_LegsFront", tex("legs_front_27_rodado.png"), bevel=BEV),
        "Mat_Legs_Back": print_mat("KA_LegsBack", tex("legs_back_warm_tan.png"), bevel=BEV),
        "Mat_Torso_Base": abs_mat("KA_Jersey", "#A60615", rough=0.18, bevel=BEV),
        "Mat_Torso_Front": print_mat("KA_TorsoFront", tex("torso_front_warm_tan.png"), bevel=BEV),
        "Mat_Torso_Back": print_mat("KA_TorsoBack", tex("torso_back_27_rodado.png"), bevel=BEV),
        "Mat_Sleeve_Left": print_mat("KA_SleeveL", tex("sleeve_left.png"), repeat=True, bevel=BEV),
        "Mat_Sleeve_Right": print_mat("KA_SleeveR", tex("sleeve_right.png"), repeat=True, bevel=BEV),
        "Mat_Skin": skin, "Mat_Hand": skin,
        "Mat_Head_Face": print_mat("KA_Face", tex("face_27_rodado.png"), rough=0.2, repeat=True, bevel=BEV),
    }
    for ob in o.values():
        ob.rotation_mode = "XYZ"
        if ob.type == "MESH":
            for i, slot in enumerate(ob.material_slots):
                if slot.material and slot.material.name in mats:
                    ob.material_slots[i].material = mats[slot.material.name]
            for p in ob.data.polygons:
                p.use_smooth = True
    # hair (Head-local space, exactly like playerMesh.js attaches it)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "hairs.glb"))
    for ob in [x for x in bpy.data.objects if x not in before]:
        if ob.name != "short_quiff":
            bpy.data.objects.remove(ob, do_unlink=True)
    hair = bpy.data.objects["short_quiff"]
    hair.parent = o["Head"]
    hair.matrix_parent_inverse = Matrix.Identity(4)
    hair.location = (0, 0, 0)
    hair.rotation_mode = "XYZ"
    hair.rotation_euler = (0, 0, 0)
    hair.data.materials.clear()
    hair.data.materials.append(abs_mat("KA_Hair", "#332116", rough=0.3, coat=0.2, bevel=BEV * 0.6))
    for p in hair.data.polygons:
        p.use_smooth = True

    root = o["MinifigRoot"]
    root.scale = (MF_SCALE,) * 3
    d = math.radians
    # --- pose: minifig joints only (negative X = swing forward, see manifest) ---
    o["Leg_R"].rotation_euler = (d(pose["leg_r"]), 0, 0)      # kicking leg, through the ball
    o["Leg_L"].rotation_euler = (d(pose["leg_l"]), 0, 0)      # planted leg
    o["Arm_L"].rotation_euler = (d(pose["arm_l"]), d(pose.get("arm_l_y", 0)), 0)
    o["Arm_R"].rotation_euler = (d(pose["arm_r"]), d(pose.get("arm_r_y", 0)), 0)
    o["Hand_L"].rotation_euler = (0, d(pose.get("hand_l", 0)), 0)
    o["Hand_R"].rotation_euler = (0, d(pose.get("hand_r", 0)), 0)
    o["Head"].rotation_euler = (0, 0, d(pose["head"]))
    root.rotation_euler = Euler((d(pose["lean_x"]), d(pose["lean_y"]), d(pose["yaw"])), "ZYX")
    root.location = H
    bpy.context.view_layer.update()
    # plant the standing foot on the studs
    legl = o["Leg_L"]
    mz = min((legl.matrix_world @ v.co).z for v in legl.data.vertices)
    root.location.z += (STUD_H - mz) - 0.01 + pose.get("hop", 0.0)
    bpy.context.view_layer.update()
    return o


def kick_foot_tip(o, facing):
    """Front-most, lowest point of the kicking (right) leg's foot."""
    leg = o["Leg_R"]
    pts = [leg.matrix_world @ v.co for v in leg.data.vertices]
    return max(pts, key=lambda p: p.dot(facing) - 0.3 * p.z)


def build_ball(pos, vel, spin):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "ball.glb"))
    ball = [x for x in bpy.data.objects if x not in before and x.type == "MESH"][0]
    ball.rotation_mode = "XYZ"
    for m in ball.data.materials:
        b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if b:
            b.inputs["Roughness"].default_value = 0.14
            b.inputs["Coat Weight"].default_value = 0.4
            b.inputs["Coat Roughness"].default_value = 0.05
    for p in ball.data.polygons:
        p.use_smooth = True
    keyframe_motion(ball, pos, vel, spin)
    return ball


def keyframe_motion(ob, pos, vel, spin=(0, 0, 0), rot=(0, 0, 0)):
    """Linear motion centred on frame 1 so Cycles motion blur streaks it."""
    rot = Vector(rot)
    for f, s in ((0, -1.0), (1, 0.0), (2, 1.0)):
        ob.location = Vector(pos) + Vector(vel) * s
        ob.rotation_euler = rot + Vector(spin) * s
        ob.keyframe_insert("location", frame=f)
        ob.keyframe_insert("rotation_euler", frame=f)
    ad = ob.animation_data
    if ad and ad.action:
        try:
            fcs = ad.action.fcurves
        except AttributeError:   # Blender 5 layered actions
            fcs = [fc for layer in ad.action.layers for strip in layer.strips
                   for cb in strip.channelbags for fc in cb.fcurves]
        for fc in fcs:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"


BRICK_TYPES = [
    # name, nx, ny, height, studs, round, weight
    ("b2x4", 4, 2, BRICK_H, True, False, 0.6),
    ("b2x2", 2, 2, BRICK_H, True, False, 1),
    ("b1x2", 2, 1, BRICK_H, True, False, 3),
    ("b1x4", 4, 1, BRICK_H, True, False, 0.6),
    ("p2x4", 4, 2, PLATE_H, True, False, 1),
    ("p2x2", 2, 2, PLATE_H, True, False, 3),
    ("p1x2", 2, 1, PLATE_H, True, False, 3),
    ("p1x1", 1, 1, PLATE_H, True, False, 4),
    ("r1x1", 1, 1, PLATE_H, True, True, 4),
]
BRICK_COLORS = [(RED, 4), (WHITE, 3), (NAVY, 3), (GREEN_A, 2), (GREEN_B, 2)]


def wchoice(rng, items):
    tot = sum(i[-1] for i in items)
    r = rng.uniform(0, tot)
    for it in items:
        r -= it[-1]
        if r <= 0:
            return it
    return items[-1]


def make_brick(rng, kind=None, color=None, big=False):
    t = kind or wchoice(rng, BRICK_TYPES)
    if isinstance(t, str):
        t = next(b for b in BRICK_TYPES if b[0] == t)
    col = color or wchoice(rng, BRICK_COLORS)[0]
    name, nx, ny, h, studs, rnd, _ = t
    me_name = f"KA_{name}_{col}"
    me = bpy.data.meshes.get(me_name)
    if not me:
        me = brick_mesh(me_name, nx, ny, h, studs=studs, rnd=rnd)
        me.materials.append(abs_mat(f"KA_ABS_{col}", col, rough=0.13, coat=0.35))
    ob = link(bpy.data.objects.new("KA_Brick", me))
    add_bevel(ob, width=(0.35 if big else 0.25) * MM, seg=3 if big else 2)
    ob.rotation_mode = "XYZ"
    return ob


def rand_rot(rng):
    return (rng.uniform(0, 6.283), rng.uniform(0, 6.283), rng.uniform(0, 6.283))


def scatter_bricks(rng, center, ok, n=42, spread=3.0, height=2.6, turf=True):
    """Bricks bursting up out of the turf around `center`."""
    placed = 0
    tries = 0
    while placed < n and tries < 2000:
        tries += 1
        a = rng.uniform(0, 2 * math.pi)
        r = 0.25 + spread * rng.random() ** 1.3
        p = center + Vector((math.cos(a) * r, math.sin(a) * r, 0))
        z = 0.15 + (height - 0.45 * r) * rng.random() ** 0.8
        p.z = max(0.12, z)
        if not ok(p):
            continue
        ob = make_brick(rng)
        rot = Vector(rand_rot(rng))
        out = (p - center)
        out.z = 0
        vel = out.normalized() * rng.uniform(0.02, 0.07) + Vector((0, 0, rng.uniform(0.02, 0.08)))
        spin = Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15)))
        keyframe_motion(ob, p, vel, spin, rot)
        placed += 1
    # turf plates ripped up at the impact point (half sunk, tilted)
    for i in range(7 if turf else 0):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0.2, 1.3)
        p = center + Vector((math.cos(a) * r, math.sin(a) * r, rng.uniform(-0.05, 0.25)))
        if not ok(p):
            continue
        ob = make_brick(rng, kind=rng.choice(["p2x4", "p2x2", "p1x2", "b2x2"]),
                        color=rng.choice([GREEN_A, GREEN_B]))
        ob.location = p
        ob.rotation_euler = (rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.uniform(0, 6.28))


class CamFrame:
    """Maps (sx, sy) in [-1, 1] screen space + depth to world space."""

    def __init__(self, cam, W, H):
        self.m = cam.matrix_world.copy()
        hw = 18.0 / cam.data.lens
        if W >= H:
            self.hx, self.hy = hw, hw * H / W
        else:
            self.hy, self.hx = hw, hw * W / H
        self.loc = self.m.translation.copy()
        self.lens = cam.data.lens
        self.right = self.m.col[0].xyz.normalized()
        self.up = self.m.col[1].xyz.normalized()
        self.fwd = -self.m.col[2].xyz.normalized()

    def point(self, sx, sy, depth):
        return self.loc + depth * (self.fwd + sx * self.hx * self.right + sy * self.hy * self.up)

    def project(self, p):
        v = p - self.loc
        z = v.dot(self.fwd)
        return (v.dot(self.right) / z / self.hx, v.dot(self.up) / z / self.hy, z)


def lens_bricks(rng, cf, specs):
    """Hand-placed bricks very close to the lens (defocused foreground)."""
    for sx, sy, depth, kind, col, vx, vy in specs:
        ob = make_brick(rng, kind=kind, color=col, big=True)
        p = cf.point(sx, sy, depth * cf.lens / 20.0)   # same apparent size for any focal length
        vel = cf.right * vx + cf.up * vy
        keyframe_motion(ob, p, vel * 0.5, Vector((0.1, -0.07, 0.08)), Vector(rand_rot(rng)))


def add_flash_bokeh(rng, n=420):
    """Phone lights / camera flashes in the stands: ray-cast from the pitch
    onto the stadium bowl, tiny emissive spheres -> bokeh discs after DoF."""
    dg = bpy.context.evaluated_depsgraph_get()
    sc = bpy.context.scene
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.07)
    me = bpy.data.meshes.new("KA_Flash")
    bm.to_mesh(me)
    bm.free()
    mats = [abs_mat("KA_FlashW", "#FFFFFF", emit="#EAF2FF", emit_str=60.0),
            abs_mat("KA_FlashA", "#FFFFFF", emit="#FFC874", emit_str=50.0),
            abs_mat("KA_FlashR", "#FFFFFF", emit="#FF3A3A", emit_str=40.0)]
    made = 0
    for _ in range(n * 3):
        if made >= n:
            break
        x = rng.uniform(-30, 30)
        side = rng.choice([1, 1, 1, -1])
        o = Vector((x * 0.6, 0, 1.0))
        el = math.radians(rng.uniform(4, 30))
        az = rng.uniform(-0.5, 0.5)
        d = Vector((math.sin(az) + x * 0.012, side * math.cos(el), math.sin(el))).normalized()
        hit, loc, nrm, idx, ob, mtx = sc.ray_cast(dg, o, d)
        if not hit or not ob or "Stands" not in ob.name:
            continue
        f = link(bpy.data.objects.new("KA_FlashObj", me.copy()))
        f.data.materials.append(rng.choice(mats[:2] * 4 + mats[2:]))
        f.location = loc + nrm * 0.12
        f.scale = (rng.uniform(0.6, 1.4),) * 3
        made += 1
    log("flash bokeh", made)


def area(name, loc, target, size, power, color, shape="DISK", size_y=None):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = shape
    ld.size = size
    if size_y:
        ld.size_y = size_y
    ld.energy = power
    ld.color = color
    ob = link(bpy.data.objects.new(name, ld))
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def build_lights(H, chest):
    w = bpy.context.scene.world or bpy.data.worlds.new("KA_World")
    bpy.context.scene.world = w
    nt = w.node_tree
    bg = nt.nodes.get("Background") or nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.006, 0.010, 0.026, 1)
    bg.inputs["Strength"].default_value = 1.0
    # cold floodlight key from behind / above
    area("KA_KeyBack", H + Vector((-2.5, 7.0, 9.0)), chest, 5.0, 3500, (0.78, 0.87, 1.0))
    # warm / red rim from back-right
    area("KA_RimRed", H + Vector((3.6, 2.6, 2.6)), chest, 2.2, 1800, (1.0, 0.22, 0.12))
    # cool front fill (keeps the face readable)
    area("KA_Fill", H + Vector((-3.0, -5.0, 3.6)), chest, 4.0, 380, (0.82, 0.9, 1.0))
    # warm kicker low from front-right, catches the ball & bricks
    area("KA_Kicker", H + Vector((3.0, -4.5, 0.8)), chest + Vector((0, 0, -0.6)), 1.5, 150, (1.0, 0.75, 0.55))
    # general pitch wash from the floodlight rows (so stands/turf aren't black)
    for x in (-18, 0, 18):
        for y in (-17, 17):
            area("KA_Flood", Vector((x, y, 33)), Vector((x * 0.3, 0, 0)), 8.0, 3000, (0.85, 0.92, 1.0))


# ----------------------------------------------------------------------------
# Render setup / compositor
# ----------------------------------------------------------------------------
def setup_render(W, H, samples, out_path, transparent=False):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
            try:
                prefs.compute_device_type = t
                prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type != "CPU"]
                if gpus:
                    for d in prefs.devices:
                        d.use = True
                    cy.device = "GPU"
                    log("GPU:", t, [d.name for d in gpus])
                    break
            except Exception:
                pass
    except Exception:
        pass
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    cy.max_bounces = 6
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 4
    cy.transparent_max_bounces = 16
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.blur_glossy = 1.0
    cy.sample_clamp_indirect = 8.0
    sc.render.resolution_x = int(W * ARGS["scale"])
    sc.render.resolution_y = int(H * ARGS["scale"])
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.render.use_motion_blur = True
    sc.render.motion_blur_shutter = 0.6
    sc.frame_set(1)
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Punchy", "Punchy", "AgX - Medium High Contrast"):
        try:
            sc.view_settings.look = look
            break
        except Exception:
            pass
    sc.view_settings.exposure = 0.0
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.image_settings.color_depth = "8"
    sc.render.filepath = out_path


def build_comp(left_dark=0.0, top_dark=0.0, vignette=0.4, bloom=0.3, streak=0.2):
    sc = bpy.context.scene
    W, H = sc.render.resolution_x, sc.render.resolution_y
    ng = bpy.data.node_groups.new("KA_Comp", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    sc.compositing_node_group = ng
    N, L = ng.nodes, ng.links
    rl = N.new("CompositorNodeRLayers")
    img = rl.outputs["Image"]

    def glare(src, typ, **kw):
        g = N.new("CompositorNodeGlare")
        g.inputs["Type"].default_value = typ
        g.inputs["Quality"].default_value = "High"
        for k, v in kw.items():
            g.inputs[k].default_value = v
        L.new(src, g.inputs["Image"])
        return g.outputs["Image"]

    img = glare(img, "Bloom", Threshold=1.6, Strength=bloom, Size=0.8)
    if streak > 0:
        img = glare(img, "Streaks", Threshold=3.0, Strength=streak, Streaks=2,
                    **{"Streaks Angle": math.radians(8), "Fade": 0.93})
    ld = N.new("CompositorNodeLensdist")
    ld.inputs["Dispersion"].default_value = 0.012
    L.new(img, ld.inputs["Image"])
    img = ld.outputs["Image"]

    # normalised pixel coordinates
    ic = N.new("CompositorNodeImageCoordinates")
    L.new(rl.outputs["Image"], ic.inputs["Image"])
    vdiv = N.new("ShaderNodeVectorMath")
    vdiv.operation = "DIVIDE"
    L.new(ic.outputs["Pixel"], vdiv.inputs[0])
    vdiv.inputs[1].default_value = (W, H, 1)
    sep = N.new("ShaderNodeSeparateXYZ")
    L.new(vdiv.outputs["Vector"], sep.inputs["Vector"])

    def mult(src, fac_socket):
        mx = N.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        mx.blend_type = "MULTIPLY"
        mx.inputs[0].default_value = 1.0
        L.new(src, mx.inputs[6])
        L.new(fac_socket, mx.inputs[7])
        return mx.outputs[2]

    def mrange(src, a, b, c, d):
        m = N.new("ShaderNodeMapRange")
        m.interpolation_type = "SMOOTHSTEP"
        m.clamp = True
        L.new(src, m.inputs["Value"])
        m.inputs["From Min"].default_value = a
        m.inputs["From Max"].default_value = b
        m.inputs["To Min"].default_value = c
        m.inputs["To Max"].default_value = d
        return m.outputs["Result"]

    if left_dark > 0:
        img = mult(img, mrange(sep.outputs["X"], 0.02, 0.45, 1 - left_dark, 1.0))
    if top_dark > 0:
        img = mult(img, mrange(sep.outputs["Y"], 0.62, 1.0, 1.0, 1 - top_dark))
    if vignette > 0:
        sub = N.new("ShaderNodeVectorMath")
        sub.operation = "SUBTRACT"
        L.new(vdiv.outputs["Vector"], sub.inputs[0])
        sub.inputs[1].default_value = (0.5, 0.5, 0)
        sc2 = N.new("ShaderNodeVectorMath")
        sc2.operation = "MULTIPLY"
        L.new(sub.outputs["Vector"], sc2.inputs[0])
        sc2.inputs[1].default_value = (W / max(W, H), H / max(W, H), 0)
        ln = N.new("ShaderNodeVectorMath")
        ln.operation = "LENGTH"
        L.new(sc2.outputs["Vector"], ln.inputs[0])
        img = mult(img, mrange(ln.outputs["Value"], 0.25, 0.75, 1.0, 1 - vignette))
    hs = N.new("CompositorNodeHueSat")
    hs.inputs["Saturation"].default_value = 1.08
    L.new(img, hs.inputs["Image"])
    go = N.new("NodeGroupOutput")
    L.new(hs.outputs["Image"], go.inputs[0])


# ----------------------------------------------------------------------------
# Shots
# ----------------------------------------------------------------------------
HERO = Vector((1.6, -9.0, 0.0))     # Rodado's root on the pitch (right of halfway line)

POSE = dict(leg_r=-80, leg_l=30, arm_l=-35, arm_l_y=-62, arm_r=55, arm_r_y=25,
            hand_l=-30, hand_r=25, head=24, lean_x=-12, lean_y=-8, yaw=-30, hop=0.0)

SHOTS = {
    # name: resolution, camera offset from HERO, aim offset, lens, roll, focus offset,
    #       f-stop, comp params, lens-brick specs (sx, sy, depth, kind, colour, vx, vy)
    "posecheck": dict(W=1200, H=1200, cam=(1.5, -6.5, 1.4), aim=(0, 0, 1.2), lens=35, roll=0, fstop=4.0,
                      comp=dict(vignette=0.0), lens_bricks=[]),
    "posecheck2": dict(W=1200, H=1200, cam=(-6.5, -1.0, 1.4), aim=(0, 0, 1.2), lens=35, roll=0, fstop=4.0,
                      comp=dict(vignette=0.0), lens_bricks=[]),
    "wide": dict(W=1920, H=1080, cam=(0.95, -2.7, 0.36), aim=(-0.95, 0.0, 1.45), lens=20, calm_x=-0.12, ball_side=0.95, ball_speed=0.18, n_bricks=20, n_left=5,
                 roll=-7, fstop=0.3, comp=dict(left_dark=0.65, vignette=0.45),
                 lens_bricks=[(0.86, -0.78, 2.3, "p1x2", RED, 0.10, 0.06),
                              (0.90, 0.72, 2.6, "p1x1", NAVY, 0.08, 0.10),
                              (0.30, -0.92, 1.8, "r1x1", WHITE, 0.03, 0.05),
                              (-0.90, -0.80, 2.2, "p1x1", GREEN_B, -0.04, 0.05)]),
    "mobile": dict(W=1080, H=1350, cam=(0.85, -3.3, 0.36), aim=(-0.62, 0.0, 1.7), lens=27, calm_y=0.45, ball_side=0.95, ball_speed=0.18, n_bricks=12, n_back=18, n_screen=10,
                   roll=-6, fstop=0.3, comp=dict(top_dark=0.45, vignette=0.4),
                   lens_bricks=[(0.88, -0.86, 2.4, "p1x2", RED, 0.08, 0.05),
                                (-0.88, -0.78, 2.7, "p1x1", NAVY, -0.06, 0.05),
                                (0.90, 0.10, 2.6, "r1x1", WHITE, 0.04, 0.06)]),
    "cover": dict(W=1080, H=1080, cam=(0.85, -3.05, 0.34), aim=(-0.40, 0.0, 2.0), lens=22, calm_y=0.35, ball_side=0.95, ball_speed=0.18, n_bricks=12, n_back=18, n_screen=10,
                  roll=-6, fstop=0.3, comp=dict(top_dark=0.55, vignette=0.4),
                  lens_bricks=[(0.88, -0.86, 2.4, "p1x2", RED, 0.08, 0.05),
                               (-0.88, -0.80, 2.7, "p1x1", NAVY, -0.06, 0.05),
                               (0.90, 0.05, 2.6, "r1x1", WHITE, 0.04, 0.06)]),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"


def render_shot(name):
    t0 = time.time()
    S = SHOTS[name]
    reset()
    rng = random.Random(1906)
    build_stadium()
    build_turf()
    rod = build_rodado(HERO, POSE)
    chest = rod["Torso"].matrix_world.translation + Vector((0, 0, 0.35))
    yaw = math.radians(POSE["yaw"])
    facing = Vector((math.sin(yaw), -math.cos(yaw), 0))

    # camera
    camd = bpy.data.cameras.new("KA_Cam")
    camd.lens = S["lens"]
    camd.sensor_width = 36
    camd.sensor_fit = "AUTO"
    camd.clip_start = 0.02
    camd.clip_end = 400
    cam = link(bpy.data.objects.new("KA_Cam", camd))
    cam.location = HERO + Vector(S["cam"])
    aim = HERO + Vector(S["aim"])
    q = (aim - cam.location).to_track_quat("-Z", "Y")
    cam.rotation_euler = (q @ Quaternion((0, 0, 1), math.radians(S["roll"]))).to_euler()
    bpy.context.scene.camera = cam
    focus = link(bpy.data.objects.new("KA_Focus", None))
    focus.location = chest + Vector((0, 0, 0.1))
    camd.dof.use_dof = not ARGS.get("nodof")
    camd.dof.focus_object = focus
    camd.dof.aperture_fstop = S["fstop"]
    camd.dof.aperture_blades = 7
    camd.dof.aperture_rotation = math.radians(15)
    bpy.context.view_layer.update()

    # ball just leaving the boot, flying toward the lens (left of it)
    tip = kick_foot_tip(rod, facing)
    to_cam = (cam.location - tip)
    to_cam.z = 0
    to_cam.normalize()
    cf = CamFrame(cam, S["W"], S["H"])
    side = Vector((cf.right.x, cf.right.y, 0)).normalized()
    # ball flies toward the lens but slightly screen-left so it never hides the kicking boot
    bdir = (to_cam - side * S.get("ball_side", 0.55)).normalized()
    bpos = tip + bdir * S.get("ball_dist", 0.55) + Vector((0, 0, 0.18))
    bvel = (bdir + Vector((0, 0, 0.10))).normalized() * S.get("ball_speed", 0.28)
    build_ball(bpos, bvel, (0.5, 0.15, 0.1))

    # bricks: keep them off the hero's silhouette (when in front of him), off
    # the ball, and away from the lens (lens bricks are placed by hand)
    impact = Vector((tip.x, tip.y, 0)).lerp(Vector((HERO.x, HERO.y, 0)), 0.5)
    head = rod["Head"].matrix_world.translation
    hero_pts = [HERO, HERO + Vector((0, 0, 2.5)), head + Vector((0, 0, 0.5)), chest, tip]
    pr = [cf.project(p) for p in hero_pts]
    hx0, hx1 = min(p[0] for p in pr) - 0.08, max(p[0] for p in pr) + 0.08
    hy0, hy1 = min(p[1] for p in pr) - 0.05, max(p[1] for p in pr) + 0.08
    hdepth = cf.project(chest)[2]
    bpr = cf.project(bpos)

    def ok(p):
        sx, sy, z = cf.project(p)
        if z < hdepth - S.get("front_allow", 0.15) or abs(sx) > 1.1 or abs(sy) > 1.1:
            return False
        if sx < S.get("calm_x", -2) and z < hdepth + 5.0:
            return False
        if sy > S.get("calm_y", 2) and z < hdepth + 5.0:
            return False
        if (p - HERO).xy.length < 0.9 and p.z < 2.9:
            return False
        if (p - bpos).length < 0.9:
            return False
        if hx0 < sx < hx1 and hy0 < sy < hy1 and z < hdepth + 0.6:
            return False
        if math.hypot(sx - bpr[0], sy - bpr[1]) < 0.2 and z < bpr[2] + 0.5:
            return False
        return True

    log("cam", tuple(cam.location), "hero", tuple(HERO), "tip", tuple(tip), "ball", tuple(bpos))
    if not ARGS.get("nobricks"):
        scatter_bricks(rng, impact, ok, n=S.get("n_bricks", 24), spread=2.8, height=3.0)
        away = (HERO - cam.location)
        away.z = 0
        away.normalize()
        scatter_bricks(rng, HERO + away * 3.5, ok, n=S.get("n_back", 30), spread=3.5, height=4.5, turf=False)
        # extra debris spread over the action side of the frame (screen-space placement)
        placed = 0
        for _ in range(600):
            if placed >= S.get("n_screen", 18):
                break
            sx = rng.uniform(S.get("calm_x", -1.0) + 0.05, 1.0)
            sy = rng.uniform(-0.3, 0.95)
            p = cf.point(sx, sy, rng.uniform(hdepth + 0.3, hdepth + 7.0))
            if p.z < 0.3 or not ok(p):
                continue
            near = cf.project(p)[2] < hdepth + 3.0
            ob = make_brick(rng, kind=rng.choice(["p1x1", "r1x1", "p1x2", "b1x2", "p2x2"]) if near else None)
            keyframe_motion(ob, p, Vector((rng.uniform(-.05, .05), rng.uniform(-.05, .05), rng.uniform(0.02, 0.08))),
                            Vector((rng.uniform(-.15, .15), rng.uniform(-.15, .15), rng.uniform(-.15, .15))), Vector(rand_rot(rng)))
            placed += 1
        for _ in range(S.get("n_left", 0)):     # a few small, far, soft bricks on the calm side
            p = cf.point(rng.uniform(-0.95, S.get("calm_x", -1.0)), rng.uniform(-0.1, 0.9), rng.uniform(hdepth + 5.2, hdepth + 9.0))
            ob = make_brick(rng, kind=rng.choice(["p1x1", "r1x1", "p1x2"]))
            keyframe_motion(ob, p, Vector((0, 0, 0.04)), Vector((0.1, 0.1, 0.1)), Vector(rand_rot(rng)))
    if not ARGS.get("nolens"):
        lens_bricks(rng, cf, S["lens_bricks"])
    add_flash_bokeh(rng)
    build_lights(HERO, chest)

    out = os.path.join(ARGS["tmp"], f"render_{name}.png")
    setup_render(S["W"], S["H"], ARGS["samples"], out)
    build_comp(**S["comp"])
    log(f"{name}: scene built in {time.time() - t0:.1f}s, rendering {bpy.context.scene.render.resolution_x}x{bpy.context.scene.render.resolution_y} @ {ARGS['samples']} spp")
    t1 = time.time()
    bpy.ops.render.render(write_still=True)
    log(f"{name}: render {time.time() - t1:.1f}s -> {out}")
    if ARGS.get("save_blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ARGS["tmp"], f"{name}.blend"))


# ----------------------------------------------------------------------------
# Title lettering ("WISŁA" / "LEGOOOL!")
# ----------------------------------------------------------------------------
FONT = r"C:\Windows\Fonts\ariblk.ttf"


def title_text(body, size, extrude, bevel, offset=0.0, shear=0.0):
    cu = bpy.data.curves.new("KA_T", "FONT")
    cu.body = body
    cu.font = bpy.data.fonts.load(FONT, check_existing=True)
    cu.size = size
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.bevel_resolution = 4
    cu.offset = offset
    cu.shear = shear
    cu.align_x = "LEFT"
    cu.align_y = "CENTER"
    cu.resolution_u = 6
    ob = link(bpy.data.objects.new("KA_Title", cu))
    return ob


def inflated_glyphs(txt, s, extrude, radius, mat, shear):
    """Text -> mesh -> dense surface points -> volume (sphere radius) -> mesh."""
    tmp = title_text(txt, s, extrude, 0.0, 0.0, shear)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    ob = link(bpy.data.objects.new("KA_TitleOutline", me))
    ng = bpy.data.node_groups.new("KA_Inflate", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N, L = ng.nodes, ng.links
    gi, go = N.new("NodeGroupInput"), N.new("NodeGroupOutput")
    vox = max(0.003, radius / 10.0)
    dp = N.new("GeometryNodeDistributePointsOnFaces")
    dp.distribute_method = "POISSON"          # even spacing -> no lumpy surface
    dp.inputs["Distance Min"].default_value = radius * 0.12
    dp.inputs["Density Max"].default_value = 1.0 / (radius * 0.1) ** 2
    pv = N.new("GeometryNodePointsToVolume")
    pv.inputs["Resolution Mode"].default_value = "Size"
    pv.inputs["Voxel Size"].default_value = vox
    pv.inputs["Radius"].default_value = radius
    vm = N.new("GeometryNodeVolumeToMesh")
    vm.inputs["Resolution Mode"].default_value = "Size"
    vm.inputs["Voxel Size"].default_value = vox
    vm.inputs["Threshold"].default_value = 0.1
    # relax the voxel surface a little (blurred positions)
    pos = N.new("GeometryNodeInputPosition")
    bl = N.new("GeometryNodeBlurAttribute")
    bl.data_type = "FLOAT_VECTOR"
    bl.inputs["Iterations"].default_value = 4
    sp = N.new("GeometryNodeSetPosition")
    ss = N.new("GeometryNodeSetShadeSmooth")
    sm = N.new("GeometryNodeSetMaterial")
    sm.inputs["Material"].default_value = mat
    L.new(gi.outputs[0], dp.inputs["Mesh"])
    L.new(dp.outputs["Points"], pv.inputs["Points"])
    L.new(pv.outputs["Volume"], vm.inputs["Volume"])
    L.new(pos.outputs["Position"], bl.inputs[0])
    L.new(vm.outputs["Mesh"], sp.inputs["Geometry"])
    L.new(bl.outputs[0], sp.inputs["Position"])
    L.new(sp.outputs["Geometry"], ss.inputs[0])
    L.new(ss.outputs[0], sm.inputs["Geometry"])
    L.new(sm.outputs["Geometry"], go.inputs[0])
    md = ob.modifiers.new("Inflate", "NODES")
    md.node_group = ng
    return ob


def layered_word(parts, x0, y0, z0, face_col, out1, out2, shear=0.18, gap=0.06, depth=0.5):
    """Each part = (text, scale). Three stacked layers per glyph group:
    front face (bevelled glossy), fat outline 1, fatter extruded outline 2."""
    x = x0
    objs = []
    for txt, s in parts:
        front = title_text(txt, s, 0.06 * s, 0.035 * s, 0.0, shear)
        front.data.materials.append(face_col)
        bpy.context.view_layer.update()
        w = front.dimensions.x
        # Outlines: the glyph mesh "inflated" through a points->volume->mesh
        # round trip, which gives perfectly rounded offsets (curve offset /
        # bevel produce spikes on acute corners like W, Ł).
        r1, r2 = 0.075 * s, 0.16 * s
        e2 = depth * s / 2
        o1 = inflated_glyphs(txt, s, 0.03 * s, r1, out1, shear)
        o2 = inflated_glyphs(txt, s, e2, r2, out2, shear)
        for ob, dz in ((front, 0.0), (o1, 0.095 * s - 0.03 * s - r1 - 0.02 * s),
                       (o2, 0.095 * s - 0.03 * s - r1 - 0.04 * s - e2 - r2 + r1 * 0.5)):
            ob.location = (x, y0, z0 + dz)
        objs.append((front, o1, o2))
        x += w + gap * s + 0.02
    return objs, x - x0


def render_title():
    reset()
    sc = bpy.context.scene
    red = abs_mat("KA_TRed", "#B30A22", rough=0.12, coat=0.5)
    white = abs_mat("KA_TWhite", WHITE, rough=0.14, coat=0.5)
    navy = abs_mat("KA_TNavy", NAVY, rough=0.38, coat=0.1)
    gold = abs_mat("KA_TGold", "#F2C14E", rough=0.2, coat=0.4)

    # Text objects lie in XY plane facing +Z; we look down from +Z.
    big, wbig = layered_word([("LEG", 1.0), ("O", 1.1), ("O", 1.22), ("O", 1.36), ("L!", 1.0)],
                             0, 0, 0, red, white, navy, shear=0.16, depth=0.9)
    small, wsmall = layered_word([("WISŁA", 0.74)], 0, 0, 0, white, red, navy, shear=0.16, depth=0.45)
    for f in big:
        for ob in f:
            ob.location.x -= wbig / 2
    for f in small:
        for ob in f:
            ob.location.x -= wsmall / 2 + 0.1
            ob.location.y += 1.32
    # navy brick plate behind WISŁA with studs (brick-built banner)
    pw = int(math.ceil((wsmall + 0.9) / (2 * P * 3.0)))
    plate = brick_mesh("KA_TitlePlate", pw * 2, 2, PLATE_H * 1.0, studs=True, hollow=False)
    plate.materials.append(red)
    pl = link(bpy.data.objects.new("KA_Plate", plate))
    pl.scale = (3.0, 3.0, 3.0)
    pl.rotation_euler = (math.radians(90), 0, 0)   # studs point up (+Y on screen)
    bpy.context.view_layer.update()
    add_bevel(pl, width=0.4 * MM, seg=2)
    pl.location = (-0.25, 1.12 + 0.05, -0.75)
    pl.hide_render = True   # (kept for experimentation; looks busy, so off)

    # (no shadow catcher: the drop shadow is added in compositing so the
    #  transparent title has no rectangular darkening around it)

    camd = bpy.data.cameras.new("KA_TCam")
    camd.lens = 60
    cam = link(bpy.data.objects.new("KA_TCam", camd))
    cam.location = (0.6, -3.6, 13.4)
    q = (Vector((0, 0.45, 0)) - cam.location).to_track_quat("-Z", "Y")
    cam.rotation_euler = (q @ Quaternion((0, 0, 1), math.radians(-15))).to_euler()   # tilt: rising to the right
    sc.camera = cam
    w = bpy.data.worlds.new("KA_TW")
    sc.world = w
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.02, 0.03, 0.06, 1)
    area("KA_TKey", (-6, 6, 12), (0, 0, 0), 6, 1700, (0.85, 0.92, 1.0))
    area("KA_TRim", (8, 4, 3), (0, 0, 0), 3, 900, (1.0, 0.35, 0.25))
    area("KA_TFill", (2, -8, 8), (0, 0, 0), 8, 450, (1.0, 0.95, 0.9))
    area("KA_TTop", (0, 12, 4), (0, 0, 0), 10, 700, (0.7, 0.8, 1.0), shape="RECTANGLE", size_y=2)
    out = os.path.join(ARGS["tmp"], "render_title.png")
    setup_render(2400, 1200, max(64, ARGS["samples"] // 2), out, transparent=True)
    sc.render.use_motion_blur = False
    sc.view_settings.look = "None"
    sc.compositing_node_group = None
    t1 = time.time()
    bpy.ops.render.render(write_still=True)
    log(f"title: render {time.time() - t1:.1f}s -> {out}")


# ----------------------------------------------------------------------------
# Post: ffmpeg exports
# ----------------------------------------------------------------------------
def ff(*args):
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args]
    log(" ".join(cmd))
    subprocess.run(cmd, check=True)


def post():
    # The shipped key art (public/assets/keyart) is the Nano Banana image the
    # user picked (see generate_keyart_nanobanana.mjs); Blender-only exports go
    # to <tmp>/deliverables unless --publish 1 is passed, so a re-run never
    # silently overwrites the chosen files.
    out_dir = OUT_DIR if ARGS.get("publish") else os.path.join(ARGS["tmp"], "deliverables")
    os.makedirs(out_dir, exist_ok=True)
    T = ARGS["tmp"]
    wide = os.path.join(T, "render_wide.png")
    mob = os.path.join(T, "render_mobile.png")
    cov = os.path.join(T, "render_cover.png")
    title = os.path.join(T, "render_title.png")
    o = lambda n: os.path.join(out_dir, n)
    ff("-i", wide, "-vf", "scale=1920:1080:flags=lanczos", "-c:v", "libwebp", "-quality", "82",
       "-compression_level", "6", o("keyart-wide.webp"))
    ff("-i", wide, "-vf", "scale=1920:1080:flags=lanczos", "-q:v", "4", o("keyart-wide.jpg"))
    ff("-i", mob, "-vf", "scale=1080:1350:flags=lanczos", "-c:v", "libwebp", "-quality", "80",
       "-compression_level", "6", o("keyart-wide-mobile.webp"))
    # cover: title across the top
    ff("-i", cov, "-i", title, "-filter_complex",
       "[1:v]trim=end_frame=1,scale=1000:-1:flags=lanczos[t];"
       "[0:v]scale=1080:1080[b];[b][t]overlay=(W-w)/2:6:format=auto,format=rgb24",
       "-frames:v", "1", o("keyart-cover.png"))
    # presentation: title over the calm left side of the wide key art
    ff("-i", wide, "-i", title, "-filter_complex",
       "[1:v]scale=860:-1:flags=lanczos[t];"
       "[0:v]scale=1920:1080[b];[b][t]overlay=40:(H-h)/2-40:format=auto,format=rgb24",
       "-frames:v", "1", o("keyart-presentation.png"))
    for n in sorted(os.listdir(out_dir)):
        log(f"{n}: {os.path.getsize(o(n)) / 1024:.0f} KB")


if __name__ == "__main__":
    shot = ARGS["shot"]
    T0 = time.time()
    if shot in SHOTS:
        render_shot(shot)
    elif shot == "title":
        render_title()
    elif shot == "post":
        post()
    elif shot == "all":
        for s in ("wide", "mobile", "cover"):
            render_shot(s)
        render_title()
        post()
    log(f"done in {time.time() - T0:.0f}s")
