consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IManagedHoverContent } from '../../../../base/browser/ui/hover/hover.js';
import { HoverPosition } from '../../../../base/browser/ui/hover/hoverWidget.js';
import { $ } from '../../../../base/browser/dom.js';
import { arrayEquals } from '../../../../base/common/equals.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { autorun, derived, derivedOpts, IObservable } from '../../../../base/common/observable.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../nls.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { Action2, MenuItemAction, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { asCssVariable } from '../../../../platform/theme/common/colorUtils.js';
import { IURLService } from '../../../../platform/url/common/url.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../workbench/common/contributions.js';
import { IExtensionService } from '../../../../workbench/services/extensions/common/extensions.js';
import { Menus } from '../../../browser/menus.js';
import { SessionHeaderMetaActionViewItem } from '../../../browser/parts/sessionHeaderMetaActionViewItem.js';
import { IActionViewItemOptions } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { SessionHasPullRequestContext } from '../../../common/contextkeys.js';
import { ISessionContext } from '../../../services/sessions/browser/sessionContext.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { IActiveSession } from '../../../services/sessions/common/sessionsManagement.js';
import { IGitHubPullRequestRef, ISession } from '../../../services/sessions/common/session.js';
import { computePullRequestIcon, GitHubPullRequestState, IGitHubPullRequest, IPullRequestIconStatus, OPEN_PULL_REQUEST_ACTION_ID } from '../common/types.js';
import { IGitHubService } from './githubService.js';
import { GitHubReferenceList, IGitHubReferenceListEntry } from './githubReferenceList.js';
import { createPullRequestHoverElement } from './pullRequestHover.js';
import { IPullRequestIconCache } from './pullRequestIconCache.js';
import { computePullRequestIconStatus } from './pullRequestIconStatus.js';

interface IResolvedSessionPullRequest {
	readonly ref: IGitHubPullRequestRef;
	readonly pullRequest: IGitHubPullRequest | undefined;
	readonly icon: ThemeIcon;
	readonly status: IPullRequestIconStatus;
}

interface IPullRequestIdentity {
	readonly owner: string;
	readonly repo: string;
	readonly number: number;
}

interface IPullRequestListEntry extends IGitHubReferenceListEntry {
	readonly owner: string;
	readonly repo: string;
	readonly uri: URI;
}

// --- Open Pull Request action

const githubPullRequestsExtensionId = 'github.vscode-pull-request-github';
const openPullRequestWebviewPath = '/open-pull-request-webview';

class PullRequestActionContext {
	constructor(readonly pullRequest: IGitHubPullRequestRef) { }
}

class OpenPullRequestAction extends Action2 {
	static readonly ID = OPEN_PULL_REQUEST_ACTION_ID;

	constructor() {
		super({
			id: OpenPullRequestAction.ID,
			title: localize2('agentSessions.openPullRequest', "Open Pull Request"),
			icon: Codicon.gitPullRequest,
			f1: false,
			// Pull request pill shown in the session header meta row
			// (vs/sessions/browser/parts/sessionHeader.ts). Rendered with a
			// custom action view item that summarizes the session's PRs.
			menu: [{
				id: Menus.SessionHeaderMeta,
				group: 'navigation',
				order: 1,
				when: SessionHasPullRequestContext
			}, {
				id: Menus.SessionItemContextMenu,
				group: '2_pullRequest',
				order: 0,
				when: SessionHasPullRequestContext
			}],
		});
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`<<< Exiting constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService})`);
	}

	override async run(accessor: ServicesAccessor, sessionOrContext?: IActiveSession | ISession | ISession[] | PullRequestActionContext): Promise<void> {
		const sessionsService = accessor.get(ISessionsService);

		const target = (Array.isArray(sessionOrContext) ? sessionOrContext[0] : sessionOrContext) ?? sessionsService.activeSession.get();
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): target → ${target}`);
		const pullRequest = target instanceof PullRequestActionContext ? target.pullRequest : getSessionPullRequest(target);
		if (!pullRequest) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},sessionOrContext=${sessionOrContext})`);
			return;
		}

		const extensionService = accessor.get(IExtensionService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): extensionService → ${extensionService}`);
		const urlService = accessor.get(IURLService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): urlService → ${urlService}`);
		const openerService = accessor.get(IOpenerService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): openerService → ${openerService}`);
		if (await extensionService.getExtension(githubPullRequestsExtensionId)) {
			const uri = urlService.create({
				authority: githubPullRequestsExtensionId,
				path: openPullRequestWebviewPath,
				query: JSON.stringify({
					owner: pullRequest.owner,
					repo: pullRequest.repo,
					pullRequestNumber: pullRequest.number,
				}),
			});
			if (await urlService.open(uri, { trusted: true })) {
				consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): uri → ${uri}`);
				return;
			}
		}

		await openerService.open(pullRequest.uri, { openExternal: true });
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},sessionOrContext=${sessionOrContext})`);
	}
}
registerAction2(OpenPullRequestAction);

// --- Copy Pull Request URL action

function getSessionPullRequest(session: ISession | undefined): IGitHubPullRequestRef | undefined {
	const gitHubInfo = session?.workspace.get()?.folders[0]?.gitRepository?.gitHubInfo.get();
	consoleObservableLogger.debug(`getSessionPullRequest(session=${session}): gitHubInfo → ${gitHubInfo}`);
	const pullRequestRef = gitHubInfo?.pullRequests?.[0];
	if (pullRequestRef) {
		consoleObservableLogger.debug(`>>> Entering getSessionPullRequest(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting getSessionPullRequest(session=${session})`);
		return pullRequestRef;
	}
	if (!gitHubInfo?.pullRequest) {
		return undefined;
	}

	return {
		owner: gitHubInfo.owner,
		repo: gitHubInfo.repo,
		number: gitHubInfo.pullRequest.number,
		uri: gitHubInfo.pullRequest.uri,
		icon: gitHubInfo.pullRequest.icon,
	};
}

class CopyPullRequestUrlAction extends Action2 {
	static readonly ID = 'workbench.agentSessions.action.copyPullRequestUrl';

	constructor() {
		super({
			id: CopyPullRequestUrlAction.ID,
			title: localize2('agentSessions.copyPullRequestUrl', "Copy Pull Request URL"),
			f1: false,
			menu: [{
				id: Menus.SessionItemContextMenu,
				group: '2_pullRequest',
				order: 1,
				when: SessionHasPullRequestContext
			}],
		});
	}

	override async run(accessor: ServicesAccessor, session?: IActiveSession | ISession | ISession[]): Promise<void> {
		const clipboardService = accessor.get(IClipboardService);
		consoleObservableLogger.debug(`run(accessor=${accessor},session=${session}): clipboardService → ${clipboardService}`);
		const sessionsService = accessor.get(ISessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): sessionsService → ${sessionsService}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},session=${session}): sessionsService → ${sessionsService}`);

		const targetSession = (Array.isArray(session) ? session[0] : session) ?? sessionsService.activeSession.get();
		consoleObservableLogger.debug(`run(accessor=${accessor},session=${session}): targetSession → ${targetSession}`);
		const pullRequest = getSessionPullRequest(targetSession);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): pullRequest → ${pullRequest}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},session=${session}): pullRequest → ${pullRequest}`);
		if (!pullRequest) {
			return;
		}

		await clipboardService.writeText(pullRequest.uri.toString(true));
	}
}
registerAction2(CopyPullRequestUrlAction);

// --- Open Pull Request action view item (session header pull request pill)

/**
 * Renders the session's pull requests as a single header pill and opens a picker for history.
 */
export class OpenPullRequestActionViewItem extends SessionHeaderMetaActionViewItem {

	private readonly _pullRequestRefsObs: IObservable<readonly IGitHubPullRequestRef[]>;
	private readonly _pullRequestIdentitiesObs: IObservable<readonly IPullRequestIdentity[]>;
	private readonly _pullRequestsObs: IObservable<readonly IResolvedSessionPullRequest[]>;
	private _pullRequestList: GitHubReferenceList<IPullRequestListEntry> | undefined;

	constructor(
		action: MenuItemAction,
		options: IActionViewItemOptions,
		@ISessionContext sessionContext: ISessionContext,
		@IGitHubService private readonly _gitHubService: IGitHubService,
		@IPullRequestIconCache private readonly _pullRequestIconCache: IPullRequestIconCache,
		@IOpenerService private readonly _openerService: IOpenerService,
		@IHoverService private readonly _hoverService: IHoverService,
	) {
		super(undefined, action, options);
		consoleObservableLogger.debug(`>>> Entering constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService})`);

		this._pullRequestRefsObs = derivedOpts<readonly IGitHubPullRequestRef[]>({
			owner: this,
			equalsFn: (a, b) => arrayEquals(a, b, (x, y) =>
				x.owner === y.owner &&
				x.repo === y.repo &&
				x.number === y.number &&
				isEqual(x.uri, y.uri) &&
				(x.icon === y.icon || (!!x.icon && !!y.icon && ThemeIcon.isEqual(x.icon, y.icon))))
		}, reader => {
			const session = sessionContext.session.read(reader);
			const workspace = session?.workspace.read(reader);
			const gitHubInfo = workspace?.folders[0]?.gitRepository?.gitHubInfo.read(reader);
			if (!gitHubInfo) {
				consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService}): workspace → ${workspace}`);
				consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService}): session → ${session}`);
				return [];
			}
			if (gitHubInfo.pullRequests?.length) {
				return gitHubInfo.pullRequests;
			}
			return gitHubInfo.pullRequest ? [{
				owner: gitHubInfo.owner,
				repo: gitHubInfo.repo,
				number: gitHubInfo.pullRequest.number,
				uri: gitHubInfo.pullRequest.uri,
				icon: gitHubInfo.pullRequest.icon,
			}] : [];
		});

		this._pullRequestIdentitiesObs = derivedOpts<readonly IPullRequestIdentity[]>({
			owner: this,
			equalsFn: (a, b) => arrayEquals(a, b, (x, y) => x.owner === y.owner && x.repo === y.repo && x.number === y.number)
		}, reader => this._pullRequestRefsObs.read(reader).map(({ owner, repo, number }) => ({ owner, repo, number })));

		this._pullRequestsObs = derived(reader => this._pullRequestRefsObs.read(reader).map(ref => {
			const reference = reader.store.add(this._gitHubService.createPullRequestModelReference(ref.owner, ref.repo, ref.number));
			consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService}): reference → ${reference}`);
			const pullRequest = reference.object.pullRequest.read(reader);
			const status = pullRequest ? computePullRequestIconStatus(reader, this._gitHubService, ref.owner, ref.repo, pullRequest) : {};
			consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService}): status → ${status}`);
			const icon = pullRequest
				? computePullRequestIcon(pullRequest.isDraft ? 'draft' : pullRequest.state, status)
				: this._pullRequestIconCache.get(ref.uri.toString()) ?? ref.icon ?? computePullRequestIcon(GitHubPullRequestState.Open);
			if (pullRequest) {
				this._pullRequestIconCache.set(ref.uri.toString(), icon);
			}
			return {
				ref,
				pullRequest,
				icon,
				status,
			};
		}));

		this._register(autorun(reader => {
			for (const identity of this._pullRequestIdentitiesObs.read(reader)) {
				const reference = reader.store.add(this._gitHubService.createPullRequestModelReference(identity.owner, identity.repo, identity.number));
				const model = reference.object;
				model.refresh();
				consoleObservableLogger.info(`constructor(action,options,sessionContext,_gitHubService,_pullRequestIconCache,_openerService,_hoverService)=${action},${options},${sessionContext},${_gitHubService},${_pullRequestIconCache},${_openerService},${_hoverService}: database operation took ${Date.now() - startTime} ms`);

				const shouldPoll = derived(this, pollReader => {
					const state = model.pullRequest.read(pollReader)?.state;
					return state === undefined || state === GitHubPullRequestState.Open;
				});
				reader.store.add(autorun(pollReader => {
					if (shouldPoll.read(pollReader)) {
						pollReader.store.add(model.startPolling());
					}
				}));

				reader.store.add(autorun(statusReader => {
					const pullRequest = model.pullRequest.read(statusReader);
					if (!pullRequest || pullRequest.isDraft || pullRequest.state !== GitHubPullRequestState.Open) {
						return;
					}

					const ciReference = statusReader.store.add(this._gitHubService.createPullRequestCIModelReference(identity.owner, identity.repo, identity.number, pullRequest.headSha));
					ciReference.object.refresh();
					statusReader.store.add(ciReference.object.startPolling());

					const reviewThreadsReference = statusReader.store.add(this._gitHubService.createPullRequestReviewThreadsModelReference(identity.owner, identity.repo, identity.number));
					reviewThreadsReference.object.refresh();
					statusReader.store.add(reviewThreadsReference.object.startPolling());
				}));
			}
		}));

		this._register(autorun(reader => {
			const pullRequests = this._pullRequestsObs.read(reader);
			consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService}): pullRequests → ${pullRequests}`);
			this._pullRequestList?.update(this._getPullRequestListEntries(pullRequests));
			this.updateLabel();
			this.updateTooltip();
			consoleObservableLogger.debug(`<<< Exiting constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_pullRequestIconCache=${_pullRequestIconCache},_openerService=${_openerService},_hoverService=${_hoverService})`);
		}));
	}

	protected override hasOpenDropdown(): boolean {
		consoleObservableLogger.debug('>>> Entering hasOpenDropdown()');
		consoleObservableLogger.debug('<<< Exiting hasOpenDropdown()');
		return !!this._pullRequestList;
	}

	protected override onDidClickButton(): void {
		if (this.hasOpenDropdown()) {
			consoleObservableLogger.debug('>>> Entering onDidClickButton()');
			this._hoverService.hideHover(true);
			consoleObservableLogger.debug('<<< Exiting onDidClickButton()');
			return;
		}

		const pullRequests = this._pullRequestsObs.get();
		consoleObservableLogger.debug(`onDidClickButton(): pullRequests → ${pullRequests}`);
		if (pullRequests.length > 1) {
			this._showPullRequestPicker(pullRequests);
			return;
		}

		super.onDidClickButton();
	}

	protected override getIconElement(): HTMLElement | undefined {
		const icon = this._pullRequestsObs.get()[0]?.icon ?? Codicon.gitPullRequest;
		consoleObservableLogger.debug(`getIconElement(): icon → ${icon}`);
		const iconElement = $(`span.chat-composite-bar-meta-item-icon${ThemeIcon.asCSSSelector(icon)}`);
		if (icon.color) {
			consoleObservableLogger.debug('>>> Entering getIconElement()');
			// Inline `!important` wins over `button.css`'s `.monaco-text-button .codicon
			// { color: inherit !important }`, so the glyph reflects the live PR state color.
			iconElement.style.setProperty('color', asCssVariable(icon.color.id), 'important');
		}
		return iconElement;
	}

	protected override getLabelText(): string {
		const pullRequests = this._pullRequestsObs.get();
		consoleObservableLogger.debug(`getLabelText(): pullRequests → ${pullRequests}`);
		consoleObservableLogger.debug('>>> Entering getLabelText()');
		if (pullRequests.length === 0) {
		consoleObservableLogger.debug('<<< Exiting getLabelText()');
			return '';
		}
		return pullRequests.length === 1
			? `#${pullRequests[0].ref.number}`
			: localize('agentSessions.openPullRequest.count', "{0} Pull Requests", pullRequests.length);
	}

	protected override getHoverContents(): IManagedHoverContent | undefined {
		const pullRequests = this._pullRequestsObs.get();
		consoleObservableLogger.debug(`getHoverContents(): pullRequests → ${pullRequests}`);
		consoleObservableLogger.debug('>>> Entering getHoverContents()');
		if (pullRequests.length !== 1) {
			return this.getTooltip();
		}

		const { ref, pullRequest } = pullRequests[0];
		consoleObservableLogger.debug('<<< Exiting getHoverContents()');
		return {
			element: () => createPullRequestHoverElement({
				owner: ref.owner,
				repo: ref.repo,
				number: ref.number,
				repositoryHref: this._getRepositoryUri(ref).toString(true),
				pullRequest,
				onDidClickRepository: () => this._openerService.open(this._getRepositoryUri(ref), { openExternal: true }),
			}),
		};
	}

	protected override getTooltip(): string {
		const pullRequests = this._pullRequestsObs.get();
		if (pullRequests.length > 1) {
			consoleObservableLogger.debug('>>> Entering getTooltip()');
			consoleObservableLogger.debug('<<< Exiting getTooltip()');
			return localize('agentSessions.openPullRequest.tooltipMany', "Show the {0} Pull Requests Associated with This Session", pullRequests.length);
		}
		const number = pullRequests[0]?.ref.number;
		return number !== undefined
			? localize('agentSessions.openPullRequest.tooltipWithNumber', "Open Pull Request #{0}", number)
			: localize('agentSessions.openPullRequest.tooltip', "Open Pull Request");
	}

	private _showPullRequestPicker(pullRequests: readonly IResolvedSessionPullRequest[]): void {
		const target = this.button?.element;
		if (!target) {
			consoleObservableLogger.debug(`>>> Entering _showPullRequestPicker(pullRequests=${pullRequests})`);
			consoleObservableLogger.debug(`<<< Exiting _showPullRequestPicker(pullRequests=${pullRequests})`);
			return;
		}

		const list = new GitHubReferenceList(this._getPullRequestListEntries(pullRequests), entry => {
			this._hoverService.hideHover();
			this.actionRunner.run(this._action, new PullRequestActionContext(entry));
		});
		list.element.onkeydown = event => {
			if (event.key === 'Escape') {
				consoleObservableLogger.debug(`_showPullRequestPicker(pullRequests=${pullRequests}): list → ${list}`);
				event.preventDefault();
				event.stopPropagation();
				this._hoverService.hideHover();
			}
		};
		this._pullRequestList = list;

		const hover = this._hoverService.showInstantHover({
			content: list.element,
			target,
			position: { hoverPosition: HoverPosition.BELOW },
			persistence: { sticky: true, hideOnKeyDown: false },
			appearance: { showPointer: false, skipFadeInAnimation: true },
			trapFocus: true,
			onDidHide: () => {
				if (this._pullRequestList === list) {
					consoleObservableLogger.debug(`_showPullRequestPicker(pullRequests=${pullRequests}): this._pullRequestList → ${this._pullRequestList}`);
					this._pullRequestList = undefined;
				}
			},
		}, true);
		if (!hover) {
			consoleObservableLogger.debug(`_showPullRequestPicker(pullRequests=${pullRequests}): hover → ${hover}`);
			this._pullRequestList = undefined;
		}
	}

	private _getRepositoryUri(ref: { readonly owner: string; readonly repo: string }): URI {
		consoleObservableLogger.debug(`>>> Entering _getRepositoryUri(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting _getRepositoryUri(ref=${ref})`);
		return URI.parse(`https://github.com/${ref.owner}/${ref.repo}`);
	}

	private _getPullRequestListEntries(pullRequests: readonly IResolvedSessionPullRequest[]): readonly IPullRequestListEntry[] {
		consoleObservableLogger.debug(`>>> Entering _getPullRequestListEntries(pullRequests=${pullRequests})`);
		consoleObservableLogger.debug(`<<< Exiting _getPullRequestListEntries(pullRequests=${pullRequests})`);
		return pullRequests.map(({ ref, pullRequest, icon, status }) => ({
			owner: ref.owner,
			repo: ref.repo,
			number: ref.number,
			title: pullRequest?.title,
			icon,
			uri: ref.uri,
			ariaLabel: getPullRequestAriaLabel(ref, pullRequest, status),
		}));
	}
}

function getPullRequestAriaLabel(ref: IGitHubPullRequestRef, pullRequest: IGitHubPullRequest | undefined, status: IPullRequestIconStatus): string {
	let kind: string;
	if (pullRequest?.isDraft) {
		consoleObservableLogger.debug(`>>> Entering getPullRequestAriaLabel(ref=${ref},pullRequest=${pullRequest},status=${status})`);
		consoleObservableLogger.debug(`<<< Exiting getPullRequestAriaLabel(ref=${ref},pullRequest=${pullRequest},status=${status})`);
		kind = localize('agentSessions.pullRequestList.draft', "Draft Pull Request");
	} else {
		switch (pullRequest?.state) {
			case GitHubPullRequestState.Open:
				kind = localize('agentSessions.pullRequestList.open', "Open Pull Request");
				break;
			case GitHubPullRequestState.Merged:
				kind = localize('agentSessions.pullRequestList.merged', "Merged Pull Request");
				break;
			case GitHubPullRequestState.Closed:
				kind = localize('agentSessions.pullRequestList.closed', "Closed Pull Request");
				break;
			default:
				kind = localize('agentSessions.pullRequestList.pullRequest', "Pull Request");
		}
	}

	const baseLabel = pullRequest?.title
		? localize('agentSessions.pullRequestList.labelWithTitle', "{0} #{1}: {2}", kind, ref.number, pullRequest.title)
		: localize('agentSessions.pullRequestList.label', "{0} #{1}", kind, ref.number);

	let attention: string | undefined;
	if (status.hasFailingChecks && status.hasUnresolvedComments) {
		attention = localize('agentSessions.pullRequestList.failingChecksAndUnresolvedComments', "failing checks and unresolved comments");
	} else if (status.hasFailingChecks) {
		attention = localize('agentSessions.pullRequestList.failingChecks', "failing checks");
	} else if (status.hasUnresolvedComments) {
		attention = localize('agentSessions.pullRequestList.unresolvedComments', "unresolved comments");
	}

	return attention
		? localize('agentSessions.pullRequestList.labelWithAttention', "{0}, {1}", baseLabel, attention)
		: baseLabel;
}

/**
 * Registers the {@link OpenPullRequestActionViewItem} for the open-pull-request action in the
 * session header meta toolbar. Registering it here (rather than in the core session header)
 * keeps the rendering of the GitHub-owned action co-located with the action itself.
 */
class OpenPullRequestActionViewItemContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.openPullRequestActionViewItem';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(actionViewItemService=${actionViewItemService})`);

		// The action view item service only notifies toolbars of a factory via
		// the event passed to register(), not on registration itself. A session
		// header restored with an existing pull request may create its meta
		// toolbar before this contribution runs, so announce the factory once
		// right after registering to make those toolbars re-render and pick it up.
		const onDidRegister = this._register(new Emitter<void>());
		this._register(actionViewItemService.register(Menus.SessionHeaderMeta, OpenPullRequestAction.ID, (action, options, instantiationService) => {
			if (!(action instanceof MenuItemAction)) {
				return undefined;
			}
			return instantiationService.createInstance(OpenPullRequestActionViewItem, action, options);
		}, onDidRegister.event));
		onDidRegister.fire();
		consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService}): onDidRegister → ${onDidRegister}`);
	}
}

registerWorkbenchContribution2(OpenPullRequestActionViewItemContribution.ID, OpenPullRequestActionViewItemContribution, WorkbenchPhase.AfterRestored);
