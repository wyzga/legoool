#!/usr/bin/env node
/**
 * Build all web-optimized textures (512px PNG), player portraits (240x300 WebP),
 * audio copies, enriched roster.json, and complete manifest.json for the
 * LEGO Wisła Kraków 6v6 Night Football game.
 *
 * Also inspects exported GLB files to verify nodes, materials, UVs, and file sizes!
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("C:/GitHub/R22/R22-resto/_build/node_modules/sharp");

const BLENDER_DIR = "C:/GitHub/R22/blender";
const AUDIO_SRC_DIR = "C:/GitHub/R22/stadion-wisla/audio";
const ASSETS_DIR = "C:/GitHub/R22/lego-wisla-gra/public/assets";
const ROSTER_SRC = path.join(BLENDER_DIR, "squad_roster.json");
const TEX_GEN_SCRIPT = path.join(BLENDER_DIR, "generate_squad_textures.mjs");

const SKIN_HEX = {
  fair_nougat:     "#F6D0AE",
  light_nougat:    "#F2C89E",
  warm_tan:        "#E7B78C",
  deep_brown:      "#6A3F28",
  very_deep_brown: "#52301E",
};

// Realistic 60-95 football stats per Wisła Kraków 2025/26 squad player
const PLAYER_STATS = {
  // Bramkarze
  "letkiewicz":   { pac: 66, sho: 60, pas: 74, def: 64, gk: 87 },
  "lubik":        { pac: 65, sho: 60, pas: 73, def: 63, gk: 85 },
  "neugebauer":   { pac: 63, sho: 60, pas: 70, def: 62, gk: 78 },
  "stepak":       { pac: 64, sho: 60, pas: 71, def: 62, gk: 80 },
  // Obrońcy
  "biedrzycki":   { pac: 75, sho: 66, pas: 76, def: 85, gk: 60 },
  "giger":        { pac: 80, sho: 68, pas: 77, def: 82, gk: 60 },
  "grujcic":      { pac: 74, sho: 65, pas: 75, def: 84, gk: 60 },
  "jaroch":       { pac: 81, sho: 70, pas: 78, def: 83, gk: 60 },
  "krzyzanowski": { pac: 86, sho: 70, pas: 79, def: 81, gk: 60 },
  "lelieveld":    { pac: 83, sho: 69, pas: 79, def: 82, gk: 60 },
  "maisonneuve":  { pac: 76, sho: 66, pas: 75, def: 81, gk: 60 },
  "mikulec":      { pac: 84, sho: 71, pas: 80, def: 82, gk: 60 },
  "uryga":        { pac: 74, sho: 68, pas: 78, def: 88, gk: 60 },
  // Pomocnicy
  "bozic":        { pac: 82, sho: 79, pas: 82, def: 68, gk: 60 },
  "carbo":        { pac: 76, sho: 76, pas: 89, def: 81, gk: 60 },
  "cymbaluk":     { pac: 80, sho: 73, pas: 79, def: 71, gk: 60 },
  "duda":         { pac: 83, sho: 78, pas: 87, def: 73, gk: 60 },
  "ertlthaler":   { pac: 78, sho: 77, pas: 83, def: 75, gk: 60 },
  "igbekeme":     { pac: 82, sho: 77, pas: 84, def: 82, gk: 60 },
  "kutwa":        { pac: 77, sho: 70, pas: 78, def: 79, gk: 60 },
  "kuziemka":     { pac: 84, sho: 75, pas: 78, def: 67, gk: 60 },
  "meseguer":     { pac: 77, sho: 76, pas: 85, def: 79, gk: 60 },
  "plawinski":    { pac: 81, sho: 74, pas: 78, def: 69, gk: 60 },
  "tokarczyk":    { pac: 82, sho: 74, pas: 80, def: 70, gk: 60 },
  // Napastnicy
  "duarte":       { pac: 86, sho: 84, pas: 82, def: 64, gk: 60 },
  "guillemenot":  { pac: 83, sho: 83, pas: 76, def: 63, gk: 60 },
  "rodado":       { pac: 85, sho: 93, pas: 81, def: 64, gk: 60 },
  "youan":        { pac: 91, sho: 82, pas: 77, def: 62, gk: 60 },
};

function computeOvr(pos, s) {
  if (pos === "Bramkarze") {
    return Math.round(s.gk * 0.72 + s.pas * 0.16 + s.pac * 0.12);
  }
  if (pos === "Obrońcy") {
    return Math.round(s.def * 0.48 + s.pac * 0.24 + s.pas * 0.20 + s.sho * 0.08);
  }
  if (pos === "Pomocnicy") {
    return Math.round(s.pas * 0.36 + s.pac * 0.24 + s.sho * 0.20 + s.def * 0.20);
  }
  return Math.round(s.sho * 0.44 + s.pac * 0.34 + s.pas * 0.18 + s.def * 0.04);
}

async function generateAndOptimizeTextures() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wisla-tex-"));
  try {
    for (const variant of ["red", "blue"]) {
      const tmpDir = path.join(tmpRoot, variant);
      const outDir = path.join(ASSETS_DIR, "tex", variant);
      fs.mkdirSync(outDir, { recursive: true });

      console.log(`Generating source squad textures [${variant}]...`);
      execFileSync(process.execPath, [TEX_GEN_SCRIPT, "--variant", variant, "--outDir", tmpDir, "--roster", ROSTER_SRC], {
        stdio: "inherit",
      });

      const files = fs.readdirSync(tmpDir).filter((f) => f.endsWith(".png"));
      const batchSize = 12;
      for (let i = 0; i < files.length; i += batchSize) {
        await Promise.all(
          files.slice(i, i + batchSize).map(async (fname) => {
            const srcPath = path.join(tmpDir, fname);
            const dstPath = path.join(outDir, fname);
            // Preserve exact aspect ratios from generate_squad_textures.mjs!
            // Faces wrap 360deg (3204x860 -> 1024x275 keeps front face super crisp!);
            // all kit prints resized cleanly to width=512!
            let targetWidth = 512;
            if (fname.startsWith("face_")) {
              targetWidth = 1024;
            }
            await sharp(srcPath)
              .resize({ width: targetWidth, kernel: "lanczos3" })
              .png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 })
              .toFile(dstPath);
          })
        );
      }
      console.log(`  Optimized ${files.length} PNG textures -> ${outDir}`);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

async function convertPortraits() {
  const pairs = [
    ["czerwona", "red"],
    ["niebieska", "blue"],
  ];
  for (const [srcSub, dstSub] of pairs) {
    const srcDir = path.join(BLENDER_DIR, "druzyna", srcSub);
    const dstDir = path.join(ASSETS_DIR, "portraits", dstSub);
    fs.mkdirSync(dstDir, { recursive: true });

    const files = fs.readdirSync(srcDir).filter((f) => f.endsWith(".png"));
    const batchSize = 12;
    for (let i = 0; i < files.length; i += batchSize) {
      await Promise.all(
        files.slice(i, i + batchSize).map(async (fname) => {
          const outName = fname.replace(/\.png$/i, ".webp");
          await sharp(path.join(srcDir, fname))
            .resize(240, 300, { fit: "cover", kernel: "lanczos3" })
            .webp({ quality: 86, effort: 5 })
            .toFile(path.join(dstDir, outName));
        })
      );
    }
    console.log(`Converted ${files.length} portraits -> ${dstDir}`);
  }
}

function copyAudio() {
  const dstDir = path.join(ASSETS_DIR, "audio");
  fs.mkdirSync(dstDir, { recursive: true });
  const expected = ["ambient.mp3", "cheer.mp3", "kick1.mp3", "kick2.mp3", "ooh.mp3", "whistle.mp3"];
  for (const fname of expected) {
    const src = path.join(AUDIO_SRC_DIR, fname);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing audio file: ${src}`);
    }
    fs.copyFileSync(src, path.join(dstDir, fname));
  }
  console.log(`Copied ${expected.length} audio MP3 files -> ${dstDir}`);
  return expected;
}

function buildRoster() {
  const raw = JSON.parse(fs.readFileSync(ROSTER_SRC, "utf8"));
  const enriched = raw.map((p) => {
    const idx2 = String(p.idx).padStart(2, "0");
    const numPart = p.num || "00";
    const texKey = `${idx2}_${p.slug}`;
    const cardFile = `${idx2}_${numPart}_${p.slug}.webp`;
    const isGK = p.pos === "Bramkarze";
    const stats = PLAYER_STATS[p.slug];
    if (!stats) {
      throw new Error(`Missing stats for player slug: ${p.slug}`);
    }
    return {
      ...p,
      texKey,
      isGK,
      skinHex: SKIN_HEX[p.skin],
      portraitRed: `/assets/portraits/red/${cardFile}`,
      portraitBlue: `/assets/portraits/blue/${cardFile}`,
      portraitGk: isGK ? `/assets/gk/portraits/${cardFile}` : null,
      stats,
      ovr: computeOvr(p.pos, stats),
    };
  });

  const outPath = path.join(ASSETS_DIR, "roster.json");
  fs.writeFileSync(outPath, JSON.stringify(enriched, null, 2) + "\n", "utf8");
  console.log(`Wrote enriched roster.json (${enriched.length} players) -> ${outPath}`);
  return enriched;
}

function buildManifest(audioFiles) {
  const stadiumMetaPath = path.join(ASSETS_DIR, "stadium-meta.json");
  const rigMetaPath = path.join(ASSETS_DIR, "_rig_meta.tmp.json");
  if (!fs.existsSync(stadiumMetaPath)) throw new Error("Run export_stadium.py first!");
  if (!fs.existsSync(rigMetaPath)) throw new Error("Run export_minifig_and_hairs.py first!");

  const stadiumMeta = JSON.parse(fs.readFileSync(stadiumMetaPath, "utf8"));
  const rigMeta = JSON.parse(fs.readFileSync(rigMetaPath, "utf8"));

  const audioMap = {};
  for (const f of audioFiles) {
    audioMap[f.replace(/\.mp3$/i, "")] = `/assets/audio/${f}`;
  }

  const manifest = {
    version: "1.0.0",
    basePath: "/assets",
    paths: {
      stadium: "/assets/stadium-night.glb",
      stadiumMeta: "/assets/stadium-meta.json",
      minifigBase: "/assets/minifig-base.glb",
      hairs: "/assets/hairs.glb",
      ball: "/assets/ball.glb",
      roster: "/assets/roster.json",
      gkManifest: "/assets/gk/gk-manifest.json",
      texRedDir: "/assets/tex/red",
      texBlueDir: "/assets/tex/blue",
      texGkDir: "/assets/gk",
      portraitsRedDir: "/assets/portraits/red",
      portraitsBlueDir: "/assets/portraits/blue",
      portraitsGkDir: "/assets/gk/portraits",
      audioDir: "/assets/audio",
    },
    texExtension: "png",
    portraitExtension: "webp",
    textureSettings: {
      flipY: false,
      colorSpace: "srgb",
      repeatMaterials: ["Mat_Head_Face", "Mat_Sleeve_Left", "Mat_Sleeve_Right"],
      clampMaterials: ["Mat_Torso_Front", "Mat_Torso_Back", "Mat_Legs_Front", "Mat_Legs_Back"],
    },
    texPatterns: {
      sleeveLeft:  "sleeve_left.png",
      sleeveRight: "sleeve_right.png",
      torsoFront:  "torso_front_{skin}.png",
      legsBack:    "legs_back_{skin}.png",
      face:        "face_{texKey}.png",
      torsoBack:   "torso_back_{texKey}.png",
      legsFront:   "legs_front_{texKey}.png",
    },
    kits: {
      red: {
        texDir: "/assets/tex/red",
        jerseyHex: "#A60615",
        shortsHex: "#F4F5F7",
        poloCollar: false,
      },
      blue: {
        texDir: "/assets/tex/blue",
        jerseyHex: "#0340A8",
        shortsHex: "#0340A8",
        poloCollar: true,
      },
      gk: {
        texDir: "/assets/gk",
        manifest: "/assets/gk/gk-manifest.json",
        jerseyHex: "#FF1B8D",
        shortsHex: "#FF1B8D",
        gloveHex: "#1B2028",
        poloCollar: false,
      },
    },
    minifig: rigMeta.minifig,
    hairs: {
      path: "/assets/hairs.glb",
      ...rigMeta.hairs,
    },
    ball: {
      path: "/assets/ball.glb",
      ...rigMeta.ball,
    },
    audio: audioMap,
    stadium: stadiumMeta,
  };

  const outPath = path.join(ASSETS_DIR, "manifest.json");
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.unlinkSync(rigMetaPath);
  console.log(`Wrote manifest.json -> ${outPath}`);
  return manifest;
}

function inspectGlb(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const magic = buf.toString("ascii", 0, 4);
  if (magic !== "glTF") throw new Error(`Invalid GLB header in ${glbPath}`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
  return {
    sizeBytes: buf.length,
    nodes: (gltf.nodes || []).map((n) => n.name),
    materials: (gltf.materials || []).map((m) => ({
      name: m.name,
      emissive: m.emissiveFactor || null,
      emissiveStrength: m.extensions?.KHR_materials_emissive_strength?.emissiveStrength || null,
      alphaMode: m.alphaMode || "OPAQUE",
      hasNormalTex: Boolean(m.normalTexture),
    })),
    meshes: (gltf.meshes || []).map((m) => ({
      name: m.name,
      primitives: m.primitives.length,
      hasUV0: m.primitives.every((pr) => Boolean(pr.attributes?.TEXCOORD_0)),
      anyUV0: m.primitives.some((pr) => Boolean(pr.attributes?.TEXCOORD_0)),
    })),
    extensionsUsed: gltf.extensionsUsed || [],
  };
}

function verifyAll(roster, manifest) {
  console.log("\n=== VERIFICATION AUDIT ===");
  const glbFiles = ["stadium-night.glb", "minifig-base.glb", "hairs.glb", "ball.glb"];
  for (const f of glbFiles) {
    const p = path.join(ASSETS_DIR, f);
    if (!fs.existsSync(p)) throw new Error(`Missing GLB: ${p}`);
    const info = inspectGlb(p);
    console.log(
      `[GLB] ${f}: ${(info.sizeBytes / 1024).toFixed(1)} KB | nodes=${info.nodes.length} | meshes=${info.meshes.length} | mats=${info.materials.length} | ext=${info.extensionsUsed.join(",") || "none"}`
    );
    if (f === "stadium-night.glb") {
      if (info.sizeBytes > 12 * 1024 * 1024) {
        throw new Error(`stadium-night.glb exceeds 12 MB limit: ${info.sizeBytes}`);
      }
      const emMats = info.materials.filter((m) => m.emissive);
      console.log(`  Emissive stadium materials (${emMats.length}):`, emMats.map((m) => `${m.name}(str=${m.emissiveStrength ?? 1})`).join(", "));
      const alphaMats = info.materials.filter((m) => m.alphaMode !== "OPAQUE");
      console.log(`  Alpha materials (${alphaMats.length}):`, alphaMats.map((m) => `${m.name}(${m.alphaMode})`).join(", "));
    }
    if (f === "minifig-base.glb") {
      console.log("  Minifig nodes:", info.nodes.join(", "));
      console.log("  Minifig mats:", info.materials.map((m) => m.name).join(", "));
      const uvCheck = info.meshes.map((m) => `${m.name}:uv=${m.anyUV0}`).join(", ");
      console.log("  Minifig UVs:", uvCheck);
      for (const reqNode of ["Hips", "Leg_R", "Leg_L", "Torso", "PoloCollar", "Arm_R", "Hand_R", "Arm_L", "Hand_L", "Head"]) {
        if (!info.nodes.includes(reqNode)) throw new Error(`Missing required minifig node: ${reqNode}`);
      }
    }
    if (f === "hairs.glb") {
      const rosterStyles = [...new Set(roster.map((p) => p.hairStyle))];
      for (const st of rosterStyles) {
        if (!info.nodes.includes(st)) throw new Error(`Missing hairStyle in hairs.glb: ${st}`);
      }
      console.log(`  Verified all ${rosterStyles.length} roster hairStyles present in hairs.glb!`);
    }
    if (f === "ball.glb") {
      console.log("  Ball mats:", JSON.stringify(info.materials));
      if (!info.materials[0]?.hasNormalTex) throw new Error("ball.glb missing embedded normalTexture!");
    }
  }

  // Verify every single texture & portrait referenced by roster exists!
  let texCount = 0;
  let texBytes = 0;
  for (const kit of ["red", "blue"]) {
    const dir = path.join(ASSETS_DIR, "tex", kit);
    for (const fixed of ["sleeve_left.png", "sleeve_right.png"]) {
      const fp = path.join(dir, fixed);
      if (!fs.existsSync(fp)) throw new Error(`Missing texture: ${fp}`);
    }
    for (const p of roster) {
      const reqs = [
        `torso_front_${p.skin}.png`,
        `legs_back_${p.skin}.png`,
        `face_${p.texKey}.png`,
        `torso_back_${p.texKey}.png`,
        `legs_front_${p.texKey}.png`,
      ];
      for (const r of reqs) {
        const fp = path.join(dir, r);
        if (!fs.existsSync(fp)) throw new Error(`Missing texture: ${fp}`);
      }
    }
    const allF = fs.readdirSync(dir);
    texCount += allF.length;
    texBytes += allF.reduce((a, f) => a + fs.statSync(path.join(dir, f)).size, 0);
  }
  console.log(`[TEX] Verified ${texCount} PNG files (${(texBytes / (1024 * 1024)).toFixed(2)} MB total across red + blue)`);

  let portCount = 0;
  let portBytes = 0;
  for (const p of roster) {
    for (const rel of [p.portraitRed, p.portraitBlue]) {
      const fp = path.join("C:/GitHub/R22/lego-wisla-gra/public", rel.replace(/^\//, ""));
      if (!fs.existsSync(fp)) throw new Error(`Missing portrait: ${fp}`);
      portCount++;
      portBytes += fs.statSync(fp).size;
    }
  }
  console.log(`[PORTRAITS] Verified ${portCount} WebP thumbnails (${(portBytes / 1024).toFixed(1)} KB total)`);

  let audioBytes = 0;
  for (const [k, rel] of Object.entries(manifest.audio)) {
    const fp = path.join("C:/GitHub/R22/lego-wisla-gra/public", rel.replace(/^\//, ""));
    if (!fs.existsSync(fp)) throw new Error(`Missing audio: ${fp}`);
    audioBytes += fs.statSync(fp).size;
  }
  console.log(`[AUDIO] Verified ${Object.keys(manifest.audio).length} MP3 files (${(audioBytes / 1024).toFixed(1)} KB total)`);
  console.log("ALL ASSET CHECKS PASSED!");
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  await generateAndOptimizeTextures();
  await convertPortraits();
  const audioFiles = copyAudio();
  const roster = buildRoster();
  const manifest = buildManifest(audioFiles);
  verifyAll(roster, manifest);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
