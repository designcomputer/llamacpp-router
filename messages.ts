// The plugin's texts people read: its kind's title and the words of its failed model list.

import { llamacppRouterPlugin } from "./plugin.ts";

export const messages = llamacppRouterPlugin.messages({
	en: {
		kindTitle: "llama.cpp router",
		address: "Router address",
		apiKey: "API key (optional)",
		apiKeyPlaceholder: "Any key for a local router",
		anyKeyHint: "A local router accepts any key; leave this blank to send no key.",
		checkAddress: "Enter an http(s) router address",
		modelsUnlisted: "The router's models could not be read",
	},
	de: {
		kindTitle: "llama.cpp-Router",
		address: "Router-Adresse",
		apiKey: "API-Schlüssel (optional)",
		apiKeyPlaceholder: "Beliebiger Schlüssel für einen lokalen Router",
		anyKeyHint: "Ein lokaler Router akzeptiert jeden Schlüssel; leer lassen, um keinen Schlüssel zu senden.",
		checkAddress: "eine http(s)-Router-Adresse eingeben",
		modelsUnlisted: "Die Modelle des Routers konnten nicht gelesen werden",
	},
});
