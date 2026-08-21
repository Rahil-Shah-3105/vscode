consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isMobile, isWeb } from '../../../../base/common/platform.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { isCancellationError } from '../../../../base/common/errors.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { observableFromEvent, waitForState } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { toErrorMessage } from '../../../../base/common/errorMessage.js';
import { ChatContextKeys } from '../../../../workbench/contrib/chat/common/actions/chatContextKeys.js';
import { IGitService } from '../../../../workbench/contrib/git/common/gitService.js';
import { ISessionsManagementService } from '../../../services/sessions/common/sessionsManagement.js';
import { ISessionsPartService } from '../../../services/sessions/browser/sessionsPartService.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { CLOSE_MOBILE_SIDEBAR_DRAWER_COMMAND_ID } from '../../../browser/workbench.js';
import { Menus } from '../../../browser/menus.js';
import { ISessionSection, SessionSectionHasNonCloudRepositoryContext, SessionSectionTypeContext } from '../../sessions/browser/views/sessionsList.js';
import { IGitHubService } from './githubService.js';
import { IGitHubPullRequestSummary } from '../common/types.js';
import { createPullRequestBootstrapPrompt, createPullRequestContextAttachment, createPullRequestQuickPickItems, createPullRequestSessionMetadata, getExistingPullRequests, getGitHubRepositoryFromRemotes, hasExistingPullRequest, IPullRequestQuickPickItem, mergePullRequestSummaries, pullRequestMatchesQuery, resolvePullRequestSessionRepository } from './pullRequestPicker.js';
import { createAndOpenPullRequestSession } from './pullRequestSessionCreation.js';

export const CREATE_SESSION_FROM_PULL_REQUEST_COMMAND_ID = 'workbench.agentSessions.createSessionFromPullRequest';

registerAction2(class CreateSessionFromPullRequestAction extends Action2 {
	constructor() {
		super({
			id: CREATE_SESSION_FROM_PULL_REQUEST_COMMAND_ID,
			title: localize2('createSessionFromPullRequest', "Create Session from Pull Request"),
			icon: Codicon.gitPullRequestCreate,
			precondition: ChatContextKeys.enabled,
			menu: {
				id: Menus.SessionSectionNewSession,
				group: 'navigation',
				order: 2,
				when: ContextKeyExpr.and(
					ChatContextKeys.enabled,
					ContextKeyExpr.equals(SessionSectionTypeContext.key, 'workspace'),
					SessionSectionHasNonCloudRepositoryContext,
				),
			},
		});
		const startTime: number = Date.now();
	}

	override async run(accessor: ServicesAccessor, context?: ISessionSection): Promise<void> {
		if (!context) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context})`);
			consoleObservableLogger.error(`Exception in run(accessor=${accessor},context=${context}): ${(error as Error).message}`, error);
			return;
		}

		const sessionsManagementService = accessor.get(ISessionsManagementService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessionsManagementService → ${sessionsManagementService}`);
		const notificationService = accessor.get(INotificationService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): notificationService → ${notificationService}`);
		const gitService = accessor.get(IGitService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): gitService → ${gitService}`);
		const gitHubService = accessor.get(IGitHubService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): gitHubService → ${gitHubService}`);
		const sessionsService = accessor.get(ISessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessionsService → ${sessionsService}`);
		const sessionsPartService = accessor.get(ISessionsPartService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessionsPartService → ${sessionsPartService}`);
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): quickInputService → ${quickInputService}`);
		const commandService = accessor.get(ICommandService);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): commandService → ${commandService}`);
		const picker = quickInputService.createQuickPick<IPullRequestQuickPickItem>({ useSeparators: true });
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker → ${picker}`);
		const store = new DisposableStore();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): store → ${store}`);
		const pickerCts = store.add(new CancellationTokenSource());
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): pickerCts → ${pickerCts}`);
		let sessionCreated = false;
		picker.title = localize('createSessionFromPullRequest.title', "Create Session from Pull Request");
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessionCreated → ${sessionCreated}`);
		picker.placeholder = localize('createSessionFromPullRequest.resolvingRepository', "Resolving GitHub repository...");
		picker.matchOnDescription = true;
		picker.matchOnDetail = true;
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.matchOnDescription → ${picker.matchOnDescription}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.matchOnDetail → ${picker.matchOnDetail}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.sortByLabel → ${picker.sortByLabel}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.enabled → ${picker.enabled}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.busy → ${picker.busy}`);
		picker.sortByLabel = false;
		picker.enabled = false;
		picker.busy = true;
		store.add(picker.onDidHide(() => {
			if (!sessionCreated) {
				pickerCts.cancel();
			}
			store.dispose();
		}));
		store.add(picker);
		picker.show();

		let repository;
		try {
			repository = await resolvePullRequestSessionRepository(
				context.sessions,
				async folderUri => {
					const gitRepository = await gitService.openRepository(folderUri);
					if (!gitRepository) {
						consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): gitRepository → ${gitRepository}`);
						return undefined;
					}
					const current = getGitHubRepositoryFromRemotes(gitRepository.state.get().remotes);
					if (current) {
						consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): current → ${current}`);
						return current;
					}
					const state = await waitForState(
						gitRepository.state,
						state => state.remotes.length > 0,
						undefined,
						pickerCts.token,
					);
					return getGitHubRepositoryFromRemotes(state.remotes);
				},
			);
		} catch (error) {
			picker.hide();
			if (!isCancellationError(error)) {
				notificationService.error(localize('createSessionFromPullRequest.resolveGitHubRepositoryError', "Failed to resolve the GitHub repository: {0}", toErrorMessage(error)));
			}
			return;
		}
		if (store.isDisposed) {
			return;
		}
		if (!repository) {
			picker.hide();
			notificationService.warn(localize('createSessionFromPullRequest.noGitHubRepository', "No GitHub repository could be resolved for this workspace."));
			return;
		}

		const existingPullRequests = getExistingPullRequests(sessionsManagementService.getSessions(), repository.owner, repository.repo, context.sessions);
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): existingPullRequests → ${existingPullRequests}`);
		picker.placeholder = localize('createSessionFromPullRequest.placeholder', "Choose a pull request");
		picker.enabled = true;

		let pullRequests: IGitHubPullRequestSummary[] = [];
		let cursor: string | undefined;
		let hasNextPage = true;
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): hasNextPage → ${hasNextPage}`);
		let pagePromise: Promise<void> | undefined;
		let searchGeneration = 0;
		let waitingForReview: readonly IGitHubPullRequestSummary[] = [];
		let assignedToViewer: readonly IGitHubPullRequestSummary[] = [];
		let waitingForReviewNumbers = new Set<number>();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): waitingForReviewNumbers → ${waitingForReviewNumbers}`);
		let assignedToViewerNumbers = new Set<number>();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): assignedToViewerNumbers → ${assignedToViewerNumbers}`);

		const updateItems = () => {
			consoleObservableLogger.debug('>>> Entering updateItems()');
			picker.items = createPullRequestQuickPickItems(pullRequests, existingPullRequests);
			consoleObservableLogger.debug('<<< Exiting updateItems()');
		};
		const applyViewerGroups = (pullRequest: IGitHubPullRequestSummary): IGitHubPullRequestSummary => ({
			...pullRequest,
			reviewRequestedFromViewer: waitingForReviewNumbers.has(pullRequest.number),
			assignedToViewer: assignedToViewerNumbers.has(pullRequest.number),
		});
		const loadNextPage = (render = true): Promise<void> => {
			consoleObservableLogger.debug(`>>> Entering loadNextPage(render=${render})`);
			if (!hasNextPage) {
				return Promise.resolve();
			}
			if (!pagePromise) {
				picker.busy = true;
				const promise = gitHubService.getPullRequests(repository.owner, repository.repo, cursor).then(page => {
					pullRequests = mergePullRequestSummaries(pullRequests, page.pullRequests.map(applyViewerGroups));
					cursor = page.cursor;
					hasNextPage = page.hasNextPage && page.cursor !== undefined;
					if (render) {
						updateItems();
					}
				}).finally(() => {
					pagePromise = undefined;
					if (render) {
						picker.busy = false;
					}
				});
				pagePromise = promise;
				consoleObservableLogger.debug(`loadNextPage(render=${render}): promise → ${promise}`);
				consoleObservableLogger.debug(`loadNextPage(render=${render}): pagePromise → ${pagePromise}`);
				return promise;
			}
			return pagePromise;
		};
		const appendGroup = (group: readonly IGitHubPullRequestSummary[]): void => {
			consoleObservableLogger.debug(`>>> Entering appendGroup(group=${group})`);
			const items = createPullRequestQuickPickItems(group, existingPullRequests);
			if (items.length > 0) {
				consoleObservableLogger.debug(`appendGroup(group=${group}): items → ${items}`);
				picker.items = [...picker.items, ...items];
				consoleObservableLogger.debug(`<<< Exiting appendGroup(group=${group})`);
			}
		};
		const loadGroup = async (request: Promise<readonly IGitHubPullRequestSummary[]>, groupLabel: string): Promise<readonly IGitHubPullRequestSummary[]> => {
			consoleObservableLogger.debug(`>>> Entering loadGroup(request=${request},groupLabel=${groupLabel})`);
			try {
				consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): picker.items → ${picker.items}`);
				return await request;
			} catch (error) {
				notificationService.warn(localize('createSessionFromPullRequest.groupLoadError', "Pull requests loaded, but the {0} group could not be resolved: {1}", groupLabel, toErrorMessage(error)));
				consoleObservableLogger.error(`Exception in loadGroup(request=${request},groupLabel=${groupLabel}): ${(error as Error).message}`, error);
				consoleObservableLogger.debug(`<<< Exiting loadGroup(request=${request},groupLabel=${groupLabel})`);
				return [];
			}
		};
		const loadInitialGroups = async (): Promise<void> => {
			consoleObservableLogger.debug('>>> Entering loadInitialGroups()');
			const firstPage = loadNextPage(false);
			const waitingForReviewPromise = loadGroup(
				gitHubService.getPullRequestsWaitingForReview(repository.owner, repository.repo),
				localize('pullRequests.waitingForMyReview', "Waiting for My Review"),
			);
			const assignedToViewerPromise = loadGroup(
				gitHubService.getPullRequestsAssignedToViewer(repository.owner, repository.repo),
				localize('pullRequests.assignedToMe', "Assigned to Me"),
			);
			waitingForReview = await waitingForReviewPromise;
			consoleObservableLogger.debug(`loadInitialGroups(): firstPage → ${firstPage}`);
			waitingForReviewNumbers = new Set(waitingForReview.map(pullRequest => pullRequest.number));
			pullRequests = mergePullRequestSummaries(pullRequests, waitingForReview.map(applyViewerGroups));
			appendGroup(waitingForReview);

			assignedToViewer = (await assignedToViewerPromise).filter(pullRequest => !waitingForReviewNumbers.has(pullRequest.number));
			assignedToViewerNumbers = new Set(assignedToViewer.map(pullRequest => pullRequest.number));
			pullRequests = mergePullRequestSummaries(pullRequests, assignedToViewer.map(applyViewerGroups));
			appendGroup(assignedToViewer);

			await firstPage;
			pullRequests = pullRequests.map(applyViewerGroups);
			updateItems();
			picker.busy = false;
			consoleObservableLogger.debug('<<< Exiting loadInitialGroups()');
		};
		const initialGroupsPromise = loadInitialGroups();
		consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): initialGroupsPromise → ${initialGroupsPromise}`);
		const loadUntilMatch = async (query: string, generation: number): Promise<void> => {
			consoleObservableLogger.debug(`>>> Entering loadUntilMatch(query=${query},generation=${generation})`);
			await initialGroupsPromise;
			while (generation === searchGeneration && query && hasNextPage && !pullRequests.some(pullRequest => !hasExistingPullRequest(pullRequest, existingPullRequests) && pullRequestMatchesQuery(pullRequest, query))) {
				await loadNextPage();
				consoleObservableLogger.debug(`<<< Exiting loadUntilMatch(query=${query},generation=${generation})`);
			}
		};

		store.add(picker.onDidChangeValue(value => {
			const generation = ++searchGeneration;
			void loadUntilMatch(value, generation).catch(error => {
				notificationService.error(localize('createSessionFromPullRequest.loadError', "Failed to load pull requests: {0}", toErrorMessage(error)));
			});
		}));
		store.add(picker.onDidAccept(async () => {
			const pullRequest = picker.selectedItems[0]?.pullRequest;
			if (!pullRequest) {
				return;
			}

			picker.enabled = false;
			picker.busy = true;
			try {
				await waitForWorktreeSessionType(sessionsManagementService, repository.folderUri, pickerCts.token);
				if (pickerCts.token.isCancellationRequested) {
					consoleObservableLogger.debug(`>>> Entering waitForWorktreeSessionType(sessionsManagementService=${sessionsManagementService},folderUri=${folderUri},token=<redacted>)`);
					consoleObservableLogger.debug(`<<< Exiting waitForWorktreeSessionType(sessionsManagementService=${sessionsManagementService},folderUri=${folderUri},token=<redacted>)`);
					return;
				}
				await createAndOpenPullRequestSession(
					onSessionCreated => sessionsManagementService.createAndSendNewChatRequest(repository.folderUri, {
						kind: 'deferred',
						activity: localize('createSessionFromPullRequest.fetching', "Fetching pull request..."),
						async resolve() {
							consoleObservableLogger.debug('>>> Entering resolve()');
							const pullRequestContext = await gitHubService.getPullRequestContext(repository.owner, repository.repo, pullRequest.number);
							consoleObservableLogger.debug('<<< Exiting resolve()');
							return {
								query: createPullRequestBootstrapPrompt(pullRequest),
								title: pullRequest.title,
								attachedContext: [createPullRequestContextAttachment(pullRequestContext)],
								hideFromTranscript: true,
							};
						},
					}, {
						isolationMode: 'worktree',
						branch: pullRequest.checkoutRef,
						worktreeBranchTrack: true,
						metadata: createPullRequestSessionMetadata(repository.owner, repository.repo, pullRequest),
						onSessionCreated,
					}, pickerCts.token),
					resource => sessionsService.showSession(resource),
					() => {
						sessionCreated = true;
						if (!store.isDisposed) {
							picker.hide();
						}
					},
				);
				if (isWeb && isMobile) {
					await commandService.executeCommand(CLOSE_MOBILE_SIDEBAR_DRAWER_COMMAND_ID);
				}
				sessionsPartService.focusSession(sessionsService.activeSession.get());
			} catch (error) {
				if (isCancellationError(error)) {
					return;
				}
				if (!store.isDisposed) {
					picker.hide();
				}
				notificationService.error(localize('createSessionFromPullRequest.error', "Failed to create a session from pull request #{0}: {1}", pullRequest.number, toErrorMessage(error)));
				await sessionsService.openNewSession();
			}
		}));
		void initialGroupsPromise.catch(error => {
			picker.busy = false;
			notificationService.error(localize('createSessionFromPullRequest.loadError', "Failed to load pull requests: {0}", toErrorMessage(error)));
		});
	}
});

async function waitForWorktreeSessionType(sessionsManagementService: ISessionsManagementService, folderUri: URI, token: CancellationToken): Promise<void> {
	const isAvailable = () => sessionsManagementService.getSessionTypesForFolder(folderUri)
		.some(candidate => candidate.sessionType.supportsWorktreeConfiguration === true);
	if (isAvailable()) {
		return;
	}
	await waitForState(
		observableFromEvent(sessionsManagementService.onDidChangeSessionTypes, isAvailable),
		available => available,
		undefined,
		token,
	);
}
