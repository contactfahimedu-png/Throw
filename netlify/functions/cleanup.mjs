import { getStore } from "@netlify/blobs";

export default async () => {
  const store = getStore({ name: "throw", consistency: "strong" });
  const { blobs } = await store.list();
  for (const { key } of blobs.filter(b => b.key.endsWith("/meta"))) {
    const meta = await store.get(key, { type: "json" });
    if (meta && meta.expires < Date.now()) {
      const prefix = key.slice(0, -4);
      for (const b of blobs.filter(b => b.key.startsWith(prefix))) await store.delete(b.key);
    }
  }
};

export const config = { schedule: "@daily" };
