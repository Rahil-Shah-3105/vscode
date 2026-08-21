consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendEscapedMarkdownCodeBlockFence, escapeMarkdownSyntaxTokens } from '../../../base/common/htmlContent.js';
import { escape } from '../../../base/common/strings.js';

function escapeMarkdownText(value: string): string {
	consoleObservableLogger.debug(`>>> Entering escapeMarkdownText(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting escapeMarkdownText(value=${value})`);
	return escapeMarkdownSyntaxTokens(escape(value));
}

export function markdownText(value: string): string {
	consoleObservableLogger.debug(`>>> Entering markdownText(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting markdownText(value=${value})`);
	return escapeMarkdownText(value).replace(/\r?\n/g, ' ');
}

function markdownTableCell(value: string): string {
	consoleObservableLogger.debug(`>>> Entering markdownTableCell(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting markdownTableCell(value=${value})`);
	return escapeMarkdownText(value)
		.replace(/\r?\n/g, '<br>')
		.replace(/\|/g, '\\|');
}

export function markdownTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
	for (const row of rows) {
		consoleObservableLogger.debug(`>>> Entering markdownTable(headers=${headers},rows=${rows})`);
		if (row.length !== headers.length) {
			throw new Error(`Markdown table row has ${row.length} cells; expected ${headers.length}.`);
		consoleObservableLogger.debug(`<<< Exiting markdownTable(headers=${headers},rows=${rows})`);
		}
	}

	const lines = [
		`| ${headers.map(markdownTableCell).join(' | ')} |`,
		`| ${headers.map(() => '---').join(' | ')} |`,
		...rows.map(row => `| ${row.map(markdownTableCell).join(' | ')} |`)
	];
	return `${lines.join('\n')}\n\n`;
}

export function markdownJsonBlock(value: unknown): string {
	consoleObservableLogger.debug(`>>> Entering markdownJsonBlock(value=${value})`);
	const serialized = JSON.stringify(value ?? {}, null, 2) ?? 'null';
	consoleObservableLogger.debug(`markdownJsonBlock(value=${value}): serialized → ${serialized}`);
	return `${appendEscapedMarkdownCodeBlockFence(serialized, 'json')}\n\n`;
}

export function markdownDetails(summary: string, content: string): string {
	consoleObservableLogger.debug(`>>> Entering markdownDetails(summary=${summary},content=${content})`);
	const safeSummary = escape(summary).replace(/\r?\n/g, ' ');
	consoleObservableLogger.debug(`markdownDetails(summary=${summary},content=${content}): safeSummary → ${safeSummary}`);
	return `<details>\n<summary>${safeSummary}</summary>\n\n${content.trimEnd()}\n\n</details>\n\n`;
}
