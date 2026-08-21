consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { Event } from '../../../../base/common/event.js';
import { IEditorMemento, IEditorCloseEvent, IEditorOpenContext, EditorResourceAccessor, SideBySideEditor } from '../../../common/editor.js';
import { EditorPane } from './editorPane.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { ITextResourceConfigurationService } from '../../../../editor/common/services/textResourceConfiguration.js';
import { IEditorGroupsService, IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IExtUri } from '../../../../base/common/resources.js';
import { DisposableMap, IDisposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { EditorInput } from '../../../common/editor/editorInput.js';

/**
 * Base class of editors that want to store and restore view state.
 */
export abstract class AbstractEditorWithViewState<T extends object> extends EditorPane {

	private viewState: IEditorMemento<T>;

	private readonly groupListener = this._register(new MutableDisposable());

	private editorViewStateDisposables: DisposableMap<EditorInput, IDisposable> | undefined;

	constructor(
		id: string,
		group: IEditorGroup,
		viewStateStorageKey: string,
		@ITelemetryService telemetryService: ITelemetryService,
		@IInstantiationService protected readonly instantiationService: IInstantiationService,
		@IStorageService storageService: IStorageService,
		@ITextResourceConfigurationService protected readonly textResourceConfigurationService: ITextResourceConfigurationService,
		@IThemeService themeService: IThemeService,
		@IEditorService protected readonly editorService: IEditorService,
		@IEditorGroupsService protected readonly editorGroupService: IEditorGroupsService
	) {
		super(id, group, telemetryService, themeService, storageService);

		this.viewState = this.getEditorMemento<T>(editorGroupService, textResourceConfigurationService, viewStateStorageKey, 100);
	}

	protected override setEditorVisible(visible: boolean): void {
	consoleObservableLogger.debug(`>>> Entering setEditorVisible(visible=${visible})`);

		// Listen to close events to trigger `onWillCloseEditorInGroup`
		this.groupListener.value = this.group.onWillCloseEditor(e => this.onWillCloseEditor(e));

		super.setEditorVisible(visible);
		consoleObservableLogger.debug(`<<< Exiting setEditorVisible(visible=${visible})`);
	}

	private onWillCloseEditor(e: IEditorCloseEvent): void {
		const editor = e.editor;
		if (editor === this.input) {
			consoleObservableLogger.debug(`>>> Entering onWillCloseEditor(e=${e})`);
			// React to editors closing to preserve or clear view state. This needs to happen
			// in the `onWillCloseEditor` because at that time the editor has not yet
			// been disposed and we can safely persist the view state.
			this.updateEditorViewState(editor);
			consoleObservableLogger.debug(`<<< Exiting onWillCloseEditor(e=${e})`);
		}
	}

	override clearInput(): void {
	consoleObservableLogger.debug('>>> Entering clearInput()');

		// Preserve current input view state before clearing
		this.updateEditorViewState(this.input);

		super.clearInput();
		consoleObservableLogger.debug('<<< Exiting clearInput()');
	}

	protected override saveState(): void {
	consoleObservableLogger.debug('>>> Entering saveState()');

		// Preserve current input view state before shutting down
		this.updateEditorViewState(this.input);

		super.saveState();
		consoleObservableLogger.debug('<<< Exiting saveState()');
	}

	/**
	 * Persist the current input's view state now. Useful for editors that can be
	 * hidden/backgrounded without being cleared or closed (e.g. when another
	 * editor becomes active), where the state would otherwise only be captured
	 * on close or shutdown.
	 */
	protected saveCurrentEditorViewState(): void {
		consoleObservableLogger.debug('>>> Entering saveCurrentEditorViewState()');
		this.updateEditorViewState(this.input);
		consoleObservableLogger.debug('<<< Exiting saveCurrentEditorViewState()');
	}

	private updateEditorViewState(input: EditorInput | undefined): void {
		if (!input || !this.tracksEditorViewState(input)) {
			consoleObservableLogger.debug(`>>> Entering updateEditorViewState(input=${input})`);
			consoleObservableLogger.debug(`<<< Exiting updateEditorViewState(input=${input})`);
			return; // ensure we have an input to handle view state for
		}

		const resource = this.toEditorViewStateResource(input);
		consoleObservableLogger.debug(`updateEditorViewState(input=${input}): resource → ${resource}`);
		if (!resource) {
			return; // we need a resource
		}

		// If we are not tracking disposed editor view state
		// make sure to clear the view state once the editor
		// is disposed.
		if (!this.tracksDisposedEditorViewState()) {
			if (!this.editorViewStateDisposables) {
				this.editorViewStateDisposables = this._register(new DisposableMap<EditorInput, IDisposable>());
			}

			if (!this.editorViewStateDisposables.has(input)) {
				this.editorViewStateDisposables.set(input, Event.once(input.onWillDispose)(() => {
					this.clearEditorViewState(resource, this.group);
					this.editorViewStateDisposables?.deleteAndDispose(input);
				}));
			}
		}

		// Clear the editor view state if:
		// - the editor view state should not be tracked for disposed editors
		// - the user configured to not restore view state unless the editor is still opened in the group
		if (
			(input.isDisposed() && !this.tracksDisposedEditorViewState()) ||
			(!this.shouldRestoreEditorViewState(input) && !this.group.contains(input))
		) {
			this.clearEditorViewState(resource, this.group);
			this.editorViewStateDisposables?.deleteAndDispose(input);
		}

		// Otherwise we save the view state
		else if (!input.isDisposed()) {
			this.saveEditorViewState(resource);
		}
	}

	private shouldRestoreEditorViewState(input: EditorInput, context?: IEditorOpenContext): boolean {

		// new editor: check with workbench.editor.restoreViewState setting
		if (context?.newInGroup) {
			consoleObservableLogger.debug(`>>> Entering shouldRestoreEditorViewState(input=${input},context=${context})`);
		consoleObservableLogger.debug(`<<< Exiting shouldRestoreEditorViewState(input=${input},context=${context})`);
			return this.textResourceConfigurationService.getValue<boolean>(EditorResourceAccessor.getOriginalUri(input, { supportSideBySide: SideBySideEditor.PRIMARY }), 'workbench.editor.restoreViewState') !== false /* restore by default */;
		}

		// existing editor: always restore viewstate
		return true;
	}

	override getViewState(): T | undefined {
		const input = this.input;
		if (!input || !this.tracksEditorViewState(input)) {
			consoleObservableLogger.debug('>>> Entering getViewState()');
			consoleObservableLogger.debug('<<< Exiting getViewState()');
			return; // need valid input for view state
		}

		const resource = this.toEditorViewStateResource(input);
		if (!resource) {
		consoleObservableLogger.debug(`getViewState(): resource → ${resource}`);
			return; // need a resource for finding view state
		}

		return this.computeEditorViewState(resource);
	}

	private saveEditorViewState(resource: URI): void {
		const editorViewState = this.computeEditorViewState(resource);
		consoleObservableLogger.debug(`saveEditorViewState(resource=${resource}): editorViewState → ${editorViewState}`);
		if (!editorViewState) {
			consoleObservableLogger.debug(`>>> Entering saveEditorViewState(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting saveEditorViewState(resource=${resource})`);
			return;
		}

		this.viewState.saveEditorState(this.group, resource, editorViewState);
	}

	protected loadEditorViewState(input: EditorInput | undefined, context?: IEditorOpenContext): T | undefined {
		if (!input) {
			consoleObservableLogger.debug(`>>> Entering loadEditorViewState(input=${input},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting loadEditorViewState(input=${input},context=${context})`);
			return undefined; // we need valid input
		}

		if (!this.tracksEditorViewState(input)) {
			return undefined; // not tracking for input
		}

		if (!this.shouldRestoreEditorViewState(input, context)) {
			return undefined; // not enabled for input
		}

		const resource = this.toEditorViewStateResource(input);
		if (!resource) {
		consoleObservableLogger.debug(`loadEditorViewState(input=${input},context=${context}): resource → ${resource}`);
			return; // need a resource for finding view state
		}

		return this.viewState.loadEditorState(this.group, resource);
	}

	protected moveEditorViewState(source: URI, target: URI, comparer: IExtUri): void {
		consoleObservableLogger.debug(`>>> Entering moveEditorViewState(source=${source},target=${target},comparer=${comparer})`);
		consoleObservableLogger.debug(`<<< Exiting moveEditorViewState(source=${source},target=${target},comparer=${comparer})`);
		return this.viewState.moveEditorState(source, target, comparer);
	}

	protected clearEditorViewState(resource: URI, group?: IEditorGroup): void {
		consoleObservableLogger.debug(`>>> Entering clearEditorViewState(resource=${resource},group=${group})`);
		this.viewState.clearEditorState(resource, group);
		consoleObservableLogger.debug(`<<< Exiting clearEditorViewState(resource=${resource},group=${group})`);
	}

	//#region Subclasses should/could override based on needs

	/**
	 * The actual method to provide for gathering the view state
	 * object for the control.
	 *
	 * @param resource the expected `URI` for the view state. This
	 * should be used as a way to ensure the view state in the
	 * editor control is matching the resource expected, for example
	 * by comparing with the underlying model (this was a fix for
	 * https://github.com/microsoft/vscode/issues/40114).
	 */
	protected abstract computeEditorViewState(resource: URI): T | undefined;

	/**
	 * Whether view state should be associated with the given input.
	 * Subclasses need to ensure that the editor input is expected
	 * for the editor.
	 */
	protected abstract tracksEditorViewState(input: EditorInput): boolean;

	/**
	 * Whether view state should be tracked even when the editor is
	 * disposed.
	 *
	 * Subclasses should override this if the input can be restored
	 * from the resource at a later point, e.g. if backed by files.
	 */
	protected tracksDisposedEditorViewState(): boolean {
		consoleObservableLogger.debug('>>> Entering tracksDisposedEditorViewState()');
		consoleObservableLogger.debug('<<< Exiting tracksDisposedEditorViewState()');
		return false;
	}

	/**
	 * Asks to return the `URI` to associate with the view state.
	 */
	protected abstract toEditorViewStateResource(input: EditorInput): URI | undefined;

	//#endregion
}
