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
import { URI } from '../../../../base/common/uri.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../nls.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { Action2, MenuItemAction, registerAction2 } from '../../../../platform/actions/common/actions.js';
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
import { SessionHasIssuesContext } from '../../../common/contextkeys.js';
import { ISessionContext } from '../../../services/sessions/browser/sessionContext.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { IActiveSession } from '../../../services/sessions/common/sessionsManagement.js';
import { IGitHubIssueRef, ISession } from '../../../services/sessions/common/session.js';
import { computeAggregateIssueIcon, computeIssueIcon, GitHubIssueState, IGitHubIssue, OPEN_ISSUE_ACTION_ID } from '../common/types.js';
import { IGitHubService } from './githubService.js';
import { createIssueHoverElement } from './issueHover.js';
import { createGitHubReferenceListElement } from './githubReferenceList.js';

/** A session issue paired with its live details, once they have been fetched. */
interface IResolvedSessionIssue {
	readonly ref: IGitHubIssueRef;
	readonly issue: IGitHubIssue | undefined;
}

// --- Open Issue action

const githubPullRequestsExtensionId = 'github.vscode-pull-request-github';
const openIssueWebviewPath = '/open-issue-webview';

class IssueActionContext {
	constructor(readonly issue: IGitHubIssueRef) { }
}

class OpenIssueAction extends Action2 {
	static readonly ID = OPEN_ISSUE_ACTION_ID;

	constructor() {
		super({
			id: OpenIssueAction.ID,
			title: localize2('agentSessions.openIssue', 'Open Issue'),
			icon: Codicon.issues,
			f1: false,
			// Issue pill shown in the session header meta row
			// (vs/sessions/browser/parts/sessionHeader.ts), right after the pull
			// request pill. Rendered with a custom action view item that shows the
			// aggregate issue icon plus either `#<number>` or `<n> issues`.
			menu: [{
				id: Menus.SessionHeaderMeta,
				group: 'navigation',
				order: 2,
				when: SessionHasIssuesContext
			}],
		});
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`<<< Exiting constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_openerService=${_openerService},_hoverService=${_hoverService})`);
	}

	override async run(accessor: ServicesAccessor, sessionOrContext?: IActiveSession | ISession | ISession[] | IssueActionContext): Promise<void> {
		const openerService = accessor.get(IOpenerService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): openerService → ${openerService}`);
		const sessionsService = accessor.get(ISessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): sessionsService → ${sessionsService}`);
		const extensionService = accessor.get(IExtensionService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): extensionService → ${extensionService}`);
		const urlService = accessor.get(IURLService);
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): urlService → ${urlService}`);

		const target = (Array.isArray(sessionOrContext) ? sessionOrContext[0] : sessionOrContext) ?? sessionsService.activeSession.get();
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): target → ${target}`);
		const issue = target instanceof IssueActionContext ? target.issue : getSessionIssues(target)[0];
		consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): issue → ${issue}`);
		if (!issue) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},sessionOrContext=${sessionOrContext})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},sessionOrContext=${sessionOrContext})`);
			return;
		}

		if (await extensionService.getExtension(githubPullRequestsExtensionId)) {
			const uri = urlService.create({
				authority: githubPullRequestsExtensionId,
				path: openIssueWebviewPath,
				query: JSON.stringify({
					owner: issue.owner,
					repo: issue.repo,
					issueNumber: issue.number,
				}),
			});
			if (await urlService.open(uri, { trusted: true })) {
				consoleObservableLogger.debug(`run(accessor=${accessor},sessionOrContext=${sessionOrContext}): uri → ${uri}`);
				return;
			}
		}

		await openerService.open(issue.uri, { openExternal: true });
	}
}
registerAction2(OpenIssueAction);

function getSessionIssues(session: ISession | undefined): readonly IGitHubIssueRef[] {
	consoleObservableLogger.debug(`>>> Entering getSessionIssues(session=${session})`);
	consoleObservableLogger.debug(`<<< Exiting getSessionIssues(session=${session})`);
	return session?.workspace.get()?.folders[0]?.gitRepository?.gitHubInfo.get()?.issues ?? [];
}

// --- Open Issue action view item (session header issue pill)

/**
 * Renders the GitHub issues a session references as a single pill, the {@link OpenIssueAction}
 * menu item contributed into {@link Menus.SessionHeaderMeta} (the session header meta row).
 *
 * A session that references one issue shows `#<number>` and hovers to the issue's details.
 * A session that references several shows `<n> issues` and opens a picker on click, since the
 * pill then stands for a set rather than a single target. Either way the icon reflects the
 * aggregate live state: open wins over closed, and closed-as-completed wins over
 * closed as not planned.
 *
 * The issues are read from the {@link ISessionContext} so the correct per-session issues are
 * shown even when several session views are visible at once.
 */
export class OpenIssueActionViewItem extends SessionHeaderMetaActionViewItem {

	private readonly _issueRefsObs: IObservable<readonly IGitHubIssueRef[]>;
	private readonly _issuesObs: IObservable<readonly IResolvedSessionIssue[]>;
	private _issuePickerVisible = false;

	constructor(
		action: MenuItemAction,
		options: IActionViewItemOptions,
		@ISessionContext sessionContext: ISessionContext,
		@IGitHubService private readonly _gitHubService: IGitHubService,
		@IOpenerService private readonly _openerService: IOpenerService,
		@IHoverService private readonly _hoverService: IHoverService,
	) {
		super(undefined, action, options);
		consoleObservableLogger.debug(`>>> Entering constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_openerService=${_openerService},_hoverService=${_hoverService})`);

		this._issueRefsObs = derivedOpts<readonly IGitHubIssueRef[]>({
			owner: this,
			equalsFn: (a, b) => arrayEquals(a, b, (x, y) => x.owner === y.owner && x.repo === y.repo && x.number === y.number)
		}, reader => {
			const session = sessionContext.session.read(reader);
			const workspace = session?.workspace.read(reader);
			return workspace?.folders[0]?.gitRepository?.gitHubInfo.read(reader)?.issues ?? [];
		});

		this._issuesObs = derived(reader => this._issueRefsObs.read(reader).map(ref => {
			const reference = reader.store.add(this._gitHubService.createIssueModelReference(ref.owner, ref.repo, ref.number));
			consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_openerService=${_openerService},_hoverService=${_hoverService}): reference → ${reference}`);
			return { ref, issue: reference.object.issue.read(reader) };
		}));

		// Keep the issue models warm for as long as the pill is rendered so the icon
		// reflects the live state. This autorun depends only on the issue *identities*,
		// so a state change does not release and re-acquire every model.
		this._register(autorun(reader => {
			for (const ref of this._issueRefsObs.read(reader)) {
				const reference = reader.store.add(this._gitHubService.createIssueModelReference(ref.owner, ref.repo, ref.number));
				const model = reference.object;
				model.refresh();
				consoleObservableLogger.info(`constructor(action,options,sessionContext,_gitHubService,_openerService,_hoverService)=${action},${options},${sessionContext},${_gitHubService},${_openerService},${_hoverService}: database operation took ${Date.now() - startTime} ms`);

				// A closed issue is effectively final, so it is only fetched once. Gate the
				// repeating loop on a stable boolean so poll results don't toggle it.
				const shouldPoll = derived(this, pollReader => model.issue.read(pollReader)?.state !== GitHubIssueState.Closed);
				consoleObservableLogger.debug(`constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_openerService=${_openerService},_hoverService=${_hoverService}): shouldPoll → ${shouldPoll}`);
				reader.store.add(autorun(pollReader => {
					if (shouldPoll.read(pollReader)) {
						pollReader.store.add(model.startPolling());
					}
				}));
			}
		}));

		this._register(autorun(reader => {
			this._issuesObs.read(reader);
			this.updateLabel();
			this.updateTooltip();
			consoleObservableLogger.debug(`<<< Exiting constructor(action=${action},options=${options},sessionContext=${sessionContext},_gitHubService=${_gitHubService},_openerService=${_openerService},_hoverService=${_hoverService})`);
		}));
	}

	protected override hasOpenDropdown(): boolean {
		consoleObservableLogger.debug('>>> Entering hasOpenDropdown()');
		consoleObservableLogger.debug('<<< Exiting hasOpenDropdown()');
		return this._issuePickerVisible;
	}

	protected override onDidClickButton(): void {
		if (this.hasOpenDropdown()) {
			consoleObservableLogger.debug('>>> Entering onDidClickButton()');
			this._hoverService.hideHover(true);
			consoleObservableLogger.debug('<<< Exiting onDidClickButton()');
			return;
		}

		const issues = this._issuesObs.get();
		consoleObservableLogger.debug(`onDidClickButton(): issues → ${issues}`);
		if (issues.length > 1) {
			this._showIssuePicker(issues);
			return;
		}

		super.onDidClickButton();
	}

	protected override getIconElement(): HTMLElement | undefined {
		const icon = this._computeIcon();
		consoleObservableLogger.debug(`getIconElement(): icon → ${icon}`);
		const iconElement = $(`span.chat-composite-bar-meta-item-icon${ThemeIcon.asCSSSelector(icon)}`);
		if (icon.color) {
			consoleObservableLogger.debug('>>> Entering getIconElement()');
			// Inline `!important` wins over `button.css`'s `.monaco-text-button .codicon
			// { color: inherit !important }`, so the glyph reflects the live issue state color.
			iconElement.style.setProperty('color', asCssVariable(icon.color.id), 'important');
		}
		return iconElement;
	}

	protected override getLabelText(): string {
		const issues = this._issuesObs.get();
		consoleObservableLogger.debug(`getLabelText(): issues → ${issues}`);
		consoleObservableLogger.debug('>>> Entering getLabelText()');
		if (issues.length === 0) {
		consoleObservableLogger.debug('<<< Exiting getLabelText()');
			return '';
		}
		return issues.length === 1
			? `#${issues[0].ref.number}`
			: localize('agentSessions.openIssue.count', "{0} issues", issues.length);
	}

	protected override getHoverContents(): IManagedHoverContent | undefined {
		const issues = this._issuesObs.get();
		consoleObservableLogger.debug(`getHoverContents(): issues → ${issues}`);
		consoleObservableLogger.debug('>>> Entering getHoverContents()');
		if (issues.length !== 1) {
			return this.getTooltip();
		}

		const { ref, issue } = issues[0];
		consoleObservableLogger.debug('<<< Exiting getHoverContents()');
		return {
			element: () => createIssueHoverElement({
				owner: ref.owner,
				repo: ref.repo,
				number: ref.number,
				repositoryHref: this._getRepositoryUri(ref).toString(true),
				issue,
				onDidClickRepository: () => this._openerService.open(this._getRepositoryUri(ref), { openExternal: true }),
			}),
		};
	}

	protected override getTooltip(): string {
		const issues = this._issuesObs.get();
		if (issues.length > 1) {
			consoleObservableLogger.debug('>>> Entering getTooltip()');
			consoleObservableLogger.debug('<<< Exiting getTooltip()');
			return localize('agentSessions.openIssue.tooltipMany', "Show the {0} Issues Referenced by This Session", issues.length);
		}
		const number = issues[0]?.ref.number;
		return number !== undefined
			? localize('agentSessions.openIssue.tooltipWithNumber', "Open Issue #{0}", number)
			: localize('agentSessions.openIssue.tooltip', "Open Issue");
	}

	private _computeIcon(): ThemeIcon {
		const issues = this._issuesObs.get();
		consoleObservableLogger.debug(`_computeIcon(): issues → ${issues}`);
		consoleObservableLogger.debug('>>> Entering _computeIcon()');
		if (issues.length === 1) {
			const issue = issues[0].issue;
			return issue ? computeIssueIcon(issue.state, issue.stateReason) : computeIssueIcon(GitHubIssueState.Open, undefined);
		}
		consoleObservableLogger.debug('<<< Exiting _computeIcon()');
		return computeAggregateIssueIcon(issues.map(({ issue }) => issue));
	}

	/**
	 * Shows the referenced issues below the pill. A sticky hover is used rather than a
	 * context menu because menu items render their icon on the label element, which would
	 * lose the per-issue state color.
	 */
	private _showIssuePicker(issues: readonly IResolvedSessionIssue[]): void {
		const target = this.button?.element;
		if (!target) {
			consoleObservableLogger.debug(`>>> Entering _showIssuePicker(issues=${issues})`);
			consoleObservableLogger.debug(`<<< Exiting _showIssuePicker(issues=${issues})`);
			return;
		}

		const entries = issues.map(({ ref, issue }) => ({
			owner: ref.owner,
			repo: ref.repo,
			number: ref.number,
			title: issue?.title,
			icon: issue ? computeIssueIcon(issue.state, issue.stateReason) : computeIssueIcon(GitHubIssueState.Open, undefined),
			uri: ref.uri,
		}));

		consoleObservableLogger.debug(`_showIssuePicker(issues=${issues}): entries → ${entries}`);
		this._issuePickerVisible = true;
		const hover = this._hoverService.showInstantHover({
			content: createGitHubReferenceListElement(entries, entry => {
				this._hoverService.hideHover();
				consoleObservableLogger.debug(`_showIssuePicker(issues=${issues}): this._issuePickerVisible → ${this._issuePickerVisible}`);
				this.actionRunner.run(this._action, new IssueActionContext(entry));
			}),
			target,
			position: { hoverPosition: HoverPosition.BELOW },
			persistence: { sticky: true, hideOnKeyDown: true },
			appearance: { showPointer: false, skipFadeInAnimation: true },
			trapFocus: true,
			onDidHide: () => this._issuePickerVisible = false,
		}, true);
		if (!hover) {
			consoleObservableLogger.debug(`_showIssuePicker(issues=${issues}): hover → ${hover}`);
			this._issuePickerVisible = false;
		}
	}

	private _getRepositoryUri(ref: IGitHubIssueRef): URI {
		consoleObservableLogger.debug(`>>> Entering _getRepositoryUri(ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting _getRepositoryUri(ref=${ref})`);
		return URI.parse(`https://github.com/${ref.owner}/${ref.repo}`);
	}
}

/**
 * Registers the {@link OpenIssueActionViewItem} for the open-issue action in the session
 * header meta toolbar. Registering it here (rather than in the core session header) keeps
 * the rendering of the GitHub-owned action co-located with the action itself.
 */
class OpenIssueActionViewItemContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.openIssueActionViewItem';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(actionViewItemService=${actionViewItemService})`);

		// The action view item service only notifies toolbars of a factory via the event
		// passed to register(), not on registration itself. A session header restored with
		// existing issues may create its meta toolbar before this contribution runs, so
		// announce the factory once right after registering to make those toolbars
		// re-render and pick it up.
		const onDidRegister = this._register(new Emitter<void>());
		this._register(actionViewItemService.register(Menus.SessionHeaderMeta, OpenIssueAction.ID, (action, options, instantiationService) => {
			if (!(action instanceof MenuItemAction)) {
				return undefined;
			}
			return instantiationService.createInstance(OpenIssueActionViewItem, action, options);
		}, onDidRegister.event));
		onDidRegister.fire();
		consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService}): onDidRegister → ${onDidRegister}`);
	}
}

registerWorkbenchContribution2(OpenIssueActionViewItemContribution.ID, OpenIssueActionViewItemContribution, WorkbenchPhase.AfterRestored);
