consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable, dispose, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { EditorActivation } from '../../../../platform/editor/common/editor.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IShellLaunchConfig, TerminalLocation } from '../../../../platform/terminal/common/terminal.js';
import { IEditorPane } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IDeserializedTerminalEditorInput, ITerminalEditorService, ITerminalInstance, ITerminalInstanceService, TerminalEditorLocation } from './terminal.js';
import { TerminalEditorInput } from './terminalEditorInput.js';
import { getInstanceFromResource } from './terminalUri.js';
import { TerminalContextKeys } from '../common/terminalContextKey.js';
import { IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService, ACTIVE_GROUP, SIDE_GROUP } from '../../../services/editor/common/editorService.js';
import { ILifecycleService } from '../../../services/lifecycle/common/lifecycle.js';

export class TerminalEditorService extends Disposable implements ITerminalEditorService {
	declare _serviceBrand: undefined;

	instances: ITerminalInstance[] = [];
	private _activeInstanceIndex: number = -1;
	private _isShuttingDown = false;
	private _activeOpenEditorRequest?: { instanceId: number; promise: Promise<IEditorPane | undefined> };

	private _terminalEditorActive: IContextKey<boolean>;

	private _editorInputs: Map</*resource*/string, TerminalEditorInput> = new Map();
	private _instanceDisposables: Map</*resource*/string, IDisposable[]> = new Map();

	private readonly _onDidDisposeInstance = this._register(new Emitter<ITerminalInstance>());
	readonly onDidDisposeInstance = this._onDidDisposeInstance.event;
	private readonly _onDidFocusInstance = this._register(new Emitter<ITerminalInstance>());
	readonly onDidFocusInstance = this._onDidFocusInstance.event;
	private readonly _onDidChangeInstanceCapability = this._register(new Emitter<ITerminalInstance>());
	readonly onDidChangeInstanceCapability = this._onDidChangeInstanceCapability.event;
	private readonly _onDidChangeActiveInstance = this._register(new Emitter<ITerminalInstance | undefined>());
	readonly onDidChangeActiveInstance = this._onDidChangeActiveInstance.event;
	private readonly _onDidChangeInstances = this._register(new Emitter<void>());
	readonly onDidChangeInstances = this._onDidChangeInstances.event;

	constructor(
		@IEditorService private readonly _editorService: IEditorService,
		@IEditorGroupsService private readonly _editorGroupsService: IEditorGroupsService,
		@ITerminalInstanceService private readonly _terminalInstanceService: ITerminalInstanceService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@IContextKeyService contextKeyService: IContextKeyService
	) {
		super();
		this._terminalEditorActive = TerminalContextKeys.terminalEditorActive.bindTo(contextKeyService);
		this._register(toDisposable(() => {
			for (const d of this._instanceDisposables.values()) {
				dispose(d);
			}
		}));
		this._register(lifecycleService.onWillShutdown(() => this._isShuttingDown = true));
		this._register(this._editorService.onDidActiveEditorChange(() => {
			const activeEditor = this._editorService.activeEditor;
			consoleObservableLogger.debug(`constructor(_editorService=${_editorService},_editorGroupsService=${_editorGroupsService},_terminalInstanceService=${_terminalInstanceService},_instantiationService=${_instantiationService},lifecycleService=${lifecycleService},contextKeyService=${contextKeyService}): activeEditor → ${activeEditor}`);
			const instance = activeEditor instanceof TerminalEditorInput ? activeEditor?.terminalInstance : undefined;
			const terminalEditorActive = !!instance && activeEditor instanceof TerminalEditorInput;
			this._terminalEditorActive.set(terminalEditorActive);
			if (terminalEditorActive) {
				activeEditor?.setGroup(this._editorService.activeEditorPane?.group);
				this.setActiveInstance(instance);
			} else {
				for (const instance of this.instances) {
					instance.resetFocusContextKey();
				}
			}
		}));
		this._register(this._editorService.onDidVisibleEditorsChange(() => {
			// add any terminal editors created via the editor service split command
			const knownIds = this.instances.map(i => i.instanceId);
			consoleObservableLogger.debug(`constructor(_editorService=${_editorService},_editorGroupsService=${_editorGroupsService},_terminalInstanceService=${_terminalInstanceService},_instantiationService=${_instantiationService},lifecycleService=${lifecycleService},contextKeyService=${contextKeyService}): knownIds → ${knownIds}`);
			const terminalEditors = this._getActiveTerminalEditors();
			consoleObservableLogger.debug(`constructor(_editorService=${_editorService},_editorGroupsService=${_editorGroupsService},_terminalInstanceService=${_terminalInstanceService},_instantiationService=${_instantiationService},lifecycleService=${lifecycleService},contextKeyService=${contextKeyService}): terminalEditors → ${terminalEditors}`);
			const unknownEditor = terminalEditors.find(input => {
				const inputId = input instanceof TerminalEditorInput ? input.terminalInstance?.instanceId : undefined;
				if (inputId === undefined) {
					return false;
				}
				return !knownIds.includes(inputId);
			});
			if (unknownEditor instanceof TerminalEditorInput && unknownEditor.terminalInstance) {
				this._editorInputs.set(unknownEditor.terminalInstance.resource.path, unknownEditor);
				this.instances.push(unknownEditor.terminalInstance);
			}
		}));

		// Remove the terminal from the managed instances when the editor closes. This fires when
		// dragging and dropping to another editor or closing the editor via cmd/ctrl+w.
		this._register(this._editorService.onDidCloseEditor(e => {
			const instance = e.editor instanceof TerminalEditorInput ? e.editor.terminalInstance : undefined;
			if (instance) {
				const instanceIndex = this.instances.findIndex(e => e === instance);
				consoleObservableLogger.debug(`constructor(_editorService=${_editorService},_editorGroupsService=${_editorGroupsService},_terminalInstanceService=${_terminalInstanceService},_instantiationService=${_instantiationService},lifecycleService=${lifecycleService},contextKeyService=${contextKeyService}): instanceIndex → ${instanceIndex}`);
				if (instanceIndex !== -1) {
					const wasActiveInstance = this.instances[instanceIndex] === this.activeInstance;
					this._removeInstance(instance);
					if (wasActiveInstance) {
						this.setActiveInstance(undefined);
					}
				}
			}
		}));
	}

	private _getActiveTerminalEditors(): EditorInput[] {
		consoleObservableLogger.debug('>>> Entering _getActiveTerminalEditors()');
		consoleObservableLogger.debug('<<< Exiting _getActiveTerminalEditors()');
		return this._editorService.visibleEditors.filter(e => e instanceof TerminalEditorInput && e.terminalInstance?.instanceId);
	}

	get activeInstance(): ITerminalInstance | undefined {
		if (this.instances.length === 0 || this._activeInstanceIndex === -1) {
			return undefined;
		}
		return this.instances[this._activeInstanceIndex];
	}

	setActiveInstance(instance: ITerminalInstance | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setActiveInstance(instance=${instance})`);
		this._activeInstanceIndex = instance ? this.instances.findIndex(e => e === instance) : -1;
		this._onDidChangeActiveInstance.fire(this.activeInstance);
		consoleObservableLogger.debug(`<<< Exiting setActiveInstance(instance=${instance})`);
	}

	async focusInstance(instance: ITerminalInstance): Promise<void> {
		if (!this.instances.includes(instance)) {
			consoleObservableLogger.debug(`>>> Entering focusInstance(instance=${instance})`);
			consoleObservableLogger.debug(`<<< Exiting focusInstance(instance=${instance})`);
			return;
		}
		this.setActiveInstance(instance);
		await this._revealEditor(instance);
		await instance.focusWhenReady(true);
	}

	async focusActiveInstance(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering focusActiveInstance()');
		consoleObservableLogger.debug('<<< Exiting focusActiveInstance()');
		return this.activeInstance?.focusWhenReady(true);
	}

	async openEditor(instance: ITerminalInstance, editorOptions?: TerminalEditorLocation): Promise<void> {
		const resource = this.resolveResource(instance);
		consoleObservableLogger.debug(`openEditor(instance=${instance},editorOptions=${editorOptions}): resource → ${resource}`);
		if (resource) {
			consoleObservableLogger.debug(`>>> Entering openEditor(instance=${instance},editorOptions=${editorOptions})`);
			await this._activeOpenEditorRequest?.promise;
			consoleObservableLogger.debug(`<<< Exiting openEditor(instance=${instance},editorOptions=${editorOptions})`);
			this._activeOpenEditorRequest = {
				instanceId: instance.instanceId,
				promise: this._editorService.openEditor({
					resource,
					description: instance.description || instance.shellLaunchConfig.type,
					options: {
						pinned: true,
						forceReload: true,
						preserveFocus: editorOptions?.preserveFocus,
						auxiliary: editorOptions?.auxiliary,
					}
				}, editorOptions?.viewColumn ?? ACTIVE_GROUP)
			};
			await this._activeOpenEditorRequest?.promise;
			this._activeOpenEditorRequest = undefined;
		}
		consoleObservableLogger.debug(`openEditor(instance=${instance},editorOptions=${editorOptions}): this._activeOpenEditorRequest → ${this._activeOpenEditorRequest}`);
	}

	resolveResource(instance: ITerminalInstance): URI {
		const resource = instance.resource;
		const inputKey = resource.path;
		const cachedEditor = this._editorInputs.get(inputKey);
		consoleObservableLogger.debug(`resolveResource(instance=${instance}): cachedEditor → ${cachedEditor}`);

		if (cachedEditor) {
			consoleObservableLogger.debug(`>>> Entering resolveResource(instance=${instance})`);
			consoleObservableLogger.debug(`<<< Exiting resolveResource(instance=${instance})`);
			return cachedEditor.resource;
		}

		instance.target = TerminalLocation.Editor;
		consoleObservableLogger.debug(`resolveResource(instance=${instance}): instance.target → ${instance.target}`);
		const input = this._instantiationService.createInstance(TerminalEditorInput, resource, instance);
		this._registerInstance(inputKey, input, instance);
		consoleObservableLogger.debug(`resolveResource(instance=${instance}): input → ${input}`);
		return input.resource;
	}

	getInputFromResource(resource: URI): TerminalEditorInput {
		const input = this._editorInputs.get(resource.path);
		consoleObservableLogger.debug(`getInputFromResource(resource=${resource}): input → ${input}`);
		if (!input) {
			consoleObservableLogger.debug(`>>> Entering getInputFromResource(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getInputFromResource(resource=${resource})`);
			throw new Error(`Could not get input from resource: ${resource.path}`);
		}
		return input;
	}

	private _registerInstance(inputKey: string, input: TerminalEditorInput, instance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _registerInstance(inputKey=${inputKey},input=${input},instance=${instance})`);
		this._editorInputs.set(inputKey, input);
		this._instanceDisposables.set(inputKey, [
			instance.onDidFocus(this._onDidFocusInstance.fire, this._onDidFocusInstance),
			instance.onDisposed(this._onDidDisposeInstance.fire, this._onDidDisposeInstance),
			instance.capabilities.onDidChangeCapabilities(() => this._onDidChangeInstanceCapability.fire(instance)),
		]);
		this.instances.push(instance);
		this._onDidChangeInstances.fire();
		consoleObservableLogger.debug(`<<< Exiting _registerInstance(inputKey=${inputKey},input=${input},instance=${instance})`);
	}

	private _removeInstance(instance: ITerminalInstance) {
		consoleObservableLogger.debug(`>>> Entering _removeInstance(instance=${instance})`);
		const inputKey = instance.resource.path;
		this._editorInputs.delete(inputKey);
		const instanceIndex = this.instances.findIndex(e => e === instance);
		consoleObservableLogger.debug(`_removeInstance(instance=${instance}): instanceIndex → ${instanceIndex}`);
		if (instanceIndex !== -1) {
			this.instances.splice(instanceIndex, 1);
		}
		const disposables = this._instanceDisposables.get(inputKey);
		consoleObservableLogger.debug(`_removeInstance(instance=${instance}): disposables → ${disposables}`);
		this._instanceDisposables.delete(inputKey);
		if (disposables) {
			dispose(disposables);
		}
		this._onDidChangeInstances.fire();
		consoleObservableLogger.debug(`<<< Exiting _removeInstance(instance=${instance})`);
	}

	getInstanceFromResource(resource?: URI): ITerminalInstance | undefined {
		consoleObservableLogger.debug(`>>> Entering getInstanceFromResource(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getInstanceFromResource(resource=${resource})`);
		return getInstanceFromResource(this.instances, resource);
	}

	async splitInstance(instanceToSplit: ITerminalInstance, shellLaunchConfig: IShellLaunchConfig = {}): Promise<ITerminalInstance> {
		if (instanceToSplit.target === TerminalLocation.Editor) {
			consoleObservableLogger.debug(`>>> Entering splitInstance(instanceToSplit=${instanceToSplit},shellLaunchConfig=${shellLaunchConfig})`);
			// Make sure the instance to split's group is active
			const group = this._editorInputs.get(instanceToSplit.resource.path)?.group;
			consoleObservableLogger.debug(`splitInstance(instanceToSplit=${instanceToSplit},shellLaunchConfig=${shellLaunchConfig}): group → ${group}`);
			if (group) {
				this._editorGroupsService.activateGroup(group);
			consoleObservableLogger.debug(`<<< Exiting splitInstance(instanceToSplit=${instanceToSplit},shellLaunchConfig=${shellLaunchConfig})`);
			}
		}
		const instance = this._terminalInstanceService.createInstance(shellLaunchConfig, TerminalLocation.Editor);
		consoleObservableLogger.debug(`splitInstance(instanceToSplit=${instanceToSplit},shellLaunchConfig=${shellLaunchConfig}): instance → ${instance}`);
		const resource = this.resolveResource(instance);
		consoleObservableLogger.debug(`splitInstance(instanceToSplit=${instanceToSplit},shellLaunchConfig=${shellLaunchConfig}): resource → ${resource}`);
		if (resource) {
			await this._editorService.openEditor({
				resource: URI.revive(resource),
				description: instance.description,
				options: {
					pinned: true,
					forceReload: true
				}
			}, SIDE_GROUP);
		}
		return instance;
	}

	reviveInput(deserializedInput: IDeserializedTerminalEditorInput): EditorInput {
		consoleObservableLogger.debug(`>>> Entering reviveInput(deserializedInput=${deserializedInput})`);
		const newDeserializedInput = { ...deserializedInput, findRevivedId: true };
		const instance = this._terminalInstanceService.createInstance({ attachPersistentProcess: newDeserializedInput }, TerminalLocation.Editor);
		consoleObservableLogger.debug(`reviveInput(deserializedInput=${deserializedInput}): instance → ${instance}`);
		const input = this._instantiationService.createInstance(TerminalEditorInput, instance.resource, instance);
		consoleObservableLogger.debug(`reviveInput(deserializedInput=${deserializedInput}): input → ${input}`);
		this._registerInstance(instance.resource.path, input, instance);
		consoleObservableLogger.debug(`<<< Exiting reviveInput(deserializedInput=${deserializedInput})`);
		return input;
	}

	detachInstance(instance: ITerminalInstance) {
		consoleObservableLogger.debug(`>>> Entering detachInstance(instance=${instance})`);
		const inputKey = instance.resource.path;
		const editorInput = this._editorInputs.get(inputKey);
		consoleObservableLogger.debug(`detachInstance(instance=${instance}): editorInput → ${editorInput}`);
		editorInput?.detachInstance();
		this._removeInstance(instance);
		// Don't dispose the input when shutting down to avoid layouts in the editor area
		if (!this._isShuttingDown) {
			editorInput?.dispose();
			consoleObservableLogger.debug(`<<< Exiting detachInstance(instance=${instance})`);
		}
	}

	async revealActiveEditor(preserveFocus?: boolean): Promise<void> {
		const instance = this.activeInstance;
		if (!instance) {
			consoleObservableLogger.debug(`>>> Entering revealActiveEditor(preserveFocus=${preserveFocus})`);
			consoleObservableLogger.debug(`<<< Exiting revealActiveEditor(preserveFocus=${preserveFocus})`);
			return;
		}
		await this._revealEditor(instance, preserveFocus);
	}

	private async _revealEditor(instance: ITerminalInstance, preserveFocus?: boolean): Promise<void> {
		// If there is an active openEditor call for this instance it will be revealed by that
		if (this._activeOpenEditorRequest?.instanceId === instance.instanceId) {
			consoleObservableLogger.debug(`>>> Entering _revealEditor(instance=${instance},preserveFocus=${preserveFocus})`);
			await this._activeOpenEditorRequest.promise;
			consoleObservableLogger.debug(`<<< Exiting _revealEditor(instance=${instance},preserveFocus=${preserveFocus})`);
			return;
		}

		const editorInput = this._editorInputs.get(instance.resource.path);
		consoleObservableLogger.debug(`_revealEditor(instance=${instance},preserveFocus=${preserveFocus}): editorInput → ${editorInput}`);
		if (!editorInput) {
			return;
		}

		await this._editorService.openEditor(
			editorInput,
			{
				pinned: true,
				forceReload: true,
				preserveFocus,
				activation: EditorActivation.PRESERVE
			}
		);
	}
}
