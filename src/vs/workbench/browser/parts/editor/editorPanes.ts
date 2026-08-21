/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { IAction } from '../../../../base/common/actions.js';
import { Emitter } from '../../../../base/common/event.js';
import Severity from '../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { EditorExtensions, EditorInputCapabilities, IEditorOpenContext, IVisibleEditorPane, isEditorOpenError } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { Dimension, show, hide, IDomNodePagePosition, isAncestor, getActiveElement, getWindowById, isEditableElement, $ } from '../../../../base/browser/dom.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IEditorPaneRegistry, IEditorPaneDescriptor } from '../../editor.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';
import { EditorPane } from './editorPane.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorProgressService, LongRunningOperation } from '../../../../platform/progress/common/progress.js';
import { IEditorGroupView, DEFAULT_EDITOR_MIN_DIMENSIONS, DEFAULT_EDITOR_MAX_DIMENSIONS, IInternalEditorOpenOptions } from './editor.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { ErrorPlaceholderEditor, IErrorEditorPlaceholderOptions, WorkspaceTrustRequiredPlaceholderEditor } from './editorPlaceholder.js';
import { EditorOpenSource, IEditorOptions } from '../../../../platform/editor/common/editor.js';
import { isCancellationError } from '../../../../base/common/errors.js';
import { toErrorMessage } from '../../../../base/common/errorMessage.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IDialogService, IPromptButton, IPromptCancelButton } from '../../../../platform/dialogs/common/dialogs.js';
import { IBoundarySashes } from '../../../../base/browser/ui/sash/sash.js';
import { IHostService } from '../../../services/host/browser/host.js';

export interface IOpenEditorResult {

	/**
	 * The editor pane used for opening. This can be a generic
	 * placeholder in certain cases, e.g. when workspace trust
	 * is required, or an editor fails to restore.
	 *
	 * Will be `undefined` if an error occurred while trying to
	 * open the editor and in cases where no placeholder is being
	 * used.
	 */
	readonly pane?: EditorPane;

	/**
	 * Whether the editor changed as a result of opening.
	 */
	readonly changed?: boolean;

	/**
	 * This property is set when an editor fails to restore and
	 * is shown with a generic place holder. It allows callers
	 * to still present the error to the user in that case.
	 */
	readonly error?: Error;

	/**
	 * This property indicates whether the open editor operation was
	 * cancelled or not. The operation may have been cancelled
	 * in case another editor open operation was triggered right
	 * after cancelling this one out.
	 */
	readonly cancelled?: boolean;
}

export class EditorPanes extends Disposable {

	//#region Events

	private readonly _onDidFocus = this._register(new Emitter<void>());
	readonly onDidFocus = this._onDidFocus.event;

	private _onDidChangeSizeConstraints = this._register(new Emitter<{ width: number; height: number } | undefined>());
	readonly onDidChangeSizeConstraints = this._onDidChangeSizeConstraints.event;

	//#endregion

	get minimumWidth() { return this._activeEditorPane?.minimumWidth ?? DEFAULT_EDITOR_MIN_DIMENSIONS.width; }
	get minimumHeight() { return this._activeEditorPane?.minimumHeight ?? DEFAULT_EDITOR_MIN_DIMENSIONS.height; }
	get maximumWidth() { return this._activeEditorPane?.maximumWidth ?? DEFAULT_EDITOR_MAX_DIMENSIONS.width; }
	get maximumHeight() { return this._activeEditorPane?.maximumHeight ?? DEFAULT_EDITOR_MAX_DIMENSIONS.height; }

	private _activeEditorPane: EditorPane | null = null;
	get activeEditorPane(): IVisibleEditorPane | null { return this._activeEditorPane as IVisibleEditorPane | null; }

	private readonly editorPanes: EditorPane[] = [];
	private readonly mapEditorPaneToPendingSetInput = new Map<EditorPane, Promise<void>>();

	private readonly activeEditorPaneDisposables = this._register(new DisposableStore());

	private pagePosition: IDomNodePagePosition | undefined;
	private boundarySashes: IBoundarySashes | undefined;

	private readonly editorOperation: LongRunningOperation;
	private readonly editorPanesRegistry = Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane);

	constructor(
		private readonly editorGroupParent: HTMLElement,
		private readonly editorPanesParent: HTMLElement,
		private readonly groupView: IEditorGroupView,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IEditorProgressService editorProgressService: IEditorProgressService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustService: IWorkspaceTrustManagementService,
		@ILogService private readonly logService: ILogService,
		@IDialogService private readonly dialogService: IDialogService,
		@IHostService private readonly hostService: IHostService
	) {
		super();

		this.editorOperation = this._register(new LongRunningOperation(editorProgressService));

		this.registerListeners();
	}

	private registerListeners(): void {
		consoleObservableLogger.debug('>>> Entering registerListeners()');
		this._register(this.workspaceTrustService.onDidChangeTrust(() => this.onDidChangeWorkspaceTrust()));
		consoleObservableLogger.debug('<<< Exiting registerListeners()');
	}

	private onDidChangeWorkspaceTrust() {
	consoleObservableLogger.debug('>>> Entering onDidChangeWorkspaceTrust()');

		// If the active editor pane requires workspace trust
		// we need to re-open it anytime trust changes to
		// account for it.
		// For that we explicitly call into the group-view
		// to handle errors properly.
		const editor = this._activeEditorPane?.input;
		const options = this._activeEditorPane?.options;
		if (editor?.hasCapability(EditorInputCapabilities.RequiresTrust)) {
			this.groupView.openEditor(editor, options);
			consoleObservableLogger.debug('<<< Exiting onDidChangeWorkspaceTrust()');
		}
	}

	async openEditor(editor: EditorInput, options: IEditorOptions | undefined, internalOptions: IInternalEditorOpenOptions | undefined, context: IEditorOpenContext = Object.create(null)): Promise<IOpenEditorResult> {
		try {
			return await this.doOpenEditor(this.getEditorPaneDescriptor(editor), editor, options, internalOptions, context);
		} catch (error) {
		consoleObservableLogger.debug(`>>> Entering openEditor(editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);

			consoleObservableLogger.error(`Exception in openEditor(editor=${editor},options=${options},internalOptions=${internalOptions},context=${context}): ${(error as Error).message}`, error);
			// First check if caller instructed us to ignore error handling
			if (options?.ignoreError) {
			consoleObservableLogger.debug(`<<< Exiting openEditor(editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);
				return { error };
			}

			// In case of an error when opening an editor, we still want to show
			// an editor in the desired location to preserve the user intent and
			// view state (e.g. when restoring).
			//
			// For that reason we have place holder editors that can convey a
			// message with actions the user can click on.

			return this.doShowError(error, editor, options, internalOptions, context);
		}
	}

	private async doShowError(error: Error, editor: EditorInput, options: IEditorOptions | undefined, internalOptions: IInternalEditorOpenOptions | undefined, context?: IEditorOpenContext): Promise<IOpenEditorResult> {

		// Always log the error to figure out what is going on
		this.logService.error(error);

		// Show as modal dialog when explicit user action unless disabled
		let errorHandled = false;
		consoleObservableLogger.debug(`doShowError(error=${error},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context}): errorHandled → ${errorHandled}`);
		if (options?.source === EditorOpenSource.USER && (!isEditorOpenError(error) || error.allowDialog)) {
			consoleObservableLogger.debug(`>>> Entering doShowError(error=${error},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting doShowError(error=${error},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);
			errorHandled = await this.doShowErrorDialog(error, editor);
		}

		// Return early if the user dealt with the error already
		if (errorHandled) {
			return { error };
		}

		// Show as editor placeholder: pass over the error to display
		const editorPlaceholderOptions: IErrorEditorPlaceholderOptions = { ...options };
		if (!isCancellationError(error)) {
			editorPlaceholderOptions.error = error;
			consoleObservableLogger.debug(`doShowError(error=${error},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context}): editorPlaceholderOptions.error → ${editorPlaceholderOptions.error}`);
		}

		return {
			...(await this.doOpenEditor(ErrorPlaceholderEditor.DESCRIPTOR, editor, editorPlaceholderOptions, internalOptions, context)),
			error
		};
	}

	private async doShowErrorDialog(error: Error, editor: EditorInput): Promise<boolean> {
		let severity = Severity.Error;
		consoleObservableLogger.debug(`doShowErrorDialog(error=${error},editor=${editor}): severity → ${severity}`);
		let message: string | undefined = undefined;
		let detail: string | undefined = toErrorMessage(error);
		let errorActions: readonly IAction[] | undefined = undefined;

		if (isEditorOpenError(error)) {
			consoleObservableLogger.debug(`>>> Entering doShowErrorDialog(error=${error},editor=${editor})`);
			errorActions = error.actions;
			severity = error.forceSeverity ?? Severity.Error;
			if (error.forceMessage) {
				message = error.message;
				detail = undefined;
			consoleObservableLogger.error(`Exception in doShowErrorDialog(error=${error},editor=${editor}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting doShowErrorDialog(error=${error},editor=${editor})`);
			}
		}

		if (!message) {
			message = localize('editorOpenErrorDialog', "Unable to open '{0}'", editor.getName());
		}

		const buttons: IPromptButton<IAction | undefined>[] = [];
		if (errorActions && errorActions.length > 0) {
			for (const errorAction of errorActions) {
				buttons.push({
					label: errorAction.label,
					run: () => errorAction
				});
			}
		} else {
			buttons.push({
				label: localize({ key: 'ok', comment: ['&& denotes a mnemonic'] }, "&&OK"),
				run: () => undefined
			});
		}

		let cancelButton: IPromptCancelButton<undefined> | undefined = undefined;
		if (buttons.length === 1) {
			cancelButton = {
				run: () => {
					errorHandled = true; // treat cancel as handled and do not show placeholder

					return undefined;
				}
			};
		}

		let errorHandled = false;  // by default, show placeholder

		const { result } = await this.dialogService.prompt({
			type: severity,
			message,
			detail,
			buttons,
			cancelButton
		});

		consoleObservableLogger.debug(`doShowErrorDialog(error=${error},editor=${editor}): errorHandled → ${errorHandled}`);
		if (result) {
			const errorActionResult = result.run();
			consoleObservableLogger.debug(`doShowErrorDialog(error=${error},editor=${editor}): errorActionResult → ${errorActionResult}`);
			if (errorActionResult instanceof Promise) {
				errorActionResult.catch(error => this.dialogService.error(toErrorMessage(error)));
			}

			errorHandled = true; // treat custom error action as handled and do not show placeholder
		}

		return errorHandled;
	}

	private async doOpenEditor(descriptor: IEditorPaneDescriptor, editor: EditorInput, options: IEditorOptions | undefined, internalOptions: IInternalEditorOpenOptions | undefined, context: IEditorOpenContext = Object.create(null)): Promise<IOpenEditorResult> {

		// Editor pane
		const pane = this.doShowEditorPane(descriptor);
		consoleObservableLogger.debug(`doOpenEditor(descriptor=${descriptor},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context}): pane → ${pane}`);

		// Remember current active element for deciding to restore focus later
		const activeElement = getActiveElement();
		consoleObservableLogger.debug(`doOpenEditor(descriptor=${descriptor},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context}): activeElement → ${activeElement}`);

		// Apply input to pane
		const { changed, cancelled } = await this.doSetInput(pane, editor, options, context);

		// Make sure to pass focus to the pane or otherwise
		// make sure that the pane window is visible unless
		// this has been explicitly disabled.
		if (!cancelled) {
			consoleObservableLogger.debug(`>>> Entering doOpenEditor(descriptor=${descriptor},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);
			const focus = !options?.preserveFocus;
			if (focus && this.shouldRestoreFocus(activeElement)) {
				pane.focus();
			} else if (!internalOptions?.preserveWindowOrder) {
				this.hostService.moveTop(getWindowById(this.groupView.windowId, true).window);
			consoleObservableLogger.debug(`<<< Exiting doOpenEditor(descriptor=${descriptor},editor=${editor},options=${options},internalOptions=${internalOptions},context=${context})`);
			}
		}

		return { pane, changed, cancelled };
	}

	private shouldRestoreFocus(expectedActiveElement: Element | null): boolean {
		if (!this.layoutService.isRestored()) {
			consoleObservableLogger.debug(`>>> Entering shouldRestoreFocus(expectedActiveElement=${expectedActiveElement})`);
			consoleObservableLogger.debug(`<<< Exiting shouldRestoreFocus(expectedActiveElement=${expectedActiveElement})`);
			return true; // restore focus if we are not restored yet on startup
		}

		if (!expectedActiveElement) {
			return true; // restore focus if nothing was focused
		}

		const activeElement = getActiveElement();
		consoleObservableLogger.debug(`shouldRestoreFocus(expectedActiveElement=${expectedActiveElement}): activeElement → ${activeElement}`);
		if (!activeElement || activeElement === expectedActiveElement.ownerDocument.body) {
			return true; // restore focus if nothing is focused currently
		}

		const same = expectedActiveElement === activeElement;
		if (same) {
			return true; // restore focus if same element is still active
		}

		if (!isEditableElement(activeElement)) {

			// This is to avoid regressions from not restoring focus as we used to:
			// Only allow a different input element (or textarea) to remain focused
			// but not other elements that do not accept text input.

			return true;
		}

		if (isAncestor(activeElement, this.editorGroupParent)) {
			return true; // restore focus if active element is still inside our editor group
		}

		return false; // do not restore focus
	}

	private getEditorPaneDescriptor(editor: EditorInput): IEditorPaneDescriptor {
		if (editor.hasCapability(EditorInputCapabilities.RequiresTrust) && !this.workspaceTrustService.isWorkspaceTrusted()) {
			consoleObservableLogger.debug(`>>> Entering getEditorPaneDescriptor(editor=${editor})`);
			// Workspace trust: if an editor signals it needs workspace trust
			// but the current workspace is untrusted, we fallback to a generic
			// editor descriptor to indicate this an do NOT load the registered
			consoleObservableLogger.debug(`<<< Exiting getEditorPaneDescriptor(editor=${editor})`);
			// editor.
			return WorkspaceTrustRequiredPlaceholderEditor.DESCRIPTOR;
		}

		return assertReturnsDefined(this.editorPanesRegistry.getEditorPane(editor));
	}

	private doShowEditorPane(descriptor: IEditorPaneDescriptor): EditorPane {

		// Return early if the currently active editor pane can handle the input
		if (this._activeEditorPane && descriptor.describes(this._activeEditorPane)) {
			consoleObservableLogger.debug(`>>> Entering doShowEditorPane(descriptor=${descriptor})`);
			consoleObservableLogger.debug(`<<< Exiting doShowEditorPane(descriptor=${descriptor})`);
			return this._activeEditorPane;
		}

		// Hide active one first
		this.doHideActiveEditorPane();

		// Create editor pane
		const editorPane = this.doCreateEditorPane(descriptor);
		consoleObservableLogger.debug(`doShowEditorPane(descriptor=${descriptor}): editorPane → ${editorPane}`);

		// Set editor as active
		this.doSetActiveEditorPane(editorPane);

		// Show editor
		const container = assertReturnsDefined(editorPane.getContainer());
		consoleObservableLogger.debug(`doShowEditorPane(descriptor=${descriptor}): container → ${container}`);
		this.editorPanesParent.appendChild(container);
		show(container);

		// Indicate to editor that it is now visible
		editorPane.setVisible(true);

		// Layout
		if (this.pagePosition) {
			editorPane.layout(new Dimension(this.pagePosition.width, this.pagePosition.height), { top: this.pagePosition.top, left: this.pagePosition.left });
		}

		// Boundary sashes
		if (this.boundarySashes) {
			editorPane.setBoundarySashes(this.boundarySashes);
		}

		return editorPane;
	}

	private doCreateEditorPane(descriptor: IEditorPaneDescriptor): EditorPane {

		// Instantiate editor
		const editorPane = this.doInstantiateEditorPane(descriptor);
		consoleObservableLogger.debug(`doCreateEditorPane(descriptor=${descriptor}): editorPane → ${editorPane}`);

		// Create editor container as needed
		if (!editorPane.getContainer()) {
			consoleObservableLogger.debug(`>>> Entering doCreateEditorPane(descriptor=${descriptor})`);
			const editorPaneContainer = $('.editor-instance');

			consoleObservableLogger.debug(`doCreateEditorPane(descriptor=${descriptor}): editorPaneContainer → ${editorPaneContainer}`);
			// It is cruicial to append the container to its parent before
			// passing on to the create() method of the pane so that the
			// right `window` can be determined in floating window cases.
			this.editorPanesParent.appendChild(editorPaneContainer);

			try {
				editorPane.create(editorPaneContainer);
			} catch (error) {
			consoleObservableLogger.error(`Exception in doCreateEditorPane(descriptor=${descriptor}): ${(error as Error).message}`, error);

				// At this point the editor pane container is not healthy
				// and as such, we remove it from the pane parent and hide
				// it so that we have a chance to show an error placeholder.
				// Not doing so would result in multiple `.editor-instance`
				// lingering around in the DOM.

				editorPaneContainer.remove();
				hide(editorPaneContainer);

				throw error;
			consoleObservableLogger.debug(`<<< Exiting doCreateEditorPane(descriptor=${descriptor})`);
			}
		}

		return editorPane;
	}

	private doInstantiateEditorPane(descriptor: IEditorPaneDescriptor): EditorPane {

		// Return early if already instantiated
		const existingEditorPane = this.editorPanes.find(editorPane => descriptor.describes(editorPane));
		consoleObservableLogger.debug(`doInstantiateEditorPane(descriptor=${descriptor}): existingEditorPane → ${existingEditorPane}`);
		if (existingEditorPane) {
			consoleObservableLogger.debug(`>>> Entering doInstantiateEditorPane(descriptor=${descriptor})`);
			consoleObservableLogger.debug(`<<< Exiting doInstantiateEditorPane(descriptor=${descriptor})`);
			return existingEditorPane;
		}

		// Otherwise instantiate new
		const editorPane = this._register(descriptor.instantiate(this.instantiationService, this.groupView));
		consoleObservableLogger.debug(`doInstantiateEditorPane(descriptor=${descriptor}): editorPane → ${editorPane}`);
		this.editorPanes.push(editorPane);

		return editorPane;
	}

	private doSetActiveEditorPane(editorPane: EditorPane | null) {
		consoleObservableLogger.debug(`>>> Entering doSetActiveEditorPane(editorPane=${editorPane})`);
		this._activeEditorPane = editorPane;

		// Clear out previous active editor pane listeners
		this.activeEditorPaneDisposables.clear();
		consoleObservableLogger.debug(`doSetActiveEditorPane(editorPane=${editorPane}): this._activeEditorPane → ${this._activeEditorPane}`);

		// Listen to editor pane changes
		if (editorPane) {
			this.activeEditorPaneDisposables.add(editorPane.onDidChangeSizeConstraints(e => this._onDidChangeSizeConstraints.fire(e)));
			this.activeEditorPaneDisposables.add(editorPane.onDidFocus(() => this._onDidFocus.fire()));
		}

		// Indicate that size constraints could have changed due to new editor
		this._onDidChangeSizeConstraints.fire(undefined);
		consoleObservableLogger.debug(`<<< Exiting doSetActiveEditorPane(editorPane=${editorPane})`);
	}

	private async doSetInput(editorPane: EditorPane, editor: EditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext): Promise<{ changed: boolean; cancelled: boolean }> {

		// If the input did not change, return early and only
		// apply the options unless the options instruct us to
		// force open it even if it is the same
		let inputMatches = editorPane.input?.matches(editor);
		consoleObservableLogger.debug(`doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context}): inputMatches → ${inputMatches}`);
		if (inputMatches && !options?.forceReload) {
		consoleObservableLogger.debug(`>>> Entering doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context})`);

			// We have to await a pending `setInput()` call for this
			// pane before we can call into `setOptions()`, otherwise
			// we risk calling when the input is not yet fully applied.
			if (this.mapEditorPaneToPendingSetInput.has(editorPane)) {
				await this.mapEditorPaneToPendingSetInput.get(editorPane);
			}

			// At this point, the input might have changed, so we check again
			inputMatches = editorPane.input?.matches(editor);
			if (inputMatches) {
				editorPane.setOptions(options);
			}

			return { changed: false, cancelled: !inputMatches };
		}

		// Start a new editor input operation to report progress
		// and to support cancellation. Any new operation that is
		// started will cancel the previous one.
		const operation = this.editorOperation.start(this.layoutService.isRestored() ? 800 : 3200);
		consoleObservableLogger.debug(`doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context}): operation → ${operation}`);

		let cancelled = false;
		consoleObservableLogger.debug(`doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context}): cancelled → ${cancelled}`);
		try {

			// Clear the current input before setting new input
			// This ensures that a slow loading input will not
			// be visible for the duration of the new input to
			// load (https://github.com/microsoft/vscode/issues/34697)
			editorPane.clearInput();

			// Set the input to the editor pane and keep track of it
			const pendingSetInput = editorPane.setInput(editor, options, context, operation.token);
			consoleObservableLogger.debug(`doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context}): pendingSetInput → ${pendingSetInput}`);
			this.mapEditorPaneToPendingSetInput.set(editorPane, pendingSetInput);
			await pendingSetInput;

			if (!operation.isCurrent()) {
				cancelled = true;
			}
		} catch (error) {
			consoleObservableLogger.error(`Exception in doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context}): ${(error as Error).message}`, error);
			if (!operation.isCurrent()) {
				cancelled = true;
			} else {
				throw error;
			}
		} finally {
			if (operation.isCurrent()) {
				this.mapEditorPaneToPendingSetInput.delete(editorPane);
			}
			operation.stop();
		}

		consoleObservableLogger.debug(`<<< Exiting doSetInput(editorPane=${editorPane},editor=${editor},options=${options},context=${context})`);
		return { changed: !inputMatches, cancelled };
	}

	private doHideActiveEditorPane(): void {
		if (!this._activeEditorPane) {
			consoleObservableLogger.debug('>>> Entering doHideActiveEditorPane()');
			consoleObservableLogger.debug('<<< Exiting doHideActiveEditorPane()');
			return;
		}

		// Stop any running operation
		this.editorOperation.stop();

		// Indicate to editor pane before removing the editor from
		// the DOM to give a chance to persist certain state that
		// might depend on still being the active DOM element.
		this.safeRun(() => this._activeEditorPane?.clearInput());
		this.safeRun(() => this._activeEditorPane?.setVisible(false));

		// Clear any pending setInput promise
		this.mapEditorPaneToPendingSetInput.delete(this._activeEditorPane);

		// Remove editor pane from parent
		const editorPaneContainer = this._activeEditorPane.getContainer();
		consoleObservableLogger.debug(`doHideActiveEditorPane(): editorPaneContainer → ${editorPaneContainer}`);
		if (editorPaneContainer) {
			editorPaneContainer.remove();
			hide(editorPaneContainer);
		}

		// Clear active editor pane
		this.doSetActiveEditorPane(null);
	}

	closeEditor(editor: EditorInput): void {
		if (this._activeEditorPane?.input && editor.matches(this._activeEditorPane.input)) {
			consoleObservableLogger.debug(`>>> Entering closeEditor(editor=${editor})`);
			this.doHideActiveEditorPane();
			consoleObservableLogger.debug(`<<< Exiting closeEditor(editor=${editor})`);
		}
	}

	setVisible(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
		this.safeRun(() => this._activeEditorPane?.setVisible(visible));
		consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
	}

	layout(pagePosition: IDomNodePagePosition): void {
		consoleObservableLogger.debug(`>>> Entering layout(pagePosition=${pagePosition})`);
		this.pagePosition = pagePosition;

		consoleObservableLogger.debug(`layout(pagePosition=${pagePosition}): this.pagePosition → ${this.pagePosition}`);
		this.safeRun(() => this._activeEditorPane?.layout(new Dimension(pagePosition.width, pagePosition.height), pagePosition));
	}

	setBoundarySashes(sashes: IBoundarySashes): void {
		consoleObservableLogger.debug(`>>> Entering setBoundarySashes(sashes=${sashes})`);
		this.boundarySashes = sashes;

		this.safeRun(() => this._activeEditorPane?.setBoundarySashes(sashes));
		consoleObservableLogger.debug(`setBoundarySashes(sashes=${sashes}): this.boundarySashes → ${this.boundarySashes}`);
	}

	private safeRun(fn: () => void): void {

		// We delegate many calls to the active editor pane which
		// can be any kind of editor. We must ensure that our calls
		// do not throw, for example in `layout()` because that can
		// mess with the grid layout.

		try {
			fn();
		} catch (error) {
			consoleObservableLogger.error(`Exception in safeRun(fn=${fn}): ${(error as Error).message}`, error);
			this.logService.error(error);
		}
	}
}
