consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../../../base/common/cancellation.js';
import { hashAsync } from '../../../../../../base/common/hash.js';
import { Disposable, IReference, MutableDisposable, toDisposable } from '../../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../../base/common/network.js';
import { URI } from '../../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../../base/common/uuid.js';
import { ILanguageService } from '../../../../../../editor/common/languages/language.js';
import { ITextModel } from '../../../../../../editor/common/model.js';
import { IModelService } from '../../../../../../editor/common/services/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '../../../../../../editor/common/services/resolverService.js';
import { EditorModel } from '../../../../../common/editor/editorModel.js';
import { IChatResponseViewModel } from '../../../common/model/chatViewModel.js';
import { IDisposableReference } from './chatCollections.js';
import { DiffEditorPool } from './chatContentCodePools.js';
import { CodeCompareBlockPart, ICodeCompareBlockData, ICodeCompareBlockDiffData } from './codeBlockPart.js';

/**
 * Parses unified diff format into before/after content.
 * Supports standard unified diff format with - and + prefixes.
 */
export function parseUnifiedDiff(diffText: string): { before: string; after: string } {
	const lines = diffText.split('\n');
	consoleObservableLogger.debug(`parseUnifiedDiff(diffText=${diffText}): lines → ${lines}`);
	const beforeLines: string[] = [];
	const afterLines: string[] = [];

	for (const line of lines) {
		consoleObservableLogger.debug(`>>> Entering parseUnifiedDiff(diffText=${diffText})`);
		if (line.startsWith('- ')) {
			beforeLines.push(line.substring(2));
		} else if (line.startsWith('-')) {
			beforeLines.push(line.substring(1));
		} else if (line.startsWith('+ ')) {
			afterLines.push(line.substring(2));
		} else if (line.startsWith('+')) {
			afterLines.push(line.substring(1));
		} else if (line.startsWith(' ')) {
			// Context line - appears in both
			const content = line.substring(1);
			consoleObservableLogger.debug(`parseUnifiedDiff(diffText=${diffText}): content → ${content}`);
			beforeLines.push(content);
			afterLines.push(content);
		} else if (!line.startsWith('@@') && !line.startsWith('---') && !line.startsWith('+++') && !line.startsWith('diff ')) {
			// Regular line without prefix - treat as context
			beforeLines.push(line);
			afterLines.push(line);
		consoleObservableLogger.debug(`<<< Exiting parseUnifiedDiff(diffText=${diffText})`);
		}
	}

	return {
		before: beforeLines.join('\n'),
		after: afterLines.join('\n')
	};
}

/**
 * Simple diff editor model for inline diffs in markdown code blocks
 */
class SimpleDiffEditorModel extends EditorModel {
	public readonly original: ITextModel;
	public readonly modified: ITextModel;

	constructor(
		private readonly _original: IReference<IResolvedTextEditorModel>,
		private readonly _modified: IReference<IResolvedTextEditorModel>,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_original=${_original},_modified=${_modified})`);
		this.original = this._original.object.textEditorModel;
		this.modified = this._modified.object.textEditorModel;
		consoleObservableLogger.debug(`constructor(_original=${_original},_modified=${_modified}): this.modified → ${this.modified}`);
	}

	public override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this._original.dispose();
		this._modified.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export interface IMarkdownDiffBlockData {
	readonly element: IChatResponseViewModel;
	readonly codeBlockIndex: number;
	readonly languageId: string;
	readonly beforeContent: string;
	readonly afterContent: string;
	readonly codeBlockResource?: URI;
	readonly isReadOnly?: boolean;
	readonly horizontalPadding?: number;
}

/**
 * Renders a diff block from markdown content.
 * This is a lightweight wrapper that uses CodeCompareBlockPart for the actual rendering.
 */
export class MarkdownDiffBlockPart extends Disposable {
	readonly element: HTMLElement;
	private readonly comparePart: IDisposableReference<CodeCompareBlockPart>;
	private readonly modelRef = this._register(new MutableDisposable<SimpleDiffEditorModel>());

	constructor(
		data: IMarkdownDiffBlockData,
		diffEditorPool: DiffEditorPool,
		currentWidth: number,
		@IModelService private readonly modelService: IModelService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@ILanguageService private readonly languageService: ILanguageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService})`);

		this.comparePart = this._register(diffEditorPool.get());

		// Create in-memory models for the diff
		const originalUri = URI.from({
			scheme: Schemas.vscodeChatCodeBlock,
			path: `/chat-diff-original-${data.codeBlockIndex}-${generateUuid()}`,
		});
		const modifiedUri = URI.from({
			scheme: Schemas.vscodeChatCodeBlock,
			path: `/chat-diff-modified-${data.codeBlockIndex}-${generateUuid()}`,
		});

		const languageSelection = this.languageService.createById(data.languageId);
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): languageSelection → ${languageSelection}`);

		const originalModel = this.modelService.createModel(data.beforeContent, languageSelection, originalUri, false);
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): originalModel → ${originalModel}`);
		const modifiedModel = this.modelService.createModel(data.afterContent, languageSelection, modifiedUri, false);
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): modifiedModel → ${modifiedModel}`);
		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): cts → ${cts}`);
		let referencesSettled = false;
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): referencesSettled → ${referencesSettled}`);
		let disposeRequested = false;
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): disposeRequested → ${disposeRequested}`);
		let didDisposeModels = false;
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): didDisposeModels → ${didDisposeModels}`);
		const disposeModels = () => {
			consoleObservableLogger.debug('>>> Entering disposeModels()');
			if (didDisposeModels) {
				return;
			}

			didDisposeModels = true;
			originalModel.dispose();
			modifiedModel.dispose();
			consoleObservableLogger.debug('<<< Exiting disposeModels()');
		};
		this._register(toDisposable(() => {
			disposeRequested = true;
			cts.dispose(true);
			if (referencesSettled) {
				disposeModels();
			}
		}));

		const modelsPromise = Promise.all([
			this.textModelService.createModelReference(originalUri),
			this.textModelService.createModelReference(modifiedUri)
		]).then(([originalRef, modifiedRef]) => {
			referencesSettled = true;
			const model = new SimpleDiffEditorModel(originalRef, modifiedRef);
			consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): model → ${model}`);
			if (disposeRequested) {
				model.dispose();
				disposeModels();
				return undefined;
			}

			return model;
		}, error => {
			referencesSettled = true;
			disposeModels();
			if (disposeRequested) {
				return undefined;
			}

			throw error;
		});

		const compareData: ICodeCompareBlockData = {
			element: data.element,
			isReadOnly: data.isReadOnly,
			horizontalPadding: data.horizontalPadding,
			edit: {
				uri: data.codeBlockResource || modifiedUri,
				edits: [],
				kind: 'textEditGroup',
				done: true
			},
			diffData: modelsPromise.then(async model => {
				if (!model) {
					return undefined;
				}

				this.modelRef.value = model;
				const diffData: ICodeCompareBlockDiffData = {
					original: model.original,
					modified: model.modified,
					originalSha1: await hashAsync(model.original.getValue()),
				};
				return diffData;
			})
		};

		this.comparePart.object.render(compareData, currentWidth, cts.token);
		this.element = this.comparePart.object.element;
		consoleObservableLogger.debug(`constructor(data=${data},diffEditorPool=${diffEditorPool},currentWidth=${currentWidth},modelService=${modelService},textModelService=${textModelService},languageService=${languageService}): this.element → ${this.element}`);
	}

	layout(width: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(width=${width})`);
		this.comparePart.object.layout(width);
		consoleObservableLogger.debug(`<<< Exiting layout(width=${width})`);
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this.modelRef.clear();
		consoleObservableLogger.debug('<<< Exiting reset()');
	}
}
