// <link> relations that ask the browser to reach a server before (or without) a request:
// preconnect opens a TCP/TLS connection, dns-prefetch resolves a name, the others fetch.
// Neither the frame's CSP nor the host's request interception (Android's
// shouldInterceptRequest) sees a preconnect or a DNS lookup: on an Android WebView in an
// app with network access, a snapshot's <link rel="preconnect" href="https://fonts.gstatic.com">
// connects to that host when the snapshot is opened. They never change what is drawn.
const RESOURCE_HINT_RE = /(^|\s)(dns-prefetch|preconnect|prefetch|preload|modulepreload|prerender)(\s|$)/i;

export function isResourceHint(rel: string | null | undefined): boolean {
	return !!rel && RESOURCE_HINT_RE.test(rel);
}

/**
 * Removes the resource-hint <link>s under [root] (a document parsed for display, not yet
 * in a live frame: once inserted, a hint has already been acted on).
 */
export function removeResourceHints(root: ParentNode): void {
	for (let link of Array.from(root.querySelectorAll('link[rel]'))) {
		if (isResourceHint(link.getAttribute('rel'))) {
			link.remove();
		}
	}
}
