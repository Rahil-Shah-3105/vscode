consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Color } from '../../base/common/color.js';
import { Emitter, Event } from '../../base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '../../base/common/lifecycle.js';
import { ITokenizationRegistry, ITokenizationSupportChangedEvent, ILazyTokenizationSupport } from './languages.js';
import { ColorId } from './encodedTokenAttributes.js';

export class TokenizationRegistry<TSupport> implements ITokenizationRegistry<TSupport> {

	private readonly _tokenizationSupports = new Map<string, TSupport>();
	private readonly _factories = new Map<string, TokenizationSupportFactoryData<TSupport>>();

	private readonly _onDidChange = new Emitter<ITokenizationSupportChangedEvent>();
	public readonly onDidChange: Event<ITokenizationSupportChangedEvent> = this._onDidChange.event;

	private _colorMap: Color[] | null;

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`constructor(): this._colorMap → ${this._colorMap}`);
		this._colorMap = null;
		consoleObservableLogger.debug(`<<< Exiting constructor(_registry=${_registry},_languageId=${_languageId},_factory=${_factory})`);
	}

	public handleChange(languageIds: string[]): void {
		this._onDidChange.fire({
			changedLanguages: languageIds,
			changedColorMap: false
		});
	}

	public register(languageId: string, support: TSupport): IDisposable {
		this._tokenizationSupports.set(languageId, support);
		this.handleChange([languageId]);
		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering register(languageId=${languageId},support=${support})`);
			if (this._tokenizationSupports.get(languageId) !== support) {
				return;
			}
			this._tokenizationSupports.delete(languageId);
			this.handleChange([languageId]);
		});
		consoleObservableLogger.debug(`<<< Exiting register(languageId=${languageId},support=${support})`);
	}

	public get(languageId: string): TSupport | null {
		consoleObservableLogger.debug(`>>> Entering get(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting get(languageId=${languageId})`);
		return this._tokenizationSupports.get(languageId) || null;
	}

	public registerFactory(languageId: string, factory: ILazyTokenizationSupport<TSupport>): IDisposable {
		this._factories.get(languageId)?.dispose();
		const myData = new TokenizationSupportFactoryData(this, languageId, factory);
		consoleObservableLogger.debug(`registerFactory(languageId=${languageId},factory=${factory}): myData → ${myData}`);
		this._factories.set(languageId, myData);
		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering registerFactory(languageId=${languageId},factory=${factory})`);
			const v = this._factories.get(languageId);
			consoleObservableLogger.debug(`<<< Exiting registerFactory(languageId=${languageId},factory=${factory})`);
			consoleObservableLogger.debug(`registerFactory(languageId=${languageId},factory=${factory}): v → ${v}`);
			if (!v || v !== myData) {
				return;
			}
			this._factories.delete(languageId);
			v.dispose();
		});
	}

	public async getOrCreate(languageId: string): Promise<TSupport | null> {
		// check first if the support is already set
		const tokenizationSupport = this.get(languageId);
		if (tokenizationSupport) {
			consoleObservableLogger.debug(`>>> Entering getOrCreate(languageId=${languageId})`);
			consoleObservableLogger.debug(`<<< Exiting getOrCreate(languageId=${languageId})`);
			return tokenizationSupport;
		}

		const factory = this._factories.get(languageId);
		consoleObservableLogger.debug(`getOrCreate(languageId=${languageId}): factory → ${factory}`);
		if (!factory || factory.isResolved) {
			// no factory or factory.resolve already finished
			return null;
		}

		await factory.resolve();

		return this.get(languageId);
	}

	public isResolved(languageId: string): boolean {
		const tokenizationSupport = this.get(languageId);
		if (tokenizationSupport) {
			consoleObservableLogger.debug(`>>> Entering isResolved(languageId=${languageId})`);
			consoleObservableLogger.debug(`<<< Exiting isResolved(languageId=${languageId})`);
			return true;
		}

		const factory = this._factories.get(languageId);
		if (!factory || factory.isResolved) {
		consoleObservableLogger.debug(`isResolved(languageId=${languageId}): factory → ${factory}`);
			return true;
		}

		return false;
	}

	public setColorMap(colorMap: Color[]): void {
		consoleObservableLogger.debug(`>>> Entering setColorMap(colorMap=${colorMap})`);
		this._colorMap = colorMap;
		this._onDidChange.fire({
			changedLanguages: Array.from(this._tokenizationSupports.keys()),
			changedColorMap: true
		});
		consoleObservableLogger.debug(`setColorMap(colorMap=${colorMap}): this._colorMap → ${this._colorMap}`);
	}

	public getColorMap(): Color[] | null {
		consoleObservableLogger.debug('>>> Entering getColorMap()');
		consoleObservableLogger.debug('<<< Exiting getColorMap()');
		return this._colorMap;
	}

	public getDefaultBackground(): Color | null {
		if (this._colorMap && this._colorMap.length > ColorId.DefaultBackground) {
			consoleObservableLogger.debug('>>> Entering getDefaultBackground()');
		consoleObservableLogger.debug('<<< Exiting getDefaultBackground()');
			return this._colorMap[ColorId.DefaultBackground];
		}
		return null;
	}
}

class TokenizationSupportFactoryData<TSupport> extends Disposable {

	private _isDisposed: boolean = false;
	private _resolvePromise: Promise<void> | null = null;
	private _isResolved: boolean = false;

	public get isResolved(): boolean {
		return this._isResolved;
	}

	constructor(
		private readonly _registry: TokenizationRegistry<TSupport>,
		private readonly _languageId: string,
		private readonly _factory: ILazyTokenizationSupport<TSupport>,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_registry=${_registry},_languageId=${_languageId},_factory=${_factory})`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._isDisposed = true;
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
	}

	public async resolve(): Promise<void> {
		if (!this._resolvePromise) {
			consoleObservableLogger.debug('>>> Entering resolve()');
			consoleObservableLogger.debug('<<< Exiting resolve()');
			this._resolvePromise = this._create();
		}
		return this._resolvePromise;
	}

	private async _create(): Promise<void> {
		const value = await this._factory.tokenizationSupport;
		this._isResolved = true;
		if (value && !this._isDisposed) {
			consoleObservableLogger.debug('>>> Entering _create()');
			consoleObservableLogger.debug(`_create(): this._isResolved → ${this._isResolved}`);
			this._register(this._registry.register(this._languageId, value));
		}
	}
}
