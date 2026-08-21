import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { handleANSIOutput } from './ansi';
import { LinkOptions } from './linkify';
import { OutputElementOptions, OutputWithAppend } from './rendererTypes';
export const scrollableClass = 'scrollable';

const softScrollableLineLimit = 5000;
const hardScrollableLineLimit = 8000;

/**
 * Output is Truncated. View as a [scrollable element] or open in a [text editor]. Adjust cell output [settings...]
 */
function generateViewMoreElement(outputId: string) {
logger.debug(`>>> Entering generateViewMoreElement(outputId=${outputId})`);

	const container = document.createElement('div');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): container → ${container}`);
	container.classList.add('truncation-message');
	const first = document.createElement('span');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): first → ${first}`);
	first.textContent = 'Output is truncated. View as a ';
	container.appendChild(first);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): first.textContent → ${first.textContent}`);

	const viewAsScrollableLink = document.createElement('a');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): viewAsScrollableLink → ${viewAsScrollableLink}`);
	viewAsScrollableLink.textContent = 'scrollable element';
	viewAsScrollableLink.href = `command:cellOutput.enableScrolling?${outputId}`;
	logger.debug(`generateViewMoreElement(outputId=${outputId}): viewAsScrollableLink.textContent → ${viewAsScrollableLink.textContent}`);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): viewAsScrollableLink.href → ${viewAsScrollableLink.href}`);
	viewAsScrollableLink.ariaLabel = 'enable scrollable output';
	logger.debug(`generateViewMoreElement(outputId=${outputId}): viewAsScrollableLink.ariaLabel → ${viewAsScrollableLink.ariaLabel}`);
	container.appendChild(viewAsScrollableLink);

	const second = document.createElement('span');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): second → ${second}`);
	second.textContent = ' or open in a ';
	container.appendChild(second);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): second.textContent → ${second.textContent}`);

	const openInTextEditorLink = document.createElement('a');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): openInTextEditorLink → ${openInTextEditorLink}`);
	openInTextEditorLink.textContent = 'text editor';
	openInTextEditorLink.href = `command:workbench.action.openLargeOutput?${outputId}`;
	logger.debug(`generateViewMoreElement(outputId=${outputId}): openInTextEditorLink.textContent → ${openInTextEditorLink.textContent}`);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): openInTextEditorLink.href → ${openInTextEditorLink.href}`);
	openInTextEditorLink.ariaLabel = 'open output in text editor';
	logger.debug(`generateViewMoreElement(outputId=${outputId}): openInTextEditorLink.ariaLabel → ${openInTextEditorLink.ariaLabel}`);
	container.appendChild(openInTextEditorLink);

	const third = document.createElement('span');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): third → ${third}`);
	third.textContent = '. Adjust cell output ';
	container.appendChild(third);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): third.textContent → ${third.textContent}`);

	const layoutSettingsLink = document.createElement('a');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): layoutSettingsLink → ${layoutSettingsLink}`);
	layoutSettingsLink.textContent = 'settings';
	layoutSettingsLink.href = `command:workbench.action.openSettings?%5B%22%40tag%3AnotebookOutputLayout%22%5D`;
	logger.debug(`generateViewMoreElement(outputId=${outputId}): layoutSettingsLink.textContent → ${layoutSettingsLink.textContent}`);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): layoutSettingsLink.href → ${layoutSettingsLink.href}`);
	layoutSettingsLink.ariaLabel = 'notebook output settings';
	logger.debug(`generateViewMoreElement(outputId=${outputId}): layoutSettingsLink.ariaLabel → ${layoutSettingsLink.ariaLabel}`);
	container.appendChild(layoutSettingsLink);

	const fourth = document.createElement('span');
	logger.debug(`generateViewMoreElement(outputId=${outputId}): fourth → ${fourth}`);
	fourth.textContent = '...';
	container.appendChild(fourth);
	logger.debug(`generateViewMoreElement(outputId=${outputId}): fourth.textContent → ${fourth.textContent}`);

	logger.debug(`<<< Exiting generateViewMoreElement(outputId=${outputId})`);
	return container;
}

function generateNestedViewAllElement(outputId: string) {
	logger.debug(`>>> Entering generateNestedViewAllElement(outputId=${outputId})`);
	const container = document.createElement('div');

	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): container → ${container}`);
	const link = document.createElement('a');
	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): link → ${link}`);
	link.textContent = '...';
	link.href = `command:workbench.action.openLargeOutput?${outputId}`;
	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): link.textContent → ${link.textContent}`);
	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): link.href → ${link.href}`);
	link.ariaLabel = 'Open full output in text editor';
	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): link.ariaLabel → ${link.ariaLabel}`);
	link.title = 'Open full output in text editor';
	logger.debug(`generateNestedViewAllElement(outputId=${outputId}): link.title → ${link.title}`);
	link.style.setProperty('text-decoration', 'none');
	container.appendChild(link);

	logger.debug(`<<< Exiting generateNestedViewAllElement(outputId=${outputId})`);
	return container;
}

function truncatedArrayOfString(id: string, buffer: string[], linesLimit: number, linkOptions: LinkOptions) {
	logger.debug(`>>> Entering truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions})`);
	const container = document.createElement('div');
	container.setAttribute('data-vscode-context', JSON.stringify({
		webviewSection: 'text',
		outputId: id,
		'preventDefaultContextMenuItems': true
	}));
	const lineCount = buffer.length;
	logger.debug(`truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions}): container → ${container}`);

	if (lineCount <= linesLimit) {
		const spanElement = handleANSIOutput(buffer.join('\n'), linkOptions);
		logger.debug(`truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions}): spanElement → ${spanElement}`);
		container.appendChild(spanElement);
		return container;
	}

	container.appendChild(handleANSIOutput(buffer.slice(0, linesLimit - 5).join('\n'), linkOptions));

	// truncated piece
	const elipses = document.createElement('div');
	logger.debug(`truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions}): elipses → ${elipses}`);
	elipses.innerText = '...';
	container.appendChild(elipses);
	logger.debug(`truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions}): elipses.innerText → ${elipses.innerText}`);

	container.appendChild(handleANSIOutput(buffer.slice(lineCount - 5).join('\n'), linkOptions));

	container.appendChild(generateViewMoreElement(id));

	logger.debug(`<<< Exiting truncatedArrayOfString(id=${id},buffer=${buffer},linesLimit=${linesLimit},linkOptions=${linkOptions})`);
	return container;
}

function scrollableArrayOfString(id: string, buffer: string[], linkOptions: LinkOptions) {
	logger.debug(`>>> Entering scrollableArrayOfString(id=${id},buffer=${buffer},linkOptions=${linkOptions})`);
	const element = document.createElement('div');
	element.setAttribute('data-vscode-context', JSON.stringify({
		webviewSection: 'text',
		outputId: id,
		'preventDefaultContextMenuItems': true
	}));
	if (buffer.length > softScrollableLineLimit) {
		logger.debug(`scrollableArrayOfString(id=${id},buffer=${buffer},linkOptions=${linkOptions}): element → ${element}`);
		element.appendChild(generateNestedViewAllElement(id));
	}

	element.appendChild(handleANSIOutput(buffer.slice(-1 * softScrollableLineLimit).join('\n'), linkOptions));

	logger.debug(`<<< Exiting scrollableArrayOfString(id=${id},buffer=${buffer},linkOptions=${linkOptions})`);
	return element;
}

const outputLengths: Record<string, number> = {};

function appendScrollableOutput(element: HTMLElement, id: string, appended: string, linkOptions: LinkOptions) {
	logger.debug(`>>> Entering appendScrollableOutput(element=${element},id=${id},appended=${appended},linkOptions=${linkOptions})`);
	if (!outputLengths[id]) {
		outputLengths[id] = 0;
	}

	const buffer = appended.split(/\r\n|\r|\n/g);
	logger.debug(`appendScrollableOutput(element=${element},id=${id},appended=${appended},linkOptions=${linkOptions}): buffer → ${buffer}`);
	const appendedLength = buffer.length + outputLengths[id];
	// Only append outputs up to the hard limit of lines, then replace it with the last softLimit number of lines
	if (appendedLength > hardScrollableLineLimit) {
		return false;
	}
	else {
		element.appendChild(handleANSIOutput(buffer.join('\n'), linkOptions));
		outputLengths[id] = appendedLength;
	}
	logger.debug(`<<< Exiting appendScrollableOutput(element=${element},id=${id},appended=${appended},linkOptions=${linkOptions})`);
	return true;
}

export function createOutputContent(id: string, outputText: string, options: OutputElementOptions): HTMLElement {
	const { linesLimit, error, scrollable, trustHtml, linkifyFilePaths } = options;
	const linkOptions: LinkOptions = { linkifyFilePaths, trustHtml };
	const buffer = outputText.split(/\r\n|\r|\n/g);
	logger.debug(`createOutputContent(id=${id},outputText=${outputText},options=${options}): buffer → ${buffer}`);
	outputLengths[id] = outputLengths[id] = Math.min(buffer.length, softScrollableLineLimit);

	let outputElement: HTMLElement;
	if (scrollable) {
		logger.debug(`>>> Entering createOutputContent(id=${id},outputText=${outputText},options=${options})`);
		logger.debug(`<<< Exiting createOutputContent(id=${id},outputText=${outputText},options=${options})`);
		outputElement = scrollableArrayOfString(id, buffer, linkOptions);
	} else {
		outputElement = truncatedArrayOfString(id, buffer, linesLimit, linkOptions);
	}

	outputElement.setAttribute('output-item-id', id);
	if (error) {
		outputElement.classList.add('error');
	}

	return outputElement;
}

export function appendOutput(outputInfo: OutputWithAppend, existingContent: HTMLElement, options: OutputElementOptions) {
	logger.debug(`>>> Entering appendOutput(outputInfo=${outputInfo},existingContent=${existingContent},options=${options})`);
	const appendedText = outputInfo.appendedText?.();
	const linkOptions = { linkifyFilePaths: options.linkifyFilePaths, trustHtml: options.trustHtml };
	logger.debug(`appendOutput(outputInfo=${outputInfo},existingContent=${existingContent},options=${options}): appendedText → ${appendedText}`);
	// appending output only supported for scrollable ouputs currently
	if (appendedText && options.scrollable) {
		if (appendScrollableOutput(existingContent, outputInfo.id, appendedText, linkOptions)) {
			return;
		}
	}

	const newContent = createOutputContent(outputInfo.id, outputInfo.text(), options);
	logger.debug(`appendOutput(outputInfo=${outputInfo},existingContent=${existingContent},options=${options}): newContent → ${newContent}`);
	existingContent.replaceWith(newContent);
	while (newContent.nextSibling) {
		// clear out any stale content if we had previously combined streaming outputs into this one
		newContent.nextSibling.remove();
	logger.debug(`<<< Exiting appendOutput(outputInfo=${outputInfo},existingContent=${existingContent},options=${options})`);
	}

}

