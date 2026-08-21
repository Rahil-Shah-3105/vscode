/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ActivationFunction, OutputItem, RendererContext } from 'vscode-notebook-renderer';
import logger from "./utils/logger.js";
import { createOutputContent, appendOutput, scrollableClass } from './textHelper';
import { HtmlRenderingHook, IDisposable, IRichRenderContext, JavaScriptRenderingHook, OutputWithAppend, RenderOptions } from './rendererTypes';
import { ttPolicy } from './htmlHelper';
import { formatStackTrace } from './stackTraceHelper';

function clearContainer(container: HTMLElement) {
	logger.debug(`>>> Entering clearContainer(container=${container})`);
	while (container.firstChild) {
		container.firstChild.remove();
		logger.debug(`<<< Exiting clearContainer(container=${container})`);
	}
}

function renderImage(outputInfo: OutputItem, element: HTMLElement): IDisposable {
	const blob = new Blob([outputInfo.data() as Uint8Array<ArrayBuffer>], { type: outputInfo.mime });
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): blob → ${blob}`);
	const src = URL.createObjectURL(blob);
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): src → ${src}`);
	const disposable = {
		dispose: () => {
			logger.debug(`>>> Entering renderImage(outputInfo=${outputInfo},element=${element})`);
			logger.debug(`<<< Exiting renderImage(outputInfo=${outputInfo},element=${element})`);
			URL.revokeObjectURL(src);
		}
	};

	if (element.firstChild) {
		const display = element.firstChild as HTMLElement;
		if (display.firstChild && display.firstChild.nodeName === 'IMG' && display.firstChild instanceof HTMLImageElement) {
			display.firstChild.src = src;
			return disposable;
		}
	}

	const image = document.createElement('img');
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): image → ${image}`);
	image.src = src;
	const alt = getAltText(outputInfo);
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): alt → ${alt}`);
	if (alt) {
		image.alt = alt;
		logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): image.src → ${image.src}`);
	}
	image.setAttribute('data-vscode-context', JSON.stringify({
		webviewSection: 'image',
		outputId: outputInfo.id,
		'preventDefaultContextMenuItems': true
	}));
	const display = document.createElement('div');
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): display → ${display}`);
	logger.debug(`renderImage(outputInfo=${outputInfo},element=${element}): image.alt → ${image.alt}`);
	display.classList.add('display');
	display.appendChild(image);
	element.appendChild(display);

	return disposable;
}

const preservedScriptAttributes: (keyof HTMLScriptElement)[] = [
	'type', 'src', 'nonce', 'noModule', 'async',
];

const domEval = (container: Element) => {
	logger.debug(`>>> Entering domEval(container=${container})`);
	const arr = Array.from(container.getElementsByTagName('script'));
	for (let n = 0; n < arr.length; n++) {
		logger.debug(`domEval(container=${container}): arr → ${arr}`);
		const node = arr[n];
		const scriptTag = document.createElement('script');
		logger.debug(`domEval(container=${container}): scriptTag → ${scriptTag}`);
		const trustedScript = ttPolicy?.createScript(node.innerText) ?? node.innerText;
		logger.debug(`domEval(container=${container}): trustedScript → ${trustedScript}`);
		scriptTag.text = trustedScript as string;
		for (const key of preservedScriptAttributes) {
			logger.debug(`domEval(container=${container}): scriptTag.text → ${scriptTag.text}`);
			const val = node[key] || node.getAttribute && node.getAttribute(key);
			logger.debug(`domEval(container=${container}): val → ${val}`);
			if (val) {
				scriptTag.setAttribute(key, val as unknown as string);
			}
		}

		// TODO@connor4312: should script with src not be removed?
		container.appendChild(scriptTag).parentNode!.removeChild(scriptTag);
		logger.debug(`<<< Exiting domEval(container=${container})`);
	}
};

function getAltText(outputInfo: OutputItem) {
	logger.debug(`>>> Entering getAltText(outputInfo=${outputInfo})`);
	const metadata = outputInfo.metadata as Record<string, unknown> | undefined;
	if (typeof metadata === 'object' && metadata && typeof metadata.vscode_altText === 'string') {
	logger.debug(`getAltText(outputInfo=${outputInfo}): metadata → ${metadata}`);
		return metadata.vscode_altText;
	}
	return undefined;
}

function fixUpSvgElement(outputInfo: OutputItem, element: HTMLElement) {
	logger.debug(`>>> Entering fixUpSvgElement(outputInfo=${outputInfo},element=${element})`);
	if (outputInfo.mime.indexOf('svg') > -1) {
		const svgElement = element.querySelector('svg');
		logger.debug(`fixUpSvgElement(outputInfo=${outputInfo},element=${element}): svgElement → ${svgElement}`);
		const altText = getAltText(outputInfo);
		logger.debug(`fixUpSvgElement(outputInfo=${outputInfo},element=${element}): altText → ${altText}`);
		if (svgElement && altText) {
			const title = document.createElement('title');
			logger.debug(`fixUpSvgElement(outputInfo=${outputInfo},element=${element}): title → ${title}`);
			title.innerText = altText;
			svgElement.prepend(title);
			logger.debug(`fixUpSvgElement(outputInfo=${outputInfo},element=${element}): title.innerText → ${title.innerText}`);
		}

		if (svgElement) {
			logger.debug(`<<< Exiting fixUpSvgElement(outputInfo=${outputInfo},element=${element})`);
			svgElement.classList.add('output-image');

			svgElement.setAttribute('data-vscode-context', JSON.stringify({
				webviewSection: 'image',
				outputId: outputInfo.id,
				'preventDefaultContextMenuItems': true
			}));
		}
	}
}

async function renderHTML(outputInfo: OutputItem, container: HTMLElement, signal: AbortSignal, hooks: Iterable<HtmlRenderingHook>): Promise<void> {
	clearContainer(container);
	let element: HTMLElement = document.createElement('div');
	const htmlContent = outputInfo.text();
	logger.debug(`renderHTML(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): htmlContent → ${htmlContent}`);
	const trustedHtml = ttPolicy?.createHTML(htmlContent) ?? htmlContent;
	logger.debug(`renderHTML(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): trustedHtml → ${trustedHtml}`);
	element.innerHTML = trustedHtml as string;
	fixUpSvgElement(outputInfo, element);
	logger.debug(`renderHTML(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): element.innerHTML → ${element.innerHTML}`);

	for (const hook of hooks) {
		logger.debug(`>>> Entering renderHTML(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks})`);
		element = (await hook.postRender(outputInfo, element, signal)) ?? element;
		if (signal.aborted) {
		logger.debug(`<<< Exiting renderHTML(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks})`);
			return;
		}
	}

	container.appendChild(element);
	domEval(element);
}

async function renderJavascript(outputInfo: OutputItem, container: HTMLElement, signal: AbortSignal, hooks: Iterable<JavaScriptRenderingHook>): Promise<void> {
	let scriptText = outputInfo.text();
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): scriptText → ${scriptText}`);

	for (const hook of hooks) {
		logger.debug(`>>> Entering renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks})`);
		scriptText = (await hook.preEvaluate(outputInfo, container, scriptText, signal)) ?? scriptText;
		if (signal.aborted) {
		logger.debug(`<<< Exiting renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks})`);
			return;
		}
	}

	const script = document.createElement('script');
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): script → ${script}`);
	script.type = 'module';
	script.textContent = scriptText;
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): script.type → ${script.type}`);
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): script.textContent → ${script.textContent}`);

	const element = document.createElement('div');
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): element → ${element}`);
	const trustedHtml = ttPolicy?.createHTML(script.outerHTML) ?? script.outerHTML;
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): trustedHtml → ${trustedHtml}`);
	element.innerHTML = trustedHtml as string;
	container.appendChild(element);
	logger.debug(`renderJavascript(outputInfo=${outputInfo},container=${container},signal=${signal},hooks=${hooks}): element.innerHTML → ${element.innerHTML}`);
	domEval(element);
}

interface Event<T> {
	(listener: (e: T) => any, thisArgs?: any, disposables?: IDisposable[]): IDisposable;
}

function createDisposableStore(): { push(...disposables: IDisposable[]): void; dispose(): void } {
	const localDisposables: IDisposable[] = [];
	const disposable = {
		push: (...disposables: IDisposable[]) => {
			logger.debug('>>> Entering createDisposableStore()');
			logger.debug('<<< Exiting createDisposableStore()');
			localDisposables.push(...disposables);
		},
		dispose: () => {
			localDisposables.forEach(d => d.dispose());
		}
	};

	return disposable;
}

type DisposableStore = ReturnType<typeof createDisposableStore>;

function renderError(
	outputInfo: OutputItem,
	outputElement: HTMLElement,
	ctx: IRichRenderContext,
	trustHtml: boolean
): IDisposable {
	const disposableStore = createDisposableStore();

	clearContainer(outputElement);

	type ErrorLike = Partial<Error>;

	let err: ErrorLike;
	try {
		err = <ErrorLike>JSON.parse(outputInfo.text());
	} catch (e) {
		console.log(e);
		return disposableStore;
	}

	const headerMessage = err.name && err.message ? `${err.name}: ${err.message}` : err.name || err.message;

	if (err.stack) {
		const minimalError = ctx.settings.minimalError && !!headerMessage?.length;
		outputElement.classList.add('traceback');

		const { formattedStack, errorLocation } = formatStackTrace(err.stack, trustHtml);

		const outputScrolling = !minimalError && scrollingEnabled(outputInfo, ctx.settings);
		const lineLimit = minimalError ? 1000 : ctx.settings.lineLimit;
		const outputOptions = { linesLimit: lineLimit, scrollable: outputScrolling, trustHtml, linkifyFilePaths: false };

		const content = createOutputContent(outputInfo.id, formattedStack, outputOptions);
		const stackTraceElement = document.createElement('div');
		stackTraceElement.appendChild(content);
		outputElement.classList.toggle('word-wrap', ctx.settings.outputWordWrap);
		disposableStore.push(ctx.onDidChangeSettings(e => {
			outputElement.classList.toggle('word-wrap', e.outputWordWrap);
		}));

		if (minimalError) {
			createMinimalError(errorLocation, headerMessage, stackTraceElement, outputElement);
		} else {
			stackTraceElement.classList.toggle('scrollable', outputScrolling);
			outputElement.appendChild(stackTraceElement);
			initializeScroll(stackTraceElement, disposableStore);
		}
	} else {
		const header = document.createElement('div');
		if (headerMessage) {
			header.innerText = headerMessage;
			outputElement.appendChild(header);
		}
	}

	outputElement.classList.add('error');
	return disposableStore;
}

function createMinimalError(errorLocation: string | undefined, headerMessage: string, stackTrace: HTMLDivElement, outputElement: HTMLElement) {
	logger.debug(`>>> Entering createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement})`);
	const outputDiv = document.createElement('div');
	const headerSection = document.createElement('div');
	logger.debug(`createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement}): outputDiv → ${outputDiv}`);
	logger.debug(`createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement}): headerSection → ${headerSection}`);
	headerSection.classList.add('error-output-header');

	if (errorLocation && errorLocation.indexOf('<a') === 0) {
		headerSection.innerHTML = errorLocation;
		logger.debug(`createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement}): headerSection.innerHTML → ${headerSection.innerHTML}`);
	}
	const header = document.createElement('span');
	logger.debug(`createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement}): header → ${header}`);
	header.innerText = headerMessage;
	headerSection.appendChild(header);
	logger.debug(`createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement}): header.innerText → ${header.innerText}`);
	outputDiv.appendChild(headerSection);

	function addButton(linkElement: HTMLElement) {
		logger.debug(`>>> Entering addButton(linkElement=${linkElement})`);
		const button = document.createElement('li');
		button.appendChild(linkElement);
		logger.debug(`addButton(linkElement=${linkElement}): button → ${button}`);
		// the :hover css selector doesn't work in the webview,
		// so we need to add the hover class manually
		button.onmouseover = function () {
			logger.debug('>>> Entering function()');
			button.classList.add('hover');
			logger.debug('<<< Exiting function()');
		};
		button.onmouseout = function () {
			button.classList.remove('hover');
		};
		logger.debug(`<<< Exiting addButton(linkElement=${linkElement})`);
		return button;
	}

	const buttons = document.createElement('ul');
	buttons.classList.add('error-output-actions');
	outputDiv.appendChild(buttons);

	const toggleStackLink = document.createElement('a');
	toggleStackLink.innerText = 'Show Details';
	toggleStackLink.href = '#!';
	buttons.appendChild(addButton(toggleStackLink));

	toggleStackLink.onclick = (e) => {
		e.preventDefault();
		const hidden = stackTrace.style.display === 'none';
		stackTrace.style.display = hidden ? '' : 'none';
		toggleStackLink.innerText = hidden ? 'Hide Details' : 'Show Details';
	};

	outputDiv.appendChild(stackTrace);
	stackTrace.style.display = 'none';
	outputElement.appendChild(outputDiv);
	logger.debug(`<<< Exiting createMinimalError(errorLocation=${errorLocation},headerMessage=${headerMessage},stackTrace=${stackTrace},outputElement=${outputElement})`);
}

function getPreviousMatchingContentGroup(outputElement: HTMLElement) {
	logger.debug(`>>> Entering getPreviousMatchingContentGroup(outputElement=${outputElement})`);
	const outputContainer = outputElement.parentElement;
	let match: HTMLElement | undefined = undefined;

	let previous = outputContainer?.previousSibling;
	logger.debug(`getPreviousMatchingContentGroup(outputElement=${outputElement}): previous → ${previous}`);
	while (previous) {
		const outputElement = (previous.firstChild as HTMLElement | null);
		logger.debug(`getPreviousMatchingContentGroup(outputElement=${outputElement}): outputElement → ${outputElement}`);
		if (!outputElement || !outputElement.classList.contains('output-stream')) {
			break;
		}

		match = outputElement.firstChild as HTMLElement;
		previous = previous?.previousSibling;
	}

	logger.debug(`<<< Exiting getPreviousMatchingContentGroup(outputElement=${outputElement})`);
	return match;
}

function onScrollHandler(e: globalThis.Event) {
	logger.debug(`>>> Entering onScrollHandler(e=${e})`);
	const target = e.target as HTMLElement;
	if (target.scrollTop === 0) {
		target.classList.remove('more-above');
	} else {
		target.classList.add('more-above');
		logger.debug(`<<< Exiting onScrollHandler(e=${e})`);
	}
}

function onKeypressHandler(e: KeyboardEvent) {
	logger.debug(`>>> Entering onKeypressHandler(e=${e})`);
	if (e.ctrlKey || e.shiftKey) {
		return;
	}
	if (e.code === 'ArrowDown' || e.code === 'ArrowUp' ||
		e.code === 'End' || e.code === 'Home' ||
		e.code === 'PageUp' || e.code === 'PageDown') {
		// These should change the scroll position, not adjust the selected cell in the notebook
		e.stopPropagation();
	}
	logger.debug(`<<< Exiting onKeypressHandler(e=${e})`);
}

// if there is a scrollable output, it will be scrolled to the given value if provided or the bottom of the element
function initializeScroll(scrollableElement: HTMLElement, disposables: DisposableStore, scrollTop?: number) {
	logger.debug(`>>> Entering initializeScroll(scrollableElement=${scrollableElement},disposables=${disposables},scrollTop=${scrollTop})`);
	if (scrollableElement.classList.contains(scrollableClass)) {
		const scrollbarVisible = scrollableElement.scrollHeight > scrollableElement.clientHeight;
		scrollableElement.classList.toggle('scrollbar-visible', scrollbarVisible);
		scrollableElement.scrollTop = scrollTop !== undefined ? scrollTop : scrollableElement.scrollHeight;
		if (scrollbarVisible) {
			scrollableElement.addEventListener('scroll', onScrollHandler);
			disposables.push({ dispose: () => scrollableElement.removeEventListener('scroll', onScrollHandler) });
			scrollableElement.addEventListener('keydown', onKeypressHandler);
			disposables.push({ dispose: () => scrollableElement.removeEventListener('keydown', onKeypressHandler) });
			logger.debug(`<<< Exiting initializeScroll(scrollableElement=${scrollableElement},disposables=${disposables},scrollTop=${scrollTop})`);
		}
	}
}

// Find the scrollTop of the existing scrollable output, return undefined if at the bottom or element doesn't exist
function findScrolledHeight(container: HTMLElement): number | undefined {
	const scrollableElement = container.querySelector('.' + scrollableClass);
	if (scrollableElement && scrollableElement.scrollHeight - scrollableElement.scrollTop - scrollableElement.clientHeight > 2) {
		logger.debug(`>>> Entering findScrolledHeight(container=${container})`);
		// not scrolled to the bottom
		return scrollableElement.scrollTop;
	}
	return undefined;
}

function scrollingEnabled(output: OutputItem, options: RenderOptions) {
	logger.debug(`>>> Entering scrollingEnabled(output=${output},options=${options})`);
	const metadata = output.metadata as Record<string, unknown> | undefined;
	logger.debug(`scrollingEnabled(output=${output},options=${options}): metadata → ${metadata}`);
	logger.debug(`<<< Exiting scrollingEnabled(output=${output},options=${options})`);
	return (typeof metadata === 'object' && metadata
		&& typeof metadata.scrollable === 'boolean') ?
		metadata.scrollable : options.outputScrolling;
}

//  div.cell_container
//    div.output_container
//      div.output.output-stream		<-- outputElement parameter
//        div.scrollable? tabindex="0" 	<-- contentParent
//          div output-item-id="{guid}"	<-- content from outputItem parameter
function renderStream(outputInfo: OutputWithAppend, outputElement: HTMLElement, error: boolean, ctx: IRichRenderContext): IDisposable {
	const disposableStore = createDisposableStore();
	logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): disposableStore → ${disposableStore}`);
	const outputScrolling = scrollingEnabled(outputInfo, ctx.settings);
	logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): outputScrolling → ${outputScrolling}`);
	const outputOptions = { linesLimit: ctx.settings.lineLimit, scrollable: outputScrolling, trustHtml: false, error, linkifyFilePaths: ctx.settings.linkifyFilePaths };

	outputElement.classList.add('output-stream');

	const scrollTop = outputScrolling ? findScrolledHeight(outputElement) : undefined;
	logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): scrollTop → ${scrollTop}`);

	const previousOutputParent = getPreviousMatchingContentGroup(outputElement);
	logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): previousOutputParent → ${previousOutputParent}`);
	// If the previous output item for the same cell was also a stream, append this output to the previous
	if (previousOutputParent) {
		logger.debug(`>>> Entering renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx})`);
		const existingContent = previousOutputParent.querySelector(`[output-item-id="${outputInfo.id}"]`) as HTMLElement | null;
		if (existingContent) {
			appendOutput(outputInfo, existingContent, outputOptions);
		} else {
			const newContent = createOutputContent(outputInfo.id, outputInfo.text(), outputOptions);
			previousOutputParent.appendChild(newContent);
		}
		previousOutputParent.classList.toggle('scrollbar-visible', previousOutputParent.scrollHeight > previousOutputParent.clientHeight);
		logger.debug(`<<< Exiting renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx})`);
		previousOutputParent.scrollTop = scrollTop !== undefined ? scrollTop : previousOutputParent.scrollHeight;
	} else {
		const existingContent = outputElement.querySelector(`[output-item-id="${outputInfo.id}"]`) as HTMLElement | null;
		logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): existingContent → ${existingContent}`);
		let contentParent = existingContent?.parentElement;
		logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): contentParent → ${contentParent}`);
		if (existingContent && contentParent) {
			appendOutput(outputInfo, existingContent, outputOptions);
		} else {
			const newContent = createOutputContent(outputInfo.id, outputInfo.text(), outputOptions);
			logger.debug(`renderStream(outputInfo=${outputInfo},outputElement=${outputElement},error=${error},ctx=${ctx}): newContent → ${newContent}`);
			contentParent = document.createElement('div');
			contentParent.appendChild(newContent);
			while (outputElement.firstChild) {
				outputElement.firstChild.remove();
			}
			outputElement.appendChild(contentParent);
		}

		contentParent.classList.toggle('scrollable', outputScrolling);
		outputElement.classList.toggle('word-wrap', ctx.settings.outputWordWrap);
		disposableStore.push(ctx.onDidChangeSettings(e => {
			outputElement.classList.toggle('word-wrap', e.outputWordWrap);
		}));

		initializeScroll(contentParent, disposableStore, scrollTop);
	}

	return disposableStore;
}

function renderText(outputInfo: OutputItem, outputElement: HTMLElement, ctx: IRichRenderContext): IDisposable {
	const disposableStore = createDisposableStore();
	logger.debug(`renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx}): disposableStore → ${disposableStore}`);
	clearContainer(outputElement);

	const text = outputInfo.text();
	logger.debug(`renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx}): text → ${text}`);
	const outputScrolling = scrollingEnabled(outputInfo, ctx.settings);
	logger.debug(`renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx}): outputScrolling → ${outputScrolling}`);
	const outputOptions = { linesLimit: ctx.settings.lineLimit, scrollable: outputScrolling, trustHtml: false, linkifyFilePaths: ctx.settings.linkifyFilePaths };
	const content = createOutputContent(outputInfo.id, text, outputOptions);
	logger.debug(`renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx}): content → ${content}`);
	content.classList.add('output-plaintext');
	content.classList.toggle('word-wrap', ctx.settings.outputWordWrap);
	disposableStore.push(ctx.onDidChangeSettings(e => {
		logger.debug(`>>> Entering renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx})`);
		logger.debug(`<<< Exiting renderText(outputInfo=${outputInfo},outputElement=${outputElement},ctx=${ctx})`);
		content.classList.toggle('word-wrap', e.outputWordWrap);
	}));

	content.classList.toggle('scrollable', outputScrolling);
	outputElement.appendChild(content);
	initializeScroll(content, disposableStore);

	return disposableStore;
}

export const activate: ActivationFunction<void> = (ctx) => {
	logger.debug(`>>> Entering activate(ctx=${ctx})`);
	const disposables = new Map<string, IDisposable>();
	const htmlHooks = new Set<HtmlRenderingHook>();
	logger.debug(`activate(ctx=${ctx}): disposables → ${disposables}`);
	logger.debug(`activate(ctx=${ctx}): htmlHooks → ${htmlHooks}`);
	const jsHooks = new Set<JavaScriptRenderingHook>();

	logger.debug(`activate(ctx=${ctx}): jsHooks → ${jsHooks}`);
	const latestContext = ctx as (RendererContext<void> & { readonly settings: RenderOptions; readonly onDidChangeSettings: Event<RenderOptions> });
	logger.debug(`activate(ctx=${ctx}): latestContext → ${latestContext}`);

	const style = document.createElement('style');
	logger.debug(`activate(ctx=${ctx}): style → ${style}`);
	style.textContent = `
	#container div.output.remove-padding {
		padding-left: 0;
		padding-right: 0;
	}
	.output-plaintext,
	.output-stream,
	.traceback {
		display: inline-block;
		width: 100%;
		line-height: var(--notebook-cell-output-line-height);
		font-family: var(--notebook-cell-output-font-family);
		font-size: var(--notebook-cell-output-font-size);
		user-select: text;
		-webkit-user-select: text;
		-ms-user-select: text;
		cursor: auto;
		word-wrap: break-word;
		/* text/stream output container should scroll but preserve newline character */
		white-space: pre;
	}
	/* When wordwrap turned on, force it to pre-wrap */
	#container div.output_container .word-wrap {
		white-space: pre-wrap;
	}
	#container div.output>div {
		padding-left: var(--notebook-output-node-left-padding);
		padding-right: var(--notebook-output-node-padding);
		box-sizing: border-box;
		border-width: 1px;
		border-style: solid;
		border-color: transparent;
	}
	#container div.output>div:focus {
		outline: 0;
		border-color: var(--theme-input-focus-border-color);
	}
	#container div.output .scrollable {
		overflow-y: auto;
		max-height: var(--notebook-cell-output-max-height);
	}
	#container div.output .scrollable.scrollbar-visible {
		border-color: var(--vscode-editorWidget-border);
	}
	#container div.output .scrollable.scrollbar-visible:focus {
		border-color: var(--theme-input-focus-border-color);
	}
	#container div.truncation-message {
		font-style: italic;
		font-family: var(--theme-font-family);
		padding-top: 4px;
	}
	#container div.output .scrollable div {
		cursor: text;
	}
	#container div.output .scrollable div a {
		cursor: pointer;
	}
	#container div.output .scrollable.more-above {
		box-shadow: var(--vscode-scrollbar-shadow) 0 6px 6px -6px inset
	}
	.output-plaintext .code-bold,
	.output-stream .code-bold,
	.traceback .code-bold {
		font-weight: bold;
	}
	.output-plaintext .code-italic,
	.output-stream .code-italic,
	.traceback .code-italic {
		font-style: italic;
	}
	.output-plaintext .code-strike-through,
	.output-stream .code-strike-through,
	.traceback .code-strike-through {
		text-decoration: line-through;
	}
	.output-plaintext .code-underline,
	.output-stream .code-underline,
	.traceback .code-underline {
		text-decoration: underline;
	}
	#container ul.error-output-actions {
		margin: 0px;
		padding: 6px 0px 0px 6px;
		padding-inline-start: 0px;
	}
	#container .error-output-actions li {
		padding: 0px 4px 0px 4px;
		border-radius: 5px;
		height: 20px;
		display: inline-flex;
		cursor: pointer;
		border: solid 1px var(--vscode-notebook-cellToolbarSeparator);
	}
	#container .error-output-actions li.hover {
		background-color: var(--vscode-toolbar-hoverBackground);
	}
	#container .error-output-actions li:focus-within {
		border-color: var(--theme-input-focus-border-color);
	}
	#container .error-output-actions a:focus {
		outline: 0;
	}
	#container .error-output-actions li a {
		color: var(--vscode-foreground);
		text-decoration: none;
	}
	#container .error-output-header a {
		padding-right: 12px;
	}
	`;
	document.body.appendChild(style);

	return {
		renderOutputItem: async (outputInfo, element, signal?: AbortSignal) => {
			element.classList.add('remove-padding');
			switch (outputInfo.mime) {
				case 'text/html':
				case 'image/svg+xml': {
					if (!ctx.workspace.isTrusted) {
						return;
					}

					await renderHTML(outputInfo, element, signal!, htmlHooks);
					break;
				}
				case 'application/javascript': {
					if (!ctx.workspace.isTrusted) {
						return;
					}

					renderJavascript(outputInfo, element, signal!, jsHooks);
					break;
				}
				case 'image/gif':
				case 'image/png':
				case 'image/jpeg':
				case 'image/git':
					{
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderImage(outputInfo, element);
						disposables.set(outputInfo.id, disposable);
					}
					break;
				case 'application/vnd.code.notebook.error':
					{
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderError(outputInfo, element, latestContext, ctx.workspace.isTrusted);
						disposables.set(outputInfo.id, disposable);
					}
					break;
				case 'application/vnd.code.notebook.stdout':
				case 'application/x.notebook.stdout':
				case 'application/x.notebook.stream':
					{
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderStream(outputInfo, element, false, latestContext);
						disposables.set(outputInfo.id, disposable);
					}
					break;
				case 'application/vnd.code.notebook.stderr':
				case 'application/x.notebook.stderr':
					{
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderStream(outputInfo, element, true, latestContext);
						disposables.set(outputInfo.id, disposable);
					}
					break;
				case 'text/plain':
					{
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderText(outputInfo, element, latestContext);
						disposables.set(outputInfo.id, disposable);
					}
					break;
				default:
					if (outputInfo.mime.indexOf('text/') > -1) {
						disposables.get(outputInfo.id)?.dispose();
						const disposable = renderText(outputInfo, element, latestContext);
						disposables.set(outputInfo.id, disposable);
					}
					break;
			}
			if (element.querySelector('div')) {
				element.querySelector('div')!.tabIndex = 0;
			}

		},
		disposeOutputItem: (id: string | undefined) => {
			if (id) {
				disposables.get(id)?.dispose();
			} else {
				disposables.forEach(d => d.dispose());
			}
		},
		experimental_registerHtmlRenderingHook: (hook: HtmlRenderingHook): IDisposable => {
			htmlHooks.add(hook);
			return {
				dispose: () => {
					htmlHooks.delete(hook);
				}
			};
		},
		experimental_registerJavaScriptRenderingHook: (hook: JavaScriptRenderingHook): IDisposable => {
			jsHooks.add(hook);
			return {
				dispose: () => {
					jsHooks.delete(hook);
				}
			};
		}
	};
};
