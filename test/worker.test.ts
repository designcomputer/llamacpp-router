// The llama.cpp router's request code on the worker: the loaded-model fallback, which sends a request for a model the
// router has not loaded to the first model it has (router order), read live from the router's `/v1/models`.

import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, beforeEach, it } from "node:test";
import type { Model } from "@earendil-works/pi-ai";
import { effectiveModel } from "../worker.ts";

/** The stub router: one loaded preset, one unloaded, in that order. */
const MODELS = {
	data: [
		{ id: "Loaded-A", status: { value: "loaded" } },
		{ id: "Unloaded-B", status: { value: "unloaded" } },
	],
};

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
});
afterEach(async () => {
	await new Promise<void>((resolve) => stub.close(() => resolve()));
});

/** A minimal model of the router's API at `baseUrl`, with id `id`. */
function makeModel(id: string): Model<"openai-completions"> {
	return {
		id,
		name: id,
		api: "openai-completions",
		provider: "llamacpp-router",
		baseUrl,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
		maxTokens: 100,
	} as Model<"openai-completions">;
}

it("sends a request for an unloaded model to the first loaded one", async () => {
	const effective = await effectiveModel(makeModel("Unloaded-B"));
	assert.equal(effective.id, "Loaded-A");
});

it("keeps a model the router has loaded", async () => {
	const effective = await effectiveModel(makeModel("Loaded-A"));
	assert.equal(effective.id, "Loaded-A");
});

it("keeps the requested model when the router cannot be read", async () => {
	// A base that answers nothing: the read fails, so the request goes out for the model it was made for.
	const unreachable = makeModel("Unloaded-B");
	unreachable.baseUrl = `http://127.0.0.1:1`; // nothing listens here
	const effective = await effectiveModel(unreachable);
	assert.equal(effective.id, "Unloaded-B");
});
