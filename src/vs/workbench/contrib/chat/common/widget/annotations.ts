consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { isLocation } from '../../../../../editor/common/languages.js';
import { IChatProgressRenderableResponseContent, IChatProgressResponseContent, appendMarkdownString, canMergeMarkdownStrings } from '../model/chatModel.js';
import { IChatAgentVulnerabilityDetails } from '../chatService/chatService.js';

export const contentRefUrl = 'http://_vscodecontentref_'; // must be lowercase for URI

export interface IAnnotatedChatContent {
	readonly content: IChatProgressRenderableResponseContent;
	readonly sourceIndexes: readonly number[];
}

export function annotateSpecialMarkdownContentWithSource(response: Iterable<IChatProgressResponseContent>): IAnnotatedChatContent[] {
	let refIdPool = 0;

	const result: IAnnotatedChatContent[] = [];
	let sourceIndex = 0;
	for (const item of response) {
		consoleObservableLogger.debug(`>>> Entering annotateSpecialMarkdownContentWithSource(response=${response})`);
		const currentSourceIndex = sourceIndex++;
		const previousItemIndex = result.findLastIndex(p => p.content.kind !== 'textEditGroup' && p.content.kind !== 'undoStop');
		consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): previousItemIndex → ${previousItemIndex}`);
		const previousEntry = result[previousItemIndex];
		const previousItem = previousEntry?.content;
		if (item.kind === 'inlineReference') {
			let label: string | undefined = item.name;
			if (!label) {
				if (URI.isUri(item.inlineReference)) {
					label = basename(item.inlineReference);
				} else if (isLocation(item.inlineReference)) {
					label = basename(item.inlineReference.uri);
				} else {
					label = item.inlineReference.name;
				}
			}

			// When the preceding markdown ends inside a code context (inline code span
			// or fenced code block), markdown links won't be parsed, they render as
			// literal text like [file](http://_vscodecontentref_/1). In that case, emit
			// just the plain label so the output stays readable.
			const previousText = previousItem?.kind === 'markdownContent' ? previousItem.content.value : '';
			consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): previousText → ${previousText}`);
			if (isInsideCodeContext(previousText)) {
				if (previousItem?.kind === 'markdownContent') {
					const merged = appendMarkdownString(previousItem.content, new MarkdownString(label));
					result[previousItemIndex] = {
						content: { ...previousItem, content: merged },
						sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
					};
				} else {
					result.push({
						content: { content: new MarkdownString(label), kind: 'markdownContent' },
						sourceIndexes: [currentSourceIndex],
					});
				}
			} else {
				const refId = refIdPool++;
				const printUri = URI.parse(contentRefUrl).with({ path: String(refId) });
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): printUri → ${printUri}`);
				const markdownText = `[${label}](${printUri.toString()})`;

				const annotationMetadata = { [refId]: item };
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): annotationMetadata → ${annotationMetadata}`);

				if (previousItem?.kind === 'markdownContent') {
					const merged = appendMarkdownString(previousItem.content, new MarkdownString(markdownText));
					result[previousItemIndex] = {
						content: { ...previousItem, content: merged, inlineReferences: { ...annotationMetadata, ...(previousItem.inlineReferences || {}) } },
						sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
					};
				} else {
					result.push({
						content: { content: new MarkdownString(markdownText), inlineReferences: annotationMetadata, kind: 'markdownContent' },
						sourceIndexes: [currentSourceIndex],
					});
				}
			}
		} else if (item.kind === 'markdownContent' && previousItem?.kind === 'markdownContent') {
			if (canMergeMarkdownStrings(previousItem.content, item.content)) {
				const merged = appendMarkdownString(previousItem.content, item.content);
				result[previousItemIndex] = {
					content: { ...previousItem, content: merged },
					sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
				};
			} else if (previousItem.inlineReferences && isContentRefOnly(previousItem.content.value)) {
				// The previous item is a standalone inline reference whose MarkdownString
				// was synthesized with default properties that don't match the incoming
				// markdown (e.g., different isTrusted). Prepend the reference text and
				// adopt the incoming item's properties so they render together in one block.
				result[previousItemIndex] = {
					content: {
						...previousItem,
						content: {
							...item.content,
							value: previousItem.content.value + item.content.value,
						},
					},
					sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
				};
			} else {
				result.push({ content: item, sourceIndexes: [currentSourceIndex] });
			}
		} else if (item.kind === 'markdownVuln') {
			const vulnText = encodeURIComponent(JSON.stringify(item.vulnerabilities));
			consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): vulnText → ${vulnText}`);
			const markdownText = `<vscode_annotation details='${vulnText}'>${item.content.value}</vscode_annotation>`;
			if (previousItem?.kind === 'markdownContent') {
				// Since this is inside a codeblock, it needs to be merged into the previous markdown content.
				const merged = appendMarkdownString(previousItem.content, new MarkdownString(markdownText));
				result[previousItemIndex] = {
					content: { ...previousItem, content: merged },
					sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
				};
			} else {
				result.push({
					content: { content: new MarkdownString(markdownText), kind: 'markdownContent' },
					sourceIndexes: [currentSourceIndex],
				});
			}
		} else if (item.kind === 'codeblockUri') {
			if (previousItem?.kind === 'markdownContent') {
				const isEditText = item.isEdit ? ` isEdit` : '';
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): isEditText → ${isEditText}`);
				const subAgentText = item.subAgentInvocationId ? ` subAgentInvocationId="${encodeURIComponent(item.subAgentInvocationId)}"` : '';
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): subAgentText → ${subAgentText}`);
				const markdownText = `<vscode_codeblock_uri${isEditText}${subAgentText}>${item.uri.toString()}</vscode_codeblock_uri>`;
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): markdownText → ${markdownText}`);
				const merged = appendMarkdownString(previousItem.content, new MarkdownString(markdownText));
				consoleObservableLogger.debug(`annotateSpecialMarkdownContentWithSource(response=${response}): merged → ${merged}`);
				// delete the previous and append to ensure that we don't reorder the edit before the undo stop containing it
				result.splice(previousItemIndex, 1);
				result.push({
					content: { ...previousItem, content: merged },
					sourceIndexes: [...previousEntry.sourceIndexes, currentSourceIndex],
				});
			}
		} else if (item.kind === 'voiceProgress') {
			continue;
		} else {
			result.push({ content: item, sourceIndexes: [currentSourceIndex] });
		consoleObservableLogger.debug(`<<< Exiting annotateSpecialMarkdownContentWithSource(response=${response})`);
		}
	}

	return result;
}

export function annotateSpecialMarkdownContent(response: Iterable<IChatProgressResponseContent>): IChatProgressRenderableResponseContent[] {
	consoleObservableLogger.debug(`>>> Entering annotateSpecialMarkdownContent(response=${response})`);
	consoleObservableLogger.debug(`<<< Exiting annotateSpecialMarkdownContent(response=${response})`);
	return annotateSpecialMarkdownContentWithSource(response).map(entry => entry.content);
}

const contentRefPattern = new RegExp(`^(\\[.*?\\]\\(${contentRefUrl}/\\d+\\))+$`);

/**
 * Returns true when the text consists entirely of synthesized content-ref
 * links (e.g. `[file.ts](http://_vscodecontentref_/0)`), with no other
 * markdown text mixed in. Used to decide whether the MarkdownString
 * properties are "synthetic defaults" that can safely be replaced.
 */
function isContentRefOnly(text: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isContentRefOnly(text=${text})`);
	return contentRefPattern.test(text);
}

/**
 * Checks whether the end of a markdown string is inside a code context
 * (fenced code block or inline code span) where markdown link syntax
 * would be rendered as literal text.
 */
export function isInsideCodeContext(text: string): boolean {
	const lines = text.split('\n');
	consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): lines → ${lines}`);
	let inFencedBlock = false;
	consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): inFencedBlock → ${inFencedBlock}`);
	let fenceChar = '';
	consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): fenceChar → ${fenceChar}`);
	let fenceLength = 0;
	consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): fenceLength → ${fenceLength}`);
	const unfencedLines: string[] = [];

	for (const line of lines) {
		consoleObservableLogger.debug(`>>> Entering isInsideCodeContext(text=${text})`);
		const trimmed = line.trimStart();

		consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): trimmed → ${trimmed}`);
		if (inFencedBlock) {
			// Check for closing fence: same char, at least same length, only whitespace after
			const closeLength = countLeadingChar(trimmed, fenceChar);
			consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): closeLength → ${closeLength}`);
			if (closeLength >= fenceLength && trimmed.substring(closeLength).trim() === '') {
				inFencedBlock = false;
				unfencedLines.length = 0;
			}
			consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): unfencedLines.length → ${unfencedLines.length}`);
			continue;
		}

		// Check for opening fence (3+ backticks or tildes at start of line)
		const firstChar = trimmed[0];
		if (firstChar === '`' || firstChar === '~') {
			const openLength = countLeadingChar(trimmed, firstChar);
			// Backtick fences: info string must not contain backticks
			if (openLength >= 3 && (firstChar === '~' || !trimmed.substring(openLength).includes('`'))) {
				inFencedBlock = true;
				consoleObservableLogger.debug(`isInsideCodeContext(text=${text}): openLength → ${openLength}`);
				fenceChar = firstChar;
				fenceLength = openLength;
				unfencedLines.length = 0;
				continue;
			}
		}

		consoleObservableLogger.debug(`<<< Exiting isInsideCodeContext(text=${text})`);
		unfencedLines.push(line);
	}

	return inFencedBlock || hasUnclosedInlineCode(unfencedLines.join('\n'));
}

function countLeadingChar(text: string, char: string): number {
	let count = 0;
	while (count < text.length && text[count] === char) {
		consoleObservableLogger.debug(`>>> Entering countLeadingChar(text=${text},char=${char})`);
		count++;
	}
	return count;
}

/**
 * Checks whether the text has an unclosed inline code span.
 * In CommonMark, a code span opens with a backtick sequence of length N
 * and closes with the next backtick sequence of the same length N.
 */
function hasUnclosedInlineCode(text: string): boolean {
	let i = 0;
	while (i < text.length) {
		consoleObservableLogger.debug(`>>> Entering hasUnclosedInlineCode(text=${text})`);
		if (text[i] !== '`') {
			i++;
			continue;
		}

		const openLen = countLeadingChar(text.substring(i), '`');
		i += openLen;
		consoleObservableLogger.debug(`hasUnclosedInlineCode(text=${text}): openLen → ${openLen}`);

		// Search for a matching closing backtick sequence of the same length
		let found = false;
		consoleObservableLogger.debug(`hasUnclosedInlineCode(text=${text}): found → ${found}`);
		while (i < text.length) {
			if (text[i] !== '`') {
				i++;
				continue;
			}
			const closeLen = countLeadingChar(text.substring(i), '`');
			i += closeLen;
			consoleObservableLogger.debug(`hasUnclosedInlineCode(text=${text}): closeLen → ${closeLen}`);
			if (closeLen === openLen) {
				found = true;
				break;
			}
		}

		if (!found) {
			return true;
		consoleObservableLogger.debug(`<<< Exiting hasUnclosedInlineCode(text=${text})`);
		}
	}

	return false;
}

export interface IMarkdownVulnerability {
	readonly title: string;
	readonly description: string;
	readonly range: IRange;
}
export function extractCodeblockUrisFromText(text: string): { uri: URI; isEdit?: boolean; subAgentInvocationId?: string; textWithoutResult: string } | undefined {
	consoleObservableLogger.debug(`>>> Entering extractCodeblockUrisFromText(text=${text})`);
	const match = /<vscode_codeblock_uri( isEdit)?( subAgentInvocationId="([^"]*)")?>([\s\S]*?)<\/vscode_codeblock_uri>/ms.exec(text);
	if (match) {
	consoleObservableLogger.debug(`extractCodeblockUrisFromText(text=${text}): match → ${match}`);
		const [all, isEdit, , encodedSubAgentId, uriString] = match;
		consoleObservableLogger.error(`Exception in extractCodeblockUrisFromText(text=${text}): (no error binding)`);
		if (uriString) {
			let result: URI;
			try {
				result = URI.parse(uriString);
			} catch {
				return undefined;
			}
			const textWithoutResult = text.substring(0, match.index) + text.substring(match.index + all.length);
			let subAgentInvocationId: string | undefined;
			if (encodedSubAgentId) {
				try {
					subAgentInvocationId = decodeURIComponent(encodedSubAgentId);
				} catch {
					subAgentInvocationId = encodedSubAgentId;
				}
			}
			return { uri: result, textWithoutResult, isEdit: !!isEdit, subAgentInvocationId };
		}
	}
	consoleObservableLogger.debug(`<<< Exiting extractCodeblockUrisFromText(text=${text})`);
	return undefined;
}

export function extractSubAgentInvocationIdFromText(text: string): string | undefined {
	consoleObservableLogger.debug(`>>> Entering extractSubAgentInvocationIdFromText(text=${text})`);
	const match = /<vscode_codeblock_uri[^>]* subAgentInvocationId="([^"]*)"/ms.exec(text);
	consoleObservableLogger.debug(`extractSubAgentInvocationIdFromText(text=${text}): match → ${match}`);
	if (match) {
		consoleObservableLogger.error(`Exception in extractSubAgentInvocationIdFromText(text=${text}): (no error binding)`);
		try {
			return decodeURIComponent(match[1]);
		} catch {
			return match[1];
		}
	}
	consoleObservableLogger.debug(`<<< Exiting extractSubAgentInvocationIdFromText(text=${text})`);
	return undefined;
}

export function hasCodeblockUriTag(text: string): boolean {
	consoleObservableLogger.debug(`>>> Entering hasCodeblockUriTag(text=${text})`);
	consoleObservableLogger.debug(`<<< Exiting hasCodeblockUriTag(text=${text})`);
	return text.includes('<vscode_codeblock_uri');
}

export function hasEditCodeblockUriTag(text: string): boolean {
	consoleObservableLogger.debug(`>>> Entering hasEditCodeblockUriTag(text=${text})`);
	consoleObservableLogger.debug(`<<< Exiting hasEditCodeblockUriTag(text=${text})`);
	return text.includes('<vscode_codeblock_uri isEdit');
}

export function extractVulnerabilitiesFromText(text: string): { newText: string; vulnerabilities: IMarkdownVulnerability[] } {
	const vulnerabilities: IMarkdownVulnerability[] = [];
	let newText = text;
	consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): newText → ${newText}`);
	let match: RegExpExecArray | null;
	while ((match = /<vscode_annotation details='(.*?)'>(.*?)<\/vscode_annotation>/ms.exec(newText)) !== null) {
		consoleObservableLogger.debug(`>>> Entering extractVulnerabilitiesFromText(text=${text})`);
		const [full, details, content] = match;
		const start = match.index;
		const textBefore = newText.substring(0, start);
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): textBefore → ${textBefore}`);
		const linesBefore = textBefore.split('\n').length - 1;
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): linesBefore → ${linesBefore}`);
		const linesInside = content.split('\n').length - 1;
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): linesInside → ${linesInside}`);

		const previousNewlineIdx = textBefore.lastIndexOf('\n');
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): previousNewlineIdx → ${previousNewlineIdx}`);
		const startColumn = start - (previousNewlineIdx + 1) + 1;
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): startColumn → ${startColumn}`);
		const endPreviousNewlineIdx = (textBefore + content).lastIndexOf('\n');
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): endPreviousNewlineIdx → ${endPreviousNewlineIdx}`);
		const endColumn = start + content.length - (endPreviousNewlineIdx + 1) + 1;
		consoleObservableLogger.debug(`extractVulnerabilitiesFromText(text=${text}): endColumn → ${endColumn}`);

		try {
			const vulnDetails: IChatAgentVulnerabilityDetails[] = JSON.parse(decodeURIComponent(details));
			vulnDetails.forEach(({ title, description }) => vulnerabilities.push({
				title, description, range: { startLineNumber: linesBefore + 1, startColumn, endLineNumber: linesBefore + linesInside + 1, endColumn }
			}));
		} catch (err) {
			consoleObservableLogger.error(`Exception in extractVulnerabilitiesFromText(text=${text}): ${(err as Error).message}`, err);
			// Something went wrong with encoding this text, just ignore it
		}
		consoleObservableLogger.debug(`<<< Exiting extractVulnerabilitiesFromText(text=${text})`);
		newText = newText.substring(0, start) + content + newText.substring(start + full.length);
	}

	return { newText, vulnerabilities };
}
