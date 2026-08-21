/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../../base/common/uri.js';
import * as nls from '../../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IConfigurationChangeEvent, IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '../../../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../../../platform/registry/common/platform.js';
import { IWorkbenchContribution } from '../../../../../common/contributions.js';
import { Extensions, IViewDescriptorService, IViewsRegistry } from '../../../../../common/views.js';
import { VIEWLET_ID as debugContainerId } from '../../../../debug/common/debug.js';
import { NOTEBOOK_VARIABLE_VIEW_ENABLED } from './notebookVariableContextKeys.js';
import { NotebookVariablesView } from './notebookVariablesView.js';
import { getNotebookEditorFromEditorPane } from '../../notebookBrowser.js';
import { variablesViewIcon } from '../../notebookIcons.js';
import { NotebookSetting } from '../../../common/notebookCommon.js';
import { INotebookExecutionStateService } from '../../../common/notebookExecutionStateService.js';
import { INotebookKernelService } from '../../../common/notebookKernelService.js';
import { INotebookService } from '../../../common/notebookService.js';
import { IEditorService } from '../../../../../services/editor/common/editorService.js';

export class NotebookVariables extends Disposable implements IWorkbenchContribution {
	private listeners: IDisposable[] = [];
	private configListener: IDisposable;
	private initialized = false;

	private viewEnabled: IContextKey<boolean>;

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IEditorService private readonly editorService: IEditorService,
		@INotebookExecutionStateService private readonly notebookExecutionStateService: INotebookExecutionStateService,
		@INotebookKernelService private readonly notebookKernelService: INotebookKernelService,
		@INotebookService private readonly notebookDocumentService: INotebookService,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService
	) {
		super();

		this.viewEnabled = NOTEBOOK_VARIABLE_VIEW_ENABLED.bindTo(contextKeyService);

		this.listeners.push(this.editorService.onDidActiveEditorChange(() => this.handleInitEvent()));
		this.listeners.push(this.notebookExecutionStateService.onDidChangeExecution((e) => this.handleInitEvent(e.notebook)));

		this.configListener = configurationService.onDidChangeConfiguration((e) => this.handleConfigChange(e));
	}

	private handleConfigChange(e: IConfigurationChangeEvent) {
		consoleObservableLogger.debug(`>>> Entering handleConfigChange(e=${e})`);
		if (e.affectsConfiguration(NotebookSetting.notebookVariablesView)) {
			this.handleInitEvent();
			consoleObservableLogger.debug(`<<< Exiting handleConfigChange(e=${e})`);
		}
	}

	private handleInitEvent(notebook?: URI) {
		consoleObservableLogger.debug(`>>> Entering handleInitEvent(notebook=${notebook})`);
		const enabled =
			this.editorService.activeEditorPane?.getId() === 'workbench.editor.repl' ||
			this.configurationService.getValue(NotebookSetting.notebookVariablesView) ||
			// old setting key
			this.configurationService.getValue('notebook.experimental.variablesView');
		if (enabled && (!!notebook || this.editorService.activeEditorPane?.getId() === 'workbench.editor.notebook')) {
			if (this.hasVariableProvider(notebook) && !this.initialized && this.initializeView()) {
				this.viewEnabled.set(true);
				this.initialized = true;
				this.listeners.forEach(listener => listener.dispose());
				consoleObservableLogger.debug(`handleInitEvent(notebook=${notebook}): this.initialized → ${this.initialized}`);
			}
		}
	}

	private hasVariableProvider(notebookUri?: URI) {
		consoleObservableLogger.debug(`>>> Entering hasVariableProvider(notebookUri=${notebookUri})`);
		const notebook = notebookUri ?
			this.notebookDocumentService.getNotebookTextModel(notebookUri) :
			getNotebookEditorFromEditorPane(this.editorService.activeEditorPane)?.getViewModel()?.notebookDocument;
		consoleObservableLogger.debug(`<<< Exiting hasVariableProvider(notebookUri=${notebookUri})`);
		return notebook && this.notebookKernelService.getMatchingKernel(notebook).selected?.hasVariableProvider;
	}

	private initializeView() {
		consoleObservableLogger.debug('>>> Entering initializeView()');
		const debugViewContainer = this.viewDescriptorService.getViewContainerById(debugContainerId);

		consoleObservableLogger.debug(`initializeView(): debugViewContainer → ${debugViewContainer}`);
		if (debugViewContainer) {
			const viewsRegistry = Registry.as<IViewsRegistry>(Extensions.ViewsRegistry);
			consoleObservableLogger.debug(`initializeView(): viewsRegistry → ${viewsRegistry}`);
			const viewDescriptor = {
				id: 'workbench.notebook.variables', name: nls.localize2('notebookVariables', "Notebook Variables"),
				containerIcon: variablesViewIcon, ctorDescriptor: new SyncDescriptor(NotebookVariablesView),
				order: 50, weight: 5, canToggleVisibility: true, canMoveView: true, collapsed: false, when: NOTEBOOK_VARIABLE_VIEW_ENABLED
			};

			viewsRegistry.registerViews([viewDescriptor], debugViewContainer);
		consoleObservableLogger.debug('<<< Exiting initializeView()');
			return true;
		}

		return false;
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.listeners.forEach(listener => listener.dispose());
		this.configListener.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

}
