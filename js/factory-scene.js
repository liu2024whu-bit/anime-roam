/* 工坊的手绘材质和设备贴图。只负责场景外观，不读写经营进度。 */

/* 目的：从共享手绘图集中切出独立可重复材质，避免采样到相邻图块；编写时间：2026-11-14。 */
function tileTexture(THREE, source, index, repeatX = 1, repeatY = 1) {
  const tile = document.createElement("canvas");
  const size = Math.floor(source.width / 4);
  tile.width = tile.height = size;
  tile
    .getContext("2d")
    .drawImage(
      source,
      (index % 4) * size,
      Math.floor(index / 4) * size,
      size,
      size,
      0,
      0,
      size,
      size,
    );
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  return texture;
}

/* 目的：以同一组手绘草地、泥土和木纹统一工坊场景；编写时间：2026-11-14。 */
export function paintWorkshop(THREE, ground, wood, path, isAlive) {
  const source = new Image();
  source.onload = () => {
    if (!isAlive()) return;
    ground.material.map = tileTexture(THREE, source, 0, 12, 11);
    ground.material.color.set("#d5d6bb");
    ground.material.needsUpdate = true;
    wood.map = tileTexture(THREE, source, 5, 5, 1);
    wood.color.set("#c8bb9b");
    wood.needsUpdate = true;
    path.material.map = tileTexture(THREE, source, 4, 1, 7);
    path.material.color.set("#ddd0af");
    path.material.needsUpdate = true;
  };
  source.src = "assets/game/terrain-tiles-v1.png";
}

/* 目的：建立会移动和摆动的手绘工具，保留草剪和火焰工具各自的贴图；编写时间：2026-11-14。 */
export function loadMachines(THREE, scene, machines, isAlive) {
  new THREE.TextureLoader().load(
    "assets/game/building-icons-v1.png",
    (texture) => {
      if (!isAlive()) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      const cell = (index) => {
        const map = texture.clone();
        map.repeat.set(0.25, 0.25);
        map.offset.set((index % 4) / 4, 1 - (Math.floor(index / 4) + 1) / 4);
        map.needsUpdate = true;
        return map;
      };
      for (const [kind, index] of [
        ["mouse", 12],
        ["blower", 13],
        ["cutter", 10],
      ]) {
        const map = cell(index);
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map, transparent: true, alphaTest: 0.04 }),
        );
        sprite.scale.setScalar(
          kind === "cutter" ? 1.9 : kind === "mouse" ? 2.7 : 3.5,
        );
        sprite.position.set(kind === "mouse" ? 6 : -6, 2, 0);
        sprite.userData.target = { x: sprite.position.x, y: 2, z: 0 };
        if (kind === "cutter")
          sprite.userData.tools = { shovel: map, fire: cell(1) };
        scene.add(sprite);
        machines[kind] = sprite;
      }
      texture.dispose();
    },
  );
}

/* 目的：统一释放额外的工具贴图，避免来回进入游戏积累显存；编写时间：2026-11-14。 */
export function disposeToolTextures(machines) {
  const cutter = machines.cutter;
  if (!cutter?.userData.tools) return;
  for (const map of Object.values(cutter.userData.tools)) {
    if (map !== cutter.material.map) map.dispose();
  }
}

/* 目的：让草梢轻轻随风摆动，清理时仍使用稳定的命中区域；编写时间：2026-11-14。 */
export function strawMaterial(THREE) {
  const material = new THREE.MeshLambertMaterial({
    color: "#f2d68b",
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.factoryTime = { value: 0 };
    shader.vertexShader = "uniform float factoryTime;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\ntransformed.x += sin(factoryTime * 1.8 + instanceMatrix[3].x * .8 + instanceMatrix[3].z * .6) * .045 * max(position.y, 0.0);",
    );
    material.userData.shader = shader;
  };
  return material;
}

// Three upright ears with paired kernels. The entire field of ears is one draw.
export function grainHeads(THREE, count) {
  const positions = [], colors = [];
  const amber = new THREE.Color("#c27925"), gold = new THREE.Color("#ffd061"), tip = new THREE.Color("#ffedba");
  function face(a, b, c, color) {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  }
  for (const [x, z, lift] of [[0, 0, .17], [-.20, -.09, 0], [.18, .13, .06]]) {
    const y = .28 + lift;
    face([x - .024, .10, z], [x + .025, .10, z], [x + .04, y + .75, z], gold);
    for (let level = 0; level < 3; level++) {
      const h = y + level * .15;
      for (const sign of [-1, 1]) {
        const a = [x, h, z], b = [x + sign * .16, h + .27, z];
        const front = [x + sign * .11, h + .11, z + .08];
        const back = [x + sign * .11, h + .11, z - .08];
        face(a, b, front, gold);
        face(a, back, b, amber);
        face(b, back, front, tip);
      }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  shape.scale(1.6, 1.25, 1.6);
  return new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), count);
}
