// Media providers without the providers: what a pass needs to drive the real generators for nothing.
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

/** Give this to web()/tui() as `bunArgs`: the preload sends the media hosts to a fakeMedia() (fake-media-preload.ts). */
export const MEDIA_PRELOAD = ["--preload", path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-media-preload.ts")]

/**
 * A stand-in for the media providers, behind MEDIA_PRELOAD; set CG_FAKE_MEDIA_URL to its `url`. Requests
 * arrive as /<real host>/<real path>.
 * - Tripo: a task that is done on its first poll, then `glb`.
 * - xAI video: pending once, then done with `mp4`, billed $0.02.
 * - OpenAI images: `png` as b64_json.
 * `files` ({ glb, mp4, png }) is read on each request, so a pass can swap one. `seen` keeps each request.
 * `videoPolls`: how many times a video is still pending before it is done (each poll is 5 s in the app).
 */
export async function fakeMedia(files, { videoPolls = 1 } = {}) {
  const seen = []
  const polls = {}
  let base = ""
  const server = http.createServer((request, response) => {
    const parts = []
    request.on("data", (d) => parts.push(d))
    request.on("end", () => {
      const body = Buffer.concat(parts).toString("utf8")
      const url = new URL(request.url, "http://x")
      let parsed
      try { parsed = body && String(request.headers["content-type"]).includes("json") ? JSON.parse(body) : undefined } catch {}
      seen.push({ method: request.method, path: url.pathname, headers: request.headers, body: parsed })
      const json = (value, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)) }
      const p = url.pathname
      if (p === "/api.tripo3d.ai/v2/openapi/task" && request.method === "POST") return json({ code: 0, data: { task_id: "task-1" } })
      if (p.startsWith("/api.tripo3d.ai/v2/openapi/task/")) return json({ code: 0, data: { status: "success", output: { model: base + "/files/model.glb" } } })
      if (p === "/files/model.glb") { response.writeHead(200, { "content-type": "model/gltf-binary" }); return response.end(files.glb) }
      if (p === "/api.x.ai/v1/videos/generations") return json({ request_id: "vid-" + seen.length })
      if (p.startsWith("/api.x.ai/v1/videos/")) {
        const id = p.split("/").pop()
        polls[id] = (polls[id] ?? 0) + 1
        return polls[id] <= videoPolls
          ? json({ status: "pending", progress: 50 })
          : json({ status: "done", video: { url: "https://vidgen.x.ai/" + id + ".mp4", duration: 1 }, usage: { cost_in_usd_ticks: 200_000_000 } })
      }
      if (p.startsWith("/vidgen.x.ai/")) { response.writeHead(200, { "content-type": "video/mp4" }); return response.end(files.mp4) }
      if (p === "/api.openai.com/v1/images/generations") return json({ data: [{ b64_json: files.png.toString("base64") }] })
      json({ error: { message: "the fake has no " + request.method + " " + p } }, 404)
    })
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  base = `http://127.0.0.1:${server.address().port}`
  return { url: base, seen, close: () => server.close() }
}

/** A unit cube's corners, normals and triangles, each face wound so its outside faces its normal. */
function cube() {
  const faces = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]
  const positions = [], normals = [], indices = []
  for (const n of faces) {
    const [u, v] = n[0] ? [[0, 1, 0], [0, 0, 1]] : n[1] ? [[0, 0, 1], [1, 0, 0]] : [[1, 0, 0], [0, 1, 0]]
    const start = positions.length / 3
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) positions.push(0.5 * (n[k] + a * u[k] + b * v[k]))
      normals.push(...n)
    }
    // Wound so the outside faces the normal: u x v against n.
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const flip = cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0
    indices.push(...(flip ? [start, start + 2, start + 1, start, start + 3, start + 2] : [start, start + 1, start + 2, start, start + 2, start + 3]))
  }
  return { positions, normals, indices }
}

/** A glTF's JSON and its one binary chunk as a .glb file. */
function packGlb(gltf, bin) {
  bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)])
  gltf.buffers = [{ byteLength: bin.length }]
  let text = Buffer.from(JSON.stringify(gltf))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const chunk = (data, type) => { const head = Buffer.alloc(8); head.writeUInt32LE(data.length, 0); head.writeUInt32LE(type, 4); return Buffer.concat([head, data]) }
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8)
  return Buffer.concat([header, chunk(text, 0x4e4f534a), chunk(bin, 0x004e4942)])
}

const material = (color) => ({ pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.6 } })

/** A cube in one colour, with normals, so a viewer has something lit to show. Made here, not kept as a binary. */
export function makeGlb(color = [0.2, 0.75, 0.3, 1]) {
  const { positions, normals, indices } = cube()
  const pos = Buffer.from(new Float32Array(positions).buffer)
  const nor = Buffer.from(new Float32Array(normals).buffer)
  const idx = Buffer.from(new Uint16Array(indices).buffer)
  return packGlb({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [material(color)],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.length },
      { buffer: 0, byteOffset: pos.length, byteLength: nor.length },
      { buffer: 0, byteOffset: pos.length + nor.length, byteLength: idx.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: indices.length, type: "SCALAR" },
    ],
  }, Buffer.concat([pos, nor, idx]))
}

/**
 * The same cube with its mesh Draco-compressed (KHR_draco_mesh_compression, required), as Tripo and most
 * exporters send big models. Encoded with three.js's own Draco encoder, so a viewer can only show it by
 * decoding it - which needs the decoder files the app serves.
 */
export async function makeDracoGlb(color = [0.85, 0.2, 0.75, 1]) {
  const require = createRequire(import.meta.url)
  const encoderFile = require.resolve("three/examples/jsm/libs/draco/gltf/draco_encoder.js", { paths: [path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..")] })
  // A classic script, but three's package says "module": run it as the CommonJS it ends with.
  const holder = { exports: {} }
  new Function("module", "exports", "require", fs.readFileSync(encoderFile, "utf8"))(holder, holder.exports, createRequire(encoderFile))
  // Wrapped: an Emscripten module has its own then(), so resolving with it directly never settles.
  const { draco } = await new Promise((resolve) => { holder.exports({ onModuleLoaded: (m) => resolve({ draco: m }) }) })
  const { positions, normals, indices } = cube()
  const mesh = new draco.Mesh(), builder = new draco.MeshBuilder(), encoder = new draco.Encoder()
  builder.AddFacesToMesh(mesh, indices.length / 3, new Uint32Array(indices))
  const posId = builder.AddFloatAttributeToMesh(mesh, draco.POSITION, positions.length / 3, 3, new Float32Array(positions))
  const norId = builder.AddFloatAttributeToMesh(mesh, draco.NORMAL, normals.length / 3, 3, new Float32Array(normals))
  encoder.SetAttributeQuantization(draco.POSITION, 14)
  encoder.SetAttributeQuantization(draco.NORMAL, 10)
  const out = new draco.DracoInt8Array()
  const length = encoder.EncodeMeshToDracoBuffer(mesh, out)
  if (!(length > 0)) throw new Error("Draco encoding failed")
  const bytes = Buffer.alloc(length)
  for (let i = 0; i < length; i++) bytes[i] = out.GetValue(i) & 0xff
  for (const it of [out, encoder, builder, mesh]) draco.destroy(it)
  const vertices = positions.length / 3
  return packGlb({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    extensionsUsed: ["KHR_draco_mesh_compression"], extensionsRequired: ["KHR_draco_mesh_compression"],
    meshes: [{ primitives: [{
      attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0,
      extensions: { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: posId, NORMAL: norId } } },
    }] }],
    materials: [material(color)],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bytes.length }],
    accessors: [
      { componentType: 5126, count: vertices, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { componentType: 5126, count: vertices, type: "VEC3" },
      { componentType: 5123, count: indices.length, type: "SCALAR" },
    ],
  }, bytes)
}
