// Contact sheets of the bear's clips (dev/bear.html?view=sheet): twelve frames of a clip side by side on a grid
// floor, for npm run verify:bear (tools/lib/bear-sheets.ts) and for looking at a clip by eye
// (?view=sheet&clip=Walk). The climbs move along their root paths beside the ledge they climb; the hang clips hang
// from it.
import {
  AnimationMixer, Bone, Box3, BoxGeometry, Color, DirectionalLight, GridHelper, HemisphereLight, LoopOnce, Mesh,
  MeshStandardMaterial, type Object3D, PerspectiveCamera, Scene, SkinnedMesh, Vector3, WebGLRenderer,
} from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bearMaterial } from '../../src/render/bear/material.ts';
import { loadBear } from '../../src/render/bear/model.ts';
import CLIMBS from '../../src/sim/rules/climbs.json' with { type: 'json' };

const CELL_W = 220;
const CELL_H = 270;
const COLS = 6;
const ROWS = 2;
const TITLE = 34;
const HANGS = new Set(['Ledge_Wall_Idle', 'Ledge_Wall_Move', 'Idle_Ledge_Transition']);
const LOOPS = new Set(['Idle', 'Idle_02', 'Walk', 'Run_Moderate_02', 'Run_Fast_03', 'Sneak_01', 'Sneak_Idle', 'Falling',
  'Ledge_Wall_Idle', 'Ledge_Wall_Move', 'Walk_Balance', 'Walk_Wade_Max', 'Walk_Wade_Max_Idle', 'Crawl', 'Dance_01',
  'Carry_Low', 'Belly_Slide', 'Hands_Hold_Up']);

interface Climb {
  duration: number;
  edge: { forward: number; up: number };
  path: number[][];
}

declare global {
  interface Window {
    __sheet?: { ready: boolean; clips: string[]; render(name: string): { width: number; height: number } };
  }
}

/** The climb's root offset (forward, up) at time t, between its path's rows. */
function climbAt(climb: Climb, t: number): [number, number] {
  const rows = climb.path;
  const k = Math.min(rows.length - 1, Math.max(0, t * CLIMBS.fps));
  const i = Math.min(rows.length - 2, Math.floor(k));
  const u = k - i;
  return [rows[i][1] + (rows[i + 1][1] - rows[i][1]) * u, rows[i][2] + (rows[i + 1][2] - rows[i][2]) * u];
}

export async function startSheet(params: URLSearchParams): Promise<void> {
  const model = await loadBear('../models/bear.glb');
  const host = document.getElementById('sheet')!;
  host.style.display = 'block';
  document.getElementById('loading')?.remove();
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(1);
  renderer.setScissorTest(true);
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#e9e4d8');
  scene.add(new HemisphereLight(0xffffff, 0x8a7d6a, 1.7));
  const sun = new DirectionalLight(0xffffff, 2.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const grid = new GridHelper(4, 16, 0x8f8a7c, 0xbdb6a5);
  scene.add(grid);
  const ledge = new Mesh(new BoxGeometry(1.6, 1, 1), new MeshStandardMaterial({ color: 0x9b8f7a, roughness: 1 }));
  scene.add(ledge);

  const bear: Object3D = clone(model.scene);
  const material = bearMaterial();
  bear.traverse((o) => {
    if (o instanceof SkinnedMesh) o.material = material;
  });
  scene.add(bear);
  const mixer = new AnimationMixer(bear);
  const camera = new PerspectiveCamera(30, CELL_W / CELL_H, 0.05, 50);
  const labels: HTMLElement[] = [];

  function render(name: string) {
    const clip = model.clips.get(name);
    if (!clip) throw new Error(`no clip ${name}`);
    const climb = (CLIMBS as unknown as Record<string, Climb | undefined>)[name];
    const hang = HANGS.has(name);
    const frames = Math.round(clip.duration * 30);
    const n = Math.min(COLS * ROWS, frames + 1);
    const width = COLS * CELL_W;
    const height = TITLE + ROWS * CELL_H;
    renderer.setSize(width, height);
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    for (const l of labels) l.remove();
    labels.length = 0;
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = `${name} · ${clip.duration.toFixed(2)} s · ${frames + 1} frames${climb ? ` · climbs ${climb.edge.up.toFixed(2)} m` : ''}`;
    host.appendChild(title);
    labels.push(title);

    // The ledge: a block whose edge the climb starts from (or the hang hangs from), the bear facing +z at it.
    const edge = climb?.edge ?? (hang ? CLIMBS.hang : null);
    ledge.visible = !!edge;
    if (edge) {
      ledge.scale.set(1, edge.up, 1);
      ledge.position.set(0, edge.up / 2, edge.forward + 0.5);
    }
    renderer.setScissor(0, 0, width, height);
    renderer.setViewport(0, 0, width, height);
    renderer.setClearColor(0xe9e4d8);
    renderer.clear();
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const times = Array.from({ length: n }, (_, i) => (LOOPS.has(name) ? (i / n) * clip.duration : (i / Math.max(1, n - 1)) * clip.duration));
    const poseAt = (t: number) => {
      action.time = t;
      mixer.update(0);
      const [fwd, up] = climb ? climbAt(climb, t) : [0, 0];
      bear.position.set(0, up, fwd);
      bear.updateMatrixWorld(true);
    };
    // One camera for the whole sheet, framing every frame's bones (with room for the body round them) and the floor.
    const bounds = new Box3(new Vector3(-0.4, 0, -0.4), new Vector3(0.4, 1.7, 0.4));
    for (const t of times) {
      poseAt(t);
      bear.traverse((o) => {
        if (o instanceof Bone) bounds.expandByPoint(o.getWorldPosition(new Vector3()));
      });
    }
    bounds.expandByScalar(0.25);
    const centre = bounds.getCenter(new Vector3());
    const radius = bounds.getSize(new Vector3()).length() / 2;
    const look = (climb || hang ? new Vector3(1, 0.25, 0.25) : new Vector3(0.55, 0.3, 0.8)).normalize();
    const distance = radius / Math.sin(((camera.fov / 2) * Math.PI) / 180) * 0.9;
    camera.position.copy(centre).addScaledVector(look, distance);
    camera.lookAt(centre);
    for (let i = 0; i < n; i++) {
      const t = times[i];
      poseAt(t);
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const y = height - TITLE - (row + 1) * CELL_H;
      renderer.setViewport(col * CELL_W, y, CELL_W, CELL_H);
      renderer.setScissor(col * CELL_W, y, CELL_W, CELL_H);
      renderer.render(scene, camera);
      const label = document.createElement('div');
      label.className = 'label';
      label.style.left = `${col * CELL_W + 8}px`;
      label.style.top = `${TITLE + row * CELL_H + 4}px`;
      label.textContent = `${t.toFixed(2)} s`;
      host.appendChild(label);
      labels.push(label);
    }
    return { width, height };
  }

  window.__sheet = { ready: true, clips: [...model.clips.keys()], render };
  const one = params.get('clip');
  if (one) render(one);
}
