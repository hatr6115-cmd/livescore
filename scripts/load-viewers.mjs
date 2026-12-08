const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const match = process.env.MATCH ?? "load-test-match";
const clients = Number(process.env.CLIENTS ?? 200);
const rounds = Number(process.env.ROUNDS ?? 5);

const viewers = Array.from({ length: clients }, (_, index) => `load-viewer-${index.toString().padStart(4, "0")}`);
const timings = [];
let failures = 0;

async function request(url, init) {
  const started = performance.now();
  try {
    const response = await fetch(url, init);
    const elapsed = performance.now() - started;
    timings.push(elapsed);
    if (!response.ok) failures += 1;
    return response;
  } catch {
    timings.push(performance.now() - started);
    failures += 1;
    return null;
  }
}

for (let round = 0; round < rounds; round += 1) {
  const started = performance.now();
  await Promise.all(
    viewers.map((viewer) =>
      request(`${baseUrl}/api/viewers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ match, viewer }),
      }),
    ),
  );
  const countResponse = await request(
    `${baseUrl}/api/viewers?match=${encodeURIComponent(match)}`,
  );
  const countBody = countResponse ? await countResponse.json().catch(() => ({})) : {};
  console.log(
    JSON.stringify({
      round: round + 1,
      clients,
      durationMs: Math.round(performance.now() - started),
      count: countBody.count ?? null,
    }),
  );
}

await Promise.all(
  viewers.map((viewer) =>
    request(
      `${baseUrl}/api/viewers?match=${encodeURIComponent(match)}&viewer=${encodeURIComponent(viewer)}`,
      { method: "DELETE" },
    ),
  ),
);

const sorted = [...timings].sort((a, b) => a - b);
const percentile = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
console.log(
  JSON.stringify({
    summary: true,
    totalRequests: timings.length,
    failures,
    p50Ms: Math.round(percentile(0.5)),
    p95Ms: Math.round(percentile(0.95)),
    maxMs: Math.round(sorted.at(-1) ?? 0),
  }),
);

if (failures > 0) process.exitCode = 1;
