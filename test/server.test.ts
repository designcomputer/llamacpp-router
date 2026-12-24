// The llama.cpp router kind on the server: its presets, listed live from a stub router's `/v1/models`, with the
// unloaded ones marked by what a session set to them runs on (the first loaded model, router order).

import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { RouterKind } from "../contract.ts";
import { llamacppRouterPlugin } from "../plugin.ts";
import routerServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The stub router's `/v1/models`: one loaded preset, one unloaded. */
const MODELS = {
	data: [
		{
			id: "Loaded-A",
			status: { value: "loaded" },
			context_length: 100,
			architecture: { input_modalities: ["text", "image"] },
		},
		{
			id: "Unloaded-B",
			status: { value: "unloaded" },
			context_length: 200,
			architecture: { input_modalities: ["text"] },
		},
	],
};

let k: KindServer<typeof RouterKind>;
let stub: http.Server;
let baseUrl: string;

beforeEach(async () => {
	stub = http.createServer((req, res) => {
		if (req.url === "/v1/models" || req.url === "/models") {
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify(MODELS));
			return;
		}
		res.writeHead(404, { "Content-Type": "application/json" });
		res.end("{}");
	});
	await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
	baseUrl = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
	k = await kindServer({ name: llamacppRouterPlugin.name, root: ROOT, server: routerServer }, RouterKind, context);
});
afterEach(async () => {
	await k.close();
	await new Promise<void>((resolve) => stub.close(() => resolve()));
});

it("lists the router's presets, marking the unloaded ones with what they run on", async () => {
	const reader = await k.person("Ann");
	const router = await k.thingIn(k.pi, "Router", { baseUrl, apiKey: "x" });
	await k.holding(reader, k.pi, router, async (ref, ctx) => {
		const models = ref.models;
		await until(models, (list) => list.rows.length === 2, within("the models", ctx));
		const byId = new Map<string, string>(models.value.rows.map((row) => [String(row.model), row.name]));
		assert.equal(byId.get("Loaded-A"), "Loaded-A");
		assert.equal(byId.get("Unloaded-B"), "Unloaded-B (not loaded — runs as Loaded-A)");
	});
});

it("shows the router signed in with its models listed, and a refreshed time once the poll lands", async () => {
	const maker = await k.person("Maker");
	const router = await k.thingIn(k.pi, "Router", { baseUrl, apiKey: "x" });
	await k.holding(maker, k.pi, router, async (ref, ctx) => {
		assert.equal(ref.info.value.status, "signedIn");
		assert.deepEqual(ref.info.value.catalog, { kind: "listed" });
		// The background poll (the thing going live) refreshes the list and its time.
		await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("the refresh's time", ctx));
	});
});
