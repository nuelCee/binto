import { strToU8, zipSync } from 'fflate';
import type { MeshData } from '../geometry/build';

/** Binary STL. Positions are written as-is (mm). */
export function toStl(mesh: MeshData): Uint8Array<ArrayBuffer> {
	const tris = mesh.indices.length / 3;
	const buf = new ArrayBuffer(84 + tris * 50);
	const view = new DataView(buf);
	view.setUint32(80, tris, true);
	const p = mesh.positions;
	let o = 84;
	for (let t = 0; t < tris; t++) {
		const [a, b, c] = [mesh.indices[t * 3], mesh.indices[t * 3 + 1], mesh.indices[t * 3 + 2]];
		const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
		const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
		let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
		const len = Math.hypot(nx, ny, nz) || 1;
		nx /= len; ny /= len; nz /= len;
		for (const v of [nx, ny, nz]) (view.setFloat32(o, v, true), (o += 4));
		for (const i of [a, b, c]) {
			for (let k = 0; k < 3; k++) (view.setFloat32(o, p[i * 3 + k], true), (o += 4));
		}
		o += 2; // attribute byte count
	}
	return new Uint8Array(buf);
}

export interface NamedMesh {
	name: string;
	mesh: MeshData;
	/** Placement on the build plate (mm). */
	offset?: [number, number, number];
}

/** Combine placed parts into one mesh, applying each part's offset. */
export function mergeMeshes(parts: NamedMesh[]): MeshData {
	const vertexCount = parts.reduce((n, p) => n + p.mesh.positions.length / 3, 0);
	const indexCount = parts.reduce((n, p) => n + p.mesh.indices.length, 0);
	const positions = new Float32Array(vertexCount * 3);
	const indices = new Uint32Array(indexCount);
	let v = 0;
	let t = 0;
	for (const { mesh, offset = [0, 0, 0] } of parts) {
		for (let i = 0; i < mesh.positions.length; i++) positions[v * 3 + i] = mesh.positions[i] + offset[i % 3];
		for (let i = 0; i < mesh.indices.length; i++) indices[t + i] = mesh.indices[i] + v;
		v += mesh.positions.length / 3;
		t += mesh.indices.length;
	}
	return { positions, indices };
}

/** Text made safe inside an XML attribute. */
export const esc = (s: string) => s.replace(/[<>&"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** 3MF with one object per mesh, which slicers import as separate parts. */
export function to3mf(parts: NamedMesh[]): Uint8Array {
	const objects: string[] = [];
	const items: string[] = [];
	parts.forEach((part, n) => {
		const id = n + 1;
		const { positions: p, indices: idx } = part.mesh;
		const verts: string[] = [];
		for (let i = 0; i < p.length; i += 3) verts.push(`<vertex x="${p[i]}" y="${p[i + 1]}" z="${p[i + 2]}"/>`);
		const tris: string[] = [];
		for (let i = 0; i < idx.length; i += 3) tris.push(`<triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}"/>`);
		objects.push(
			`<object id="${id}" name="${esc(part.name)}" type="model"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`
		);
		const [x, y, z] = part.offset ?? [0, 0, 0];
		items.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${x} ${y} ${z}"/>`);
	});

	const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources>${objects.join('\n')}</resources>
<build>${items.join('')}</build>
</model>`;
	const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
	const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

	return zipSync({
		'[Content_Types].xml': strToU8(contentTypes),
		'_rels/.rels': strToU8(rels),
		'3D/3dmodel.model': strToU8(model)
	});
}

export function download(data: Uint8Array | string, filename: string, type = 'application/octet-stream') {
	const blob = new Blob([data as BlobPart], { type });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
