/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Button } from '../../../../../../../base/browser/ui/button/button.js';
import { Codicon } from '../../../../../../../base/common/codicons.js';
import { Event } from '../../../../../../../base/common/event.js';
import { MarkdownString } from '../../../../../../../base/common/htmlContent.js';
import { MutableDisposable } from '../../../../../../../base/common/lifecycle.js';
import { autorun, observableValue } from '../../../../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../../../../base/common/themables.js';
import { URI } from '../../../../../../../base/common/uri.js';
import { localize } from '../../../../../../../nls.js';
import { IInstantiationService } from '../../../../../../../platform/instantiation/common/instantiation.js';
import { IMarkdownRendererService } from '../../../../../../../platform/markdown/browser/markdownRenderer.js';
import { defaultButtonStyles } from '../../../../../../../platform/theme/browser/defaultStyles.js';
import { ChatErrorLevel, ChatMcpAppData, IChatToolInvocation, IChatToolInvocationSerialized } from '../../../../common/chatService/chatService.js';
import { IChatCodeBlockInfo } from '../../../chat.js';
import { IChatContentPartRenderContext } from '../chatContentParts.js';
import { ChatErrorWidget } from '../chatErrorContentPart.js';
import { ChatProgressSubPart } from '../chatProgressContentPart.js';
import { ChatResourceGroupWidget } from '../chatResourceGroupWidget.js';
import { ChatMcpAppModel, McpAppLoadState } from './chatMcpAppModel.js';
import { BaseChatToolInvocationSubPart } from './chatToolInvocationSubPart.js';

/**
 * Data needed to render an MCP App, available before tool completion.
 *
 * Composed of the underlying MCP App backend descriptor (a discriminated
 * union — see {@link ChatMcpAppData}) plus rendering context (`input`,
 * `sessionResource`).
 */
export type IMcpAppRenderData = ChatMcpAppData & {
	/** The tool input arguments as a JSON string */
	readonly input: string;
	/** The session resource URI for the chat session */
	readonly sessionResource: URI;
};

const maxWebviewHeightPct = 0.75;

/**
 * Sub-part for rendering MCP App webviews in chat tool output.
 * This is a thin view layer that delegates to ChatMcpAppModel.
 */
export class ChatMcpAppSubPart extends BaseChatToolInvocationSubPart {

	public readonly domNode: HTMLElement;
	public override readonly codeblocks: IChatCodeBlockInfo[] = [];

	/** The model that owns the webview */
	private readonly _model: ChatMcpAppModel;

	/** The webview container */
	private readonly _webviewContainer: HTMLElement;

	/** Current progress part for loading state */
	private readonly _progressPart = this._register(new MutableDisposable<ChatProgressSubPart>());

	/** Current error node */
	private _errorNode: HTMLElement | undefined;

	/** Container for download resource pills */
	private readonly _downloadContainer: HTMLElement;

	/** Current resource group widget for downloads */
	private readonly _downloadWidget = this._register(new MutableDisposable<ChatResourceGroupWidget>());

	constructor(
		toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized,
		onDidRemount: Event<void>,
		context: IChatContentPartRenderContext,
		private readonly _renderData: IMcpAppRenderData,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IMarkdownRendererService private readonly _markdownRendererService: IMarkdownRendererService,
	) {
		super(toolInvocation);

		// Create the DOM structure
		this.domNode = dom.$('div.mcp-app-part');
		this._webviewContainer = dom.$('div.mcp-app-webview');
		this._webviewContainer.style.maxHeight = `${maxWebviewHeightPct * 100}vh`;
		this._webviewContainer.style.minHeight = '100px';
		this._webviewContainer.style.height = '300px'; // Initial height, will be updated by model
		this.domNode.appendChild(this._webviewContainer);

		// Download container — below webview, for ui/download-file resources
		this._downloadContainer = dom.$('div.mcp-app-downloads');
		this.domNode.appendChild(this._downloadContainer);

		const targetWindow = dom.getWindow(this.domNode);
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},onDidRemount=${onDidRemount},context=${context},_renderData=${_renderData},_instantiationService=${_instantiationService},_markdownRendererService=${_markdownRendererService}): targetWindow → ${targetWindow}`);
		const getMaxHeight = () => maxWebviewHeightPct * targetWindow.innerHeight;
		const maxHeight = observableValue('mcpAppMaxHeight', getMaxHeight());
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},onDidRemount=${onDidRemount},context=${context},_renderData=${_renderData},_instantiationService=${_instantiationService},_markdownRendererService=${_markdownRendererService}): maxHeight → ${maxHeight}`);
		dom.addDisposableListener(targetWindow, 'resize', () => maxHeight.set(getMaxHeight(), undefined));

		// Create the model - it will mount the webview to the container
		this._model = this._register(this._instantiationService.createInstance(
			ChatMcpAppModel,
			toolInvocation,
			this._renderData,
			this._webviewContainer,
			maxHeight,
			context.currentWidth,
		));

		// Update container height from model
		this._updateContainerHeight();

		// Set up load state handling
		this._register(autorun(reader => {
			const loadState = this._model.loadState.read(reader);
			consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},onDidRemount=${onDidRemount},context=${context},_renderData=${_renderData},_instantiationService=${_instantiationService},_markdownRendererService=${_markdownRendererService}): loadState → ${loadState}`);
			this._handleLoadStateChange(this._webviewContainer, loadState);
		}));

		// Subscribe to model height changes
		this._register(this._model.onDidChangeHeight(() => {
			this._updateContainerHeight();
		}));

		// Observe download parts and render resource group widget
		this._register(autorun(reader => {
			const parts = this._model.downloadParts.read(reader);
			consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},onDidRemount=${onDidRemount},context=${context},_renderData=${_renderData},_instantiationService=${_instantiationService},_markdownRendererService=${_markdownRendererService}): parts → ${parts}`);
			if (parts.length === 0) {
				this._downloadWidget.clear();
				dom.clearNode(this._downloadContainer);
				return;
			}

			dom.clearNode(this._downloadContainer);
			const widget = this._instantiationService.createInstance(ChatResourceGroupWidget, parts);
			consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},onDidRemount=${onDidRemount},context=${context},_renderData=${_renderData},_instantiationService=${_instantiationService},_markdownRendererService=${_markdownRendererService}): widget → ${widget}`);
			this._downloadWidget.value = widget;
			this._downloadContainer.appendChild(widget.domNode);
		}));

		this._register(onDidRemount(() => {
			this._model.remount();
		}));

		this._register(context.onDidChangeVisibility(visible => {
			if (visible) {
				this._model.remount();
			}
		}));
	}

	private _handleLoadStateChange(container: HTMLElement, loadState: McpAppLoadState): void {
		// Remove any existing loading/error indicators
		if (this._progressPart.value) {
			consoleObservableLogger.debug(`>>> Entering _handleLoadStateChange(container=${container},loadState=${loadState})`);
			consoleObservableLogger.debug(`<<< Exiting _handleLoadStateChange(container=${container},loadState=${loadState})`);
			this._progressPart.value.domNode.remove();
		}
		this._progressPart.clear();
		if (this._errorNode) {
			this._errorNode.remove();
			this._errorNode = undefined;
		}

		switch (loadState.status) {
			case 'loading': {
				// Hide the webview container while loading
				container.style.display = 'none';

				const progressMessage = dom.$('span');
				progressMessage.textContent = localize('loadingMcpApp', 'Loading MCP App...');
				const progressPart = this._instantiationService.createInstance(
					ChatProgressSubPart,
					progressMessage,
					ThemeIcon.modify(Codicon.loading, 'spin'),
					undefined
				);
				this._progressPart.value = progressPart;
				// Append to domNode (parent), not the webview container
				this.domNode.appendChild(progressPart.domNode);
				break;
			}
			case 'loaded': {
				// Show the webview container
				container.style.display = '';
				break;
			}
			case 'error': {
				// Hide the webview container on error
				container.style.display = 'none';
				this._showError(this.domNode, loadState.error);
				break;
			}
		}
		consoleObservableLogger.debug(`_handleLoadStateChange(container=${container},loadState=${loadState}): this._errorNode → ${this._errorNode}`);
	}

	private _updateContainerHeight(): void {
		consoleObservableLogger.debug('>>> Entering _updateContainerHeight()');
		this._webviewContainer.style.height = `${this._model.height}px`;
		consoleObservableLogger.debug('<<< Exiting _updateContainerHeight()');
	}

	/**
	 * Shows an error message in the container.
	 */
	private _showError(container: HTMLElement, error: Error): void {
		const errorNode = dom.$('.mcp-app-error');
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): errorNode → ${errorNode}`);

		// Create error message with markdown
		const errorMessage = new MarkdownString();
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): errorMessage → ${errorMessage}`);
		errorMessage.appendText(localize('mcpAppError', 'Error loading MCP App: {0}', error.message || String(error)));

		// Use ChatErrorWidget for consistent error styling
		const errorWidget = this._register(new ChatErrorWidget(ChatErrorLevel.Error, errorMessage, this._markdownRendererService));
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): errorWidget → ${errorWidget}`);
		errorNode.appendChild(errorWidget.domNode);

		// Add retry button
		const buttonContainer = dom.append(errorNode, dom.$('.chat-buttons-container'));
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): buttonContainer → ${buttonContainer}`);
		const retryButton = this._register(new Button(buttonContainer, defaultButtonStyles));
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): retryButton → ${retryButton}`);
		retryButton.label = localize('retry', 'Retry');
		this._register(retryButton.onDidClick(() => {
			consoleObservableLogger.debug(`>>> Entering _showError(container=${container},error=${error})`);
			this._model.retry();
		}));

		container.appendChild(errorNode);
		this._errorNode = errorNode;
		consoleObservableLogger.debug(`_showError(container=${container},error=${error}): this._errorNode → ${this._errorNode}`);
	}
}
