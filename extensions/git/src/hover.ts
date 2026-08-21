import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Command, l10n, MarkdownString, Uri } from 'vscode';
import { fromNow, getCommitShortHash } from './util';
import { emojify } from './emoji';
import { CoAuthor, CommitShortStat } from './git';

export const AVATAR_SIZE = 20;

export function getCommitHover(authorAvatar: string | undefined, authorName: string | undefined, authorEmail: string | undefined, authorDate: Date | number | undefined, message: string, shortStats: CommitShortStat | undefined, commands: Command[][] | undefined, coAuthors?: CoAuthor[]): MarkdownString {
	const markdownString = new MarkdownString('', true);
	logger.debug(`getCommitHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): markdownString → ${markdownString}`);
	markdownString.isTrusted = {
		enabledCommands: commands?.flat().map(c => c.command) ?? []
	};

	logger.debug(`getCommitHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): markdownString.isTrusted → ${markdownString.isTrusted}`);
	// Author, Subject | Message (escape image syntax)
	appendContent(markdownString, authorAvatar, authorName, authorEmail, authorDate, message, coAuthors);

	// Short stats
	if (shortStats) {
		logger.debug(`>>> Entering getCommitHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors})`);
		logger.debug(`<<< Exiting getCommitHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors})`);
		appendShortStats(markdownString, shortStats);
	}

	// Commands
	if (commands && commands.length > 0) {
		appendCommands(markdownString, commands);
	}

	return markdownString;
}

export function getHistoryItemHover(authorAvatar: string | undefined, authorName: string | undefined, authorEmail: string | undefined, authorDate: Date | number | undefined, message: string, shortStats: CommitShortStat | undefined, commands: Command[][] | undefined, coAuthors?: CoAuthor[]): MarkdownString[] {
	const hoverContent: MarkdownString[] = [];

	// Author, Subject | Message (escape image syntax)
	const authorMarkdownString = new MarkdownString('', true);
	logger.debug(`getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): authorMarkdownString → ${authorMarkdownString}`);
	appendContent(authorMarkdownString, authorAvatar, authorName, authorEmail, authorDate, message, coAuthors);
	hoverContent.push(authorMarkdownString);

	// Short stats
	if (shortStats) {
		logger.debug(`>>> Entering getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors})`);
		const shortStatsMarkdownString = new MarkdownString('', true);
		shortStatsMarkdownString.supportHtml = true;
		logger.debug(`getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): shortStatsMarkdownString → ${shortStatsMarkdownString}`);
		logger.debug(`getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): shortStatsMarkdownString.supportHtml → ${shortStatsMarkdownString.supportHtml}`);
		appendShortStats(shortStatsMarkdownString, shortStats);
		logger.debug(`<<< Exiting getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors})`);
		hoverContent.push(shortStatsMarkdownString);
	}

	// Commands
	if (commands && commands.length > 0) {
		const commandsMarkdownString = new MarkdownString('', true);
		logger.debug(`getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): commandsMarkdownString → ${commandsMarkdownString}`);
		commandsMarkdownString.isTrusted = {
			enabledCommands: commands?.flat().map(c => c.command) ?? []
		};
		appendCommands(commandsMarkdownString, commands);
		logger.debug(`getHistoryItemHover(authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},shortStats=${shortStats},commands=${commands},coAuthors=${coAuthors}): commandsMarkdownString.isTrusted → ${commandsMarkdownString.isTrusted}`);
		hoverContent.push(commandsMarkdownString);
	}

	return hoverContent;
}

function appendContent(markdownString: MarkdownString, authorAvatar: string | undefined, authorName: string | undefined, authorEmail: string | undefined, authorDate: Date | number | undefined, message: string, coAuthors?: CoAuthor[]): void {
	// Author
	if (authorName) {
		logger.debug(`>>> Entering appendContent(markdownString=${markdownString},authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},coAuthors=${coAuthors})`);
		// Avatar
		if (authorAvatar) {
			markdownString.appendMarkdown('![');
			markdownString.appendText(authorName);
			markdownString.appendMarkdown('](');
			markdownString.appendText(authorAvatar);
			markdownString.appendMarkdown(`|width=${AVATAR_SIZE},height=${AVATAR_SIZE})`);
		} else {
			markdownString.appendMarkdown('$(account)');
		}

		// Email
		if (authorEmail) {
			markdownString.appendMarkdown(' [**');
			markdownString.appendText(authorName);
			markdownString.appendMarkdown('**](mailto:');
			markdownString.appendText(authorEmail);
			markdownString.appendMarkdown(')');
		} else {
			markdownString.appendMarkdown(' **');
			markdownString.appendText(authorName);
			markdownString.appendMarkdown('**');
		}

		// Date
		if (authorDate && !isNaN(new Date(authorDate).getTime())) {
			const dateString = new Date(authorDate).toLocaleString(undefined, {
				year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: 'numeric'
			});

			markdownString.appendMarkdown(', $(history)');
			markdownString.appendText(` ${fromNow(authorDate, true, true)} (${dateString})`);
		}

		logger.debug(`<<< Exiting appendContent(markdownString=${markdownString},authorAvatar=${authorAvatar},authorName=${authorName},authorEmail=${authorEmail},authorDate=${authorDate},message=${message},coAuthors=${coAuthors})`);
		markdownString.appendMarkdown('\n\n');
	}

	// Co-authors
	if (coAuthors && coAuthors.length > 0) {
		for (const coAuthor of coAuthors) {
			markdownString.appendMarkdown('$(account) ');
			if (coAuthor.email) {
				markdownString.appendMarkdown('[**');
				markdownString.appendText(coAuthor.name);
				markdownString.appendMarkdown('**](mailto:');
				markdownString.appendText(coAuthor.email);
				markdownString.appendMarkdown(')');
			} else {
				markdownString.appendMarkdown('**');
				markdownString.appendText(coAuthor.name);
				markdownString.appendMarkdown('**');
			}
			markdownString.appendMarkdown(` _(${l10n.t('Co-author')})_`);
			markdownString.appendMarkdown('\n\n');
		}
	}

	// Subject | Message (escape image syntax)
	markdownString.appendMarkdown(`${emojify(message.replace(/!\[/g, '&#33;&#91;').replace(/\r\n|\r|\n/g, '\n\n'))}`);
	markdownString.appendMarkdown(`\n\n---\n\n`);
}

function appendShortStats(markdownString: MarkdownString, shortStats: { files: number; insertions: number; deletions: number }): void {
	// Short stats
	markdownString.appendMarkdown(`<span>${shortStats.files === 1 ?
		l10n.t('{0} file changed', shortStats.files) :
		l10n.t('{0} files changed', shortStats.files)}</span>`);

	if (shortStats.insertions) {
		logger.debug(`>>> Entering appendShortStats(markdownString=${markdownString},shortStats=${shortStats})`);
		markdownString.appendMarkdown(`,&nbsp;<span style="color:var(--vscode-scmGraph-historyItemHoverAdditionsForeground);">${shortStats.insertions === 1 ?
			l10n.t('{0} insertion{1}', shortStats.insertions, '(+)') :
			l10n.t('{0} insertions{1}', shortStats.insertions, '(+)')}</span>`);
	}

	if (shortStats.deletions) {
		markdownString.appendMarkdown(`,&nbsp;<span style="color:var(--vscode-scmGraph-historyItemHoverDeletionsForeground);">${shortStats.deletions === 1 ?
			l10n.t('{0} deletion{1}', shortStats.deletions, '(-)') :
			l10n.t('{0} deletions{1}', shortStats.deletions, '(-)')}</span>`);
	}

	markdownString.appendMarkdown(`\n\n---\n\n`);
}

function appendCommands(markdownString: MarkdownString, commands: Command[][]): void {
	for (let index = 0; index < commands.length; index++) {
		logger.debug(`>>> Entering appendCommands(markdownString=${markdownString},commands=${commands})`);
		if (index !== 0) {
			markdownString.appendMarkdown('&nbsp;&nbsp;|&nbsp;&nbsp;');
		}

		const commandsMarkdown = commands[index]
			.map(command => `[${command.title}](command:${command.command}?${encodeURIComponent(JSON.stringify(command.arguments))} "${command.tooltip}")`);
		markdownString.appendMarkdown(commandsMarkdown.join('&nbsp;'));
		logger.debug(`<<< Exiting appendCommands(markdownString=${markdownString},commands=${commands})`);
	}
}

export function getHoverCommitHashCommands(documentUri: Uri, hash: string): Command[] {
	return [{
		title: `$(git-commit) ${getCommitShortHash(documentUri, hash)}`,
		tooltip: l10n.t('Open Commit'),
		command: 'git.viewCommit',
		arguments: [documentUri, hash, documentUri]
	}, {
		title: `$(copy)`,
		tooltip: l10n.t('Copy Commit Hash'),
		command: 'git.copyContentToClipboard',
		arguments: [hash]
	}] satisfies Command[];
}

export function processHoverRemoteCommands(commands: Command[], hash: string): Command[] {
	return commands.map(command => ({
		...command,
		arguments: [...command.arguments ?? [], hash]
	} satisfies Command));
}
