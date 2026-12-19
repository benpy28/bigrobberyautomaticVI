/**
 * Ultra people: builds the detailed body and hair meshes off the main thread (they take a few seconds
 * to sculpt). Until they arrive the renderer uses the coarse level of detail and painted hair.
 */
import * as THREE from 'three';
import { bodySpec, buildBody, buildHair, makeBodyType } from './peopleMesh';
import type { PeopleJob, PackedGeometry } from './peopleMesh';

const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown, t: Transferable[]): void };

function pack(g: THREE.BufferGeometry): { geo: PackedGeometry; transfer: Transferable[] } {
  const attrs: PackedGeometry['attrs'] = {};
  const transfer: Transferable[] = [];
  for (const [name, a] of Object.entries(g.attributes)) {
    const arr = (a as THREE.BufferAttribute).array as Float32Array | Uint16Array | Int8Array;
    attrs[name] = { array: arr, itemSize: (a as THREE.BufferAttribute).itemSize, normalized: (a as THREE.BufferAttribute).normalized };
    transfer.push(arr.buffer);
  }
  const index = g.index!.array as Uint16Array | Uint32Array;
  transfer.push(index.buffer);
  return { geo: { attrs, index }, transfer };
}

ctx.onmessage = (e: MessageEvent) => {
  const jobs = e.data as PeopleJob[];
  const specs = [bodySpec(makeBodyType(0)), bodySpec(makeBodyType(1))];
  for (const job of jobs) {
    const g = job.kind === 'body' ? buildBody(specs[job.sex], job.lod) : buildHair(specs[job.sex], job.style, job.detail, job.slot);
    const { geo, transfer } = pack(g);
    ctx.postMessage({ job, geo }, transfer);
  }
};
