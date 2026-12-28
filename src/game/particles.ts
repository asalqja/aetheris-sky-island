import * as THREE from 'three';

const SOFT_PARTICLE_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aPhase;
attribute vec3 aColor;

varying float vAlpha;
varying float vPhase;
varying vec3 vColor;

uniform float uPixelRatio;

void main() {
  vAlpha = aAlpha;
  vPhase = aPhase;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio * (180.0 / dist), 1.5, 68.0);
  gl_Position = projectionMatrix * mv;
}
`;

const BOKEH_PARTICLE_FRAG = /* glsl */ `
precision mediump float;
varying float vAlpha;
varying float vPhase;
varying vec3 vColor;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(1.0, 0.08, d);
  float hot = smoothstep(0.45, 0.0, d);
  float a = (core * 0.72 + hot * 0.55) * vAlpha;
  vec3 col = vColor * (0.95 + hot * 0.75);
  gl_FragColor = vec4(col, a);
}
`;

const PETAL_PARTICLE_FRAG = /* glsl */ `
precision mediump float;
varying float vAlpha;
varying float vPhase;
varying vec3 vColor;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float c = cos(vPhase);
  float s = sin(vPhase);
  vec2 r = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
  // Elongated soft petal/leaf oval shape
  float ell = length(vec2(r.x * 1.15, r.y * 2.15)) * 2.0;
  if (ell > 1.0) discard;
  float soft = smoothstep(1.0, 0.28, ell);
  float shade = 0.85 + 0.2 * (0.5 - r.y);
  gl_FragColor = vec4(vColor * shade, soft * vAlpha);
}
`;

const MIST_PARTICLE_FRAG = /* glsl */ `
precision mediump float;
varying float vAlpha;
varying float vPhase;
varying vec3 vColor;

void main() {
  vec2 uv = gl_PointCoord - vec2(0.5);
  float d = length(uv) * 2.0;
  if (d > 1.0) discard;
  float puff = smoothstep(1.0, 0.0, d);
  puff = puff * puff;
  gl_FragColor = vec4(vColor, puff * vAlpha);
}
`;

interface DynamicParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  size: number;
  maxSize: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
  gravity: number;
  additive: boolean;
}

export class AtmosphericParticles {
  public readonly group = new THREE.Group();

  // Fireflies (additive bokeh)
  private readonly fireflyCount = 140;
  private readonly fireflyBase: Float32Array;
  private readonly fireflyPos: Float32Array;
  private readonly fireflyAlpha: Float32Array;
  private readonly fireflyGeo: THREE.BufferGeometry;

  // Sakura petals (normal oval sprite)
  private readonly sakuraCount = 120;
  private readonly sakuraPos: Float32Array;
  private readonly sakuraVel: Float32Array;
  private readonly sakuraPhase: Float32Array;
  private readonly sakuraGeo: THREE.BufferGeometry;

  // Autumn leaves (normal oval sprite)
  private readonly leafCount = 90;
  private readonly leafPos: Float32Array;
  private readonly leafVel: Float32Array;
  private readonly leafPhase: Float32Array;
  private readonly leafGeo: THREE.BufferGeometry;

  // Waterfall mist (normal soft puff)
  private readonly mistCount = 75;
  private readonly mistPos: Float32Array;
  private readonly mistLife: Float32Array;
  private readonly mistAlpha: Float32Array;
  private readonly mistSize: Float32Array;
  private readonly mistGeo: THREE.BufferGeometry;

  // Dynamic dust puff pool (normal soft puff)
  private readonly dustPoolSize = 110;
  private readonly dustPool: DynamicParticle[] = [];
  private readonly dustPos: Float32Array;
  private readonly dustSize: Float32Array;
  private readonly dustAlpha: Float32Array;
  private readonly dustColor: Float32Array;
  private readonly dustGeo: THREE.BufferGeometry;

  // Dynamic boost sparkle pool (additive bokeh)
  private readonly sparkPoolSize = 90;
  private readonly sparkPool: DynamicParticle[] = [];
  private readonly sparkPos: Float32Array;
  private readonly sparkSize: Float32Array;
  private readonly sparkAlpha: Float32Array;
  private readonly sparkColor: Float32Array;
  private readonly sparkGeo: THREE.BufferGeometry;

  private readonly pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    // 1. Fireflies around Pulau Utama, Taman Sakura, and Danau
    const ffAnchors: [number, number, number, number][] = [
      [0, 1.8, 0, 14],
      [-26, 3.6, -16, 11],
      [-24, 0.8, 22, 11],
      [28, 4.5, -12, 9],
      [-44, 8.6, 3, 9],
    ];
    this.fireflyBase = new Float32Array(this.fireflyCount * 3);
    this.fireflyPos = new Float32Array(this.fireflyCount * 3);
    const ffSize = new Float32Array(this.fireflyCount);
    this.fireflyAlpha = new Float32Array(this.fireflyCount);
    const ffPhase = new Float32Array(this.fireflyCount);
    const ffColor = new Float32Array(this.fireflyCount * 3);

    for (let i = 0; i < this.fireflyCount; i++) {
      const anchor = ffAnchors[i % ffAnchors.length];
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * anchor[3];
      const bx = anchor[0] + Math.cos(ang) * rad;
      const by = anchor[1] + Math.random() * 4.5;
      const bz = anchor[2] + Math.sin(ang) * rad;
      this.fireflyBase[i * 3] = bx;
      this.fireflyBase[i * 3 + 1] = by;
      this.fireflyBase[i * 3 + 2] = bz;
      this.fireflyPos[i * 3] = bx;
      this.fireflyPos[i * 3 + 1] = by;
      this.fireflyPos[i * 3 + 2] = bz;
      ffSize[i] = 0.52 + Math.random() * 0.48;
      this.fireflyAlpha[i] = 0;
      ffPhase[i] = Math.random() * Math.PI * 2;
      const warm = Math.random() > 0.25;
      ffColor[i * 3] = warm ? 1.0 : 0.72;
      ffColor[i * 3 + 1] = warm ? 0.88 : 1.0;
      ffColor[i * 3 + 2] = warm ? 0.38 : 0.56;
    }

    this.fireflyGeo = new THREE.BufferGeometry();
    this.fireflyGeo.setAttribute('position', new THREE.BufferAttribute(this.fireflyPos, 3));
    this.fireflyGeo.setAttribute('aSize', new THREE.BufferAttribute(ffSize, 1));
    this.fireflyGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.fireflyAlpha, 1));
    this.fireflyGeo.setAttribute('aPhase', new THREE.BufferAttribute(ffPhase, 1));
    this.fireflyGeo.setAttribute('aColor', new THREE.BufferAttribute(ffColor, 3));

    const fireflyPoints = new THREE.Points(
      this.fireflyGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: BOKEH_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    fireflyPoints.frustumCulled = false;
    this.group.add(fireflyPoints);

    // 2. Sakura Petals around (-26, 2..14, -16)
    this.sakuraPos = new Float32Array(this.sakuraCount * 3);
    this.sakuraVel = new Float32Array(this.sakuraCount * 3);
    this.sakuraPhase = new Float32Array(this.sakuraCount);
    const sSize = new Float32Array(this.sakuraCount);
    const sAlpha = new Float32Array(this.sakuraCount);
    const sColor = new Float32Array(this.sakuraCount * 3);

    for (let i = 0; i < this.sakuraCount; i++) {
      this.resetPetal(i, this.sakuraPos, this.sakuraVel, -26, 2, -16, 12.5, true);
      this.sakuraPhase[i] = Math.random() * Math.PI * 2;
      sSize[i] = 0.42 + Math.random() * 0.34;
      sAlpha[i] = 0.78 + Math.random() * 0.2;
      const pink = Math.random();
      sColor[i * 3] = 1.0;
      sColor[i * 3 + 1] = 0.68 + pink * 0.24;
      sColor[i * 3 + 2] = 0.8 + pink * 0.16;
    }

    this.sakuraGeo = new THREE.BufferGeometry();
    this.sakuraGeo.setAttribute('position', new THREE.BufferAttribute(this.sakuraPos, 3));
    this.sakuraGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    this.sakuraGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sAlpha, 1));
    this.sakuraGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.sakuraPhase, 1));
    this.sakuraGeo.setAttribute('aColor', new THREE.BufferAttribute(sColor, 3));

    const sakuraPoints = new THREE.Points(
      this.sakuraGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: PETAL_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    sakuraPoints.frustumCulled = false;
    this.group.add(sakuraPoints);

    // 3. Autumn Leaves around Pulau Senja (-44, 7..18, 3)
    this.leafPos = new Float32Array(this.leafCount * 3);
    this.leafVel = new Float32Array(this.leafCount * 3);
    this.leafPhase = new Float32Array(this.leafCount);
    const lSize = new Float32Array(this.leafCount);
    const lAlpha = new Float32Array(this.leafCount);
    const lColor = new Float32Array(this.leafCount * 3);

    const leafPalette = [
      new THREE.Color('#ef7a36'),
      new THREE.Color('#f7b538'),
      new THREE.Color('#d94e3f'),
      new THREE.Color('#e8923a'),
    ];
    for (let i = 0; i < this.leafCount; i++) {
      this.resetPetal(i, this.leafPos, this.leafVel, -44, 7, 3, 11.5, true);
      this.leafPhase[i] = Math.random() * Math.PI * 2;
      lSize[i] = 0.52 + Math.random() * 0.36;
      lAlpha[i] = 0.85;
      const c = leafPalette[i % leafPalette.length];
      lColor[i * 3] = c.r;
      lColor[i * 3 + 1] = c.g;
      lColor[i * 3 + 2] = c.b;
    }

    this.leafGeo = new THREE.BufferGeometry();
    this.leafGeo.setAttribute('position', new THREE.BufferAttribute(this.leafPos, 3));
    this.leafGeo.setAttribute('aSize', new THREE.BufferAttribute(lSize, 1));
    this.leafGeo.setAttribute('aAlpha', new THREE.BufferAttribute(lAlpha, 1));
    this.leafGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.leafPhase, 1));
    this.leafGeo.setAttribute('aColor', new THREE.BufferAttribute(lColor, 3));

    const leafPoints = new THREE.Points(
      this.leafGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: PETAL_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    leafPoints.frustumCulled = false;
    this.group.add(leafPoints);

    // 4. Waterfall Mist at Pulau Danau south edge (-24, -1..-27, 32.5)
    this.mistPos = new Float32Array(this.mistCount * 3);
    this.mistLife = new Float32Array(this.mistCount);
    this.mistAlpha = new Float32Array(this.mistCount);
    this.mistSize = new Float32Array(this.mistCount);
    const mPhase = new Float32Array(this.mistCount);
    const mColor = new Float32Array(this.mistCount * 3);

    for (let i = 0; i < this.mistCount; i++) {
      this.resetMist(i, true);
      mPhase[i] = Math.random() * Math.PI * 2;
      mColor[i * 3] = 0.88;
      mColor[i * 3 + 1] = 0.98;
      mColor[i * 3 + 2] = 1.0;
    }

    this.mistGeo = new THREE.BufferGeometry();
    this.mistGeo.setAttribute('position', new THREE.BufferAttribute(this.mistPos, 3));
    this.mistGeo.setAttribute('aSize', new THREE.BufferAttribute(this.mistSize, 1));
    this.mistGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.mistAlpha, 1));
    this.mistGeo.setAttribute('aPhase', new THREE.BufferAttribute(mPhase, 1));
    this.mistGeo.setAttribute('aColor', new THREE.BufferAttribute(mColor, 3));

    const mistPoints = new THREE.Points(
      this.mistGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: MIST_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    mistPoints.frustumCulled = false;
    this.group.add(mistPoints);

    // 5. Dynamic Dust Puff pool
    this.dustPos = new Float32Array(this.dustPoolSize * 3);
    this.dustSize = new Float32Array(this.dustPoolSize);
    this.dustAlpha = new Float32Array(this.dustPoolSize);
    this.dustColor = new Float32Array(this.dustPoolSize * 3);
    const dPhase = new Float32Array(this.dustPoolSize);
    for (let i = 0; i < this.dustPoolSize; i++) {
      this.dustPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        size: 0.5,
        maxSize: 1.5,
        life: 0,
        maxLife: 0.6,
        color: new THREE.Color('#f2ece1'),
        gravity: 0.5,
        additive: false,
      });
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dustSize, 1));
    this.dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.dustAlpha, 1));
    this.dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhase, 1));
    this.dustGeo.setAttribute('aColor', new THREE.BufferAttribute(this.dustColor, 3));

    const dustPoints = new THREE.Points(
      this.dustGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: MIST_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    dustPoints.frustumCulled = false;
    this.group.add(dustPoints);

    // 6. Dynamic Boost Sparkle pool
    this.sparkPos = new Float32Array(this.sparkPoolSize * 3);
    this.sparkSize = new Float32Array(this.sparkPoolSize);
    this.sparkAlpha = new Float32Array(this.sparkPoolSize);
    this.sparkColor = new Float32Array(this.sparkPoolSize * 3);
    const spPhase = new Float32Array(this.sparkPoolSize);
    for (let i = 0; i < this.sparkPoolSize; i++) {
      this.sparkPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        size: 0.6,
        maxSize: 1.1,
        life: 0,
        maxLife: 0.8,
        color: new THREE.Color('#ffe07a'),
        gravity: -2.2,
        additive: true,
      });
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sparkSize, 1));
    this.sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.sparkAlpha, 1));
    this.sparkGeo.setAttribute('aPhase', new THREE.BufferAttribute(spPhase, 1));
    this.sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(this.sparkColor, 3));

    const sparkPoints = new THREE.Points(
      this.sparkGeo,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: this.pixelRatio } },
        vertexShader: SOFT_PARTICLE_VERT,
        fragmentShader: BOKEH_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    sparkPoints.frustumCulled = false;
    this.group.add(sparkPoints);
  }

  private resetPetal(
    i: number,
    pos: Float32Array,
    vel: Float32Array,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    randomHeight: boolean
  ): void {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    pos[i * 3] = cx + Math.cos(a) * r;
    pos[i * 3 + 1] = cy + (randomHeight ? Math.random() * 12.5 : 10.5 + Math.random() * 3.0);
    pos[i * 3 + 2] = cz + Math.sin(a) * r;
    vel[i * 3] = 0.55 + Math.random() * 0.85;
    vel[i * 3 + 1] = -(0.65 + Math.random() * 0.55);
    vel[i * 3 + 2] = (Math.random() - 0.5) * 0.65;
  }

  private resetMist(i: number, randomPhase: boolean): void {
    const atTop = i < 24;
    this.mistLife[i] = randomPhase ? Math.random() : 0;
    if (atTop) {
      this.mistPos[i * 3] = -24 + (Math.random() - 0.5) * 3.8;
      this.mistPos[i * 3 + 1] = -0.8 + Math.random() * 0.7;
      this.mistPos[i * 3 + 2] = 32.0 + (Math.random() - 0.5) * 1.6;
    } else {
      this.mistPos[i * 3] = -24 + (Math.random() - 0.5) * 7.2;
      this.mistPos[i * 3 + 1] = -25.5 + Math.random() * 6.5;
      this.mistPos[i * 3 + 2] = 33.4 + (Math.random() - 0.5) * 4.5;
    }
    this.mistSize[i] = atTop ? 1.8 + Math.random() * 1.5 : 3.2 + Math.random() * 2.8;
    this.mistAlpha[i] = 0;
  }

  public spawnDustPuff(pos: THREE.Vector3, count = 10, scale = 1.0): void {
    let spawned = 0;
    for (let i = 0; i < this.dustPool.length && spawned < count; i++) {
      const p = this.dustPool[i];
      if (p.active) continue;
      const ang = (spawned / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = (1.1 + Math.random() * 1.9) * scale;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.3;
      p.pos.set(pos.x + Math.cos(ang) * 0.25, pos.y + 0.12, pos.z + Math.sin(ang) * 0.25);
      p.vel.set(Math.cos(ang) * spd, 0.75 + Math.random() * 1.15, Math.sin(ang) * spd);
      p.size = 0.65 * scale;
      p.maxSize = (1.9 + Math.random() * 0.8) * scale;
      p.color.setHex(0xf2ece1);
      spawned++;
    }
  }

  public spawnBoostBurst(pos: THREE.Vector3, colorHex = '#ffe278', count = 24): void {
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < count; i++) {
      const p = this.sparkPool[i];
      if (p.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.3) * Math.PI * 0.8;
      const spd = 4.2 + Math.random() * 6.5;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.42;
      p.pos.copy(pos);
      p.vel.set(
        Math.cos(ang) * Math.cos(elev) * spd,
        Math.sin(elev) * spd + 1.4,
        Math.sin(ang) * Math.cos(elev) * spd
      );
      p.size = 0.75 + Math.random() * 0.55;
      p.maxSize = 0.2;
      p.color.set(spawned % 3 === 0 ? '#5ef2f0' : colorHex);
      spawned++;
    }
  }

  public update(dt: number, nightFactor: number): void {
    this.elapsed += dt;

    // 1. Update Fireflies
    const ffVis = Math.max(0, (nightFactor - 0.16) / 0.84);
    for (let i = 0; i < this.fireflyCount; i++) {
      const t = this.elapsed * (0.7 + (i % 5) * 0.12) + i * 1.1;
      this.fireflyPos[i * 3] = this.fireflyBase[i * 3] + Math.sin(t) * 1.3;
      this.fireflyPos[i * 3 + 1] = this.fireflyBase[i * 3 + 1] + Math.sin(t * 1.4 + i) * 0.85;
      this.fireflyPos[i * 3 + 2] = this.fireflyBase[i * 3 + 2] + Math.cos(t * 0.9) * 1.3;
      const pulse = 0.35 + 0.65 * Math.pow(Math.sin(this.elapsed * 2.1 + i * 1.7) * 0.5 + 0.5, 2.0);
      this.fireflyAlpha[i] = ffVis * pulse * 0.95;
    }
    this.fireflyGeo.attributes.position.needsUpdate = true;
    this.fireflyGeo.attributes.aAlpha.needsUpdate = true;

    // 2. Update Sakura Petals
    for (let i = 0; i < this.sakuraCount; i++) {
      this.sakuraPos[i * 3] += (this.sakuraVel[i * 3] + Math.sin(this.elapsed * 1.5 + i) * 0.45) * dt;
      this.sakuraPos[i * 3 + 1] += this.sakuraVel[i * 3 + 1] * dt;
      this.sakuraPos[i * 3 + 2] += (this.sakuraVel[i * 3 + 2] + Math.cos(this.elapsed * 1.2 + i) * 0.4) * dt;
      this.sakuraPhase[i] += dt * (2.0 + (i % 3) * 0.6);
      if (this.sakuraPos[i * 3 + 1] < 0.2 || this.sakuraPos[i * 3] > -10) {
        this.resetPetal(i, this.sakuraPos, this.sakuraVel, -26, 2, -16, 12.5, false);
      }
    }
    this.sakuraGeo.attributes.position.needsUpdate = true;
    this.sakuraGeo.attributes.aPhase.needsUpdate = true;

    // 3. Update Autumn Leaves
    for (let i = 0; i < this.leafCount; i++) {
      this.leafPos[i * 3] += (this.leafVel[i * 3] + Math.sin(this.elapsed * 1.3 + i) * 0.55) * dt;
      this.leafPos[i * 3 + 1] += this.leafVel[i * 3 + 1] * dt;
      this.leafPos[i * 3 + 2] += (this.leafVel[i * 3 + 2] + Math.cos(this.elapsed * 1.1 + i) * 0.45) * dt;
      this.leafPhase[i] += dt * (1.8 + (i % 4) * 0.4);
      if (this.leafPos[i * 3 + 1] < 4.5 || this.leafPos[i * 3] > -30) {
        this.resetPetal(i, this.leafPos, this.leafVel, -44, 7, 3, 11.5, false);
      }
    }
    this.leafGeo.attributes.position.needsUpdate = true;
    this.leafGeo.attributes.aPhase.needsUpdate = true;

    // 4. Update Waterfall Mist
    for (let i = 0; i < this.mistCount; i++) {
      this.mistLife[i] += dt * 0.34;
      if (this.mistLife[i] >= 1.0) {
        this.resetMist(i, false);
      }
      const life = this.mistLife[i];
      this.mistPos[i * 3 + 1] += dt * (i < 24 ? 0.85 : 2.1);
      this.mistPos[i * 3 + 2] += dt * 0.55;
      this.mistAlpha[i] = Math.sin(life * Math.PI) * (i < 24 ? 0.28 : 0.22);
    }
    this.mistGeo.attributes.position.needsUpdate = true;
    this.mistGeo.attributes.aAlpha.needsUpdate = true;

    // 5. Update Dynamic Dust Pool
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (!p.active) {
        this.dustAlpha[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dustAlpha[i] = 0;
        continue;
      }
      const t = p.life / p.maxLife;
      p.vel.multiplyScalar(Math.exp(-3.4 * dt));
      p.pos.addScaledVector(p.vel, dt);
      this.dustPos[i * 3] = p.pos.x;
      this.dustPos[i * 3 + 1] = p.pos.y;
      this.dustPos[i * 3 + 2] = p.pos.z;
      this.dustSize[i] = THREE.MathUtils.lerp(p.size, p.maxSize, t);
      this.dustAlpha[i] = (1 - t) * (1 - t) * 0.42;
      this.dustColor[i * 3] = p.color.r;
      this.dustColor[i * 3 + 1] = p.color.g;
      this.dustColor[i * 3 + 2] = p.color.b;
    }
    this.dustGeo.attributes.position.needsUpdate = true;
    this.dustGeo.attributes.aSize.needsUpdate = true;
    this.dustGeo.attributes.aAlpha.needsUpdate = true;
    this.dustGeo.attributes.aColor.needsUpdate = true;

    // 6. Update Dynamic Boost Sparkle Pool
    for (let i = 0; i < this.sparkPool.length; i++) {
      const p = this.sparkPool[i];
      if (!p.active) {
        this.sparkAlpha[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.sparkAlpha[i] = 0;
        continue;
      }
      const t = p.life / p.maxLife;
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-1.5 * dt));
      p.pos.addScaledVector(p.vel, dt);
      this.sparkPos[i * 3] = p.pos.x;
      this.sparkPos[i * 3 + 1] = p.pos.y;
      this.sparkPos[i * 3 + 2] = p.pos.z;
      this.sparkSize[i] = THREE.MathUtils.lerp(p.size, p.maxSize, t);
      this.sparkAlpha[i] = (1 - t) * 0.95;
      this.sparkColor[i * 3] = p.color.r;
      this.sparkColor[i * 3 + 1] = p.color.g;
      this.sparkColor[i * 3 + 2] = p.color.b;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.aSize.needsUpdate = true;
    this.sparkGeo.attributes.aAlpha.needsUpdate = true;
    this.sparkGeo.attributes.aColor.needsUpdate = true;
  }
}

class SingleRibbon {
  public readonly mesh: THREE.Mesh;
  private readonly points: THREE.Vector3[] = [];
  private readonly maxPoints = 24;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly right = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private visibility = 0;

  constructor(color = '#e6fcff') {
    for (let i = 0; i < this.maxPoints; i++) {
      this.points.push(new THREE.Vector3());
    }
    const vertCount = this.maxPoints * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < this.maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geo.setIndex(indices);

    this.mat = new THREE.MeshBasicMaterial({
      color,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  public update(dt: number, tipPos: THREE.Vector3, active: boolean, intensity: number): void {
    if (active) {
      if (this.visibility < 0.05) {
        for (const p of this.points) p.copy(tipPos);
      }
      // Shift trail back
      for (let i = this.maxPoints - 1; i > 0; i--) {
        this.points[i].copy(this.points[i - 1]);
      }
      this.points[0].copy(tipPos);
    }

    this.visibility = THREE.MathUtils.lerp(
      this.visibility,
      active ? 1 : 0,
      1 - Math.exp(-8 * dt)
    );
    this.mat.opacity = this.visibility * Math.min(0.68, 0.28 + intensity * 0.38);
    this.mesh.visible = this.visibility > 0.02;
    if (!this.mesh.visible) return;

    const halfWidthBase = 0.08 + intensity * 0.09;
    for (let i = 0; i < this.maxPoints; i++) {
      const t = i / (this.maxPoints - 1);
      const p = this.points[i];
      const nextP = this.points[Math.min(i + 1, this.maxPoints - 1)];
      this.dir.subVectors(p, nextP);
      if (this.dir.lengthSq() < 0.0001) {
        this.right.set(1, 0, 0);
      } else {
        this.right.crossVectors(this.dir, this.up).normalize();
      }
      const w = halfWidthBase * (1 - t);
      const idx = i * 6;
      this.positions[idx] = p.x - this.right.x * w;
      this.positions[idx + 1] = p.y - this.right.y * w;
      this.positions[idx + 2] = p.z - this.right.z * w;
      this.positions[idx + 3] = p.x + this.right.x * w;
      this.positions[idx + 4] = p.y + this.right.y * w;
      this.positions[idx + 5] = p.z + this.right.z * w;

      const fade = (1 - t) * (1 - t);
      this.colors[idx] = fade;
      this.colors[idx + 1] = fade;
      this.colors[idx + 2] = fade;
      this.colors[idx + 3] = fade;
      this.colors[idx + 4] = fade;
      this.colors[idx + 5] = fade;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

export class WingtipTrails {
  private readonly leftRibbon: SingleRibbon;
  private readonly rightRibbon: SingleRibbon;
  private readonly leftTip = new THREE.Vector3();
  private readonly rightTip = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.leftRibbon = new SingleRibbon('#e8fdff');
    this.rightRibbon = new SingleRibbon('#e8fdff');
    scene.add(this.leftRibbon.mesh);
    scene.add(this.rightRibbon.mesh);
  }

  public update(
    dt: number,
    active: boolean,
    leftPos: THREE.Vector3,
    rightPos: THREE.Vector3,
    speed: number,
    boostFactor: number
  ): void {
    this.leftTip.copy(leftPos);
    this.rightTip.copy(rightPos);
    const intensity = Math.min(1, speed / 16) + boostFactor * 0.65;
    this.leftRibbon.update(dt, this.leftTip, active, intensity);
    this.rightRibbon.update(dt, this.rightTip, active, intensity);
  }
}
