/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { IMarkdownString, MarkdownString } from '../../../../../../base/common/htmlContent.js';
import { IMarkdownRendererService } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
import { IChatCodeBlockInfo } from '../../chat.js';
import { CodeBlockPart, ICodeBlockData } from './codeBlockPart.js';
import { IDisposableReference } from './chatCollections.js';
import { IChatContentPartRenderContext } from './chatContentParts.js';
import { ChatCollapsibleIOPart, IChatCollapsibleIOCodePart, IChatCollapsibleIODataPart } from './chatToolInputOutputContentPart.js';
import { ChatResourceGroupWidget } from './chatResourceGroupWidget.js';

/**
 * A reusable component for rendering tool output consisting of code blocks and/or resources.
 * This is used by both ChatCollapsibleInputOutputContentPart and ChatToolPostExecuteConfirmationPart.
 */
export class ChatToolOutputContentSubPart extends Disposable {
	private readonly _editorReferences: IDisposableReference<CodeBlockPart>[] = [];
	public readonly domNode: HTMLElement;
	readonly codeblocks: IChatCodeBlockInfo[] = [];

	constructor(
		private readonly context: IChatContentPartRenderContext,
		private readonly parts: ChatCollapsibleIOPart[],
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IMarkdownRendererService private readonly _markdownRendererService: IMarkdownRendererService,
	) {
		super();
		this.domNode = this.createOutputContents();
	}

	private toMdString(value: string | IMarkdownString): MarkdownString {
		if (typeof value === 'string') {
			consoleObservableLogger.debug(`>>> Entering toMdString(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting toMdString(value=${value})`);
			return new MarkdownString('').appendText(value);
		}
		return new MarkdownString(value.value, { isTrusted: value.isTrusted });
	}

	private createOutputContents(): HTMLElement {
		const container = dom.$('div');
		consoleObservableLogger.debug(`createOutputContents(): container → ${container}`);

		for (let i = 0; i < this.parts.length; i++) {
			consoleObservableLogger.debug('>>> Entering createOutputContents()');
			const part = this.parts[i];
			if (part.kind === 'code') {
				// Collect adjacent code parts and combine their contents
				const codeParts = [part];
				while (i + 1 < this.parts.length) {
					const nextPart = this.parts[i + 1];
					if (nextPart.kind !== 'code' || nextPart.title) {
						break;
					}
					codeParts.push(nextPart);
					i++;
				}
				this.addCodeBlock(codeParts, container);
				continue;
			}

			const group: IChatCollapsibleIODataPart[] = [];
			for (let k = i; k < this.parts.length; k++) {
				const part = this.parts[k];
				if (part.kind !== 'data') {
					break;
				}
				group.push(part);
			}

			this.addResourceGroup(group, container);
			consoleObservableLogger.debug('<<< Exiting createOutputContents()');
			i += group.length - 1; // Skip the parts we just added
		}

		return container;
	}

	private addResourceGroup(parts: IChatCollapsibleIODataPart[], container: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering addResourceGroup(parts=${parts},container=${container})`);
		const widget = this._register(this._instantiationService.createInstance(ChatResourceGroupWidget, parts));
		container.appendChild(widget.domNode);
		consoleObservableLogger.debug(`addResourceGroup(parts=${parts},container=${container}): widget → ${widget}`);
	}

	private addCodeBlock(parts: IChatCollapsibleIOCodePart[], container: HTMLElement): void {
		const firstPart = parts[0];
		if (firstPart.title) {
			consoleObservableLogger.debug(`>>> Entering addCodeBlock(parts=${parts},container=${container})`);
			const title = dom.$('div.chat-confirmation-widget-title');
			const renderedTitle = this._register(this._markdownRendererService.render(this.toMdString(firstPart.title)));
			consoleObservableLogger.debug(`addCodeBlock(parts=${parts},container=${container}): title → ${title}`);
			consoleObservableLogger.debug(`addCodeBlock(parts=${parts},container=${container}): renderedTitle → ${renderedTitle}`);
			title.appendChild(renderedTitle.element);
			consoleObservableLogger.debug(`<<< Exiting addCodeBlock(parts=${parts},container=${container})`);
			container.appendChild(title);
		}

		// Combine text from all adjacent code parts
		const combinedText = parts.map(p => p.data).join('\n');
		consoleObservableLogger.debug(`addCodeBlock(parts=${parts},container=${container}): combinedText → ${combinedText}`);

		const data: ICodeBlockData = {
			languageId: firstPart.languageId,
			text: combinedText,
			codeBlockIndex: firstPart.codeBlockIndex,
			element: this.context.element,
			parentContextKeyService: this.contextKeyService,
			renderOptions: firstPart.options,
			chatSessionResource: this.context.element.sessionResource,
		};
		const key = CodeBlockPart.poolKey(this.context.element.id, firstPart.codeBlockIndex);
		consoleObservableLogger.warn(`addCodeBlock(parts=${parts},container=${container}): key → ${key}`);
		const editorReference = this._register(this.context.editorPool.get(key));
		consoleObservableLogger.debug(`addCodeBlock(parts=${parts},container=${container}): editorReference → ${editorReference}`);
		editorReference.object.render(data, this.context.currentWidth.get());
		container.appendChild(editorReference.object.element);
		this._editorReferences.push(editorReference);

		// Track the codeblock
		this.codeblocks.push({
			ownerMarkdownPartId: firstPart.ownerMarkdownPartId,
			codeBlockIndex: firstPart.codeBlockIndex,
			elementId: this.context.element.id,
			uri: editorReference.object.uri,
			codemapperUri: undefined,
			chatSessionResource: this.context.element.sessionResource,
			focus: () => { }
		});
	}

	layout(width: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(width=${width})`);
		this._editorReferences.forEach(r => r.object.layout(width));
		consoleObservableLogger.debug(`<<< Exiting layout(width=${width})`);
	}
}
