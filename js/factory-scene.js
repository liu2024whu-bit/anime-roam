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

/* 用同一组手绘贴图铺草地和小路。 */
function paintWorkshop(THREE, ground, path, isAlive) {
  const source = new Image();
  source.onload = () => {
    if (!isAlive()) return;
    ground.material.map = tileTexture(THREE, source, 0, 22, 22);
    ground.material.color.set("#d5d6bb");
    ground.material.needsUpdate = true;
    path.material.map = tileTexture(THREE, source, 4, 1, 7);
    path.material.color.set("#ddd0af");
    path.material.needsUpdate = true;
  };
  source.src = "assets/game/terrain-tiles-v1.webp";
}

/* 目的：建立会移动和摆动的手绘工具，保留草剪和火焰工具各自的贴图；编写时间：2026-11-14。 */
export function loadMachines(THREE, scene, machines, isAlive) {
  new THREE.TextureLoader().load(
    "assets/game/building-icons-v1.webp",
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

/* 目的：以少量交叉草叶构成可随风摆动的草束；编写时间：2026-11-14。 */
export function strawGeometry(THREE, r) {
  const vertices = [],
    colors = [];
  for (let i = 0; i < 10; i++) {
    const x = (r() - 0.5) * 0.77,
      z = (r() - 0.5) * 0.77,
      y = -0.24,
      h = 0.4 + r() * 0.34,
      dx = (r() - 0.5) * 0.3,
      dz = (r() - 0.5) * 0.3,
      w = 0.024 + r() * 0.02;
    for (const axis of [0, 1]) {
      const a = axis ? [x, y, z - w] : [x - w, y, z],
        b = axis ? [x, y, z + w] : [x + w, y, z],
        d = axis
          ? [x + dx, y + h, z + dz - w]
          : [x + dx - w, y + h, z + dz],
        e = axis
          ? [x + dx, y + h, z + dz + w]
          : [x + dx + w, y + h, z + dz];
      vertices.push(...a, ...b, ...d, ...b, ...e, ...d);
      for (let k = 0; k < 6; k++) {
        const light = 0.7 + r() * 0.3;
        colors.push(light, light * 0.85, light * 0.46);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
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

// 共用几何体，按形状合批。小松鼠和林场都用本地建模，不发起额外资源请求。
function parts(THREE, scene, geometry, pieces, material = new THREE.MeshLambertMaterial({ flatShading: true })) {
  const group = new THREE.InstancedMesh(geometry, material, pieces.length);
  const item = new THREE.Object3D(), shade = new THREE.Color();
  pieces.forEach(([x, y, z, w, h, d, tint, tilt = 0], index) => {
    item.position.set(x, y, z);
    item.scale.set(w, h, d);
    item.rotation.z = tilt;
    item.updateMatrix();
    group.setMatrixAt(index, item.matrix);
    group.setColorAt(index, shade.set(tint));
  });
  scene.add(group);
  return group;
}

const perch = { x: -6.9, y: .77, z: 6.6 };

function plantMeadow(THREE, scene, random) {
  const boards = [], petals = [], leaves = [], shade = [];
  const shadow = (x, z, width) => shade.push([x, -.027, z, width, .013, width * .77, "#1d3823"]);
  const bark = "#835033";
  for (let x = -14; x <= 14; x += 2) {
    boards.push([x, .66, -12, .21, 1.45 + random() * .14, .22, bark, (random() - .5) * .07]);
    boards.push([x, 1.36, -12, .24, .1, .24, "#e8c791"]);
    shadow(x, -12, .59);
  }
  for (const y of [.41, 1.02]) boards.push([0, y, -12.2, 28, .19, .14, "#bd8756"]);
  for (let i = 0; i < 54; i++) {
    const angle = i * Math.PI * 2 / 54;
    const radius = 16 + random() * 5;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    const size = 1 + random() * 1.7;
    boards.push([x, size * .7, z, .3, size * 1.4, .3, bark]);
    const gold = i % 6 === 0;
    for (let j = 0; j < 3; j++) {
      const width = size * (1 - j * .2);
      const tint = (gold ? ["#af602e", "#d8973f", "#efbe59"] : ["#245b47", "#437b56", "#7fa25f"])[j];
      leaves.push([x, size * (1.04 + j * .61), z, width, 1.5 * size, width, tint]);
    }
    shadow(x, z, size * 1.15);
  }
  for (let i = 0; i < 32; i++) {
    const angle = (i + random()) * Math.PI / 16;
    const radius = 10 + random() * 1.7;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    if (x > 9 && Math.abs(z) < 9) continue;
    for (let n = 0; n < 6; n++) {
      const px = x + (random() - .5) * 1.4, pz = z + (random() - .5) * .65;
      const h = .14 + random() * .28;
      petals.push([px, h * .5, pz, .12, h, .13, "#608548", n - 2.5]);
      if (n % 2) petals.push([px, h, pz, .13, .1, .13, ["#f7d15b", "#ef995c", "#fff4d4"][i % 3]]);
    }
    shadow(x, z, .87);
  }
  const { x, y, z } = perch;
  petals.push([x, .29, z, 1.02, .7, 1.02, bark], [x, y, z, .96, .16, .96, "#ecbd83"]);
  shadow(x, z, 1.4);
  // 镜头贴近地面时收低正前方的树木，远侧保留完整轮廓。
  const forest = new THREE.MeshLambertMaterial({ flatShading: true });
  forest.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vec3 viewDirection = normalize(cameraPosition);
      float foreground = smoothstep(8., 12., dot(instanceMatrix[3].xz, viewDirection.xz));
      float lower = foreground * (1. - smoothstep(.38, .69, viewDirection.y));
      transformed.y -= (transformed.y + instanceMatrix[3].y / instanceMatrix[1].y) * lower;
    `);
  };
  parts(THREE, scene, new THREE.BoxGeometry(1, 1, 1), boards, forest);
  parts(THREE, scene, new THREE.ConeGeometry(1, 1, 8), leaves, forest);
  parts(THREE, scene, new THREE.IcosahedronGeometry(1, 0), petals);
  parts(THREE, scene, new THREE.SphereGeometry(1, 9, 4), shade,
    new THREE.MeshBasicMaterial({ transparent: true, opacity: .27, depthWrite: false }));
}

function squirrel(THREE, scene) {
  const nut = "#b95928", rust = "#813619", honey = "#ffdfa5", eye = "#241411";
  const forms = [
    [.39, .52, -.45, .42, .67, .4, rust, -.65],
    [.76, 1.01, -.5, .47, .76, .45, nut, -.33],
    [.77, 1.52, -.5, .48, .44, .39, "#e38037", .54],
    [.62, 1.72, -.39, .26, .37, .26, honey, .74],
    [0, .52, 0, .49, .57, .44, nut],
    [0, .53, .23, .38, .47, .29, honey],
    [0, 1.05, .2, .62, .55, .56, "#d9742b"],
    [0, .91, .64, .34, .25, .2, honey],
    [0, 1.0, .84, .088, .065, .058, eye],
  ];
  for (const s of [-1, 1]) forms.push(
    [.28*s, .14, .3, .16, .13, .26, rust],
    [.34*s, .59, .41, .14, .23, .14, nut, -.66*s],
    [.39*s, 1.47, .14, .19, .33, .16, rust, -.3*s],
    [.39*s, 1.47, .21, .13, .24, .11, honey, -.3*s],
    [.28*s, 1.19, .68, .093, .12, .07, eye],
    [.28*s, 1.23, .74, .034, .038, .032, "#fff9d9"],
  );
  const model = parts(THREE, scene, new THREE.SphereGeometry(1, 10, 8), forms);
  const origin = new THREE.Vector3(), target = new THREE.Vector3();
  let progress = 1, digging = false;
  model.position.set(perch.x, perch.y, perch.z);
  return (dt, time, theta, cell, reduceMotion) => {
    if (Boolean(cell) !== digging) {
      origin.copy(model.position);
      progress = 0;
      digging = Boolean(cell);
    }
    target.set(cell?.x ?? perch.x, cell ? cell.y + .48 : perch.y, cell?.z ?? perch.z);
    progress = reduceMotion ? 1 : Math.min(1, progress + dt / .8);
    model.position.lerpVectors(origin, target, progress);
    model.position.y += Math.sin(Math.PI * progress) * 3.7;
    const bob = reduceMotion ? 0 : Math.sin(time * (digging ? 10 : 2.7));
    model.scale.y = 1 + bob * (digging ? .11 : .025);
    model.rotation.set(digging ? .27 + bob * .21 : -.19, theta, bob * .042, "YXZ");
  };
}

// 固定布景在进入工坊时搭一次，换草垛或升级时保留。
export function buildWorkshop(THREE, scene, random, isAlive) {
  scene.add(new THREE.HemisphereLight("#fff8dc", "#718762", 1.3));
  const sun = new THREE.DirectionalLight("#fff3d0", 2.3);
  sun.position.set(-12, 28, 12);
  scene.add(sun);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 180),
    new THREE.MeshStandardMaterial({ color: "#889d73", roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  scene.add(ground);
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4, 0.08, 25),
    new THREE.MeshStandardMaterial({ color: "#cbb68b", roughness: 1 }),
  );
  path.position.set(12, 0, 1);
  scene.add(path);
  const bin = new THREE.Mesh(
    new THREE.BoxGeometry(3, 1.4, 2.2),
    new THREE.MeshStandardMaterial({
      color: "#517a70",
      roughness: 0.7,
      metalness: 0.15,
    }),
  );
  bin.position.set(11, 0.7, 9);
  scene.add(bin);
  const conveyor = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 0.3, 8),
    new THREE.MeshStandardMaterial({ color: "#365b52", roughness: 0.75 }),
  );
  conveyor.position.set(10, 0.55, 5);
  scene.add(conveyor);
  parts(
    THREE, scene, new THREE.CylinderGeometry(.12, .12, 3.4, 10),
    Array.from({ length: 8 }, (_, i) => [10, .76, 2 + i * .8, 1, 1, 1, "#9aab94", Math.PI / 2]),
    new THREE.MeshStandardMaterial({ metalness: .5, roughness: .45 }),
  );
  paintWorkshop(THREE, ground, path, isAlive);
  plantMeadow(THREE, scene, random);
  return squirrel(THREE, scene);
}
