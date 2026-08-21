consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableMap, DisposableStore, combinedDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { autorun, observableFromEvent, observableSignalFromEvent } from '../../../../base/common/observable.js';
import { Event } from '../../../../base/common/event.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../platform/instantiation/common/serviceCollection.js';
import { IWorkbenchContribution } from '../../../../workbench/common/contributions.js';
import { EditorGroupView } from '../../../../workbench/browser/parts/editor/editorGroupView.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../workbench/services/editor/common/editorGroupsService.js';
import { AgentEditorCommentsOverlayWidget } from '../../../../workbench/services/agentEditorComments/browser/agentEditorCommentsOverlayWidget.js';
import { IAgentFeedbackService } from './agentFeedbackService.js';
import { hasUnsubmittedAgentFeedback, hasSessionEditorComments, navigateNextFeedbackActionId, navigatePreviousFeedbackActionId, navigationBearingFakeActionId, submitFeedbackActionId } from './agentFeedbackEditorActions.js';
import { getActiveResourceCandidates } from './agentFeedbackEditorUtils.js';
import { Menus } from '../../../browser/menus.js';
import { ICodeReviewService } from '../../codeReview/browser/codeReviewService.js';
import { EmptyFileEditorInput } from '../../editor/browser/emptyFileEditorInput.js';
import { getAcceptedAgentFeedbackCommentCount, getSessionEditorComments } from './sessionEditorComments.js';

export interface IAgentFeedbackOverlayEditorGroup extends IEditorGroup {
	readonly editorPaneContainer: HTMLElement;
}

export function getAgentFeedbackOverlayResourceCandidates(input: Parameters<typeof getActiveResourceCandidates>[0]): ReturnType<typeof getActiveResourceCandidates> {
	consoleObservableLogger.debug(`>>> Entering getAgentFeedbackOverlayResourceCandidates(input=${input})`);
	consoleObservableLogger.debug(`<<< Exiting getAgentFeedbackOverlayResourceCandidates(input=${input})`);
	return input instanceof EmptyFileEditorInput ? [] : getActiveResourceCandidates(input);
}

export class AgentFeedbackOverlayController {

	private readonly _store = new DisposableStore();
	private readonly _domNode = document.createElement('div');

	constructor(
		group: IAgentFeedbackOverlayEditorGroup,
		@IAgentFeedbackService agentFeedbackService: IAgentFeedbackService,
		@IInstantiationService instaService: IInstantiationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ICodeReviewService codeReviewService: ICodeReviewService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService})`);
		const container = group.editorPaneContainer;
		container.classList.add('agent-feedback-editor-overlay-host');
		this._store.add(toDisposable(() => container.classList.remove('agent-feedback-editor-overlay-host')));

		this._domNode.classList.add('agent-feedback-editor-overlay');
		this._domNode.style.position = 'absolute';
		this._domNode.style.bottom = '24px';
		this._domNode.style.right = '24px';
		this._domNode.style.zIndex = '100';

		const widget = this._store.add(instaService.createInstance(AgentEditorCommentsOverlayWidget, {
			menuId: Menus.AgentFeedbackEditorContent,
			submitActionId: submitFeedbackActionId,
			previousActionId: navigatePreviousFeedbackActionId,
			nextActionId: navigateNextFeedbackActionId,
			navigationBearingActionId: navigationBearingFakeActionId,
			telemetrySource: 'agentFeedback.overlayToolbar',
		}));
		this._domNode.appendChild(widget.getDomNode());
		consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): widget → ${widget}`);
		this._store.add(toDisposable(() => this._domNode.remove()));
		const hasCommentsContext = hasSessionEditorComments.bindTo(contextKeyService);
		consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): hasCommentsContext → ${hasCommentsContext}`);
		const hasAgentFeedbackContext = hasUnsubmittedAgentFeedback.bindTo(contextKeyService);
		consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): hasAgentFeedbackContext → ${hasAgentFeedbackContext}`);

		const show = () => {
			consoleObservableLogger.debug('>>> Entering show()');
			if (!container.contains(this._domNode)) {
				container.appendChild(this._domNode);
				consoleObservableLogger.debug('<<< Exiting show()');
			}
		};

		const hide = () => {
			consoleObservableLogger.debug('>>> Entering hide()');
			if (container.contains(this._domNode)) {
				widget.hide();
				this._domNode.remove();
				consoleObservableLogger.debug('<<< Exiting hide()');
			}
		};

		const activeSignal = observableSignalFromEvent(this, Event.any(
			group.onDidActiveEditorChange,
			group.onDidModelChange,
			agentFeedbackService.onDidChangeFeedback,
			agentFeedbackService.onDidChangeFeedbackVisibility,
			agentFeedbackService.onDidChangeNavigation,
			agentFeedbackService.onDidChangeFeedbackScope,
		));

		this._store.add(autorun(r => {
			activeSignal.read(r);

			const activeInput = group.activeEditorPane?.input;
			const candidates = getAgentFeedbackOverlayResourceCandidates(activeInput);
			consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): candidates → ${candidates}`);
			let navigationBearings = undefined;
			consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): navigationBearings → ${navigationBearings}`);
			let acceptedFeedbackCount = 0;
			consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): acceptedFeedbackCount → ${acceptedFeedbackCount}`);
			for (const candidate of candidates) {
				const sessionResource = agentFeedbackService.getFeedbackSessionResource(candidate);
				consoleObservableLogger.debug(`constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService}): sessionResource → ${sessionResource}`);
				if (!sessionResource) {
					continue;
				}

				const comments = getSessionEditorComments(
					sessionResource,
					agentFeedbackService.getFeedback(sessionResource),
					codeReviewService.getPRReviewState(sessionResource).read(r),
					agentFeedbackService.getVisibleResolvedFeedbackIds(sessionResource),
				);
				if (comments.length > 0) {
					navigationBearings = agentFeedbackService.getNavigationBearing(sessionResource, comments);
					acceptedFeedbackCount = getAcceptedAgentFeedbackCommentCount(comments);
					break;
				}
			}

			if (!navigationBearings) {
				hasCommentsContext.set(false);
				hasAgentFeedbackContext.set(false);
				hide();
				return;
			}

			hasCommentsContext.set(true);
			hasAgentFeedbackContext.set(acceptedFeedbackCount > 0);
			widget.show(navigationBearings, acceptedFeedbackCount, group);
			show();
			consoleObservableLogger.debug(`<<< Exiting constructor(group=${group},agentFeedbackService=${agentFeedbackService},instaService=${instaService},contextKeyService=${contextKeyService},codeReviewService=${codeReviewService})`);
		}));
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._store.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class AgentFeedbackEditorOverlay implements IWorkbenchContribution {

	static readonly ID = 'chat.agentFeedback.editorOverlay';

	private readonly _store = new DisposableStore();

	constructor(
		@IEditorGroupsService editorGroupsService: IEditorGroupsService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService})`);
		const editorGroups = observableFromEvent(
			this,
			Event.any(editorGroupsService.onDidAddGroup, editorGroupsService.onDidRemoveGroup),
			() => editorGroupsService.groups
		);

		const overlayWidgets = this._store.add(new DisposableMap<IEditorGroup>());
		consoleObservableLogger.debug(`constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService}): overlayWidgets → ${overlayWidgets}`);

		this._store.add(autorun(r => {
			const groups = editorGroups.read(r);
			consoleObservableLogger.debug(`constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService}): groups → ${groups}`);
			const toDelete = new Set(overlayWidgets.keys());
			consoleObservableLogger.debug(`constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService}): toDelete → ${toDelete}`);

			for (const group of groups) {
				if (!(group instanceof EditorGroupView)) {
					continue;
				}

				toDelete.delete(group);

				if (!overlayWidgets.has(group)) {
					const scopedInstaService = instantiationService.createChild(
						new ServiceCollection([IContextKeyService, group.scopedContextKeyService])
					);

					consoleObservableLogger.debug(`constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService}): scopedInstaService → ${scopedInstaService}`);
					const ctrl = scopedInstaService.createInstance(AgentFeedbackOverlayController, group);
					consoleObservableLogger.debug(`constructor(editorGroupsService=${editorGroupsService},instantiationService=${instantiationService}): ctrl → ${ctrl}`);
					overlayWidgets.set(group, combinedDisposable(ctrl, scopedInstaService));
				}
			}

			for (const group of toDelete) {
				overlayWidgets.deleteAndDispose(group);
			}
		}));
	}

	dispose(): void {
		this._store.dispose();
	}
}
