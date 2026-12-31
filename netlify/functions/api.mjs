import { getStore } from "@netlify/blobs";

const CHUNK = 4 * 1024 * 1024, MAX = 200 * 1024 * 1024, TTL = 24 * 3600 * 1000;
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const json = (d, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const fail = (error, status = 400) => json({ error }, status);
const parts = size => Math.max(1, Math.ceil(size / CHUNK));

export default async (req) => {
  const url = new URL(req.url), q = url.searchParams;
  const action = url.pathname.split("/").pop();
  const store = getStore({ name: "throw", consistency: "strong" });

  if (action === "new" && req.method === "POST") {
    const { files } = await req.json().catch(() => ({}));
    if (!Array.isArray(files) || !files.length || files.length > 20) return fail("Choose 1 to 20 files.");
    if (!files.every(f => typeof f.name === "string" && Number.isInteger(f.size) && f.size >= 0)) return fail("Invalid file list.");
    if (files.reduce((n, f) => n + f.size, 0) > MAX) return fail("Total size must be 200 MB or less.");
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(b => ABC[b % 32]).join("");
    const token = crypto.randomUUID();
    await store.setJSON(`${code}/meta`, {
      token, ready: false, expires: Date.now() + TTL,
      files: files.map(f => ({ name: f.name.slice(0, 200), size: f.size }))
    });
    return json({ code, token, chunk: CHUNK });
  }

  const code = (q.get("code") || "").toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(code)) return fail("Enter a valid 8-character code.");
  const meta = await store.get(`${code}/meta`, { type: "json" });
  if (!meta || meta.expires < Date.now()) return fail("These files do not exist or have expired.", 404);
  const owner = req.headers.get("x-token") === meta.token;
  const f = Number(q.get("f")), i = Number(q.get("i"));
  const file = meta.files[f];
  const validPart = file && Number.isInteger(i) && i >= 0 && i < parts(file.size);

  if (action === "chunk" && req.method === "PUT") {
    if (!owner || meta.ready || !validPart) return fail("Upload not allowed.", 403);
    const body = await req.arrayBuffer();
    if (body.byteLength !== Math.min(CHUNK, file.size - i * CHUNK)) return fail("Upload was incomplete.");
    await store.set(`${code}/${f}/${i}`, body);
    return json({ ok: true });
  }

  if (action === "done" && req.method === "POST") {
    if (!owner) return fail("Upload not allowed.", 403);
    const { blobs } = await store.list({ prefix: `${code}/` });
    const expected = meta.files.reduce((n, x) => n + parts(x.size), 1);
    if (blobs.length !== expected) return fail("Some parts are missing. Try again.");
    await store.setJSON(`${code}/meta`, { ...meta, ready: true });
    return json({ ok: true });
  }

  if (!meta.ready) return fail("These files are not ready yet.", 404);
  if (action === "share") return json({ files: meta.files, chunk: CHUNK, expires: meta.expires });
  if (action === "chunk" && validPart) {
    const data = await store.get(`${code}/${f}/${i}`, { type: "arrayBuffer" });
    if (data) return new Response(data, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
  }
  return fail("Not found.", 404);
};

export const config = { path: "/api/:action" };
