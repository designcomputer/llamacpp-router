// The router kind's page registration. Without this facet Pi Roam knows the kind on the server, but the
// person-facing Make form has no page to offer, so requests for it show “Not available”.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { NeurologyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { RouterKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { RouterMake } from "./router-make.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RouterKind, {
		title: messages.message("kindTitle"),
		icon: NeurologyIcon,
		views: [],
		configuration: true,
		make: { component: RouterMake },
	});
	self.contribute(Translations, messages.translations);
});
