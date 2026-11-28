r"""
Export LEGO Wisła Kraków Night Stadium from stadion-wisla-lego.blend
into Three.js-ready GLB (stadium-night.glb) + stadium-meta.json.

Run with Blender 5.2:
  blender --background C:\GitHub\R22\blender\stadion-wisla-lego.blend \
    --python C:\GitHub\R22\lego-wisla-gra\scripts\export_stadium.py
"""

import os
import json
import bpy
import numpy as np
from mathutils import Vector

OUT_DIR = r"C:\GitHub\R22\lego-wisla-gra\public\assets"
OUT_GLB = os.path.join(OUT_DIR, "stadium-night.glb")
OUT_META = os.path.join(OUT_DIR, "stadium-meta.json")

# Collections to include in the Night Stadium GLB
STADIUM_COLS = [
    "01_Baseplate_Plaza",
    "02_Pitch_Field",
    "03_Stands_Bowl",
    "04_Facades",
    "05_Rotunda_Canopy",
    "06_Roof_Deck",
    "07_Roof_Steel_Trusses",
    "08_Floodlights",
    "09_Scoreboards_Details",
    "10_Collector_Plaque",
]

# Physical LED diode meshes from 99_Studio_Night_LED_Table to preserve
NIGHT_LED_MESH_NAMES = {
    "Night_LED_Flood_Mesh",
    "Night_LED_Warm_Mesh",
    "Night_LED_Amber_Mesh",
    "Night_LED_Cyan_Mesh",
}

# Tiny static baked LEGO goals on pitch (removed so scene3d renders full-scale 6v6 goals cleanly)
STATIC_PITCH_GOALS_TO_EXCLUDE = {
    "02_Pitch_Field_White",
    "02_Pitch_Field_TransClear",
}


def blender_to_three(v):
    """Standard glTF Y-up conversion from Blender Z-up: (x, y, z) -> (x, z, -y)."""
    return [round(float(v[0]), 6), round(float(v[2]), 6), round(float(-v[1]), 6)]


def compute_pitch_white_line_bounds():
    """Measure exact white-line pitch bounds in Blender Z-up & Three.js Y-up."""
    pobj = bpy.data.objects["02_Pitch_Field_Print_Pitch"]
    me = pobj.data
    uv_l = me.uv_layers.active.data
    wx_s, wy_s, wz_s = [], [], []
    for poly in me.polygons:
        if poly.normal.z > 0.9:
            for li in poly.loop_indices:
                v = pobj.matrix_world @ me.vertices[me.loops[li].vertex_index].co
                wx_s.append(v.x)
                wy_s.append(v.y)
                wz_s.append(v.z)

    tile_min_x, tile_max_x = min(wx_s), max(wx_s)
    tile_min_y, tile_max_y = min(wy_s), max(wy_s)
    pitch_z = max(wz_s)

    img = bpy.data.images["lego_pitch.png"]
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    white = (px[:, :, 0] > 0.85) & (px[:, :, 1] > 0.85) & (px[:, :, 2] > 0.85)
    ys, xs = np.where(white)

    u_min, u_max = float(xs.min()) / w, float(xs.max()) / w
    v_min, v_max = float(ys.min()) / h, float(ys.max()) / h

    bl_min_x = tile_min_x + (tile_max_x - tile_min_x) * u_min
    bl_max_x = tile_min_x + (tile_max_x - tile_min_x) * u_max
    bl_min_y = tile_min_y + (tile_max_y - tile_min_y) * v_min
    bl_max_y = tile_min_y + (tile_max_y - tile_min_y) * v_max

    # Convert to Three.js Y-up: X = bl_x, Y = bl_z, Z = -bl_y
    return {
        "pitchMinX": round(bl_min_x, 6),
        "pitchMaxX": round(bl_max_x, 6),
        "pitchMinZ": round(-bl_max_y, 6),
        "pitchMaxZ": round(-bl_min_y, 6),
        "pitchY": round(pitch_z, 6),
        "tileMinX": round(tile_min_x, 6),
        "tileMaxX": round(tile_max_x, 6),
        "tileMinZ": round(-tile_max_y, 6),
        "tileMaxZ": round(-tile_min_y, 6),
    }


def extract_night_lights_meta(night_scene):
    """Extract floodlight mast positions & key architectural LED anchor positions in Y-up."""
    floodlights = []
    under_roof = []
    okraglak_amber = []
    arcade_warm = []
    canopy_cyan = []

    ncol = bpy.data.collections.get("99_Studio_Night_LED_Table")
    if ncol:
        for o in sorted(ncol.objects, key=lambda x: x.name):
            if o.type != "LIGHT":
                continue
            p3 = blender_to_three(o.location)
            if o.name.startswith("Flood_"):
                floodlights.append(p3)
            elif o.name.startswith("RoofLED_"):
                under_roof.append(p3)
            elif o.name.startswith("Okraglak_"):
                okraglak_amber.append(p3)
            elif o.name.startswith("Arcade_"):
                arcade_warm.append(p3)
            elif "Canopy" in o.name or "Vestibule" in o.name:
                canopy_cyan.append(p3)

    return floodlights, under_roof, okraglak_amber, arcade_warm, canopy_cyan


def convert_materials_for_gltf():
    """
    Make every stadium material 100% glTF 2.0 + Three.js PBR compliant:
    - Unlink Cycles-only ShaderNodeBevel so exporter doesn't choke
    - Fix LEGO_TransClear / LEGO_TransLightBlue (replace LightPath+MixShader with clean alpha Principled BSDF)
    - Convert Night_LED_* pure Emission nodes to Principled BSDF with emissive color + HDR emissive strength
    - Boost scoreboard & LED perimeter board emissive strength so they glow at night
    """
    led_specs = {
        "Night_LED_Flood": ((0.94, 0.97, 1.00), 4.5),
        "Night_LED_Warm":  ((1.00, 0.72, 0.28), 3.4),
        "Night_LED_Amber": ((1.00, 0.62, 0.14), 3.2),
        "Night_LED_Cyan":  ((0.62, 0.88, 1.00), 3.4),
    }

    trans_specs = {
        "LEGO_TransClear":     ((0.88, 0.94, 1.00, 1.0), 0.10, 0.34),
        "LEGO_TransLightBlue": ((0.14, 0.54, 0.90, 1.0), 0.10, 0.62),
    }

    emissive_print_boost = {
        "LEGO_Print_Scoreboard_Main": 1.15,
        "LEGO_Print_Scoreboard_Side": 0.95,
        "LEGO_Print_LED_Board":       0.85,
    }

    for mat in bpy.data.materials:
        nt = mat.node_tree
        if not nt:
            continue

        # 1. Night LED emissive diodes -> Principled BSDF with emissiveFactor + KHR_materials_emissive_strength
        if mat.name in led_specs:
            rgb, strength = led_specs[mat.name]
            nt.nodes.clear()
            out = nt.nodes.new("ShaderNodeOutputMaterial")
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.2
            bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Emission Strength"].default_value = strength
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            continue

        # 2. Translucent LEGO glass using LightPath+MixShader -> direct alpha-blended Principled BSDF
        if mat.name in trans_specs:
            rgba, rough, alpha = trans_specs[mat.name]
            nt.nodes.clear()
            out = nt.nodes.new("ShaderNodeOutputMaterial")
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            bsdf.inputs["Base Color"].default_value = rgba
            bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Alpha"].default_value = alpha
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.0
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
            continue

        # 3. Unlink Bevel nodes & clean Principled BSDF settings
        for l in list(nt.links):
            if l.from_node.type == "BEVEL":
                nt.links.remove(l)
        for n in list(nt.nodes):
            if n.type == "BEVEL":
                nt.nodes.remove(n)

        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            if mat.name == "LEGO_TransLamp":
                if "Transmission Weight" in bsdf.inputs:
                    bsdf.inputs["Transmission Weight"].default_value = 0.0
                bsdf.inputs["Base Color"].default_value = (1.0, 0.98, 0.92, 1.0)
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.98, 0.92, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 2.4
                bsdf.inputs["Roughness"].default_value = 0.08
            elif mat.name in ("LEGO_TransDarkBlue", "LEGO_TransBlack"):
                if "Transmission Weight" in bsdf.inputs:
                    bsdf.inputs["Transmission Weight"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.10
            elif mat.name in emissive_print_boost:
                bsdf.inputs["Emission Strength"].default_value = emissive_print_boost[mat.name]
            # Keep printed LEGO pitch matte-satin so floodlights don't cause harsh glare
            if mat.name == "LEGO_Print_Pitch":
                bsdf.inputs["Roughness"].default_value = 0.55
                if "Coat Weight" in bsdf.inputs:
                    bsdf.inputs["Coat Weight"].default_value = 0.0


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    night_scene = bpy.data.scenes.get("Night_LED_Table")
    if not night_scene:
        raise RuntimeError("Scene 'Night_LED_Table' not found in stadion-wisla-lego.blend")
    bpy.context.window.scene = night_scene

    # 1. Measure exact pitch white-line bounds & light positions BEFORE export
    pitch_meta = compute_pitch_white_line_bounds()
    floodlights, under_roof, okraglak_amber, arcade_warm, canopy_cyan = extract_night_lights_meta(night_scene)

    # 2. Convert materials cleanly for glTF 2.0 / Three.js
    convert_materials_for_gltf()

    # 3. Select exact stadium meshes (excluding micro-players, studio table/floor, and tiny static pitch goals)
    for sc in list(bpy.data.scenes):
        if sc != night_scene:
            bpy.data.scenes.remove(sc)
    for bad_name in ("Studio_ShadowCatcher_Floor", "Dark_Satin_Table"):
        bad_obj = bpy.data.objects.get(bad_name)
        if bad_obj:
            bpy.data.objects.remove(bad_obj, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    exported_names = []

    for cname in STADIUM_COLS:
        col = bpy.data.collections.get(cname)
        if not col:
            continue
        col.hide_viewport = False
        for o in col.objects:
            if o.type != "MESH":
                continue
            if o.name in STATIC_PITCH_GOALS_TO_EXCLUDE:
                print(f"  [EXCLUDE static pitch goal] {o.name}")
                continue
            low = o.name.lower()
            if "player" in low or "minifig" in low:
                print(f"  [EXCLUDE micro-player] {o.name}")
                continue
            o.hide_viewport = False
            o.select_set(True)
            exported_names.append(o.name)

    ncol = bpy.data.collections.get("99_Studio_Night_LED_Table")
    if ncol:
        ncol.hide_viewport = False
        for o in ncol.objects:
            if o.type == "MESH" and o.name in NIGHT_LED_MESH_NAMES:
                o.hide_viewport = False
                o.select_set(True)
                exported_names.append(o.name)
                print(f"  [INCLUDE Night LED mesh] {o.name}")

    # Compute overall exported bounding box in Three.js Y-up
    all_pts = []
    for name in exported_names:
        o = bpy.data.objects[name]
        for corner in o.bound_box:
            w = o.matrix_world @ Vector(corner)
            all_pts.append(blender_to_three(w))
    xs = [p[0] for p in all_pts]
    ys = [p[1] for p in all_pts]
    zs = [p[2] for p in all_pts]

    print(f"Exporting {len(exported_names)} stadium meshes -> {OUT_GLB}")
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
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
        export_draco_mesh_compression_enable=False,
    )

    # Compute exact scaling factors so stadium white pitch lines map to X in [-30, +30], Z in [-19, +19], Y = 0
    pitch_span_x = pitch_meta["pitchMaxX"] - pitch_meta["pitchMinX"]
    pitch_span_z = pitch_meta["pitchMaxZ"] - pitch_meta["pitchMinZ"]
    pitch_center_x = 0.5 * (pitch_meta["pitchMinX"] + pitch_meta["pitchMaxX"])
    pitch_center_z = 0.5 * (pitch_meta["pitchMinZ"] + pitch_meta["pitchMaxZ"])

    scale_x = 60.0 / pitch_span_x
    scale_z = 38.0 / pitch_span_z
    scale_uniform = round(scale_x, 4)
    scale_y = round(0.5 * (scale_x + scale_z), 4)

    def to_game_coords(pt):
        return [
            round((pt[0] - pitch_center_x) * scale_x, 3),
            round((pt[1] - pitch_meta["pitchY"]) * scale_y, 3),
            round((pt[2] - pitch_center_z) * scale_z, 3),
        ]

    meta = {
        "pitchMinX": pitch_meta["pitchMinX"],
        "pitchMaxX": pitch_meta["pitchMaxX"],
        "pitchMinZ": pitch_meta["pitchMinZ"],
        "pitchMaxZ": pitch_meta["pitchMaxZ"],
        "pitchY": pitch_meta["pitchY"],
        "pitchCenterX": round(pitch_center_x, 6),
        "pitchCenterZ": round(pitch_center_z, 6),
        "pitchTileBounds": {
            "minX": pitch_meta["tileMinX"],
            "maxX": pitch_meta["tileMaxX"],
            "minZ": pitch_meta["tileMinZ"],
            "maxZ": pitch_meta["tileMaxZ"],
        },
        "stadiumBoundsYUp": {
            "minX": round(min(xs), 6),
            "maxX": round(max(xs), 6),
            "minY": round(min(ys), 6),
            "maxY": round(max(ys), 6),
            "minZ": round(min(zs), 6),
            "maxZ": round(max(zs), 6),
        },
        "scaleToGame60x38": scale_uniform,
        "scaleVec60x38": [round(scale_x, 4), scale_y, round(scale_z, 4)],
        "positionOffsetForScaleVec": [
            round(-pitch_center_x * scale_x, 4),
            round(-pitch_meta["pitchY"] * scale_y, 4),
            round(-pitch_center_z * scale_z, 4),
        ],
        "positionOffsetForUniformScale": [
            round(-pitch_center_x * scale_uniform, 4),
            round(-pitch_meta["pitchY"] * scale_uniform, 4),
            round(-pitch_center_z * scale_uniform, 4),
        ],
        "staticGoalsRemoved": True,
        "staticMicroPlayersRemoved": True,
        "floodlights": floodlights,
        "floodlightsGame60x38": [to_game_coords(p) for p in floodlights],
        "underRoofLightsGame60x38": [to_game_coords(p) for p in under_roof],
        "okraglakAmberGame60x38": [to_game_coords(p) for p in okraglak_amber],
        "canopyCyanGame60x38": [to_game_coords(p) for p in canopy_cyan],
        "scoreboardMeshes": [
            "09_Scoreboards_Details_Print_Scoreboard_Main",
            "09_Scoreboards_Details_Print_Scoreboard_Side",
        ],
        "ledMeshes": sorted(list(NIGHT_LED_MESH_NAMES)),
        "pitchMesh": "02_Pitch_Field_Print_Pitch",
        "exportedMeshCount": len(exported_names),
    }

    with open(OUT_META, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    glb_size = os.path.getsize(OUT_GLB)
    print(f"DONE stadium-night.glb ({glb_size / (1024*1024):.2f} MB) + stadium-meta.json")


if __name__ == "__main__":
    main()
