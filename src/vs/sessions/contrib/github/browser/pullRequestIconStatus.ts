consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IReaderWithStore } from '../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { IGitHubInfo } from '../../../services/sessions/common/session.js';
import { computePullRequestIcon, GitHubCIOverallStatus, GitHubPullRequestState, IGitHubPullRequest, IPullRequestIconStatus } from '../common/types.js';
import { IGitHubService } from './githubService.js';
import { IPullRequestIconCache } from './pullRequestIconCache.js';

/**
 * Reads the live {@link IPullRequestIconStatus} for a pull request from the shared
 * CI and review-thread models. The status only refines open, non-draft pull requests
 * (where a failing CI check or an unresolved review comment changes the icon), so for
 * draft, closed, or merged pull requests an empty status is returned.
 */
export function computePullRequestIconStatus(reader: IReaderWithStore, gitHubService: IGitHubService, owner: string, repo: string, livePR: IGitHubPullRequest): IPullRequestIconStatus {
	if (livePR.isDraft || livePR.state !== GitHubPullRequestState.Open) {
		consoleObservableLogger.debug(`>>> Entering computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR})`);
		consoleObservableLogger.debug(`<<< Exiting computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR})`);
		return {};
	}

	const ciRef = reader.store.add(gitHubService.createPullRequestCIModelReference(owner, repo, livePR.number, livePR.headSha));
	consoleObservableLogger.debug(`computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR}): ciRef → ${ciRef}`);
	const hasFailingChecks = ciRef.object.overallStatus.read(reader) === GitHubCIOverallStatus.Failure;
	consoleObservableLogger.debug(`computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR}): hasFailingChecks → ${hasFailingChecks}`);

	const reviewThreadsRef = reader.store.add(gitHubService.createPullRequestReviewThreadsModelReference(owner, repo, livePR.number));
	consoleObservableLogger.debug(`computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR}): reviewThreadsRef → ${reviewThreadsRef}`);
	const hasUnresolvedComments = reviewThreadsRef.object.reviewThreads.read(reader).some(thread => !thread.isResolved);
	consoleObservableLogger.debug(`computePullRequestIconStatus(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR}): hasUnresolvedComments → ${hasUnresolvedComments}`);

	return { hasFailingChecks, hasUnresolvedComments };
}

/**
 * Computes the session PR status icon from the live, shared pull-request model, refining
 * open pull requests with their {@link IPullRequestIconStatus} (failing CI, unresolved
 * comments). See {@link computePullRequestIconStatus}.
 */
export function computeLivePullRequestIcon(reader: IReaderWithStore, gitHubService: IGitHubService, owner: string, repo: string, livePR: IGitHubPullRequest): ThemeIcon {
	consoleObservableLogger.debug(`>>> Entering computeLivePullRequestIcon(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR})`);
	const status = computePullRequestIconStatus(reader, gitHubService, owner, repo, livePR);
	consoleObservableLogger.debug(`computeLivePullRequestIcon(reader=${reader},gitHubService=${gitHubService},owner=${owner},repo=${repo},livePR=${livePR}): status → ${status}`);
	return computePullRequestIcon(livePR.isDraft ? 'draft' : livePR.state, status);
}

/**
 * Computes a session PR icon from the shared live model, with persistent and provider-reported fallbacks while it loads.
 */
export function computeSessionPullRequestIcon(reader: IReaderWithStore, gitHubService: IGitHubService, iconCache: IPullRequestIconCache, gitHubInfo: IGitHubInfo): ThemeIcon | undefined {
	const pullRequest = gitHubInfo.pullRequest;
	if (!pullRequest) {
		consoleObservableLogger.debug(`>>> Entering computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo})`);
		consoleObservableLogger.debug(`<<< Exiting computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo})`);
		return undefined;
	}

	const prLink = pullRequest.uri.toString();
	consoleObservableLogger.debug(`computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo}): prLink → ${prLink}`);
	const prModelRef = reader.store.add(gitHubService.createPullRequestModelReference(gitHubInfo.owner, gitHubInfo.repo, pullRequest.number));
	consoleObservableLogger.debug(`computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo}): prModelRef → ${prModelRef}`);
	const livePullRequest = prModelRef.object.pullRequest.read(reader);
	consoleObservableLogger.debug(`computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo}): livePullRequest → ${livePullRequest}`);
	if (!livePullRequest) {
		return iconCache.get(prLink) ?? pullRequest.icon ?? computePullRequestIcon(GitHubPullRequestState.Open);
	}

	const icon = computeLivePullRequestIcon(reader, gitHubService, gitHubInfo.owner, gitHubInfo.repo, livePullRequest);
	consoleObservableLogger.debug(`computeSessionPullRequestIcon(reader=${reader},gitHubService=${gitHubService},iconCache=${iconCache},gitHubInfo=${gitHubInfo}): icon → ${icon}`);
	iconCache.set(prLink, icon);
	return icon;
}
