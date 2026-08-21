/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ActiveLineMarker } from './activeLineMarker';
import { onceDocumentLoaded } from './events';
import { createPosterForVsCode } from './messaging';
import { getEditorLineNumberForPageOffset, getElementsForSourceLine, getElementsForSourceLineRange, getLineElementForFragment, scrollToRevealSourceLine } from './scroll-sync';
import { SettingsManager, getData, getRawData } from './settings';
import throttle = require('lodash.throttle');
import morphdom from 'morphdom';
import type { MarkdownPreviewChangeIndicator, MarkdownPreviewInnerChange, MarkdownPreviewLineChanges, ToWebviewMessage } from '../types/previewMessaging';
const logger = new VsCodeOutputLogger();
import { isOfScheme, Schemes } from '../src/util/schemes';
import { DiffScrollSyncManager } from './diffScrollSync';

let scrollDisabledCount = 0;
let scrollDisabledTimer: number | undefined;

const marker = new ActiveLineMarker();
const settings = new SettingsManager();

let documentVersion = 0;
let documentResource = settings.settings.source;
let lineChanges = settings.settings.lineChanges;

const vscode = acquireVsCodeApi();

const onDiffScroll = (mappedLine: number) => {
	logger.debug(`>>> Entering onDiffScroll(mappedLine=${mappedLine})`);
	scrollDisabledCount = 1;
	if (scrollDisabledTimer) {
		clearTimeout(scrollDisabledTimer);
	}
	scrollDisabledTimer = window.setTimeout(() => { scrollDisabledCount = 0; }, 100);
	doAfterImagesLoaded(() => scrollToRevealSourceLine(mappedLine, documentVersion, settings));
	logger.debug(`onDiffScroll(mappedLine=${mappedLine}): scrollDisabledTimer → ${scrollDisabledTimer}`);
};
const diffScrollSyncManager = settings.settings.diffScrollSync
	? new DiffScrollSyncManager(settings.settings.diffScrollSync, onDiffScroll)
	: undefined;

interface State {
	scrollProgress?: number;
	resource?: string;
	line?: number;
	fragment?: string;
}

const originalState: State = vscode.getState() ?? {};
const state: State = {
	...originalState,
	...getData<Partial<State>>('data-state')
};

const hasStartingLine = typeof settings.settings.line === 'number' && !isNaN(settings.settings.line);
if (typeof originalState.scrollProgress !== 'undefined'
	&& (originalState?.resource !== state.resource || (hasStartingLine && originalState.line !== settings.settings.line))) {
	state.scrollProgress = undefined;
}

// Make sure to sync VS Code state here
vscode.setState(state);

const messaging = createPosterForVsCode(vscode, settings);

window.cspAlerter.setPoster(messaging);
window.styleLoadingMonitor.setPoster(messaging);


function doAfterImagesLoaded(cb: () => void) {
	const imgElements = document.getElementsByTagName('img');
	logger.debug(`doAfterImagesLoaded(cb=${cb}): imgElements → ${imgElements}`);
	if (imgElements.length > 0) {
		const ps = Array.from(imgElements, e => {
			if (e.complete) {
				return Promise.resolve();
			} else {
				return new Promise<void>((resolve) => {
					e.addEventListener('load', () => resolve());
					e.addEventListener('error', () => resolve());
				});
			}
		});
		Promise.all(ps).then(() => setTimeout(cb, 0));
	} else {
		setTimeout(cb, 0);
	}
}

onceDocumentLoaded(() => {
	// Load initial html
	const htmlParser = new DOMParser();
	const markDownHtml = htmlParser.parseFromString(
		getRawData('data-initial-md-content'),
		'text/html'
	);

	const newElements = [...markDownHtml.body.children];
	document.body.append(...newElements);
	for (const el of newElements) {
		if (el instanceof HTMLElement) {
			domEval(el);
		}
	}

	// Restore
	const scrollProgress = state.scrollProgress;
	addImageContexts();
	addCodeBlockCopyButtons();
	applyLineChanges(lineChanges);
	if (typeof scrollProgress === 'number' && !settings.settings.fragment) {
		doAfterImagesLoaded(() => {
			scrollDisabledCount = 1;
			if (scrollDisabledTimer) { clearTimeout(scrollDisabledTimer); }
			scrollDisabledTimer = window.setTimeout(() => { scrollDisabledCount = 0; }, 200);
			// Always set scroll of at least 1 to prevent VS Code's webview code from auto scrolling us
			const scrollToY = Math.max(1, scrollProgress * document.body.clientHeight);
			window.scrollTo(0, scrollToY);
		});
		return;
	}

	if (settings.settings.scrollPreviewWithEditor) {
		doAfterImagesLoaded(() => {
			// Try to scroll to fragment if available
			if (settings.settings.fragment) {
				let fragment: string;
				try {
					fragment = encodeURIComponent(settings.settings.fragment);
				} catch {
					fragment = settings.settings.fragment;
				}
				state.fragment = undefined;
				vscode.setState(state);

				const element = getLineElementForFragment(fragment, documentVersion);
				if (element) {
					scrollDisabledCount = 1;
					if (scrollDisabledTimer) { clearTimeout(scrollDisabledTimer); }
					scrollDisabledTimer = window.setTimeout(() => { scrollDisabledCount = 0; }, 200);
					scrollToRevealSourceLine(element.line, documentVersion, settings);
				}
			} else {
				if (!isNaN(settings.settings.line!)) {
					scrollDisabledCount = 1;
					if (scrollDisabledTimer) { clearTimeout(scrollDisabledTimer); }
					scrollDisabledTimer = window.setTimeout(() => { scrollDisabledCount = 0; }, 200);
					scrollToRevealSourceLine(settings.settings.line!, documentVersion, settings);
				}
			}
		});
	}

	if (typeof settings.settings.selectedLine === 'number') {
		marker.onDidChangeTextEditorSelection(settings.settings.selectedLine, documentVersion);
	}
});

const onUpdateView = (() => {
	const doScroll = throttle((line: number) => {
		scrollDisabledCount = 1;
		if (scrollDisabledTimer) {
			clearTimeout(scrollDisabledTimer);
		}
		scrollDisabledTimer = window.setTimeout(() => {
			scrollDisabledCount = 0;
		}, 50);
		doAfterImagesLoaded(() => scrollToRevealSourceLine(line, documentVersion, settings));
	}, 50);

	return (line: number) => {
		if (!isNaN(line)) {
			state.line = line;

			doScroll(line);
		}
	};
})();

window.addEventListener('resize', () => {
	scrollDisabledCount = 1;
	if (scrollDisabledTimer) { clearTimeout(scrollDisabledTimer); }
	scrollDisabledTimer = window.setTimeout(() => { scrollDisabledCount = 0; }, 200);
	updateScrollProgress();
}, true);

function addImageContexts() {
	logger.debug('>>> Entering addImageContexts()');
	const images = document.getElementsByTagName('img');
	let idNumber = 0;
	logger.debug(`addImageContexts(): images → ${images}`);
	for (const img of images) {
		img.id = 'image-' + idNumber;
		idNumber += 1;
		const imageSource = img.getAttribute('data-src');
		logger.debug(`addImageContexts(): imageSource → ${imageSource}`);
		const isLocalFile = imageSource && !(isOfScheme(Schemes.http, imageSource) || isOfScheme(Schemes.https, imageSource));
		logger.debug(`addImageContexts(): isLocalFile → ${isLocalFile}`);
		const webviewSection = isLocalFile ? 'localImage' : 'image';
		img.setAttribute('data-vscode-context', JSON.stringify({ webviewSection, id: img.id, 'preventDefaultContextMenuItems': true, resource: documentResource, imageSource }));
		logger.debug(`addImageContexts(): webviewSection → ${webviewSection}`);
	}
}

function createCopyIcon(): SVGElement {
	logger.debug('>>> Entering createCopyIcon()');
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	logger.debug(`createCopyIcon(): svg → ${svg}`);
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	svg.setAttribute('width', '16');
	svg.setAttribute('height', '16');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('fill', 'none');
	const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
	logger.debug(`createCopyIcon(): path1 → ${path1}`);
	path1.setAttribute('d', 'M4 4H2V14H11V12H4V4Z');
	path1.setAttribute('fill', 'currentColor');
	const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
	logger.debug(`createCopyIcon(): path2 → ${path2}`);
	path2.setAttribute('fill-rule', 'evenodd');
	path2.setAttribute('clip-rule', 'evenodd');
	path2.setAttribute('d', 'M5 2H14V11H5V2ZM6 3H13V10H6V3Z');
	path2.setAttribute('fill', 'currentColor');
	svg.appendChild(path1);
	svg.appendChild(path2);
	logger.debug('<<< Exiting createCopyIcon()');
	return svg;
}

function createCheckIcon(): SVGElement {
	logger.debug('>>> Entering createCheckIcon()');
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	logger.debug(`createCheckIcon(): svg → ${svg}`);
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	svg.setAttribute('width', '16');
	svg.setAttribute('height', '16');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('fill', 'none');
	const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
	logger.debug(`createCheckIcon(): path → ${path}`);
	path.setAttribute('d', 'M6.27 10.87L3.63 8.23L2.56 9.3L6.27 13.01L14.07 5.21L13 4.14L6.27 10.87Z');
	path.setAttribute('fill', 'currentColor');
	svg.appendChild(path);
	logger.debug('<<< Exiting createCheckIcon()');
	return svg;
}

function addCodeBlockCopyButtons() {
	logger.debug('>>> Entering addCodeBlockCopyButtons()');
	const codeBlocks = document.querySelectorAll('pre > code');
	for (const code of codeBlocks) {
		logger.debug(`addCodeBlockCopyButtons(): codeBlocks → ${codeBlocks}`);
		const pre = code.parentElement!;

		// Inject copy button if not already present
		if (!pre.querySelector('.code-block-copy-button')) {
			const button = document.createElement('button');
			logger.debug(`addCodeBlockCopyButtons(): button → ${button}`);
			button.className = 'code-block-copy-button';
			button.setAttribute('aria-label', 'Copy code block');
			logger.debug(`addCodeBlockCopyButtons(): button.className → ${button.className}`);
			button.appendChild(createCopyIcon());
			button.addEventListener('click', async (e) => {
				e.preventDefault();
				e.stopPropagation();
				const text = code.textContent ?? '';
				try {
					await navigator.clipboard.writeText(text);
					button.replaceChildren(createCheckIcon());
					button.classList.add('copied');
					setTimeout(() => {
						button.replaceChildren(createCopyIcon());
						button.classList.remove('copied');
					}, 2000);
				} catch {
					logger.error('Exception in addCodeBlockCopyButtons()');
					const selection = window.getSelection();
					if (selection) {
						selection.removeAllRanges();
						const range = document.createRange();
						range.selectNodeContents(code);
						selection.addRange(range);
						document.execCommand('copy');
						selection.removeAllRanges();
					}
				}
			});
			pre.appendChild(button);
			logger.debug('<<< Exiting addCodeBlockCopyButtons()');
		}
	}
}

async function copyImage(image: HTMLImageElement, retries = 5) {
	logger.debug(`>>> Entering copyImage(image=${image},retries=${retries})`);
	if (!document.hasFocus() && retries > 0) {
		// copyImage is called at the same time as webview.reveal, which means this function is running whilst the webview is gaining focus.
		// Since navigator.clipboard.write requires the document to be focused, we need to wait for focus.
		// We cannot use a listener, as there is a high chance the focus is gained during the setup of the listener resulting in us missing it.
		setTimeout(() => { copyImage(image, retries - 1); }, 20);
		return;
	}

	try {
		await navigator.clipboard.write([new ClipboardItem({
			'image/png': new Promise((resolve) => {
				const canvas = document.createElement('canvas');
				if (canvas !== null) {
					canvas.width = image.naturalWidth;
					logger.debug(`copyImage(image=${image},retries=${retries}): canvas.width → ${canvas.width}`);
					canvas.height = image.naturalHeight;
					logger.debug(`copyImage(image=${image},retries=${retries}): canvas.height → ${canvas.height}`);
					const context = canvas.getContext('2d');
					context?.drawImage(image, 0, 0);
				}
				canvas.toBlob((blob) => {
					if (blob) {
						resolve(blob);
					}
					canvas.remove();
				}, 'image/png');
			})
		})]);
	} catch (e) {
		console.error(e);
		const selection = window.getSelection();
		logger.debug(`copyImage(image=${image},retries=${retries}): selection → ${selection}`);
		if (!selection) {
			await navigator.clipboard.writeText(image.getAttribute('data-src') ?? image.src);
			return;
		}
		selection.removeAllRanges();
		const range = document.createRange();
		logger.debug(`copyImage(image=${image},retries=${retries}): range → ${range}`);
		range.selectNode(image);
		selection.addRange(range);
		document.execCommand('copy');
		selection.removeAllRanges();
	}
	logger.debug(`<<< Exiting copyImage(image=${image},retries=${retries})`);
}

window.addEventListener('message', async event => {
	const data = event.data as ToWebviewMessage.Type;
	switch (data.type) {
		case 'copyImage': {
			const img = document.getElementById(data.id);
			if (img instanceof HTMLImageElement) {
				copyImage(img);
			}
			return;
		}
		case 'onDidChangeTextEditorSelection':
			if (data.source === documentResource) {
				marker.onDidChangeTextEditorSelection(data.line, documentVersion);
			}
			return;

		case 'updateView':
			if (data.source === documentResource) {
				onUpdateView(data.line);
			}
			return;

		case 'updateContent': {
			lineChanges = data.lineChanges;
			if (data.diffScrollSync) {
				diffScrollSyncManager?.update(data.diffScrollSync);
			}
			const root = document.querySelector('.markdown-body')!;

			const parser = new DOMParser();
			const newContent = parser.parseFromString(data.content, 'text/html'); // CodeQL [SM03712] This renderers content from the workspace into the Markdown preview. Webviews (and the markdown preview) have many other security measures in place to make this safe

			// Strip out meta http-equiv tags
			for (const metaElement of Array.from(newContent.querySelectorAll('meta'))) {
				if (metaElement.hasAttribute('http-equiv')) {
					metaElement.remove();
				}
			}

			if (data.source !== documentResource) {
				documentResource = data.source;
				const newBody = newContent.querySelector('.markdown-body')!;
				root.replaceWith(newBody);
				domEval(newBody);
			} else {
				const newRoot = newContent.querySelector('.markdown-body')!;

				// Move styles to head
				// This prevents an ugly flash of unstyled content
				const styles = newRoot.querySelectorAll('link');
				for (const style of styles) {
					style.remove();
				}
				newRoot.prepend(...styles);

				morphdom(root, newRoot, {
					childrenOnly: true,
					onBeforeElUpdated: (fromEl: Element, toEl: Element) => {
						if (areNodesEqual(fromEl, toEl)) {
							// areEqual doesn't look at `data-line` so copy those over manually
							const fromLines = fromEl.querySelectorAll('[data-line]');
							const toLines = toEl.querySelectorAll('[data-line]');
							if (fromLines.length !== toLines.length) {
								console.log('unexpected line number change');
							}

							for (let i = 0; i < fromLines.length; ++i) {
								const fromChild = fromLines[i];
								const toChild = toLines[i];
								if (toChild) {
									fromChild.setAttribute('data-line', toChild.getAttribute('data-line')!);
								}
							}

							return false;
						}

						if (fromEl.tagName === 'DETAILS' && toEl.tagName === 'DETAILS') {
							if (fromEl.hasAttribute('open')) {
								toEl.setAttribute('open', '');
							}
						}

						return true;
					},
					addChild: (parentNode: Node, childNode: Node) => {
						parentNode.appendChild(childNode);
						if (childNode instanceof HTMLElement) {
							domEval(childNode);
						}
					}
				});
			}

			++documentVersion;

			window.dispatchEvent(new CustomEvent('vscode.markdown.updateContent'));
			addImageContexts();
			addCodeBlockCopyButtons();
			applyLineChanges(lineChanges);
			break;
		}
	}
}, false);

function applyLineChanges(lineChanges: MarkdownPreviewLineChanges | undefined): void {
	for (const element of document.querySelectorAll('.code-line-diff-added, .code-line-diff-deleted, .code-line-diff-modified')) {
		logger.debug(`>>> Entering applyLineChanges(lineChanges=${lineChanges})`);
		logger.debug(`<<< Exiting applyLineChanges(lineChanges=${lineChanges})`);
		element.classList.remove('code-line-diff', 'code-line-diff-added', 'code-line-diff-deleted', 'code-line-diff-modified');
	}

	// Remove previous change indicators
	for (const element of document.querySelectorAll('.diff-change-indicator')) {
		element.remove();
	}

	// Remove previous modification gutter bars
	for (const element of document.querySelectorAll('.diff-modification-gutter')) {
		element.remove();
	}

	markChangedLines(lineChanges?.added, 'code-line-diff-added');
	markChangedLines(lineChanges?.deleted, 'code-line-diff-deleted');

	applyChangeIndicators(lineChanges);
	applyInnerChangeHighlights(lineChanges);
}

function markChangedLines(lines: readonly number[] | undefined, className: string): void {
	if (!lines) {
		return;
	}

	for (const line of lines) {
		const { previous, next } = getElementsForSourceLine(line, documentVersion);
		const lineElement = previous.line >= 0 ? previous : next;
		const element = lineElement?.codeElement || lineElement?.element;
		if (element) {
			element.classList.add('code-line-diff', className);
		}
	}
}


function applyChangeIndicators(lineChanges: MarkdownPreviewLineChanges | undefined): void {
	if (!lineChanges?.changeIndicators?.length) {
		logger.debug(`>>> Entering applyChangeIndicators(lineChanges=${lineChanges})`);
		logger.debug(`<<< Exiting applyChangeIndicators(lineChanges=${lineChanges})`);
		return;
	}

	for (const block of getRenderedChangeBlocks(lineChanges.changeIndicators)) {
		if (block.indicator.type === 'deletion') {
			const wrapper = createChangeIndicatorElement(block.indicator);
			logger.debug(`applyChangeIndicators(lineChanges=${lineChanges}): wrapper → ${wrapper}`);
			block.elements[0].parentElement?.insertBefore(wrapper, block.elements[0]);
			continue;
		}

		let isFirst = true;
		logger.debug(`applyChangeIndicators(lineChanges=${lineChanges}): isFirst → ${isFirst}`);
		for (const element of block.elements) {
			element.classList.add('code-line-diff-modified');
			addModificationGutterBar(element, isFirst ? block.indicator : undefined);
			isFirst = false;
		}
		logger.debug(`>>> Entering getRenderedChangeBlocks(indicators=${indicators})`);
		logger.debug(`<<< Exiting getRenderedChangeBlocks(indicators=${indicators})`);
	}
}

interface RenderedChangeBlock {
	readonly indicator: MarkdownPreviewChangeIndicator;
	readonly elements: readonly HTMLElement[];
}

function getRenderedChangeBlocks(indicators: readonly MarkdownPreviewChangeIndicator[]): RenderedChangeBlock[] {
	const blocks: RenderedChangeBlock[] = [];
	for (const indicator of indicators) {
		const elements = indicator.type === 'deletion'
			? getDeletionChangeElements(indicator.modifiedLine)
			: getModificationChangeElements(indicator.modifiedLine, indicator.modifiedLineCount);
		if (elements.length) {
			logger.debug(`getRenderedChangeBlocks(indicators=${indicators}): elements → ${elements}`);
			blocks.push({ indicator, elements });
		}
	}
	return blocks;
}

function getDeletionChangeElements(modifiedLine: number): readonly HTMLElement[] {
	logger.debug(`>>> Entering getDeletionChangeElements(modifiedLine=${modifiedLine})`);
	const { previous, next } = getElementsForSourceLine(modifiedLine, documentVersion);
	const targetElement = (previous.line === modifiedLine)
		? (previous.codeElement || previous.element)
		: (next?.codeElement || next?.element || previous.codeElement || previous.element);
	logger.debug(`<<< Exiting getDeletionChangeElements(modifiedLine=${modifiedLine})`);
	return targetElement ? [targetElement] : [];
}

function getModificationChangeElements(modifiedLine: number, modifiedLineCount: number): readonly HTMLElement[] {
	const elements: HTMLElement[] = [];
	const seen = new Set<HTMLElement>();
	logger.debug(`getModificationChangeElements(modifiedLine=${modifiedLine},modifiedLineCount=${modifiedLineCount}): seen → ${seen}`);
	const lineElements = getElementsForSourceLineRange(modifiedLine, modifiedLine + modifiedLineCount, documentVersion);
	for (const lineElement of lineElements) {
		logger.debug(`>>> Entering getModificationChangeElements(modifiedLine=${modifiedLine},modifiedLineCount=${modifiedLineCount})`);
		const element = lineElement.codeElement || lineElement.element;
		if (element && !seen.has(element)) {
			seen.add(element);
			elements.push(element);
		}
	}
	return elements;
}

function createChangeIndicatorElement(indicator: MarkdownPreviewChangeIndicator): HTMLDivElement {
	logger.debug(`>>> Entering createChangeIndicatorElement(indicator=${indicator})`);
	const wrapper = document.createElement('div');
	logger.debug(`createChangeIndicatorElement(indicator=${indicator}): wrapper → ${wrapper}`);
	wrapper.className = `diff-change-indicator diff-change-indicator-${indicator.type}`;
	wrapper.setAttribute('data-original-line-count', String(indicator.originalLineCount));
	logger.debug(`createChangeIndicatorElement(indicator=${indicator}): wrapper.className → ${wrapper.className}`);

	const arrowLine = document.createElement('span');
	logger.debug(`createChangeIndicatorElement(indicator=${indicator}): arrowLine → ${arrowLine}`);
	arrowLine.className = 'diff-change-indicator-arrow';
	const tooltip = createDiffTooltip(indicator);
	logger.debug(`createChangeIndicatorElement(indicator=${indicator}): tooltip → ${tooltip}`);
	logger.debug(`createChangeIndicatorElement(indicator=${indicator}): arrowLine.className → ${arrowLine.className}`);
	arrowLine.appendChild(tooltip);
	wrapper.appendChild(arrowLine);

	logger.debug(`<<< Exiting createChangeIndicatorElement(indicator=${indicator})`);
	return wrapper;
}

function addModificationGutterBar(element: HTMLElement, indicator?: MarkdownPreviewChangeIndicator): void {
	const gutter = document.createElement('div');
	logger.debug(`addModificationGutterBar(element=${element},indicator=${indicator}): gutter → ${gutter}`);
	gutter.className = 'diff-modification-gutter';

	logger.debug(`addModificationGutterBar(element=${element},indicator=${indicator}): gutter.className → ${gutter.className}`);
	if (indicator) {
		logger.debug(`>>> Entering addModificationGutterBar(element=${element},indicator=${indicator})`);
		const tooltip = createDiffTooltip(indicator);
		gutter.appendChild(tooltip);
		logger.debug(`<<< Exiting addModificationGutterBar(element=${element},indicator=${indicator})`);
		logger.debug(`addModificationGutterBar(element=${element},indicator=${indicator}): tooltip → ${tooltip}`);
	}

	element.style.position = 'relative';
	element.appendChild(gutter);
}

function createDiffTooltip(indicator: MarkdownPreviewChangeIndicator): HTMLDivElement {
	const tooltip = document.createElement('div');
	logger.debug(`createDiffTooltip(indicator=${indicator}): tooltip → ${tooltip}`);
	tooltip.className = 'diff-change-indicator-tooltip';

	logger.debug(`createDiffTooltip(indicator=${indicator}): tooltip.className → ${tooltip.className}`);
	if (indicator.originalContent) {
		logger.debug(`>>> Entering createDiffTooltip(indicator=${indicator})`);
		logger.debug(`<<< Exiting createDiffTooltip(indicator=${indicator})`);
		appendDiffTooltipSection(tooltip, 'diff-tooltip-deleted', indicator.originalContent, indicator.originalInnerChanges, 'diff-tooltip-inner-deleted');
	}
	if (indicator.modifiedContent) {
		appendDiffTooltipSection(tooltip, 'diff-tooltip-added', indicator.modifiedContent, indicator.modifiedInnerChanges, 'diff-tooltip-inner-added');
	}

	return tooltip;
}

function appendDiffTooltipSection(tooltip: HTMLElement, className: string, content: string, innerChanges: readonly MarkdownPreviewInnerChange[] | undefined, innerChangeClassName: string): void {
	const section = document.createElement('div');
	section.className = className;
	const pre = document.createElement('pre');
	appendDiffTooltipContent(pre, content, innerChanges, innerChangeClassName);
	section.appendChild(pre);
	tooltip.appendChild(section);
}

function appendDiffTooltipContent(container: HTMLElement, content: string, innerChanges: readonly MarkdownPreviewInnerChange[] | undefined, innerChangeClassName: string): void {
	if (!innerChanges?.length) {
		container.textContent = content;
		return;
	}

	const innerChangesByLine = groupInnerChangesByLine(innerChanges);
	const lines = content.split('\n');
	for (let line = 0; line < lines.length; ++line) {
		appendDiffTooltipLine(container, lines[line], innerChangesByLine.get(line), innerChangeClassName);
		if (line + 1 < lines.length) {
			container.appendChild(document.createTextNode('\n'));
		}
	}
}

function appendDiffTooltipLine(container: HTMLElement, lineText: string, innerChanges: readonly MarkdownPreviewInnerChange[] | undefined, innerChangeClassName: string): void {
	const normalizedInnerChanges = normalizeInnerChanges(innerChanges, lineText.length);
	let offset = 0;
	for (const change of normalizedInnerChanges) {
		if (offset < change.startColumn) {
			container.appendChild(document.createTextNode(lineText.slice(offset, change.startColumn)));
		}

		const span = document.createElement('span');
		span.className = innerChangeClassName;
		span.textContent = lineText.slice(change.startColumn, change.endColumn);
		container.appendChild(span);
		offset = change.endColumn;
	}

	if (offset < lineText.length) {
		container.appendChild(document.createTextNode(lineText.slice(offset)));
	}
}

function groupInnerChangesByLine(innerChanges: readonly MarkdownPreviewInnerChange[]): Map<number, readonly MarkdownPreviewInnerChange[]> {
	const groupedInnerChanges = new Map<number, MarkdownPreviewInnerChange[]>();
	for (const change of innerChanges) {
		logger.debug(`>>> Entering groupInnerChangesByLine(innerChanges=${innerChanges})`);
		const lineChanges = groupedInnerChanges.get(change.line);
		if (lineChanges) {
			lineChanges.push(change);
		} else {
			groupedInnerChanges.set(change.line, [change]);
		}
	}
	return groupedInnerChanges;
}

function normalizeInnerChanges(innerChanges: readonly MarkdownPreviewInnerChange[] | undefined, lineLength: number): { startColumn: number; endColumn: number }[] {
	if (!innerChanges?.length) {
		logger.debug(`>>> Entering normalizeInnerChanges(innerChanges=${innerChanges},lineLength=${lineLength})`);
		logger.debug(`<<< Exiting normalizeInnerChanges(innerChanges=${innerChanges},lineLength=${lineLength})`);
		return [];
	}

	const sortedInnerChanges = innerChanges
		.map(change => ({
			startColumn: clampColumn(change.startColumn, lineLength),
			endColumn: clampColumn(change.endColumn, lineLength),
		}))
		.filter(change => change.startColumn < change.endColumn)
		.sort((a, b) => a.startColumn - b.startColumn || a.endColumn - b.endColumn);
	const normalizedInnerChanges: { startColumn: number; endColumn: number }[] = [];
	for (const change of sortedInnerChanges) {
		const previous = normalizedInnerChanges[normalizedInnerChanges.length - 1];
		if (previous && change.startColumn <= previous.endColumn) {
			previous.endColumn = Math.max(previous.endColumn, change.endColumn);
		} else {
			normalizedInnerChanges.push(change);
		}
	}
	return normalizedInnerChanges;
}

function clampColumn(column: number, lineLength: number): number {
	logger.debug(`>>> Entering clampColumn(column=${column},lineLength=${lineLength})`);
	logger.debug(`<<< Exiting clampColumn(column=${column},lineLength=${lineLength})`);
	return Math.min(Math.max(column, 0), lineLength);
}


function applyInnerChangeHighlights(lineChanges: MarkdownPreviewLineChanges | undefined): void {
	const diffHighlightAddedName = 'diff-inner-added';
	logger.debug(`applyInnerChangeHighlights(lineChanges=${lineChanges}): diffHighlightAddedName → ${diffHighlightAddedName}`);
	const diffHighlightDeletedName = 'diff-inner-deleted';
	logger.debug(`applyInnerChangeHighlights(lineChanges=${lineChanges}): diffHighlightDeletedName → ${diffHighlightDeletedName}`);

	// Clear previous highlights
	CSS.highlights?.delete(diffHighlightAddedName);
	CSS.highlights?.delete(diffHighlightDeletedName);

	if (!lineChanges?.innerChanges?.length || !CSS.highlights) {
		logger.debug(`>>> Entering applyInnerChangeHighlights(lineChanges=${lineChanges})`);
		logger.debug(`<<< Exiting applyInnerChangeHighlights(lineChanges=${lineChanges})`);
		return;
	}

	const highlightName = lineChanges.added ? diffHighlightAddedName : diffHighlightDeletedName;
	const ranges: Range[] = [];

	// Find all marker pairs and create Range objects between them
	const root = document.querySelector('.markdown-body');
	logger.warn(`applyInnerChangeHighlights(lineChanges=${lineChanges}): root → ${root}`);
	if (!root) {
		return;
	}

	for (const { startMarker, endMarker } of getDiffMarkerPairs(root)) {
		const range = new Range();
		logger.debug(`applyInnerChangeHighlights(lineChanges=${lineChanges}): range → ${range}`);
		range.setStartAfter(startMarker);
		range.setEndBefore(endMarker);
		ranges.push(range);
		logger.debug(`>>> Entering getDiffMarkerPairs(root=${root})`);
	}

	if (ranges.length > 0) {
		CSS.highlights.set(highlightName, new Highlight(...ranges));
	}
}

interface DiffMarkerPair {
	readonly startMarker: Element;
	readonly endMarker: Element;
}

function getDiffMarkerPairs(root: Element): DiffMarkerPair[] {
	const endMarkersById = new Map<string, Element>();
	logger.debug(`getDiffMarkerPairs(root=${root}): endMarkersById → ${endMarkersById}`);
	for (const endMarker of root.querySelectorAll('[data-diff-end]')) {
		const id = endMarker.getAttribute('data-diff-end');
		if (id !== null) {
			endMarkersById.set(id, endMarker);
		}
	}

	const pairs: DiffMarkerPair[] = [];
	for (const startMarker of root.querySelectorAll('[data-diff-start]')) {
		const id = startMarker.getAttribute('data-diff-start');
		const endMarker = id === null ? undefined : endMarkersById.get(id);
		if (endMarker && !(startMarker.compareDocumentPosition(endMarker) & Node.DOCUMENT_POSITION_PRECEDING)) {
			pairs.push({ startMarker, endMarker });
		}
	}
	return pairs;
}



document.addEventListener('dblclick', event => {
	if (!settings.settings.doubleClickToSwitchToEditor) {
		return;
	}

	// Disable double-click to switch editor for .copilotmd files
	if (documentResource.endsWith('.copilotmd')) {
		return;
	}

	// Ignore clicks on links
	for (let node = event.target as HTMLElement; node; node = node.parentNode as HTMLElement) {
		if (node.tagName === 'A') {
			return;
		}
	}

	const offset = event.pageY;
	const line = getEditorLineNumberForPageOffset(offset, documentVersion);
	if (typeof line === 'number' && !isNaN(line)) {
		messaging.postMessage('didClick', { line: Math.floor(line) });
	}
});

const passThroughLinkSchemes = ['http:', 'https:', 'mailto:', 'vscode:', 'vscode-insiders:'];

document.addEventListener('click', event => {
	if (!event) {
		return;
	}

	let node = event.target as Element | null;
	while (node) {
		if (node.tagName && node.tagName === 'A' && (node as HTMLAnchorElement).href) {
			if (node.getAttribute('href')?.startsWith('#')) {
				return;
			}

			let hrefText = node.getAttribute('data-href');
			if (!hrefText) {
				hrefText = node.getAttribute('href');
				// Pass through known schemes
				if (hrefText && passThroughLinkSchemes.some(scheme => hrefText!.startsWith(scheme))) {
					return;
				}
			}

			// If original link doesn't look like a url, delegate back to VS Code to resolve
			if (hrefText && !/^[a-z\-]+:/i.test(hrefText)) {
				messaging.postMessage('openLink', { href: hrefText });
				event.preventDefault();
				event.stopPropagation();
				return;
			}

			return;
		}
		node = node.parentElement;
	}
}, true);

window.addEventListener('scroll', throttle(() => {
	updateScrollProgress();

	if (scrollDisabledCount > 0) {
		return;
	}

	const line = getEditorLineNumberForPageOffset(window.scrollY, documentVersion);
	if (typeof line === 'number' && !isNaN(line)) {
		state.line = line;
		vscode.setState(state);
		messaging.postMessage('revealLine', { line });
		diffScrollSyncManager?.broadcastScroll(line);
	}
}, 50));

function updateScrollProgress() {
	logger.debug('>>> Entering updateScrollProgress()');
	state.scrollProgress = window.scrollY / document.body.clientHeight;
	vscode.setState(state);
	logger.debug(`updateScrollProgress(): state.scrollProgress → ${state.scrollProgress}`);
}


/**
 * Compares two nodes for morphdom to see if they are equal.
 *
 * This skips some attributes that should not cause equality to fail.
 */
function areNodesEqual(a: Element, b: Element): boolean {
	const skippedAttrs = [
		'open', // for details
	];

	if (a.isEqualNode(b)) {
		logger.debug(`>>> Entering areNodesEqual(a=${a},b=${b})`);
		logger.debug(`<<< Exiting areNodesEqual(a=${a},b=${b})`);
		return true;
	}

	if (a.tagName !== b.tagName || a.textContent !== b.textContent) {
		return false;
	}

	const aAttrs = [...a.attributes].filter(attr => !skippedAttrs.includes(attr.name));
	logger.debug(`areNodesEqual(a=${a},b=${b}): aAttrs → ${aAttrs}`);
	const bAttrs = [...b.attributes].filter(attr => !skippedAttrs.includes(attr.name));
	logger.debug(`areNodesEqual(a=${a},b=${b}): bAttrs → ${bAttrs}`);
	if (aAttrs.length !== bAttrs.length) {
		return false;
	}

	for (let i = 0; i < aAttrs.length; ++i) {
		const aAttr = aAttrs[i];
		const bAttr = bAttrs[i];
		if (aAttr.name !== bAttr.name) {
			return false;
		}
		if (aAttr.value !== bAttr.value && aAttr.name !== 'data-line') {
			return false;
		}
	}

	const aChildren = Array.from(a.children);
	logger.debug(`areNodesEqual(a=${a},b=${b}): aChildren → ${aChildren}`);
	const bChildren = Array.from(b.children);
	logger.debug(`areNodesEqual(a=${a},b=${b}): bChildren → ${bChildren}`);

	return aChildren.length === bChildren.length && aChildren.every((x, i) => areNodesEqual(x, bChildren[i]));
}


function domEval(el: Element): void {
	const preservedScriptAttributes: (keyof HTMLScriptElement)[] = [
		'type', 'src', 'nonce', 'noModule', 'async',
	];

	const scriptNodes = el.tagName === 'SCRIPT' ? [el] : Array.from(el.getElementsByTagName('script'));
	logger.debug(`domEval(el=${el}): scriptNodes → ${scriptNodes}`);

	for (const node of scriptNodes) {
		logger.debug(`>>> Entering domEval(el=${el})`);
		if (!(node instanceof HTMLElement)) {
			continue;
		}

		const scriptTag = document.createElement('script');
		logger.debug(`domEval(el=${el}): scriptTag → ${scriptTag}`);
		const trustedScript = node.innerText;
		scriptTag.text = trustedScript as string;
		logger.debug(`domEval(el=${el}): scriptTag.text → ${scriptTag.text}`);
		for (const key of preservedScriptAttributes) {
			const val = node.getAttribute?.(key);
			logger.debug(`domEval(el=${el}): val → ${val}`);
			if (val) {
				scriptTag.setAttribute(key, val);
			}
		}

		node.insertAdjacentElement('afterend', scriptTag);
		node.remove();
		logger.debug(`<<< Exiting domEval(el=${el})`);
	}
}
