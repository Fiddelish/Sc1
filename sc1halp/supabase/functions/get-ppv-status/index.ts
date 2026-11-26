import { adminClient, json, options } from "../_shared/index.ts";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return options(request);
  if (request.method !== "POST") return json(request, { error: "Method not allowed." }, 405);

  const path = Deno.env.get("PPV_MEDIA_PATH")?.trim();
  if (!path) return json(request, { available: false });

  const segments = path.split("/");
  const filename = segments.pop()!;
  try {
    const bucket = adminClient().storage.from(Deno.env.get("PPV_STORAGE_BUCKET") || "sc1-ppv");
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await bucket.list(segments.join("/"), {
        search: filename,
        limit,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;
      if (data.some((item) => item.name === filename && item.id)) return json(request, { available: true });
      if (data.length < limit) return json(request, { available: false });
    }
  } catch (_) {
    return json(request, { error: "Could not check PPV availability." }, 503);
  }
});
