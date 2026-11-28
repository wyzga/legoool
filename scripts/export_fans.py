r"""
Export sculpted low-poly instancing-ready LEGO Fan parts -> public/assets/fans.glb

Coordinate system:
- Built in Blender Z-up (+Z up, -Y forward, +X right) and exported with export_yup=True
  so Three.js receives Y-up (+Y up, +Z forward, +X right).
- Baked directly in game world units:
  - Total seated height from seat contact (Y=0) to top of hair/beanie ~= 1.48 units
  - Shoulder width ~= 0.86 units, seated leg depth ~= 0.56 units along +Z
  - Fan_Arms origin is at shoulder axle pivot (Blender (0, 0, 0.74) -> Three.js (0, 0.74, 0))
    so Three.js rotates arms overhead around local X cleanly per instance!
  - Fan_Raised_Scarf origin is also at shoulder pivot (Blender (0, 0, 0.74) -> Three.js (0, 0.74, 0))
    with scarf geometry centered at Blender (0, -0.16, +0.62) -> Three.js (0, +0.62, +0.16)
    relative to shoulder pivot, sitting between raised LEGO C-hands!

Run with Blender 5.2:
  "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background ^
    --python C:\GitHub\R22\lego-wisla-gra\scripts\export_fans.py
"""

import os
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

OUT_DIR = r"C:\GitHub\R22\lego-wisla-gra\public\assets"
OUT_GLB = os.path.join(OUT_DIR, "fans.glb")


def make_pbr(name, rgba=(1.0, 1.0, 1.0, 1.0), roughness=0.28, metalness=0.0):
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


def make_textured_pbr(name, image, roughness=0.35, wrap_repeat=True):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.extension = "REPEAT" if wrap_repeat else "EXTEND"
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def link_bmesh(name, bm, col, mat, location=(0.0, 0.0, 0.0), smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = location
    col.objects.link(obj)
    return obj


def add_box(bm, cx, cy, cz, sx, sy, sz):
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)


def add_cyl(bm, cx, cy, cz, r_top, r_bot, h, segs=12):
    # create_cone aligned with Z
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=h,
        matrix=Matrix.Translation((cx, cy, cz)),
    )


def create_face_texture():
    """
    256x128 LEGO Fan face texture: bright cream base (#FFF3E6) so per-instance skin
    tint multiplies cleanly while keeping pitch-black eyes, eyebrows & cheering mouth crisp!
    Front is u = 0.50 (corresponding to angle atan2(-y, x) / atan2 on cylinder front).
    """
    W, H = 256, 128
    # Note: image array shape (H, W, 4), row 0 is bottom in Blender
    arr = np.zeros((H, W, 4), dtype=np.float32)
    arr[:, :, 0] = 1.00
    arr[:, :, 1] = 0.953  # 0xF3 / 255
    arr[:, :, 2] = 0.902  # 0xE6 / 255
    arr[:, :, 3] = 1.0

    yy, xx = np.mgrid[0:H, 0:W]
    # Front centered at u=0.5 (x = 128), v=0.5 (y = 64)
    dx = xx - 128.0
    dy = yy - 64.0

    # Black LEGO eyes at dx = +/- 14, dy = +8
    eye_r = 5.4
    d_eye_l = np.hypot(dx + 14.0, dy - 7.0)
    d_eye_r = np.hypot(dx - 14.0, dy - 7.0)
    eyes_mask = (d_eye_l <= eye_r) | (d_eye_r <= eye_r)
    arr[eyes_mask, :3] = 0.02

    # Tiny glossy white catchlights inside upper-right of each eye
    catch_l = np.hypot(dx + 12.2, dy - 9.0) <= 1.85
    catch_r = np.hypot(dx - 12.2, dy - 9.0) <= 1.85
    arr[catch_l | catch_r, :3] = 0.98

    # Bold cheering eyebrows
    brow_l = (np.abs(dx + 14.0) <= 7.5) & (np.abs(dy - (16.5 + (dx + 14.0) * 0.14)) <= 1.9)
    brow_r = (np.abs(dx - 14.0) <= 7.5) & (np.abs(dy - (16.5 - (dx - 14.0) * 0.14)) <= 1.9)
    arr[brow_l | brow_r, :3] = 0.03

    # Big joyful open cheering smile (dark mouth D-shape + white upper teeth strip + pink tongue)
    # Center of mouth arc: (128, 56) -> dy_m = dy + 6
    dm_y = dy + 6.0
    in_mouth_x = np.abs(dx) <= 15.0
    upper_lip = dm_y <= 3.2 - 0.012 * dx * dx
    lower_lip = dm_y >= -11.0 + 0.055 * dx * dx
    mouth_mask = in_mouth_x & upper_lip & lower_lip
    arr[mouth_mask, :3] = 0.03

    # Subtle white teeth bar at top of smile & dark crimson tongue at bottom
    teeth_mask = mouth_mask & (dm_y >= 0.4) & (np.abs(dx) <= 11.5)
    arr[teeth_mask, :3] = 0.96
    tongue_mask = mouth_mask & (dm_y <= -4.5) & (np.abs(dx) <= 7.5)
    arr[tongue_mask, 0] = 0.72
    arr[tongue_mask, 1] = 0.16
    arr[tongue_mask, 2] = 0.22

    img = bpy.data.images.new("Fan_Face_Tex", width=W, height=H, alpha=False, float_buffer=False)
    img.pixels.foreach_set(arr.ravel())
    img.pack()
    return img


def create_wisla_scarf_texture():
    """256x128 Red-White-Blue Wisla Krakow scarf with gold/white fringe & Biala Gwiazda emblem."""
    W, H = 256, 128
    arr = np.ones((H, W, 4), dtype=np.float32)

    # Stripes across X (u): Wisla Red, White, Royal Blue bands
    # Linear RGB approximations so sRGB export looks punchy
    RED = np.array([0.66, 0.015, 0.035], dtype=np.float32)
    WHITE = np.array([0.94, 0.95, 0.97], dtype=np.float32)
    BLUE = np.array([0.012, 0.12, 0.58], dtype=np.float32)
    GOLD = np.array([0.85, 0.65, 0.12], dtype=np.float32)

    yy, xx = np.mgrid[0:H, 0:W]
    u = xx / float(W)
    v = yy / float(H)

    # Horizontal scarf bands (v axis): Red -> White -> Blue -> Red -> White -> Blue
    rgb = np.zeros((H, W, 3), dtype=np.float32)
    rgb[:, :] = RED

    mask_w1 = (v >= 0.18) & (v < 0.34)
    mask_b1 = (v >= 0.34) & (v < 0.66)
    mask_w2 = (v >= 0.66) & (v < 0.82)
    rgb[mask_w1 | mask_w2] = WHITE
    rgb[mask_b1] = BLUE

    # Gold thin trim lines
    trim = ((v >= 0.15) & (v < 0.18)) | ((v >= 0.82) & (v < 0.85))
    rgb[trim] = GOLD

    # Bold center crimson crest band & crisp white 5-point Biala Gwiazda star in center!
    center_x = (u >= 0.26) & (u <= 0.74)
    center_band = center_x & (v >= 0.22) & (v <= 0.78)
    rgb[center_band] = RED
    border_band = center_x & ((np.abs(v - 0.22) < 0.03) | (np.abs(v - 0.78) < 0.03))
    rgb[border_band] = WHITE

    # 5-point star centered at (W*0.5, H*0.5)
    sx = xx - W * 0.5
    sy = yy - H * 0.5
    rad = np.hypot(sx, sy)
    ang = np.arctan2(sy, sx) - math.pi / 2.0
    # 5-pointed star polar radius formula
    k = np.cos(2.5 * ang) ** 2
    star_r = 9.0 + 17.0 * (k ** 1.35)
    # Wait: cos(2.5*ang)^2 has 5 lobes; use abs(cos(2.5*ang)) -> sharp 5 spikes
    star_r = 8.5 + 16.5 * (np.abs(np.cos(2.5 * ang)) ** 1.8)
    star_mask = rad <= star_r
    rgb[star_mask] = WHITE

    # Fringe ends on left/right edges (u < 0.06 or u > 0.94)
    fringe_bars = ((yy // 6) % 2 == 0) & ((u < 0.05) | (u > 0.95))
    rgb[fringe_bars] = WHITE

    arr[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    img = bpy.data.images.new("Fan_Wisla_Scarf_Tex", width=W, height=H, alpha=False, float_buffer=False)
    img.pixels.foreach_set(arr.ravel())
    img.pack()
    return img


def build_fans_glb():
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.data.collections.new("LEGO_Fans")
    bpy.context.scene.collection.children.link(col)

    face_img = create_face_texture()
    scarf_img = create_wisla_scarf_texture()

    mat_legs = make_pbr("Mat_Fan_Legs", (1.0, 1.0, 1.0, 1.0), roughness=0.30)
    mat_torso = make_pbr("Mat_Fan_Torso", (1.0, 1.0, 1.0, 1.0), roughness=0.28)
    mat_arms = make_pbr("Mat_Fan_Arms", (1.0, 1.0, 1.0, 1.0), roughness=0.28)
    mat_head = make_textured_pbr("Mat_Fan_Head", face_img, roughness=0.24, wrap_repeat=True)
    mat_hair = make_pbr("Mat_Fan_Hair", (1.0, 1.0, 1.0, 1.0), roughness=0.36)
    mat_cap = make_pbr("Mat_Fan_Cap", (1.0, 1.0, 1.0, 1.0), roughness=0.34)
    mat_beanie = make_pbr("Mat_Fan_Beanie", (1.0, 1.0, 1.0, 1.0), roughness=0.58)
    mat_scarf_neck = make_textured_pbr("Mat_Fan_Scarf_Neck", scarf_img, roughness=0.55, wrap_repeat=True)
    mat_scarf_raised = make_textured_pbr("Mat_Fan_Raised_Scarf", scarf_img, roughness=0.55, wrap_repeat=False)

    # 1. Fan_LegsSeated (bottom Y=0 / Blender Z=0, hips z=0..0.28, legs forward -Y to -0.56)
    bm = bmesh.new()
    # Seat hips block
    add_box(bm, 0.0, 0.02, 0.14, 0.62, 0.34, 0.28)
    # Left & Right bent seated legs extending forward (-Y in Blender -> +Z in Three.js)
    for sx in (-0.17, 0.17):
        add_box(bm, sx, -0.32, 0.125, 0.26, 0.38, 0.25)
        # Toe bump at front
        add_box(bm, sx, -0.51, 0.10, 0.25, 0.08, 0.20)
    link_bmesh("Fan_LegsSeated", bm, col, mat_legs, smooth=False)

    # 2. Fan_Torso (classic tapered LEGO trapezoid torso, Z=0.28..0.85)
    bm = bmesh.new()
    w_bot, d_bot = 0.32, 0.17
    w_top, d_top = 0.26, 0.15
    z0, z1 = 0.28, 0.85
    verts = [
        bm.verts.new((-w_bot, -d_bot, z0)),
        bm.verts.new((+w_bot, -d_bot, z0)),
        bm.verts.new((+w_bot, +d_bot, z0)),
        bm.verts.new((-w_bot, +d_bot, z0)),
        bm.verts.new((-w_top, -d_top, z1)),
        bm.verts.new((+w_top, -d_top, z1)),
        bm.verts.new((+w_top, +d_top, z1)),
        bm.verts.new((-w_top, +d_top, z1)),
    ]
    bm.faces.new((verts[0], verts[3], verts[2], verts[1]))
    bm.faces.new((verts[4], verts[5], verts[6], verts[7]))
    bm.faces.new((verts[0], verts[1], verts[5], verts[4]))
    bm.faces.new((verts[1], verts[2], verts[6], verts[5]))
    bm.faces.new((verts[2], verts[3], verts[7], verts[6]))
    bm.faces.new((verts[3], verts[0], verts[4], verts[7]))
    link_bmesh("Fan_Torso", bm, col, mat_torso, smooth=False)

    # 3. Fan_Arms (pivot origin at shoulder Z=0.74! Hanging down to -0.42, slightly forward -Y)
    bm = bmesh.new()
    for sx in (-0.335, 0.335):
        # Upper arm sleeve
        res = bmesh.ops.create_cube(
            bm,
            size=1.0,
            matrix=Matrix.Translation((sx, -0.05, -0.20))
            @ Matrix.Rotation(math.radians(14.0), 4, "X")
            @ Matrix.Diagonal((0.15, 0.15, 0.42, 1.0)),
        )
        # Rounded shoulder cap
        add_cyl(bm, sx * 0.94, 0.0, -0.01, 0.075, 0.075, 0.13, segs=8)
        # C-hand block at bottom of arm
        add_cyl(bm, sx, -0.10, -0.44, 0.065, 0.065, 0.10, segs=8)
    link_bmesh("Fan_Arms", bm, col, mat_arms, location=(0.0, 0.0, 0.74), smooth=True)

    # 4. Fan_Head (cylinder Z=0.88..1.28, radius=0.225, neck peg + top stud + cylindrical UV front at -Y)
    bm = bmesh.new()
    # Neck peg
    add_cyl(bm, 0.0, 0.0, 0.86, 0.13, 0.13, 0.07, segs=12)
    # Main cylindrical LEGO head
    add_cyl(bm, 0.0, 0.0, 1.08, 0.225, 0.225, 0.38, segs=16)
    # Top head stud
    add_cyl(bm, 0.0, 0.0, 1.30, 0.105, 0.105, 0.07, segs=12)

    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        # Side faces get cylindrical UV where -Y (front) -> u = 0.5, z in [0.89..1.27] -> v in [0..1]
        is_side = abs(f.normal.z) < 0.6 and abs(f.calc_center_median().z - 1.08) < 0.20
        if is_side:
            us = []
            vs = []
            for lp in f.loops:
                vco = lp.vert.co
                # atan2(x, -y) == 0 at front (-Y) -> u = 0.5 + atan2(x, -y)/(2*pi)
                u = 0.5 + math.atan2(vco.x, -vco.y) / (2.0 * math.pi)
                v = max(0.02, min(0.98, (vco.z - 0.89) / 0.38))
                us.append(u)
                vs.append(v)
            if max(us) - min(us) > 0.5:
                us = [uu + 1.0 if uu < 0.5 else uu for uu in us]
            for lp, uu, vv in zip(f.loops, us, vs):
                lp[uv_layer].uv = (uu, vv)
        else:
            # Map caps/neck/stud onto clean cream corner pixel (0.08, 0.90)
            for lp in f.loops:
                lp[uv_layer].uv = (0.08, 0.90)
    link_bmesh("Fan_Head", bm, col, mat_head, smooth=True)

    # 5. Fan_Hair_Short (sculpted LEGO hair cap + front quiff ridge, Z=1.18..1.44)
    bm = bmesh.new()
    add_cyl(bm, 0.0, 0.01, 1.31, 0.235, 0.255, 0.18, segs=14)
    # Top dome bulge
    bmesh.ops.create_icosphere(
        bm,
        subdivisions=2,
        radius=0.25,
        matrix=Matrix.Translation((0.0, 0.01, 1.33)) @ Matrix.Diagonal((1.02, 1.04, 0.58, 1.0)),
    )
    # Front hair swept fringe (-Y)
    add_box(bm, 0.0, -0.17, 1.36, 0.34, 0.14, 0.11)
    link_bmesh("Fan_Hair_Short", bm, col, mat_hair, smooth=True)

    # 6. Fan_Cap (LEGO baseball cap dome + forward visor along -Y)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm,
        u_segments=14,
        v_segments=8,
        radius=0.245,
        matrix=Matrix.Translation((0.0, 0.01, 1.26)) @ Matrix.Diagonal((1.0, 1.04, 0.78, 1.0)),
    )
    # Trim bottom cap ring below Z=1.22 slightly flat -> actually cylinder rim looks super LEGO
    add_cyl(bm, 0.0, 0.01, 1.25, 0.246, 0.246, 0.07, segs=14)
    # Forward cap visor (-Y)
    bmesh.ops.create_cube(
        bm,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.26, 1.24))
        @ Matrix.Rotation(math.radians(-8.0), 4, "X")
        @ Matrix.Diagonal((0.36, 0.22, 0.045, 1.0)),
    )
    link_bmesh("Fan_Cap", bm, col, mat_cap, smooth=True)

    # 7. Fan_Beanie (cozy night-match folded beanie cuff + crown + pom-pom)
    bm = bmesh.new()
    # Folded ribbed cuff
    add_cyl(bm, 0.0, 0.0, 1.25, 0.258, 0.262, 0.11, segs=14)
    # Knitted dome
    bmesh.ops.create_icosphere(
        bm,
        subdivisions=2,
        radius=0.245,
        matrix=Matrix.Translation((0.0, 0.0, 1.30)) @ Matrix.Diagonal((1.0, 1.0, 0.84, 1.0)),
    )
    # Top pom-pom
    bmesh.ops.create_icosphere(
        bm,
        subdivisions=1,
        radius=0.085,
        matrix=Matrix.Translation((0.0, 0.01, 1.50)),
    )
    link_bmesh("Fan_Beanie", bm, col, mat_beanie, smooth=True)

    # 8. Fan_Scarf_Neck (3D collar around neck Z=0.84 + two hanging front tails on chest)
    bm = bmesh.new()
    # Neck ring
    add_cyl(bm, 0.0, 0.0, 0.855, 0.245, 0.265, 0.085, segs=14)
    # Two hanging front scarf tails (-Y front)
    add_box(bm, -0.09, -0.185, 0.65, 0.13, 0.055, 0.34)
    add_box(bm, +0.09, -0.195, 0.62, 0.13, 0.055, 0.38)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            u = (co.x + 0.3) / 0.6
            v = max(0.05, min(0.95, (co.z - 0.42) / 0.50))
            lp[uv_layer].uv = (u, v)
    link_bmesh("Fan_Scarf_Neck", bm, col, mat_scarf_neck, smooth=False)

    # 9. Fan_Raised_Scarf (origin at shoulder pivot Z=0.74! Geometry overhead at Z=+0.62 -> world Z=1.36)
    bm = bmesh.new()
    cols_s = 10
    rows_s = 3
    w_scarf = 1.16
    h_scarf = 0.24
    thick = 0.025
    # Create double-sided thin curved ribbon
    grid = []
    for r in range(rows_s + 1):
        row_v = []
        tz = -h_scarf * 0.5 + (r / rows_s) * h_scarf
        for c in range(cols_s + 1):
            tx = -w_scarf * 0.5 + (c / cols_s) * w_scarf
            wave_y = -0.28 - math.sin((c / cols_s) * math.pi) * 0.04
            sag_z = 0.62 + tz + math.cos(((c / cols_s) - 0.5) * math.pi) * 0.035
            v = bm.verts.new((tx, wave_y, sag_z))
            row_v.append((v, c / cols_s, r / rows_s))
        grid.append(row_v)

    uv_layer = bm.loops.layers.uv.verify()
    for r in range(rows_s):
        for c in range(cols_s):
            v00, u00, w00 = grid[r][c]
            v10, u10, w10 = grid[r][c + 1]
            v11, u11, w11 = grid[r + 1][c + 1]
            v01, u01, w01 = grid[r + 1][c]
            f = bm.faces.new((v00, v10, v11, v01))
            for lp, uu, vv in zip(f.loops, [u00, u10, u11, u01], [w00, w10, w11, w01]):
                lp[uv_layer].uv = (uu, vv)
    # Give slight thickness via solidify
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=thick)
    link_bmesh("Fan_Raised_Scarf", bm, col, mat_scarf_raised, location=(0.0, 0.0, 0.74), smooth=True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )

    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"Exported {OUT_GLB} ({size_kb:.1f} KB) with {len(col.objects)} meshes.")


if __name__ == "__main__":
    build_fans_glb()
