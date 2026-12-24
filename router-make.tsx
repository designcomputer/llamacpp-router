// The router kind's Make form: its OpenAI-compatible address and, optionally, a key.
// A local router accepts any key, so an empty key is valid and sends no credential.

import type { InputOf } from "@earendil-works/pi-roam/v1";
import { InputRow, type MakeProps, RowList, RowNote, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { RouterKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The router's address and key, with the same HTTP(S) check as the server expects. */
export function RouterMake({ onState, blocked, prefill }: MakeProps<InputOf<typeof RouterKind>>) {
	const { t } = useMessages(messages);
	const [baseUrl, setBaseUrl] = useState(prefill?.baseUrl ?? "");
	const [apiKey, setApiKey] = useState(prefill?.apiKey ?? "");
	const address = baseUrl.trim();
	let host: string | undefined;
	try {
		const url = new URL(address);
		if ((url.protocol === "http:" || url.protocol === "https:") && url.host !== "") host = url.host;
	} catch {
		// The missing line below explains the invalid address.
	}
	useMakeState(onState, () => {
		if (host === undefined) return { kind: "missing", line: t("checkAddress") };
		return {
			kind: "ready",
			input: { baseUrl: address, ...(apiKey === "" ? {} : { apiKey }) },
			name: host,
		};
	}, [address, apiKey, host, t]);
	return (
		<div data-llamacpp-router-make={blocked ? "blocked" : ""} inert={blocked}>
			<RowList>
				<InputRow label={t("address")} onChange={setBaseUrl} placeholder="http://sriserver:8081" value={baseUrl} />
				<InputRow label={t("apiKey")} onChange={setApiKey} placeholder={t("apiKeyPlaceholder")} value={apiKey} />
			</RowList>
			<RowNote>{t("anyKeyHint")}</RowNote>
		</div>
	);
}
