import View from './common/view';
import { createAnnotationSelectionHandler } from './common/annotation-selection-handler.mjs';

var port;

function sendToPort(handlerName, message) {
	const obj = {
		handlerName: handlerName,
		message: message,
	};
	port.postMessage(JSON.stringify(obj));
}

// The app hands over its port once, as soon as the page has loaded, before any view (and
// so any document frame) exists. Later 'initPort' messages, from whatever sender, would
// take the app's channel away (every event then goes to the new port, or nowhere), so
// only the first one that carries a port counts. Document frames can't run scripts today
// (DOMView's CSP), so this is defence in depth
onmessage = function (e) {
	if (e.data == 'initPort' && !port && e.ports && e.ports[0]) {
		port = e.ports[0];
		// Notify when iframe and port are loaded
		postMessage('onInitialized');
	}
};

function postMessage(event, params = {}) {
	sendToPort("textHandler", { event, params });
}

function log(data) {
	sendToPort("logHandler", data);
}

// Saves made while stepping through the undo history are reported as such, so that the client can
// refresh what it shows for the annotations they changed
let replayingHistory = false;

function replayHistory(callback) {
	replayingHistory = true;
	try {
		callback();
	}
	finally {
		replayingHistory = false;
	}
}

function base64ToBytes(base64) {
	const text = atob(base64);
	const length = text.length;
	const bytes = new Uint8Array(length);
	for (let i = 0; i < length; i++) {
		bytes[i] = text.charCodeAt(i);
	}
	return bytes;
}

function decodeBase64(base64) {
	const decoder = new TextDecoder();
	return decoder.decode(base64ToBytes(base64));
}

window.createView = (encodedOptions) => {
	const options = JSON.parse(decodeBase64(encodedOptions));
	log("Create " + options.type + " view");
	log("Loaded " + options.annotations.length + " annotations");
	let handleAnnotationSelection = createAnnotationSelectionHandler({
		select: ids => window._view.selectAnnotations(ids),
		notify: (ids, selectionOptions) => {
			postMessage('onSelectAnnotations', { ids, ...selectionOptions });
		},
		defer: callback => requestAnimationFrame(callback),
		getSelectedIDs: () => window._view.getSelectedAnnotationIDs(),
	});

	// Standalone Reading Mode ('sdt') displays only the SDT pack and has no file URL
	let url = options.url ? new URL(options.url).toString() : undefined;
	delete options.url;
	window._view = new View({
		...options,
		platform: 'android',
		container: document.getElementById('view'),
		penActive: false,
		data: { url },
		onInitialized: () => {
			postMessage('onViewContentInitialized');
		},
		// Standalone Reading Mode only, when the SDT pack couldn't be displayed
		onInitializeFailed: () => {
			postMessage('onViewContentInitializeFailed');
		},
		// Standalone Reading Mode figure crops. Reply with setPageRegionImages.
		onRequestPageRegionImages: ({ requestID, pageIndex, rects, scale }) => {
			postMessage('onRequestPageRegionImages', { requestID, pageIndex, rects, scale });
		},
		onSaveAnnotations: (annotations) => {
			postMessage('onSaveAnnotations', { annotations, history: replayingHistory });

			// Select a just-created note annotation. Match by dateCreated to avoid
			// re-selecting an existing note whose pending edit landed in the same batch.
			// Skip while a text annotation is being inline-edited — stealing the selection
			// here would delete the still-empty annotation under the focused editor
			let newNote = annotations.find(x => x.type === 'note' && x.dateCreated === x.dateModified);
			if (newNote && !window._view.getFocusedTextAnnotationID()) {
				window._view.selectAnnotations([newNote.id]);
			}
		},
		onChangeUndoHistory: ({ undoSteps, redoSteps }) => {
			postMessage('onChangeUndoHistory', { canUndo: undoSteps.length > 0, canRedo: redoSteps.length > 0 });
		},
		onSetOutline: (outline) => {
			postMessage('onSetOutline', { outline });
		},
		onRequestPassword: () => {
			postMessage('onRequestPassword');
		},
		onInitThumbnails: (thumbnails) => {
			postMessage('onInitThumbnails', { thumbnails });
		},
		onRenderThumbnail: (thumbnail) => {
			postMessage('onRenderThumbnail', { thumbnail });
		},
		onRenderAnnotationImage: ({ id, image }) => {
			postMessage('onRenderAnnotationImage', { id, image });
		},
		onSetPageLabels: (pageLabels) => {
			postMessage('onSetPageLabels', { pageLabels });
		},
		onDeleteAnnotations: (ids) => {
			if (ids.length) {
				postMessage('onDeleteAnnotations', { ids });
			}
		},
		onSelectAnnotations: (ids, _event, options = {}) => {
			handleAnnotationSelection(ids, options);
		},
		onSetSelectionPopup: (params) => {
			postMessage('onSetSelectionPopup', params);
		},
		// PDF: {rect, position, annotation} where a long press away from text was held:
		// the host offers a note (annotation, for addAnnotation), text (position, for
		// addTextAt) or a drawing there
		onSetPagePopup: (params) => {
			postMessage('onSetPagePopup', params);
		},
		onSetAnnotationPopup: (params) => {
			postMessage('onSetAnnotationPopup', params);
		},
		onOpenLink: (url) => {
			postMessage('onOpenLink', { url });
		},
		onFindResult: (result) => {
			postMessage('onFindResult', result);
		},
		onChangeViewState: (state) => {
			postMessage('onChangeViewState', { state });
		},
		onChangeViewStats: (stats) => {
			postMessage('onChangeViewStats', { stats });
		},
		onBackdropTap: () => {
			postMessage('onBackdropTap');
		},
		onEdgePageTurnTap: () => {
			postMessage('onEdgePageTurnTap');
		}
	});
};

window.setContainerInsets = (options) => {
	log("Set container insets: " + JSON.stringify(options));
	const style = document.documentElement.style;
	style.setProperty('--safe-area-inset-top', (options.top || 0) + 'px');
	style.setProperty('--safe-area-inset-right', (options.right || 0) + 'px');
	style.setProperty('--safe-area-inset-bottom', (options.bottom || 0) + 'px');
	style.setProperty('--safe-area-inset-left', (options.left || 0) + 'px');
};

// PDF: {top, bottom}, CSS px of the page the app's bars cover while shown. Unlike
// setContainerInsets, the view keeps its size: the pages get room before the first and
// after the last
window.setContentInsets = (options) => {
	log("Set content insets: " + JSON.stringify(options));
	window._view?.setContentInsets(options);
};

// EPUB: 'paginated' or 'scrolled'. The view keeps the reading position
window.setFlowMode = (options) => {
	log("Set flow mode: " + options.mode);
	window._view?.setFlowMode(options.mode);
};

window.setTool = (options) => {
	log("Set tool: " + options.type + "; color: " + options.color);
	window._view.setTool(options);
};

window.clearTool = () => {
	log("Clear tool");
	window._view.setTool();
};

window.finishTextAnnotationEditing = () => {
	return window._view?.finishTextAnnotationEditing() || false;
};

// Clears the text selection, e.g. after the host made an annotation from it with the
// selection popup (as the desktop's highlight/underline shortcuts do)
window.clearSelection = () => {
	window._view?.clearSelection();
};

// The selection popup's Note: a note on the selection's paragraph (EPUB, snapshot) or
// over the selected word (PDF), in options.color. It comes back through onSaveAnnotations
// as a new note, selected
window.addNoteToSelection = (options) => {
	log("Add note to selection");
	window._view?.addNoteToSelection(options?.color);
};

// The page popup's Text: a text annotation at options.position's point (PDF), in
// options.color, its inline editor focused
window.addTextAt = (options) => {
	log("Add text");
	window._view?.addTextAt(options.position, options?.color, options?.size);
};

// Memory pressure (Android's onTrimMemory): keep only what's on screen. No visible effect
window.trimMemory = () => {
	log("Trim memory");
	window._view?.trimMemory();
};

// The app went to the background (true) or came back (false). While suspended, a PDF
// view holds no rendered pages; on return the visible ones render again
window.setSuspended = (suspended) => {
	log("Set suspended: " + suspended);
	window._view?.setSuspended(!!suspended);
};

window.addAnnotation = (options) => {
	const annotation = JSON.parse(decodeBase64(options.annotation));
	log("Add annotation: " + annotation.type);
	window._view.addAnnotation(annotation);
};

// Edits properties of an existing annotation (e.g. color), so that the change gets into the undo history
window.editAnnotation = (options) => {
	const annotation = JSON.parse(decodeBase64(options.annotation));
	log("Edit annotation: " + JSON.stringify(annotation));
	try {
		window._view.updateAnnotations([annotation]);
	}
	catch (error) {
		log("Could not edit annotation: " + error);
	}
};

window.deleteAnnotations = (options) => {
	const ids = JSON.parse(decodeBase64(options.ids));
	log("Delete annotations: " + JSON.stringify(ids));
	window._view.deleteAnnotations(ids);
};

window.undo = () => {
	log("Undo");
	replayHistory(() => window._view.undo());
	// The view drops its selection on undo without notifying, so let the client know
	postMessage('onSelectAnnotations', { ids: [] });
};

window.redo = () => {
	log("Redo");
	replayHistory(() => window._view.redo());
	postMessage('onSelectAnnotations', { ids: [] });
};

window.updateAnnotations = (options) => {
	const deletions = JSON.parse(decodeBase64(options.deletions));
	const insertions = JSON.parse(decodeBase64(options.insertions));
	const modifications = JSON.parse(decodeBase64(options.modifications));

	if (deletions.length > 0) {
		log("Delete: " + JSON.stringify(deletions));
		window._view.unsetAnnotations(deletions);
	}
	let updates = [...insertions, ...modifications];
	if (updates.length > 0) {
		log("Add/Update: " + JSON.stringify(updates));
		window._view.setAnnotations(updates);
	}
};

window.search = (options) => {
	const term = decodeBase64(options.term);
	log("Search document: " + term);
	window._view.find({ query: term, highlightAll: true, caseSensitive: false, entireWord: false });
};

window.select = (options) => {
	log("Select: " + options.key);
	window._view.selectAnnotations([options.key]);
	if (options.centerInDocument !== false) {
		window._view.navigate({ annotationID: options.key });
	}
};

window.navigate = (options) => {
	const decodedLocation = JSON.parse(decodeBase64(options.location));
	log("Show location: " + JSON.stringify(decodedLocation));
	window._view.navigate(decodedLocation);
};

window.navigateBack = () => {
	log("Navigate back");
	window._view.navigateBack();
};

window.navigateForward = () => {
	log("Navigate forward");
	window._view.navigateForward();
};

window.beginNavigation = () => {
	log("Begin navigation");
	window._view.beginNavigation();
};

window.endNavigation = () => {
	log("End navigation");
	window._view.endNavigation();
};

window.setSDTPack = (options) => {
	log("Set SDT pack: v" + options.packVersion + " schema " + options.schemaMajorVersion);
	window._view.setSDTPack({
		bytes: base64ToBytes(options.bytes),
		packVersion: options.packVersion,
		schemaMajorVersion: options.schemaMajorVersion,
	});
};

window.setAppearance = (options) => {
	log("Set appearance: lineHeight=" + options.lineHeight + "; pageWidth=" + options.pageWidth);
	window._view.setAppearance(options);
};

window.sdtAnchorToPosition = async (options) => {
	const anchor = JSON.parse(decodeBase64(options.anchor));
	const position = await window._view.sdtAnchorToPosition(anchor);
	postMessage('onSDTPosition', { requestID: options.requestID, position });
};

// Enables/disables Reading Mode, which displays the document's structured text as reflowable HTML over the base view.
// Requires the SDT pack. Responds with whether Reading Mode is actually enabled afterwards (false if the SDT is
// unavailable). Only highlight, underline, and note tools work in Reading Mode; others fall back to the pointer tool.
window.setReadingModeEnabled = async (options) => {
	log("Set Reading Mode enabled: " + options.enabled);
	try {
		await window._view.setReadingModeEnabled(options.enabled);
	}
	catch (error) {
		log("Reading Mode unavailable: " + error);
	}
	postMessage('onReadingModeEnabled', { requestID: options.requestID, enabled: window._view.readingModeEnabled });
};

// Standalone Reading Mode: answers onRequestPageRegionImages with one image data URL per requested rect, in the same
// order ('' for a rect that couldn't be rendered). Rects are in PDF page coordinates; render at `scale` pixels per point.
window.setPageRegionImages = (options) => {
	log("Set page region images: " + options.requestID);
	window._view.setPageRegionImages(options.requestID, options.images);
};

window.createAnnotationFromSDT = async (options) => {
	const params = JSON.parse(decodeBase64(options.params));
	log("Create annotation from SDT: " + params.type);
	const annotation = await window._view.createAnnotationFromSDT(params);
	postMessage('onCreateAnnotationFromSDT', { requestID: options.requestID, annotation });
};

window.getReadAloudSegments = async (options) => {
	log("Get Read Aloud segments: " + options.granularity);
	const segments = await window._view.getReadAloudSegments(options.granularity);
	postMessage('onReadAloudSegments', { requestID: options.requestID, segments });
};

window.setReadAloudAnnotation = async (options) => {
	const params = JSON.parse(decodeBase64(options.params));
	log("Set Read Aloud annotation: " + params.type);
	const annotation = await window._view.setReadAloudAnnotation(params);
	postMessage('onReadAloudAnnotation', { requestID: options.requestID, annotation });
};

window.setPageLabels = (options) => {
	const pageLabels = JSON.parse(decodeBase64(options.pageLabels));
	log("Set page labels: " + JSON.stringify(pageLabels));
	window._view.setPageLabels(pageLabels);
};

window.renderThumbnails = (pageIndexes, options) => {
	log("Render thumbnails: " + JSON.stringify(pageIndexes));
	window._view.renderThumbnails(pageIndexes, options);
};

window.renderAnnotationImages = (ids) => {
	log("Render annotation images: " + JSON.stringify(ids));
	window._view.renderAnnotationImages(ids);
};

window.enterPassword = (options) => {
	const password = decodeBase64(options.password);
	log("Enter password");
	window._view.enterPassword(password);
};
