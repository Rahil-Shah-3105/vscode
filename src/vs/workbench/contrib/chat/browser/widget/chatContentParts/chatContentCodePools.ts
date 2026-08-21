consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { MenuId } from '../../../../../../platform/actions/common/actions.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IChatRendererDelegate } from '../chatListRenderer.js';
import { ChatEditorOptions } from '../chatOptions.js';
import { CodeBlockPart, CodeCompareBlockPart } from './codeBlockPart.js';
import { ResourcePool, KeyedResourcePool, IDisposableReference } from './chatCollections.js';
import { createSingleCallFunction } from '../../../../../../base/common/functional.js';

export class EditorPool extends Disposable {

	private readonly _pool: KeyedResourcePool<CodeBlockPart>;

	inUse(): Iterable<CodeBlockPart> {
		consoleObservableLogger.debug('>>> Entering inUse()');
		consoleObservableLogger.debug('<<< Exiting inUse()');
		return this._pool.inUse;
	}

	constructor(
		options: ChatEditorOptions,
		delegate: IChatRendererDelegate,
		overflowWidgetsDomNode: HTMLElement | undefined,
		private readonly isSimpleWidget: boolean = false,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},delegate=${delegate},overflowWidgetsDomNode=${overflowWidgetsDomNode},isSimpleWidget=${isSimpleWidget},instantiationService=${instantiationService})`);
		this._pool = this._register(new KeyedResourcePool(() => {
			return instantiationService.createInstance(CodeBlockPart, options, MenuId.ChatCodeBlock, delegate, overflowWidgetsDomNode, this.isSimpleWidget);
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},delegate=${delegate},overflowWidgetsDomNode=${overflowWidgetsDomNode},isSimpleWidget=${isSimpleWidget},instantiationService=${instantiationService})`);
		}, { maxIdleSize: 2 }));
	}

	get(key: string): IDisposableReference<CodeBlockPart> {
		const codeBlock = this._pool.get(key);
		let stale = false;
		consoleObservableLogger.debug(`>>> Entering get(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key})`);
		consoleObservableLogger.debug('<<< Exiting get()');
		return {
			object: codeBlock,
			isStale: () => stale,
			dispose: createSingleCallFunction(() => {
				codeBlock.reset();
				stale = true;
				this._pool.release(codeBlock, key);
			})
		};
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._pool.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}
}

export class DiffEditorPool extends Disposable {

	private readonly _pool: ResourcePool<CodeCompareBlockPart>;

	public inUse(): Iterable<CodeCompareBlockPart> {
		return this._pool.inUse;
	}

	constructor(
		options: ChatEditorOptions,
		delegate: IChatRendererDelegate,
		overflowWidgetsDomNode: HTMLElement | undefined,
		private readonly isSimpleWidget: boolean = false,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		this._pool = this._register(new ResourcePool(() => {
			return instantiationService.createInstance(CodeCompareBlockPart, options, MenuId.ChatCompareBlock, delegate, overflowWidgetsDomNode, this.isSimpleWidget);
		}));
	}

	get(): IDisposableReference<CodeCompareBlockPart> {
		const codeBlock = this._pool.get();
		let stale = false;
		consoleObservableLogger.debug('>>> Entering get()');
		return {
			object: codeBlock,
			isStale: () => stale,
			dispose: createSingleCallFunction(() => {
				codeBlock.reset();
				stale = true;
				this._pool.release(codeBlock);
			})
		};
	}

	clear(): void {
		this._pool.clear();
	}
}
