consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable, ReferenceCollection } from '../../../../../../base/common/lifecycle.js';
import { ChatTreeItem, IChatCodeBlockInfo } from '../../chat.js';
import { IChatRendererContent, IChatRequestViewModel, IChatResponseViewModel } from '../../../common/model/chatViewModel.js';
import { DiffEditorPool, EditorPool } from './chatContentCodePools.js';
import { IObservable } from '../../../../../../base/common/observable.js';
import { Event } from '../../../../../../base/common/event.js';
import { ITextModel } from '../../../../../../editor/common/model.js';
import { ILanguageSelection } from '../../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../../editor/common/services/model.js';
import { URI } from '../../../../../../base/common/uri.js';

export interface IChatContentPart extends IDisposable {
	domNode: HTMLElement | undefined;

	/**
	 * Used to indicate a part's ownership of a code block.
	 */
	codeblocksPartId?: string;

	/**
	 * Codeblocks that were rendered by this part.
	 */
	codeblocks?: IChatCodeBlockInfo[];

	/**
	 * Returns true if the other content is equivalent to what is already rendered in this content part.
	 * Returns false if a rerender is needed.
	 * followingContent is all the content that will be rendered after this content part (to support progress messages' behavior).
	 */
	hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean;

	/**
	 * Called when the content part is mounted to the DOM after being detached
	 * due to virtualization.
	 */
	onDidRemount?(): void;

	addDisposable?(disposable: IDisposable): void;
}

/** Diff resource emitted by an edit-rendering content part. */
export interface IChatContentPartDiffResource {
	readonly resource: URI;
	readonly originalURI: URI | undefined;
	readonly modifiedURI: URI | undefined;
}

/** Aggregated diff data emitted by an edit-rendering content part. */
export interface IChatContentPartDiffData {
	readonly added: number;
	readonly removed: number;
	readonly resources: readonly IChatContentPartDiffResource[];
}

export interface IChatContentPartRenderContext {
	readonly element: IChatRequestViewModel | IChatResponseViewModel;
	readonly elementIndex: number;
	readonly container: HTMLElement;
	readonly content: ReadonlyArray<IChatRendererContent>;
	readonly contentIndex: number;
	readonly editorPool: EditorPool;
	readonly codeBlockStartIndex: number;
	readonly treeStartIndex: number;
	readonly diffEditorPool: DiffEditorPool;
	readonly currentWidth: IObservable<number>;
	readonly onDidChangeVisibility: Event<boolean>;
	readonly inlineTextModels: InlineTextModelCollection;
}

/**
 * Ref-counted collection of inline text models keyed by URI. Models are
 * created on first acquire and disposed only when the last reference is
 * released, preventing duplicate-model errors during re-renders.
 */
export class InlineTextModelCollection extends Disposable {
	private readonly _collection: InlineTextModelReferenceCollection;

	constructor(@IModelService modelService: IModelService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(IModelService=${IModelService})`);
		this._collection = new InlineTextModelReferenceCollection(modelService);
		consoleObservableLogger.debug(`<<< Exiting constructor(IModelService=${IModelService})`);
	}

	acquire(uri: URI, value: string, languageSelection: ILanguageSelection | null, isForSimpleWidget: boolean) {
		consoleObservableLogger.debug(`>>> Entering acquire(uri=${uri},value=${value},languageSelection=${languageSelection},isForSimpleWidget=${isForSimpleWidget})`);
		consoleObservableLogger.debug(`<<< Exiting acquire(uri=${uri},value=${value},languageSelection=${languageSelection},isForSimpleWidget=${isForSimpleWidget})`);
		return this._collection.acquire(uri.toString(), uri, value, languageSelection, isForSimpleWidget);
	}
}

class InlineTextModelReferenceCollection extends ReferenceCollection<ITextModel> {
	constructor(private readonly modelService: IModelService) {
		super();
	}

	protected override createReferencedObject(key: string, uri: URI, value: string, languageSelection: ILanguageSelection | null, isForSimpleWidget: boolean): ITextModel {
		consoleObservableLogger.debug(`>>> Entering createReferencedObject(key=${key},uri=${uri},value=${value},languageSelection=${languageSelection},isForSimpleWidget=${isForSimpleWidget})`);
		consoleObservableLogger.debug(`<<< Exiting createReferencedObject(key=${key},uri=${uri},value=${value},languageSelection=${languageSelection},isForSimpleWidget=${isForSimpleWidget})`);
		return this.modelService.createModel(value, languageSelection, uri, isForSimpleWidget);
	}

	protected override destroyReferencedObject(_key: string, model: ITextModel): void {
		consoleObservableLogger.debug(`>>> Entering destroyReferencedObject(_key=${_key},model=${model})`);
		model.dispose();
		consoleObservableLogger.debug(`<<< Exiting destroyReferencedObject(_key=${_key},model=${model})`);
	}
}
