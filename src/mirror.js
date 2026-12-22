import * as THREE from 'three';
import { QUALITY } from './quality.js';

// A planar mirror with its own small render target.
// three's Reflector renders the whole view and samples it in screen space, so a small
// mirror gets few texels; this one builds a camera at the viewer's eye reflected in the
// mirror plane, with an off-axis frustum through the mirror's corners (the generalised
// perspective projection), so every texel of the target lands on the mirror.

const pa = new THREE.Vector3();
const pb = new THREE.Vector3();
const pc = new THREE.Vector3();
const vr = new THREE.Vector3();
const vu = new THREE.Vector3();
const vn = new THREE.Vector3();
const pe = new THREE.Vector3();
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const tmp = new THREE.Vector3();
const flipR = new THREE.Vector3();
const flipN = new THREE.Vector3();

export const MIRROR_LAYER = 2;

export class Mirror {
  constructor(width, height, texW, texH, tint = '#eef3f5') {
    this.w = width;
    this.h = height;
    this.rt = new THREE.WebGLRenderTarget(Math.round(texW * QUALITY.mirrorScale), Math.round(texH * QUALITY.mirrorScale), { samples: 4 });
    const tex = this.rt.texture;
    // The camera sees the mirror from behind, so the image is flipped left to right.
    tex.repeat.x = -1;
    tex.offset.x = 1;
    tex.wrapS = THREE.RepeatWrapping;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex, color: tint }));
    this.mesh.layers.set(MIRROR_LAYER);
    this.cam = new THREE.PerspectiveCamera();
    this.cam.matrixAutoUpdate = false;
    this.cam.matrixWorldAutoUpdate = false;
    this.cam.layers.set(0);
    this.cam.layers.enable(1);
    this.renders = 0;
    this.far = 1200;
  }

  // Is the eye in front of the mirror?
  faces(eye) {
    this.corners();
    return tmp.subVectors(eye, pa).dot(vn) > 0.001;
  }

  corners() {
    const m = this.mesh.matrixWorld;
    pa.set(-this.w / 2, -this.h / 2, 0).applyMatrix4(m);
    pb.set(this.w / 2, -this.h / 2, 0).applyMatrix4(m);
    pc.set(-this.w / 2, this.h / 2, 0).applyMatrix4(m);
    vr.subVectors(pb, pa).normalize();
    vu.subVectors(pc, pa).normalize();
    vn.crossVectors(vr, vu).normalize();
  }

  // About how many CSS pixels across the mirror is, on a view `height` pixels high through `cam`: as seen square on, so never less than it is.
  across(cam, eye, height) {
    return (this.w * cam.projectionMatrix.elements[5] * height) / 2 / tmp.setFromMatrixPosition(this.mesh.matrixWorld).distanceTo(eye);
  }

  // Render what the mirror shows to an eye at `eye` (world space).
  render(renderer, scene, eye) {
    this.mesh.updateWorldMatrix(true, false);
    this.corners();
    const dist = tmp.subVectors(eye, pa).dot(vn);
    if (dist <= 0.001) return false;
    // The eye reflected through the mirror plane.
    pe.copy(eye).addScaledVector(vn, -2 * dist);
    // Seen from behind: right is -vr, the normal is -vn, and the corners swap sides.
    const r2 = flipR.copy(vr).negate();
    const n2 = flipN.copy(vn).negate();
    const lowLeft = pb;
    const lowRight = pa;
    const upLeft = tmp.copy(pb).add(vc.subVectors(pc, pa));
    va.subVectors(lowLeft, pe);
    vb.subVectors(lowRight, pe);
    vc.subVectors(upLeft, pe);
    const d = -va.dot(n2);
    const near = d + 0.002; // the near plane sits on the mirror: nothing behind it shows
    const k = near / d;
    const l = r2.dot(va) * k;
    const r = r2.dot(vb) * k;
    const b = vu.dot(va) * k;
    const t = vu.dot(vc) * k;
    const cam = this.cam;
    cam.projectionMatrix.makePerspective(l, r, t, b, near, this.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.matrixWorld.makeBasis(r2, vu, n2).setPosition(pe);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.position.copy(pe);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    this.renders++;
    return true;
  }
}
