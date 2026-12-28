import * as THREE from 'three';

/** Fine directional streaks used as a roughness map, so machined faces look worked rather than cast. */
function createBrushedTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const line = Math.random();
    let drift = 0;
    for (let x = 0; x < size; x++) {
      drift = drift * 0.96 + (Math.random() - 0.5) * 0.08;
      const value = Math.round(255 * THREE.MathUtils.clamp(0.72 + line * 0.24 + drift, 0, 1));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 3);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** One instance of each material, shared by every mesh that uses it. */
export function createMaterials() {
  const brushed = createBrushedTexture();
  const metal = (
    color: string,
    roughness: number,
    envMapIntensity: number,
    extra: THREE.MeshStandardMaterialParameters = {},
  ) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, envMapIntensity, ...extra });

  return {
    bezel: metal('#8b949e', 0.42, 1, { roughnessMap: brushed }),
    barrel: metal('#7e858d', 0.46, 1.2, { roughnessMap: brushed, side: THREE.DoubleSide }),
    aluminium: metal('#8d949c', 0.3, 1.35),
    plate: metal('#7f8790', 0.36, 1.25, { roughnessMap: brushed }),
    titanium: metal('#565d67', 0.4, 1.15),
    // Flat faces reflect a single point of the environment, so a pure metal back
    // plate goes black. Part-dielectric, it catches the lamps as well.
    casing: metal('#5b646e', 0.5, 1.6, { metalness: 0.55, roughnessMap: brushed }),
    gunmetal: metal('#333941', 0.42, 1),
    interior: metal('#23272d', 0.7, 0.6, { metalness: 0.8 }),
    copper: metal('#c2793c', 0.36, 1.4),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#0b1218',
      metalness: 0,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 0.9,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
