"""
Export articulated LEGO Minifigure rig (minifig-base.glb), all 21 sculpted 3D
LEGO hairpieces in Head local space (hairs.glb), and glossy 32-panel LEGO
soccer ball with tangent-space panel-seam normal map (ball.glb).

Reuses exact geometry & UV math from C:\GitHub\R22\blender\build_lego_player.py
and C:\GitHub\R22\blender\build_lego_squad.py without modifying them!

Run with Blender 5.2:
  blender --background --python C:\GitHub\R22\lego-wisla-gra\scripts\export_minifig_and_hairs.py
"""

import os
import sys
import json
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

BLENDER_SRC_DIR = r"C:\GitHub\R22\blender"
if BLENDER_SRC_DIR not in sys.path:
    sys.path.insert(0, BLENDER_SRC_DIR)

import build_lego_player as base
import build_lego_squad as squad

OUT_DIR = r"C:\GitHub\R22\lego-wisla-gra\public\assets"
ROSTER_PATH = os.path.join(BLENDER_SRC_DIR, "squad_roster.json")
OUT_MINIFIG = os.path.join(OUT_DIR, "minifig-base.glb")
OUT_HAIRS = os.path.join(OUT_DIR, "hairs.glb")
OUT_BALL = os.path.join(OUT_DIR, "ball.glb")
OUT_RIG_META = os.path.join(OUT_DIR, "_rig_meta.tmp.json")


def make_clean_pbr(name, rgba=(1.0, 1.0, 1.0, 1.0), roughness=0.18, metalness=0.0):
    """Create clean glTF-friendly Principled BSDF material (zero Cycles-only nodes)."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def shift_mesh_origin(obj, world_pivot_blender):
    """
    Reposition object origin to world_pivot_blender while keeping all world-space
    vertex positions and UVs 100% identical!
    """
    piv = Vector(world_pivot_blender)
    me = obj.data
    for v in me.vertices:
        v.co -= piv
    me.update()
    obj.location = piv


def reparent_keep_world(child, parent):
    """Parent child to parent while preserving child's exact world-space position."""
    child_world = child.location.copy()
    # Compute parent's accumulated world position (pure translations here)
    p = parent
    p_world = Vector((0.0, 0.0, 0.0))
    while p is not None:
        p_world += p.location
        p = p.parent
    child.parent = parent
    child.location = child_world - p_world


def bl_to_three(v):
    return [round(float(v[0]), 6), round(float(v[2]), 6), round(float(-v[1]), 6)]


# =============================================================================
# 1. ARTICULATED MINIFIGURE BASE RIG (minifig-base.glb)
# =============================================================================
def export_minifig_base():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.data.collections.new("Minifig_Base")
    bpy.context.scene.collection.children.link(col)

    # Clean glTF materials with deterministic names (no embedded textures -> super light GLB,
    # Three.js swaps textures dynamically per player/kit via manifest.json!)
    mat_torso_base   = make_clean_pbr("Mat_Torso_Base",   base.srgb_to_linear("#A60615"), roughness=0.22)
    mat_torso_front  = make_clean_pbr("Mat_Torso_Front",  (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_torso_back   = make_clean_pbr("Mat_Torso_Back",   (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_legs_front   = make_clean_pbr("Mat_Legs_Front",   (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_legs_back    = make_clean_pbr("Mat_Legs_Back",    (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_sleeve_r     = make_clean_pbr("Mat_Sleeve_Right", (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_sleeve_l     = make_clean_pbr("Mat_Sleeve_Left",  (1.0, 1.0, 1.0, 1.0), roughness=0.22)
    mat_skin         = make_clean_pbr("Mat_Skin",         base.srgb_to_linear("#F2C89E"), roughness=0.24)
    mat_hand         = make_clean_pbr("Mat_Hand",         base.srgb_to_linear("#F2C89E"), roughness=0.24)
    mat_head_face    = make_clean_pbr("Mat_Head_Face",    (1.0, 1.0, 1.0, 1.0), roughness=0.24)
    mat_polo_collar  = make_clean_pbr("Mat_Polo_Collar",  base.srgb_to_linear("#F4F6F9"), roughness=0.22)

    class CleanRigMatLib:
        def make_abs(self, name, hex_col, **kw):
            if "Jersey_Base" in name:
                return mat_torso_base
            if "Polo_White" in name:
                return mat_polo_collar
            if "Skin" in name:
                return mat_skin
            return make_clean_pbr(name, base.srgb_to_linear(hex_col), roughness=0.22)

        def make_printed(self, name, png_file, **kw):
            mapping = {
                "legs_front.png":   mat_legs_front,
                "legs_back.png":    mat_legs_back,
                "torso_front.png":  mat_torso_front,
                "torso_back.png":   mat_torso_back,
                "sleeve_right.png": mat_sleeve_r,
                "sleeve_left.png":  mat_sleeve_l,
                "head_face.png":    mat_head_face,
            }
            return mapping[png_file]

    mat_lib = CleanRigMatLib()
    # Enable has_3d_polo_collar=True so PoloCollar mesh is built and included (toggleable in Three.js!)
    colors = {
        "jersey": "#A60615",
        "shorts": "#F4F5F7",
        "skin":   "#F2C89E",
        "hair":   "#2A1810",
        "hair_style": "quiff",
        "has_3d_polo_collar": True,
    }

    # Build exact LEGO minifigure parts using build_lego_player.py (100% identical UVs & proportions!)
    hips_obj = base.build_hips(col, mat_lib, colors)
    leg_r_obj = base.build_leg("Leg_R", -1, col, mat_lib, colors)
    leg_l_obj = base.build_leg("Leg_L", +1, col, mat_lib, colors)
    torso_obj = base.build_torso(col, mat_lib, colors)
    arm_r_obj, hand_r_obj = base.build_arm_and_hand(-1, col, mat_lib, colors)
    arm_l_obj, hand_l_obj = base.build_arm_and_hand(+1, col, mat_lib, colors)
    head_obj = base.build_head(col, mat_lib, colors)

    neck_peg_obj = bpy.data.objects["Minifig_NeckPeg"]
    polo_collar_obj = bpy.data.objects["Minifig_Polo_Collar"]

    # Assign dedicated Mat_Hand to Hand_R and Hand_L so GKs can tint gloves independently from face/neck skin!
    hand_r_obj.data.materials[0] = mat_hand
    hand_l_obj.data.materials[0] = mat_hand

    # Rename all objects to exact clean node names requested
    hips_obj.name = "Hips"
    leg_r_obj.name = "Leg_R"
    leg_l_obj.name = "Leg_L"
    torso_obj.name = "Torso"
    neck_peg_obj.name = "NeckPeg"
    polo_collar_obj.name = "PoloCollar"
    arm_r_obj.name = "Arm_R"
    hand_r_obj.name = "Hand_R"
    arm_l_obj.name = "Arm_L"
    hand_l_obj.name = "Hand_L"
    head_obj.name = "Head"

    # Exact mechanical LEGO joint pivots in Blender Z-up world space
    PIV_HIPS   = Vector((0.0,      0.0,     base.Z_HIP_AXIS))       # (0, 0, 0.0099)
    PIV_LEG_R  = Vector((-0.00424, 0.0,     base.Z_HIP_AXIS))       # center of right leg on hip axle
    PIV_LEG_L  = Vector((+0.00424, 0.0,     base.Z_HIP_AXIS))       # center of left leg on hip axle
    PIV_TORSO  = Vector((0.0,      0.0,     base.Z_TORSO_BOT))      # waist pivot (0, 0, 0.0159)
    PIV_NECK   = Vector((0.0,      0.0,     base.Z_TORSO_TOP))      # top of torso (0, 0, 0.0285)
    PIV_COLLAR = Vector((0.0,      0.0,     base.Z_TORSO_TOP))      # sits on torso shoulders
    PIV_ARM_R  = Vector((-0.00630, 0.0,     0.02580))               # exact LEGO shoulder axle pin
    PIV_ARM_L  = Vector((+0.00630, 0.0,     0.02580))               # exact LEGO shoulder axle pin
    PIV_HAND_R = Vector((-0.01078, -0.0019, 0.01675))               # exact right wrist center
    PIV_HAND_L = Vector((+0.01078, -0.0019, 0.01675))               # exact left wrist center
    PIV_HEAD   = Vector((0.0,      0.0,     base.Z_HEAD_BOT))       # neck pivot (0, 0, 0.0293)

    shift_mesh_origin(hips_obj,        PIV_HIPS)
    shift_mesh_origin(leg_r_obj,       PIV_LEG_R)
    shift_mesh_origin(leg_l_obj,       PIV_LEG_L)
    shift_mesh_origin(torso_obj,       PIV_TORSO)
    shift_mesh_origin(neck_peg_obj,    PIV_NECK)
    shift_mesh_origin(polo_collar_obj, PIV_COLLAR)
    shift_mesh_origin(arm_r_obj,       PIV_ARM_R)
    shift_mesh_origin(hand_r_obj,      PIV_HAND_R)
    shift_mesh_origin(arm_l_obj,       PIV_ARM_L)
    shift_mesh_origin(hand_l_obj,      PIV_HAND_L)
    shift_mesh_origin(head_obj,        PIV_HEAD)

    # Create MinifigRoot empty at (0, 0, 0) (feet sole = 0.0) and build clean articulated hierarchy!
    root = bpy.data.objects.new("MinifigRoot", None)
    root.location = (0.0, 0.0, 0.0)
    col.objects.link(root)

    reparent_keep_world(hips_obj,        root)
    reparent_keep_world(leg_r_obj,       hips_obj)
    reparent_keep_world(leg_l_obj,       hips_obj)
    reparent_keep_world(torso_obj,       hips_obj)
    reparent_keep_world(neck_peg_obj,    torso_obj)
    reparent_keep_world(polo_collar_obj, torso_obj)
    reparent_keep_world(arm_r_obj,       torso_obj)
    reparent_keep_world(hand_r_obj,      arm_r_obj)
    reparent_keep_world(arm_l_obj,       torso_obj)
    reparent_keep_world(hand_l_obj,      arm_l_obj)
    reparent_keep_world(head_obj,        torso_obj)

    bpy.context.view_layer.update()

    # Verify exact bounding box in world space (Blender Z-up)
    min_z = 999.0
    max_z = -999.0
    for o in col.objects:
        if o.type == "MESH":
            for c in o.bound_box:
                w = o.matrix_world @ Vector(c)
                min_z = min(min_z, w.z)
                max_z = max(max_z, w.z)
    print(f"Minifig base world Z bounds: [{min_z:.6f}, {max_z:.6f}] (height={max_z - min_z:.6f} m)")

    bpy.ops.export_scene.gltf(
        filepath=OUT_MINIFIG,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )

    return {
        "facingAxis": "+Z",
        "upAxis": "+Y",
        "feetSoleY": round(min_z, 6),
        "headStudTopY": round(max_z, 6),
        "height": round(max_z - min_z, 6),
        "heightWithAvgHair": round(base.Z_HEAD_TOP + 0.00245, 6),
        "scaleToGame235": round(2.35 / (max_z - min_z), 4),
        "limbSwingConvention": "negative rotation.x swings Leg_R/Leg_L and Arm_R/Arm_L FORWARD (+Z); positive rotation.x swings BACKWARD (-Z)",
        "nodes": {
            "root": "MinifigRoot",
            "hips": "Hips",
            "legR": "Leg_R",
            "legL": "Leg_L",
            "torso": "Torso",
            "neckPeg": "NeckPeg",
            "poloCollar": "PoloCollar",
            "armR": "Arm_R",
            "handR": "Hand_R",
            "armL": "Arm_L",
            "handL": "Hand_L",
            "head": "Head",
        },
        "pivotsYUp": {
            "Hips": bl_to_three(PIV_HIPS),
            "Leg_R": bl_to_three(PIV_LEG_R),
            "Leg_L": bl_to_three(PIV_LEG_L),
            "Torso": bl_to_three(PIV_TORSO),
            "NeckPeg": bl_to_three(PIV_NECK),
            "PoloCollar": bl_to_three(PIV_COLLAR),
            "Arm_R": bl_to_three(PIV_ARM_R),
            "Hand_R": bl_to_three(PIV_HAND_R),
            "Arm_L": bl_to_three(PIV_ARM_L),
            "Hand_L": bl_to_three(PIV_HAND_L),
            "Head": bl_to_three(PIV_HEAD),
        },
        "materials": {
            "Hips":       ["Mat_Legs_Front", "Mat_Legs_Back"],
            "Leg_R":      ["Mat_Legs_Front", "Mat_Legs_Back"],
            "Leg_L":      ["Mat_Legs_Front", "Mat_Legs_Back"],
            "Torso":      ["Mat_Torso_Base", "Mat_Torso_Front", "Mat_Torso_Back"],
            "NeckPeg":    ["Mat_Skin"],
            "PoloCollar": ["Mat_Polo_Collar"],
            "Arm_R":      ["Mat_Sleeve_Right"],
            "Hand_R":     ["Mat_Hand"],
            "Arm_L":      ["Mat_Sleeve_Left"],
            "Hand_L":     ["Mat_Hand"],
            "Head":       ["Mat_Skin", "Mat_Head_Face"],
        },
    }


# =============================================================================
# 2. ALL 21 SCULPTED 3D LEGO HAIRPIECES IN HEAD LOCAL SPACE (hairs.glb)
# =============================================================================
def export_hairs():
    with open(ROSTER_PATH, "r", encoding="utf-8") as f:
        roster = json.load(f)

    styles = []
    for p in roster:
        if p["hairStyle"] not in styles:
            styles.append(p["hairStyle"])

    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.data.collections.new("LEGO_Hairs")
    bpy.context.scene.collection.children.link(col)

    # Neutral white satin-ABS hair material so Three.js material.color.set(player.hairHex) tints accurately!
    mat_hair = make_clean_pbr("Mat_Hair", (1.0, 1.0, 1.0, 1.0), roughness=0.34, metalness=0.0)

    class HairMatProxy:
        def make_abs(self, name, hex_col, **kw):
            return mat_hair

    proxy = HairMatProxy()
    head_pivot = Vector((0.0, 0.0, base.Z_HEAD_BOT))

    for style in styles:
        hair_obj = squad.build_custom_hairpiece(col, proxy, style, "#FFFFFF", name=style)
        # Remove Subsurf modifier: 72x24 smooth-shaded mesh is already silky smooth (~3.5k quads)
        # and keeps all 21 hairpieces lightweight & 60fps in WebGL!
        for mod in list(hair_obj.modifiers):
            hair_obj.modifiers.remove(mod)
        # Shift vertices into Head local space (Head pivot = (0, 0, Z_HEAD_BOT)) and put object at (0,0,0)!
        me = hair_obj.data
        for v in me.vertices:
            v.co -= head_pivot
        me.update()
        hair_obj.location = (0.0, 0.0, 0.0)

    bpy.ops.export_scene.gltf(
        filepath=OUT_HAIRS,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )

    print(f"Exported {len(styles)} hairpieces -> {OUT_HAIRS} ({os.path.getsize(OUT_HAIRS)/(1024*1024):.2f} MB)")
    return {
        "space": "Head_local",
        "attachToNode": "Head",
        "materialName": "Mat_Hair",
        "styles": styles,
    }


# =============================================================================
# 3. GLOSSY 32-PANEL LEGO SOCCER BALL WITH EMBEDDED COLOR + NORMAL MAP (ball.glb)
# =============================================================================
def export_ball(radius=0.44):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.data.collections.new("LEGO_Ball")
    bpy.context.scene.collection.children.link(col)

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=32, radius=radius)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Exact truncated-icosahedron 32-panel Voronoi math (from build_lego_player.py)
    phi = (1.0 + math.sqrt(5.0)) / 2.0
    raw_ico = [
        (0,  1,  phi), (0, -1,  phi), (0,  1, -phi), (0, -1, -phi),
        ( 1,  phi, 0), (-1,  phi, 0), ( 1, -phi, 0), (-1, -phi, 0),
        ( phi, 0,  1), (-phi, 0,  1), ( phi, 0, -1), (-phi, 0, -1),
    ]
    ico_v = [Vector(p).normalized() for p in raw_ico]

    hex_c = []
    for i in range(12):
        for j in range(i + 1, 12):
            if ico_v[i].dot(ico_v[j]) > 0.4:
                for k in range(j + 1, 12):
                    if ico_v[i].dot(ico_v[k]) > 0.4 and ico_v[j].dot(ico_v[k]) > 0.4:
                        hex_c.append((ico_v[i] + ico_v[j] + ico_v[k]).normalized())

    RATIO = 0.95542
    W_tex, H_tex = 1024, 512
    u = (np.arange(W_tex, dtype=np.float32) + 0.5) / W_tex
    v = (np.arange(H_tex, dtype=np.float32) + 0.5) / H_tex
    lon = (u - 0.5) * (2.0 * np.pi)
    lat = (v - 0.5) * np.pi
    cl = np.cos(lat)[:, None]
    nx = cl * np.cos(lon)[None, :]
    ny = cl * np.sin(lon)[None, :]
    nz = np.sin(lat)[:, None] * np.ones((1, W_tex), dtype=np.float32)

    pts = np.stack([nx, ny, nz], axis=-1)
    ico_arr = np.array([[p.x, p.y, p.z] for p in ico_v], dtype=np.float32)
    hex_arr = np.array([[p.x, p.y, p.z] for p in hex_c], dtype=np.float32)

    d_ico = np.tensordot(pts, ico_arr, axes=([-1], [-1]))
    d_hex = np.tensordot(pts, hex_arr, axes=([-1], [-1])) * RATIO

    all_d = np.concatenate([d_ico, d_hex], axis=-1)
    part = np.partition(all_d, -2, axis=-1)
    seam_gap = part[..., -1] - part[..., -2]

    max_ico = np.max(d_ico, axis=-1)
    max_hex = np.max(d_hex, axis=-1)

    aa = np.clip((max_ico - max_hex) / 0.0025 + 0.5, 0.0, 1.0)
    seam_mask = np.clip(seam_gap / 0.0055, 0.0, 1.0)

    w_col = np.array(base.srgb_to_linear("#F6F7FA")[:3], dtype=np.float32)
    b_col = np.array(base.srgb_to_linear("#12151B")[:3], dtype=np.float32)
    s_col = np.array(base.srgb_to_linear("#353A44")[:3], dtype=np.float32)

    panel_col = w_col[None, None, :] * (1.0 - aa[..., None]) + b_col[None, None, :] * aa[..., None]
    final_rgb = s_col[None, None, :] * (1.0 - seam_mask[..., None]) + panel_col * seam_mask[..., None]

    # Color texture (sRGB)
    img_col = bpy.data.images.new("LEGO_SoccerBall_Tex", width=W_tex, height=H_tex, alpha=False, float_buffer=False)
    srgb_rgb = np.where(final_rgb <= 0.0031308, final_rgb * 12.92, 1.055 * np.power(np.clip(final_rgb, 0, 1), 1.0 / 2.4) - 0.055)
    rgba_flat = np.concatenate([np.clip(srgb_rgb, 0.0, 1.0), np.ones((H_tex, W_tex, 1), dtype=np.float32)], axis=-1).ravel()
    img_col.pixels.foreach_set(rgba_flat)
    img_col.pack()

    # True Tangent-Space Normal Map from recessed panel seam heightfield (exports natively as glTF normalTexture!)
    # Smoothly compute height gradients along U (cols) and V (rows)
    h_field = seam_mask.astype(np.float32)
    dh_du = (np.roll(h_field, -1, axis=1) - np.roll(h_field, 1, axis=1)) * 0.5
    dh_dv = (np.roll(h_field, -1, axis=0) - np.roll(h_field, 1, axis=0)) * 0.5
    dh_dv[0, :] = 0.0
    dh_dv[-1, :] = 0.0
    strength = 1.6
    tnx = -dh_du * strength
    tny = -dh_dv * strength
    tnz = np.ones_like(h_field)
    norm_len = np.sqrt(tnx * tnx + tny * tny + tnz * tnz)
    tnx = (tnx / norm_len) * 0.5 + 0.5
    tny = (tny / norm_len) * 0.5 + 0.5
    tnz = (tnz / norm_len) * 0.5 + 0.5

    img_nrm = bpy.data.images.new("LEGO_SoccerBall_Normal", width=W_tex, height=H_tex, alpha=False, float_buffer=False)
    img_nrm.colorspace_settings.name = "Non-Color"
    nrm_flat = np.concatenate(
        [np.stack([tnx, tny, tnz], axis=-1), np.ones((H_tex, W_tex, 1), dtype=np.float32)],
        axis=-1
    ).ravel()
    img_nrm.pixels.foreach_set(nrm_flat)
    img_nrm.pack()

    # Equirectangular UVs
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        us, vs = [], []
        for lp in f.loops:
            n = lp.vert.co.normalized()
            uu = 0.5 + math.atan2(n.y, n.x) / (2.0 * math.pi)
            vv = 0.5 + math.asin(max(-1.0, min(1.0, n.z))) / math.pi
            us.append(uu)
            vs.append(vv)
        if max(us) - min(us) > 0.5:
            us = [uu + 1.0 if uu < 0.5 else uu for uu in us]
        for lp, uu, vv in zip(f.loops, us, vs):
            lp[uv_layer].uv = (uu, vv)

    # Glossy PBR Soccer Ball material with glTF-native Normal Map!
    mat = bpy.data.materials.new("Mat_Soccer_Ball")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    t_col = nt.nodes.new("ShaderNodeTexImage")
    t_col.image = img_col
    t_nrm = nt.nodes.new("ShaderNodeTexImage")
    t_nrm.image = img_nrm
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.75
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.18
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    nt.links.new(t_col.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_nrm.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    ball_obj = base.link_mesh_obj("LEGO_Soccer_Ball", bm, col, [mat], smooth=True)
    ball_obj.location = (0.0, 0.0, 0.0)

    bpy.ops.export_scene.gltf(
        filepath=OUT_BALL,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=90,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )

    print(f"Exported ball.glb (radius={radius}, {os.path.getsize(OUT_BALL)/1024:.1f} KB)")
    return {
        "nodeName": "LEGO_Soccer_Ball",
        "materialName": "Mat_Soccer_Ball",
        "center": [0.0, 0.0, 0.0],
        "radius": radius,
    }


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    minifig_meta = export_minifig_base()
    hairs_meta = export_hairs()
    ball_meta = export_ball(radius=0.44)

    with open(OUT_RIG_META, "w", encoding="utf-8") as f:
        json.dump({"minifig": minifig_meta, "hairs": hairs_meta, "ball": ball_meta}, f, indent=2)
    print(f"Wrote rig metadata -> {OUT_RIG_META}")


if __name__ == "__main__":
    main()
