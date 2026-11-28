r"""
Export instancing-ready LEGO *fan minifig* parts -> public/assets/fans.glb

The fans are built from the very same minifig the players use (public/assets/minifig-base.glb
+ hairs.glb), re-posed for the stands and decimated so ~1.3k of them stay cheap:

  Fan_LegsSeated   hips + both legs bent 90 deg forward (seat contact at y = 0)
  Fan_Hips         hips only (intro walkers; userData.lift = standing - seated hip height)
  Fan_Leg_L/_R     single standing legs, node origin = hip pivot (walk-cycle swing axis)
  Fan_Torso        real minifig torso; UVs are *cell-local* coords of the runtime torso atlas
                   (front print in the top 213/512 of a cell, back print below, plain sides
                   sampled from the bottom strip) -> crowd.js picks the cell per instance
  Fan_Arms         both sleeves + C-hands, node origin = shoulder pivot; uv.x = 1 on hands
                   (crowd.js tints hands with the skin colour, sleeves with the outfit colour)
  Fan_Head         minifig head (lathe, same size), cylindrical face UVs (u = 0.5 at front)
                   into a cell of the runtime face atlas; caps/stud sample plain skin
  Fan_Hair_<style> a few of the players' sculpted hairpieces, decimated
  Fan_Cap / Fan_Beanie / Fan_Hood_Up / Fan_Hood_Down / Fan_Scarf_Neck / Fan_Raised_Scarf

Coordinates: Blender Z-up built, exported with export_yup -> Three.js Y-up, +Z forward.
One minifig unit (metres in minifig-base.glb) = FAN_SCALE fan units.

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

ASSETS = r"C:\GitHub\R22\lego-wisla-gra\public\assets"
OUT_GLB = os.path.join(ASSETS, "fans.glb")
MINIFIG_GLB = os.path.join(ASSETS, "minifig-base.glb")
HAIRS_GLB = os.path.join(ASSETS, "hairs.glb")

FAN_SCALE = 42.0
HIP_PIVOT_Z = 0.0099        # minifig units (Hips / Leg_* origin)
SHOULDER_Z = 0.0258         # Arm_* origin
HEAD_Z = 0.0293             # Head origin (hairs.glb is in Head-local space)
HAIR_STYLES = [             # (style, decimate ratio)
    ("short_crop", 0.023),
    ("messy_fluffy_top", 0.021),
    ("curly_top_fade", 0.021),
    ("side_part_swept", 0.021),
    ("short_textured_crop", 0.023),
    ("curly_afro_blond", 0.023),
]

# Torso atlas cell layout (fractions of a cell, canvas-style: v = 0 at the top)
CELL_FRONT_H = 213.0 / 512.0
CELL_BACK_Y0 = 213.0 / 512.0
CELL_BACK_H = 213.0 / 512.0
CELL_SIDE_UV = (0.5, 0.92)
# Head face band (minifig-base Mat_Head_Face: v 0.022..0.978 over z 0.02949..0.03771)
FACE_Z0, FACE_Z1 = 0.02949, 0.03771
SKIN_UV = (0.03, 0.55)      # plain skin texel (back-left of the face strip)


def mat_plain(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    return bpy.data.materials.new(name)


def link_mesh(name, me, col, location=(0.0, 0.0, 0.0), smooth=True, sharp_angle=40.0):
    obj = bpy.data.objects.new(name, me)
    col.objects.link(obj)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(sharp_angle))
        except Exception:
            pass
    if location != (0.0, 0.0, 0.0):
        loc = Vector(location)
        me.transform(Matrix.Translation(-loc))
        obj.location = loc
    return obj


def bm_to_mesh(name, bm, mat):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    return me


def fan_matrix(z_seat):
    """minifig world (Blender) -> fan units with the seat contact at z = 0."""
    return Matrix.Diagonal((FAN_SCALE, FAN_SCALE, FAN_SCALE, 1.0)) @ Matrix.Translation((0.0, 0.0, -z_seat))


def world_mesh_copy(obj, extra=Matrix.Identity(4)):
    me = obj.data.copy()
    me.transform(extra @ obj.matrix_world)
    return me


def join_meshes(name, meshes):
    bm = bmesh.new()
    for me in meshes:
        bm.from_mesh(me)
    out = bpy.data.meshes.new(name)
    bm.to_mesh(out)
    bm.free()
    return out


def decimate(obj, ratio):
    if ratio >= 0.999:
        return
    mod = obj.modifiers.new("dec", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.view_layer.objects:
        o.select_set(o == obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def planar_simplify(obj, angle=1.0):
    mod = obj.modifiers.new("dis", "DECIMATE")
    mod.decimate_type = "DISSOLVE"
    mod.angle_limit = math.radians(angle)
    mod.delimit = {"MATERIAL", "SEAM", "SHARP", "UV"}
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.view_layer.objects:
        o.select_set(o == obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    tri = obj.modifiers.new("tri", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=tri.name)


def set_uv_all(me, fn):
    """fn(vertex_co, poly, loop_uv) -> (u, v) in Blender UV space."""
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = fn(co, p, Vector(uv.data[li].uv))


def lathe(bm, profile, segs, uv_layer=None, uv_fn=None):
    """Revolve [(r, z)] around Z; column 0 at the back (+Y), u = j / segs, front (-Y) at u = 0.5."""
    rings = []
    for (r, z) in profile:
        ring = []
        for j in range(segs + 1):
            phi = 2.0 * math.pi * (j / segs - 0.5)
            ring.append(bm.verts.new((r * math.sin(phi), -r * math.cos(phi), z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(segs):
            quad = [(a[j], j), (a[j + 1], j + 1), (b[j + 1], j + 1), (b[j], j)]
            if profile[i][0] < 1e-9:
                quad = [(a[j], j), (b[j + 1], j + 1), (b[j], j)]
            elif profile[i + 1][0] < 1e-9:
                quad = [(a[j], j), (a[j + 1], j + 1), (b[j], j)]
            f = bm.faces.new([q[0] for q in quad])
            if uv_layer is not None:
                for lp, (vert, jj) in zip(f.loops, quad):
                    lp[uv_layer].uv = uv_fn(vert.co, jj / segs)
    return rings


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # ---------------------------------------------------------------- source minifig
    bpy.ops.import_scene.gltf(filepath=MINIFIG_GLB)
    bpy.context.view_layer.update()
    src = {o.name: o for o in bpy.context.scene.objects if o.type == "MESH"}

    seat_rot = (
        Matrix.Translation((0.0, 0.0, HIP_PIVOT_Z))
        @ Matrix.Rotation(math.radians(-90.0), 4, "X")
        @ Matrix.Translation((0.0, 0.0, -HIP_PIVOT_Z))
    )
    # Seat contact = lowest point of the bent legs
    z_seat = min(
        (seat_rot @ src[n].matrix_world @ v.co).z for n in ("Leg_L", "Leg_R") for v in src[n].data.vertices
    )
    z_seat = min(z_seat, min((src["Hips"].matrix_world @ v.co).z for v in src["Hips"].data.vertices))
    F = fan_matrix(z_seat)
    to_fan = lambda z: (z - z_seat) * FAN_SCALE
    print(f"seat z = {z_seat:.5f}  hipY seated {to_fan(HIP_PIVOT_Z):.4f}  shoulderY {to_fan(SHOULDER_Z):.4f}  headY {to_fan(HEAD_Z):.4f}")

    srcs = {n: world_mesh_copy(src[n]) for n in src}  # minifig-unit copies (world)

    col = bpy.data.collections.new("LEGO_Fans")
    bpy.context.scene.collection.children.link(col)
    mat_body = mat_plain("Mat_Fan_Body")
    mat_torso = mat_plain("Mat_Fan_Torso")
    mat_head = mat_plain("Mat_Fan_Head")
    mat_hair = mat_plain("Mat_Fan_Hair")
    mat_scarf = mat_plain("Mat_Fan_Scarf")

    # Hide the imported source objects from export
    for o in list(bpy.context.scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    def finish(me, mat):
        me.materials.clear()
        me.materials.append(mat)
        for p in me.polygons:
            p.material_index = 0
        return me

    # ---------------------------------------------------------------- 1. seated legs
    legs = []
    for n in ("Leg_L", "Leg_R"):
        me = srcs[n].copy()
        me.transform(F @ seat_rot)
        legs.append(me)
    hips = srcs["Hips"].copy()
    hips.transform(F)
    me = finish(join_meshes("Fan_LegsSeated_Mesh", [hips] + legs), mat_body)
    o = link_mesh("Fan_LegsSeated", me, col)
    decimate(o, 0.12)

    # ---------------------------------------------------------------- 2. intro (standing) legs
    hip_seated = to_fan(HIP_PIVOT_Z)
    hip_stand = HIP_PIVOT_Z * FAN_SCALE
    me = finish(hips.copy(), mat_body)
    o = link_mesh("Fan_Hips", me, col)
    decimate(o, 0.25)
    o["lift"] = hip_stand - hip_seated
    Fs = Matrix.Diagonal((FAN_SCALE, FAN_SCALE, FAN_SCALE, 1.0))  # standing: feet at z = 0
    for n in ("Leg_L", "Leg_R"):
        me = srcs[n].copy()
        me.transform(Fs)
        me = finish(me, mat_body)
        o = link_mesh("Fan_" + n, me, col, location=(0.0, 0.0, hip_stand))
        decimate(o, 0.25)

    # ---------------------------------------------------------------- 3. torso (atlas UVs)
    # Low-poly trapezoid with the real torso's measured extents: front / back quads carry the
    # print (cell-local atlas UVs), sides + shoulders sample the plain side strip. Bottom is hidden.
    tor = srcs["Torso"].copy()
    tor.transform(F)
    zs = [v.co.z for v in tor.vertices]
    z0, z1 = min(zs), max(zs)
    band = (z1 - z0) * 0.06
    lo = [v.co for v in tor.vertices if v.co.z < z0 + band]
    hi = [v.co for v in tor.vertices if v.co.z > z1 - band]
    wb, db = max(abs(c.x) for c in lo), max(abs(c.y) for c in lo)
    wt, dt = max(abs(c.x) for c in hi), max(abs(c.y) for c in hi)
    print(f"torso z {z0:.3f}..{z1:.3f} bottom {wb:.3f}x{db:.3f} top {wt:.3f}x{dt:.3f}")
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.verify()
    P = {
        "fbl": (-wb, -db, z0), "fbr": (wb, -db, z0), "ftl": (-wt, -dt, z1), "ftr": (wt, -dt, z1),
        "bbl": (-wb, db, z0), "bbr": (wb, db, z0), "btl": (-wt, dt, z1), "btr": (wt, dt, z1),
    }
    V = {k: bm.verts.new(c) for k, c in P.items()}

    def quad(keys, uvs):
        f = bm.faces.new([V[k] for k in keys])
        for lp, (cu, cv) in zip(f.loops, uvs):
            lp[uvl].uv = (cu, 1.0 - cv)

    m = 0.016
    side = [CELL_SIDE_UV] * 4
    # front (-Y), viewer's left = -X: u 0 at -X, canvas v 0 at the top
    quad(["fbl", "fbr", "ftr", "ftl"], [(m, CELL_FRONT_H * (1 - m)), (1 - m, CELL_FRONT_H * (1 - m)), (1 - m, CELL_FRONT_H * m), (m, CELL_FRONT_H * m)])
    # back (+Y), seen from behind: u 0 at +X
    quad(["bbr", "bbl", "btl", "btr"], [(m, CELL_BACK_Y0 + CELL_BACK_H * (1 - m)), (1 - m, CELL_BACK_Y0 + CELL_BACK_H * (1 - m)), (1 - m, CELL_BACK_Y0 + CELL_BACK_H * m), (m, CELL_BACK_Y0 + CELL_BACK_H * m)])
    quad(["fbr", "bbr", "btr", "ftr"], side)
    quad(["bbl", "fbl", "ftl", "btl"], side)
    quad(["ftl", "ftr", "btr", "btl"], side)
    o = link_mesh("Fan_Torso", bm_to_mesh("Fan_Torso", bm, mat_torso), col, smooth=False)

    # ---------------------------------------------------------------- 4. arms + hands
    shoulder = to_fan(SHOULDER_Z)
    parts = []
    for n, hand in (("Arm_L", False), ("Arm_R", False), ("Hand_L", True), ("Hand_R", True)):
        me = srcs[n].copy()
        me.transform(F)
        tmp = bpy.data.objects.new("tmp_" + n, me)
        col.objects.link(tmp)
        decimate(tmp, 0.055 if not hand else 0.12)
        me = tmp.data
        set_uv_all(me, lambda co, p, old, h=hand: (1.0 if h else 0.0, 0.0))
        parts.append(me)
        bpy.data.objects.remove(tmp, do_unlink=True)
    me = finish(join_meshes("Fan_Arms_Mesh", parts), mat_body)
    link_mesh("Fan_Arms", me, col, location=(0.0, 0.0, shoulder))

    # ---------------------------------------------------------------- 5. head (lathe, face UVs)
    R = 0.00515
    profile = [
        # open bottom (sits on the torso), flat top without the stud: every fan wears hair,
        # a cap, a beanie or a hood on top
        (0.0040, 0.02855), (0.00495, 0.0290), (R, 0.0296),
        (R, 0.0373), (0.00495, 0.0379), (0.0038, 0.0384), (0.0, 0.0385),
    ]
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.verify()

    def head_uv(co, u):
        r = math.hypot(co.x, co.y)
        if r < 0.0049 or co.z > 0.0378 or co.z < 0.0291:
            return SKIN_UV[0], 1.0 - SKIN_UV[1]
        vb = 0.022 + (co.z - FACE_Z0) / (FACE_Z1 - FACE_Z0) * 0.956
        vb = max(0.01, min(0.99, vb))
        return u, vb  # Blender v (up) -> glTF v = 1 - vb (canvas top = top of head)

    lathe(bm, profile, 12, uvl, head_uv)
    for v in bm.verts:
        v.co = F @ v.co
    me = bm_to_mesh("Fan_Head", bm, mat_head)
    link_mesh("Fan_Head", me, col, sharp_angle=50.0)

    # ---------------------------------------------------------------- 6. hairs (players' styles)
    bpy.ops.import_scene.gltf(filepath=HAIRS_GLB)
    head_local = F @ Matrix.Translation((0.0, 0.0, HEAD_Z))
    hair_objs = {o.name: o for o in bpy.context.scene.objects if o.type == "MESH" and o.users_collection[0] != col}
    for style, ratio in HAIR_STYLES:
        srco = hair_objs.get(style)
        if not srco:
            print("missing hair", style)
            continue
        me = srco.data.copy()
        me.transform(head_local @ srco.matrix_world)
        me = finish(me, mat_hair)
        o = link_mesh("Fan_Hair_" + style, me, col)
        decimate(o, ratio)
    for o in hair_objs.values():
        bpy.data.objects.remove(o, do_unlink=True)

    # Head metrics in fan units
    hr = R * FAN_SCALE                      # ~0.216
    head_top = to_fan(0.0383)               # top of the head body (below the stud)
    head_mid = to_fan(0.0334)
    neck = to_fan(0.0285)

    # ---------------------------------------------------------------- 7. cap
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm, u_segments=12, v_segments=6, radius=hr * 1.1,
        matrix=Matrix.Translation((0.0, 0.01, head_top - 0.06)) @ Matrix.Diagonal((1.0, 1.04, 0.72, 1.0)),
    )
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < head_top - 0.09], context="VERTS")
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=hr * 1.11, radius2=hr * 1.1, depth=0.09,
                          matrix=Matrix.Translation((0.0, 0.01, head_top - 0.11)))
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, -hr * 1.18, head_top - 0.13))
                          @ Matrix.Rotation(math.radians(-10.0), 4, "X") @ Matrix.Diagonal((0.34, 0.22, 0.04, 1.0)))
    link_mesh("Fan_Cap", bm_to_mesh("Fan_Cap", bm, mat_hair), col)

    # ---------------------------------------------------------------- 8. beanie
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=hr * 1.13, radius2=hr * 1.12, depth=0.13,
                          matrix=Matrix.Translation((0.0, 0.0, head_top - 0.1)))
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=hr * 1.1,
                               matrix=Matrix.Translation((0.0, 0.0, head_top - 0.05)) @ Matrix.Diagonal((1.0, 1.0, 0.95, 1.0)))
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < head_top - 0.09 and math.hypot(v.co.x, v.co.y) < hr * 1.105], context="VERTS")
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.075, matrix=Matrix.Translation((0.0, 0.0, head_top + hr * 1.05)))
    link_mesh("Fan_Beanie", bm_to_mesh("Fan_Beanie", bm, mat_hair), col)

    # ---------------------------------------------------------------- 9. hood up (open at the face)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=1.0,
                              matrix=Matrix.Translation((0.0, 0.03, head_mid + 0.03)) @ Matrix.Diagonal((hr * 1.24, hr * 1.3, hr * 1.38, 1.0)))
    cut = []
    for v in bm.verts:
        dz = v.co.z - (head_mid + 0.03)
        # face opening: front (-Y) between the cheek panels, below the crown; open around the neck
        if (v.co.y < -0.02 and abs(v.co.x) < hr * 0.82 and dz < hr * 0.9) or dz < -hr * 1.1:
            cut.append(v)
    bmesh.ops.delete(bm, geom=cut, context="VERTS")
    # drape onto the shoulders (back roll)
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=5, radius=1.0,
                              matrix=Matrix.Translation((0.0, 0.11, neck + 0.02)) @ Matrix.Diagonal((hr * 1.45, hr * 0.85, 0.11, 1.0)))
    link_mesh("Fan_Hood_Up", bm_to_mesh("Fan_Hood_Up", bm, mat_body), col)

    # ---------------------------------------------------------------- 10. hood down (rolled behind the neck)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=5, radius=1.0,
                              matrix=Matrix.Translation((0.0, 0.16, neck - 0.04)) @ Matrix.Rotation(math.radians(-25), 4, "X")
                              @ Matrix.Diagonal((hr * 1.35, 0.1, 0.2, 1.0)))
    bmesh.ops.create_cone(bm, cap_ends=False, segments=10, radius1=hr * 0.98, radius2=hr * 0.92, depth=0.08,
                          matrix=Matrix.Translation((0.0, 0.02, neck + 0.0)))
    link_mesh("Fan_Hood_Down", bm_to_mesh("Fan_Hood_Down", bm, mat_body), col)

    # ---------------------------------------------------------------- 11. neck scarf (collar + chest tails)
    chest_y = -0.165
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=hr * 1.22, radius2=hr * 1.08, depth=0.09,
                          matrix=Matrix.Translation((0.0, 0.0, neck + 0.02)))
    for sx, dz, h in ((-0.08, 0.0, 0.36), (0.08, -0.03, 0.4)):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((sx, chest_y - 0.012 + sx * 0.05, neck - h * 0.5 + dz))
                              @ Matrix.Diagonal((0.12, 0.05, h, 1.0)))
    uvl = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            lp[uvl].uv = ((co.x + 0.3) / 0.6, max(0.05, min(0.95, (co.z - (neck - 0.45)) / 0.55)))
    link_mesh("Fan_Scarf_Neck", bm_to_mesh("Fan_Scarf_Neck", bm, mat_scarf), col, smooth=False)

    # ---------------------------------------------------------------- 12. raised scarf (origin = shoulder pivot)
    bm = bmesh.new()
    cols_s, rows_s = 10, 3
    w_scarf, h_scarf = 1.22, 0.24
    up, fwd = 0.47, 0.2
    grid = []
    for r in range(rows_s + 1):
        row = []
        tz = -h_scarf * 0.5 + (r / rows_s) * h_scarf
        for c in range(cols_s + 1):
            tx = -w_scarf * 0.5 + (c / cols_s) * w_scarf
            y = -fwd - math.sin((c / cols_s) * math.pi) * 0.04
            z = shoulder + up + tz + math.cos(((c / cols_s) - 0.5) * math.pi) * 0.035
            row.append((bm.verts.new((tx, y, z)), c / cols_s, r / rows_s))
        grid.append(row)
    uvl = bm.loops.layers.uv.verify()
    for r in range(rows_s):
        for c in range(cols_s):
            q = [grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]]
            f = bm.faces.new([e[0] for e in q])
            for lp, e in zip(f.loops, q):
                lp[uvl].uv = (e[1], e[2])
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.025)
    link_mesh("Fan_Raised_Scarf", bm_to_mesh("Fan_Raised_Scarf", bm, mat_scarf), col, location=(0.0, 0.0, shoulder))

    # ---------------------------------------------------------------- export
    tris = 0
    for o in col.objects:
        me = o.data
        me.calc_loop_triangles()
        print(f"  {o.name:28s} tris {len(me.loop_triangles):5d}  origin z {o.location.z:.3f}")
        tris += len(me.loop_triangles)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    print(f"Exported {OUT_GLB} ({os.path.getsize(OUT_GLB) / 1024.0:.1f} KB), {len(col.objects)} meshes")


if __name__ == "__main__":
    main()
