/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/issueHover.css';
consoleObservableLogger = new ConsoleObservableLogger();

import { $, append } from '../../../../base/browser/dom.js';
import { safeIntl } from '../../../../base/common/date.js';
import { localize } from '../../../../nls.js';
import { IGitHubIssue } from '../common/types.js';

const issueDateFormatter = safeIntl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export interface IIssueHoverData {
	readonly owner: string;
	readonly repo: string;
	readonly number: number;
	readonly repositoryHref: string;
	readonly issue: IGitHubIssue | undefined;
	readonly onDidClickRepository?: () => void;
}

export function createIssueHoverElement(data: IIssueHoverData): HTMLElement {
	const hoverElement = $('.sessions-issue-hover');
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): hoverElement → ${hoverElement}`);

	const header = append(hoverElement, $('.sessions-issue-hover-header'));
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): header → ${header}`);
	const repositoryLink = document.createElement('a');
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): repositoryLink → ${repositoryLink}`);
	repositoryLink.className = 'sessions-issue-hover-repository';
	append(header, repositoryLink);
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): repositoryLink.className → ${repositoryLink.className}`);
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): repositoryLink.href → ${repositoryLink.href}`);
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): repositoryLink.textContent → ${repositoryLink.textContent}`);
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): repositoryLink.title → ${repositoryLink.title}`);
	repositoryLink.href = data.repositoryHref;
	repositoryLink.textContent = `${data.owner}/${data.repo}#${data.number}`;
	repositoryLink.title = repositoryLink.textContent;
	if (data.onDidClickRepository) {
		consoleObservableLogger.debug(`>>> Entering createIssueHoverElement(data=${data})`);
		repositoryLink.onclick = event => {
			event.preventDefault();
			event.stopPropagation();
			data.onDidClickRepository?.();
		consoleObservableLogger.debug(`<<< Exiting createIssueHoverElement(data=${data})`);
		};
	}

	const date = formatIssueDate(data.issue?.createdAt);
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): date → ${date}`);
	if (date) {
		append(header, $('span.sessions-issue-hover-date', undefined, localize('agentSessions.issueHover.onDate', "on {0}", date)));
	}

	append(hoverElement, $('.sessions-issue-hover-title', undefined, data.issue?.title || localize('agentSessions.issueHover.titleFallback', "Issue #{0}", data.number)));

	const body = data.issue?.body.trim() || localize('agentSessions.issueHover.bodyFallback', "No description provided.");
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): body → ${body}`);
	const description = append(hoverElement, $('.sessions-issue-hover-description'));
	consoleObservableLogger.debug(`createIssueHoverElement(data=${data}): description → ${description}`);
	append(description, $('.sessions-issue-hover-description-content', undefined, body));

	return hoverElement;
}

function formatIssueDate(value: string | undefined): string | undefined {
	if (!value) {
		consoleObservableLogger.debug(`>>> Entering formatIssueDate(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting formatIssueDate(value=${value})`);
		return undefined;
	}

	const date = new Date(value);
	consoleObservableLogger.debug(`formatIssueDate(value=${value}): date → ${date}`);
	if (Number.isNaN(date.getTime())) {
		return undefined;
	}

	return issueDateFormatter.value.format(date);
}
