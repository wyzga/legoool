// Weak devices: the glint of the three lamps aimed at the pitch comes from a short formula (the one phone games use,
// next to the same picture) instead of three.js' full one, which is most of what a lamp costs at every pixel. A lamp
// that is off (by day) or does not reach the pixel is skipped. The main lamp stays as it was.
import * as THREE from 'three';

const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/** Patch three's shared lighting chunk: call once, before the first material is compiled. */
export function installSoftLamps() {
  const C = THREE.ShaderChunk;
  const parts = C.lights_fragment_begin.split(CALL);
  if (parts.length !== 4 || !parts[1].includes('getSpotLightInfo')) return false; // (another three.js: left as it is)
  C.lights_fragment_begin = `${parts[0]}${CALL}${parts[1]}
		#ifdef STANDARD
		if ( directLight.visible ) {
			vec3 lampIn = saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color;
			vec3 lampHalf = normalize( directLight.direction + geometryViewDir );
			float lampNH = saturate( dot( geometryNormal, lampHalf ) );
			float lampLH = saturate( dot( directLight.direction, lampHalf ) );
			float lampA = pow2( material.roughness );
			float lampD = lampNH * lampNH * ( lampA * lampA - 1.0 ) + 1.00001;
			float lampGlint = lampA * lampA / ( lampD * lampD * max( 0.1, lampLH * lampLH ) * ( lampA * 4.0 + 2.0 ) );
			reflectedLight.directDiffuse += lampIn * BRDF_Lambert( material.diffuseColor );
			reflectedLight.directSpecular += lampIn * lampGlint * RECIPROCAL_PI * material.specularColor;
		}
		#else
		${CALL}
		#endif
${parts[2]}${CALL}${parts[3]}`;
  return true;
}
