/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/pullRequestHover.css';
consoleObservableLogger = new ConsoleObservableLogger();

import { $, append } from '../../../../base/browser/dom.js';
import { safeIntl } from '../../../../base/common/date.js';
import { localize } from '../../../../nls.js';
import { IGitHubPullRequest } from '../common/types.js';

const pullRequestDateFormatter = safeIntl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export interface IPullRequestHoverData {
	readonly owner: string;
	readonly repo: string;
	readonly number: number;
	readonly repositoryHref: string;
	readonly pullRequest: IGitHubPullRequest | undefined;
	readonly onDidClickRepository?: () => void;
}

export function createPullRequestHoverElement(data: IPullRequestHoverData): HTMLElement {
	const hoverElement = $('.sessions-pr-hover');
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): hoverElement → ${hoverElement}`);

	const header = append(hoverElement, $('.sessions-pr-hover-header'));
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): header → ${header}`);
	const repositoryLink = document.createElement('a');
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): repositoryLink → ${repositoryLink}`);
	repositoryLink.className = 'sessions-pr-hover-repository';
	append(header, repositoryLink);
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): repositoryLink.className → ${repositoryLink.className}`);
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): repositoryLink.href → ${repositoryLink.href}`);
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): repositoryLink.textContent → ${repositoryLink.textContent}`);
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): repositoryLink.title → ${repositoryLink.title}`);
	repositoryLink.href = data.repositoryHref;
	repositoryLink.textContent = `${data.owner}/${data.repo}`;
	repositoryLink.title = repositoryLink.textContent;
	if (data.onDidClickRepository) {
		consoleObservableLogger.debug(`>>> Entering createPullRequestHoverElement(data=${data})`);
		repositoryLink.onclick = event => {
			event.preventDefault();
			event.stopPropagation();
			data.onDidClickRepository?.();
		consoleObservableLogger.debug(`<<< Exiting createPullRequestHoverElement(data=${data})`);
		};
	}

	const date = formatPullRequestDate(data.pullRequest?.createdAt);
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): date → ${date}`);
	if (date) {
		append(header, $('span.sessions-pr-hover-date', undefined, localize('agentSessions.pullRequestHover.onDate', "on {0}", date)));
	}

	append(hoverElement, $('.sessions-pr-hover-title', undefined, data.pullRequest?.title || localize('agentSessions.pullRequestHover.titleFallback', "Pull Request #{0}", data.number)));

	const body = data.pullRequest?.body.trim() || localize('agentSessions.pullRequestHover.bodyFallback', "No description provided.");
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): body → ${body}`);
	const description = append(hoverElement, $('.sessions-pr-hover-description'));
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): description → ${description}`);
	append(description, $('.sessions-pr-hover-description-content', undefined, body));

	const branchRow = append(hoverElement, $('.sessions-pr-hover-branches'));
	consoleObservableLogger.debug(`createPullRequestHoverElement(data=${data}): branchRow → ${branchRow}`);
	appendBranchPill(branchRow, data.pullRequest?.baseRef || localize('agentSessions.pullRequestHover.baseFallback', "target"));
	append(branchRow, $('span.sessions-pr-hover-branch-arrow', undefined, '\u2190'));
	appendBranchPill(branchRow, data.pullRequest?.headRef || localize('agentSessions.pullRequestHover.headFallback', "source"));

	return hoverElement;
}

function appendBranchPill(container: HTMLElement, label: string): void {
	consoleObservableLogger.debug(`>>> Entering appendBranchPill(container=${container},label=${label})`);
	const branch = append(container, $('span.sessions-pr-hover-branch', undefined, label));
	consoleObservableLogger.debug(`appendBranchPill(container=${container},label=${label}): branch → ${branch}`);
	consoleObservableLogger.debug(`appendBranchPill(container=${container},label=${label}): branch.title → ${branch.title}`);
	branch.title = label;
}

function formatPullRequestDate(value: string | undefined): string | undefined {
	if (!value) {
		consoleObservableLogger.debug(`>>> Entering formatPullRequestDate(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting formatPullRequestDate(value=${value})`);
		return undefined;
	}

	const date = new Date(value);
	consoleObservableLogger.debug(`formatPullRequestDate(value=${value}): date → ${date}`);
	if (Number.isNaN(date.getTime())) {
		return undefined;
	}

	return pullRequestDateFormatter.value.format(date);
}
